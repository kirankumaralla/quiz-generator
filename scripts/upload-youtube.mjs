import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { google } from 'googleapis';
import { validateEpisodeFile } from './episode-validation.mjs';

const EPISODE_PATH = path.resolve('src/data/episode.json');

function createYoutubeClient() {
  const { YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN } = process.env;
  if (!YOUTUBE_CLIENT_ID || !YOUTUBE_CLIENT_SECRET || !YOUTUBE_REFRESH_TOKEN) {
    throw new Error('Missing YouTube OAuth2 environment variables.');
  }
  const oauth2Client = new google.auth.OAuth2(
    YOUTUBE_CLIENT_ID,
    YOUTUBE_CLIENT_SECRET,
    'https://developers.google.com/oauthplayground'
  );
  oauth2Client.setCredentials({ refresh_token: YOUTUBE_REFRESH_TOKEN });
  return google.youtube({ version: 'v3', auth: oauth2Client });
}

async function uploadVideo(youtube, { filePath, title, description, tags, label }) {
  const fileSize = (await fsp.stat(filePath)).size;
  console.log(`🚀 Uploading ${label} (${(fileSize / (1024 * 1024)).toFixed(1)} MB)...`);

  const response = await youtube.videos.insert(
    {
      part: ['snippet', 'status'],
      requestBody: {
        snippet: {
          title: title.slice(0, 100),
          description,
          tags,
          categoryId: '24',
          defaultLanguage: 'en',
        },
        status: {
          privacyStatus: 'private',
          selfDeclaredMadeForKids: false,
        },
      },
      media: { body: fs.createReadStream(filePath) },
    },
    {
      onUploadProgress: (evt) => {
        process.stdout.write(`\r   Progress: ${((evt.bytesRead / fileSize) * 100).toFixed(1)}%`);
      },
    }
  );

  process.stdout.write('\n');
  console.log(`✅ ${label} -> https://studio.youtube.com/video/${response.data.id}/edit`);
  return response.data.id;
}

async function main() {
  const youtube = createYoutubeClient();
  const episode = await validateEpisodeFile();
  const episodeNumber = episode.episodeNumber ?? 1;
  const episodeDir = path.resolve('out', `episode-${String(episodeNumber).padStart(4, '0')}`);
  const meta = JSON.parse(await fsp.readFile(path.join(episodeDir, 'youtube-metadata.json'), 'utf-8'));

  const longId = await uploadVideo(youtube, {
    filePath: path.join(episodeDir, 'final-1080p.mp4'),
    title: meta.title,
    description: meta.description,
    tags: meta.tags,
    label: '1080p Long-Form Episode',
  });

  await youtube.thumbnails.set({
    videoId: longId,
    media: { mimeType: 'image/png', body: fs.createReadStream(path.join(episodeDir, 'thumbnail.png')) },
  });
  console.log('✅ Custom thumbnail applied.');

  await uploadVideo(youtube, {
    filePath: path.join(episodeDir, 'final-short-part-1-1080p.mp4'),
    title: `${meta.episodeTitle} — Can You Beat All 6? #Shorts`.slice(0, 100),
    description: 'Play the full 15-round 4K challenge on our channel!\n\n#Shorts #Quiz #Trivia',
    tags: [...new Set(['Shorts', ...meta.tags])].slice(0, 20),
    label: '1080p 9:16 YouTube Short',
  });

  console.log('🎉 All drafts uploaded to YouTube Studio.');
}

main().catch((err) => { console.error('❌ Upload failed:', err.response?.data || err.message); process.exit(1); });
