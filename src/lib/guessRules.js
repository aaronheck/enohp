// Hard-mode rules for guesses (like Wordle's): once a word is locked into its blank, it has
// to stay there; and a word that was wrong in a spot can't be guessed in that spot again.
// A guess that breaks a rule is turned back with a hint and doesn't use a try.
import { wordKey } from './match';

const split = (s) => String(s || '').trim().split(/\s+/).filter(Boolean);
const ordinal = (i) => ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'][i] || `#${i + 1}`;

/**
 * guess: the new guess. count: words in the answer. revealed: { [i]: word } locked so far.
 * previous: earlier wrong guesses (strings). Returns null if it's allowed, else a message.
 */
export function guessProblem(guess, { count = 0, revealed = {}, previous = [] }) {
  const g = split(guess);
  // 1) Locked words stay in their spot.
  for (const [k, word] of Object.entries(revealed || {})) {
    const i = Number(k);
    if (!g[i] || wordKey(g[i]) !== wordKey(word)) return `Keep “${word}” as the ${ordinal(i)} word.`;
  }
  // 2) A word that was wrong in a spot can't go back in that spot.
  for (const prev of previous) {
    const p = split(prev);
    for (let j = 0; j < Math.min(count, p.length, g.length); j++) {
      const locked = revealed && revealed[j];
      const wasWrongHere = !locked || wordKey(locked) !== wordKey(p[j]);
      if (wasWrongHere && wordKey(g[j]) === wordKey(p[j])) return `“${p[j]}” isn’t the ${ordinal(j)} word. Try something else there.`;
    }
  }
  return null;
}
