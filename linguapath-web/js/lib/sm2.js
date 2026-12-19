// SuperMemo-2 spaced repetition, ported from the Android Sm2 object.
// Days are epoch days, so the scheduler is deterministic and easy to test.

const MIN_EASE = 1.3;

/** @typedef {{ ease: number, intervalDays: number, repetitions: number, dueDay: number }} SrsState */

/** grade: 'AGAIN' | 'HARD' | 'GOOD' | 'EASY' */
const QUALITY = { AGAIN: 1, HARD: 3, GOOD: 4, EASY: 5 };

/** @returns {SrsState} */
export function review(state, grade, today) {
  const quality = QUALITY[grade];
  if (quality === undefined) throw new Error(`Unknown grade: ${grade}`);

  if (quality < 3) {
    // Failed recall: relearn tomorrow and lower the ease a little.
    return {
      ease: Math.max(MIN_EASE, state.ease - 0.2),
      intervalDays: 1,
      repetitions: 0,
      dueDay: today + 1,
    };
  }

  const repetitions = state.repetitions + 1;
  const ease = Math.max(MIN_EASE, state.ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));
  let interval;
  if (repetitions === 1) {
    interval = grade === 'EASY' ? 4 : 1;
  } else if (repetitions === 2) {
    interval = grade === 'EASY' ? 10 : 6;
  } else {
    interval = Math.round(state.intervalDays * ease * (grade === 'HARD' ? 0.8 : 1));
  }
  interval = Math.max(1, interval);

  return { ease, intervalDays: interval, repetitions, dueDay: today + interval };
}
