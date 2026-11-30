import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { validateEpisode } from './episode-validation.mjs';
import { DEFAULT_VIDEO_RESOLUTION, isVideoResolution } from './render-resolution.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CURRENT_EPISODE = path.join(ROOT, 'src', 'data', 'episode.json');
const ARCHIVE_DIRECTORY = path.join(ROOT, 'src', 'data', 'episodes');
const PAGE_PATH = path.join(ROOT, 'public', 'episode-review.html');
const PORT = Number(process.env.REVIEW_PORT ?? 4173);
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const reviewStatuses = new Set(['generated', 'updated', 'published']);
let runningJob = null;
const jobQueue = [];
let currentEpisodeBackup = null;
let episodeWriteTail = Promise.resolve();

function isJobActive(episodeId, taskName) {
  return (runningJob?.episodeId === episodeId && runningJob.task === taskName) ||
    jobQueue.some((job) => job.episodeId === episodeId && job.task === taskName);
}

function publicJob(job) {
  if (!job) return null;
  return {
    jobId: job.jobId,
    episodeId: job.episodeId,
    episodeNumber: job.episodeNumber,
    task: job.task,
    [job.task]: job[job.task],
  };
}

function validationErrors(error) {
  const lines = String(error.message ?? error).split('\n').slice(1);
  const errors = lines.map((line) => line.replace(/^- /, '').trim()).filter(Boolean);
  return errors.length ? errors : [String(error.message ?? error)];
}

async function getEpisodeFiles() {
  const files = [{ id: 'current', path: CURRENT_EPISODE }];
  try {
    const entries = await fs.readdir(ARCHIVE_DIRECTORY, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && /^episode-\d+\.json$/.test(entry.name)) {
        files.push({
          id: entry.name.replace(/\.json$/, ''),
          path: path.join(ARCHIVE_DIRECTORY, entry.name),
        });
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return files;
}

function getEpisodeOutputDirectory(episodeNumber) {
  return String(episodeNumber).padStart(4, '0');
}

function getExpectedAudioFiles(episode, extension) {
  const files = episode.questions.flatMap((_, index) => [
    `q-${index}-prompt.${extension}`,
    `q-${index}-answer.${extension}`,
  ]);
  files.push('welcome-intro', 'episode-promo', 'episode-promo-cta');
  if (episode.brainBreak?.facts?.length) {
    files.push(
      'brain-break-intro',
      ...episode.brainBreak.facts.map((_, index) => `brain-break-${index}`),
      'brain-break-challenge',
      'brain-break-challenge-answer',
      'quiz-resume',
    );
  }
  if (episode.viewerChallenge?.question) files.push('viewer-challenge', 'viewer-challenge-answer');
  if (episode.subscribePrompt) files.push('subscribe-prompt');
  return files.map((file) => file.endsWith(`.${extension}`) ? file : `${file}.${extension}`);
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function getPublicAssetPath(assetPath) {
  const publicRoot = path.resolve(ROOT, 'public');
  const resolvedPath = path.resolve(publicRoot, assetPath);
  if (!resolvedPath.startsWith(`${publicRoot}${path.sep}`)) {
    throw new Error(`Episode media path must be inside public: ${assetPath}`);
  }
  return resolvedPath;
}

async function hasCompleteEpisodeAudio(episode, episodeNumber) {
  if (episode.viewerChallenge &&
      (!Number.isFinite(episode.viewerChallengeDurationSec) || episode.viewerChallengeDurationSec <= 0 ||
       !Number.isFinite(episode.viewerChallengeAnswerDurationSec) || episode.viewerChallengeAnswerDurationSec <= 0)) {
    return false;
  }
  const audioDirectory = path.join(
    ROOT,
    'public',
    'audio',
    'tts',
    `episode-${getEpisodeOutputDirectory(episodeNumber)}`,
  );
  const extensions = [...new Set([episode.ttsAudioExtension, 'wav', 'mp3'])];
  for (const extension of extensions) {
    if (!['wav', 'mp3'].includes(extension)) continue;
    const filesExist = await Promise.all(
      getExpectedAudioFiles(episode, extension).map((file) => fileExists(path.join(audioDirectory, file))),
    );
    if (filesExist.every(Boolean)) return true;
  }
  return false;
}

async function getProductionStatus(episode, filePath, id) {
  const production = episode.production ?? {};
  const episodeNumber = episode.episodeNumber ?? 1;
  const episodeName = `episode-${getEpisodeOutputDirectory(episodeNumber)}`;
  const audioComplete = await hasCompleteEpisodeAudio(episode, episodeNumber);
  const outputDirectory = path.join(ROOT, 'out', episodeName);
  const thumbnailExists = await fileExists(path.join(outputDirectory, 'thumbnail.png'));
  const shortThumbnailExists = await fileExists(path.join(outputDirectory, 'short-thumbnail.png'));
  const thumbnailsComplete = thumbnailExists && shortThumbnailExists;
  const videoFilesExist = await Promise.all(
    ['720p', '1080p', '1440p', '4k'].map((resolution) =>
      Promise.all([
        fileExists(path.join(outputDirectory, `final-${resolution}.mp4`)),
        fileExists(path.join(outputDirectory, `final-short-${resolution}.mp4`)),
      ]),
    ),
  );
  const audio = production.audio ?? {
    status: audioComplete ? 'complete' : 'pending',
    stage: audioComplete ? 'Previously generated' : 'Not started',
  };
  const thumbnails = production.thumbnails ?? {
    status: thumbnailsComplete ? 'complete' : 'pending',
    stage: thumbnailsComplete ? 'Previously generated' : 'Not started',
  };
  const video = production.video ?? {
    status: thumbnailsComplete && videoFilesExist.some((outputs) => outputs.every(Boolean))
      ? 'complete'
      : 'pending',
    stage: thumbnailsComplete && videoFilesExist.some((outputs) => outputs.every(Boolean))
      ? 'Previously generated'
      : 'Not started',
  };
  const questions = production.questions ?? { status: 'complete', stage: 'Questions available' };
  let changed = false;
  for (const [taskName, task, artifactsComplete] of [
    ['questions', questions, false],
    ['audio', audio, audioComplete],
    ['thumbnails', thumbnails, thumbnailsComplete],
    ['video', video, thumbnailsComplete && videoFilesExist.some((outputs) => outputs.every(Boolean))],
  ]) {
    if (isJobActive(id, taskName)) continue;
    if (artifactsComplete && task.status !== 'complete') {
      task.status = 'complete';
      task.stage = taskName === 'audio'
        ? 'Audio generated'
        : taskName === 'thumbnails' ? 'Thumbnails generated' : 'Video generated';
      task.detail = taskName === 'audio'
        ? 'All episode voiceovers are ready.'
        : taskName === 'thumbnails'
          ? 'Landscape and vertical short thumbnails are ready.'
          : 'Thumbnails, the short video, and the full video are ready.';
      task.updatedAt = new Date().toISOString();
      episode.production = { ...episode.production, [taskName]: task };
      changed = true;
    } else if (taskName === 'audio' && !audioComplete && task.status === 'complete') {
      task.status = 'pending';
      task.stage = 'Audio needs regeneration';
      task.detail = 'Generate audio to include the viewer challenge and answer.';
      episode.production = { ...episode.production, [taskName]: task };
      changed = true;
    } else if (['running', 'queued'].includes(task.status)) {
      const wasQueued = task.status === 'queued';
      task.status = 'failed';
      task.stage = wasQueued ? 'Queue interrupted' : 'Interrupted';
      task.detail = wasQueued
        ? 'The review server restarted before this queued job could run. Start it again to retry.'
        : 'The review server stopped while this job was running. Start it again to retry.';
      episode.production = { ...episode.production, [taskName]: task };
      changed = true;
    }
  }
  if (changed && !(id === 'current' && currentEpisodeBackup)) {
    await fs.writeFile(filePath, `${JSON.stringify(episode, null, 2)}\n`, 'utf8');
  }
  return { questions, audio, thumbnails, video };
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function writeEpisode(filePath, episode) {
  await fs.writeFile(filePath, `${JSON.stringify(episode, null, 2)}\n`, 'utf8');
}

function updateEpisodeFile(filePath, update) {
  const operation = episodeWriteTail.then(async () => {
    const episode = await readJson(filePath);
    update(episode);
    await writeEpisode(filePath, episode);
    return episode;
  });
  episodeWriteTail = operation.catch(() => {});
  return operation;
}

async function setTaskStatus(filePath, episodeId, taskName, status) {
  const episode = await updateEpisodeFile(filePath, (currentEpisode) => {
    currentEpisode.production = currentEpisode.production ?? {};
    currentEpisode.production[taskName] = {
      ...(currentEpisode.production[taskName] ?? {}),
      ...status,
      updatedAt: new Date().toISOString(),
    };
  });
  if (runningJob?.episodeId === episodeId) {
    runningJob = { ...runningJob, [taskName]: episode.production[taskName] };
  }
}

function runCommand(scriptPath, args, env, onOutput, nodeOptions = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...nodeOptions, scriptPath, ...args], {
      cwd: ROOT,
      env,
      windowsHide: true,
    });
    const outputTail = [];
    const readOutput = (line) => {
      const cleaned = line.replace(/\u001b\[[0-9;]*m/g, '').trim();
      if (cleaned) {
        outputTail.push(cleaned);
        if (outputTail.length > 12) outputTail.shift();
        onOutput(cleaned);
      }
    };
    createInterface({ input: child.stdout }).on('line', readOutput);
    createInterface({ input: child.stderr }).on('line', readOutput);
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(scriptPath)} exited with code ${code}.\n${outputTail.join('\n')}`));
    });
  });
}

function reportJobOutput(episodeId, taskName, detail) {
  if (runningJob?.episodeId !== episodeId) return;
  const progress = taskName === 'video' &&
    detail.match(/^RENDER_PROGRESS (rendering|encoding) (\d+) (\d+)$/);
  if (progress) {
    const completed = Number(progress[2]);
    const total = Number(progress[3]);
    if (total > 0 && completed <= total) {
      runningJob = {
        ...runningJob,
        video: {
          ...runningJob.video,
          progress: { phase: progress[1], completed, total, percent: Math.floor(completed * 100 / total) },
        },
      };
    }
    return;
  }
  const task = { ...runningJob[taskName], detail };
  if (taskName === 'questions' && /Preparing episode artwork and thumbnails/i.test(detail)) {
    task.stage = 'Preparing episode thumbnails';
  } else if (taskName === 'questions' && /Rendering episode.*QuizThumbnail/i.test(detail)) {
    task.stage = 'Rendering episode thumbnail';
  } else if (taskName === 'questions' && /Rendering episode.*QuizShortThumbnail/i.test(detail)) {
    task.stage = 'Rendering short thumbnail';
  } else if (taskName === 'video' && /final-short|QuizBlitzShort/i.test(detail)) {
    task.stage = 'Rendering short video';
  }
  runningJob = { ...runningJob, [taskName]: task };
}

async function runEpisodeJob(job) {
  const { file, jobId, task: taskName } = job;
  const env = { ...process.env, EPISODE_PATH: file.path };
  try {
    let episode = await readJson(file.path);
    if (taskName === 'questions') {
      await setTaskStatus(file.path, file.id, 'questions', {
        status: 'running', stage: 'Generating questions', detail: 'Starting next episode generation.',
      });
      await runCommand(
        path.join(ROOT, 'scripts', 'new-episode.mjs'),
        job.format === 'picture-guess'
          ? [job.topic, '--format', 'picture-guess', '--visuals', job.visuals]
          : [],
        env,
        (detail) => reportJobOutput(file.id, 'questions', detail),
        ['--env-file=.env'],
      );
      const nextEpisode = await readJson(file.path);
      nextEpisode.reviewStatus = nextEpisode.reviewStatus ?? 'generated';
      nextEpisode.production = {
        ...(nextEpisode.production ?? {}),
        questions: {
          status: 'complete',
          stage: 'Questions and thumbnails generated',
          detail: 'Episode questions, challenge, and thumbnails are ready for review.',
          updatedAt: new Date().toISOString(),
        },
      };
      await writeEpisode(file.path, nextEpisode);
      return;
    }

    if (taskName === 'audio') {
      validateEpisode(episode);
      await setTaskStatus(file.path, file.id, 'audio', {
        status: 'running', stage: 'Generating audio', detail: 'Starting voiceover generation.',
      });
      await runCommand(
        path.join(ROOT, 'scripts', 'generate-tts.mjs'),
        [],
        env,
        (detail) => reportJobOutput(file.id, 'audio', detail),
        ['--env-file=.env'],
      );
      await setTaskStatus(file.path, file.id, 'audio', {
        status: 'complete', stage: 'Audio generated', detail: 'All episode voiceovers are ready.',
      });
      return;
    }

    const currentEpisodePath = path.join(ROOT, 'src', 'data', 'episode.json');
    validateEpisode(episode);
    let originalCurrentEpisode;
    const isArchivedEpisode = path.resolve(file.path) !== path.resolve(currentEpisodePath);
    try {
      if (isArchivedEpisode) {
        originalCurrentEpisode = await fs.readFile(currentEpisodePath);
        currentEpisodeBackup = originalCurrentEpisode;
        await fs.writeFile(currentEpisodePath, `${JSON.stringify(episode, null, 2)}\n`, 'utf8');
      }
      if (episode.format === 'picture-guess' && episode.clueVisuals !== 'emoji') {
        await setTaskStatus(file.path, file.id, taskName, {
          status: 'running', stage: 'Preparing picture clues', detail: 'Generating or reusing the original clue images.',
        });
        await runCommand(
          path.join(ROOT, 'scripts', 'generate-clue-images.mjs'),
          [],
          env,
          (detail) => reportJobOutput(file.id, taskName, detail),
          ['--env-file=.env'],
        );
      }
      if (taskName === 'thumbnails') {
        await setTaskStatus(file.path, file.id, 'thumbnails', {
          status: 'running', stage: 'Preparing thumbnails', detail: 'Checking episode artwork and logo.',
        });
        const topicImagePath = episode.topicImage
          ? getPublicAssetPath(episode.topicImage)
          : null;
        if (!topicImagePath || !await fileExists(topicImagePath)) {
          await runCommand(
            path.join(ROOT, 'scripts', 'generate-topic-image.mjs'),
            [],
            env,
            (detail) => reportJobOutput(file.id, 'thumbnails', detail),
            ['--env-file=.env'],
          );
          episode = await readJson(file.path);
          if (!episode.topicImage || !await fileExists(getPublicAssetPath(episode.topicImage))) {
            throw new Error('Topic artwork generation finished, but the episode image is still missing.');
          }
          if (isArchivedEpisode) {
            await writeEpisode(currentEpisodePath, episode);
          }
        }
        const channelLogoPath = episode.channelLogo
          ? getPublicAssetPath(episode.channelLogo)
          : null;
        if (!channelLogoPath || !await fileExists(channelLogoPath)) {
          await runCommand(
            path.join(ROOT, 'scripts', 'generate-channel-logo.mjs'),
            ['--optional'],
            env,
            (detail) => reportJobOutput(file.id, 'thumbnails', detail),
            ['--env-file=.env'],
          );
          episode = await readJson(file.path);
          if (!episode.channelLogo || !await fileExists(getPublicAssetPath(episode.channelLogo))) {
            throw new Error('The channel logo is missing and could not be generated.');
          }
        }
        const themedLogoPath = episode.channelLogoThemed
          ? getPublicAssetPath(episode.channelLogoThemed)
          : null;
        if (!themedLogoPath || !await fileExists(themedLogoPath)) {
          await runCommand(
            path.join(ROOT, 'scripts', 'generate-themed-channel-logo.mjs'),
            [],
            env,
            (detail) => reportJobOutput(file.id, 'thumbnails', detail),
          );
          episode = await readJson(file.path);
        }
        if (isArchivedEpisode) await writeEpisode(currentEpisodePath, episode);
        await setTaskStatus(file.path, file.id, 'thumbnails', {
          status: 'running',
          stage: 'Rendering full and Short thumbnails',
          detail: 'Rendering the full episode thumbnail and vertical Short thumbnail.',
        });
        await runCommand(
          path.join(ROOT, 'scripts', 'render-episode.mjs'),
          ['thumbnails'],
          env,
          (detail) => reportJobOutput(file.id, 'thumbnails', detail),
        );
        await setTaskStatus(file.path, file.id, 'thumbnails', {
          status: 'complete',
          stage: 'Thumbnails generated',
          detail: 'Landscape and vertical short thumbnails are ready.',
        });
        return;
      }
      await setTaskStatus(file.path, file.id, 'video', {
        status: 'running', stage: 'Preparing media', detail: 'Checking audio and episode artwork.',
      });
      if (!await hasCompleteEpisodeAudio(episode, episode.episodeNumber)) {
        await setTaskStatus(file.path, file.id, 'audio', {
          status: 'running',
          stage: 'Generating audio for video',
          detail: 'Creating any missing episode voiceovers before rendering.',
        });
        try {
          await runCommand(
            path.join(ROOT, 'scripts', 'generate-tts.mjs'),
            [],
            env,
            (detail) => reportJobOutput(file.id, 'audio', detail),
            ['--env-file=.env'],
          );
          episode = await readJson(file.path);
          if (!await hasCompleteEpisodeAudio(episode, episode.episodeNumber)) {
            throw new Error('Audio generation finished, but one or more required voiceover files are still missing.');
          }
          await setTaskStatus(file.path, file.id, 'audio', {
            status: 'complete', stage: 'Audio generated', detail: 'All episode voiceovers are ready.',
          });
        } catch (error) {
          await setTaskStatus(file.path, file.id, 'audio', {
            status: 'failed', stage: 'Audio generation failed', detail: error.message,
          });
          throw error;
        }
      }

      const topicImagePath = episode.topicImage
        ? getPublicAssetPath(episode.topicImage)
        : null;
      if (!topicImagePath || !await fileExists(topicImagePath)) {
        await setTaskStatus(file.path, file.id, 'video', {
          status: 'running',
          stage: 'Generating topic artwork',
          detail: 'Creating the artwork used by the thumbnail and videos.',
        });
        await runCommand(
          path.join(ROOT, 'scripts', 'generate-topic-image.mjs'),
          [],
          env,
          (detail) => reportJobOutput(file.id, 'video', detail),
          ['--env-file=.env'],
        );
        episode = await readJson(file.path);
        if (!episode.topicImage || !await fileExists(getPublicAssetPath(episode.topicImage))) {
          throw new Error('Topic artwork generation finished, but the episode image is still missing.');
        }
      }

      const channelLogoPath = episode.channelLogo
        ? getPublicAssetPath(episode.channelLogo)
        : null;
      if (!channelLogoPath || !await fileExists(channelLogoPath)) {
        await runCommand(
          path.join(ROOT, 'scripts', 'generate-channel-logo.mjs'),
          ['--optional'],
          env,
          (detail) => reportJobOutput(file.id, 'video', detail),
          ['--env-file=.env'],
        );
        episode = await readJson(file.path);
      }
      if (!episode.channelLogo || !await fileExists(getPublicAssetPath(episode.channelLogo))) {
        throw new Error('The channel logo is missing and could not be generated. Check the image-generation credentials.');
      }

      const themedLogoPath = episode.channelLogoThemed
        ? getPublicAssetPath(episode.channelLogoThemed)
        : null;
      if (!themedLogoPath || !await fileExists(themedLogoPath)) {
        await runCommand(
          path.join(ROOT, 'scripts', 'generate-themed-channel-logo.mjs'),
          [],
          env,
          (detail) => reportJobOutput(file.id, 'video', detail),
        );
        episode = await readJson(file.path);
      }

      const requiredAssets = [
        episode.topicImage,
        episode.channelLogoThemed ?? episode.channelLogo,
        episode.musicTrack ?? 'audio/bg-music.mp3',
        'audio/whoosh-intro.mp3',
        'audio/tick.mp3',
        'audio/reveal.mp3',
        ...(episode.brainBreak?.visuals ?? []),
      ];
      const missingAssets = [];
      for (const asset of requiredAssets) {
        if (!await fileExists(getPublicAssetPath(asset))) missingAssets.push(asset);
      }
      if (missingAssets.length) {
        throw new Error(`Required episode media is missing: ${missingAssets.join(', ')}.`);
      }

      if (isArchivedEpisode) await writeEpisode(currentEpisodePath, episode);
      await setTaskStatus(file.path, file.id, 'video', {
        status: 'running', stage: 'Rendering thumbnail', detail: 'Preparing the episode thumbnail before video renders.',
      });
      await runCommand(path.join(ROOT, 'scripts', 'render-episode.mjs'), ['thumbnail'], env, (detail) => {
        reportJobOutput(file.id, 'video', detail);
      });
      await setTaskStatus(file.path, file.id, 'video', {
        status: 'running',
        stage: 'Rendering short thumbnail',
        detail: 'Creating the vertical Short thumbnail.',
      });
      await runCommand(
        path.join(ROOT, 'scripts', 'render-episode.mjs'),
        ['short-thumbnail'],
        env,
        (detail) => reportJobOutput(file.id, 'video', detail),
      );

      const resolution = job.resolution ?? DEFAULT_VIDEO_RESOLUTION;
      await setTaskStatus(file.path, file.id, 'video', {
        status: 'running', stage: 'Rendering short video', detail: 'Thumbnails ready; rendering the short video first.', progress: null,
      });
      await runCommand(path.join(ROOT, 'scripts', 'render-episode.mjs'), ['short', resolution], env, (detail) => {
        reportJobOutput(file.id, 'video', detail);
      });
      await setTaskStatus(file.path, file.id, 'video', {
        status: 'running', stage: 'Rendering full video', detail: 'Short video is complete.', progress: null,
      });
      await runCommand(path.join(ROOT, 'scripts', 'render-episode.mjs'), ['long', resolution], env, (detail) => {
        reportJobOutput(file.id, 'video', detail);
      });
      await setTaskStatus(file.path, file.id, 'video', {
        status: 'complete', stage: 'Video generated', detail: 'Thumbnails, the short video, and the full video are ready.', progress: null,
      });
    } finally {
      if (originalCurrentEpisode) {
        await fs.writeFile(currentEpisodePath, originalCurrentEpisode);
        currentEpisodeBackup = null;
      }
    }
  } catch (error) {
    await setTaskStatus(file.path, file.id, taskName, {
      status: 'failed', stage: 'Generation failed', detail: error.message,
    });
    console.error(`Episode ${job.episodeNumber} ${taskName} job failed:`, error);
  } finally {
    if (runningJob?.jobId === jobId) runningJob = null;
    processNextJob();
  }
}

function processNextJob() {
  if (runningJob || jobQueue.length === 0) return;
  const job = jobQueue.shift();
  runningJob = job;
  setTaskStatus(job.file.path, job.episodeId, job.task, {
    status: 'running',
    stage: job.task === 'video'
      ? 'Preparing media'
      : job.task === 'thumbnails' ? 'Preparing thumbnails' : 'Generating audio',
    detail: 'Job started.',
  })
    .then(() => runEpisodeJob(job))
    .catch(async (error) => {
      await setTaskStatus(job.file.path, job.episodeId, job.task, {
        status: 'failed', stage: 'Generation failed', detail: error.message,
      });
      console.error(`Episode ${job.episodeNumber} ${job.task} job failed:`, error);
      if (runningJob?.jobId === job.jobId) runningJob = null;
      processNextJob();
    });
}

function sendJson(response, statusCode, data) {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
}

async function readRequestBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw Object.assign(new Error('Request body is too large.'), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Request body must be valid JSON.'), { statusCode: 400 });
  }
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (request.method === 'GET' && url.pathname === '/') {
      const page = await fs.readFile(PAGE_PATH);
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(page);
      return;
    }
    const staticAssetMatch = url.pathname.match(/^\/(out|public)\/(.+)$/);
    if (request.method === 'GET' && staticAssetMatch) {
      const rootDirectory = path.join(ROOT, staticAssetMatch[1]);
      const resolvedPath = path.resolve(rootDirectory, decodeURIComponent(staticAssetMatch[2]));
      if (!resolvedPath.startsWith(`${rootDirectory}${path.sep}`)) {
        sendJson(response, 403, { error: 'Static asset path is outside the workspace.' });
        return;
      }
      try {
        const data = await fs.readFile(resolvedPath);
        const extension = path.extname(resolvedPath).toLowerCase();
        const contentTypes = {
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
          '.svg': 'image/svg+xml',
          '.gif': 'image/gif',
          '.mp4': 'video/mp4',
          '.mp3': 'audio/mpeg',
          '.wav': 'audio/wav',
        };
        response.writeHead(200, { 'content-type': contentTypes[extension] ?? 'application/octet-stream' });
        response.end(data);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        sendJson(response, 404, { error: 'Static asset not found.' });
      }
      return;
    }
    const flagMatch = request.method === 'GET' && url.pathname.match(/^\/images\/flags\/([a-z]{2,3})\.png$/);
    if (flagMatch) {
      try {
        const flag = await fs.readFile(path.join(ROOT, 'public', 'images', 'flags', `${flagMatch[1]}.png`));
        response.writeHead(200, { 'content-type': 'image/png' });
        response.end(flag);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        sendJson(response, 404, { error: 'Flag image not found.' });
      }
      return;
    }
    if (request.method === 'GET' && url.pathname === '/api/episodes') {
      const episodes = [];
      for (const file of await getEpisodeFiles()) {
        const content = file.id === 'current' && currentEpisodeBackup
          ? currentEpisodeBackup.toString('utf8')
          : await fs.readFile(file.path, 'utf8');
        const episode = JSON.parse(content);
        if (!Array.isArray(episode.questions)) continue;
        const production = await getProductionStatus(episode, file.path, file.id);
        const episodeNumber = episode.episodeNumber ?? 0;
        const episodeDirectoryName = `episode-${getEpisodeOutputDirectory(episodeNumber)}`;
        const outputDirectory = path.join(ROOT, 'out', episodeDirectoryName);
        const metadataPath = path.join(outputDirectory, 'youtube-metadata.json');
        let metadata = null;
        try {
          metadata = JSON.parse(await fs.readFile(metadataPath, 'utf8'));
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
        const thumbnailPath = path.join(outputDirectory, 'thumbnail.png');
        const thumbnailAvailable = await fileExists(thumbnailPath);
        let thumbnailVersions = [];
        const versionsDirectory = path.join(outputDirectory, 'thumbnail-versions');
        try {
          const versionNames = await fs.readdir(versionsDirectory, { withFileTypes: true });
          thumbnailVersions = await Promise.all(
            versionNames
              .filter((entry) => entry.isDirectory() && /^v\d+$/.test(entry.name))
              .sort((a, b) => b.name.localeCompare(a.name))
              .map(async (entry) => {
                const manifestPath = path.join(versionsDirectory, entry.name, 'manifest.json');
                let manifest = null;
                try {
                  manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
                } catch (error) {
                  if (error.code !== 'ENOENT') throw error;
                }
                return {
                  name: entry.name,
                  generatedAt: manifest?.generatedAt ?? null,
                  thumbnailUrl: `/out/${episodeDirectoryName}/thumbnail-versions/${entry.name}/thumbnail.png`,
                  shortUrls: (await Promise.all(
                    ['short-thumbnail.png', 'short-thumbnail-part-1.png', 'short-thumbnail-part-2.png'].map(async (name) =>
                      await fileExists(path.join(versionsDirectory, entry.name, name))
                        ? `/out/${episodeDirectoryName}/thumbnail-versions/${entry.name}/${name}` : null),
                  )).filter(Boolean),
                };
              }),
          );
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
        const topicImageAvailable = episode.topicImage
          ? await fileExists(getPublicAssetPath(episode.topicImage))
          : false;
        episodes.push({
          id: file.id,
          episodeNumber,
          title: episode.episodeTitle ?? 'Untitled episode',
          topic: episode.topic ?? '',
          status: reviewStatuses.has(episode.reviewStatus) ? episode.reviewStatus : 'generated',
          production,
          questionCount: episode.questions.length,
          thumbnailUrl: thumbnailAvailable ? `/out/${episodeDirectoryName}/thumbnail.png` : null,
          thumbnailVersions,
          topicImageUrl: topicImageAvailable ? `/public/${episode.topicImage}` : null,
          youtube: metadata,
          episode,
        });
      }
      episodes.sort((a, b) => b.episodeNumber - a.episodeNumber || a.id.localeCompare(b.id));
      sendJson(response, 200, episodes);
      return;
    }
    if (request.method === 'GET' && url.pathname === '/api/jobs') {
      sendJson(response, 200, { running: publicJob(runningJob), queued: jobQueue.map(publicJob) });
      return;
    }

    const match = url.pathname.match(/^\/api\/episodes\/([a-zA-Z0-9-]+)$/);
    const validateMatch = url.pathname.match(/^\/api\/episodes\/([a-zA-Z0-9-]+)\/validate$/);
    const jobMatch = url.pathname.match(/^\/api\/episodes\/([a-zA-Z0-9-]+)\/jobs$/);
    if (request.method === 'POST' && validateMatch) {
      const body = await readRequestBody(request);
      if (!body?.episode || typeof body.episode !== 'object') {
        sendJson(response, 400, { error: 'Episode data is required for validation.' });
        return;
      }
      try {
        validateEpisode(body.episode);
        sendJson(response, 200, { valid: true, errors: [] });
      } catch (error) {
        sendJson(response, 422, { valid: false, errors: validationErrors(error) });
      }
      return;
    }

    if (request.method === 'POST' && jobMatch) {
      const file = (await getEpisodeFiles()).find((candidate) => candidate.id === jobMatch[1]);
      if (!file) {
        sendJson(response, 404, { error: 'Episode not found.' });
        return;
      }
      const body = await readRequestBody(request);
      if (!['questions', 'audio', 'thumbnails', 'video'].includes(body.task)) {
        sendJson(response, 400, { error: 'Choose a questions, audio, thumbnail, or video generation task.' });
        return;
      }
      if (body.task === 'questions' && body.format !== undefined && body.format !== 'standard') {
        const topics = await readJson(path.join(ROOT, 'src', 'data', 'topics.json'));
        if (body.format !== 'picture-guess' || !['emoji', 'image', 'mixed'].includes(body.visuals) ||
            typeof body.topic !== 'string' || !topics.includes(body.topic)) {
          sendJson(response, 400, { error: 'Choose a valid picture-guess topic and clue visual type.' });
          return;
        }
      }
      if (body.task === 'video' && body.resolution !== undefined && !isVideoResolution(body.resolution)) {
        sendJson(response, 400, {
          error: `Choose a video resolution: ${['720p', '1080p', '1440p', '4k'].join(', ')}.`,
        });
        return;
      }
      if (body.task === 'questions' && file.id !== 'current') {
        sendJson(response, 400, { error: 'Next episode generation is only available for the current episode.' });
        return;
      }
      const taskAlreadyActive = isJobActive(file.id, body.task);
      if (taskAlreadyActive) {
        sendJson(response, 409, { error: `A ${body.task} job for this episode is already running or queued.` });
        return;
      }
      if (body.task === 'questions' && (runningJob || jobQueue.length > 0)) {
        sendJson(response, 409, { error: 'Wait for queued generation jobs to finish before generating the next episode.' });
        return;
      }
      const episode = await readJson(file.path);
      if (body.task === 'audio' || body.task === 'thumbnails' || body.task === 'video') {
        try {
          validateEpisode(episode);
        } catch (error) {
          sendJson(response, 422, {
            error: 'Episode validation failed. Fix the issues before starting generation.',
            errors: validationErrors(error),
          });
          return;
        }
      }
      if (isJobActive(file.id, body.task)) {
        sendJson(response, 409, { error: `A ${body.task} job for this episode is already running or queued.` });
        return;
      }
      if (body.task === 'questions' && (runningJob || jobQueue.length > 0)) {
        sendJson(response, 409, { error: 'Wait for queued generation jobs to finish before generating the next episode.' });
        return;
      }
      const queued = Boolean(runningJob || jobQueue.length > 0);
      const taskStatus = {
        status: queued ? 'queued' : 'running',
        stage: queued
          ? 'Waiting in queue'
          : body.task === 'questions'
            ? 'Starting next episode generation'
            : body.task === 'audio'
              ? 'Starting audio generation'
              : body.task === 'thumbnails' ? 'Preparing thumbnails' : 'Preparing media for video',
        detail: queued ? `Queue position ${jobQueue.length + 1}.` : 'Job starting.',
        updatedAt: new Date().toISOString(),
      };
      const job = {
        jobId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        episodeId: file.id,
        episodeNumber: episode.episodeNumber,
        task: body.task,
        ...(body.task === 'questions' && body.format === 'picture-guess'
          ? { format: body.format, topic: body.topic, visuals: body.visuals }
          : {}),
        ...(body.task === 'video'
          ? { resolution: body.resolution ?? DEFAULT_VIDEO_RESOLUTION }
          : {}),
        [body.task]: taskStatus,
      };
      if (queued) {
        jobQueue.push(job);
      } else {
        runningJob = job;
      }
      try {
        await updateEpisodeFile(file.path, (currentEpisode) => {
          currentEpisode.production = currentEpisode.production ?? {};
          currentEpisode.production[body.task] = taskStatus;
        });
      } catch (error) {
        if (runningJob?.jobId === job.jobId) runningJob = null;
        const queuedIndex = jobQueue.findIndex((queuedJob) => queuedJob.jobId === job.jobId);
        if (queuedIndex !== -1) jobQueue.splice(queuedIndex, 1);
        processNextJob();
        throw error;
      }
      sendJson(response, 202, publicJob(job));
      if (!queued) void runEpisodeJob(job);
      return;
    }
    if (request.method === 'PUT' && match) {
      const [file] = (await getEpisodeFiles()).filter((candidate) => candidate.id === match[1]);
      if (!file) {
        sendJson(response, 404, { error: 'Episode not found.' });
        return;
      }
      if (runningJob || jobQueue.length > 0) {
        sendJson(response, 409, { error: 'Wait for generation jobs to finish before saving changes.' });
        return;
      }
      const body = await readRequestBody(request);
      if (!body || typeof body !== 'object' || !body.episode || !Array.isArray(body.episode.questions)) {
        sendJson(response, 400, { error: 'Episode data must contain a questions array.' });
        return;
      }
      if (!reviewStatuses.has(body.status)) {
        sendJson(response, 400, { error: 'Invalid episode review status.' });
        return;
      }
      body.episode.reviewStatus = body.status === 'published' ? 'published' : 'updated';
      await fs.writeFile(file.path, `${JSON.stringify(body.episode, null, 2)}\n`, 'utf8');
      sendJson(response, 200, { status: body.episode.reviewStatus });
      return;
    }

    sendJson(response, 404, { error: 'Not found.' });
  } catch (error) {
    console.error(error);
    sendJson(response, error.statusCode ?? 500, { error: error.message ?? 'Unexpected server error.' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Episode review page: http://127.0.0.1:${PORT}`);
});
