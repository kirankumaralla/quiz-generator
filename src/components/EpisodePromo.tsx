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
import { SocialActions } from './SocialActions';

export const PROMO_DURATION_SEC = 40;
const PROMO_CTA_START_SEC = 33;

export const EpisodePromo: React.FC<{
  channelName: string;
  topic: string;
  title: string;
  subtitle: string;
  topicImage: string;
  channelLogo?: string;
  episodeAudioPath: string;
  musicTrack: string;
  episodeNumber: number;
  audioExtension: 'mp3' | 'wav';
}> = ({
  channelName,
  topic,
  title,
  subtitle,
  topicImage,
  channelLogo,
  episodeAudioPath,
  musicTrack,
  episodeNumber,
  audioExtension,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const theme = getEpisodeTheme(episodeNumber);
  const stageStarts = [0, 5.3, 11.3, 20.7, 28];
  let stageIndex = 0;
  for (let index = 1; index < stageStarts.length; index++) {
    if (frame >= stageStarts[index] * fps) {
      stageIndex = index;
    } else {
      break;
    }
  }
  const stageStart = stageStarts[stageIndex] * fps;
  const entrance = spring({ frame: frame - stageStart, fps, config: { damping: 14 } });
  const stages = [
    { eyebrow: 'WELCOME TO', headline: channelName, detail: 'Quick quizzes. Big discoveries.' },
    { eyebrow: 'COMING TOMORROW', headline: topic, detail: `${title} • ${subtitle}` },
    { eyebrow: 'PLAY • THINK • DISCOVER', headline: 'A new quiz adventure', detail: 'Quick puzzles, clever clues, and surprising facts.' },
    { eyebrow: 'YOUR NEXT CHALLENGE', headline: 'Can you beat the quiz?', detail: 'Play along and see how many answers you can get right.' },
    { eyebrow: 'DON’T MISS IT', headline: 'Like • Follow • Subscribe', detail: 'Turn on notifications. See you tomorrow!' },
  ];
  const stage = stages[stageIndex];

  return (
    <AbsoluteFill className="bg-slate-950 text-white font-sans overflow-hidden">
      <Img
        src={staticFile(topicImage)}
        style={{ objectFit: 'cover', filter: 'brightness(0.42) saturate(0.85)' }}
        className="absolute inset-0 w-full h-full"
      />
      <div className="absolute inset-0" style={{ backgroundColor: theme.overlay }} />
      <Audio src={staticFile(musicTrack)} loop volume={0.16} />
      <Audio src={staticFile(`${episodeAudioPath}/episode-promo.${audioExtension}`)} volume={1.35} playbackRate={1.5} />
      <Sequence from={PROMO_CTA_START_SEC * fps}>
        <Audio src={staticFile(`${episodeAudioPath}/episode-promo-cta.${audioExtension}`)} volume={1.35} playbackRate={1.3} />
      </Sequence>
      <div
        style={{ opacity: interpolate(entrance, [0, 1], [0, 1]), transform: `scale(${entrance})` }}
        className="relative z-10 flex h-full flex-col items-center justify-center p-8 text-center"
      >
        {stageIndex === 0 && channelLogo ? (
          <Img
            src={staticFile(channelLogo)}
            alt={`${channelName} logo`}
            className="mb-6 h-48 w-80 scale-[1.35] object-contain lg:h-56 lg:w-96"
          />
        ) : (
          <>
            <span className="mb-6 rounded-full border border-sky-300/40 bg-sky-400/15 px-6 py-3 text-xl font-black tracking-[0.2em] text-sky-200 lg:text-3xl">
              {stage.eyebrow}
            </span>
            <h1 className="mb-6 max-w-5xl text-6xl font-black leading-tight lg:text-8xl">
              {stage.headline}
            </h1>
          </>
        )}
        <p className="max-w-4xl text-2xl font-semibold leading-relaxed text-slate-100 lg:text-4xl">
          {stage.detail}
        </p>
        {stageIndex === 4 && (
          <div className="mt-8">
            <SocialActions />
          </div>
        )}
        <div className="mt-12 flex gap-3" aria-hidden="true">
          {stages.map((item, index) => (
            <span
              key={item.eyebrow}
              className={`h-2 w-10 rounded-full ${index === stageIndex ? 'bg-sky-300' : 'bg-white/35'}`}
            />
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};
