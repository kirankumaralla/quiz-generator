import React from 'react';
import { AbsoluteFill, Audio, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { getEpisodeTheme } from '../episodeTheme';
import { SocialActions } from './SocialActions';
import { ChannelLogo } from './ChannelLogo';
import { getContentScale } from '../contentScale';

export const IntroCard: React.FC<{
  episodeNumber: number;
  channelLogo?: string;
  topicImage: string;
  channelName: string;
  title: string;
  subtitle: string;
  questionCount: number;
}> = ({ episodeNumber, channelLogo, topicImage, channelName, title, subtitle, questionCount }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const contentScale = getContentScale(width, height);
  const theme = getEpisodeTheme(episodeNumber);

  const titlePop = spring({ frame, fps, config: { damping: 12, stiffness: 140 } });
  const badgePop = spring({ frame: Math.max(0, frame - 12), fps, config: { damping: 14 } });

  return (
    <AbsoluteFill className="bg-slate-950 text-white flex flex-col items-center justify-center p-10 lg:p-16 font-sans">
      <Img
        src={staticFile(topicImage)}
        style={{ objectFit: 'cover', filter: 'brightness(0.52) saturate(0.9)' }}
        className="absolute inset-0 w-full h-full"
      />
      <div className="absolute inset-0" style={{ backgroundColor: theme.overlay }} />
      <ChannelLogo src={channelLogo} size="large" />

      <div style={{ transform: `scale(${contentScale})` }} className="z-10 flex flex-col items-center">
        <div
          style={{ transform: `scale(${titlePop})` }}
          className="flex flex-col items-center text-center max-w-5xl"
        >
          <span className="px-6 py-2 mb-6 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-300 text-xl lg:text-2xl font-bold tracking-widest uppercase">
            WELCOME TO {channelName} • EPISODE {episodeNumber} • {questionCount} ROUNDS
          </span>

          <h1 className="text-6xl lg:text-8xl font-black tracking-tight text-white mb-6">
            {title}
          </h1>

          <p className="text-3xl lg:text-4xl font-medium text-slate-300 mb-12">{subtitle}</p>
        </div>

        <div
          style={{
            opacity: badgePop,
            transform: `translateY(${interpolate(badgePop, [0, 1], [30, 0])}px)`,
          }}
          className="flex flex-wrap justify-center gap-4 lg:gap-5"
        >
          {[
            { label: 'EASY', color: 'from-emerald-400 to-teal-500' },
            { label: 'MEDIUM', color: 'from-sky-400 to-indigo-500' },
            { label: 'HARD', color: 'from-amber-400 to-orange-500' },
            { label: 'IMPOSSIBLE', color: 'from-rose-500 to-purple-600' },
          ].map((tier) => (
            <span
              key={tier.label}
              className={`px-6 py-2.5 lg:px-7 lg:py-3 rounded-2xl text-xl lg:text-2xl font-extrabold bg-gradient-to-r ${tier.color} text-slate-950 shadow-lg`}
            >
              {tier.label}
            </span>
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const OutroCard: React.FC<{
  section: 'challenge' | 'subscribe';
  channelName: string;
  channelLogo?: string;
  questionCount: number;
  viewerChallenge?: { question: string; answer: string };
  previousViewerChallenge?: { question: string; answer: string } | null;
  subscribePrompt?: string;
  episodeAudioPath: string;
  episodeNumber: number;
  topicImage: string;
  audioExtension: 'mp3' | 'wav';
}> = ({
  section,
  episodeNumber,
  channelLogo,
  topicImage,
  channelName,
  questionCount,
  viewerChallenge,
  previousViewerChallenge,
  subscribePrompt,
  episodeAudioPath,
  audioExtension,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const contentScale = getContentScale(width, height);
  const theme = getEpisodeTheme(episodeNumber);

  const cardSpring = spring({ frame, fps, config: { damping: 14 } });
  const pulse = 1 + 0.04 * Math.sin((frame / fps) * Math.PI * 2.5);

  return (
    <AbsoluteFill className="bg-slate-950 text-white flex flex-col items-center justify-center p-10 lg:p-16 font-sans">
      <Img
        src={staticFile(topicImage)}
        style={{ objectFit: 'cover', filter: 'brightness(0.52) saturate(0.9)' }}
        className="absolute inset-0 w-full h-full"
      />
      <div className="absolute inset-0" style={{ backgroundColor: theme.overlay }} />
      <ChannelLogo src={channelLogo} size="large" />
      {section === 'challenge' && viewerChallenge && (
        <Audio src={staticFile(`${episodeAudioPath}/viewer-challenge.${audioExtension}`)} volume={1.45} />
      )}
      {section === 'subscribe' && subscribePrompt && (
        <Audio src={staticFile(`${episodeAudioPath}/subscribe-prompt.${audioExtension}`)} volume={1.45} />
      )}

      <div
        style={{ transform: `scale(${cardSpring * contentScale})` }}
        className="z-10 w-full max-w-4xl rounded-3xl bg-white/5 border border-white/15 backdrop-blur-xl p-10 lg:p-16 text-center shadow-2xl flex flex-col items-center"
      >
        {section === 'challenge' ? (
          <>
            <h2 className="text-5xl lg:text-7xl font-black text-white mb-6">VIEWER CHALLENGE</h2>
            <p className="text-2xl lg:text-3xl text-slate-300 mb-8">
              Drop your score out of <span className="text-emerald-400 font-bold">{questionCount}</span> in the comments!
            </p>
            {viewerChallenge && (
              <div className="mb-10 rounded-2xl border border-sky-400/25 bg-sky-500/10 px-8 py-6 max-w-3xl">
              {previousViewerChallenge && (
                <div className="mb-5 pb-5 border-b border-sky-400/20">
                  <p className="text-lg lg:text-2xl font-bold text-emerald-300 mb-2">
                    ANSWER FROM LAST CHALLENGE
                  </p>
                  <p className="text-xl lg:text-3xl text-white mb-2">
                    {previousViewerChallenge.question}
                  </p>
                  <p className="text-xl lg:text-3xl font-black text-emerald-300">
                    {previousViewerChallenge.answer}
                  </p>
                </div>
              )}
              <p className="text-xl lg:text-3xl font-bold text-sky-200 mb-3">
                NEW VIEWER CHALLENGE
              </p>
              <p className="text-2xl lg:text-4xl text-white mb-3">{viewerChallenge.question}</p>
              <p className="text-lg lg:text-2xl text-sky-300">
                Pause the video and share your answer in the comments!
              </p>
              </div>
            )}
          </>
        ) : (
          <>
            <h2 className="text-5xl lg:text-7xl font-black text-white mb-6">EPISODE COMPLETE!</h2>
            <p className="text-2xl lg:text-3xl text-slate-300 mb-12">
              Thanks for watching and playing with <span className="text-emerald-400 font-bold">{channelName}</span>!
            </p>
            <SocialActions />
            <div
              style={{ transform: `scale(${pulse})` }}
              className="mt-8 px-10 py-5 lg:px-14 lg:py-6 rounded-full bg-gradient-to-r from-rose-500 to-red-600 text-white text-2xl lg:text-4xl font-black tracking-wider shadow-[0_0_40px_rgba(244,63,94,0.6)]"
            >
              LIKE &amp; SUBSCRIBE
            </div>
            {subscribePrompt && (
              <p className="mt-8 text-2xl lg:text-3xl text-slate-200 max-w-3xl">{subscribePrompt}</p>
            )}
          </>
        )}
      </div>
    </AbsoluteFill>
  );
};
