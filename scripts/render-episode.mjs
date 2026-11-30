import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import crypto from 'node:crypto';
import { validateEpisodeFile } from './episode-validation.mjs';
import {
  DEFAULT_VIDEO_RESOLUTION,
  getResolutionScale,
  isVideoResolution,
} from './render-resolution.mjs';

const execFileAsync = promisify(execFile);
const EPISODE_PATH = path.resolve(process.env.EPISODE_PATH ?? 'src/data/episode.json');
const REMOTION_CLI = path.resolve('node_modules/@remotion/cli/remotion-cli.js');

function renderWithProgress(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [REMOTION_CLI, ...args], { windowsHide: true });
    const outputTail = [];
    const lastPercent = new Map();
    const onLine = (line, stream) => {
      const clean = line.replace(/\u001b\[[0-9;]*m/g, '').trim();
      if (!clean) return;
      const match = clean.match(/^(Rendered|Encoded)\s+(\d+)\/(\d+)(?:\s|,|$)/i);
      if (match) {
        const completed = Number(match[2]);
        const total = Number(match[3]);
        if (total > 0 && completed <= total) {
          const phase = match[1].toLowerCase() === 'rendered' ? 'rendering' : 'encoding';
          const percent = Math.floor(completed * 100 / total);
          if (lastPercent.get(phase) !== percent) {
            lastPercent.set(phase, percent);
            console.log(`RENDER_PROGRESS ${phase} ${completed} ${total}`);
          }
        }
        return;
      }
      if (/^(Bundling \d+%|Copying public dir|Getting composition)/i.test(clean)) return;
      outputTail.push(clean);
      if (outputTail.length > 12) outputTail.shift();
      stream.write(`${line}\n`);
    };
    createInterface({ input: child.stdout }).on('line', (line) => onLine(line, process.stdout));
    createInterface({ input: child.stderr }).on('line', (line) => onLine(line, process.stderr));
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Remotion render ${signal ? `terminated by ${signal}` : `exited with code ${code}`}.\n${outputTail.join('\n')}`));
    });
  });
}

async function main() {
  const format = process.argv[2];
  const stillTargets = {
    thumbnail: { composition: 'QuizThumbnail', fileName: 'thumbnail.png' },
    'short-thumbnail': {
      composition: 'QuizShortThumbnail',
      fileName: 'short-thumbnail.png',
    },
  };
  const thumbnailFormats = [
    { composition: 'QuizThumbnail', fileName: 'thumbnail.png' },
    { composition: 'QuizShortThumbnail', fileName: 'short-thumbnail.png' },
  ];
  const stillTarget = stillTargets[format];
  const renderTargets = {
    long: [{
      composition: 'QuizBlitzModern',
      orientation: 'landscape',
      fileName: (resolution) => `final-${resolution}.mp4`,
    }],
    sample: [{
      composition: 'QuizBlitzSyncSample',
      orientation: 'portrait',
      fileName: (resolution) => `sync-sample-${resolution}.mp4`,
    }],
    'sample-4k': [{
      composition: 'QuizBlitzSyncSample4K',
      orientation: 'landscape',
      fileName: (resolution) => `sample-episode-themed-${resolution}.mp4`,
    }],
    short: [
      {
        composition: 'QuizBlitzShort',
        orientation: 'portrait',
        fileName: (resolution) => `final-short-${resolution}.mp4`,
      },
    ],
    promo: [{
      composition: 'EpisodePromoShort',
      orientation: 'portrait',
      fileName: (resolution) => `episode-promo-short-${resolution}.mp4`,
    }],
  };
  const targets = format === undefined
    ? [...renderTargets.short, ...renderTargets.long]
    : renderTargets[format];
  if (!targets && !stillTarget && format !== 'thumbnails') {
    throw new Error('Choose a render format: thumbnails, thumbnail, short-thumbnail, long, short, sample, sample-4k, or promo.');
  }
  const resolution = (process.argv[3] ?? DEFAULT_VIDEO_RESOLUTION).toLowerCase();
  if (!stillTarget && !isVideoResolution(resolution)) {
    throw new Error(`Choose a resolution: ${['720p', '1080p', '1440p', '4k'].join(', ')}.`);
  }

  const episode = await validateEpisodeFile();
  const episodeNumber = episode.episodeNumber ?? 1;
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) {
    throw new Error(`Invalid episode number: ${episodeNumber}`);
  }
  if ((format === undefined || ['long', 'short', 'sample', 'sample-4k'].includes(format)) && episode.viewerChallenge) {
    if (!Number.isFinite(episode.viewerChallengeDurationSec) || episode.viewerChallengeDurationSec <= 0 ||
        !Number.isFinite(episode.viewerChallengeAnswerDurationSec) || episode.viewerChallengeAnswerDurationSec <= 0) {
      throw new Error('Viewer challenge audio is not ready. Generate episode TTS before rendering.');
    }
    const audioDirectory = path.resolve('public', 'audio', 'tts', `episode-${String(episodeNumber).padStart(4, '0')}`);
    const extension = episode.ttsAudioExtension ?? 'mp3';
    for (const name of ['viewer-challenge', 'viewer-challenge-answer']) {
      try {
        await fs.access(path.join(audioDirectory, `${name}.${extension}`));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        throw new Error(`Missing ${name} audio. Generate episode TTS before rendering.`);
      }
    }
  }
  if (format === undefined || format === 'short') {
    const remainingIndices = episode.questions
      .map((_, index) => index)
      .slice(5);
    for (let index = remainingIndices.length - 1; index > 0; index -= 1) {
      const randomIndex = crypto.randomInt(index + 1);
      [remainingIndices[index], remainingIndices[randomIndex]] =
        [remainingIndices[randomIndex], remainingIndices[index]];
    }
    episode.shortQuestionIndices = remainingIndices.slice(0, 10);
    await fs.writeFile(EPISODE_PATH, `${JSON.stringify(episode, null, 2)}\n`, 'utf8');
  }

  const outDir = path.resolve('out', `episode-${String(episodeNumber).padStart(4, '0')}`);
  await fs.mkdir(outDir, { recursive: true });

  const currentEpisodePath = path.resolve('src/data/episode.json');
  let originalCurrentEpisode = null;
  if (path.resolve(EPISODE_PATH) !== currentEpisodePath) {
    originalCurrentEpisode = await fs.readFile(currentEpisodePath);
    await fs.writeFile(currentEpisodePath, `${JSON.stringify(episode, null, 2)}\n`, 'utf8');
  }

  try {
    if (format === 'thumbnails') {
    const versionDirectory = path.join(outDir, 'thumbnail-versions');
    await fs.mkdir(versionDirectory, { recursive: true });
    const existingVersions = await fs.readdir(versionDirectory).catch(() => []);
    const nextVersion = existingVersions
      .filter((name) => /^v\d+$/.test(name))
      .length + 1;
    const versionName = `v${String(nextVersion).padStart(3, '0')}`;
    const versionPath = path.join(versionDirectory, versionName);
    await fs.mkdir(versionPath, { recursive: true });

    for (const target of thumbnailFormats) {
      const outputPath = path.join(outDir, target.fileName);
      console.log(`🖼️  Rendering episode ${episodeNumber} (${target.composition}) to ${outputPath}`);
      await execFileAsync(process.execPath, [REMOTION_CLI, 'still', target.composition, outputPath], {
        maxBuffer: 1024 * 1024 * 20,
      });
      await fs.copyFile(outputPath, path.join(versionPath, target.fileName));
    }
    await fs.writeFile(
      path.join(versionPath, 'manifest.json'),
      `${JSON.stringify({
        episodeNumber,
        generatedAt: new Date().toISOString(),
        files: thumbnailFormats.map((target) => target.fileName),
      }, null, 2)}\n`,
      'utf8',
    );
    console.log(`✅ Saved thumbnail generation ${versionName} to ${versionPath}`);
    return;
  }

  if (stillTarget) {
    const outputPath = path.join(outDir, stillTarget.fileName);
    console.log(`🖼️  Rendering episode ${episodeNumber} (${stillTarget.composition}) to ${outputPath}`);
    await execFileAsync(process.execPath, [REMOTION_CLI, 'still', stillTarget.composition, outputPath], {
      maxBuffer: 1024 * 1024 * 20,
    });
    return;
  }

  for (const target of targets) {
    const outputPath = path.join(outDir, target.fileName(resolution));
    const scale = getResolutionScale(resolution, target.orientation);
    console.log(`🎞️  Rendering episode ${episodeNumber} (${target.composition}) to ${outputPath}`);
    await renderWithProgress(
      [
        'render',
        target.composition,
        outputPath,
        `--scale=${scale}`,
        '--codec=h264',
        '--crf=18',
      ],
    );
  }
  } finally {
    if (originalCurrentEpisode !== null) {
      await fs.writeFile(currentEpisodePath, originalCurrentEpisode);
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
