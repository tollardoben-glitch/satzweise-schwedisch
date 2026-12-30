export const DAY = 86_400_000;
const START_HOUR = 4; // Wer nach Mitternacht lernt, lernt noch «heute».

export function dayStart(now: number): number {
  const d = new Date(now);
  if (d.getHours() < START_HOUR) d.setDate(d.getDate() - 1);
  d.setHours(START_HOUR, 0, 0, 0);
  return d.getTime();
}
export function dayKey(now: number): string {
  const d = new Date(dayStart(now));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
