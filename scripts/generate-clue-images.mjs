import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { validateEpisodeFile } from './episode-validation.mjs';
import { createAiProviders } from './ai-providers.mjs';

async function main() {
  const episode = await validateEpisodeFile();
  if (episode.format !== 'picture-guess' || episode.clueVisuals === 'emoji') return;
  const { generateImage } = createAiProviders();
  const publicRoot = path.resolve('public');
  const cacheDirectory = path.join(publicRoot, 'images', '.cache');
  await fs.mkdir(cacheDirectory, { recursive: true });

  for (const [index, question] of episode.questions.entries()) {
    if (!question.clueImage) continue;
    const output = path.resolve(publicRoot, question.clueImage);
    if (!output.startsWith(`${path.join(publicRoot, 'images', 'episodes')}${path.sep}`)) {
      throw new Error(`Question ${index + 1} has an invalid clue image path.`);
    }
    const prompt = `Create an original, child-friendly picture puzzle showing these visual clues: ${question.clueImagePrompt}. Use clear, recognizable objects on a plain light background. Do not include text, letters, logos, watermarks, copyrighted characters, or recognizable character likenesses.`;
    const digest = crypto.createHash('sha256').update(`picture-clue:1024x1024:png:${prompt}`).digest('hex');
    const cachedPath = path.join(cacheDirectory, `${digest}.png`);
    const legacyDigest = crypto.createHash('sha256').update(`gpt-image-2:1024x1024:medium:png:${prompt}`).digest('hex');
    await fs.mkdir(path.dirname(output), { recursive: true });
    let reused = false;
    for (const candidate of [cachedPath, path.join(cacheDirectory, `${legacyDigest}.png`)]) {
      try {
        await fs.copyFile(candidate, output);
        console.log(`Reused picture clue ${index + 1}.`);
        reused = true;
        break;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    if (reused) continue;

    console.log(`Generating picture clue ${index + 1} of ${episode.questions.length}...`);
    const bytes = await generateImage({ prompt, size: '1024x1024' });
    await fs.writeFile(cachedPath, bytes);
    await fs.writeFile(output, bytes);
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
