import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const scriptPath = fileURLToPath(new URL('./render-episode.mjs', import.meta.url));

async function setup(t, overrides = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'quiz-render-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const episode = {
    episodeNumber: 1,
    format: 'picture-guess',
    clueVisuals: 'emoji',
    questions: Array.from({ length: 30 }, (_, index) => {
      const [tier, timerSec, revealSec] = index < 8 ? ['EASY', 4, 2]
        : index < 16 ? ['MEDIUM', 4.5, 2.2]
          : index < 23 ? ['HARD', 5, 2.5] : ['IMPOSSIBLE', 5, 2.8];
      return {
        mode: 'clue', tier, prompt: 'What animal?', clue: '🐈', answer: 'Cat',
        ttsAnswer: 'The answer is cat.', timerSec, revealSec,
      };
    }),
    ...overrides,
  };
  await fs.mkdir(path.join(directory, 'src', 'data'), { recursive: true });
  await fs.writeFile(path.join(directory, 'src', 'data', 'episode.json'), JSON.stringify(episode));
  const cliDirectory = path.join(directory, 'node_modules', '@remotion', 'cli');
  await fs.mkdir(cliDirectory, { recursive: true });
  await fs.writeFile(path.join(cliDirectory, 'remotion-cli.js'), `
const fs = require('node:fs');
const episode = JSON.parse(fs.readFileSync('src/data/episode.json', 'utf8'));
fs.appendFileSync('calls.jsonl', JSON.stringify({
  args: process.argv.slice(2),
  indices: episode.shortQuestionIndices,
}) + '\\n');
if (process.env.FAIL_COMPOSITION === process.argv[3]) process.exit(1);
if (process.env.TEST_PROGRESS && process.argv[2] === 'render') {
  process.stdout.write('Rendered 25/100, time remaining: 1m\\n');
  setTimeout(() => process.stdout.write('Rendered 25/100\\nRendered 100/100\\nEncoded 50/100\\n'), 300);
}
`);
  return directory;
}

function run(directory, args = [], extraEnv = {}) {
  const env = { ...process.env, ...extraEnv };
  delete env.EPISODE_PATH;
  return spawnSync(process.execPath, [scriptPath, ...args], { cwd: directory, env, encoding: 'utf8' });
}

async function calls(directory) {
  const lines = await fs.readFile(path.join(directory, 'calls.jsonl'), 'utf8');
  return lines.trim().split('\n').map((line) => JSON.parse(line));
}

test('omitting the format renders short then long with selected short questions', async (t) => {
  const directory = await setup(t);
  const result = run(directory);
  assert.equal(result.status, 0, result.stderr);
  const renders = await calls(directory);
  assert.deepEqual(renders.map(({ args }) => args.slice(0, 2)), [
    ['render', 'QuizBlitzShort'],
    ['render', 'QuizBlitzModern'],
  ]);
  assert.match(renders[0].args[2], /final-short-1080p\.mp4$/);
  assert.match(renders[1].args[2], /final-1080p\.mp4$/);
  assert.equal(renders[0].indices.length, 10);
  assert.equal(new Set(renders[0].indices).size, 10);
  assert.ok(renders[0].indices.every((index) => index >= 5 && index < 30));
  assert.deepEqual(renders[1].indices, renders[0].indices);
});

test('explicit long still renders only long, and invalid formats are rejected', async (t) => {
  const directory = await setup(t);
  const result = run(directory, ['long', '720p']);
  assert.equal(result.status, 0, result.stderr);
  const renders = await calls(directory);
  assert.equal(renders.length, 1);
  assert.equal(renders[0].args[1], 'QuizBlitzModern');
  assert.match(renders[0].args[2], /final-720p\.mp4$/);
  assert.equal(renders[0].indices, undefined);
  const invalid = run(directory, ['invalid']);
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /Choose a render format/);
});

test('default render validates challenge audio before rendering', async (t) => {
  const directory = await setup(t, { viewerChallenge: { question: 'Question?', answer: 'Answer' } });
  const result = run(directory);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Viewer challenge audio is not ready/);
  await assert.rejects(fs.access(path.join(directory, 'calls.jsonl')), { code: 'ENOENT' });
});

test('a failed short render does not start the long render', async (t) => {
  const directory = await setup(t);
  const result = run(directory, [], { FAIL_COMPOSITION: 'QuizBlitzShort' });
  assert.notEqual(result.status, 0);
  const renders = await calls(directory);
  assert.deepEqual(renders.map(({ args }) => args[1]), ['QuizBlitzShort']);
});

test('streams render and encoding progress before the renderer exits', async (t) => {
  const directory = await setup(t);
  const env = { ...process.env, TEST_PROGRESS: '1' };
  delete env.EPISODE_PATH;
  const child = spawn(process.execPath, [scriptPath, 'long'], { cwd: directory, env });
  let stdout = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  const exited = once(child, 'close');
  const deadline = Date.now() + 5000;
  while (!stdout.includes('RENDER_PROGRESS rendering 25 100')) {
    assert.ok(Date.now() < deadline && child.exitCode === null, 'Progress was not streamed');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(child.exitCode, null);
  const [code] = await exited;
  assert.equal(code, 0);
  assert.equal((stdout.match(/RENDER_PROGRESS rendering 25 100/g) ?? []).length, 1);
  assert.match(stdout, /RENDER_PROGRESS rendering 100 100/);
  assert.match(stdout, /RENDER_PROGRESS encoding 50 100/);
});
