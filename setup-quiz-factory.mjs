import fs from 'node:fs/promises';
import path from 'node:path';

const files = {
  'package.json': `{
  "name": "quiz-kitz-factory",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "studio": "remotion studio",
    "new": "node --env-file=.env scripts/new-episode.mjs",
    "tts": "node --env-file=.env scripts/generate-tts.mjs",
    "render:long": "remotion render QuizBlitzModern out/episode-4k.mp4 --codec=h264 --crf=18",
    "render:short": "remotion render QuizBlitzShort out/episode-short.mp4 --codec=h264 --crf=18",
    "postrender": "node --env-file=.env scripts/post-render.mjs",
    "upload": "node --env-file=.env scripts/upload-youtube.mjs",
    "produce": "npm run tts && npm run render:long && npm run render:short && npm run postrender",
    "ship": "npm run produce && npm run upload"
  },
  "dependencies": {
    "@remotion/cli": "^4.0.0",
    "@remotion/media-utils": "^4.0.0",
    "@remotion/tailwind": "^4.0.0",
    "googleapis": "^144.0.0",
    "openai": "^4.70.0",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "remotion": "^4.0.0"
  },
  "devDependencies": {
    "@types/react": "^18.3.12",
    "autoprefixer": "^10.4.20",
    "postcss": "^8.4.49",
    "tailwindcss": "^3.4.15",
    "typescript": "^5.6.3"
  }
}`,

  '.env.example': `OPENAI_API_KEY="sk-..."
YOUTUBE_CLIENT_ID="your-client-id.apps.googleusercontent.com"
YOUTUBE_CLIENT_SECRET="your-client-secret"
YOUTUBE_REFRESH_TOKEN="your-refresh-token"
`,

  'tsconfig.json': `{
  "compilerOptions": {
    "target": "ES2022",
    "module": "commonjs",
    "jsx": "react-jsx",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "forceConsistentCasingInFileNames": true
  },
  "include": ["src"]
}`,

  'remotion.config.ts': `import { Config } from '@remotion/cli/config';
import { enableTailwind } from '@remotion/tailwind';

Config.overrideWebpackConfig((currentConfiguration) => {
  return enableTailwind(currentConfiguration);
});
`,

  'tailwind.config.js': `module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: { extend: {} },
  plugins: [],
};
`,

  'src/index.css': `@tailwind base;
@tailwind components;
@tailwind utilities;
`,

  'src/index.ts': `import './index.css';
import { registerRoot } from 'remotion';
import { RemotionRoot } from './Root';

registerRoot(RemotionRoot);
`,

  'src/components/AudioWaveform.tsx': `import React from 'react';
import { useAudioData, visualizeAudio } from '@remotion/media-utils';
import { useCurrentFrame, useVideoConfig } from 'remotion';

export const AudioWaveform: React.FC<{
  audioSrc: string;
  startFrameOffset?: number;
  barCount?: number;
  accentClass?: string;
}> = ({
  audioSrc,
  startFrameOffset = 0,
  barCount = 24,
  accentClass = 'bg-sky-400',
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const audioData = useAudioData(audioSrc);

  const relativeFrame = Math.max(0, frame - startFrameOffset);
  const frequencies = audioData
    ? visualizeAudio({
        fps,
        frame: relativeFrame,
        audioData,
        numberOfSamples: 32,
      })
    : new Array(32).fill(0);

  const vocalBars = frequencies.slice(1, barCount + 1);

  return (
    <div className="flex items-center justify-center gap-1.5 h-8 px-4 py-1 rounded-full bg-white/5 border border-white/10">
      {vocalBars.map((amp, i) => {
        const centerBoost = 1 - (Math.abs(i - barCount / 2) / (barCount / 2)) * 0.35;
        const heightPct = Math.min(100, Math.max(14, amp * 340 * centerBoost));

        return (
          <div
            key={i}
            style={{ height: \`\${heightPct}%\` }}
            className={\`w-1 lg:w-1.5 rounded-full \${accentClass} opacity-85\`}
          />
        );
      })}
    </div>
  );
};
`,

  'src/components/QuizCard.tsx': `import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { AudioWaveform } from './AudioWaveform';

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

export const QuizCard: React.FC<{ item: QuestionItem; index: number; total: number }> = ({
  item,
  index,
  total,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const isVertical = height > width;

  const timerFrames = Math.round(item.timerSec * fps);
  const isRevealed = frame >= timerFrames;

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
    ? spring({ frame: frame - timerFrames, fps, config: { damping: 12, stiffness: 180 } })
    : 0;

  const barWidth = interpolate(frame, [0, timerFrames], [100, 0], { extrapolateRight: 'clamp' });

  const promptAudio = staticFile(\`audio/tts/q-\${index}-prompt.mp3\`);
  const answerAudio = staticFile(\`audio/tts/q-\${index}-answer.mp3\`);

  return (
    <AbsoluteFill
      className={\`bg-slate-950 text-white flex flex-col items-center justify-center font-sans \${
        isVertical ? 'px-10 pt-36 pb-56' : 'p-16'
      }\`}
    >
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_rgba(56,189,248,0.12),_transparent_70%)]" />

      {/* Top HUD */}
      <div className="w-full max-w-4xl 2xl:max-w-6xl flex justify-between items-center mb-6 lg:mb-10 z-10">
        <span className="text-xl lg:text-3xl font-semibold text-slate-400 tracking-wider">
          QUESTION {index + 1} / {total}
        </span>

        <AudioWaveform
          audioSrc={isRevealed ? answerAudio : promptAudio}
          startFrameOffset={isRevealed ? timerFrames : 6}
          barCount={isVertical ? 16 : 24}
          accentClass={isRevealed ? 'bg-emerald-400' : 'bg-sky-400'}
        />

        <span
          className={\`px-5 py-1.5 lg:px-7 lg:py-2.5 rounded-full text-lg lg:text-2xl font-bold tracking-widest bg-gradient-to-r \${TIER_COLORS[item.tier]} text-slate-950 shadow-lg\`}
        >
          {item.tier}
        </span>
      </div>

      {/* Main Glassmorphic Card */}
      <div
        style={{ transform: \`scale(\${cardScale})\` }}
        className="w-full max-w-4xl 2xl:max-w-6xl rounded-3xl bg-white/5 border border-white/15 backdrop-blur-xl p-8 lg:p-14 shadow-2xl flex flex-col items-center text-center z-10"
      >
        <p className="text-3xl lg:text-5xl font-bold text-white mb-8 lg:mb-12 leading-snug">
          {item.prompt}
        </p>

        {/* MODE 1: Clue / Puzzle */}
        {(!item.mode || item.mode === 'clue') && (
          <div className="py-8 lg:py-12 w-full">
            {!isRevealed ? (
              <div className="text-6xl lg:text-8xl font-extrabold tracking-widest text-sky-300 break-words">
                {item.clue}
              </div>
            ) : (
              <div
                style={{ transform: \`scale(\${0.85 + 0.15 * revealPop})\` }}
                className="text-6xl lg:text-8xl font-black tracking-wide text-emerald-400 drop-shadow-[0_0_25px_rgba(52,211,153,0.5)] break-words"
              >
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
                  style={{ transform: \`scale(\${scale})\` }}
                  className={\`flex items-center gap-4 lg:gap-5 p-5 lg:p-7 rounded-2xl border text-left \${
                    isWinner
                      ? 'bg-emerald-500/25 border-emerald-400 shadow-[0_0_30px_rgba(52,211,153,0.4)]'
                      : isDimmed
                      ? 'bg-white/[0.02] border-white/5 opacity-40'
                      : 'bg-white/10 border-white/15'
                  }\`}
                >
                  <span
                    className={\`w-12 h-12 lg:w-16 lg:h-16 rounded-xl flex items-center justify-center text-xl lg:text-3xl font-black shrink-0 \${
                      isWinner
                        ? 'bg-emerald-400 text-slate-950'
                        : 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                    }\`}
                  >
                    {OPTION_LABELS[optIdx]}
                  </span>
                  <span
                    className={\`text-2xl lg:text-4xl font-bold \${
                      isWinner ? 'text-emerald-300' : 'text-white'
                    }\`}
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
            style={{ gridTemplateColumns: \`repeat(\${item.columns}, minmax(0, 1fr))\` }}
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
                  style={{ transform: \`scale(\${cellScale})\` }}
                  className={\`\${tileSizeClass} rounded-xl lg:rounded-2xl flex items-center justify-center select-none \${
                    isTarget
                      ? 'bg-emerald-500/30 ring-4 ring-emerald-400 shadow-[0_0_30px_rgba(52,211,153,0.6)] z-10'
                      : isDimmed
                      ? 'opacity-30'
                      : 'bg-white/5'
                  }\`}
                >
                  {symbol}
                </div>
              );
            })}
          </div>
        )}

        {/* Countdown Bar */}
        <div className="w-full h-3.5 lg:h-5 bg-slate-800 rounded-full overflow-hidden mt-8 lg:mt-12">
          <div
            style={{ width: \`\${barWidth}%\`, opacity: urgentPulse }}
            className={\`h-full bg-gradient-to-r \${
              isRevealed
                ? 'from-emerald-400 to-emerald-500'
                : isUrgent
                ? 'from-rose-500 to-amber-400 shadow-[0_0_20px_rgba(244,63,94,0.8)]'
                : TIER_COLORS[item.tier]
            }\`}
          />
        </div>
      </div>

      {/* Audio Sequences */}
      <Sequence from={6} durationInFrames={Math.max(1, timerFrames - 6)}>
        <Audio src={promptAudio} volume={1.0} />
      </Sequence>

      {tickOffsets.map((tickStart, idx) => (
        <Sequence key={tickStart} from={tickStart} durationInFrames={Math.round(0.6 * fps)}>
          <Audio src={staticFile('audio/tick.mp3')} volume={0.55 + idx * 0.2} />
        </Sequence>
      ))}

      <Sequence from={timerFrames}>
        <Audio src={staticFile('audio/reveal.mp3')} volume={0.65} />
        <Audio src={answerAudio} volume={1.0} />
      </Sequence>
    </AbsoluteFill>
  );
};
`,

  'src/components/IntroOutro.tsx': `import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

export const IntroCard: React.FC<{
  channelName: string;
  title: string;
  subtitle: string;
  questionCount: number;
}> = ({ channelName, title, subtitle, questionCount }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const titlePop = spring({ frame, fps, config: { damping: 12, stiffness: 140 } });
  const badgePop = spring({ frame: Math.max(0, frame - 12), fps, config: { damping: 14 } });

  return (
    <AbsoluteFill className="bg-slate-950 text-white flex flex-col items-center justify-center p-10 lg:p-16 font-sans">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_rgba(56,189,248,0.2),_transparent_65%)]" />

      <div
        style={{ transform: \`scale(\${titlePop})\` }}
        className="z-10 flex flex-col items-center text-center max-w-5xl"
      >
        <span className="px-6 py-2 mb-6 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-300 text-xl lg:text-2xl font-bold tracking-widest uppercase">
          {channelName} • {questionCount} ROUNDS
        </span>

        <h1 className="text-6xl lg:text-8xl font-black tracking-tight bg-gradient-to-r from-white via-sky-200 to-indigo-400 bg-clip-text text-transparent mb-6">
          {title}
        </h1>

        <p className="text-3xl lg:text-4xl font-medium text-slate-300 mb-12">{subtitle}</p>
      </div>

      <div
        style={{
          opacity: badgePop,
          transform: \`translateY(\${interpolate(badgePop, [0, 1], [30, 0])}px)\`,
        }}
        className="z-10 flex flex-wrap justify-center gap-4 lg:gap-5"
      >
        {[
          { label: 'EASY', color: 'from-emerald-400 to-teal-500' },
          { label: 'MEDIUM', color: 'from-sky-400 to-indigo-500' },
          { label: 'HARD', color: 'from-amber-400 to-orange-500' },
          { label: 'IMPOSSIBLE', color: 'from-rose-500 to-purple-600' },
        ].map((tier) => (
          <span
            key={tier.label}
            className={\`px-6 py-2.5 lg:px-7 lg:py-3 rounded-2xl text-xl lg:text-2xl font-extrabold bg-gradient-to-r \${tier.color} text-slate-950 shadow-lg\`}
          >
            {tier.label}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  );
};

export const OutroCard: React.FC<{ channelName: string; questionCount: number }> = ({
  channelName,
  questionCount,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const cardSpring = spring({ frame, fps, config: { damping: 14 } });
  const pulse = 1 + 0.04 * Math.sin((frame / fps) * Math.PI * 2.5);

  return (
    <AbsoluteFill className="bg-slate-950 text-white flex flex-col items-center justify-center p-10 lg:p-16 font-sans">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_rgba(244,63,94,0.18),_transparent_65%)]" />

      <div
        style={{ transform: \`scale(\${cardSpring})\` }}
        className="z-10 w-full max-w-4xl rounded-3xl bg-white/5 border border-white/15 backdrop-blur-xl p-10 lg:p-16 text-center shadow-2xl flex flex-col items-center"
      >
        <h2 className="text-5xl lg:text-7xl font-black text-white mb-6">HOW MANY DID YOU GET?</h2>
        <p className="text-2xl lg:text-3xl text-slate-300 mb-12">
          Drop your score out of <span className="text-emerald-400 font-bold">{questionCount}</span> in the comments below!
        </p>

        <div
          style={{ transform: \`scale(\${pulse})\` }}
          className="px-10 py-5 lg:px-14 lg:py-6 rounded-full bg-gradient-to-r from-rose-500 to-red-600 text-white text-2xl lg:text-4xl font-black tracking-wider shadow-[0_0_40px_rgba(244,63,94,0.6)]"
        >
          SUBSCRIBE TO {channelName}
        </div>
      </div>
    </AbsoluteFill>
  );
};
`,

  'src/components/Thumbnail.tsx': `import React from 'react';
import { AbsoluteFill } from 'remotion';
import { QuestionItem } from './QuizCard';

export const ThumbnailCard: React.FC<{
  episodeTitle: string;
  featuredQuestion: QuestionItem;
}> = ({ episodeTitle, featuredQuestion }) => {
  const hookVisual =
    featuredQuestion.mode === 'clue'
      ? featuredQuestion.clue
      : featuredQuestion.mode === 'odd-one-out'
      ? featuredQuestion.grid.slice(0, 9)
      : featuredQuestion.options[0];

  return (
    <AbsoluteFill className="bg-slate-950 text-white font-sans flex flex-row items-center justify-between p-14 overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_75%_50%,_rgba(244,63,94,0.35),_transparent_60%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_50%,_rgba(56,189,248,0.22),_transparent_55%)]" />

      <div className="z-10 w-[56%] flex flex-col items-start justify-center pr-6">
        <span className="px-5 py-2 mb-5 rounded-xl bg-rose-600 text-white text-3xl font-black tracking-wider uppercase shadow-[0_0_25px_rgba(225,29,72,0.7)]">
          ONLY 1% PASS!
        </span>

        <h1 className="text-7xl font-black leading-[1.05] tracking-tight text-white uppercase drop-shadow-lg mb-6">
          {episodeTitle}
        </h1>

        <div className="flex items-center gap-3">
          <span className="px-4 py-1.5 rounded-lg bg-emerald-400 text-slate-950 text-2xl font-extrabold">
            EASY
          </span>
          <span className="text-slate-400 text-2xl font-bold">→</span>
          <span className="px-4 py-1.5 rounded-lg bg-rose-500 text-white text-2xl font-extrabold">
            IMPOSSIBLE
          </span>
        </div>
      </div>

      <div className="z-10 w-[44%] h-full rounded-3xl bg-white/10 border-2 border-white/25 backdrop-blur-xl p-8 flex flex-col items-center justify-center relative shadow-2xl">
        <span className="absolute -top-5 px-6 py-1.5 rounded-full bg-amber-400 text-slate-950 text-2xl font-black tracking-wide shadow-lg">
          CAN YOU SOLVE THIS?
        </span>

        {Array.isArray(hookVisual) ? (
          <div className="grid grid-cols-3 gap-3">
            {hookVisual.map((emoji, i) => (
              <div
                key={i}
                className="w-24 h-24 rounded-2xl bg-slate-900/80 flex items-center justify-center text-6xl"
              >
                {emoji}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-6xl font-black tracking-widest text-sky-300 text-center break-all leading-snug">
            {hookVisual}
          </div>
        )}

        <div className="mt-6 px-8 py-2 rounded-full bg-rose-500/20 border border-rose-400 text-rose-300 text-3xl font-black tracking-widest">
          ???
        </div>
      </div>
    </AbsoluteFill>
  );
};
`,

  'src/Root.tsx': `import React, { useMemo } from 'react';
import { Audio, Composition, Series, interpolate, staticFile, useVideoConfig } from 'remotion';
import episodeData from './data/episode.json';
import { QuizCard, QuestionItem } from './components/QuizCard';
import { IntroCard, OutroCard } from './components/IntroOutro';
import { ThumbnailCard } from './components/Thumbnail';

const FPS = 60;
const questions = episodeData.questions as QuestionItem[];

const QuizEpisode: React.FC<{ activeQuestions?: QuestionItem[] }> = ({
  activeQuestions = questions,
}) => {
  const { durationInFrames } = useVideoConfig();

  const introFrames = Math.round(episodeData.introSec * FPS);
  const outroFrames = Math.round(episodeData.outroSec * FPS);

  const speechWindows = useMemo(() => {
    const windows: Array<[number, number]> = [];
    let cursor = introFrames;

    for (const q of activeQuestions) {
      const timerFrames = Math.round(q.timerSec * FPS);
      const revealFrames = Math.round(q.revealSec * FPS);

      windows.push([cursor + 6, cursor + Math.min(timerFrames - 4, Math.round(2.3 * FPS))]);
      windows.push([cursor + timerFrames, cursor + timerFrames + revealFrames - 4]);

      cursor += timerFrames + revealFrames;
    }
    return windows;
  }, [introFrames, activeQuestions]);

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
      <Audio src={staticFile('audio/bg-music.mp3')} loop volume={getMusicVolume} />

      <Series>
        <Series.Sequence durationInFrames={introFrames}>
          <IntroCard
            channelName={episodeData.channelName}
            title={episodeData.episodeTitle}
            subtitle={episodeData.subtitle}
            questionCount={activeQuestions.length}
          />
          <Audio src={staticFile('audio/whoosh-intro.mp3')} volume={0.7} />
        </Series.Sequence>

        {activeQuestions.map((q, idx) => (
          <Series.Sequence key={idx} durationInFrames={Math.round((q.timerSec + q.revealSec) * FPS)}>
            <QuizCard item={q} index={idx} total={activeQuestions.length} />
          </Series.Sequence>
        ))}

        <Series.Sequence durationInFrames={outroFrames}>
          <OutroCard channelName={episodeData.channelName} questionCount={activeQuestions.length} />
        </Series.Sequence>
      </Series>
    </>
  );
};

export const RemotionRoot: React.FC = () => {
  const introFrames = Math.round(episodeData.introSec * FPS);
  const outroFrames = Math.round(episodeData.outroSec * FPS);

  const questionsFrames = questions.reduce(
    (sum, q) => sum + Math.round((q.timerSec + q.revealSec) * FPS),
    0
  );

  const shortsQuestions = questions.slice(0, 6);
  const shortsQuestionsFrames = shortsQuestions.reduce(
    (sum, q) => sum + Math.round((q.timerSec + q.revealSec) * FPS),
    0
  );

  const featuredQuestion =
    questions.find((q) => q.tier === 'IMPOSSIBLE' && q.mode !== 'multiple-choice') ??
    questions[questions.length - 1];

  return (
    <>
      <Composition
        id="QuizBlitzModern"
        component={QuizEpisode}
        durationInFrames={introFrames + questionsFrames + outroFrames}
        fps={FPS}
        width={3840}
        height={2160}
        defaultProps={{ activeQuestions: questions }}
      />
      <Composition
        id="QuizBlitzShort"
        component={QuizEpisode}
        durationInFrames={introFrames + shortsQuestionsFrames + outroFrames}
        fps={FPS}
        width={1080}
        height={1920}
        defaultProps={{ activeQuestions: shortsQuestions }}
      />
      <Composition
        id="QuizThumbnail"
        component={ThumbnailCard}
        durationInFrames={1}
        fps={FPS}
        width={1280}
        height={720}
        defaultProps={{
          episodeTitle: episodeData.episodeTitle,
          featuredQuestion,
        }}
      />
    </>
  );
};
`,

  'src/data/episode.json': `{
  "channelName": "Quiz Kitz",
  "episodeTitle": "ULTIMATE BRAIN CHALLENGE",
  "subtitle": "Can You Survive All 4 Tiers?",
  "introSec": 3.5,
  "outroSec": 5,
  "questions": [
    {
      "mode": "clue",
      "tier": "EASY",
      "prompt": "Guess the Country Without Vowels",
      "clue": "J_P_N",
      "answer": "JAPAN",
      "ttsAnswer": "It's Japan!",
      "timerSec": 4,
      "revealSec": 2
    },
    {
      "mode": "multiple-choice",
      "tier": "EASY",
      "prompt": "Which planet is known as the Red Planet?",
      "options": ["Venus", "Mars", "Jupiter", "Saturn"],
      "correctIndex": 1,
      "ttsAnswer": "It's B, Mars!",
      "timerSec": 4,
      "revealSec": 2
    },
    {
      "mode": "odd-one-out",
      "tier": "EASY",
      "prompt": "Find the Odd Emoji Out!",
      "columns": 4,
      "grid": ["🍎", "🍎", "🍎", "🍎", "🍎", "🍅", "🍎", "🍎", "🍎", "🍎", "🍎", "🍎"],
      "oddIndex": 5,
      "ttsAnswer": "Row two, column two! That's a tomato.",
      "timerSec": 4,
      "revealSec": 2.5
    },
    {
      "mode": "clue",
      "tier": "EASY",
      "prompt": "Guess the Movie from Emojis",
      "clue": "🦁👑🌅",
      "answer": "THE LION KING",
      "ttsAnswer": "It's The Lion King!",
      "timerSec": 4,
      "revealSec": 2
    },
    {
      "mode": "multiple-choice",
      "tier": "MEDIUM",
      "prompt": "What is the hardest natural substance on Earth?",
      "options": ["Quartz", "Titanium", "Diamond", "Obsidian"],
      "correctIndex": 2,
      "ttsAnswer": "It's C, Diamond!",
      "timerSec": 4.5,
      "revealSec": 2.5
    },
    {
      "mode": "clue",
      "tier": "MEDIUM",
      "prompt": "Guess the Country Without Vowels",
      "clue": "SW_TZ_RL_ND",
      "answer": "SWITZERLAND",
      "ttsAnswer": "It's Switzerland!",
      "timerSec": 4.5,
      "revealSec": 2
    },
    {
      "mode": "odd-one-out",
      "tier": "MEDIUM",
      "prompt": "Spot the Different Animal!",
      "columns": 4,
      "grid": ["🦊", "🦊", "🦊", "🦊", "🦊", "🦊", "🦊", "🐺", "🦊", "🦊", "🦊", "🦊", "🦊", "🦊", "🦊", "🦊"],
      "oddIndex": 7,
      "ttsAnswer": "Row two, column four! A wolf was hiding there.",
      "timerSec": 4.5,
      "revealSec": 2.5
    },
    {
      "mode": "clue",
      "tier": "MEDIUM",
      "prompt": "Guess the Global Brand from Emojis",
      "clue": "🧜‍♀️☕🟢",
      "answer": "STARBUCKS",
      "ttsAnswer": "It's Starbucks!",
      "timerSec": 4.5,
      "revealSec": 2
    },
    {
      "mode": "multiple-choice",
      "tier": "HARD",
      "prompt": "Which element has the chemical symbol 'W'?",
      "ttsPrompt": "Which element has the chemical symbol W?",
      "options": ["Tungsten", "Wolframite", "Bismuth", "Zirconium"],
      "correctIndex": 0,
      "ttsAnswer": "It's A, Tungsten! Named after Wolfram.",
      "timerSec": 5,
      "revealSec": 2.5
    },
    {
      "mode": "odd-one-out",
      "tier": "HARD",
      "prompt": "Find the Odd Clock Out!",
      "columns": 5,
      "grid": [
        "🕒", "🕒", "🕒", "🕒", "🕒",
        "🕒", "🕒", "🕒", "🕒", "🕒",
        "🕒", "🕒", "🕓", "🕒", "🕒",
        "🕒", "🕒", "🕒", "🕒", "🕒"
      ],
      "oddIndex": 12,
      "ttsAnswer": "Dead center! Row three, column three shows four o'clock.",
      "timerSec": 5,
      "revealSec": 2.5
    },
    {
      "mode": "clue",
      "tier": "HARD",
      "prompt": "Guess the Country Without Vowels",
      "clue": "K_Z_KHST_N",
      "answer": "KAZAKHSTAN",
      "ttsAnswer": "It's Kazakhstan!",
      "timerSec": 5,
      "revealSec": 2.5
    },
    {
      "mode": "clue",
      "tier": "HARD",
      "prompt": "Guess the Sci-Fi Movie from Emojis",
      "clue": "🌀🛌💭🏙️",
      "answer": "INCEPTION",
      "ttsAnswer": "It's Inception!",
      "timerSec": 5,
      "revealSec": 2
    },
    {
      "mode": "multiple-choice",
      "tier": "IMPOSSIBLE",
      "prompt": "How many hearts does an octopus have?",
      "options": ["1", "2", "3", "4"],
      "correctIndex": 2,
      "ttsAnswer": "It's C, three hearts!",
      "timerSec": 5,
      "revealSec": 3
    },
    {
      "mode": "odd-one-out",
      "tier": "IMPOSSIBLE",
      "prompt": "Impossible Mode: Find the Odd Lock!",
      "columns": 6,
      "grid": [
        "🔒", "🔒", "🔒", "🔒", "🔒", "🔒",
        "🔒", "🔒", "🔒", "🔒", "🔒", "🔒",
        "🔒", "🔒", "🔒", "🔒", "🔓", "🔒",
        "🔒", "🔒", "🔒", "🔒", "🔒", "🔒"
      ],
      "oddIndex": 16,
      "ttsAnswer": "Row three, column five! That lock is open.",
      "timerSec": 5,
      "revealSec": 2.5
    },
    {
      "mode": "clue",
      "tier": "IMPOSSIBLE",
      "prompt": "Final Boss: Country Without Vowels",
      "clue": "L_ _CHT_NST_ _N",
      "answer": "LIECHTENSTEIN",
      "ttsAnswer": "Final answer: Liechtenstein!",
      "timerSec": 5,
      "revealSec": 3
    }
  ]
}`,

  'scripts/system-prompt.txt': `You are an automated JSON dataset generator for a fast-paced, high-retention YouTube trivia channel.
Your ONLY output must be a single valid raw JSON object matching the QuizEpisode schema. Do NOT include markdown code fences or notes.

STRICT RULES:
1. Generate EXACTLY 15 questions ordered by difficulty:
   - Questions 1–4: "EASY" (timerSec: 4, revealSec: 2)
   - Questions 5–8: "MEDIUM" (timerSec: 4.5, revealSec: 2.2)
   - Questions 9–12: "HARD" (timerSec: 5, revealSec: 2.5)
   - Questions 13–15: "IMPOSSIBLE" (timerSec: 5, revealSec: 2.8)
2. Rotate across "clue", "multiple-choice", and "odd-one-out" (at least 4 of each).
3. "clue": Emoji puzzles or No-Vowel word puzzles (replace A, E, I, O, U with "_"). Keep answer in ALL CAPS.
4. "multiple-choice": options array of EXACTLY 4 short strings; correctIndex 0-3.
5. "odd-one-out": columns 4 (12-16 emojis) for EASY/MEDIUM, columns 5 (20 emojis) for HARD, columns 6 (24 emojis) for IMPOSSIBLE. Verify oddIndex matches the odd emoji position.
6. Keep prompt under 9 words and always include phonetic ttsAnswer.`,

  'scripts/new-episode.mjs': `import fs from 'node:fs/promises';
import path from 'node:path';
import OpenAI from 'openai';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const topic = process.argv[2] || 'General Knowledge & Pop Culture';

async function generateEpisode() {
  const systemPrompt = await fs.readFile(path.resolve('scripts/system-prompt.txt'), 'utf-8');
  console.log(\`🧠 Generating 15-question episode for niche: "\${topic}"...\`);

  const response = await openai.chat.completions.create({
    model: 'gpt-4o',
    response_format: { type: 'json_object' },
    temperature: 0.7,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: \`Channel Name: "Quiz Kitz". Generate a 15-question episode focused on: \${topic}.\` },
    ],
  });

  const parsed = JSON.parse(response.choices[0].message.content);
  parsed.questions.forEach((q, idx) => {
    if (q.mode === 'odd-one-out' && q.oddIndex >= q.grid.length) {
      throw new Error(\`Invalid oddIndex on question \${idx + 1}\`);
    }
  });

  const outPath = path.resolve('src/data/episode.json');
  await fs.writeFile(outPath, JSON.stringify(parsed, null, 2));
  console.log(\`✅ Saved new episode "\${parsed.episodeTitle}" to \${outPath}\`);
}

generateEpisode().catch((err) => { console.error(err); process.exit(1); });
`,

  'scripts/generate-tts.mjs': `import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import OpenAI from 'openai';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const EPISODE_PATH = path.resolve('src/data/episode.json');
const OUTPUT_DIR = path.resolve('public/audio/tts');
const CACHE_MANIFEST_PATH = path.join(OUTPUT_DIR, '.tts-cache.json');

const VOICE = 'nova';
const MODEL = 'tts-1-hd';

function hashText(text) {
  return crypto.createHash('sha256').update(\`\${MODEL}:\${VOICE}:\${text}\`).digest('hex');
}

function resolveAnswerSpeech(q) {
  if (q.ttsAnswer) return q.ttsAnswer;
  if (q.mode === 'multiple-choice') {
    const letters = ['A', 'B', 'C', 'D'];
    return \`It's \${letters[q.correctIndex]}, \${q.options[q.correctIndex]}!\`;
  }
  if (q.mode === 'odd-one-out') {
    const row = Math.floor(q.oddIndex / q.columns) + 1;
    const col = (q.oddIndex % q.columns) + 1;
    return \`Found it! Row \${row}, column \${col}.\`;
  }
  return \`It's \${q.answer}!\`;
}

async function synthesizeToFile(text, outFile, cache, cacheKey) {
  const digest = hashText(text);
  const fileExists = await fs.access(outFile).then(() => true).catch(() => false);
  if (fileExists && cache[cacheKey] === digest) {
    console.log(\`⏭️  Cached: \${path.basename(outFile)}\`);
    return;
  }

  console.log(\`🎙️  Generating: \${path.basename(outFile)} -> "\${text}"\`);
  const mp3 = await openai.audio.speech.create({
    model: MODEL,
    voice: VOICE,
    input: text,
    speed: 1.12,
  });

  await fs.writeFile(outFile, Buffer.from(await mp3.arrayBuffer()));
  cache[cacheKey] = digest;
}

async function main() {
  if (!process.env.OPENAI_API_KEY) throw new Error('Missing OPENAI_API_KEY');
  await fs.mkdir(OUTPUT_DIR, { recursive: true });

  const episode = JSON.parse(await fs.readFile(EPISODE_PATH, 'utf-8'));
  let cache = {};
  try { cache = JSON.parse(await fs.readFile(CACHE_MANIFEST_PATH, 'utf-8')); } catch {}

  for (let i = 0; i < episode.questions.length; i++) {
    const q = episode.questions[i];
    await synthesizeToFile(q.ttsPrompt ?? q.prompt, path.join(OUTPUT_DIR, \`q-\${i}-prompt.mp3\`), cache, \`q-\${i}-prompt\`);
    await synthesizeToFile(resolveAnswerSpeech(q), path.join(OUTPUT_DIR, \`q-\${i}-answer.mp3\`), cache, \`q-\${i}-answer\`);
  }

  await fs.writeFile(CACHE_MANIFEST_PATH, JSON.stringify(cache, null, 2));
  console.log('✅ All TTS voiceovers ready.');
}

main().catch((err) => { console.error(err); process.exit(1); });
`,

  'scripts/post-render.mjs': `import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import OpenAI from 'openai';

const execFileAsync = promisify(execFile);
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const EPISODE_PATH = path.resolve('src/data/episode.json');
const OUT_DIR = path.resolve('out');

function formatTimestamp(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return \`\${String(mins).padStart(2, '0')}:\${String(secs).padStart(2, '0')}\`;
}

function buildChapters(episode) {
  const lines = [\`00:00 Intro - \${episode.episodeTitle}\`];
  let cursorSec = episode.introSec;
  let lastTier = null;

  episode.questions.forEach((q, idx) => {
    if (q.tier !== lastTier) {
      lines.push(\`\${formatTimestamp(cursorSec)} \${q.tier} LEVEL (Question \${idx + 1})\`);
      lastTier = q.tier;
    }
    cursorSec += q.timerSec + q.revealSec;
  });

  lines.push(\`\${formatTimestamp(cursorSec)} Final Score & Subscribe\`);
  return lines.join('\\n');
}

async function generateSeoCopy(episode) {
  const questionSummary = episode.questions
    .map((q, i) => \`\${i + 1}. [\${q.tier} / \${q.mode}] \${q.prompt}\`)
    .join('\\n');

  const response = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.7,
    messages: [
      {
        role: 'system',
        content: 'Return valid JSON with keys: "titles" (array of 3 high-CTR titles under 60 chars), "description" (SEO-rich 2-paragraph hook + CTA), and "tags" (comma-separated string of 15 tags).',
      },
      {
        role: 'user',
        content: \`Channel: \${episode.channelName}\\nTitle: \${episode.episodeTitle}\\nSubtitle: \${episode.subtitle}\\nQuestions:\\n\${questionSummary}\`,
      },
    ],
  });

  return JSON.parse(response.choices[0].message.content);
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const episode = JSON.parse(await fs.readFile(EPISODE_PATH, 'utf-8'));

  const thumbPath = path.join(OUT_DIR, 'thumbnail.png');
  console.log('🖼️  Rendering high-CTR thumbnail...');
  await execFileAsync('npx', ['remotion', 'still', 'QuizThumbnail', thumbPath], {
    shell: process.platform === 'win32',
  });

  console.log('✍️  Generating YouTube SEO metadata...');
  const chapters = buildChapters(episode);
  const seo = await generateSeoCopy(episode);

  await fs.writeFile(
    path.join(OUT_DIR, 'youtube-metadata.json'),
    JSON.stringify({
      title: seo.titles[0],
      description: \`\${seo.description}\\n\\nChapters:\\n\${chapters}\`,
      tags: seo.tags.split(',').map((t) => t.trim()),
      episodeTitle: episode.episodeTitle,
    }, null, 2)
  );

  await fs.writeFile(
    path.join(OUT_DIR, 'youtube-metadata.md'),
    \`# YouTube Upload Package: \${episode.episodeTitle}\\n\\n## Title Options\\n1. \${seo.titles[0]}\\n2. \${seo.titles[1]}\\n3. \${seo.titles[2]}\\n\\n## Description\\n\${seo.description}\\n\\n### Chapters\\n\${chapters}\\n\\n## Tags\\n\\\`\${seo.tags}\\\`\\n\`
  );

  console.log('✅ Thumbnail & metadata saved to out/');
}

main().catch((err) => { console.error(err); process.exit(1); });
`,

  'scripts/upload-youtube.mjs': `import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { google } from 'googleapis';

const OUT_DIR = path.resolve('out');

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
  console.log(\`🚀 Uploading \${label} (\${(fileSize / (1024 * 1024)).toFixed(1)} MB)...\`);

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
        process.stdout.write(\`\\r   Progress: \${((evt.bytesRead / fileSize) * 100).toFixed(1)}%\`);
      },
    }
  );

  process.stdout.write('\\n');
  console.log(\`✅ \${label} -> https://studio.youtube.com/video/\${response.data.id}/edit\`);
  return response.data.id;
}

async function main() {
  const youtube = createYoutubeClient();
  const meta = JSON.parse(await fsp.readFile(path.join(OUT_DIR, 'youtube-metadata.json'), 'utf-8'));

  const longId = await uploadVideo(youtube, {
    filePath: path.join(OUT_DIR, 'episode-4k.mp4'),
    title: meta.title,
    description: meta.description,
    tags: meta.tags,
    label: '4K Long-Form Episode',
  });

  await youtube.thumbnails.set({
    videoId: longId,
    media: { mimeType: 'image/png', body: fs.createReadStream(path.join(OUT_DIR, 'thumbnail.png')) },
  });
  console.log('✅ Custom thumbnail applied.');

  await uploadVideo(youtube, {
    filePath: path.join(OUT_DIR, 'episode-short.mp4'),
    title: \`\${meta.episodeTitle} — Can You Beat All 6? #Shorts\`.slice(0, 100),
    description: 'Play the full 15-round 4K challenge on our channel!\\n\\n#Shorts #Quiz #Trivia',
    tags: [...new Set(['Shorts', ...meta.tags])].slice(0, 20),
    label: '9:16 YouTube Short',
  });

  console.log('🎉 All drafts uploaded to YouTube Studio.');
}

main().catch((err) => { console.error('❌ Upload failed:', err.response?.data || err.message); process.exit(1); });
`
};

async function unpack() {
  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = path.resolve(relPath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content, 'utf-8');
    console.log(`📄 Created \${relPath}`);
  }

  await fs.mkdir(path.resolve('public/audio/tts'), { recursive: true });
  await fs.mkdir(path.resolve('out'), { recursive: true });
  console.log('\\n✅ Project unpacked! Next steps:');
  console.log('1. npm install');
  console.log('2. Copy .env.example to .env and add your API keys');
  console.log('3. Drop bg-music.mp3, tick.mp3, reveal.mp3, and whoosh-intro.mp3 into public/audio/');
  console.log('4. Run: npm run produce (or npm run studio to preview)');
}

unpack();