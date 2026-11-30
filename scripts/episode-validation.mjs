import fs from 'node:fs/promises';
import path from 'node:path';

export const EPISODE_PATH = path.resolve(process.env.EPISODE_PATH ?? 'src/data/episode.json');

function normalizeText(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseNumberWords(words) {
  const units = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
    ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
    seventeen: 17, eighteen: 18, nineteen: 19,
  };
  const tens = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  let total = 0;
  let current = 0;
  let foundNumber = false;

  for (const word of words) {
    if (/^\d+$/.test(word)) {
      current += Number(word);
      foundNumber = true;
    } else if (Object.prototype.hasOwnProperty.call(units, word)) {
      current += units[word];
      foundNumber = true;
    } else if (Object.prototype.hasOwnProperty.call(tens, word)) {
      current += tens[word];
      foundNumber = true;
    } else if (word === 'hundred') {
      current = Math.max(current, 1) * 100;
      foundNumber = true;
    } else if (word === 'thousand') {
      total += Math.max(current, 1) * 1000;
      current = 0;
      foundNumber = true;
    } else if (word !== 'and') {
      return null;
    }
  }

  return foundNumber ? total + current : null;
}

function containsNumericAnswer(text, phrase) {
  const targetWords = normalizeText(phrase).split(/\s+/).filter(Boolean);
  const targetValue = parseNumberWords(targetWords);
  if (targetValue === null) return false;

  const words = normalizeText(text).split(/\s+/).filter(Boolean);
  for (let start = 0; start < words.length; start++) {
    for (let end = start + 1; end <= words.length; end++) {
      if (parseNumberWords(words.slice(start, end)) === targetValue) return true;
    }
  }
  return false;
}

function containsPhrase(text, phrase) {
  const words = normalizeText(text).split(/\s+/).filter(Boolean);
  const target = normalizeText(phrase).split(/\s+/).filter(Boolean);
  if (!target.length) return false;
  if (words.some((_, index) =>
    target.every((word, offset) => words[index + offset] === word)
  )) {
    return true;
  }

  const compactTarget = target.join('');
  const containsCompactPhrase = words.some((_, start) => {
    let spoken = '';
    for (let end = start; end < words.length && spoken.length < compactTarget.length; end++) {
      spoken += words[end];
      if (spoken === compactTarget) return true;
    }
    return false;
  });
  return containsCompactPhrase || containsNumericAnswer(text, phrase);
}

export function validateEpisode(episode, { allowAnswerReview = false } = {}) {
  const errors = [];

  if (!episode || typeof episode !== 'object') {
    throw new Error('Episode JSON must contain an object.');
  }
  if (!Array.isArray(episode.questions)) {
    throw new Error('Episode must contain a questions array.');
  }
  for (const field of ['introNarration', 'kokoroVoice', 'openaiTtsVoice']) {
    if (episode[field] !== undefined &&
        (typeof episode[field] !== 'string' || !episode[field].trim())) {
      errors.push(`${field} must be a non-empty string when provided.`);
    }
  }
  if (episode.viewerChallenge != null &&
      (typeof episode.viewerChallenge.question !== 'string' || !episode.viewerChallenge.question.trim() ||
       typeof episode.viewerChallenge.answer !== 'string' || !episode.viewerChallenge.answer.trim())) {
    errors.push('Viewer challenge must include a non-empty question and answer.');
  }
  const pictureGuess = episode.format === 'picture-guess';
  const christmasSpecial = episode.format === 'christmas-special';
  const expectedQuestions = christmasSpecial ? 50 : pictureGuess ? 30 : 20;
  if (episode.questions.length !== expectedQuestions) {
    errors.push(`Episode must contain exactly ${expectedQuestions} questions (found ${episode.questions.length}).`);
  }

  const tiers = [
    ['EASY', 4, 2],
    ['MEDIUM', 4.5, 2.2],
    ['HARD', 5, 2.5],
    ['IMPOSSIBLE', 5, 2.8],
  ];

  const modeCounts = { clue: 0, 'multiple-choice': 0, 'odd-one-out': 0 };
  if (episode.format !== undefined && !['picture-guess', 'standard', 'christmas-special'].includes(episode.format)) {
    errors.push(`Unsupported episode format "${episode.format}".`);
  }
  if (pictureGuess && !['emoji', 'image', 'mixed'].includes(episode.clueVisuals)) {
    errors.push('Picture-guess episodes must specify clueVisuals as "emoji", "image", or "mixed".');
  }
  episode.questions.forEach((question, index) => {
    const label = `Question ${index + 1}`;
    if (!question.prompt || !question.ttsAnswer) {
      errors.push(`${label} is missing prompt or ttsAnswer.`);
    }

    if (question.mode === 'clue') {
      modeCounts.clue += 1;
      const answerText = String(question.answer ?? '');
      const answer = answerText.toUpperCase().replace(/[^A-Z]/g, '');
      const pattern = String(question.clue ?? '').toUpperCase();
      if (!answerText || !pattern.trim()) {
        errors.push(`${label} is missing clue or answer text.`);
      }
      if (!allowAnswerReview && !containsPhrase(question.ttsAnswer, answerText)) {
        errors.push(`${label} ttsAnswer "${question.ttsAnswer}" must say clue answer "${answerText}".`);
      }
      const wordPattern = pattern.replace(/\s+/g, '');
      if (pictureGuess && (episode.clueVisuals === 'image' || (episode.clueVisuals === 'mixed' && index % 2 === 1)) &&
          (typeof question.clueImagePrompt !== 'string' || !question.clueImagePrompt.trim() ||
           typeof question.clueImage !== 'string' ||
           !/^images\/episodes\/episode-\d+-clue-\d+\.png$/.test(question.clueImage))) {
        errors.push(`${label} needs an image description and a valid episode clue image path.`);
      }
      if (pictureGuess && (typeof question.clue !== 'string' ||
          !/[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(question.clue))) {
        errors.push(`${label} must include an emoji picture clue.`);
      }
      if (!allowAnswerReview && /^[A-Z_]+$/.test(wordPattern)) {
        if (wordPattern.length !== answer.length) {
          errors.push(`${label} clue for "${answer}" must be "${answer.replace(/[AEIOU]/g, '_')}" (${answer.length} letters/underscores); found "${wordPattern}".`);
        } else {
          for (let i = 0; i < wordPattern.length; i++) {
            if (wordPattern[i] !== '_' && wordPattern[i] !== answer[i]) {
              errors.push(`${label} clue for "${answer}" should be "${answer.replace(/[AEIOU]/g, '_')}"; "${wordPattern}" conflicts at character ${i + 1}.`);
              break;
            }
          }
        }
      } else if (!pattern.trim()) {
        errors.push(`${label} is missing its clue.`);
      }
    } else if (question.mode === 'multiple-choice') {
      modeCounts['multiple-choice'] += 1;
      if (!Array.isArray(question.options) || question.options.length !== 4) {
        errors.push(`${label} must have exactly 4 options.`);
      } else if (
        !Number.isInteger(question.correctIndex) ||
        question.correctIndex < 0 ||
        question.correctIndex >= 4
      ) {
        errors.push(`${label} has an invalid correctIndex.`);
      } else if (
        !allowAnswerReview &&
        !containsPhrase(question.ttsAnswer, question.options[question.correctIndex])
      ) {
        errors.push(`${label} ttsAnswer "${question.ttsAnswer}" must include correct option "${question.options[question.correctIndex]}".`);
      }
    } else if (question.mode === 'odd-one-out') {
      modeCounts['odd-one-out'] += 1;
      if (!Array.isArray(question.grid) || question.grid.length === 0) {
        errors.push(`${label} has an empty odd-one-out grid.`);
      } else if (
        !Number.isInteger(question.oddIndex) ||
        question.oddIndex < 0 ||
        question.oddIndex >= question.grid.length
      ) {
        errors.push(`${label} has an invalid oddIndex.`);
      } else {
        const target = question.grid[question.oddIndex];
        if (!allowAnswerReview && question.grid.filter((item) => item === target).length !== 1) {
          const uniqueIndices = question.grid
            .map((item, itemIndex) => ({ item, itemIndex }))
            .filter(({ item }) => question.grid.filter((candidate) => candidate === item).length === 1)
            .map(({ itemIndex }) => itemIndex);
          errors.push(`${label} oddIndex ${question.oddIndex} selects a repeated item "${target}"; unique item indices are ${uniqueIndices.join(', ') || 'none'}.`);
        }
        const columns = index < 5 ? 4 : index < 10 ? 4 : index < 15 ? 5 : 6;
        const validCellCount = index < 10
          ? question.grid.length >= 12 && question.grid.length <= 16
          : index < 15
            ? [20, 25].includes(question.grid.length)
            : question.grid.length === 24;
        const expectedCells = index < 10 ? '12-16' : index < 15 ? '20 or 25' : '24';
        if (question.columns !== columns || !validCellCount) {
          errors.push(`${label} needs ${columns} columns and ${expectedCells} cells; found ${question.columns} columns and ${question.grid.length} cells.`);
        }
      }
    } else {
      errors.push(`${label} has unsupported mode "${question.mode}".`);
    }

    if (pictureGuess && question.mode !== 'clue') {
      errors.push(`${label} must use clue mode in a picture-guess episode.`);
    }
    if (christmasSpecial && question.mode !== 'multiple-choice') {
      errors.push(`${label} must use multiple-choice mode in the Christmas special.`);
    }
    const tierIndex = christmasSpecial
      ? index < 13 ? 0 : index < 25 ? 1 : index < 38 ? 2 : 3
      : pictureGuess
      ? index < 8 ? 0 : index < 16 ? 1 : index < 23 ? 2 : 3
      : index < 5 ? 0 : index < 10 ? 1 : index < 15 ? 2 : 3;
    const [tier, timer, reveal] = tiers[tierIndex];
    if (question.tier !== tier) errors.push(`${label} should use tier ${tier}.`);
    if (typeof question.timerSec !== 'number' || question.timerSec < timer) {
      errors.push(`${label} timerSec must be a number at least ${timer}; found ${JSON.stringify(question.timerSec)}.`);
    }
    if (typeof question.revealSec !== 'number' || question.revealSec < reveal) {
      errors.push(`${label} should have revealSec at least ${reveal}.`);
    }
  });

  if (!pictureGuess && !christmasSpecial) {
    Object.entries(modeCounts).forEach(([mode, count]) => {
      if (count < 6 || count > 7) {
        errors.push(`Episode must have 6 or 7 ${mode} questions (found ${count}).`);
      }
    });
  }

  if (errors.length) {
    throw new Error(`Episode validation failed:\n- ${errors.join('\n- ')}`);
  }
  return true;
}

export async function validateEpisodeFile(filePath = EPISODE_PATH, options) {
  const episode = JSON.parse(await fs.readFile(filePath, 'utf-8'));
  validateEpisode(episode, options);
  return episode;
}
