import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import OpenAI from 'openai';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const EPISODE_PATH = path.resolve(process.env.EPISODE_PATH ?? 'src/data/episode.json');
const IMAGE_ROOT = path.resolve('public/images/episodes');
const SHARED_IMAGE_CACHE = path.resolve('public/images/.cache');

async function fileExistsAt(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function main() {
  if (!process.env.OPENAI_API_KEY) throw new Error('Missing OPENAI_API_KEY');

  const episode = JSON.parse(await fs.readFile(EPISODE_PATH, 'utf-8'));
  const episodeNumber = episode.episodeNumber ?? 1;
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) {
    throw new Error(`Invalid episode number: ${episodeNumber}`);
  }
  if (!episode.topic || !episode.episodeTitle) {
    throw new Error('Episode data must include a topic and episodeTitle before generating artwork.');
  }

  const imageName = `episode-${String(episodeNumber).padStart(4, '0')}-topic.png`;
  const imagePath = path.join(IMAGE_ROOT, imageName);
  const publicImagePath = `images/episodes/${imageName}`;
  const imageCacheKey = crypto
    .createHash('sha256')
    .update(`gpt-image-2:1536x1024:medium:png:${episode.topic.trim().toLocaleLowerCase('en-US')}`)
    .digest('hex');
  const cachedImagePath = path.join(SHARED_IMAGE_CACHE, `${imageCacheKey}.png`);
  const forceRegenerate = process.argv.includes('--force');
  await fs.mkdir(IMAGE_ROOT, { recursive: true });

  const [imageExists, cachedImageExists] = await Promise.all([
    fileExistsAt(imagePath),
    fileExistsAt(cachedImagePath),
  ]);

  if (!forceRegenerate && cachedImageExists) {
    await fs.copyFile(cachedImagePath, imagePath);
    console.log(`♻️  Reused shared topic artwork for "${episode.topic}".`);
  } else if (imageExists && !forceRegenerate) {
    await fs.mkdir(SHARED_IMAGE_CACHE, { recursive: true });
    await fs.copyFile(imagePath, cachedImagePath);
    console.log(`⏭️  Topic artwork already exists: ${imagePath}`);
  } else {
    const prompt = `Create an original, polished, child-friendly educational quiz background illustration about "${episode.topic}" for the episode "${episode.episodeTitle}". Make the topic itself unmistakable through clear, recognizable objects and details arranged as a full-bleed illustrated collage across a wide landscape canvas. The relevant objects should fill the image and work behind video text and as a YouTube thumbnail. Do not depict a place, building, room, landscape, or scenery. Do not include text, letters, numbers, labels, logos, watermarks, maps, map pins, or abstract gradients.`;

    console.log(`${forceRegenerate ? '🎨 Regenerating' : '🎨 Generating'} topic artwork for episode ${episodeNumber}: "${episode.topic}"...`);
    const response = await openai.images.generate({
      model: 'gpt-image-2',
      prompt,
      size: '1536x1024',
      quality: 'medium',
      output_format: 'png',
      n: 1,
    });
    const generatedImage = response.data?.[0];
    if (generatedImage?.b64_json) {
      await fs.writeFile(imagePath, Buffer.from(generatedImage.b64_json, 'base64'));
    } else if (generatedImage?.url) {
      const imageResponse = await fetch(generatedImage.url);
      if (!imageResponse.ok) {
        throw new Error(`Could not download generated artwork: ${imageResponse.status} ${imageResponse.statusText}`);
      }
      await fs.writeFile(imagePath, Buffer.from(await imageResponse.arrayBuffer()));
    } else {
      throw new Error('Image generation returned no image content.');
    }
    await fs.mkdir(SHARED_IMAGE_CACHE, { recursive: true });
    await fs.copyFile(imagePath, cachedImagePath);
  }

  if (episode.topicImage !== publicImagePath) {
    episode.topicImage = publicImagePath;
    await fs.writeFile(EPISODE_PATH, JSON.stringify(episode, null, 2));
  }

  console.log(`✅ Topic artwork ready at ${imagePath}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
