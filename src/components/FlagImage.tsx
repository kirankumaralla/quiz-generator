import React from 'react';
import { Img, staticFile } from 'remotion';

const COUNTRY_FLAG_CODES: Record<string, string> = {
  albania: 'al',
  argentina: 'ar',
  australia: 'au',
  bahamas: 'bs',
  barbados: 'bb',
  belize: 'bz',
  bermuda: 'bm',
  bhutan: 'bt',
  brazil: 'br',
  canada: 'ca',
  chile: 'cl',
  china: 'cn',
  egypt: 'eg',
  ethiopia: 'et',
  germany: 'de',
  india: 'in',
  iraq: 'iq',
  italy: 'it',
  japan: 'jp',
  jordan: 'jo',
  lebanon: 'lb',
  mexico: 'mx',
  montenegro: 'me',
  nepal: 'np',
  paraguay: 'py',
  russia: 'ru',
  serbia: 'rs',
  'sri lanka': 'lk',
  syria: 'sy',
  thailand: 'th',
  usa: 'us',
  'united states': 'us',
  uruguay: 'uy',
};

export function getFlagCode(value: string): string | undefined {
  const characters = Array.from(value.trim());
  if (characters.length === 2) {
    const codePoints = characters.map((character) => character.codePointAt(0) ?? 0);
    const regionalIndicatorStart = 0x1f1e6;
    const regionalIndicatorEnd = 0x1f1ff;
    if (codePoints.every((codePoint) => codePoint >= regionalIndicatorStart && codePoint <= regionalIndicatorEnd)) {
      return String.fromCharCode(...codePoints.map((codePoint) => codePoint - regionalIndicatorStart + 97));
    }
  }
  return COUNTRY_FLAG_CODES[value.trim().toLowerCase()];
}

export const FlagImage: React.FC<{
  value: string;
  alt?: string;
  className?: string;
  style?: React.CSSProperties;
}> = ({ value, alt = `${value} flag`, className, style }) => {
  const code = getFlagCode(value);
  if (!code) return null;

  return (
    <Img
      src={staticFile(`images/flags/${code}.png`)}
      alt={alt}
      className={className}
      style={{ objectFit: 'contain', ...style }}
    />
  );
};
