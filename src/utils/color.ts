export function getContrastColor(hexColor: string): string {
  if (!hexColor || !hexColor.startsWith('#') || hexColor.length !== 7) {
    return '#ffffff';
  }
  const r = parseInt(hexColor.slice(1, 3), 16);
  const g = parseInt(hexColor.slice(3, 5), 16);
  const b = parseInt(hexColor.slice(5, 7), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 150 ? '#0f172a' : '#f8fafc';
}

export function hexToRgba(hexColor: string, alpha: number): string {
  if (!hexColor || !hexColor.startsWith('#') || hexColor.length !== 7) {
    return `rgba(56, 189, 248, ${alpha})`;
  }
  const r = parseInt(hexColor.slice(1, 3), 16);
  const g = parseInt(hexColor.slice(3, 5), 16);
  const b = parseInt(hexColor.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}