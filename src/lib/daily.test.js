import { canMimic, getPuzzleState, hasPlayedDaily, isMindReader, msUntilNextPuzzle, plural, score, shareText, streak, triesUsed, updatePuzzleState, pastPuzzles } from './daily';

beforeEach(() => localStorage.clear());

// guesses = wrong guesses; solved adds the winning guess.
const st = (over) => ({ mimics: 0, guesses: [], actions: [], solved: true, failed: false, ...over });
const live = (over) => st({ solved: false, ...over });

test('tries: one per guess (incl. the right one); each try includes a mimic', () => {
  expect(triesUsed(st({}))).toBe(1);
  expect(triesUsed(st({ mimics: 1 }))).toBe(1);
  expect(triesUsed(st({ mimics: 3, guesses: ['a', 'b'] }))).toBe(3); // mimics are part of a try, not extra
  expect(triesUsed(st({ mimics: 2, guesses: ['a'] }))).toBe(2);
  expect(triesUsed(live({ guesses: ['a', 'b'] }))).toBe(2);
});

test('score is N/5, or X/5 when out of tries', () => {
  expect(score(st({}))).toBe('1/5');
  expect(score(st({ mimics: 2, guesses: ['a'] }))).toBe('2/5');
  expect(score(st({ solved: false, failed: true, guesses: ['a', 'b', 'c', 'd', 'e'] }))).toBe('X/5');
});

test('one mimic per try: record, guess, then you can record again', () => {
  expect(canMimic(live({}))).toBe(true); // try 1's mimic
  expect(canMimic(live({ mimics: 1 }))).toBe(false); // one mimic per try: guess first
  expect(canMimic(live({ mimics: 1, guesses: ['a'] }))).toBe(true); // try 2's mimic
  expect(canMimic(live({ mimics: 4, guesses: ['a', 'b', 'c', 'd'] }))).toBe(true); // try 5 still gets its mimic
  expect(canMimic(live({ mimics: 5, guesses: ['a', 'b', 'c', 'd'] }))).toBe(false);
  expect(canMimic(st({}))).toBe(false); // solved
});

test('progress is kept per puzzle', () => {
  updatePuzzleState(3, { mimics: 1 });
  updatePuzzleState(3, { guesses: ['nope'] });
  expect(getPuzzleState(3)).toMatchObject({ mimics: 1, guesses: ['nope'], solved: false });
  expect(getPuzzleState(4).mimics).toBe(0);
});

test('streak counts consecutive solved days and survives an unsolved today', () => {
  [2, 3, 4].forEach((n) => updatePuzzleState(n, { solved: true }));
  expect(streak(4)).toBe(3);
  expect(streak(5)).toBe(3);
  expect(streak(6)).toBe(0);
});

test('share text has the score and the trail, never the answer', () => {
  const text = shareText(12, st({ mimics: 2, guesses: ['x'], actions: ['mimic', 'miss', 'mimic', 'hit'], phrase: 'peanut butter' }), 'https://yelnatsgame.com');
  expect(text).toBe('Yelnats Daily #12\n🔥 Brilliant · solved in 2 tries\n🎙❌🎙✅\nhttps://yelnatsgame.com');
  expect(shareText(12, st({ actions: ['hit'] }), null, 4)).toBe('Yelnats Daily #12\n🤯 Mind reader · first guess, no mimic\n✅\n🔥 4-day streak');
  expect(text).not.toMatch(/peanut/);
});

test('first-timer detection and plurals', () => {
  expect(hasPlayedDaily()).toBe(false);
  updatePuzzleState(1, { guesses: ['x'] });
  expect(hasPlayedDaily()).toBe(true);
  expect([plural(1, 'try'), plural(2, 'guess'), plural(1, 'mimic')]).toEqual(['1 try', '2 guesses', '1 mimic']);
});

test('mind reader: first guess right, no mimic', () => {
  expect(isMindReader(st({}))).toBe(true);
  expect(isMindReader(st({ mimics: 1 }))).toBe(false); // even one mimic counts
  expect(isMindReader(st({ guesses: ['a'] }))).toBe(false);
  expect(shareText(3, st({ actions: ['hit'] }), 'u')).toBe('Yelnats Daily #3\n🤯 Mind reader · first guess, no mimic\nu'.replace('\nu', '\n✅\nu'));
});

test('countdown to the next puzzle at Pacific midnight', () => {
  // 2026-11-25 22:30 Pacific (= 2026-11-26 06:30 UTC) -> 1h30m to go
  expect(msUntilNextPuzzle(Date.parse('2026-11-26T06:30:00Z'))).toBe(90 * 60 * 1000);
  // just after midnight Pacific -> almost a full day
  expect(msUntilNextPuzzle(Date.parse('2026-11-26T08:00:01Z'))).toBe(86400000 - 1000);
});

test('streak ignores past puzzles played late', () => {
  const save = (puzzles) => localStorage.setItem('yelnats.daily', JSON.stringify({ puzzles }));
  save({ 4: { solved: true }, 5: { solved: true }, 6: { solved: true } });
  expect(streak(6)).toBe(3);
  save({ 4: { solved: true }, 5: { solved: true, late: true }, 6: { solved: true } });
  expect(streak(6)).toBe(1);
});

test('past puzzles: the 5 before today, newest first, never below #1', () => {
  localStorage.clear();
  expect(pastPuzzles(9, '2026-12-03').map((p) => `${p.n} ${p.date}`)).toEqual([
    '8 Wed, Dec 2', '7 Tue, Dec 1', '6 Mon, Nov 30', '5 Sun, Nov 29', '4 Sat, Nov 28',
  ]);
  expect(pastPuzzles(3, '2026-11-27').map((p) => p.n)).toEqual([2, 1]);
});

test('share text names the day when it has one', () => {
  const st2 = { ...getPuzzleState(5), solved: true, mimics: 1, actions: ['mimic', 'hit'] };
  expect(shareText(2, st2, 'u', 0, '2026-11-26')).toBe('Yelnats Daily #2 · Thu, Nov 26\n🤯 Genius · solved in 1 try\n🎙✅\nu');
});
