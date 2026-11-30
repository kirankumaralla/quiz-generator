import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const sourceDirectory = path.dirname(fileURLToPath(import.meta.url));

async function unusedPort() {
  const listener = net.createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

test('review jobs use supported thumbnail and video formats for the selected episode', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quiz-review-test-'));
  let server;
  let serverExit;
  t.after(async () => {
    if (server) {
      if (server.exitCode === null && server.signalCode === null) server.kill();
      await serverExit;
    }
    await fs.rm(root, { recursive: true, force: true });
  });
  const scripts = path.join(root, 'scripts');
  const data = path.join(root, 'src', 'data');
  const archive = path.join(data, 'episodes');
  const audio = path.join(root, 'public', 'audio', 'tts', 'episode-0004');
  await Promise.all([scripts, archive, audio].map((directory) => fs.mkdir(directory, { recursive: true })));
  await Promise.all(['episode-review-server.mjs', 'render-resolution.mjs'].map((name) =>
    fs.copyFile(path.join(sourceDirectory, name), path.join(scripts, name))));
  await fs.writeFile(path.join(scripts, 'episode-validation.mjs'), 'export function validateEpisode() { return true; }\n');
  await fs.writeFile(path.join(scripts, 'render-episode.mjs'), `
import fs from 'node:fs/promises';
const args = process.argv.slice(2);
if (!['thumbnails', 'thumbnail', 'short-thumbnail', 'short', 'long'].includes(args[0])) {
  throw new Error('Unsupported render format: ' + args[0]);
}
const episode = JSON.parse(await fs.readFile(process.env.EPISODE_PATH, 'utf8'));
await fs.appendFile('render-calls.jsonl', JSON.stringify({ args, episodeNumber: episode.episodeNumber }) + '\\n');
if (args[0] === 'short' || args[0] === 'long') {
  process.stdout.write('RENDER_PROGRESS rendering 25 100\\n');
  await new Promise((resolve) => setTimeout(resolve, 300));
  process.stdout.write('RENDER_PROGRESS encoding 50 100\\n');
  await new Promise((resolve) => setTimeout(resolve, 300));
}
`);
  const episode = {
    episodeNumber: 4,
    questions: [{}],
    ttsAudioExtension: 'mp3',
    topicImage: 'images/topic.png',
    channelLogo: 'images/logo.png',
    channelLogoThemed: 'images/logo.png',
    musicTrack: 'audio/bg-music/bg-music1.mp3',
  };
  const originalCurrent = JSON.stringify({ episodeNumber: 2, questions: [] });
  await fs.writeFile(path.join(data, 'episode.json'), originalCurrent);
  const episodePath = path.join(archive, 'episode-0004.json');
  await fs.writeFile(episodePath, JSON.stringify(episode));
  const files = [
    'images/topic.png', 'images/logo.png', 'audio/bg-music/bg-music1.mp3',
    'audio/whoosh-intro.mp3', 'audio/tick.mp3', 'audio/reveal.mp3',
    ...['q-0-prompt', 'q-0-answer', 'welcome-intro', 'episode-promo', 'episode-promo-cta']
      .map((name) => `audio/tts/episode-0004/${name}.mp3`),
  ];
  await Promise.all(files.map(async (file) => {
    const target = path.join(root, 'public', file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, '');
  }));
  const port = await unusedPort();
  server = spawn(process.execPath, [path.join(scripts, 'episode-review-server.mjs')], {
    cwd: root,
    env: { ...process.env, REVIEW_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverOutput = '';
  server.stdout.on('data', (chunk) => { serverOutput += chunk; });
  server.stderr.on('data', (chunk) => { serverOutput += chunk; });
  serverExit = once(server, 'exit');
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 15000;
  while (true) {
    try {
      const response = await fetch(`${base}/api/jobs`);
      if (response.ok) break;
    } catch (error) {
      if (Date.now() >= deadline || server.exitCode !== null) {
        throw new Error(`Review server did not start: ${serverOutput}`, { cause: error });
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  async function runJob(task) {
    const response = await fetch(`${base}/api/episodes/episode-0004/jobs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ task, ...(task === 'video' ? { resolution: '720p' } : {}) }),
    });
    assert.equal(response.status, 202, await response.text());
    const jobDeadline = Date.now() + 15000;
    const observed = [];
    while (true) {
      const jobs = await (await fetch(`${base}/api/jobs`)).json();
      if (!jobs.running && jobs.queued.length === 0) break;
      if (jobs.running?.video?.progress) {
        observed.push({ stage: jobs.running.video.stage, ...jobs.running.video.progress });
      }
      assert.ok(Date.now() < jobDeadline, `Review job timed out: ${serverOutput}`);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    const updated = JSON.parse(await fs.readFile(episodePath, 'utf8'));
    assert.equal(updated.production[task].status, 'complete', updated.production[task].detail);
    if (task === 'video') {
      for (const stage of ['Rendering short video', 'Rendering full video']) {
        assert.ok(observed.some((p) => p.stage === stage && p.phase === 'rendering' && p.percent === 25));
        assert.ok(observed.some((p) => p.stage === stage && p.phase === 'encoding' && p.percent === 50));
      }
      assert.equal(updated.production.video.progress, null);
    }
  }
  await runJob('thumbnails');
  await runJob('video');
  const calls = (await fs.readFile(path.join(root, 'render-calls.jsonl'), 'utf8'))
    .trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(calls, [
    { args: ['thumbnails'], episodeNumber: 4 },
    { args: ['thumbnail'], episodeNumber: 4 },
    { args: ['short-thumbnail'], episodeNumber: 4 },
    { args: ['short', '720p'], episodeNumber: 4 },
    { args: ['long', '720p'], episodeNumber: 4 },
  ]);
  const publishResponse = await fetch(`${base}/api/episodes/episode-0004`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ episode: { ...episode, reviewStatus: 'published' }, status: 'published' }),
  });
  assert.equal(publishResponse.status, 200, await publishResponse.text());
  const published = JSON.parse(await fs.readFile(episodePath, 'utf8'));
  assert.equal(published.reviewStatus, 'published');
  assert.equal(await fs.readFile(path.join(data, 'episode.json'), 'utf8'), originalCurrent);
});
