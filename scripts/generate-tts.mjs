import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import OpenAI from 'openai';
import { validateEpisodeFile } from './episode-validation.mjs';

const execFileAsync = promisify(execFile);
const EPISODE_PATH = path.resolve(process.env.EPISODE_PATH ?? 'src/data/episode.json');
const TTS_ROOT = path.resolve('public/audio/tts');
const SHARED_TTS_CACHE = path.join(TTS_ROOT, '.cache');

const TTS_PROVIDER = (process.env.TTS_PROVIDER ?? 'kokoro').toLowerCase();
const VOICE = TTS_PROVIDER === 'kokoro'
  ? process.env.KOKORO_VOICE ?? 'bf_alice'
  : process.env.OPENAI_TTS_VOICE ?? 'nova';
const MODEL = TTS_PROVIDER === 'kokoro'
  ? process.env.KOKORO_MODEL ?? 'onnx-community/Kokoro-82M-v1.0-ONNX'
  : 'tts-1-hd';
const AUDIO_EXTENSION = TTS_PROVIDER === 'kokoro' ? 'wav' : 'mp3';
const KOKORO_SPEED = Number(process.env.KOKORO_SPEED ?? '1.1');
const PROMO_TTS_SPEED = 0.45;
const PROMO_CTA_TTS_SPEED = 1.3;
const KOKORO_DTYPE = process.env.KOKORO_DTYPE ?? 'q8';
const KOKORO_DEVICE = process.env.KOKORO_DEVICE ?? 'cpu';

async function findFfprobe() {
  if (process.env.FFPROBE_PATH) return process.env.FFPROBE_PATH;

  const remotionDir = path.resolve('node_modules/@remotion');
  const packages = await fs.readdir(remotionDir);
  const prefix = `compositor-${process.platform}-${process.arch}`;
  for (const packageName of packages) {
    if (!packageName.startsWith(prefix)) continue;
    const executable = path.join(
      remotionDir,
      packageName,
      process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe',
    );
    try {
      await fs.access(executable);
      return executable;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  throw new Error(`Could not find ffprobe in ${remotionDir}. Set FFPROBE_PATH to its executable.`);
}

async function getAudioDurationSeconds(audioPath) {
  const ffprobe = await findFfprobe();
  const { stdout } = await execFileAsync(ffprobe, [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    audioPath,
  ]);
  const duration = Number(stdout.trim());
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error(`Could not read a valid audio duration for ${audioPath}.`);
  }
  return duration;
}

function hashText(text, speedOverride) {
  const speedKey = speedOverride === undefined ? '' : `:speed:${speedOverride}`;
  return crypto.createHash('sha256')
    .update(`${TTS_PROVIDER}:${MODEL}:${VOICE}:${KOKORO_SPEED}:${KOKORO_DTYPE}:${text}${speedKey}`)
    .digest('hex');
}

async function createTtsEngine() {
  if (TTS_PROVIDER === 'kokoro') {
    if (!Number.isFinite(KOKORO_SPEED) || KOKORO_SPEED <= 0) {
      throw new Error(`Invalid KOKORO_SPEED "${process.env.KOKORO_SPEED}".`);
    }
    const { KokoroTTS } = await import('kokoro-js');
    const tts = await KokoroTTS.from_pretrained(MODEL, {
      dtype: KOKORO_DTYPE,
      device: KOKORO_DEVICE,
    });
    return {
      async synthesize(text, outFile, speedOverride) {
        const audio = await tts.generate(text, { voice: VOICE, speed: speedOverride ?? KOKORO_SPEED });
        await audio.save(outFile);
      },
    };
  }
  if (TTS_PROVIDER !== 'openai') {
    throw new Error(`Unsupported TTS_PROVIDER "${TTS_PROVIDER}". Use "openai" or "kokoro".`);
  }
  if (!process.env.OPENAI_API_KEY) throw new Error('Missing OPENAI_API_KEY');
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return {
    async synthesize(text, outFile, speedOverride) {
      const audio = await openai.audio.speech.create({
        model: 'tts-1-hd',
        voice: VOICE,
        input: text,
        speed: speedOverride ?? 1.12,
        response_format: 'mp3',
      });
      await fs.writeFile(outFile, Buffer.from(await audio.arrayBuffer()));
    },
  };
}

function resolveAnswerSpeech(q) {
  if (q.ttsAnswer) return q.ttsAnswer;
  if (q.mode === 'multiple-choice') {
    const letters = ['A', 'B', 'C', 'D'];
    return `It's ${letters[q.correctIndex]}, ${q.options[q.correctIndex]}!`;
  }
  if (q.mode === 'odd-one-out') {
    const row = Math.floor(q.oddIndex / q.columns) + 1;
    const col = (q.oddIndex % q.columns) + 1;
    return `Found it! Row ${row}, column ${col}.`;
  }
  return `It's ${q.answer}!`;
}

async function synthesizeToFile(engine, text, outFile, cache, cacheKey, speedOverride) {
  const digest = hashText(text, speedOverride);
  const extension = path.extname(outFile).slice(1);
  const sharedCachePath = path.join(SHARED_TTS_CACHE, `${digest}.${extension}`);
  const [fileExists, sharedCacheExists] = await Promise.all([
    fileExistsAt(outFile),
    fileExistsAt(sharedCachePath),
  ]);
  if (fileExists && cache[cacheKey] === digest) {
    if (!sharedCacheExists) {
      await fs.mkdir(SHARED_TTS_CACHE, { recursive: true });
      await fs.copyFile(outFile, sharedCachePath);
    }
    console.log(`⏭️  Cached: ${path.basename(outFile)}`);
    return;
  }

  if (sharedCacheExists) {
    await fs.copyFile(sharedCachePath, outFile);
    cache[cacheKey] = digest;
    console.log(`♻️  Reused shared audio: ${path.basename(outFile)}`);
    return;
  }

  console.log(`🎙️  Generating: ${path.basename(outFile)} -> "${text}"`);
  await engine.synthesize(text, outFile, speedOverride);
  await fs.mkdir(SHARED_TTS_CACHE, { recursive: true });
  await fs.copyFile(outFile, sharedCachePath);
  cache[cacheKey] = digest;
}

async function fileExistsAt(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function main() {
  const engine = await createTtsEngine();

  const episode = await validateEpisodeFile();
  const episodeNumber = episode.episodeNumber ?? 1;
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) {
    throw new Error(`Invalid episode number: ${episodeNumber}`);
  }
  const episodeDir = path.join(TTS_ROOT, `episode-${String(episodeNumber).padStart(4, '0')}`);
  const cacheManifestPath = path.join(episodeDir, '.tts-cache.json');
  await fs.mkdir(episodeDir, { recursive: true });

  let cache = {};
  try {
    cache = JSON.parse(await fs.readFile(cacheManifestPath, 'utf-8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  for (let i = 0; i < episode.questions.length; i++) {
    const q = episode.questions[i];
    await synthesizeToFile(engine, q.ttsPrompt ?? q.prompt, path.join(episodeDir, `q-${i}-prompt.${AUDIO_EXTENSION}`), cache, `q-${i}-prompt`);
    await synthesizeToFile(engine, resolveAnswerSpeech(q), path.join(episodeDir, `q-${i}-answer.${AUDIO_EXTENSION}`), cache, `q-${i}-answer`);
  }

  const welcomeText = `Welcome to ${episode.channelName}! Today's topic is ${episode.topic ?? 'amazing knowledge'}, and this is episode ${episodeNumber}: ${episode.episodeTitle} ${episode.subtitle}. Get ready to play, learn, and take on the challenge. Let's get started!`;
  const welcomePath = path.join(episodeDir, `welcome-intro.${AUDIO_EXTENSION}`);
  await synthesizeToFile(engine, welcomeText, welcomePath, cache, 'welcome-intro');
  episode.introSec = Math.max(
    episode.introSec ?? 0,
    (await getAudioDurationSeconds(welcomePath)) + 0.35,
  );

  if (episode.brainBreak?.facts?.length) {
    const introPath = path.join(episodeDir, `brain-break-intro.${AUDIO_EXTENSION}`);
    await synthesizeToFile(
      engine,
      "Now, it's time for a brain break!",
      introPath,
      cache,
      'brain-break-intro',
    );
    const introDuration = await getAudioDurationSeconds(introPath);

    const factDurations = [];
    for (let i = 0; i < episode.brainBreak.facts.length; i++) {
      const audioPath = path.join(episodeDir, `brain-break-${i}.${AUDIO_EXTENSION}`);
      await synthesizeToFile(
        engine,
        episode.brainBreak.facts[i],
        audioPath,
        cache,
        `brain-break-${i}`,
      );
      factDurations.push(await getAudioDurationSeconds(audioPath));
    }

    const challengeText =
      `Here's a challenge: ${episode.brainBreak.challengeQuestion} The answer is ${episode.brainBreak.challengeAnswer}.`;
    const challengePath = path.join(episodeDir, `brain-break-challenge.${AUDIO_EXTENSION}`);
    await synthesizeToFile(
      engine,
      challengeText,
      challengePath,
      cache,
      'brain-break-challenge',
    );
    const resumePath = path.join(episodeDir, `quiz-resume.${AUDIO_EXTENSION}`);
    await synthesizeToFile(
      engine,
      'And now, back to the quiz!',
      resumePath,
      cache,
      'quiz-resume',
    );
    const resumeDuration = await getAudioDurationSeconds(resumePath);

    episode.brainBreak.ttsIntroDurationSec = introDuration;
    episode.brainBreak.ttsSegmentDurationsSec = factDurations;
    episode.brainBreak.ttsChallengeDurationSec = await getAudioDurationSeconds(challengePath);
    episode.brainBreak.ttsResumeDurationSec = resumeDuration;
    episode.brainBreak.durationSec =
      introDuration +
      factDurations.reduce((sum, duration) => sum + duration, 0) +
      episode.brainBreak.ttsChallengeDurationSec +
      resumeDuration;
  }

  const promoNarration = `Hey, curious minds! Welcome to ${episode.channelName}, where learning turns into a challenge. Tomorrow, get ready for ${episode.topic ?? 'Amazing Knowledge'}! In our next episode, ${episode.episodeTitle} ${episode.subtitle}. We'll test your knowledge with quick-fire puzzles, clever clues, and fun facts that might surprise you. Think you can spot the answer before the reveal? Gather your friends, play along, and see how many questions you can get right. Every episode brings a new adventure to learn, think, and have fun together. At ${episode.channelName}, every round is made to keep you curious. Start with a warm-up, then work your way through trickier questions as you play. Take a moment to think, trust your best guess, and celebrate every right answer. It is not just about getting the answer; it is about discovering something new along the way. Maybe you already know a lot about ${episode.topic ?? 'Amazing Knowledge'}, or maybe you are ready to learn a surprising fact. Either way, this episode is for you. Challenge a sibling, a parent, or a friend, then compare your scores when you are done. No pressure—just bring your curiosity and have fun.`;
  await synthesizeToFile(
    engine,
    promoNarration,
    path.join(episodeDir, `episode-promo.${AUDIO_EXTENSION}`),
    cache,
    'episode-promo',
    PROMO_TTS_SPEED
  );

  const promoCta = `Before you go, like this video, follow ${episode.channelName}, and subscribe so you don't miss tomorrow's ${episode.topic ?? 'Amazing Knowledge'} episode. Turn on notifications and join us for the next challenge!`;
  await synthesizeToFile(
    engine,
    promoCta,
    path.join(episodeDir, `episode-promo-cta.${AUDIO_EXTENSION}`),
    cache,
    'episode-promo-cta',
    PROMO_CTA_TTS_SPEED
  );

  if (episode.viewerChallenge?.question) {
    const previousReveal = episode.previousViewerChallenge
      ? `The answer to last episode's challenge was ${episode.previousViewerChallenge.answer}. `
      : '';
    await synthesizeToFile(
      engine,
      `${previousReveal}Here's your challenge: ${episode.viewerChallenge.question} Leave your answer in the comments, and we'll reveal it next episode!`,
      path.join(episodeDir, `viewer-challenge.${AUDIO_EXTENSION}`),
      cache,
      'viewer-challenge'
    );
    episode.viewerChallengeDurationSec =
      (await getAudioDurationSeconds(path.join(episodeDir, `viewer-challenge.${AUDIO_EXTENSION}`))) + 0.35;
  }

  if (episode.subscribePrompt) {
    const subscribePath = path.join(episodeDir, `subscribe-prompt.${AUDIO_EXTENSION}`);
    await synthesizeToFile(
      engine,
      `Thanks for watching and playing with ${episode.channelName}! ${episode.subscribePrompt}`,
      subscribePath,
      cache,
      'subscribe-prompt'
    );
    episode.subscribePromptDurationSec = (await getAudioDurationSeconds(subscribePath)) + 0.35;
  }

  episode.ttsAudioExtension = AUDIO_EXTENSION;
  episode.ttsVoice = VOICE;
  await fs.writeFile(EPISODE_PATH, JSON.stringify(episode, null, 2));
  await fs.writeFile(cacheManifestPath, JSON.stringify(cache, null, 2));
  console.log(`✅ All TTS voiceovers ready with ${TTS_PROVIDER}/${VOICE}.`);
}

main().catch((err) => { console.error(err); process.exit(1); });
