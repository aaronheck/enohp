// TEMPORARY: candidate story-video styles to compare in the video lab (spoiler mode).
// Each style turns the player's recording into a "plan": { total, draw(g, t), schedule(ctx, out, t0) }.
// Sound effects are synthesized with Web Audio; drawing is canvas 2D at 720x1280.
const W = 720;
const H = 1280;
const C = {
  bg: '#0f3a2d',
  raised: '#15493a',
  deep: '#0a2a20',
  cream: '#fff4dc',
  muted: 'rgba(255,244,220,0.62)',
  dim: 'rgba(255,244,220,0.3)',
  butter: '#ffd84d',
  tomato: '#ff5b3a',
  sky: '#8fd3ff',
};
const FONT = "'Bricolage Grotesque', system-ui, sans-serif";
const EMOJI = "'Apple Color Emoji', 'Noto Color Emoji', sans-serif";
const SLOGAN = 'Say it backwards. Hear it forwards.';

const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => {
  const k = clamp(x);
  return k * k * (3 - 2 * k);
};
const easeOut = (x) => 1 - Math.pow(1 - clamp(x), 3);
const lerp = (a, b, k) => a + (b - a) * k;

function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function text(g, str, x, y, { size = 40, weight = 800, color = C.cream, align = 'center', alpha = 1 } = {}) {
  g.save();
  g.globalAlpha *= alpha;
  g.fillStyle = color;
  g.textAlign = align;
  g.font = `${weight} ${size}px ${FONT}, ${EMOJI}`;
  g.fillText(str, x, y);
  g.restore();
}

/** Text shrunk to fit a width. */
function fitText(g, str, x, y, maxW, opts) {
  let size = opts.size || 60;
  g.font = `${opts.weight || 800} ${size}px ${FONT}, ${EMOJI}`;
  while (g.measureText(str).width > maxW && size > 24) g.font = `${opts.weight || 800} ${(size -= 2)}px ${FONT}, ${EMOJI}`;
  text(g, str, x, y, { ...opts, size });
}

// ---------- building blocks ----------

/** Waveform card. fill: 0..1 progress; dir 1 = left→right, -1 = right→left. squeeze: 0..1 wobble. */
function waveCard(g, { y, h, peaks, fill, dir = 1, color = C.butter, squeeze = 0, alpha = 1 }) {
  g.save();
  g.globalAlpha *= alpha;
  const x = 48;
  const w = W - 96;
  g.translate(W / 2, y + h / 2);
  g.scale(1 - 0.08 * Math.sin(squeeze * Math.PI), 1 + 0.05 * Math.sin(squeeze * Math.PI));
  g.translate(-W / 2, -(y + h / 2));
  g.fillStyle = C.raised;
  rr(g, x, y, w, h, 36);
  g.fill();
  const bars = peaks.length;
  const left = x + 44;
  const span = w - 88;
  const bw = span / bars;
  const mid = y + h / 2;
  const head = dir === -1 ? 1 - fill : fill;
  for (let i = 0; i < bars; i++) {
    const pos = i / bars;
    const played = dir === -1 ? pos >= head : pos < head;
    const live = fill > 0 && fill < 1 && played && Math.abs(pos - head) < 0.04 ? 1.14 : 1;
    const bh = Math.max(8, peaks[i] * (h - 70)) * live;
    g.fillStyle = played ? color : C.dim;
    rr(g, left + i * bw + bw * 0.18, mid - bh / 2, bw * 0.64, bh, Math.min(6, bw * 0.3));
    g.fill();
  }
  g.restore();
}

/** ⏪ drawn with shapes. */
function rewindIcon(g, x, y, r, alpha) {
  if (alpha <= 0) return;
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = 'rgba(10,42,32,0.9)';
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = C.sky;
  const s = r * 0.42;
  for (const dx of [-s * 0.55, s * 0.55]) {
    g.beginPath();
    g.moveTo(x + dx - s * 0.6, y);
    g.lineTo(x + dx + s * 0.5, y - s * 0.75);
    g.lineTo(x + dx + s * 0.5, y + s * 0.75);
    g.closePath();
    g.fill();
  }
  g.restore();
}

function urlPill(g, cy, { w = 400, h = 76, size = 34, label = 'yelnatsgame.com', alpha = 1, color = C.butter } = {}) {
  g.save();
  g.globalAlpha *= alpha;
  g.fillStyle = color;
  rr(g, W / 2 - w / 2, cy - h / 2, w, h, h / 2);
  g.fill();
  g.restore();
  text(g, label, W / 2, cy + size * 0.36, { size, color: C.deep, alpha });
}

function chip(g, str, cy, { alpha = 1, scale = 1 } = {}) {
  g.save();
  g.globalAlpha *= alpha;
  g.translate(W / 2, cy);
  g.scale(scale, scale);
  g.font = `800 32px ${FONT}, ${EMOJI}`;
  const w = g.measureText(str).width + 48;
  g.fillStyle = C.cream;
  rr(g, -w / 2, -30, w, 60, 30);
  g.fill();
  g.fillStyle = C.deep;
  g.textAlign = 'center';
  g.fillText(str, 0, 11);
  g.restore();
}

const SCRAMBLE = 'ABCDEFGHIJKLMNOPRSTUVWYZ';
/** The phrase as big text: scrambled (spinning letters) until `resolve`, then each letter lands; words light up with `lit` (0..1). */
export function phraseText(g, phrase, cy, t, { resolve = 0, lit = 0, alpha = 1, size = 62 }) {
  if (!phrase) return;
  const up = phrase.toUpperCase();
  const chars = [...up];
  const shown = chars
    .map((ch, i) => {
      if (ch === ' ') return ' ';
      const landAt = (i + 1) / chars.length;
      if (resolve >= landAt) return ch;
      return SCRAMBLE[Math.floor(t * 24 + i * 7) % SCRAMBLE.length];
    })
    .join('');
  g.save();
  g.globalAlpha *= alpha;
  g.font = `800 ${size}px ${FONT}`;
  let s = size;
  while (g.measureText(shown).width > W - 100 && s > 30) g.font = `800 ${(s -= 2)}px ${FONT}`;
  const total = g.measureText(shown).width;
  let x = W / 2 - total / 2;
  const words = shown.split(' ');
  const litChars = Math.floor(lit * up.replace(/ /g, '').length + 0.0001);
  let count = 0;
  g.textAlign = 'left';
  words.forEach((wd, wi) => {
    const done = count + wd.length <= litChars && lit > 0;
    count += wd.length;
    g.fillStyle = resolve < 1 ? C.muted : done ? C.sky : C.cream;
    g.fillText(wd, x, cy);
    x += g.measureText(wd + (wi < words.length - 1 ? ' ' : '')).width;
  });
  g.restore();
}

// ---------- sound effects ----------

function noise(ctx, dur) {
  const b = ctx.createBuffer(1, Math.max(1, Math.floor(dur * ctx.sampleRate)), ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

function env(ctx, out, at, peak, attack, release) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + release);
  g.connect(out);
  return g;
}

const SFX = {
  /** Fast rewind: the forwards clip whizzing at 5x through a bandpass, plus a falling saw and hiss. */
  rewind(ctx, out, at, { fwd, dur = 0.42 }) {
    if (fwd) {
      const src = ctx.createBufferSource();
      src.buffer = fwd;
      src.playbackRate.value = 5;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1800;
      bp.Q.value = 0.8;
      src.connect(bp);
      bp.connect(env(ctx, out, at, 0.5, 0.03, dur));
      src.start(at, Math.max(0, fwd.duration * 0.2));
      src.stop(at + dur + 0.05);
    }
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(900, at);
    osc.frequency.exponentialRampToValueAtTime(120, at + dur);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2500;
    osc.connect(lp);
    lp.connect(env(ctx, out, at, 0.06, 0.02, dur));
    osc.start(at);
    osc.stop(at + dur + 0.05);
    const n = ctx.createBufferSource();
    n.buffer = noise(ctx, dur + 0.05);
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 3000;
    n.connect(hp);
    hp.connect(env(ctx, out, at, 0.08, 0.02, dur));
    n.start(at);
  },
  /** A low thump with a click on top. */
  hit(ctx, out, at) {
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(150, at);
    osc.frequency.exponentialRampToValueAtTime(45, at + 0.25);
    osc.connect(env(ctx, out, at, 0.55, 0.005, 0.28));
    osc.start(at);
    osc.stop(at + 0.35);
    const n = ctx.createBufferSource();
    n.buffer = noise(ctx, 0.04);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    n.connect(hp);
    hp.connect(env(ctx, out, at, 0.2, 0.002, 0.03));
    n.start(at);
  },
  tick(ctx, out, at) {
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = 1500;
    osc.connect(env(ctx, out, at, 0.06, 0.002, 0.02));
    osc.start(at);
    osc.stop(at + 0.04);
  },
  riser(ctx, out, at, { dur = 1.2 }) {
    const n = ctx.createBufferSource();
    n.buffer = noise(ctx, dur);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2;
    bp.frequency.setValueAtTime(400, at);
    bp.frequency.exponentialRampToValueAtTime(4000, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.18, at + dur);
    g.gain.setValueAtTime(0, at + dur);
    n.connect(bp);
    bp.connect(g);
    g.connect(out);
    n.start(at);
  },
  scratch(ctx, out, at) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(300, at);
    osc.frequency.linearRampToValueAtTime(1300, at + 0.1);
    osc.frequency.linearRampToValueAtTime(180, at + 0.26);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    osc.connect(lp);
    lp.connect(env(ctx, out, at, 0.08, 0.01, 0.25));
    osc.start(at);
    osc.stop(at + 0.3);
  },
};

/** Play a clip; with tapeStop, its last moment slows down like a tape stopping. */
function play(ctx, out, at, buffer, gain, { tapeStop = false } = {}) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(g);
  g.connect(out);
  if (tapeStop) {
    const d = buffer.duration;
    src.playbackRate.setValueAtTime(1, at + Math.max(0, d - 0.28));
    src.playbackRate.linearRampToValueAtTime(0.2, at + d);
    g.gain.setValueAtTime(gain, at + d);
    g.gain.linearRampToValueAtTime(0, at + d + 0.12);
  }
  src.start(at);
}

// ---------- the four styles ----------

const ratingLine = (r) => {
  const rt = (r && r.rating) || { emoji: '✅', word: 'Solved' };
  return `${rt.emoji} ${rt.word}`;
};
const triesWord = (r) => (r && r.failed ? 'I ran out of tries' : r && r.tries ? `Got it in ${r.tries}` : 'Got it');

/** Shared core: backwards play → (gap with sfx) → forwards play, with timings. */
function core(d, start, gap) {
  const p1 = start;
  const e1 = p1 + d;
  const p2 = e1 + gap;
  const e2 = p2 + d;
  return { p1, e1, p2, e2 };
}

function drawCorePlays(g, t, x, { y = 600, h = 260 }) {
  const { p1, e1, p2, peaks, d } = x;
  const inRew = t >= e1 && t < p2;
  const rewK = inRew ? (t - e1) / (p2 - e1) : 0;
  if (t < p2) {
    waveCard(g, { y, h, peaks, fill: clamp((t - p1) / d), dir: 1, color: C.butter, squeeze: inRew ? rewK : 0 });
  } else {
    waveCard(g, { y, h, peaks, fill: clamp((t - p2) / d), dir: -1, color: C.sky });
    rewindIcon(g, 48 + 44, y + 40, 22, 0.9);
  }
  // Big ⏪ during the rewind, popping in.
  if (inRew) rewindIcon(g, W / 2, y + h / 2, 70 * easeOut(rewK * 3), 1 - smooth((rewK - 0.7) / 0.3));
}

function phraseOn(g, t, x, cy, { size } = {}) {
  const { p2, e1, d, phrase } = x;
  const resolve = t < e1 ? 0 : smooth((t - e1) / (p2 - e1 + 0.15));
  const lit = t < p2 ? 0 : clamp((t - p2) / d);
  phraseText(g, phrase, cy, t, { resolve, lit, size });
}

function bg(g) {
  g.fillStyle = C.bg;
  g.fillRect(0, 0, W, H);
}

export const STYLES = {
  /** A · Punch: sound from frame 0, rewind + hit, short "your turn" end card. */
  punch(x) {
    const GAP = 0.45;
    const t0 = core(x.d, 0.12, GAP);
    const endAt = t0.e2 + 0.25;
    const total = endAt + 2.3;
    const y = { ...x, ...t0 };
    return {
      total,
      schedule(ctx, out, base) {
        play(ctx, out, base + t0.p1, x.back, x.gain, { tapeStop: true });
        SFX.rewind(ctx, out, base + t0.e1, { fwd: x.fwd });
        SFX.hit(ctx, out, base + t0.p2);
        play(ctx, out, base + t0.p2, x.fwd, x.gain);
      },
      draw(g, t) {
        bg(g);
        const out = smooth((t - endAt) / 0.35);
        if (out < 1) {
          g.save();
          g.globalAlpha = 1 - out;
          text(g, `${ratingLine(x.result)} · Yelnats #${x.n}`, W / 2, 200, { size: 30, color: C.butter });
          fitText(g, 'My voice, backwards 🔊', W / 2, 300, W - 90, { size: 66 });
          phraseOn(g, t, y, 470);
          drawCorePlays(g, t, y, { y: 560, h: 280 });
          g.restore();
        }
        urlPill(g, lerp(1000, 760, smooth((t - endAt - 0.2) / 0.6)), { w: lerp(400, 560, smooth((t - endAt - 0.2) / 0.6)), h: lerp(76, 104, smooth((t - endAt - 0.2) / 0.6)), size: lerp(34, 46, smooth((t - endAt - 0.2) / 0.6)) });
        const k = smooth((t - endAt - 0.3) / 0.5);
        if (k > 0) {
          text(g, `${triesWord(x.result)}.`, W / 2, 470 + (1 - k) * 30, { size: 72, alpha: k });
          text(g, 'Your turn.', W / 2, 560 + (1 - k) * 30, { size: 72, color: C.butter, alpha: k });
          text(g, SLOGAN, W / 2, 880, { size: 30, weight: 600, color: C.muted, alpha: k });
        }
      },
    };
  },

  /** B · Guess it: suspense countdown, reveal, then the forwards line again with the score stamped. */
  guess(x) {
    const t0 = core(x.d, 0.12, 1.95); // backwards, then 3·2·1 build + rewind
    const cdAt = t0.e1 + 0.05;
    const rewAt = t0.p2 - 0.45;
    const again = t0.e2 + 0.35;
    const endAt = again + x.d + 0.3;
    const total = endAt + 2.3;
    const y = { ...x, ...t0 };
    return {
      total,
      schedule(ctx, out, base) {
        play(ctx, out, base + t0.p1, x.back, x.gain, { tapeStop: true });
        SFX.riser(ctx, out, base + cdAt, { dur: rewAt - cdAt });
        for (let i = 0; i < 3; i++) SFX.tick(ctx, out, base + cdAt + i * 0.5);
        SFX.rewind(ctx, out, base + rewAt, { fwd: x.fwd });
        SFX.hit(ctx, out, base + t0.p2);
        play(ctx, out, base + t0.p2, x.fwd, x.gain);
        play(ctx, out, base + again, x.fwd, x.gain);
        SFX.hit(ctx, out, base + again + x.d * 0.5);
      },
      draw(g, t) {
        bg(g);
        const out = smooth((t - endAt) / 0.35);
        if (out < 1) {
          g.save();
          g.globalAlpha = 1 - out;
          text(g, `Yelnats #${x.n}${x.dateLabel ? ` · ${x.dateLabel}` : ''}`, W / 2, 200, { size: 30, color: C.butter });
          fitText(g, 'What did I say? 🤔', W / 2, 300, W - 90, { size: 70 });
          // Phrase: scrambled until the reveal, karaoke during it, big and steady on the replay.
          const resolve = t < rewAt ? 0 : smooth((t - rewAt) / 0.6);
          const lit = t < t0.p2 ? 0 : clamp((t - t0.p2) / x.d);
          phraseText(g, x.phrase, 470, t, { resolve, lit, size: t >= again ? 74 : 62 });
          // Countdown over the waveform between the plays.
          drawCorePlays(g, t, { ...y, e1: rewAt }, { y: 560, h: 280 });
          if (t >= cdAt && t < rewAt) {
            const i = Math.floor((t - cdAt) / 0.5);
            const k = ((t - cdAt) % 0.5) / 0.5;
            text(g, String(3 - i), W / 2, 740, { size: 150 * (1.3 - 0.3 * easeOut(k * 2)), color: C.butter, alpha: 1 - k * 0.6 });
          }
          if (t >= again) {
            const k = easeOut((t - again - x.d * 0.5) / 0.25);
            if (k > 0) chip(g, `${triesWord(x.result)} ${ratingLine(x.result).split(' ')[0]}`, 920, { scale: lerp(1.8, 1, k), alpha: k });
          }
          g.restore();
        }
        urlPill(g, lerp(1010, 760, smooth((t - endAt - 0.2) / 0.6)), { w: lerp(400, 560, smooth((t - endAt - 0.2) / 0.6)), h: lerp(76, 104, smooth((t - endAt - 0.2) / 0.6)), size: lerp(34, 46, smooth((t - endAt - 0.2) / 0.6)) });
        const k = smooth((t - endAt - 0.3) / 0.5);
        if (k > 0) {
          const tries = x.result && x.result.tries && !x.result.failed ? x.result.tries : 5;
          text(g, `Can you beat`, W / 2, 470, { size: 70, alpha: k });
          text(g, `${tries} ${tries === 1 ? 'try' : 'tries'}?`, W / 2, 560, { size: 70, color: C.butter, alpha: k });
          text(g, SLOGAN, W / 2, 880, { size: 30, weight: 600, color: C.muted, alpha: k });
        }
      },
    };
  },

  /** C · Loop: no end card, brand always on screen, ends where it began. */
  loop(x) {
    const t0 = core(x.d, 0.1, 0.45);
    const back = t0.e2 + 0.15;
    const total = back + 0.4;
    const y = { ...x, ...t0 };
    return {
      total,
      schedule(ctx, out, base) {
        play(ctx, out, base + t0.p1, x.back, x.gain, { tapeStop: true });
        SFX.rewind(ctx, out, base + t0.e1, { fwd: x.fwd });
        SFX.hit(ctx, out, base + t0.p2);
        play(ctx, out, base + t0.p2, x.fwd, x.gain);
        SFX.scratch(ctx, out, base + back);
      },
      draw(g, t) {
        bg(g);
        const second = t >= t0.p2;
        fitText(g, second ? '…hear it forwards. 👂' : 'I said this backwards ↓', W / 2, 290, W - 90, { size: 62 });
        phraseOn(g, t, y, 450);
        // At the very end the waveform rewinds back to empty, matching the first frame.
        if (t >= back) {
          const k = smooth((t - back) / 0.4);
          waveCard(g, { y: 540, h: 280, peaks: x.peaks, fill: 1 - k, dir: -1, color: C.sky, squeeze: k });
        } else drawCorePlays(g, t, y, { y: 540, h: 280 });
        if (second && t < back) {
          const k = easeOut((t - t0.p2 - 0.3) / 0.3);
          chip(g, `${ratingLine(x.result)} · ${triesWord(x.result).toLowerCase()}`, 890, { scale: lerp(1.6, 1, k), alpha: k });
        }
        text(g, SLOGAN, W / 2, 960, { size: 28, weight: 600, color: C.muted });
        urlPill(g, 1030, { label: `yelnatsgame.com · Daily #${x.n}`, w: 520, size: 30 });
      },
    };
  },

  /** D · Your turn: URL up top the whole time; YELNATS → STANLEY end card. */
  dare(x) {
    const t0 = core(x.d, 0.3, 0.45);
    const endAt = t0.e2 + 0.3;
    const total = endAt + 3.2;
    const y = { ...x, ...t0 };
    return {
      total,
      schedule(ctx, out, base) {
        play(ctx, out, base + t0.p1, x.back, x.gain, { tapeStop: true });
        SFX.rewind(ctx, out, base + t0.e1, { fwd: x.fwd });
        SFX.hit(ctx, out, base + t0.p2);
        play(ctx, out, base + t0.p2, x.fwd, x.gain);
        SFX.scratch(ctx, out, base + endAt + 0.5);
        SFX.scratch(ctx, out, base + endAt + 1.4);
      },
      draw(g, t) {
        bg(g);
        const out = smooth((t - endAt) / 0.35);
        // URL pinned up top, then it grows into the end card's button.
        const m = smooth((t - endAt - 0.3) / 0.6);
        urlPill(g, lerp(170, 900, m), { w: lerp(420, 620, m), h: lerp(72, 110, m), size: lerp(32, 42, m), label: m > 0.5 ? 'Your turn → yelnatsgame.com' : 'yelnatsgame.com' });
        if (out < 1) {
          g.save();
          g.globalAlpha = 1 - out;
          fitText(g, 'Say it backwards 🔊', W / 2, 310, W - 90, { size: 66 });
          phraseOn(g, t, y, 460);
          drawCorePlays(g, t, y, { y: 550, h: 280 });
          chip(g, `${ratingLine(x.result)} · ${triesWord(x.result).toLowerCase()}`, 900, { alpha: 1 });
          g.restore();
        }
        const k = smooth((t - endAt - 0.3) / 0.5);
        if (k > 0) {
          // YELNATS shuffles into STANLEY (it's just backwards) and back again.
          const word = 'YELNATS';
          const swap = smooth((t - endAt - 0.5) / 0.5) - smooth((t - endAt - 1.4) / 0.5);
          g.save();
          g.globalAlpha = k;
          g.font = `800 110px ${FONT}`;
          const step = 84;
          const x0 = W / 2 - (step * (word.length - 1)) / 2;
          [...word].forEach((ch, i) => {
            const to = word.length - 1 - i;
            const px = lerp(x0 + i * step, x0 + to * step, swap);
            const py = 470 - Math.sin(swap * Math.PI) * (i % 2 ? 60 : -60);
            g.fillStyle = swap > 0.5 ? C.butter : C.cream;
            g.textAlign = 'center';
            g.fillText(ch, px, py);
          });
          g.restore();
          text(g, SLOGAN, W / 2, 600, { size: 34, color: C.butter, alpha: k });
          text(g, 'A new puzzle every day', W / 2, 660, { size: 28, weight: 600, color: C.muted, alpha: k });
        }
      },
    };
  },
};
