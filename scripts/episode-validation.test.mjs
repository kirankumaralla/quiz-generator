import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateEpisode } from './episode-validation.mjs';

function pictureEpisode() {
  return {
    format: 'picture-guess',
    clueVisuals: 'mixed',
    questions: Array.from({ length: 30 }, (_, index) => {
      const tier = index < 8 ? 'EASY' : index < 16 ? 'MEDIUM' : index < 23 ? 'HARD' : 'IMPOSSIBLE';
      const [timerSec, revealSec] = {
        EASY: [4, 2],
        MEDIUM: [4.5, 2.2],
        HARD: [5, 2.5],
        IMPOSSIBLE: [5, 2.8],
      }[tier];
      return {
        mode: 'clue', tier, prompt: 'What animal is this?', clue: '🐈', answer: 'Cat',
        ttsAnswer: 'The answer is cat.', timerSec, revealSec,
        ...(index % 2 === 1 ? {
          clueImage: `images/episodes/episode-0007-clue-${String(index + 1).padStart(2, '0')}.png`,
          clueImagePrompt: 'A cat',
        } : {}),
      };
    }),
  };
}

test('accepts 30 picture clues with mixed visuals', () => {
  assert.equal(validateEpisode(pictureEpisode()), true);
});

test('image mode requires an illustration for every question', () => {
  const episode = pictureEpisode();
  episode.clueVisuals = 'image';
  episode.questions.forEach((question, index) => {
    question.clueImage = `images/episodes/episode-0007-clue-${String(index + 1).padStart(2, '0')}.png`;
    question.clueImagePrompt = 'A cat';
  });
  assert.equal(validateEpisode(episode), true);
  delete episode.questions[0].clueImage;
  assert.throws(() => validateEpisode(episode), /image/);
});

test('rejects missing image descriptions, non-visual clues, and incorrect tiers', () => {
  const episode = pictureEpisode();
  episode.questions[1].clueImagePrompt = '';
  episode.questions[2].clue = 'CAT';
  episode.questions[15].tier = 'HARD';
  assert.throws(() => validateEpisode(episode), /image description[\s\S]*emoji picture clue[\s\S]*tier MEDIUM/);
});

test('rejects arrays instead of renderable clue strings', () => {
  const episode = pictureEpisode();
  episode.questions[0].clue = ['🐈'];
  assert.throws(() => validateEpisode(episode), /emoji picture clue/);
});

test('standard episodes retain the 20-question requirement', () => {
  const episode = pictureEpisode();
  delete episode.format;
  assert.throws(() => validateEpisode(episode), /exactly 20 questions/);
});

test('rejects a viewer challenge without an answer', () => {
  const episode = pictureEpisode();
  episode.viewerChallenge = { question: 'What number am I?', answer: ' ' };
  assert.throws(() => validateEpisode(episode), /Viewer challenge must include a non-empty question and answer/);
});

test('Christmas specials require 50 multiple-choice questions with the right tiers', () => {
  const episode = {
    format: 'christmas-special',
    questions: Array.from({ length: 50 }, (_, index) => ({
      mode: 'multiple-choice',
      tier: index < 13 ? 'EASY' : index < 25 ? 'MEDIUM' : index < 38 ? 'HARD' : 'IMPOSSIBLE',
      prompt: 'What is the answer?',
      options: ['A', 'B', 'C', 'D'],
      correctIndex: 0,
      ttsAnswer: 'The answer is A.',
      timerSec: 5,
      revealSec: 3,
    })),
  };
  assert.equal(validateEpisode(episode), true);
  episode.questions.pop();
  assert.throws(() => validateEpisode(episode), /exactly 50 questions/);
  episode.questions.push({ ...episode.questions[0], mode: 'clue', clue: 'A', answer: 'A' });
  assert.throws(() => validateEpisode(episode), /must use multiple-choice mode/);
});
