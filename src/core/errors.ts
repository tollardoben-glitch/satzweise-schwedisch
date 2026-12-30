import { DAY } from "./time";
import type { LearnerError } from "./types";

const STEPS = [1, 3, 7];
/** Ein Fehler gilt als behoben, wenn er dreimal in Folge mit wachsendem Abstand richtig war. */
export function practiseError(e: LearnerError, correct: boolean, now: number): LearnerError {
  if (!correct) return { ...e, streak: 0, due: now + DAY, resolved: false };
  const streak = e.streak + 1;
  return { ...e, streak, resolved: streak >= STEPS.length, due: now + STEPS[Math.min(streak, STEPS.length) - 1] * DAY };
}
