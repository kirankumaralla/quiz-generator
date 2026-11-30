import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const channelIntro = require('../src/data/channel-intro.json');
const FPS = 60;

function formatTimestamp(frames) {
  const seconds = Math.floor(frames / FPS);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function brainBreakFrames(brainBreak) {
  const segments = [
    brainBreak.ttsIntroDurationSec,
    ...(brainBreak.ttsSegmentDurationsSec ?? []),
    brainBreak.ttsChallengeDurationSec,
    2,
    brainBreak.ttsChallengeAnswerDurationSec ?? 2,
    brainBreak.ttsResumeDurationSec,
  ];
  if (brainBreak.ttsSegmentDurationsSec?.length === brainBreak.facts.length &&
      segments.every((duration) => typeof duration === 'number' && duration > 0)) {
    return segments.reduce((sum, duration) => sum + Math.max(1, Math.round(duration * FPS)), 0);
  }
  return Math.max(1, Math.round((brainBreak.durationSec / (brainBreak.facts.length + 1)) * FPS)) *
    (brainBreak.facts.length + 1);
}

export function buildChapters(episode) {
  const lines = [`00:00 Intro - ${episode.episodeTitle}`];
  let cursor = Math.round(channelIntro.sourceFrames / channelIntro.sourceFps * FPS) +
    Math.round(episode.introSec * FPS);
  let lastTier = null;
  if (episode.viewerChallenge) {
    lines.push(`${formatTimestamp(cursor)} Viewer Challenge`);
    cursor += Math.round(Math.max(episode.outroSec, episode.viewerChallengeDurationSec ?? 0) * FPS);
  }
  episode.questions.forEach((question, index) => {
    if (question.tier !== lastTier) {
      lines.push(`${formatTimestamp(cursor)} ${question.tier} LEVEL (Question ${index + 1})`);
      lastTier = question.tier;
    }
    cursor += Math.round((question.timerSec + (episode.answerDelaySec ?? 0.5) + question.revealSec) * FPS);
    if (index === Math.ceil(episode.questions.length / 2) - 1 && episode.brainBreak) {
      lines.push(`${formatTimestamp(cursor)} Brain Break - ${episode.brainBreak.title}`);
      cursor += brainBreakFrames(episode.brainBreak);
    }
  });
  if (episode.viewerChallenge) {
    lines.push(`${formatTimestamp(cursor)} Viewer Challenge Answer`);
    cursor += Math.round(Math.max(episode.outroSec, episode.viewerChallengeAnswerDurationSec ?? 0) * FPS);
  }
  lines.push(`${formatTimestamp(cursor)} Like & Subscribe`);
  return lines.join('\n');
}
