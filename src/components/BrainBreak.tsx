import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { getEpisodeTheme } from '../episodeTheme';
import { ChannelLogo } from './ChannelLogo';
import { getContentScale } from '../contentScale';

export interface BrainBreakData {
  title: string;
  durationSec: number;
  facts: string[];
  challengeQuestion: string;
  challengeAnswer: string;
  ttsText?: string;
  ttsIntroDurationSec?: number;
  ttsSegmentDurationsSec?: number[];
  ttsChallengeDurationSec?: number;
  ttsChallengeAnswerDurationSec?: number;
  ttsResumeDurationSec?: number;
  visuals?: string[];
}

export const BrainBreak: React.FC<{
  data: BrainBreakData;
  topic: string;
  topicImage: string;
  channelLogo?: string;
  episodeAudioPath: string;
  episodeNumber: number;
  audioExtension: 'mp3' | 'wav';
}> = ({ data, topic, topicImage, channelLogo, episodeAudioPath, episodeNumber, audioExtension }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const contentScale = getContentScale(width, height);
  const theme = getEpisodeTheme(episodeNumber);
  const defaultSegmentDuration = data.durationSec / (data.facts.length + 1);
  const introFrames = data.ttsIntroDurationSec
    ? Math.max(1, Math.round(data.ttsIntroDurationSec * fps))
    : 0;
  const resumeFrames = data.ttsResumeDurationSec
    ? Math.max(1, Math.round(data.ttsResumeDurationSec * fps))
    : 0;
  const factDurations = data.ttsSegmentDurationsSec?.length === data.facts.length
    ? data.ttsSegmentDurationsSec
    : data.facts.map(() => defaultSegmentDuration);
  const factFrames = factDurations.map((duration) => Math.max(1, Math.round(duration * fps)));
  const factStarts = factFrames.map((_, index) =>
    introFrames + factFrames.slice(0, index).reduce((sum, duration) => sum + duration, 0)
  );
  const challengeStartFrame = introFrames + factFrames.reduce((sum, duration) => sum + duration, 0);
  const challengeFrames = Math.max(
    1,
    Math.round((data.ttsChallengeDurationSec ?? defaultSegmentDuration) * fps),
  );
  const answerRevealDelayFrames = 2 * fps;
  const answerRevealFrame = challengeStartFrame + challengeFrames + answerRevealDelayFrames;
  const challengeAnswerDurationFrames = Math.max(
    1,
    Math.round((data.ttsChallengeAnswerDurationSec ?? 2) * fps),
  );
  const challengeSectionFrames = challengeFrames + challengeAnswerDurationFrames;
  const resumeStartFrame = challengeStartFrame + challengeSectionFrames;
  const factIndex = Math.max(0, factStarts.findIndex(
    (start, index) => frame >= start && frame < start + factFrames[index],
  ));
  const showingChallenge = frame >= challengeStartFrame;
  const showingChallengeAnswer = frame >= answerRevealFrame;
  const screenStart = showingChallenge ? challengeStartFrame : factStarts[factIndex];
  const pop = spring({ frame: frame - screenStart, fps, config: { damping: 14 } });
  const visual = data.visuals?.[Math.min(factIndex, data.facts.length - 1)];

  return (
    <AbsoluteFill className="bg-slate-950 text-white font-sans overflow-hidden">
      {visual ? (
        <Img
          src={staticFile(visual)}
          style={{ objectFit: 'cover', filter: 'brightness(0.42) saturate(0.85)' }}
          className="absolute inset-0 w-full h-full"
        />
      ) : (
        <Img
          src={staticFile(topicImage)}
          style={{ objectFit: 'cover', filter: 'brightness(0.52) saturate(0.9)' }}
          className="absolute inset-0 w-full h-full"
        />
      )}
      <div className="absolute inset-0" style={{ backgroundColor: theme.overlay }} />
      <ChannelLogo src={channelLogo} size="large" />

      <div className="absolute inset-0 z-10 flex items-center justify-center">
        <div
          style={{
            transform: `scale(${pop * contentScale})`,
            opacity: interpolate(pop, [0, 1], [0, 1]),
          }}
          className="flex flex-col items-center justify-center p-10 lg:p-16 text-center"
        >
          {showingChallenge ? (
            <div className="max-w-5xl">
              <span className="inline-block px-6 py-2 mb-8 rounded-full bg-rose-500 text-white text-xl lg:text-3xl font-black tracking-widest">
                BRAIN BREAK CHALLENGE
              </span>
              <h2 className="text-5xl lg:text-7xl font-black mb-8">{data.challengeQuestion}</h2>
              {showingChallengeAnswer && (
                <p
                  style={{
                    transform: `scale(${spring({
                      frame: frame - answerRevealFrame,
                      fps,
                      config: { damping: 12, stiffness: 180 },
                    })})`,
                  }}
                  className="text-2xl lg:text-4xl text-emerald-300 font-bold"
                >
                  Answer: {data.challengeAnswer}
                </p>
              )}
            </div>
          ) : (
            <div className="max-w-5xl">
              <span className="text-sky-300 text-xl lg:text-3xl font-bold tracking-[0.25em] uppercase">
                {topic} • Brain Break
              </span>
              <h2 className="text-5xl lg:text-7xl font-black my-8">{data.title}</h2>
              <div className="rounded-3xl border border-white/20 bg-white/10 backdrop-blur-xl px-8 py-10 lg:px-14 lg:py-14">
                <p className="text-3xl lg:text-5xl font-bold leading-snug">{data.facts[factIndex]}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {factFrames.map((durationInFrames, index) => (
        <Sequence key={index} from={factStarts[index]} durationInFrames={durationInFrames}>
          <Audio
            src={staticFile(`${episodeAudioPath}/brain-break-${index}.${audioExtension}`)}
            volume={1.45}
          />
        </Sequence>
      ))}
      {introFrames > 0 && (
        <Sequence from={0} durationInFrames={introFrames}>
          <Audio
            src={staticFile(`${episodeAudioPath}/brain-break-intro.${audioExtension}`)}
            volume={1.45}
          />
        </Sequence>
      )}
      <Sequence from={challengeStartFrame} durationInFrames={challengeFrames}>
        <Audio
          src={staticFile(`${episodeAudioPath}/brain-break-challenge.${audioExtension}`)}
          volume={1.45}
        />
      </Sequence>
      <Sequence from={answerRevealFrame} durationInFrames={challengeAnswerDurationFrames}>
        <Audio
          src={staticFile(`${episodeAudioPath}/brain-break-challenge-answer.${audioExtension}`)}
          volume={1.45}
        />
      </Sequence>
      {resumeFrames > 0 && (
        <Sequence from={resumeStartFrame} durationInFrames={resumeFrames}>
          <Audio
            src={staticFile(`${episodeAudioPath}/quiz-resume.${audioExtension}`)}
            volume={1.45}
          />
        </Sequence>
      )}
    </AbsoluteFill>
  );
};
