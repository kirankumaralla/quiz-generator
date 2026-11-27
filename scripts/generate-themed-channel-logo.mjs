import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const EPISODE_PATH = path.resolve(process.env.EPISODE_PATH ?? 'src/data/episode.json');

function getThumbnailAccentHue(topic, episodeNumber) {
  const normalized = topic.toLowerCase();
  const topicHash = [...normalized].reduce(
    (value, char) => (value * 31 + char.charCodeAt(0)) >>> 0,
    7,
  );
  return ((topicHash + episodeNumber * 83) % 360 + 30) % 360;
}

function rgbToHsl(red, green, blue) {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let hue = 0;
  let saturation = 0;
  const lightness = (max + min) / 2;

  if (delta !== 0) {
    saturation = delta / (1 - Math.abs(2 * lightness - 1));
    if (max === r) hue = 60 * (((g - b) / delta) % 6);
    else if (max === g) hue = 60 * ((b - r) / delta + 2);
    else hue = 60 * ((r - g) / delta + 4);
  }

  return [(hue + 360) % 360, saturation, lightness];
}

function hslToRgb(hue, saturation, lightness) {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const hueSection = hue / 60;
  const second = chroma * (1 - Math.abs((hueSection % 2) - 1));
  let rgb;

  if (hueSection < 1) rgb = [chroma, second, 0];
  else if (hueSection < 2) rgb = [second, chroma, 0];
  else if (hueSection < 3) rgb = [0, chroma, second];
  else if (hueSection < 4) rgb = [0, second, chroma];
  else if (hueSection < 5) rgb = [second, 0, chroma];
  else rgb = [chroma, 0, second];

  const offset = lightness - chroma / 2;
  return rgb.map((channel) => Math.round((channel + offset) * 255));
}

async function main() {
  const episode = JSON.parse(await fs.readFile(EPISODE_PATH, 'utf-8'));
  if (!episode.channelLogo) {
    console.warn('No channel logo is configured; skipping themed logo generation.');
    return;
  }
  if (!episode.topic) throw new Error('Episode data must include a topic to theme the channel logo.');

  const episodeNumber = episode.episodeNumber ?? 1;
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) {
    throw new Error(`Invalid episode number: ${episodeNumber}`);
  }

  const sourcePath = path.resolve('public', episode.channelLogo);
  const accentHue = getThumbnailAccentHue(episode.topic, episodeNumber);
  const image = await sharp(sourcePath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { data, info } = image;
  const leftEdge = Math.floor(info.width * 0.4);
  const topEdge = Math.floor(info.height * 0.28);
  const bottomEdge = Math.floor(info.height * 0.57);

  // Restrict recoloring to the yellow wordmark, not the cat mascot or Kitz lettering.
  for (let y = topEdge; y <= bottomEdge; y++) {
    for (let x = leftEdge; x < info.width; x++) {
      const offset = (y * info.width + x) * info.channels;
      const alpha = data[offset + 3];
      if (alpha < 24) continue;

      const [hue, saturation, lightness] = rgbToHsl(
        data[offset],
        data[offset + 1],
        data[offset + 2],
      );
      if (hue < 40 || hue > 70 || saturation < 0.3 || lightness < 0.25) continue;

      const [red, green, blue] = hslToRgb(accentHue, saturation, lightness);
      data[offset] = red;
      data[offset + 1] = green;
      data[offset + 2] = blue;
    }
  }

  const logoName = path.basename(episode.channelLogo).replace(/\.png$/i, '');
  const themedName = `${logoName}-theme-${String(episodeNumber).padStart(4, '0')}.png`;
  const publicPath = `images/brand/${themedName}`;
  const outputPath = path.resolve('public', publicPath);
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await sharp(data, {
    raw: { width: info.width, height: info.height, channels: info.channels },
  }).png().toFile(outputPath);

  if (episode.channelLogoThemed !== publicPath) {
    episode.channelLogoThemed = publicPath;
    await fs.writeFile(EPISODE_PATH, JSON.stringify(episode, null, 2));
  }

  console.log(`Themed channel logo generated with thumbnail accent hsl(${accentHue}, 95%, 70%).`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
