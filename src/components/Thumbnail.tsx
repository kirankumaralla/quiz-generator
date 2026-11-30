import React from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import { QuestionItem } from './QuizCard';
import { ChannelLogo } from './ChannelLogo';
import { getThumbnailTheme } from '../episodeTheme';
import { FlagImage, getFlagCode } from './FlagImage';

export const ThumbnailCard: React.FC<{
  variant?: 'landscape' | 'short';
  episodeNumber: number;
  episodeTitle: string;
  topic: string;
  topicImage: string;
  channelLogo?: string;
  featuredQuestion: QuestionItem;
}> = ({
  variant = 'landscape',
  episodeNumber,
  episodeTitle,
  topic,
  topicImage,
  channelLogo,
  featuredQuestion,
}) => {
  const theme = getThumbnailTheme(topic, episodeNumber);
  const isFlagEpisode = topic.toLowerCase() === 'national flags';
  const layout = variant === 'short' ? 2 : (episodeNumber - 1) % 3;
  const isShort = variant === 'short';
  const titleLength = episodeTitle.length;
  const titleFontSize = isShort
    ? titleLength > 34 ? 54 : titleLength > 24 ? 60 : 68
    : titleLength > 34 ? 58 : titleLength > 24 ? 64 : 72;
  const topicFontSize = isShort ? 20 : topic.length > 22 ? 24 : 28;
  let hookVisual: string | string[];
  if (featuredQuestion.mode === 'multiple-choice') {
    hookVisual = featuredQuestion.prompt;
  } else if (featuredQuestion.mode === 'odd-one-out') {
    hookVisual = featuredQuestion.grid.slice(0, 9);
  } else {
    hookVisual = featuredQuestion.clue;
  }
  const hookPrompt = featuredQuestion.prompt;
  const hookChoices = featuredQuestion.mode === 'multiple-choice'
    ? featuredQuestion.options
    : null;
  const hookText = typeof hookVisual === 'string'
    ? hookVisual.replace(/\s+/g, ' ').trim()
    : '';
  const dynamicHookFontSize = hookText.length > 10
    ? (isShort ? 34 : 44)
    : hookText.length > 6
      ? (isShort ? 42 : 52)
      : (isShort ? 52 : 64);
  const hookPromptFontSize = isShort
    ? hookPrompt.length > 26 ? 54 : hookPrompt.length > 18 ? 62 : 68
    : hookPrompt.length > 26 ? 38 : hookPrompt.length > 18 ? 44 : 48;

  return (
    <AbsoluteFill
      className={`bg-slate-950 text-white font-sans flex items-center justify-between overflow-hidden ${
        layout === 0
          ? 'flex-row p-14'
          : layout === 1
          ? 'flex-row-reverse p-14'
          : 'flex-col justify-start gap-5 px-10 pt-44 pb-12'
      }`}
    >
      <Img
        src={staticFile(topicImage)}
        style={{ objectFit: 'cover', filter: 'brightness(0.52) saturate(0.9)' }}
        className="absolute inset-0 w-full h-full"
      />
      <div className="absolute inset-0 bg-slate-950/40" />
      <ChannelLogo src={channelLogo} size="thumbnail" />

      <div
        className={`z-10 flex flex-col justify-center ${
          layout === 2 ? 'w-full h-[34%] items-center text-center shrink-0' : 'w-[56%] items-start pr-6'
        }`}
      >
        <span
          className="px-5 py-2 mb-3 rounded-xl text-slate-950 font-black tracking-wider uppercase"
          style={{ backgroundColor: theme.accent, boxShadow: `0 0 25px ${theme.accent}`, fontSize: topicFontSize }}
        >
          {topic}
        </span>

        <h1
          className="font-black leading-[1.02] tracking-tight text-white uppercase drop-shadow-lg mb-3"
          style={{ fontSize: titleFontSize, maxWidth: isShort ? 880 : '100%' }}
        >
          {episodeTitle}
        </h1>

        <div className="flex items-center gap-3" style={{ fontSize: isShort ? 18 : 24 }}>
          <span className="px-4 py-1.5 rounded-lg bg-emerald-400 text-slate-950 font-extrabold">
            EASY
          </span>
          <span className="text-slate-400 font-bold">→</span>
          <span className="px-4 py-1.5 rounded-lg bg-rose-500 text-white font-extrabold">
            IMPOSSIBLE
          </span>
        </div>
      </div>

      <div
        className={`z-10 rounded-3xl bg-white/10 border-2 border-white/25 backdrop-blur-xl flex flex-col items-center justify-center relative shadow-2xl ${
          layout === 2 ? 'w-full h-[56%] px-6 pb-6 pt-14 shrink-0' : 'w-[44%] h-full p-8'
        }`}
      >
        <span
          className={`absolute ${
            layout === 2 ? 'top-2' : '-top-5 left-5'
          } px-6 py-1.5 rounded-full bg-amber-400 text-slate-950 font-black tracking-wide shadow-lg`}
          style={{ fontSize: isShort ? 18 : 24 }}
        >
          CAN YOU SOLVE THIS?
        </span>

        {featuredQuestion.mode === 'clue' && featuredQuestion.clueImage ? (
          <>
            <div className="font-black text-white text-center leading-tight mb-4" style={{ fontSize: hookPromptFontSize }}>
              {hookPrompt}
            </div>
            <Img src={staticFile(featuredQuestion.clueImage)} className="max-w-full object-contain" style={{ maxHeight: isShort ? 600 : 270 }} />
          </>
        ) : hookChoices ? (
          <>
            <div
              className="font-black text-white text-center leading-tight mb-5 max-w-full"
              style={{ fontSize: hookPromptFontSize }}
            >
              {hookPrompt}
            </div>
            <div className={`grid grid-cols-2 ${layout === 2 ? 'gap-3' : 'gap-4'}`}>
              {hookChoices.map((option, i) => (
                <div
                  key={i}
                  className={`rounded-2xl bg-slate-900/80 flex items-center justify-center text-white font-black ${
                    layout === 2 ? 'w-52 h-32 text-6xl' : 'w-40 h-28 text-5xl'
                  }`}
                >
                  {option}
                </div>
              ))}
            </div>
          </>
        ) : Array.isArray(hookVisual) ? (
          <>
            <div
              className="font-black text-white text-center leading-tight mb-4 max-w-full"
              style={{ fontSize: hookPromptFontSize }}
            >
              {hookPrompt}
            </div>
            <div className={`grid grid-cols-3 ${layout === 2 ? 'gap-2' : 'gap-3'}`}>
              {hookVisual.map((emoji, i) => (
                <div
                  key={i}
                  className={`rounded-2xl bg-slate-900/80 flex items-center justify-center ${
                    layout === 2 ? 'w-20 h-20 text-5xl' : 'w-24 h-24 text-6xl'
                  }`}
                >
                  {isFlagEpisode && getFlagCode(emoji) ? (
                    <FlagImage value={emoji} style={{ width: '78%', height: '78%' }} />
                  ) : emoji}
                </div>
              ))}
            </div>
          </>
        ) : (
          <div
            className="flex flex-col items-center gap-3 font-black tracking-widest text-sky-300 text-center break-words leading-snug max-w-full"
            style={{ fontSize: dynamicHookFontSize }}
          >
            <span
              className="text-white tracking-normal leading-tight mb-2"
              style={{ fontSize: hookPromptFontSize }}
            >
              {hookPrompt}
            </span>
            {isFlagEpisode && getFlagCode(hookVisual) ? (
              <FlagImage value={hookVisual} style={{ width: 160, height: 110 }} />
            ) : null}
            {hookVisual}
          </div>
        )}

        <div
          className={`rounded-full bg-rose-500/20 border border-rose-400 text-rose-300 font-black tracking-widest ${
            layout === 2 ? 'mt-3 px-6 py-1 text-2xl' : 'mt-6 px-8 py-2 text-3xl'
          }`}
        >
          ???
        </div>
      </div>
    </AbsoluteFill>
  );
};
