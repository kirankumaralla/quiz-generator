import OpenAI from 'openai';
import sharp from 'sharp';

const TEXT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';

export function createAiProviders({
  env = process.env,
  fetchImpl = fetch,
  createOpenAI = (apiKey) => new OpenAI({ apiKey }),
  warn = console.warn,
} = {}) {
  async function cloudflareRequest(endpoint, payload) {
    if (!env.CLOUDFLARE_ACCOUNT_ID || !env.CLOUDFLARE_API_TOKEN) {
      throw new Error('CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required');
    }
    const response = await fetchImpl(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID)}/ai/${endpoint}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(120000),
      },
    );
    if (!response.ok) throw new Error(`Cloudflare request failed with HTTP ${response.status}`);
    return response.json();
  }

  async function withFallback(operation, cloudflare, openai) {
    try {
      return await cloudflare();
    } catch (error) {
      warn(`Cloudflare ${operation} failed: ${error.message}. Falling back to paid OpenAI.`);
      if (!env.OPENAI_API_KEY) {
        throw new Error(`Cloudflare ${operation} failed and OPENAI_API_KEY is not configured.`, { cause: error });
      }
      try {
        return await openai(createOpenAI(env.OPENAI_API_KEY));
      } catch (fallbackError) {
        throw new AggregateError([error, fallbackError], `Cloudflare and OpenAI ${operation} both failed.`);
      }
    }
  }

  async function generateJson({ model, messages, temperature, maxTokens = 12000, validate }) {
    function parseCompletion(result) {
      const content = result?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        throw new Error('Text provider returned no content');
      }
      const parsed = JSON.parse(content);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Text provider did not return a JSON object');
      }
      if (validate) validate(parsed);
      return parsed;
    }

    return withFallback(
      'text generation',
      async () => parseCompletion(await cloudflareRequest('v1/chat/completions', {
        model: TEXT_MODEL,
        messages,
        temperature,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
      })),
      async (openai) => parseCompletion(await openai.chat.completions.create({
        model,
        messages,
        temperature,
        response_format: { type: 'json_object' },
      })),
    );
  }

  async function generateImage({ prompt, size }) {
    const [width, height] = size.split('x').map(Number);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
      throw new Error(`Invalid image size: ${size}`);
    }
    async function toPng(data) {
      if (typeof data !== 'string' || !data.length) throw new Error('Image provider returned no image');
      const bytes = Buffer.from(data, 'base64');
      if (!bytes.length) throw new Error('Image provider returned an empty image');
      return sharp(bytes).resize(width, height, { fit: 'cover' }).png().toBuffer();
    }
    return withFallback(
      'image generation',
      async () => {
        const result = await cloudflareRequest(`run/${IMAGE_MODEL}`, { prompt, steps: 4 });
        if (result?.success === false) throw new Error('Cloudflare image generation returned an error');
        return toPng(result?.result?.image);
      },
      async (openai) => {
        const result = await openai.images.generate({
          model: 'gpt-image-2', prompt, size, quality: 'medium', output_format: 'png', n: 1,
        });
        const image = result.data?.[0];
        if (image?.b64_json) return toPng(image.b64_json);
        if (image?.url) {
          const response = await fetchImpl(image.url);
          if (!response.ok) throw new Error(`Image download failed with HTTP ${response.status}`);
          return toPng(Buffer.from(await response.arrayBuffer()).toString('base64'));
        }
        throw new Error('OpenAI returned no image');
      },
    );
  }

  return { generateJson, generateImage };
}
