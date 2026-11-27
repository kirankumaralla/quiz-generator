import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import OpenAI from 'openai';
import { validateEpisode } from './episode-validation.mjs';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const TOPICS_PATH = path.resolve('src/data/topics.json');
const ADVANCED_CURRICULUM_AFTER_EPISODES = 30;
const MAX_GENERATION_ATTEMPTS = 6;
const CHANNEL_NAME = 'Quiz Kitz';
const CHANNEL_LOGO = 'images/brand/quiz-kitz-logo-transparent.png';

function runNodeScript(scriptName, args, episodePath) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [path.resolve('scripts', scriptName), ...args],
      {
        cwd: path.resolve('.'),
        env: { ...process.env, EPISODE_PATH: episodePath },
        stdio: 'inherit',
        windowsHide: true,
      },
    );
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`${scriptName} exited with code ${code}.`));
      }
    });
  });
}

function parseCommandLineArguments(args) {
  const options = { topic: undefined, outputPath: 'src/data/episode.json', historyPath: 'src/data/question-history.json', draft: false };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--draft') {
      options.draft = true;
    } else if (arg === '--output' || arg === '--history') {
      const value = args[++i];
      if (!value || value.startsWith('--')) {
        throw new Error(`${arg} requires a file path.`);
      }
      if (arg === '--output') options.outputPath = value;
      else options.historyPath = value;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option "${arg}".`);
    } else if (!options.topic) {
      options.topic = arg;
    } else {
      throw new Error(`Unexpected argument "${arg}".`);
    }
  }

  options.outputPath = path.resolve(options.outputPath);
  options.historyPath = path.resolve(options.historyPath);
  return options;
}

const cliOptions = parseCommandLineArguments(process.argv.slice(2));
const HISTORY_PATH = cliOptions.historyPath;
const EPISODE_PATH = cliOptions.outputPath;

const ELEMENTARY_TOPICS = new Set([
  'Math',
  'Addition and Subtraction',
  'Shapes and Patterns',
  'Wild Cats',
  'Dogs',
  'Birds',
  'Dinosaurs',
  'Prehistoric Creatures',
  'Ocean Animals',
  'Marine Biology',
  'Plants',
  'Human Anatomy',
  'Earth Science',
  'Volcanoes',
  'Extreme Weather',
  'Natural Disasters',
  'World Oceans',
  'Solar System',
  'Moon Missions',
  'Inventions',
  'Transportation',
  'Cars',
  'Airplanes',
  'Ships',
  'Cartoons',
  'Animated Movies',
  'Disney Characters',
  'Board Games',
  'LEGO',
  'Sports',
  'Basketball',
  'Baseball',
  'Tennis',
  'Famous Landmarks',
  'World Capitals',
  'US States',
  'National Flags',
  'World Rivers',
  'World Islands',
]);

function normalizeText(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function questionSignature(question) {
  const answer = question.mode === 'odd-one-out'
    ? `${question.ttsAnswer ?? ''} ${question.grid?.[question.oddIndex] ?? ''}`
    : question.answer ?? (question.options?.[question.correctIndex] ?? '');
  return `${normalizeText(question.prompt)}|${normalizeText(answer)}`;
}

function buildQuestionModeSchedule(episodeNumber) {
  const tierOrder = ['EASY', 'MEDIUM', 'HARD', 'IMPOSSIBLE'];
  const modeOrder = ['clue', 'multiple-choice', 'odd-one-out'];

  return tierOrder.flatMap((tier, tierIndex) =>
    Array.from({ length: 5 }, (_, slot) => ({
      tier,
      mode: modeOrder[(episodeNumber - 1 + tierIndex + slot) % modeOrder.length],
    })),
  );
}

function normalizeEpisode(parsed, topic, episodeNumber, musicTrack) {
  const episode = {
    channelName: CHANNEL_NAME,
    channelLogo: CHANNEL_LOGO,
    episodeNumber,
    musicTrack,
    topicImage: `images/episodes/episode-${String(episodeNumber).padStart(4, '0')}-topic.png`,
    episodeTitle: parsed.episodeTitle,
    subtitle: parsed.subtitle ?? 'Can You Beat Every Level?',
    topic,
    introSec: 3.5,
    outroSec: 9,
    answerDelaySec: 0.5,
    brainBreak: parsed.brainBreak,
    viewerChallenge: parsed.viewerChallenge,
    previousViewerChallenge: parsed.previousViewerChallenge,
    subscribePrompt: parsed.subscribePrompt,
    questions: parsed.questions.map((question, questionIndex) => {
      const mode = question.mode ?? question.type ?? (question.clue ? 'clue' : undefined);
      const tier = question.tier ?? question.difficulty;
      if (typeof question.timerSec !== 'number' || !Number.isFinite(question.timerSec)) {
        throw new Error(`Question ${questionIndex + 1} must have a finite numeric timerSec; found ${JSON.stringify(question.timerSec)}.`);
      }
      const normalized = {
        ...question,
        mode,
        tier,
        timerSec: Math.max(question.timerSec, 4),
      };
      delete normalized.type;
      delete normalized.difficulty;

      if (mode === 'odd-one-out') {
        normalized.grid = normalized.grid ?? normalized.emojis;
        delete normalized.emojis;
      }
      return normalized;
    }),
  };

  const modeSchedule = buildQuestionModeSchedule(episodeNumber);
  const tierOrder = ['EASY', 'MEDIUM', 'HARD', 'IMPOSSIBLE'];
  const questionsByTier = new Map(
    tierOrder.map((tier) => [tier, episode.questions.filter((question) => question.tier === tier)]),
  );
  const rotatedQuestions = [];

  for (const tier of tierOrder) {
    if (questionsByTier.get(tier).length !== 5) {
      throw new Error(`Generated episode must have exactly 5 ${tier} questions.`);
    }
  }

  for (const { tier, mode } of modeSchedule) {
    const tierQuestions = questionsByTier.get(tier);
    const questionIndex = tierQuestions.findIndex((question) => question.mode === mode);
    if (questionIndex === -1) {
      throw new Error(`Generated episode is missing a ${mode} question for the ${tier} tier.`);
    }
    rotatedQuestions.push(tierQuestions.splice(questionIndex, 1)[0]);
  }

  episode.questions = rotatedQuestions;
  return episode;
}

async function selectMusicTrack(previousTrack) {
  const musicDir = path.resolve('public/audio/bg-music');
  const availableFiles = new Set(await fs.readdir(musicDir));
  const trackFiles = [
    availableFiles.has('bg-music1.mp3') ? 'bg-music1.mp3' : 'bg-music.mp3',
    availableFiles.has('bg-music2.mp3') ? 'bg-music2.mp3' : 'bg-music.mp3',
    availableFiles.has('bg-music3.mp3') ? 'bg-music3.mp3' : 'bg-music.mp3',
    availableFiles.has('bg-music4.mp3') ? 'bg-music4.mp3' : 'bg-music.mp3',
  ].filter((fileName) => availableFiles.has(fileName));
  if (!trackFiles.length) throw new Error(`No background music tracks 1-4 found in ${musicDir}.`);

  const alternatives = trackFiles.length > 1
    ? trackFiles.filter((fileName) => `audio/${fileName}` !== previousTrack)
    : trackFiles;
  const selectedFile = alternatives[Math.floor(Math.random() * alternatives.length)];
  return `audio/bg-music/${selectedFile}`;
}

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf-8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return fallback;
  }
}

async function selectTopic(requestedTopic, topics, history) {
  if (requestedTopic) {
    if (!topics.some((topic) => normalizeText(topic) === normalizeText(requestedTopic))) {
      throw new Error(`Unknown topic "${requestedTopic}". Choose one from src/data/topics.json.`);
    }

    const exactTopic = topics.find((topic) => normalizeText(topic) === normalizeText(requestedTopic));
    return exactTopic;
  }

  if (!topics.length) throw new Error('No topics found in src/data/topics.json.');

  const totalEpisodes = Object.values(history.topics).reduce(
    (total, state) => total + (state.episodeCount ?? 0),
    0,
  );
  const phaseTopics =
    totalEpisodes < ADVANCED_CURRICULUM_AFTER_EPISODES
      ? topics.filter((topic) => ELEMENTARY_TOPICS.has(topic))
      : topics;

  const pool = phaseTopics.length ? phaseTopics : topics;
  history.recentTopics ??= [];
  const recentSet = new Set(history.recentTopics);
  const notRecentlyUsed = pool.filter((topic) => !recentSet.has(topic));
  const candidates = notRecentlyUsed.length ? notRecentlyUsed : pool;

  const fewestEpisodes = Math.min(...candidates.map((topic) => history.topics[topic]?.episodeCount ?? 0));
  const nextTopics = candidates.filter((topic) => (history.topics[topic]?.episodeCount ?? 0) === fewestEpisodes);
  return nextTopics[Math.floor(Math.random() * nextTopics.length)];
}

async function generateEpisode() {
  const systemPrompt = await fs.readFile(path.resolve('scripts/system-prompt.txt'), 'utf-8');
  const topics = await readJson(TOPICS_PATH, []);
  const history = await readJson(HISTORY_PATH, { topics: {} });
  const previousEpisode = await readJson(EPISODE_PATH, {});
  history.topics ??= {};
  history.recentTopics ??= [];
  history.previousViewerChallenge ??= null;

  const topic = await selectTopic(cliOptions.topic, topics, history);
  const totalEpisodes = Object.values(history.topics).reduce(
    (total, state) => total + (state.episodeCount ?? 0),
    0,
  );
  const episodeNumber = totalEpisodes + 1;
  const musicTrack = await selectMusicTrack(
    history.lastMusicTrack ?? previousEpisode.musicTrack ?? 'audio/bg-music.mp3',
  );
  const phase =
    totalEpisodes < ADVANCED_CURRICULUM_AFTER_EPISODES
      ? 'ELEMENTARY (grades 2-4)'
      : 'ADVANCED';
  console.log(`🧠 Generating 20-question episode for niche: "${topic}" [${phase}]...`);
  const curriculumInstruction =
    totalEpisodes < ADVANCED_CURRICULUM_AFTER_EPISODES
      ? 'Keep the facts and clues especially clear for grades 2-4: use simple vocabulary, foundational concepts, and familiar examples.'
      : 'The channel has finished the elementary starter curriculum; questions may now use broader, deeper, or more advanced facts.';
  const modeScheduleInstruction = ['EASY', 'MEDIUM', 'HARD', 'IMPOSSIBLE']
    .map((tier) => {
      const modes = buildQuestionModeSchedule(episodeNumber)
        .filter((entry) => entry.tier === tier)
        .map((entry) => entry.mode);
      return `${tier}: ${modes.join(', ')}`;
    })
    .join('; ');
  const previousChallengeInstruction = history.previousViewerChallenge
    ? `Reveal the previous episode's viewer challenge answer at the end:
Previous question: ${history.previousViewerChallenge.question}
Previous answer: ${history.previousViewerChallenge.answer}
Set "previousViewerChallenge" to an object with "question" and "answer".`
    : 'Set "previousViewerChallenge" to null because this is the first episode with the feature.';

  const state = history.topics[topic] ?? {
    episodeCount: 0,
    questions: [],
  };
  delete state.episodeTarget;
  history.topics[topic] = state;

  const oldQuestions = state.questions.join('\n- ');
  let parsed;
  let candidate;
  let uniqueQuestions;
  let validationFeedback = '';
  let repairCandidate;
  const initialPrompt = `Channel Name: "${CHANNEL_NAME.toUpperCase()}". Generate episode ${episodeNumber}: a 20-question episode focused ONLY on: ${topic}.
${curriculumInstruction}
${previousChallengeInstruction}
At the end, add a challenging but fair "viewerChallenge" that makes viewers want to solve it and return for the next episode's answer reveal. Prefer a multi-step math trick, number puzzle, or logic riddle over an easy fact question. State all rules clearly and provide one verifiable "answer". Keep it child-appropriate, use 1-2 short sentences, and DO NOT reveal the answer in this episode.
Make "subscribePrompt" an exciting child-friendly hook that asks viewers to like and subscribe, turn on notifications, and return for the next episode to learn the answer and next challenge.
Follow this exact mode sequence within each difficulty tier: ${modeScheduleInstruction}. This creates 6-7 questions of each mode across the episode. Do not change the mode sequence.
For every question, use numeric timerSec and revealSec values exactly as listed in the system rules. Check each answer, correctIndex, ttsAnswer, clue pattern, grid, columns, and oddIndex for consistency before returning the JSON.
For clue questions about arithmetic, spell out the answer as a word and make a real no-vowel clue; never put the bare numeric answer in the clue.

DO NOT repeat any of these previous prompts or answers:
- ${oldQuestions || 'None'}

Create substantially different questions, facts, clues, answer choices, and episode title. Include the brain break, viewer challenge, and subscribe prompt required by the system prompt.`;

  for (let attempt = 1; attempt <= MAX_GENERATION_ATTEMPTS; attempt++) {
    const userPrompt = repairCandidate
      ? `Repair this episode JSON for episode ${episodeNumber} about "${topic}". Keep every valid question and all episode content unchanged; only correct the reported issues. Return the complete corrected JSON object, not an explanation.

Validation issues:
- ${validationFeedback}

Candidate JSON:
${JSON.stringify(repairCandidate)}`
      : initialPrompt;
    const response = await openai.chat.completions.create({
      model: 'gpt-4o',
      response_format: { type: 'json_object' },
      temperature: attempt === 1 ? 0.4 : 0.2,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    });

    try {
      candidate = JSON.parse(response.choices[0].message.content);
      parsed = candidate;
      if (!Array.isArray(parsed.questions) || parsed.questions.length !== 20) {
        throw new Error('Generated episode does not contain exactly 20 questions.');
      }
      if (!parsed.brainBreak?.facts || parsed.brainBreak.facts.length !== 4) {
        throw new Error('Generated episode is missing a 4-fact brain break.');
      }
      if (!parsed.viewerChallenge?.question || !parsed.subscribePrompt) {
        throw new Error('Generated episode is missing the viewer challenge or subscribe prompt.');
      }
      parsed = normalizeEpisode(parsed, topic, episodeNumber, musicTrack);
      uniqueQuestions = parsed.questions.map(questionSignature);
      validateEpisode(parsed, { allowAnswerReview: cliOptions.draft });
    } catch (error) {
      console.log(`♻️  Invalid question data detected; retrying (${attempt}/${MAX_GENERATION_ATTEMPTS})...`);
      const errorMessage = error.message ?? String(error);
      console.log(errorMessage);
      validationFeedback = errorMessage.replace(/^Episode validation failed:\s*/, '').replace(/\n- /g, '\n');
      if (candidate && typeof candidate === 'object') {
        repairCandidate = candidate;
      }
      parsed = null;
      continue;
    }

    const oldSignatures = new Set(state.questions);
    const seen = new Map();
    const duplicateIndexes = new Set();
    uniqueQuestions.forEach((signature, index) => {
      if (oldSignatures.has(signature)) {
        duplicateIndexes.add(index);
      } else if (seen.has(signature)) {
        duplicateIndexes.add(index);
        duplicateIndexes.add(seen.get(signature));
      } else {
        seen.set(signature, index);
      }
    });
    if (!duplicateIndexes.size) break;

    if (cliOptions.draft) {
      console.warn(`⚠️  Draft contains repeated question signatures at questions ${[...duplicateIndexes].map((index) => index + 1).join(', ')}; retained for manual review.`);
      break;
    }

    const duplicateQuestions = [...duplicateIndexes].sort((a, b) => a - b).map((index) => index + 1);
    console.log(`♻️  Repeated questions detected; retrying (${attempt}/${MAX_GENERATION_ATTEMPTS})...`);
    validationFeedback = `Questions ${duplicateQuestions.join(', ')} repeat an existing question by prompt and answer. Replace only the repeated questions with unique questions.`;
    repairCandidate = parsed;
    parsed = null;
  }

  if (!parsed) throw new Error(`Could not generate 20 unique questions after ${MAX_GENERATION_ATTEMPTS} attempts.`);

  const outPath = EPISODE_PATH;
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, JSON.stringify(parsed, null, 2));

  if (!cliOptions.draft && outPath === path.resolve('src/data/episode.json')) {
    console.log('🖼️  Preparing episode artwork and thumbnails...');
    await runNodeScript('generate-topic-image.mjs', [], outPath);
    await runNodeScript('generate-channel-logo.mjs', ['--optional'], outPath);
    await runNodeScript('generate-themed-channel-logo.mjs', [], outPath);
    await runNodeScript('render-episode.mjs', ['thumbnails'], outPath);
  }

  state.questions.push(...uniqueQuestions);
  state.episodeCount += 1;
  history.recentTopics = [
    topic,
    ...history.recentTopics.filter((recentTopic) => recentTopic !== topic),
  ].slice(0, 10);
  history.previousViewerChallenge = parsed.viewerChallenge;
  history.lastMusicTrack = musicTrack;
  await fs.writeFile(HISTORY_PATH, JSON.stringify(history, null, 2));

  console.log(`✅ Saved new episode "${parsed.episodeTitle}" to ${outPath}`);
  console.log(`🎬 Episode number: ${episodeNumber}; randomly selected music: ${parsed.musicTrack}`);
  console.log(`📚 "${topic}" episodes generated: ${state.episodeCount}`);
}

generateEpisode().catch((err) => { console.error(err); process.exit(1); });
