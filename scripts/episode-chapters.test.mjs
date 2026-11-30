import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildChapters } from './episode-chapters.mjs';

const episode = {
  episodeTitle: 'Test',
  introSec: 5,
  outroSec: 3,
  viewerChallenge: { question: 'Puzzle?', answer: 'Solution' },
  viewerChallengeDurationSec: 8,
  viewerChallengeAnswerDurationSec: 4,
  brainBreak: {
    title: 'Break',
    durationSec: 10,
    facts: ['One'],
  },
  questions: [
    { tier: 'EASY', timerSec: 4, revealSec: 2 },
    { tier: 'HARD', timerSec: 5, revealSec: 2 },
  ],
};

test('chapters place the challenge before questions and its answer after them', () => {
  assert.equal(buildChapters(episode), [
    '00:00 Intro - Test',
    '00:09 Viewer Challenge',
    '00:17 EASY LEVEL (Question 1)',
    '00:24 Brain Break - Break',
    '00:34 HARD LEVEL (Question 2)',
    '00:41 Viewer Challenge Answer',
    '00:45 Like & Subscribe',
  ].join('\n'));
});

test('episodes without a viewer challenge omit both challenge segments', () => {
  const { viewerChallenge, ...withoutChallenge } = episode;
  assert.equal(buildChapters(withoutChallenge), [
    '00:00 Intro - Test',
    '00:09 EASY LEVEL (Question 1)',
    '00:16 Brain Break - Break',
    '00:26 HARD LEVEL (Question 2)',
    '00:33 Like & Subscribe',
  ].join('\n'));
});

test('chapter timing includes the brain break pause and spoken answer', () => {
  const timed = {
    ...episode,
    brainBreak: {
      ...episode.brainBreak,
      ttsIntroDurationSec: 1,
      ttsSegmentDurationsSec: [2],
      ttsChallengeDurationSec: 3,
      ttsChallengeAnswerDurationSec: 4,
      ttsResumeDurationSec: 1,
    },
  };
  assert.match(buildChapters(timed), /00:37 HARD LEVEL \(Question 2\)/);
});
