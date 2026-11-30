import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('regenerating narration updates the intro to the current audio duration', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quiz-tts-timing-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const scripts = path.join(root, 'scripts');
  const data = path.join(root, 'src', 'data');
  const modules = path.join(root, 'node_modules');
  await Promise.all([scripts, data, path.join(modules, 'openai'), path.join(modules, 'kokoro-js')]
    .map((directory) => fs.mkdir(directory, { recursive: true })));
  await fs.copyFile(fileURLToPath(new URL('./generate-tts.mjs', import.meta.url)), path.join(scripts, 'generate-tts.mjs'));
  await fs.writeFile(path.join(scripts, 'episode-validation.mjs'), `
import fs from 'node:fs/promises';
export async function validateEpisodeFile() { return JSON.parse(await fs.readFile(process.env.EPISODE_PATH, 'utf8')); }
`);
  for (const name of ['openai', 'kokoro-js']) {
    await fs.writeFile(path.join(modules, name, 'package.json'), JSON.stringify({ type: 'module', exports: './index.js' }));
  }
  await fs.writeFile(path.join(modules, 'openai', 'index.js'), 'export default class OpenAI {}');
  await fs.writeFile(path.join(modules, 'kokoro-js', 'index.js'), `
import fs from 'node:fs/promises';
export class KokoroTTS {
  static async from_pretrained() {
    return { async generate() {
      return { async save(file) {
        const samples = Math.round(Number(process.env.FAKE_DURATION) * 24000);
        const data = Buffer.alloc(44 + samples * 2);
        data.write('RIFF', 0); data.writeUInt32LE(data.length - 8, 4);
        data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16);
        data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
        data.writeUInt32LE(24000, 24); data.writeUInt32LE(48000, 28);
        data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
        data.write('data', 36); data.writeUInt32LE(samples * 2, 40);
        await fs.writeFile(file, data);
      }};
    }};
  }
}
`);
  const episodePath = path.join(data, 'episode.json');
  const episode = {
    episodeNumber: 1, channelName: 'Test', topic: 'Test', episodeTitle: 'Test',
    subtitle: 'Test', introSec: 12, questions: [{ prompt: 'Question?', answer: 'Answer' }],
  };
  await fs.writeFile(episodePath, JSON.stringify(episode));
  const remotionDir = fileURLToPath(new URL('../node_modules/@remotion/', import.meta.url));
  const prefix = `compositor-${process.platform}-${process.arch}`;
  const packages = await fs.readdir(remotionDir);
  const compositor = packages.find((name) => name.startsWith(prefix));
  assert.ok(compositor, `Remotion ffprobe package missing for ${process.platform}-${process.arch}`);
  const ffprobe = path.join(remotionDir, compositor, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');

  for (const duration of [1, 2.5]) {
    const saved = JSON.parse(await fs.readFile(episodePath, 'utf8'));
    saved.introNarration = `Welcome ${duration}`;
    await fs.writeFile(episodePath, JSON.stringify(saved));
    const result = spawnSync(process.execPath, [path.join(scripts, 'generate-tts.mjs')], {
      cwd: root,
      env: { ...process.env, EPISODE_PATH: episodePath, FFPROBE_PATH: ffprobe, FAKE_DURATION: String(duration), TTS_PROVIDER: 'kokoro' },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    const updated = JSON.parse(await fs.readFile(episodePath, 'utf8'));
    assert.ok(Math.abs(updated.introSec - (duration + 2)) < 1e-9);
  }
});
