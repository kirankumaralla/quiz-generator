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
import { AudioWaveform } from './AudioWaveform';
import { getEpisodeTheme } from '../episodeTheme';
import { ChannelLogo } from './ChannelLogo';
import { getContentScale } from '../contentScale';
import { FlagImage, getFlagCode } from './FlagImage';

interface BaseQuestion {
  tier: 'EASY' | 'MEDIUM' | 'HARD' | 'IMPOSSIBLE';
  prompt: string;
  timerSec: number;
  revealSec: number;
  ttsPrompt?: string;
  ttsAnswer?: string;
}

export interface ClueQuestion extends BaseQuestion {
  mode?: 'clue';
  clue: string;
  answer: string;
  clueImage?: string;
}

export interface MultipleChoiceQuestion extends BaseQuestion {
  mode: 'multiple-choice';
  options: [string, string, string, string];
  correctIndex: number;
}

export interface OddOneOutQuestion extends BaseQuestion {
  mode: 'odd-one-out';
  columns: number;
  grid: string[];
  oddIndex: number;
}

export type QuestionItem = ClueQuestion | MultipleChoiceQuestion | OddOneOutQuestion;

const TIER_COLORS: Record<string, string> = {
  EASY: 'from-emerald-400 to-teal-500',
  MEDIUM: 'from-sky-400 to-indigo-500',
  HARD: 'from-amber-400 to-orange-500',
  IMPOSSIBLE: 'from-rose-500 to-purple-600',
};

const OPTION_LABELS = ['A', 'B', 'C', 'D'];

export const QuizCard: React.FC<{
  item: QuestionItem;
  index: number;
  audioIndex?: number;
  total: number;
  episodeAudioPath: string;
  episodeNumber: number;
  topic: string;
  channelLogo?: string;
  topicImage: string;
  audioExtension: 'mp3' | 'wav';
  answerDelaySec: number;
  christmasSpecial?: boolean;
}> = ({
  item,
  index,
  audioIndex = index,
  total,
  episodeAudioPath,
  episodeNumber,
  topic,
  channelLogo,
  topicImage,
  audioExtension,
  answerDelaySec,
  christmasSpecial = false,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const isVertical = height > width;
  const contentScale = getContentScale(width, height);
  const theme = getEpisodeTheme(episodeNumber);
  const isFlagEpisode = topic.toLowerCase() === 'national flags';
  const layout = christmasSpecial ? 0 : (episodeNumber - 1) % 3;

  const timerFrames = Math.round(item.timerSec * fps);
  const answerStartFrame = timerFrames + Math.round(answerDelaySec * fps);
  const isRevealed = frame >= answerStartFrame;

  const finalThreeStart = Math.max(0, timerFrames - 3 * fps);
  const isUrgent = !isRevealed && frame >= finalThreeStart;
  const urgentPulse = isUrgent
    ? 0.75 + 0.25 * Math.sin(((frame - finalThreeStart) / fps) * Math.PI * 2)
    : 1;

  const tickOffsets = [3, 2, 1]
    .map((secBeforeReveal) => timerFrames - secBeforeReveal * fps)
    .filter((startFrame) => startFrame >= 0);

  const cardScale = spring({ frame, fps, config: { damping: 14 } });
  const revealPop = isRevealed
    ? spring({ frame: frame - answerStartFrame, fps, config: { damping: 12, stiffness: 180 } })
    : 0;

  const barWidth = interpolate(frame, [0, timerFrames], [100, 0], { extrapolateRight: 'clamp' });

  const promptAudio = staticFile(`${episodeAudioPath}/q-${audioIndex}-prompt.${audioExtension}`);
  const answerAudio = staticFile(`${episodeAudioPath}/q-${audioIndex}-answer.${audioExtension}`);

  return (
    <AbsoluteFill
      className={`bg-slate-950 text-white flex items-center font-sans ${
        layout === 1
          ? 'flex-col justify-start'
          : layout === 2
          ? 'flex-col-reverse justify-center'
          : 'flex-col justify-center'
      } ${
        isVertical ? 'px-10 pt-36 pb-56' : 'p-16'
      }`}
    >
      <Img
        src={staticFile(topicImage)}
        style={{ objectFit: 'cover', filter: 'brightness(0.55) saturate(0.85)' }}
        className="absolute inset-0 w-full h-full"
      />
      <div className="absolute inset-0" style={{ backgroundColor: theme.overlay }} />
      <ChannelLogo src={channelLogo} size="large" />
      <div
        style={{ transform: `scale(${contentScale})` }}
        className={`w-full flex items-center ${
          layout === 2 ? 'flex-col-reverse' : 'flex-col'
        }`}
      >
        {/* Top HUD */}
        <div
          className={`w-full max-w-4xl 2xl:max-w-6xl flex justify-between items-center z-10 ${
            layout === 2 ? 'mt-6 lg:mt-10' : 'mb-6 lg:mb-10'
          }`}
        >
          <span className="text-xl lg:text-3xl font-semibold text-slate-400 tracking-wider">
            QUESTION {index + 1} / {total}
          </span>

          <AudioWaveform
            audioSrc={isRevealed ? answerAudio : promptAudio}
            startFrameOffset={isRevealed ? answerStartFrame : 6}
            barCount={isVertical ? 16 : 24}
            accentClass={isRevealed ? 'bg-emerald-400' : 'bg-sky-400'}
          />

          <span
            className={`px-5 py-1.5 lg:px-7 lg:py-2.5 rounded-full text-lg lg:text-2xl font-bold tracking-widest bg-gradient-to-r ${TIER_COLORS[item.tier]} text-slate-950 shadow-lg`}
          >
            {item.tier}
          </span>
        </div>

        {/* Main Glassmorphic Card */}
        <div
          style={{
            transform: `scale(${cardScale})`,
            backgroundColor: christmasSpecial ? 'rgba(10, 31, 44, 0.94)' : theme.panel,
            borderColor: christmasSpecial ? 'rgba(250, 204, 21, 0.7)' : theme.border,
          }}
          className={`w-full ${
            layout === 1 ? 'max-w-5xl 2xl:max-w-7xl mt-10 lg:mt-16' : 'max-w-4xl 2xl:max-w-6xl'
          } rounded-3xl border backdrop-blur-xl p-8 lg:p-14 shadow-2xl flex flex-col items-center text-center z-10`}
        >
        <p className="text-3xl lg:text-5xl font-bold text-white mb-8 lg:mb-12 leading-snug">
          {item.prompt}
        </p>

        {/* MODE 1: Clue / Puzzle */}
        {(!item.mode || item.mode === 'clue') && (
          <div className="py-8 lg:py-12 w-full">
            {!isRevealed ? (
              item.clueImage ? (
                <Img src={staticFile(item.clueImage)} className="mx-auto max-w-full object-contain" style={{ maxHeight: isVertical ? 440 : 300 }} />
              ) : (
                <div style={{ color: theme.accent }} className="text-6xl lg:text-8xl font-extrabold tracking-widest break-words">
                  {item.clue}
                </div>
              )
            ) : (
              <div
                style={{ transform: `scale(${0.85 + 0.15 * revealPop})` }}
                className="flex flex-col items-center gap-5 text-6xl lg:text-8xl font-black tracking-wide text-emerald-400 drop-shadow-[0_0_25px_rgba(52,211,153,0.5)] break-words"
              >
                {isFlagEpisode && getFlagCode(item.answer) && (
                  <FlagImage value={item.answer} style={{ width: 180, height: 120 }} />
                )}
                {item.answer}
              </div>
            )}
          </div>
        )}

        {/* MODE 2: 4-Option Multiple Choice */}
        {item.mode === 'multiple-choice' && (
          <div className="w-full grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-6">
            {item.options.map((opt, optIdx) => {
              const isWinner = isRevealed && optIdx === item.correctIndex;
              const isDimmed = isRevealed && optIdx !== item.correctIndex;
              const scale = isWinner ? 1 + 0.03 * revealPop : 1;

              return (
                <div
                  key={optIdx}
                  style={{ transform: `scale(${scale})` }}
                  className={`flex items-center gap-4 lg:gap-5 p-5 lg:p-7 rounded-2xl border text-left ${
                    isWinner
                      ? 'bg-emerald-500/25 border-emerald-400 shadow-[0_0_30px_rgba(52,211,153,0.4)]'
                      : isDimmed
                      ? 'bg-white/[0.02] border-white/5 opacity-40'
                      : christmasSpecial ? 'bg-red-900/50 border-red-300/40' : 'bg-white/10 border-white/15'
                  }`}
                >
                  <span
                    className={`w-12 h-12 lg:w-16 lg:h-16 rounded-xl flex items-center justify-center text-xl lg:text-3xl font-black shrink-0 ${
                      isWinner
                        ? 'bg-emerald-400 text-slate-950'
                        : 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                    }`}
                  >
                    {OPTION_LABELS[optIdx]}
                  </span>
                  {isFlagEpisode && getFlagCode(opt) && (
                    <FlagImage value={opt} style={{ width: 104, height: 70, flexShrink: 0 }} />
                  )}
                  <span
                    className={`text-2xl lg:text-4xl font-bold ${
                      isWinner ? 'text-emerald-300' : 'text-white'
                    }`}
                  >
                    {opt}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* MODE 3: Odd One Out Grid */}
        {item.mode === 'odd-one-out' && (
          <div
            style={{ gridTemplateColumns: `repeat(${item.columns}, minmax(0, 1fr))` }}
            className="grid gap-2.5 lg:gap-4 p-4 lg:p-6 rounded-2xl bg-slate-900/60 border border-white/10"
          >
            {item.grid.map((symbol, cellIdx) => {
              const isTarget = isRevealed && cellIdx === item.oddIndex;
              const isDimmed = isRevealed && cellIdx !== item.oddIndex;
              const cellScale = isTarget ? 1 + 0.16 * revealPop : 1;
              const tileSizeClass =
                item.columns >= 6
                  ? 'w-16 h-16 text-4xl lg:w-24 lg:h-24 lg:text-6xl'
                  : 'w-20 h-20 text-5xl lg:w-28 lg:h-28 lg:text-6xl';

              return (
                <div
                  key={cellIdx}
                  style={{ transform: `scale(${cellScale})` }}
                  className={`${tileSizeClass} rounded-xl lg:rounded-2xl flex items-center justify-center select-none ${
                    isTarget
                      ? 'bg-emerald-500/30 ring-4 ring-emerald-400 shadow-[0_0_30px_rgba(52,211,153,0.6)] z-10'
                      : isDimmed
                      ? 'opacity-30'
                      : 'bg-white/5'
                  }`}
                >
                  {isFlagEpisode && getFlagCode(symbol) ? (
                    <FlagImage value={symbol} style={{ width: '82%', height: '82%' }} />
                  ) : symbol}
                </div>
              );
            })}
          </div>
        )}

        {/* Countdown Bar */}
        <div className="w-full h-3.5 lg:h-5 bg-slate-800 rounded-full overflow-hidden mt-8 lg:mt-12">
          <div
            style={{ width: `${barWidth}%`, opacity: urgentPulse }}
            className={`h-full bg-gradient-to-r ${
              isRevealed
                ? 'from-emerald-400 to-emerald-500'
                : isUrgent
                ? 'from-rose-500 to-amber-400 shadow-[0_0_20px_rgba(244,63,94,0.8)]'
                : christmasSpecial ? 'from-red-500 to-amber-400' : TIER_COLORS[item.tier]
            }`}
          />
        </div>
      </div>
      </div>

      {/* Audio Sequences */}
      <Sequence from={6} durationInFrames={Math.max(1, timerFrames - 6)}>
        <Audio src={promptAudio} volume={1.5} />
      </Sequence>

      {tickOffsets.map((tickStart, idx) => (
        <Sequence key={tickStart} from={tickStart} durationInFrames={Math.round(0.6 * fps)}>
          <Audio src={staticFile('audio/tick.mp3')} volume={0.50 + idx * 0.2} />
        </Sequence>
      ))}

      <Sequence from={answerStartFrame}>
        <Audio src={staticFile('audio/reveal.mp3')} volume={0.65} />
        <Audio src={answerAudio} volume={1.5} />
      </Sequence>
    </AbsoluteFill>
  );
};
