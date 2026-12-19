// Grading rules, ported from the Android Grading and Rewards objects.
import { matchesAny, normalize, wordOverlap, similarity } from './text.js';

/**
 * Answer shapes produced by the exercise screens:
 *   { kind: 'choice', index }   choice and fill
 *   { kind: 'text', value }     translate and listen
 *   { kind: 'words', words }    reorder
 *   { kind: 'pairs', map }      match: left -> right
 *   { kind: 'speech', heard }   speak
 */
export function isCorrect(exercise, answer) {
  if (!answer) return false;
  switch (exercise.type) {
    case 'choice':
    case 'fill':
      return answer.kind === 'choice' && answer.index === exercise.answer;
    case 'translate':
    case 'listen':
      return answer.kind === 'text' && matchesAny(answer.value, exercise.accepted, 0.85);
    case 'reorder':
      return answer.kind === 'words' && normalize(answer.words.join(' ')) === normalize(exercise.answer);
    case 'speak':
      return answer.kind === 'speech' && isSpokenGood(answer.heard, exercise.target);
    case 'match':
      return answer.kind === 'pairs' && exercise.pairs.every((pair) => answer.map[pair.left] === pair.right);
    default:
      return false;
  }
}

/** A spoken attempt passes when the whole sentence is close, or most words are present. */
export function isSpokenGood(heard, target) {
  if (!heard || !heard.trim()) return false;
  return similarity(heard, target) >= 0.8 || wordOverlap(heard, target) >= 0.75;
}

/** Human-readable correct answer, shown under wrong answers. */
export function correctAnswerText(exercise) {
  switch (exercise.type) {
    case 'choice':
    case 'fill':
      return exercise.options[exercise.answer] ?? '';
    case 'translate':
      return exercise.accepted[0] ?? '';
    case 'listen':
      return exercise.accepted[0] ?? exercise.audio;
    case 'reorder':
      return exercise.answer;
    case 'speak':
      return exercise.target;
    case 'match':
      return exercise.pairs.map((pair) => `${pair.left} = ${pair.right}`).join(' · ');
    default:
      return '';
  }
}

export const Rewards = {
  accuracyPercent(correct, total) {
    return total === 0 ? 0 : Math.floor((correct * 100) / total);
  },

  /** 1 star for finishing, +1 at 80% accuracy, 3 for a perfect run. */
  stars(correct, total) {
    const accuracy = this.accuracyPercent(correct, total);
    if (total === 0) return 0;
    if (accuracy === 100) return 3;
    if (accuracy >= 80) return 2;
    return 1;
  },

  xp(correct, total) {
    return 10 + correct * 2 + (this.accuracyPercent(correct, total) === 100 ? 5 : 0);
  },

  gems(stars) {
    return { 3: 5, 2: 3, 1: 2 }[stars] ?? 0;
  },
};
