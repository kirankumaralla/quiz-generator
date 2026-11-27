import React from 'react';
import { Img, staticFile } from 'remotion';

export const ChannelLogo: React.FC<{
  src?: string;
  size?: 'small' | 'large' | 'thumbnail';
}> = ({ src, size = 'small' }) => {
  if (!src) return null;

  return (
    <div
      className={`pointer-events-none absolute right-5 top-5 z-30 ${
        size === 'large'
          ? 'h-48 w-80 lg:h-56 lg:w-96'
          : size === 'thumbnail'
          ? 'h-28 w-56'
          : 'h-14 w-28 lg:h-20 lg:w-40'
      }`}
    >
      <Img
        src={staticFile(src)}
        alt="Quiz Kitz channel logo"
        className={
          size === 'large'
            ? 'h-full w-full scale-[1.35] object-contain'
            : size === 'thumbnail'
            ? 'h-full w-full scale-125 object-contain'
            : 'h-full w-full object-contain'
        }
      />
    </div>
  );
};
