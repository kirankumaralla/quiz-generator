import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { validateEpisode } from './episode-validation.mjs';
import { createAiProviders } from './ai-providers.mjs';
import { selectMusicTrack } from './music-track.mjs';

const { generateJson } = createAiProviders();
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
  const options = { topic: undefined, outputPath: 'src/data/episode.json', historyPath: 'src/data/question-history.json', draft: false, format: 'standard', visuals: undefined, noExistingContext: false };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--draft') {
      options.draft = true;
    } else if (arg === '--no-existing-context') {
      options.noExistingContext = true;
    } else if (arg === '--output' || arg === '--history' || arg === '--format' || arg === '--visuals') {
      const value = args[++i];
      if (!value || value.startsWith('--')) {
        throw new Error(`${arg} requires a file path.`);
      }
      if (arg === '--output') options.outputPath = value;
      else if (arg === '--history') options.historyPath = value;
      else if (arg === '--format') options.format = value;
      else options.visuals = value;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option "${arg}".`);
    } else if (!options.topic) {
      options.topic = arg;
    } else {
      throw new Error(`Unexpected argument "${arg}".`);
    }
  }

  if (!['standard', 'picture-guess'].includes(options.format)) throw new Error('Choose --format standard or picture-guess.');
  options.visuals ??= options.format === 'picture-guess' ? 'image' : 'emoji';
  if (!['emoji', 'image', 'mixed'].includes(options.visuals)) throw new Error('Choose --visuals emoji, image, or mixed.');
  if (options.format === 'standard' && options.visuals !== 'emoji') throw new Error('--visuals image requires --format picture-guess.');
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
    subscribePrompt: parsed.subscribePrompt,
    questions: parsed.questions.map((question, questionIndex) => {
      const mode = question.mode ?? question.type ?? (question.clue ? 'clue' : undefined);
      const rawTier = question.tier ?? question.difficulty;
      const tier = cliOptions.format === 'picture-guess' && typeof rawTier === 'string'
        ? rawTier.toUpperCase()
        : rawTier;
      if (typeof question.timerSec !== 'number' || !Number.isFinite(question.timerSec)) {
        throw new Error(`Question ${questionIndex + 1} must have a finite numeric timerSec; found ${JSON.stringify(question.timerSec)}.`);
      }
      const normalized = {
        ...question,
        mode,
        tier,
        timerSec: Math.max(question.timerSec, 4),
      };
      if (cliOptions.format === 'picture-guess' && Array.isArray(normalized.clue) &&
          normalized.clue.every((item) => typeof item === 'string')) {
        normalized.clue = normalized.clue.join(' ');
      }
      if (cliOptions.format === 'picture-guess' &&
          (cliOptions.visuals === 'image' || (cliOptions.visuals === 'mixed' && questionIndex % 2 === 1))) {
        normalized.clueImage = `images/episodes/episode-${String(episodeNumber).padStart(4, '0')}-clue-${String(questionIndex + 1).padStart(2, '0')}.png`;
      }
      delete normalized.type;
      delete normalized.difficulty;

      if (mode === 'odd-one-out') {
        normalized.grid = normalized.grid ?? normalized.emojis;
        delete normalized.emojis;
      }
      return normalized;
    }),
  };

  if (cliOptions.format === 'picture-guess') {
    episode.format = 'picture-guess';
    episode.clueVisuals = cliOptions.visuals;
    return episode;
  }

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
  let systemPrompt = await fs.readFile(path.resolve('scripts/system-prompt.txt'), 'utf-8');
  const pictureGuess = cliOptions.format === 'picture-guess';
  if (pictureGuess) {
    systemPrompt = `Create a family-friendly picture-guessing quiz. Return only a JSON object with episodeTitle, subtitle, questions, brainBreak, viewerChallenge, and subscribePrompt.
Generate exactly 30 different questions ordered as follows: 1-8 EASY (timerSec 4, revealSec 2); 9-16 MEDIUM (4.5, 2.2); 17-23 HARD (5, 2.5); 24-30 IMPOSSIBLE (5, 2.8).
Each question must have mode "clue", tier, a short prompt asking viewers to guess, clue containing 1-4 emojis, answer, ttsAnswer that says the full answer, timerSec, revealSec, and clueImagePrompt describing the same clues as generic objects, not logos, text, or copyrighted characters.
Do not reveal the answer in the prompt or image description. Make every clue fair, clear, recognizable, and relevant to the requested topic.
All 30 answers must be different. Never include alcoholic drinks, drugs, violence, or scary content. Keep the question prompt short and do not include emojis in it.
For titles or characters, use recognizable clues that genuinely match the work or name. Do not invent associations, use unrelated symbols, or mistake one animal or character for another. Add a short non-spoiler hint to the prompt when needed to distinguish similar answers. If unsure, choose another answer.
brainBreak must have title, durationSec 60, exactly four short, uncontroversial factual facts, challengeQuestion, challengeAnswer, and ttsText. Avoid specific historical firsts or production statistics unless certain.
viewerChallenge must be a difficult, fair, child-friendly multi-step logic or number puzzle with clear rules and exactly one verifiable solution. Provide the solution and a short explanation in its answer. The question appears before the quiz and the answer after it. Include an engaging subscribePrompt without promising a next-episode answer.`;
  }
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
  console.log(`🧠 Generating ${pictureGuess ? 30 : 20}-question episode for niche: "${topic}" [${phase}]...`);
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
  const state = history.topics[topic] ?? {
    episodeCount: 0,
    questions: [],
  };
  delete state.episodeTarget;
  history.topics[topic] = state;

  const oldQuestions = cliOptions.noExistingContext
    ? state.questions.map((signature) => signature.split('|').at(-1)).join('\n- ')
    : state.questions.join('\n- ');
  let parsed;
  let candidate;
  let uniqueQuestions;
  let validationFeedback = '';
  let repairCandidate;
  let replacementCandidate;
  const questionCount = pictureGuess ? 30 : 20;
  const topicInstruction = pictureGuess && ['World Cuisines', 'Food Science', 'Fast Food', 'Breakfast Foods'].includes(topic)
    ? 'Each answer must be the name of a specific food or dish, not the name of a country or cuisine.'
    : '';
  const initialPrompt = `Channel Name: "${CHANNEL_NAME.toUpperCase()}". Generate episode ${episodeNumber}: a ${questionCount}-question episode focused ONLY on: ${topic}.
${curriculumInstruction}
${topicInstruction}
Add a very challenging but fair "viewerChallenge" to be asked before the quiz and answered after it. Use a multi-step number puzzle or logic riddle requiring several deductions. State all rules clearly in child-friendly language, verify there is exactly one solution, and put that solution and a concise explanation in "answer". Do not put the answer in the question.
Make "subscribePrompt" a child-friendly invitation to like and subscribe, without promising the challenge answer in the next episode.
${pictureGuess ? 'All questions must use clue mode and visual emoji puzzles. The clues must be solvable, age-appropriate, and not give away the answer in the question text.' : `Follow this exact mode sequence within each difficulty tier: ${modeScheduleInstruction}. This creates 6-7 questions of each mode across the episode. Do not change the mode sequence.`}
For every question, use numeric timerSec and revealSec values exactly as listed in the system rules. Check each answer, correctIndex, ttsAnswer, clue pattern, grid, columns, and oddIndex for consistency before returning the JSON.
${pictureGuess ? 'For image clues describe generic visual objects, not copyrighted characters or logos. The image descriptions must not contain the answer as visible text.' : 'For clue questions about arithmetic, spell out the answer as a word and make a real no-vowel clue; never put the bare numeric answer in the clue.'}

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
    try {
      if (replacementCandidate) {
        candidate = replacementCandidate;
        replacementCandidate = null;
      } else {
        candidate = await generateJson({
          model: 'gpt-4o',
          temperature: attempt === 1 ? 0.4 : 0.2,
          validate: attempt === MAX_GENERATION_ATTEMPTS ? (result) => {
            if (!Array.isArray(result.questions) || result.questions.length !== questionCount ||
                !Array.isArray(result.brainBreak?.facts) || result.brainBreak.facts.length !== 4 ||
                !result.viewerChallenge?.question || !result.viewerChallenge?.answer || !result.subscribePrompt) {
              throw new Error('Generated episode has an invalid structure.');
            }
            validateEpisode(normalizeEpisode(result, topic, episodeNumber, musicTrack), { allowAnswerReview: cliOptions.draft });
          } : undefined,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        });
      }
      parsed = candidate;
      if (!Array.isArray(parsed.questions) || parsed.questions.length !== questionCount) {
        throw new Error(`Generated episode does not contain exactly ${questionCount} questions.`);
      }
      if (!parsed.brainBreak?.facts || parsed.brainBreak.facts.length !== 4) {
        throw new Error('Generated episode is missing a 4-fact brain break.');
      }
      if (!parsed.viewerChallenge?.question || !parsed.viewerChallenge?.answer || !parsed.subscribePrompt) {
        throw new Error('Generated episode is missing the viewer challenge or subscribe prompt.');
      }
      parsed = normalizeEpisode(parsed, topic, episodeNumber, musicTrack);
      uniqueQuestions = parsed.questions.map(questionSignature);
      validateEpisode(parsed, { allowAnswerReview: cliOptions.draft });
      if (pictureGuess && parsed.questions.some((question) =>
        /\b(beer|wine|alcohol|liquor|whiskey|vodka|cigarette|drugs)\b/i.test(
          [question.prompt, question.clueImagePrompt, question.answer].join(' '),
        ) || /🍺|🍷|🍸|🍹|🥂|🍾/.test(question.clue)
      )) throw new Error('Remove alcohol, tobacco, and drugs from the picture clues.');
    } catch (error) {
      if (error instanceof AggregateError || error.cause) throw error;
      console.log(`♻️  Invalid question data detected; retrying (${attempt}/${MAX_GENERATION_ATTEMPTS})...`);
      const errorMessage = error.message ?? String(error);
      console.log(errorMessage);
      validationFeedback = errorMessage.replace(/^Episode validation failed:\s*/, '').replace(/\n- /g, '\n');
      if (candidate && typeof candidate === 'object' &&
          Array.isArray(candidate.questions) && candidate.questions.length === questionCount) {
        repairCandidate = candidate;
      } else {
        repairCandidate = undefined;
      }
      parsed = null;
      continue;
    }

    const oldSignatures = new Set(pictureGuess
      ? state.questions.map((signature) => signature.split('|').at(-1))
      : state.questions);
    const seen = new Map();
    const duplicateIndexes = new Set();
    uniqueQuestions.forEach((signature, index) => {
      const key = pictureGuess ? normalizeText(parsed.questions[index].answer) : signature;
      if (oldSignatures.has(key)) {
        duplicateIndexes.add(index);
      } else if (seen.has(key)) {
        duplicateIndexes.add(index);
      } else {
        seen.set(key, index);
      }
    });
    if (!duplicateIndexes.size) break;

    if (cliOptions.draft) {
      console.warn(`⚠️  Draft contains repeated question signatures at questions ${[...duplicateIndexes].map((index) => index + 1).join(', ')}; retained for manual review.`);
      break;
    }

    const duplicateQuestions = [...duplicateIndexes].sort((a, b) => a - b).map((index) => index + 1);
    console.log(`♻️  Repeated questions detected; retrying (${attempt}/${MAX_GENERATION_ATTEMPTS})...`);
    validationFeedback = `Questions ${duplicateQuestions.join(', ')} repeat ${pictureGuess ? 'an answer' : 'an existing question by prompt and answer'}. Replace only the repeated questions with unique questions and answers. Previously used answers to avoid:\n- ${oldQuestions || 'None'}`;
    if (pictureGuess && attempt < MAX_GENERATION_ATTEMPTS) {
      const indexes = [...duplicateIndexes].sort((a, b) => a - b);
      const replacementData = await generateJson({
        model: 'gpt-4o',
        temperature: 0.4,
        validate: (result) => {
          if (!Array.isArray(result.questions) || result.questions.length !== indexes.length) {
            throw new Error('Replacement generation returned an incorrect number of questions.');
          }
        },
        messages: [
          { role: 'system', content: 'Return JSON with a questions array containing only the requested replacement questions. Each must include mode, tier, prompt, clue (emoji string), answer, ttsAnswer, timerSec, revealSec, and clueImagePrompt. Use safe, original, generic image clues without text or character likenesses.' },
          { role: 'user', content: `Topic: ${topic}. Replace ${indexes.length} questions in the same order with new, accurate, child-friendly picture clues. Each answer must be different from all these: ${[...oldSignatures, ...parsed.questions.map((q) => normalizeText(q.answer))].join(', ')}. Preserve the tier and timing for each replacement: ${JSON.stringify(indexes.map((index) => ({ tier: parsed.questions[index].tier, timerSec: parsed.questions[index].timerSec, revealSec: parsed.questions[index].revealSec })))}. ${topicInstruction}` },
        ],
      });
      if (!Array.isArray(replacementData.questions) || replacementData.questions.length !== indexes.length) {
        throw new Error('Replacement generation returned an incorrect number of questions.');
      }
      replacementCandidate = structuredClone(parsed);
      indexes.forEach((index, replacementIndex) => {
        const original = replacementCandidate.questions[index];
        replacementCandidate.questions[index] = {
          ...replacementData.questions[replacementIndex],
          mode: 'clue',
          tier: original.tier,
          timerSec: original.timerSec,
          revealSec: original.revealSec,
        };
      });
      continue;
    }
    repairCandidate = parsed;
    parsed = null;
  }

  if (!parsed) throw new Error(`Could not generate ${questionCount} unique questions after ${MAX_GENERATION_ATTEMPTS} attempts.`);

  if (pictureGuess && !cliOptions.draft) {
    const reviewResult = await generateJson({
      model: 'gpt-4o',
      temperature: 0,
      validate: (result) => {
        if (!Array.isArray(result.issues) || result.issues.some((issue) => typeof issue !== 'string')) {
          throw new Error('Picture-guess review returned an invalid issues list.');
        }
      },
      messages: [
        {
          role: 'system',
          content: 'Review a children\'s picture quiz critically. Return JSON {"issues": ["..."]}. Flag wrong or unrelated emoji, image descriptions inconsistent with the emoji, vague clues unlikely to identify the stated answer, repeated answers, inappropriate content, and questionable factual claims. Identify question numbers and concrete corrections. Return an empty issues array only if all 30 questions and facts are accurate and clear.',
        },
        { role: 'user', content: JSON.stringify({ topic, questions: parsed.questions, brainBreak: parsed.brainBreak }) },
      ],
    });
    if (!Array.isArray(reviewResult.issues) || reviewResult.issues.some((issue) => typeof issue !== 'string')) {
      throw new Error('Picture-guess review returned an invalid issues list.');
    }
    parsed.pictureReviewIssues = reviewResult.issues;
    if (reviewResult.issues.length) {
      console.warn(`Picture-guess review flagged ${reviewResult.issues.length} issue(s); review the episode before production.`);
    }
  }

  const outPath = EPISODE_PATH;
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, JSON.stringify(parsed, null, 2));

  if (!cliOptions.draft && outPath === path.resolve('src/data/episode.json')) {
    console.log('🖼️  Preparing episode artwork and thumbnails...');
    if (pictureGuess && cliOptions.visuals !== 'emoji') {
      await runNodeScript('generate-clue-images.mjs', [], outPath);
    }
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
