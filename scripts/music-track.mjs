import fs from 'node:fs/promises';
import path from 'node:path';

export async function selectMusicTrack(previousTrack, musicDir = path.resolve('public/audio/bg-music')) {
  const availableFiles = new Set(await fs.readdir(musicDir));
  const trackFiles = [...new Set([
    availableFiles.has('bg-music1.mp3') ? 'bg-music1.mp3' : 'bg-music.mp3',
    availableFiles.has('bg-music2.mp3') ? 'bg-music2.mp3' : 'bg-music.mp3',
    availableFiles.has('bg-music3.mp3') ? 'bg-music3.mp3' : 'bg-music.mp3',
    availableFiles.has('bg-music4.mp3') ? 'bg-music4.mp3' : 'bg-music.mp3',
  ].filter((fileName) => availableFiles.has(fileName)))];
  if (!trackFiles.length) throw new Error(`No background music tracks 1-4 found in ${musicDir}.`);

  const alternatives = trackFiles.length > 1
    ? trackFiles.filter((fileName) => `audio/bg-music/${fileName}` !== previousTrack)
    : trackFiles;
  const selectedFile = alternatives[Math.floor(Math.random() * alternatives.length)];
  return `audio/bg-music/${selectedFile}`;
}
