import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { validateEpisode } from './episode-validation.mjs';

const bankPath = new URL('../src/data/christmas-question-bank.json', import.meta.url);
const episodePath = new URL('../src/data/episodes/episode-0023.json', import.meta.url);

test('Christmas special uses 50 distinct questions from a bank of over 100', async () => {
  const bank = JSON.parse(await fs.readFile(bankPath, 'utf8'));
  const episode = JSON.parse(await fs.readFile(episodePath, 'utf8'));
  assert.ok(bank.questions.length > 100);
  assert.equal(validateEpisode(episode), true);
  assert.equal(episode.questions.length, 50);
  assert.ok(episode.questions.filter((question) => question.questionType === 'riddle').length >= 15);
  const normalize = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const prompts = episode.questions.map((question) => normalize(question.prompt));
  const answers = episode.questions.map((question) =>
    normalize(question.options[question.correctIndex]).replace(/^(a|an|the) /, ''));
  assert.equal(new Set(prompts).size, 50);
  assert.equal(new Set(answers).size, 50);
  for (const question of episode.questions) {
    assert.ok(bank.questions.some((candidate) =>
      candidate.question === question.prompt &&
      candidate.answer === question.options[question.correctIndex]));
    assert.equal(new Set(question.options.map(normalize)).size, 4);
  }
});
