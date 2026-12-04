// In-memory stand-in for the Lambda backend, for local development and previews.
// Usage: npm run mock-api   (then `npm run start:mock` in another terminal)
// Games and recordings live in memory and vanish when this stops.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const nodePath = require('path');
const daily = require('../lambda/daily');

// Daily puzzle audio made by scripts/generate-daily.js (default output folder).
const DAILY_AUDIO = nodePath.resolve(process.env.DAILY_AUDIO_DIR || nodePath.join(__dirname, '..', '.daily-audio'));
// Before launch day, the mock pretends it's puzzle #1 (override with MOCK_DAILY_NUMBER).
const mockPuzzle = () => Number(process.env.MOCK_DAILY_NUMBER) || Math.max(1, daily.puzzleNumber(Date.now()));

const PREFIX = '/mock-api';
// Caps so a publicly reachable preview can't eat the Pi's memory.
const MAX_GAMES = 300;
const MAX_TURNS_PER_GAME = 40;
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const MAX_JSON_BYTES = 8 * 1024;

const games = new Map();
const files = new Map();
const pendingUploads = new Set();
const events = [];

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function evictOldestGame() {
  const [oldestId, game] = games.entries().next().value;
  game.turns.forEach((t) => files.delete(t.recording));
  games.delete(oldestId);
}

const pathJoinDaily = (key) => nodePath.join(DAILY_AUDIO, key);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Handles a request whose path starts with /mock-api. */
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const path = url.pathname.slice(PREFIX.length);
  try {
    if (path === '/game' && req.method === 'POST') {
      await readBody(req, MAX_JSON_BYTES);
      if (games.size >= MAX_GAMES) evictOldestGame();
      const id = crypto.randomUUID();
      games.set(id, { id, turns: [] });
      return send(res, 200, { id });
    }
    if (path === '/game' && req.method === 'GET') {
      const game = games.get(url.searchParams.get('id'));
      if (!game) return send(res, 404, 'Game not found', 'text/plain');
      const turns = game.turns.map((t) => ({
        ...t,
        signedGet: `${PREFIX}/files/${t.recording}`,
        consistencyToken: t.recording.replace('.wav', ''),
      }));
      return send(res, 200, { game: { ...game, turns } });
    }
    if (path === '/recording' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, MAX_JSON_BYTES)).toString() || '{}');
      const game = games.get(body.id);
      if (!game) return send(res, 404, 'Game not found', 'text/plain');
      if (game.turns.length >= MAX_TURNS_PER_GAME) return send(res, 400, 'Game is full', 'text/plain');
      const last = game.turns[game.turns.length - 1];
      if (last && last.recording !== body.consistencyToken + '.wav') {
        return send(res, 400, 'Turn key is not right.', 'text/plain');
      }
      const key = crypto.randomUUID();
      const scored = Number.isFinite(body.score) && body.score >= 0 && body.score <= 100;
      game.turns.push({
        guess: str(body.guess, 60),
        nickname: str(body.nickname, 24),
        ...(scored ? { score: Math.round(body.score), scoreVersion: str(body.scoreVersion, 24) || 'unknown' } : {}),
        recording: key + '.wav',
      });
      pendingUploads.add(key + '.wav');
      return send(res, 200, { url: `${PREFIX}/files/${key}.wav`, key });
    }
    // Analytics: keep the last few hundred events in memory (GET to inspect them).
    // Local testing only: the site sends a copy of each brag video it builds, to inspect
    // on the Pi (saved to ~/yelnats-tools/view/debug-video-<time>.mp4).
    if (path === '/debug-video' && req.method === 'POST') {
      const buf = await readBody(req, 20 * 1024 * 1024);
      const dir = nodePath.join(process.env.HOME, 'yelnats-tools', 'view');
      fs.mkdirSync(dir, { recursive: true });
      const name = `debug-video-${Date.now()}.${(req.headers['content-type'] || '').includes('webm') ? 'webm' : 'mp4'}`;
      fs.writeFileSync(nodePath.join(dir, name), buf);
      return send(res, 200, { saved: name });
    }
    if (path === '/events' && req.method === 'POST') {
      try {
        const body = JSON.parse((await readBody(req, 64 * 1024)).toString() || '{}');
        for (const e of body.events || []) events.push({ ...e, device: body.device, session: body.session });
        events.splice(0, Math.max(0, events.length - 500));
      } catch (e) {
        return send(res, 400, { error: 'Invalid JSON' });
      }
      res.writeHead(204);
      return res.end();
    }
    if (path === '/events' && req.method === 'GET') return send(res, 200, events);
    if (path === '/daily' && req.method === 'GET') {
      // The mock always allows ?n= (like DAILY_ALLOW_OVERRIDE=1).
      const asked = Number(url.searchParams.get('n'));
      const n = Number.isInteger(asked) && asked >= 1 ? asked : mockPuzzle();
      if (!fs.existsSync(pathJoinDaily(daily.puzzleKey(n, daily.VOICES[0].id)))) {
        return send(res, 503, { error: "Today's puzzle isn't ready yet (run scripts/generate-daily.js)" });
      }
      const audio = {};
      for (const v of daily.VOICES) audio[v.id] = `${PREFIX}/${daily.puzzleKey(n, v.id)}`;
      const today = mockPuzzle();
      return send(res, 200, {
        number: n,
        date: daily.localDate(Date.now() - (today - n) * 86400000),
        today,
        todayDate: daily.localDate(Date.now()),
        archive: n < today,
        voices: daily.VOICES,
        audio,
      });
    }
    if (path === '/daily/guess' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, MAX_JSON_BYTES)).toString() || '{}');
      const n = Number(body.number);
      if (!Number.isInteger(n) || n < 1) return send(res, 400, { error: 'No such puzzle' });
      if (!str(body.guess, 60).trim()) return send(res, 400, { error: 'Missing guess.' });
      const phrase = daily.phraseFor(n);
      if (!daily.isCorrect(body.guess, phrase)) return send(res, 200, { correct: false });
      const answers = {};
      for (const v of daily.VOICES) answers[v.id] = `${PREFIX}/${daily.answerKey(n, v.id)}`;
      return send(res, 200, { correct: true, phrase, answers });
    }
    if (path === '/daily/reveal' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, MAX_JSON_BYTES)).toString() || '{}');
      const n = Number(body.number);
      if (!Number.isInteger(n) || n < 1) return send(res, 400, { error: 'No such puzzle' });
      const answers = {};
      for (const v of daily.VOICES) answers[v.id] = `${PREFIX}/${daily.answerKey(n, v.id)}`;
      return send(res, 200, { phrase: daily.phraseFor(n), answers });
    }
    const dm = path.match(/^\/daily\/(\d+)\/(\w+)-(puzzle|answer)\.mp3$/);
    if (dm && req.method === 'GET') {
      const file = pathJoinDaily(path.slice(1));
      if (fs.existsSync(file)) return send(res, 200, fs.readFileSync(file), 'audio/mpeg');
      return send(res, 404, 'Not found', 'text/plain');
    }
    const m = path.match(/^\/files\/([\w-]+\.wav)$/);
    if (m && req.method === 'PUT' && pendingUploads.has(m[1])) {
      files.set(m[1], await readBody(req, MAX_UPLOAD_BYTES));
      pendingUploads.delete(m[1]);
      return send(res, 200, '');
    }
    if (m && req.method === 'GET' && files.has(m[1])) {
      return send(res, 200, files.get(m[1]), 'application/octet-stream');
    }
    return send(res, 404, 'Unsupported path!', 'text/plain');
  } catch (e) {
    if (!res.headersSent) send(res, 400, 'Bad request', 'text/plain');
  }
}

module.exports = { handle, PREFIX };

if (require.main === module) {
  const port = Number(process.env.MOCK_API_PORT || 8098);
  http
    .createServer((req, res) =>
      req.url.startsWith(PREFIX) ? handle(req, res) : send(res, 404, 'Not found', 'text/plain')
    )
    .listen(port, '127.0.0.1', () => console.log(`mock api on http://127.0.0.1:${port}${PREFIX}`));
}
