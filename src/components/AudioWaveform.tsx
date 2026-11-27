import React from 'react';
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
            style={{ height: `${heightPct}%` }}
            className={`w-1 lg:w-1.5 rounded-full ${accentClass} opacity-85`}
          />
        );
      })}
    </div>
  );
};
