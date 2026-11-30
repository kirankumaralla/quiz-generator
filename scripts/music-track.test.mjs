import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { selectMusicTrack } from './music-track.mjs';

async function musicDirectory(t, files) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'quiz-music-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await Promise.all(files.map((file) => fs.writeFile(path.join(directory, file), '')));
  return directory;
}

test('excludes the previous track when multiple tracks are available', async (t) => {
  const directory = await musicDirectory(t, ['bg-music1.mp3', 'bg-music2.mp3', 'bg-music3.mp3', 'bg-music4.mp3']);
  t.mock.method(Math, 'random', () => 0.3);
  assert.equal(await selectMusicTrack('audio/bg-music/bg-music2.mp3', directory), 'audio/bg-music/bg-music1.mp3');
});

test('reuses the only available fallback track', async (t) => {
  const directory = await musicDirectory(t, ['bg-music.mp3']);
  assert.equal(await selectMusicTrack('audio/bg-music/bg-music.mp3', directory), 'audio/bg-music/bg-music.mp3');
});

test('excludes a fallback track when a numbered alternative exists', async (t) => {
  const directory = await musicDirectory(t, ['bg-music.mp3', 'bg-music1.mp3']);
  assert.equal(await selectMusicTrack('audio/bg-music/bg-music.mp3', directory), 'audio/bg-music/bg-music1.mp3');
});

test('reports when no music is available', async (t) => {
  const directory = await musicDirectory(t, []);
  await assert.rejects(selectMusicTrack(undefined, directory), /No background music tracks/);
});
