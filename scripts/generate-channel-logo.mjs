import fs from 'node:fs/promises';
import path from 'node:path';

const EPISODE_PATH = path.resolve(process.env.EPISODE_PATH ?? 'src/data/episode.json');
const PROMPT_PATH = path.resolve('scripts/channel-logo-prompt.txt');
const LOGO_PATH = path.resolve('public/images/brand/quiz-kitz-logo-transparent.png');
const PUBLIC_LOGO_PATH = 'images/brand/quiz-kitz-logo-transparent.png';
const MODEL = process.env.GEMINI_IMAGE_MODEL ?? 'gemini-nano-banana-2.1';

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function saveEpisodeLogo(episode) {
  if (episode.channelLogo === PUBLIC_LOGO_PATH) return;
  episode.channelLogo = PUBLIC_LOGO_PATH;
  await fs.writeFile(EPISODE_PATH, JSON.stringify(episode, null, 2));
}

async function main() {
  const episode = JSON.parse(await fs.readFile(EPISODE_PATH, 'utf-8'));
  const forceRegenerate = process.argv.includes('--force');
  const optional = process.argv.includes('--optional');

  if (!forceRegenerate && await fileExists(LOGO_PATH)) {
    await saveEpisodeLogo(episode);
    console.log(`⏭️  Reusing channel logo: ${LOGO_PATH}`);
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    if (optional) {
      console.warn('GEMINI_API_KEY is not set; skipping optional channel logo generation.');
      return;
    }
    throw new Error('Missing GEMINI_API_KEY. Add it to .env before running npm run logo.');
  }

  const promptTemplate = await fs.readFile(PROMPT_PATH, 'utf-8');
  const prompt = promptTemplate.replaceAll('{{CHANNEL_NAME}}', episode.channelName);
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': process.env.GEMINI_API_KEY,
      'Api-Revision': '2026-05-20',
    },
    body: JSON.stringify({
      model: MODEL,
      input: [{ type: 'text', text: prompt }],
    }),
  });

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Gemini logo generation failed (${response.status}): ${details}`);
  }

  const result = await response.json();
  const imageData = result.output_image?.data;
  if (typeof imageData !== 'string' || imageData.length === 0) {
    throw new Error('Gemini returned no generated logo image.');
  }

  const image = Buffer.from(imageData, 'base64');
  if (image.length === 0) {
    throw new Error('Gemini returned an empty logo image.');
  }

  await fs.mkdir(path.dirname(LOGO_PATH), { recursive: true });
  await fs.writeFile(LOGO_PATH, image);
  await saveEpisodeLogo(episode);
  console.log(`✅ Reusable channel logo saved to ${LOGO_PATH}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
