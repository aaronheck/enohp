import { guessProblem } from './guessRules';

test('locked words must stay in their spot', () => {
  const ctx = { count: 2, revealed: { 1: 'beef' }, previous: ['canned beef'] };
  expect(guessProblem('corn beef', ctx)).toBeNull();
  expect(guessProblem('corn', ctx)).toMatch(/Keep “beef” as the second word/);
  expect(guessProblem('beef corn', ctx)).toMatch(/Keep “beef”/);
});

test("a word that was wrong in a spot can't go back there (sound-alikes too)", () => {
  const ctx = { count: 3, revealed: { 1: 'the' }, previous: ['under the see', 'over the moon'] };
  // "see" wasn't word 3 -> "sea" sounds the same, so it's out too
  expect(guessProblem('under the sea', { count: 3, revealed: { 0: 'under', 1: 'the' }, previous: ['under the see'] })).toMatch(/“see” isn’t the third word/);
  expect(guessProblem('over the top', ctx)).toMatch(/“over” isn’t the first word/);
  expect(guessProblem('top the over', ctx)).toBeNull(); // fine somewhere else
  expect(guessProblem('round the bend', ctx)).toBeNull();
});
