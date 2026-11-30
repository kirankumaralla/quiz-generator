import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const React = require('react');
const source = fs.readFileSync(new URL('../src/components/BrainBreak.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
}).outputText;
const module = { exports: {} };
vm.runInNewContext(compiled, {
  module,
  exports: module.exports,
  require(name) {
    if (name === 'react') return React;
    if (name === 'remotion') return {
      AbsoluteFill: 'fill', Audio: 'audio', Img: 'img', Sequence: 'sequence',
      staticFile: (value) => value, useCurrentFrame: () => 0,
      useVideoConfig: () => ({ fps: 60, width: 1920, height: 1080 }),
      interpolate: () => 1, spring: () => 1,
    };
    if (name === '../episodeTheme') return { getEpisodeTheme: () => ({ overlay: 'transparent' }) };
    if (name === './ChannelLogo') return { ChannelLogo: 'logo' };
    if (name === '../contentScale') return { getContentScale: () => 1 };
    throw new Error(`Unexpected dependency: ${name}`);
  },
});

function audioSequences(answerDuration) {
  const tree = module.exports.BrainBreak({
    data: {
      title: 'Break', durationSec: 20, facts: ['Fact'],
      challengeQuestion: 'Question?', challengeAnswer: 'Answer',
      ttsIntroDurationSec: 1, ttsSegmentDurationsSec: [2],
      ttsChallengeDurationSec: 3, ttsChallengeAnswerDurationSec: answerDuration,
      ttsResumeDurationSec: 1,
    },
    topic: 'Test', topicImage: 'topic.png', episodeAudioPath: 'audio',
    episodeNumber: 1, audioExtension: 'wav',
  });
  const sequences = [];
  function visit(element) {
    if (!React.isValidElement(element)) return;
    if (element.type === 'sequence' && React.isValidElement(element.props.children)) {
      sequences.push({ ...element.props, src: element.props.children.props.src });
    }
    React.Children.forEach(element.props.children, visit);
  }
  visit(tree);
  return sequences;
}

for (const answerDuration of [2.95, undefined]) {
  test(`brain-break answer finishes before resume (${answerDuration ?? 'default'} seconds)`, () => {
    const sequences = audioSequences(answerDuration);
    const question = sequences.find((item) => item.src.endsWith('/brain-break-challenge.wav'));
    const answer = sequences.find((item) => item.src.endsWith('/brain-break-challenge-answer.wav'));
    const resume = sequences.find((item) => item.src.endsWith('/quiz-resume.wav'));
    assert.ok(question && answer && resume);
    assert.equal(answer.from - (question.from + question.durationInFrames), 120);
    assert.equal(resume.from, answer.from + answer.durationInFrames);
  });
}
