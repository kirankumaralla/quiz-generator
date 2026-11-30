import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createAiProviders } from './ai-providers.mjs';

const credentials = {
  CLOUDFLARE_ACCOUNT_ID: 'test-account',
  CLOUDFLARE_API_TOKEN: 'test-token',
  OPENAI_API_KEY: 'test-key',
};
const completion = (content) => ({ choices: [{ message: { content } }] });

test('uses Cloudflare JSON output before OpenAI', async () => {
  let paidCalls = 0;
  const provider = createAiProviders({
    env: credentials,
    fetchImpl: async (url, options) => {
      assert.match(url, /\/ai\/v1\/chat\/completions$/);
      assert.equal(JSON.parse(options.body).response_format.type, 'json_object');
      return { ok: true, json: async () => completion('{"value":7}') };
    },
    createOpenAI: () => { paidCalls++; throw new Error('unexpected OpenAI call'); },
  });
  assert.deepEqual(await provider.generateJson({ model: 'gpt-4o', messages: [] }), { value: 7 });
  assert.equal(paidCalls, 0);
});

test('uses OpenAI only after invalid Cloudflare JSON and reports fallback', async () => {
  const warnings = [];
  let paidCalls = 0;
  const provider = createAiProviders({
    env: credentials,
    fetchImpl: async () => ({ ok: true, json: async () => completion('not json') }),
    createOpenAI: () => ({
      chat: { completions: { create: async () => { paidCalls++; return completion('{"value":9}'); } } },
    }),
    warn: (message) => warnings.push(message),
  });
  assert.deepEqual(await provider.generateJson({ model: 'gpt-4o', messages: [] }), { value: 9 });
  assert.equal(paidCalls, 1);
  assert.match(warnings[0], /Falling back to paid OpenAI/);
});

test('fails explicitly when neither provider is available', async () => {
  const provider = createAiProviders({ env: {}, warn: () => {} });
  await assert.rejects(provider.generateJson({ model: 'gpt-4o', messages: [] }), /OPENAI_API_KEY is not configured/);
});

test('uses OpenAI when Cloudflare credentials are missing', async () => {
  const provider = createAiProviders({
    env: { OPENAI_API_KEY: 'test-key' },
    fetchImpl: async () => { throw new Error('unexpected network call'); },
    createOpenAI: () => ({ chat: { completions: { create: async () => completion('{"ok":true}') } } }),
    warn: () => {},
  });
  assert.deepEqual(await provider.generateJson({ model: 'gpt-4o', messages: [] }), { ok: true });
});

test('caller validation triggers fallback for structurally invalid JSON', async () => {
  const provider = createAiProviders({
    env: credentials,
    fetchImpl: async () => ({ ok: true, json: async () => completion('{"issues":"invalid"}') }),
    createOpenAI: () => ({ chat: { completions: { create: async () => completion('{"issues":[]}') } } }),
    warn: () => {},
  });
  const result = await provider.generateJson({
    model: 'gpt-4o', messages: [],
    validate: (value) => { if (!Array.isArray(value.issues)) throw new Error('Invalid issues'); },
  });
  assert.deepEqual(result, { issues: [] });
});

test('surfaces errors from both providers', async () => {
  const provider = createAiProviders({
    env: credentials,
    fetchImpl: async () => ({ ok: false, status: 503 }),
    createOpenAI: () => ({ chat: { completions: { create: async () => { throw new Error('OpenAI failed'); } } } }),
    warn: () => {},
  });
  await assert.rejects(provider.generateJson({ model: 'gpt-4o', messages: [] }), (error) =>
    error instanceof AggregateError && error.errors.length === 2);
});

test('converts Cloudflare images to correctly sized PNGs without OpenAI', async () => {
  const jpeg = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#ff00ff' } }).jpeg().toBuffer();
  const provider = createAiProviders({
    env: credentials,
    fetchImpl: async (url) => {
      assert.match(url, /\/ai\/run\/@cf\/black-forest-labs\/flux-1-schnell$/);
      return { ok: true, json: async () => ({ success: true, result: { image: jpeg.toString('base64') } }) };
    },
    createOpenAI: () => { throw new Error('unexpected OpenAI call'); },
  });
  const image = await provider.generateImage({ prompt: 'A cat', size: '30x20' });
  const metadata = await sharp(image).metadata();
  assert.equal(metadata.format, 'png');
  assert.equal(metadata.width, 30);
  assert.equal(metadata.height, 20);
});

test('invalid Cloudflare image falls back to OpenAI', async () => {
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#ffffff' } }).png().toBuffer();
  let paidCalls = 0;
  const provider = createAiProviders({
    env: credentials,
    fetchImpl: async () => ({ ok: true, json: async () => ({ result: { image: 'invalid' } }) }),
    createOpenAI: () => ({
      images: { generate: async () => { paidCalls++; return { data: [{ b64_json: png.toString('base64') }] }; } },
    }),
    warn: () => {},
  });
  const image = await provider.generateImage({ prompt: 'A cat', size: '10x10' });
  assert.equal((await sharp(image).metadata()).width, 10);
  assert.equal(paidCalls, 1);
});
