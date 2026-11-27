import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import OpenAI from 'openai';
import { validateEpisodeFile } from './episode-validation.mjs';

const execFileAsync = promisify(execFile);
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const EPISODE_PATH = path.resolve('src/data/episode.json');

function formatTimestamp(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function buildChapters(episode) {
  const lines = [`00:00 Intro - ${episode.episodeTitle}`];
  let cursorSec = episode.introSec;
  let lastTier = null;

  episode.questions.forEach((q, idx) => {
    if (q.tier !== lastTier) {
      lines.push(`${formatTimestamp(cursorSec)} ${q.tier} LEVEL (Question ${idx + 1})`);
      lastTier = q.tier;
    }
    cursorSec += q.timerSec + (episode.answerDelaySec ?? 0.5) + q.revealSec;
    if (idx === 9 && episode.brainBreak) {
      lines.push(`${formatTimestamp(cursorSec)} Brain Break - ${episode.brainBreak.title}`);
      cursorSec += episode.brainBreak.durationSec ?? 60;
    }
  });

  lines.push(`${formatTimestamp(cursorSec)} Viewer Challenge`);
  cursorSec += Math.max(episode.outroSec, episode.viewerChallengeDurationSec ?? 0);
  lines.push(`${formatTimestamp(cursorSec)} Like & Subscribe`);
  return lines.join('\n');
}

async function generateSeoCopy(episode) {
  const questionSummary = episode.questions
    .map((q, i) => `${i + 1}. [${q.tier} / ${q.mode}] ${q.prompt}`)
    .join('\n');

  const response = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.7,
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

  return JSON.parse(response.choices[0].message.content);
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
