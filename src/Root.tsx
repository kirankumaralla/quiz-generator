import { QuizKitzInto } from './QuizKitzInto';
import { Into } from './Into';
import { SameNameHunterFreedomTrailStudio } from './SameNameHunterFreedomTrailStudio';
import React, { useMemo } from 'react';
import {
  Audio,
  Composition,
  OffthreadVideo,
  Sequence,
  Series,
  interpolate,
  staticFile,
  useVideoConfig,
  Folder,
} from 'remotion';
import episodeDataJson from './data/episode.json';
import channelIntro from './data/channel-intro.json';
import { QuizCard, QuestionItem } from './components/QuizCard';
import { IntroCard, OutroCard } from './components/IntroOutro';
import { ThumbnailCard } from './components/Thumbnail';
import { BrainBreak, BrainBreakData } from './components/BrainBreak';
import { EpisodePromo, PROMO_DURATION_SEC } from './components/EpisodePromo';

const FPS = 60;
const channelIntroFrames = Math.round(channelIntro.sourceFrames / channelIntro.sourceFps * FPS);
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
  viewerChallengeAnswerDurationSec?: number;
  subscribePrompt?: string;
  subscribePromptDurationSec?: number;
  answerDelaySec?: number;
  questions: QuestionItem[];
  shortQuestionIndices?: number[];
  format?: 'standard' | 'picture-guess' | 'christmas-special';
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
        2,
        brainBreakData.ttsChallengeAnswerDurationSec ?? 2,
        brainBreakData.ttsResumeDurationSec,
      ].reduce(
        (sum, duration) => sum + Math.max(1, Math.round(duration * FPS)),
        0,
      )
    : Math.max(1, Math.round((brainBreakData.durationSec / (brainBreakData.facts.length + 1)) * FPS)) *
      (brainBreakData.facts.length + 1)
  : 0;
const challengeIntroSec = episodeData.viewerChallenge
  ? Math.max(episodeData.outroSec, episodeData.viewerChallengeDurationSec ?? 0)
  : 0;
const challengeAnswerSec = episodeData.viewerChallenge
  ? Math.max(episodeData.outroSec, episodeData.viewerChallengeAnswerDurationSec ?? 0)
  : 0;
const subscribeOutroSec = Math.max(
  episodeData.outroSec,
  episodeData.subscribePromptDurationSec ?? 0,
);

const QuizEpisode: React.FC<{
  activeQuestions?: QuestionItem[];
  questionIndices?: number[];
  questionOffset?: number;
  questionTotal?: number;
  brainBreakAfterIndex?: number;
  includeChallenge?: boolean;
}> = ({
  activeQuestions = questions,
  questionIndices,
  questionOffset = 0,
  questionTotal = questions.length,
  brainBreakAfterIndex = 9,
  includeChallenge = true,
}) => {
  const { durationInFrames } = useVideoConfig();

  const introFrames = Math.round(episodeData.introSec * FPS);
  const challengeIntroFrames = includeChallenge ? Math.round(challengeIntroSec * FPS) : 0;
  const challengeAnswerFrames = includeChallenge ? Math.round(challengeAnswerSec * FPS) : 0;
  const subscribeOutroFrames = Math.round(subscribeOutroSec * FPS);
  const introRangeLabel = activeQuestions.length < questions.length
    ? `QUESTIONS ${questionOffset + 1}-${questionOffset + activeQuestions.length} • `
    : '';
  const brainBreak = episodeData.brainBreak as BrainBreakData | undefined;
  const brainBreakFrames = brainBreakDurationFrames;

  const speechWindows = useMemo(() => {
    const windows: Array<[number, number]> = [[0, introFrames]];
    let cursor = introFrames;
    if (challengeIntroFrames) {
      windows.push([cursor, cursor + challengeIntroFrames]);
      cursor += challengeIntroFrames;
    }

    for (let i = 0; i < activeQuestions.length; i++) {
      const q = activeQuestions[i];
      const timerFrames = Math.round(q.timerSec * FPS);
      const answerDelayFrames = Math.round(answerDelaySec * FPS);
      const revealFrames = Math.round(q.revealSec * FPS);

      windows.push([
        cursor + 6,
        cursor + (episodeData.format === 'christmas-special'
          ? timerFrames - 4
          : Math.min(timerFrames - 4, Math.round(2.3 * FPS))),
      ]);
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
          2,
          brainBreak.ttsChallengeAnswerDurationSec ?? 2,
          brainBreak.ttsResumeDurationSec ?? 0,
        ];
        let segmentStart = cursor;
        if (segmentDurations.length === brainBreak.facts.length + 5 && segmentDurations.every(Boolean)) {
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
    if (challengeAnswerFrames) {
      windows.push([cursor, cursor + challengeAnswerFrames]);
      cursor += challengeAnswerFrames;
    }
    windows.push([cursor, cursor + subscribeOutroFrames]);
    return windows;
  }, [
    activeQuestions,
    brainBreakAfterIndex,
    brainBreak,
    brainBreakFrames,
    challengeIntroFrames,
    challengeAnswerFrames,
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

        {challengeIntroFrames > 0 && (
          <Series.Sequence durationInFrames={challengeIntroFrames}>
            <OutroCard
              section="challenge"
              channelName={episodeData.channelName}
              channelLogo={channelLogo}
              questionCount={activeQuestions.length}
              viewerChallenge={episodeData.viewerChallenge}
              episodeAudioPath={episodeAudioPath}
              episodeNumber={episodeNumber}
              topicImage={topicImage}
              audioExtension={audioExtension}
            />
          </Series.Sequence>
        )}

        {activeQuestions.map((q, idx) => (
          <React.Fragment key={idx}>
            <Series.Sequence durationInFrames={Math.round((q.timerSec + answerDelaySec + q.revealSec) * FPS)}>
              <QuizCard
                item={q}
                index={questionOffset + idx}
                audioIndex={questionIndices?.[idx] ?? questionOffset + idx}
                total={questionTotal}
                episodeAudioPath={episodeAudioPath}
                episodeNumber={episodeNumber}
                topic={episodeData.topic ?? ''}
                channelLogo={channelLogo}
                audioExtension={audioExtension}
                topicImage={topicImage}
                answerDelaySec={answerDelaySec}
                christmasSpecial={episodeData.format === 'christmas-special'}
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

        {challengeAnswerFrames > 0 && (
          <Series.Sequence durationInFrames={challengeAnswerFrames}>
            <OutroCard
              section="answer"
              channelName={episodeData.channelName}
              channelLogo={channelLogo}
              questionCount={activeQuestions.length}
              viewerChallenge={episodeData.viewerChallenge}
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

const QuizEpisodeWithChannelIntro: React.FC<React.ComponentProps<typeof QuizEpisode>> = (props) => {
  const { width, height } = useVideoConfig();
  const introVideo = height > width ? channelIntro.portrait : channelIntro.landscape;

  return (
    <>
      <Sequence durationInFrames={channelIntroFrames}>
        <OffthreadVideo
          src={staticFile(introVideo)}
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      </Sequence>
      <Sequence from={channelIntroFrames}>
        <QuizEpisode {...props} />
      </Sequence>
    </>
  );
};

export const RemotionRoot: React.FC = () => {
  const introFrames = Math.round(episodeData.introSec * FPS);
  const challengeFrames = Math.round(challengeIntroSec * FPS) + Math.round(challengeAnswerSec * FPS);
  const outroFrames = challengeFrames + Math.round(subscribeOutroSec * FPS);
  const brainBreakFrames = brainBreakDurationFrames;

  const questionsFrames = questions.reduce(
    (sum, q) => sum + Math.round((q.timerSec + answerDelaySec + q.revealSec) * FPS),
    0
  );

  const remainingQuestionIndices = questions
    .map((_, index) => index)
    .slice(5);
  const selectedShortQuestionIndices = Array.isArray(episodeData.shortQuestionIndices)
    ? episodeData.shortQuestionIndices.filter((index) =>
        Number.isInteger(index) && index >= 5 && index < questions.length
      ).slice(0, 10)
    : remainingQuestionIndices.slice(0, 10);
  const shortQuestions = selectedShortQuestionIndices.map((index) => questions[index]);
  const shortQuestionCount = shortQuestions.length;
  const sampleQuestions = shortQuestions.slice(0, 4);
  const syncSampleDurationFrames =
    introFrames +
    sampleQuestions.reduce(
      (sum, q) => sum + Math.round((q.timerSec + answerDelaySec + q.revealSec) * FPS),
      0,
    ) +
    brainBreakFrames +
    outroFrames;
  const shortQuestionsFrames = shortQuestions.reduce(
    (sum, q) => sum + Math.round((q.timerSec + answerDelaySec + q.revealSec) * FPS),
    0
  );
  const featuredQuestion =
    questions.find((q) => q.tier === 'IMPOSSIBLE' && q.mode !== 'multiple-choice') ??
    questions[questions.length - 1];
  const thumbnailSelections = (episodeData as EpisodeData & {
    thumbnailSelections?: {
      landscapeQuestionIndex?: number;
      shortQuestionIndex?: number;
    };
  }).thumbnailSelections;
  const selectedLandscapeQuestion = questions[thumbnailSelections?.landscapeQuestionIndex ?? -1] ?? featuredQuestion;
  const selectedShortQuestion =
    shortQuestions[thumbnailSelections?.shortQuestionIndex ?? -1] ??
    shortQuestions.find((q) => q.mode === 'odd-one-out') ??
    shortQuestions[0];

  return (
    <>
      <Composition
        id="QuizBlitzModern"
        component={QuizEpisodeWithChannelIntro}
        durationInFrames={channelIntroFrames + introFrames + questionsFrames + brainBreakFrames + outroFrames}
        fps={FPS}
        width={3840}
        height={2160}
        defaultProps={{
          activeQuestions: questions,
          questionOffset: 0,
          questionTotal: questions.length,
          brainBreakAfterIndex: Math.ceil(questions.length / 2) - 1,
        }}
      />
      <Composition
        id="QuizBlitzShort"
        component={QuizEpisodeWithChannelIntro}
        durationInFrames={channelIntroFrames + introFrames + shortQuestionsFrames + outroFrames}
        fps={FPS}
        width={1080}
        height={1920}
        defaultProps={{
          activeQuestions: shortQuestions,
          questionIndices: selectedShortQuestionIndices,
          questionOffset: 0,
          questionTotal: shortQuestions.length,
          brainBreakAfterIndex: -1,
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
          questionIndices: selectedShortQuestionIndices.slice(0, 4),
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
          questionIndices: selectedShortQuestionIndices.slice(0, 4),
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
        id="QuizShortThumbnail"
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
          featuredQuestion: selectedShortQuestion,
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
      <Folder name="promotion" />
      <Folder name="QuizKitz-intro" />
      <Composition
        id="into"
        component={Into}
        durationInFrames={13184}
        fps={60}
        width={3840}
        height={2160}
      />
      <Composition
        id="QuizKitz-into"
        component={QuizKitzInto}
        durationInFrames={13184}
        fps={60}
        width={3840}
        height={2160}
      />
    </>
  );
};
