import { SameNameHunterFreedomTrailStudio } from './SameNameHunterFreedomTrailStudio';
import React, { useMemo } from 'react';
import { Audio, Composition, Series, interpolate, staticFile, useVideoConfig } from 'remotion';
import episodeDataJson from './data/episode.json';
import { QuizCard, QuestionItem } from './components/QuizCard';
import { IntroCard, OutroCard } from './components/IntroOutro';
import { ThumbnailCard } from './components/Thumbnail';
import { BrainBreak, BrainBreakData } from './components/BrainBreak';
import { EpisodePromo, PROMO_DURATION_SEC } from './components/EpisodePromo';

const FPS = 60;
interface EpisodeData {
  channelName: string;
  episodeNumber?: number;
  musicTrack?: string;
  ttsAudioExtension?: 'mp3' | 'wav';
  channelLogoThemed?: string;
  episodeTitle: string;
  subtitle: string;
  introSec: number;
  outroSec: number;
  topic?: string;
  topicImage?: string;
  channelLogo?: string;
  brainBreak?: BrainBreakData;
  viewerChallenge?: { question: string; answer: string };
  viewerChallengeDurationSec?: number;
  previousViewerChallenge?: { question: string; answer: string } | null;
  subscribePrompt?: string;
  subscribePromptDurationSec?: number;
  answerDelaySec?: number;
  questions: QuestionItem[];
}
const episodeData = episodeDataJson as EpisodeData;
const channelLogo = episodeData.channelLogoThemed ?? episodeData.channelLogo;
const questions = episodeData.questions as QuestionItem[];
const answerDelaySec = episodeData.answerDelaySec ?? 0.5;
const episodeNumber = episodeData.episodeNumber ?? 1;
const episodeAudioPath = `audio/tts/episode-${String(episodeNumber).padStart(4, '0')}`;
const audioExtension = episodeData.ttsAudioExtension ?? 'mp3';
const topicImage = episodeData.topicImage ?? `images/episodes/episode-${String(episodeNumber).padStart(4, '0')}-topic.png`;
const brainBreakData = episodeData.brainBreak;
const brainBreakDurationFrames = brainBreakData
  ? brainBreakData.ttsSegmentDurationsSec?.length === brainBreakData.facts.length &&
    brainBreakData.ttsChallengeDurationSec &&
    brainBreakData.ttsIntroDurationSec &&
    brainBreakData.ttsResumeDurationSec
    ? [
        brainBreakData.ttsIntroDurationSec,
        ...brainBreakData.ttsSegmentDurationsSec,
        brainBreakData.ttsChallengeDurationSec,
        brainBreakData.ttsResumeDurationSec,
      ].reduce(
        (sum, duration) => sum + Math.max(1, Math.round(duration * FPS)),
        0,
      )
    : Math.max(1, Math.round((brainBreakData.durationSec / (brainBreakData.facts.length + 1)) * FPS)) *
      (brainBreakData.facts.length + 1)
  : 0;
const challengeOutroSec = Math.max(
  episodeData.outroSec,
  episodeData.viewerChallengeDurationSec ?? 0,
);
const subscribeOutroSec = Math.max(
  episodeData.outroSec,
  episodeData.subscribePromptDurationSec ?? 0,
);

const QuizEpisode: React.FC<{
  activeQuestions?: QuestionItem[];
  questionOffset?: number;
  questionTotal?: number;
  brainBreakAfterIndex?: number;
  includeChallengeOutro?: boolean;
}> = ({
  activeQuestions = questions,
  questionOffset = 0,
  questionTotal = questions.length,
  brainBreakAfterIndex = 9,
  includeChallengeOutro = true,
}) => {
  const { durationInFrames } = useVideoConfig();

  const introFrames = Math.round(episodeData.introSec * FPS);
  const challengeOutroFrames = Math.round(challengeOutroSec * FPS);
  const subscribeOutroFrames = Math.round(subscribeOutroSec * FPS);
  const introRangeLabel = activeQuestions.length < questions.length
    ? `QUESTIONS ${questionOffset + 1}-${questionOffset + activeQuestions.length} • `
    : '';
  const brainBreak = episodeData.brainBreak as BrainBreakData | undefined;
  const brainBreakFrames = brainBreakDurationFrames;

  const speechWindows = useMemo(() => {
    const windows: Array<[number, number]> = [[0, introFrames]];
    let cursor = introFrames;

    for (let i = 0; i < activeQuestions.length; i++) {
      const q = activeQuestions[i];
      const timerFrames = Math.round(q.timerSec * FPS);
      const answerDelayFrames = Math.round(answerDelaySec * FPS);
      const revealFrames = Math.round(q.revealSec * FPS);

      windows.push([cursor + 6, cursor + Math.min(timerFrames - 4, Math.round(2.3 * FPS))]);
      windows.push([
        cursor + timerFrames + answerDelayFrames,
        cursor + timerFrames + answerDelayFrames + revealFrames - 4,
      ]);

      cursor += timerFrames + answerDelayFrames + revealFrames;
      if (i === brainBreakAfterIndex && brainBreak) {
        const segmentDurations = [
          brainBreak.ttsIntroDurationSec ?? 0,
          ...(brainBreak.ttsSegmentDurationsSec ?? []),
          brainBreak.ttsChallengeDurationSec ?? 0,
          brainBreak.ttsResumeDurationSec ?? 0,
        ];
        let segmentStart = cursor;
        if (segmentDurations.length === brainBreak.facts.length + 3 && segmentDurations.every(Boolean)) {
          for (const duration of segmentDurations) {
            const segmentFrames = Math.round(duration * FPS);
            windows.push([segmentStart, segmentStart + segmentFrames]);
            segmentStart += segmentFrames;
          }
        } else {
          windows.push([cursor, cursor + brainBreakFrames]);
        }
        cursor += brainBreakFrames;
      }
    }
    if (includeChallengeOutro) {
      windows.push([cursor, cursor + challengeOutroFrames]);
      cursor += challengeOutroFrames;
    }
    windows.push([cursor, cursor + subscribeOutroFrames]);
    return windows;
  }, [
    activeQuestions,
    brainBreakAfterIndex,
    brainBreak,
    brainBreakFrames,
    challengeOutroFrames,
    includeChallengeOutro,
    introFrames,
    questionOffset,
    subscribeOutroFrames,
  ]);

  const getMusicVolume = (frame: number): number => {
    const BASE_VOL = 0.22;
    const DUCKED_VOL = 0.06;
    const RAMP_FRAMES = 10;

    if (frame > durationInFrames - FPS) {
      return interpolate(frame, [durationInFrames - FPS, durationInFrames], [BASE_VOL, 0], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
    }

    let minGain = BASE_VOL;
    for (const [start, end] of speechWindows) {
      if (frame >= start - RAMP_FRAMES && frame <= end + RAMP_FRAMES) {
        if (frame < start) {
          minGain = Math.min(minGain, interpolate(frame, [start - RAMP_FRAMES, start], [BASE_VOL, DUCKED_VOL]));
        } else if (frame > end) {
          minGain = Math.min(minGain, interpolate(frame, [end, end + RAMP_FRAMES], [DUCKED_VOL, BASE_VOL]));
        } else {
          minGain = DUCKED_VOL;
        }
      }
    }
    return minGain;
  };

  return (
    <>
      <Audio src={staticFile(episodeData.musicTrack ?? 'audio/bg-music.mp3')} loop volume={getMusicVolume} />

      <Series>
        <Series.Sequence durationInFrames={introFrames}>
          <IntroCard
            episodeNumber={episodeNumber}
            channelLogo={channelLogo}
            topicImage={topicImage}
            channelName={episodeData.channelName}
            title={episodeData.episodeTitle}
            subtitle={`${introRangeLabel}${episodeData.subtitle}`}
            questionCount={activeQuestions.length}
          />
          <Audio src={staticFile('audio/whoosh-intro.mp3')} volume={0.7} />
          <Audio src={staticFile(`${episodeAudioPath}/welcome-intro.${audioExtension}`)} volume={1.35} />
        </Series.Sequence>

        {activeQuestions.map((q, idx) => (
          <React.Fragment key={idx}>
            <Series.Sequence durationInFrames={Math.round((q.timerSec + answerDelaySec + q.revealSec) * FPS)}>
              <QuizCard
                item={q}
                index={questionOffset + idx}
                total={questionTotal}
                episodeAudioPath={episodeAudioPath}
                episodeNumber={episodeNumber}
                topic={episodeData.topic ?? ''}
                channelLogo={channelLogo}
                audioExtension={audioExtension}
                topicImage={topicImage}
                answerDelaySec={answerDelaySec}
              />
            </Series.Sequence>
            {idx === brainBreakAfterIndex && brainBreak && (
              <Series.Sequence durationInFrames={brainBreakFrames}>
                <BrainBreak
                  data={brainBreak}
                  topic={episodeData.topic ?? 'Amazing Knowledge'}
                  topicImage={topicImage}
                  channelLogo={channelLogo}
                  episodeAudioPath={episodeAudioPath}
                  episodeNumber={episodeNumber}
                  audioExtension={audioExtension}
                />
              </Series.Sequence>
            )}
          </React.Fragment>
        ))}

        {includeChallengeOutro && (
          <Series.Sequence durationInFrames={challengeOutroFrames}>
            <OutroCard
              section="challenge"
              channelName={episodeData.channelName}
              channelLogo={channelLogo}
              questionCount={activeQuestions.length}
              viewerChallenge={episodeData.viewerChallenge}
              previousViewerChallenge={episodeData.previousViewerChallenge}
              subscribePrompt={episodeData.subscribePrompt}
              episodeAudioPath={episodeAudioPath}
              episodeNumber={episodeNumber}
              topicImage={topicImage}
              audioExtension={audioExtension}
            />
          </Series.Sequence>
        )}
        <Series.Sequence durationInFrames={subscribeOutroFrames}>
          <OutroCard
            section="subscribe"
            channelName={episodeData.channelName}
            channelLogo={channelLogo}
            questionCount={activeQuestions.length}
            viewerChallenge={episodeData.viewerChallenge}
            previousViewerChallenge={episodeData.previousViewerChallenge}
            subscribePrompt={episodeData.subscribePrompt}
            episodeAudioPath={episodeAudioPath}
            episodeNumber={episodeNumber}
            topicImage={topicImage}
            audioExtension={audioExtension}
          />
        </Series.Sequence>
      </Series>
    </>
  );
};

export const RemotionRoot: React.FC = () => {
  const introFrames = Math.round(episodeData.introSec * FPS);
  const outroFrames = Math.round(challengeOutroSec * FPS) + Math.round(subscribeOutroSec * FPS);
  const shortOutroFrames = Math.round(subscribeOutroSec * FPS);
  const brainBreakFrames = brainBreakDurationFrames;

  const questionsFrames = questions.reduce(
    (sum, q) => sum + Math.round((q.timerSec + answerDelaySec + q.revealSec) * FPS),
    0
  );

  const firstShortQuestions = questions.slice(0, 10);
  const secondShortQuestions = questions.slice(10, 20);
  const sampleQuestions = firstShortQuestions.slice(0, 4);
  const syncSampleDurationFrames =
    introFrames +
    sampleQuestions.reduce(
      (sum, q) => sum + Math.round((q.timerSec + answerDelaySec + q.revealSec) * FPS),
      0,
    ) +
    brainBreakFrames +
    outroFrames;
  const firstShortQuestionsFrames = firstShortQuestions.reduce(
    (sum, q) => sum + Math.round((q.timerSec + answerDelaySec + q.revealSec) * FPS),
    0
  );
  const secondShortQuestionsFrames = secondShortQuestions.reduce(
    (sum, q) => sum + Math.round((q.timerSec + answerDelaySec + q.revealSec) * FPS),
    0
  );
  const featuredQuestion =
    questions.find((q) => q.tier === 'IMPOSSIBLE' && q.mode !== 'multiple-choice') ??
    questions[questions.length - 1];
  const firstShortFeaturedQuestion =
    firstShortQuestions.find((q) => q.mode === 'odd-one-out') ?? firstShortQuestions[0];
  const thumbnailSelections = (episodeData as EpisodeData & {
    thumbnailSelections?: {
      landscapeQuestionIndex?: number;
      shortPart1QuestionIndex?: number;
      shortPart2QuestionIndex?: number;
    };
  }).thumbnailSelections;
  const selectedLandscapeQuestion = questions[thumbnailSelections?.landscapeQuestionIndex ?? -1] ?? featuredQuestion;
  const selectedShortPart1Question =
    firstShortQuestions[thumbnailSelections?.shortPart1QuestionIndex ?? -1] ??
    firstShortQuestions.find((q) => q.mode === 'odd-one-out') ??
    firstShortQuestions[0];
  const selectedShortPart2Question =
    questions[thumbnailSelections?.shortPart2QuestionIndex ?? -1] ??
    featuredQuestion;

  return (
    <>
      <Composition
        id="QuizBlitzModern"
        component={QuizEpisode}
        durationInFrames={introFrames + questionsFrames + brainBreakFrames + outroFrames}
        fps={FPS}
        width={3840}
        height={2160}
        defaultProps={{
          activeQuestions: questions,
          questionOffset: 0,
          questionTotal: questions.length,
          brainBreakAfterIndex: 9,
        }}
      />
      <Composition
        id="QuizBlitzShortPart1"
        component={QuizEpisode}
        durationInFrames={introFrames + firstShortQuestionsFrames + shortOutroFrames}
        fps={FPS}
        width={1080}
        height={1920}
        defaultProps={{
          activeQuestions: firstShortQuestions,
          questionOffset: 0,
          questionTotal: questions.length,
          brainBreakAfterIndex: -1,
          includeChallengeOutro: false,
        }}
      />
      <Composition
        id="QuizBlitzShortPart2"
        component={QuizEpisode}
        durationInFrames={introFrames + secondShortQuestionsFrames + shortOutroFrames}
        fps={FPS}
        width={1080}
        height={1920}
        defaultProps={{
          activeQuestions: secondShortQuestions,
          questionOffset: 10,
          questionTotal: questions.length,
          brainBreakAfterIndex: -1,
          includeChallengeOutro: false,
        }}
      />
      <Composition
        id="QuizBlitzSyncSample"
        component={QuizEpisode}
        durationInFrames={syncSampleDurationFrames}
        fps={FPS}
        width={1080}
        height={1920}
        defaultProps={{
          activeQuestions: sampleQuestions,
          questionOffset: 0,
          questionTotal: 4,
          brainBreakAfterIndex: 1,
        }}
      />
      <Composition
        id="QuizBlitzSyncSample4K"
        component={QuizEpisode}
        durationInFrames={syncSampleDurationFrames}
        fps={FPS}
        width={3840}
        height={2160}
        defaultProps={{
          activeQuestions: sampleQuestions,
          questionOffset: 0,
          questionTotal: 4,
          brainBreakAfterIndex: 1,
        }}
      />
      <Composition
        id="EpisodePromoShort"
        component={EpisodePromo}
        durationInFrames={PROMO_DURATION_SEC * FPS}
        fps={FPS}
        width={1080}
        height={1920}
        defaultProps={{
          channelName: episodeData.channelName,
          channelLogo,
          topic: episodeData.topic ?? 'Amazing Knowledge',
          title: episodeData.episodeTitle,
          subtitle: episodeData.subtitle,
          topicImage,
          episodeAudioPath,
          musicTrack: episodeData.musicTrack ?? 'audio/bg-music.mp3',
          episodeNumber,
          audioExtension,
        }}
      />
      <Composition
        id="QuizThumbnail"
        component={ThumbnailCard}
        durationInFrames={1}
        fps={FPS}
        width={1280}
        height={720}
        defaultProps={{
          episodeNumber,
          channelLogo,
          episodeTitle: episodeData.episodeTitle,
          topic: episodeData.topic ?? 'Amazing Knowledge',
          topicImage,
          featuredQuestion: selectedLandscapeQuestion,
        }}
      />
      <Composition
        id="QuizShortThumbnailPart1"
        component={ThumbnailCard}
        durationInFrames={1}
        fps={FPS}
        width={1080}
        height={1920}
        defaultProps={{
          variant: 'short',
          episodeNumber,
          channelLogo,
          episodeTitle: episodeData.episodeTitle,
          topic: episodeData.topic ?? 'Amazing Knowledge',
          topicImage,
          featuredQuestion: selectedShortPart1Question,
        }}
      />
      <Composition
        id="QuizShortThumbnailPart2"
        component={ThumbnailCard}
        durationInFrames={1}
        fps={FPS}
        width={1080}
        height={1920}
        defaultProps={{
          variant: 'short',
          episodeNumber,
          channelLogo,
          episodeTitle: episodeData.episodeTitle,
          topic: episodeData.topic ?? 'Amazing Knowledge',
          topicImage,
          featuredQuestion: selectedShortPart2Question,
        }}
      />
      <Composition
        id="SameNameHunterFreedomTrailStudio"
        component={SameNameHunterFreedomTrailStudio}
        durationInFrames={5387}
        fps={30}
        width={1920}
        height={1080}
      />
    </>
  );
};
