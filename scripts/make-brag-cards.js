#!/usr/bin/env node
// Brag link previews: when someone taps "Send to friends", the game shares just a link,
// /p/<n>-<rating>, and iMessage/WhatsApp show it as one card with their result.
//   public/og/b/<n>-<rating>.jpg        a card per puzzle and rating (1200x630), with the date and #
//   public/p/<n>-<rating>.html          preview tags for each puzzle + rating, then into the game
//   node scripts/make-brag-cards.js [first] [last]     (default 1..60)
// Must match rating() in src/lib/daily.js.
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core');

const ROOT = path.join(__dirname, '..');
const SITE = 'https://yelnatsgame.com';
const LAUNCH = process.env.DAILY_LAUNCH || '2026-11-25';
const first = Number(process.argv[2]) || 1;
const last = Number(process.argv[3]) || 60;
const RATINGS = [
  { key: 'mindreader', emoji: '🤯', word: 'Mind reader', line: 'First guess, no mimic', tries: 1, tone: 'good' },
  { key: 'genius', emoji: '🤯', word: 'Genius', line: 'Solved in 1 try', tries: 1, tone: 'good' },
  { key: 'brilliant', emoji: '🔥', word: 'Brilliant', line: 'Solved in 2 tries', tries: 2, tone: 'good' },
  { key: 'great', emoji: '💪', word: 'Great', line: 'Solved in 3 tries', tries: 3, tone: 'good' },
  { key: 'nice', emoji: '😎', word: 'Nice', line: 'Solved in 4 tries', tries: 4, tone: 'ok' },
  { key: 'phew', emoji: '😮‍💨', word: 'Phew!', line: 'Solved in 5 tries', tries: 5, tone: 'ok' },
  { key: 'stumped', emoji: '😵', word: 'Stumped', line: 'Out of tries', tries: 5, tone: 'bad' },
];
const dateOf = (n) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(
    new Date(Date.parse(`${LAUNCH}T12:00:00Z`) + (n - 1) * 86400000)
  );
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const page = (n, r) => {
  const title = `Yelnats Daily #${n} · ${dateOf(n)}: ${r.emoji} ${r.word}`;
  const desc = `${r.line}. Can you beat it? Say it backwards. Hear it forwards.`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${esc(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="description" content="${esc(desc)}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Yelnats" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(desc)}" />
<meta property="og:url" content="${SITE}/p/${n}-${r.key}" />
<meta property="og:image" content="${SITE}/og/b/${n}-${r.key}.jpg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:image" content="${SITE}/og/b/${n}-${r.key}.jpg" />
<meta name="theme-color" content="#0f3a2d" />
<link rel="canonical" href="${SITE}/p/${n}" />
<meta http-equiv="refresh" content="0; url=/puzzle/${n}?from=brag" />
<script>location.replace('/puzzle/${n}?from=brag');</script>
<style>body{margin:0;background:#0f3a2d;color:#fff4dc;font:700 20px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh}</style>
</head>
<body><a href="/puzzle/${n}" style="color:#ffd84d">Play Yelnats Daily #${n} →</a></body>
</html>
`;
};

const html = `<!doctype html><html><head>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800&display=block" rel="stylesheet">
<style>html,body{margin:0}canvas{display:block}</style></head>
<body><canvas id="c" width="1200" height="630"></canvas>
<script>
window.draw = async (r, n, date) => {
  await document.fonts.load('800 100px "Bricolage Grotesque"');
  await document.fonts.load('600 40px "Bricolage Grotesque"');
  const g = document.getElementById('c').getContext('2d');
  const F = '"Bricolage Grotesque", system-ui, sans-serif';
  const rr = (x, y, w, h, rad) => { g.beginPath(); g.moveTo(x + rad, y); g.arcTo(x + w, y, x + w, y + h, rad); g.arcTo(x + w, y + h, x, y + h, rad); g.arcTo(x, y + h, x, y, rad); g.arcTo(x, y, x + w, y, rad); g.closePath(); };
  g.fillStyle = '#0f3a2d'; g.fillRect(0, 0, 1200, 630);
  // tilted cream card with the result
  g.save(); g.translate(400, 315); g.rotate(-1.5 * Math.PI / 180);
  g.fillStyle = '#0a2a20'; rr(-320, -250 + 12, 640, 500, 44); g.fill();
  g.fillStyle = '#fff4dc'; rr(-320, -250, 640, 500, 44); g.fill();
  g.textAlign = 'center';
  g.font = '110px "Noto Color Emoji", ' + F; g.fillText(r.emoji, 0, -95); // colour emoji font first (the Pi's default has a black-and-white 😎)
  g.fillStyle = r.tone === 'bad' ? '#ff5b3a' : '#14241d';
  let size = 112; g.font = '800 ' + size + 'px ' + F;
  while (g.measureText(r.word).width > 560 && size > 60) g.font = '800 ' + (size -= 6) + 'px ' + F;
  g.fillText(r.word, 0, 45);
  g.fillStyle = 'rgba(20,36,29,0.55)'; g.font = '700 38px ' + F; g.fillText(r.line, 0, 100);
  const col = { good: '#43c46e', ok: '#ffd84d', bad: '#ff5b3a' }[r.tone];
  for (let i = 0; i < 5; i++) {
    g.beginPath(); g.arc(-100 + i * 50, 165, 17, 0, Math.PI * 2);
    if (i < r.tries) { g.fillStyle = col; g.fill(); } else { g.lineWidth = 5; g.strokeStyle = 'rgba(20,36,29,0.22)'; g.stroke(); }
  }
  g.restore();
  // right side: the dare
  g.textAlign = 'left';
  g.fillStyle = '#ffd84d'; g.font = '800 30px ' + F; g.fillText(date.toUpperCase(), 790, 150);
  g.fillStyle = '#fff4dc'; g.font = '800 96px ' + F; g.fillText('#' + n, 784, 248);
  g.fillStyle = 'rgba(255,244,220,0.62)'; g.font = '800 26px ' + F; g.fillText('YELNATS DAILY', 790, 290);
  g.fillStyle = '#fff4dc'; g.font = '800 50px ' + F; g.fillText('Can you', 790, 372); g.fillText('beat it?', 790, 426);
  g.fillStyle = 'rgba(255,244,220,0.62)'; g.font = '600 24px ' + F; g.fillText('Say it backwards.', 790, 478); g.fillText('Hear it forwards. 🔊', 790, 510);
  return document.getElementById('c').toDataURL('image/jpeg', 0.82);
};
</script></body></html>`;

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  const p = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await p.setContent(html, { waitUntil: 'networkidle' });
  fs.mkdirSync(path.join(ROOT, 'public/og/b'), { recursive: true });
  for (let n = first; n <= last; n++) {
    for (const r of RATINGS) {
      const url = await p.evaluate(([x, num, date]) => window.draw(x, num, date), [r, n, dateOf(n)]);
      fs.writeFileSync(path.join(ROOT, 'public/og/b', `${n}-${r.key}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
    }
  }
  await browser.close();
  for (let n = first; n <= last; n++) for (const r of RATINGS) fs.writeFileSync(path.join(ROOT, 'public/p', `${n}-${r.key}.html`), page(n, r));
  console.log(`cards + pages: ${(last - first + 1) * RATINGS.length}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
