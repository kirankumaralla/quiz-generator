export function getEpisodeTheme(episodeNumber: number) {
  const hue = ((Math.max(1, episodeNumber) - 1) * 83) % 360;
  const accent = `hsl(${hue}, 90%, 72%)`;
  const secondary = `hsl(${(hue + 137) % 360}, 85%, 62%)`;
  return {
    accent,
    secondary,
    overlay: 'rgba(2, 6, 23, 0.45)',
    panel: `hsla(${hue}, 60%, 55%, 0.08)`,
    border: `hsla(${hue}, 85%, 70%, 0.38)`,
  };
}

export function getThumbnailTheme(topic: string, episodeNumber: number) {
  const normalized = topic.toLowerCase();
  const topicHash = [...normalized].reduce(
    (value, char) => (value * 31 + char.charCodeAt(0)) >>> 0,
    7,
  );
  const hue = (topicHash + episodeNumber * 83) % 360;

  return {
    accent: `hsl(${(hue + 30) % 360}, 95%, 70%)`,
  };
}
