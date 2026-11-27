import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { validateEpisodeFile } from './episode-validation.mjs';
import {
  DEFAULT_VIDEO_RESOLUTION,
  getResolutionScale,
  isVideoResolution,
} from './render-resolution.mjs';

const execFileAsync = promisify(execFile);
const EPISODE_PATH = path.resolve(process.env.EPISODE_PATH ?? 'src/data/episode.json');

async function main() {
  const format = process.argv[2];
  const stillTargets = {
    thumbnail: { composition: 'QuizThumbnail', fileName: 'thumbnail.png' },
    'short-thumbnail-part-1': {
      composition: 'QuizShortThumbnailPart1',
      fileName: 'short-thumbnail-part-1.png',
    },
    'short-thumbnail-part-2': {
      composition: 'QuizShortThumbnailPart2',
      fileName: 'short-thumbnail-part-2.png',
    },
  };
  const thumbnailFormats = [
    { composition: 'QuizThumbnail', fileName: 'thumbnail.png' },
    { composition: 'QuizShortThumbnailPart1', fileName: 'short-thumbnail-part-1.png' },
    { composition: 'QuizShortThumbnailPart2', fileName: 'short-thumbnail-part-2.png' },
  ];
  const stillTarget = stillTargets[format];
  const renderTargets = {
    long: [{
      composition: 'QuizBlitzModern',
      orientation: 'landscape',
      fileName: (resolution) => `final-${resolution}.mp4`,
    }],
    sample: [{
      composition: 'QuizBlitzSyncSample',
      orientation: 'portrait',
      fileName: (resolution) => `sync-sample-${resolution}.mp4`,
    }],
    'sample-4k': [{
      composition: 'QuizBlitzSyncSample4K',
      orientation: 'landscape',
      fileName: (resolution) => `sample-episode-themed-${resolution}.mp4`,
    }],
    short: [
      {
        composition: 'QuizBlitzShortPart1',
        orientation: 'portrait',
        fileName: (resolution) => `final-short-part-1-${resolution}.mp4`,
      },
      {
        composition: 'QuizBlitzShortPart2',
        orientation: 'portrait',
        fileName: (resolution) => `final-short-part-2-${resolution}.mp4`,
      },
    ],
    promo: [{
      composition: 'EpisodePromoShort',
      orientation: 'portrait',
      fileName: (resolution) => `episode-promo-short-${resolution}.mp4`,
    }],
  };
  const targets = renderTargets[format];
  if (!targets && !stillTarget && format !== 'thumbnails') {
    throw new Error('Choose a render format: thumbnails, thumbnail, short-thumbnail-part-1, short-thumbnail-part-2, long, short, sample, sample-4k, or promo.');
  }
  const resolution = (process.argv[3] ?? DEFAULT_VIDEO_RESOLUTION).toLowerCase();
  if (!stillTarget && !isVideoResolution(resolution)) {
    throw new Error(`Choose a resolution: ${['720p', '1080p', '1440p', '4k'].join(', ')}.`);
  }

  const episode = await validateEpisodeFile();
  const episodeNumber = episode.episodeNumber ?? 1;
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) {
    throw new Error(`Invalid episode number: ${episodeNumber}`);
  }

  const outDir = path.resolve('out', `episode-${String(episodeNumber).padStart(4, '0')}`);
  await fs.mkdir(outDir, { recursive: true });

  const currentEpisodePath = path.resolve('src/data/episode.json');
  let originalCurrentEpisode = null;
  if (path.resolve(EPISODE_PATH) !== currentEpisodePath) {
    originalCurrentEpisode = await fs.readFile(currentEpisodePath);
    await fs.writeFile(currentEpisodePath, `${JSON.stringify(episode, null, 2)}\n`, 'utf8');
  }

  try {
    if (format === 'thumbnails') {
    const versionDirectory = path.join(outDir, 'thumbnail-versions');
    await fs.mkdir(versionDirectory, { recursive: true });
    const existingVersions = await fs.readdir(versionDirectory).catch(() => []);
    const nextVersion = existingVersions
      .filter((name) => /^v\d+$/.test(name))
      .length + 1;
    const versionName = `v${String(nextVersion).padStart(3, '0')}`;
    const versionPath = path.join(versionDirectory, versionName);
    await fs.mkdir(versionPath, { recursive: true });

    for (const target of thumbnailFormats) {
      const outputPath = path.join(outDir, target.fileName);
      console.log(`🖼️  Rendering episode ${episodeNumber} (${target.composition}) to ${outputPath}`);
      await execFileAsync('npx', ['remotion', 'still', target.composition, outputPath], {
        shell: process.platform === 'win32',
        maxBuffer: 1024 * 1024 * 20,
      });
      await fs.copyFile(outputPath, path.join(versionPath, target.fileName));
    }
    await fs.writeFile(
      path.join(versionPath, 'manifest.json'),
      `${JSON.stringify({
        episodeNumber,
        generatedAt: new Date().toISOString(),
        files: thumbnailFormats.map((target) => target.fileName),
      }, null, 2)}\n`,
      'utf8',
    );
    console.log(`✅ Saved thumbnail generation ${versionName} to ${versionPath}`);
    return;
  }

  if (stillTarget) {
    const outputPath = path.join(outDir, stillTarget.fileName);
    console.log(`🖼️  Rendering episode ${episodeNumber} (${stillTarget.composition}) to ${outputPath}`);
    await execFileAsync('npx', ['remotion', 'still', stillTarget.composition, outputPath], {
      shell: process.platform === 'win32',
      maxBuffer: 1024 * 1024 * 20,
    });
    return;
  }

  for (const target of targets) {
    const outputPath = path.join(outDir, target.fileName(resolution));
    const scale = getResolutionScale(resolution, target.orientation);
    console.log(`🎞️  Rendering episode ${episodeNumber} (${target.composition}) to ${outputPath}`);
    await execFileAsync(
      'npx',
      [
        'remotion',
        'render',
        target.composition,
        outputPath,
        `--scale=${scale}`,
        '--codec=h264',
        '--crf=18',
      ],
      { shell: process.platform === 'win32', maxBuffer: 1024 * 1024 * 20 },
    );
  }
  } finally {
    if (originalCurrentEpisode !== null) {
      await fs.writeFile(currentEpisodePath, originalCurrentEpisode);
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
