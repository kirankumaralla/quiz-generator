import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { validateEpisodeFile } from './episode-validation.mjs';
import { buildChapters } from './episode-chapters.mjs';
import { createAiProviders } from './ai-providers.mjs';

const execFileAsync = promisify(execFile);
const { generateJson } = createAiProviders();

const EPISODE_PATH = path.resolve('src/data/episode.json');

async function generateSeoCopy(episode) {
  const questionSummary = episode.questions
    .map((q, i) => `${i + 1}. [${q.tier} / ${q.mode}] ${q.prompt}`)
    .join('\n');

  return generateJson({
    model: 'gpt-4o-mini',
    temperature: 0.7,
    maxTokens: 2000,
    validate: (result) => {
      if (!Array.isArray(result.titles) || result.titles.length !== 3 ||
          result.titles.some((title) => typeof title !== 'string' || !title.trim()) ||
          typeof result.description !== 'string' || !result.description.trim() ||
          typeof result.tags !== 'string' || !result.tags.trim()) {
        throw new Error('Text provider returned invalid YouTube metadata.');
      }
    },
    messages: [
      {
        role: 'system',
        content:
          'Return valid JSON with keys: "titles" (array of 3 high-CTR, accurate titles under 60 characters), "description" (YouTube-ready description), and "tags" (comma-separated string of 15 relevant tags). ' +
          'Write the description in a natural, energetic voice for families and quiz fans. Start with a concise hook that identifies the episode topic and the viewer challenge. ' +
          'Use 2-3 short paragraphs, clearly describe the quiz format and difficulty levels, and encourage viewers to pause, guess, comment, subscribe, and watch the next episode. ' +
          'Do not spoil answers or invent facts, links, timestamps, or prizes. Keep it specific to the provided questions and avoid repetitive keyword stuffing.',
      },
      {
        role: 'user',
        content: `Channel: ${episode.channelName}\nTitle: ${episode.episodeTitle}\nSubtitle: ${episode.subtitle}\nQuestions:\n${questionSummary}`,
      },
    ],
  });

}

async function main() {
  const episode = await validateEpisodeFile();
  const episodeNumber = episode.episodeNumber ?? 1;
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) {
    throw new Error(`Invalid episode number: ${episodeNumber}`);
  }
  const outDir = path.resolve('out', `episode-${String(episodeNumber).padStart(4, '0')}`);
  await fs.mkdir(outDir, { recursive: true });

  console.log('🖼️  Rendering full and Short thumbnail set...');
  await execFileAsync('node', ['scripts/render-episode.mjs', 'thumbnails'], {
    shell: process.platform === 'win32',
  });

  console.log('✍️  Generating YouTube SEO metadata...');
  const chapters = buildChapters(episode);
  const seo = await generateSeoCopy(episode);

  await fs.writeFile(
    path.join(outDir, 'youtube-metadata.json'),
    JSON.stringify({
      episodeNumber,
      title: seo.titles[0],
      description: `${seo.description}\n\nChapters:\n${chapters}`,
      tags: seo.tags.split(',').map((t) => t.trim()),
      episodeTitle: episode.episodeTitle,
    }, null, 2)
  );

  await fs.writeFile(
    path.join(outDir, 'youtube-metadata.md'),
    `# YouTube Upload Package: ${episode.episodeTitle}\n\n## Title Options\n1. ${seo.titles[0]}\n2. ${seo.titles[1]}\n3. ${seo.titles[2]}\n\n## Description\n${seo.description}\n\n### Chapters\n${chapters}\n\n## Tags\n\`${seo.tags}\`\n`
  );

  console.log(`✅ Thumbnail & metadata saved to ${outDir}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
