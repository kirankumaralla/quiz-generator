export function getContentScale(width: number, height: number): number {
  return height > width ? 1 : Math.max(1, width / 1920);
}
