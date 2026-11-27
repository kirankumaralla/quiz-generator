export const DEFAULT_VIDEO_RESOLUTION = '1080p';
export const VIDEO_RESOLUTIONS = ['720p', '1080p', '1440p', '4k'];

const RESOLUTION_PIXELS = {
  '720p': 720,
  '1080p': 1080,
  '1440p': 1440,
  '4k': 2160,
};

export function isVideoResolution(value) {
  return VIDEO_RESOLUTIONS.includes(value);
}

export function getResolutionScale(resolution, orientation) {
  if (!isVideoResolution(resolution)) {
    throw new Error(`Unsupported video resolution "${resolution}".`);
  }
  if (orientation !== 'landscape' && orientation !== 'portrait') {
    throw new Error(`Unsupported video orientation "${orientation}".`);
  }

  const compositionShortSide = orientation === 'landscape' ? 2160 : 1080;
  return RESOLUTION_PIXELS[resolution] / compositionShortSide;
}
