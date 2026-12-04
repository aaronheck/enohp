/* global VideoEncoder, AudioEncoder, VideoFrame, AudioData */
// Makes a short vertical video of the day's puzzle ("Can you decode this?"): the
// backwards audio played twice over an animated waveform, ending on the site name.
// Spoiler-free: only the puzzle audio is in it, never the answer. Built in the browser
// by recording a canvas plus the audio in real time (about 7 seconds).
import { getAudioContext } from '../audio/context';
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { SLOGAN } from './brand';
import { STYLES, phraseText } from './videoStyles';

const W = 720;
const H = 1280;
const C = {
  bg: '#0f3a2d',
  raised: '#15493a',
  deep: '#0a2a20',
  cream: '#fff4dc',
  muted: 'rgba(255,244,220,0.62)',
  butter: '#ffd84d',
  tomato: '#ff5b3a',
  sky: '#8fd3ff',
};
const FONT = "'Bricolage Grotesque', system-ui, sans-serif";
const INTRO = 0.9; // seconds before the first listen
const GAP = 0.8; // between the two plays (room for the ⏪ in the spoiler version)
const OUTRO = 3.2; // scene change + end card
const TAIL = 1.0; // extra recorded after the outro, as a safety margin

/** Can this browser make the video at all? */
export function canMakeVideo() {
  const c = typeof document !== 'undefined' && document.createElement('canvas');
  return !!(videoMimeTypes().length && c && c.captureStream && (window.AudioContext || window.webkitAudioContext));
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function peaksOf(buffer, count) {
  const data = buffer.getChannelData(0);
  const size = Math.floor(data.length / count) || 1;
  const out = [];
  let max = 0;
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (let j = i * size; j < Math.min(data.length, (i + 1) * size); j++) sum += data[j] * data[j];
    const rms = Math.sqrt(sum / size);
    out.push(rms);
    max = Math.max(max, rms);
  }
  return out.map((p) => (max ? p / max : 0));
}

function wrap(g, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const test = line ? `${line} ${word}` : word;
    if (g.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

const ACTION_EMOJI = { mimic: '🎙', miss: '❌', hit: '✅' };

/** The brag: headline + dare, from how they did. */
export function bragFor(r) {
  if (!r) return { headline: 'Can you decode this?', dare: `${SLOGAN} 🔊` };
  if (r.failed) return { headline: 'This one beat me 😵', dare: 'Think you can crack it? 🔊' };
  if (r.mindReader) return { headline: 'First try. No mimic. 🤯', dare: 'Mind reader. Beat that. 🔊' };
  const line = {
    1: 'I got it in 1! 🤯',
    2: 'I got it in 2! 🔥',
    3: 'I got it in 3! 💪',
    4: 'Got it in 4! 😎',
    5: 'Clutch: got it in 5! 😮‍💨',
  }[r.tries] || `I got it in ${r.tries}!`;
  return { headline: line, dare: r.tries <= 2 ? 'Bet you can’t beat that. 🔊' : 'Can you beat that? 🔊' };
}

function drawScorecard(g, x, y, w, h, r) {
  g.fillStyle = C.cream;
  roundRect(g, x, y, w, h, 32);
  g.fill();
  // The rating in words ("🔥 Brilliant"): fewer tries reads as better, unlike "1/5".
  const rated = r.rating || { emoji: '', word: `${r.failed ? 'X' : r.tries}/5` };
  g.textAlign = 'left';
  g.font = `56px ${FONT}`;
  g.fillStyle = C.deep;
  g.fillText(rated.emoji, x + 28, y + h / 2 + 20);
  const ew = g.measureText(rated.emoji).width;
  g.fillStyle = r.failed ? C.tomato : C.deep;
  g.font = `800 54px ${FONT}`;
  g.fillText(rated.word, x + 28 + ew + 14, y + h / 2 + 4);
  g.font = `700 26px ${FONT}`;
  g.fillStyle = 'rgba(20,36,29,0.6)';
  const moves = (r.actions || []).map((a) => ACTION_EMOJI[a] || '').join('');
  g.fillText(`${rated.line || ''}  ${moves}`, x + 28 + ew + 14, y + h / 2 + 40);
  if (r.streak >= 2) {
    g.textAlign = 'right';
    g.font = `800 30px ${FONT}`;
    g.fillStyle = C.deep;
    g.fillText(`🔥 ${r.streak}`, x + w - 28, y + 46);
  }
  g.textAlign = 'left';
}

/** ⏪ drawn with shapes (no emoji font needed): a dark disc with two left-pointing triangles. */
function drawRewind(g, x, y, r, alpha) {
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = 'rgba(10,42,32,0.85)';
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#8fd3ff';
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

function drawMain(g, t, { n, clips, end, result, dateLabel, showText }) {
  const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  const brag = bragFor(result);

  // Header: the brag
  const inA = ease(t / 0.5);
  g.globalAlpha = inA;
  g.fillStyle = C.butter;
  g.font = `800 34px ${FONT}`;
  g.textAlign = 'left';
  g.fillText(dateLabel ? `${dateLabel.toUpperCase()} · DAILY #${n}` : `YELNATS DAILY · #${n}`, 64, 130);
  g.fillStyle = C.cream;
  g.font = `800 84px ${FONT}`;
  const lines = wrap(g, brag.headline, W - 128).slice(0, 2);
  lines.forEach((l, i) => g.fillText(l, 64, 230 + i * 92));
  g.fillStyle = C.muted;
  g.font = `600 36px ${FONT}`;
  g.fillText(brag.dare, 64, 230 + lines.length * 92 + 8);
  g.globalAlpha = 1;
  // Scorecard pops in just after the headline.
  if (result) {
    const pop = ease((t - 0.25) / 0.45);
    g.save();
    g.globalAlpha = pop;
    g.translate(0, (1 - pop) * 24);
    drawScorecard(g, 48, 430, W - 96, 130, result);
    g.restore();
  }

  // The phrase as text (spoiler version, optional): scrambled while it plays backwards,
  // the letters land in the gap, then each word lights up as it's heard forwards.
  const withText = showText && result && result.phrase && clips[1] && clips[1].dir === -1;
  if (withText) {
    const [a, b] = clips;
    const resolve = t < a.at + a.d ? 0 : Math.min(1, Math.max(0, (t - a.at - a.d) / Math.max(0.3, b.at - a.at - a.d)));
    const lit = t < b.at ? 0 : Math.min(1, (t - b.at) / b.d);
    phraseText(g, result.phrase, 640, t, { resolve, lit, size: 54 });
  }

  // Waveform card
  const cardY = withText ? 680 : result ? 600 : 580;
  const cardH = withText ? 280 : result ? 330 : 360;
  g.fillStyle = C.raised;
  roundRect(g, 48, cardY, W - 96, cardH, 40);
  g.fill();

  // Which clip the card shows: the one playing, or the last one that played.
  let k = 0;
  for (let i = 0; i < clips.length; i++) if (t >= clips[i].at) k = i;
  const clip = clips[k];
  const progress = Math.min(1, Math.max(0, (t - clip.at) / clip.d));
  const playing = t >= clip.at && t < clip.at + clip.d;
  const peaks = clip.peaks;
  const bars = peaks.length;
  const left = 96;
  const span = W - 192;
  const mid = cardY + cardH / 2;
  const bw = span / bars;
  // A reversed clip runs over the same waveform from right to left, so you can see
  // it being played backwards.
  const back = clip.dir === -1;
  const head = back ? 1 - progress : progress;
  for (let i = 0; i < bars; i++) {
    const h = Math.max(8, peaks[i] * 220);
    const pos = i / bars;
    const played = back ? pos >= head : pos < head;
    // A little bounce on the bar under the playhead.
    const live = playing && played && Math.abs(pos - head) < 0.04 ? 1.12 : 1;
    g.fillStyle = played ? clip.color : 'rgba(255,244,220,0.35)';
    roundRect(g, left + i * bw + bw * 0.18, mid - (h * live) / 2, bw * 0.64, h * live, Math.min(6, bw * 0.3));
    g.fill();
  }

  // Rewind: a big ⏪ flashes over the waveform just before a reversed play, then a small
  // one stays in the corner while it plays.
  const rev = clips.find((c) => c.dir === -1);
  if (rev) {
    const flash = Math.max(0, 1 - Math.abs(t - (rev.at - 0.15)) / 0.55);
    if (flash > 0) drawRewind(g, W / 2, mid, 74, flash);
    if (back && t >= clip.at && t < end + 0.2) drawRewind(g, 48 + 46, cardY + 44, 22, 0.9);
  }

  // Slogan under the waveform while it plays.
  g.textAlign = 'center';
  g.fillStyle = C.muted;
  g.font = `600 34px ${FONT}`;
  g.fillText(SLOGAN, W / 2, 1050);
  g.textAlign = 'left';
}

const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (x) => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k); // ease in-out
};

/** The site button: drawn on its own so it can glide from the footer to the end card. */
function drawSiteButton(g, cy, scale, alpha) {
  const w = (W - 192) * scale;
  const h = 104 * scale;
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = C.butter;
  roundRect(g, W / 2 - w / 2, cy - h / 2, w, h, h / 2);
  g.fill();
  g.fillStyle = C.deep;
  g.font = `800 ${Math.round(44 * scale)}px ${FONT}`;
  g.textAlign = 'center';
  g.fillText('yelnatsgame.com', W / 2, cy + 15 * scale);
  g.restore();
}

/** End card: just the game. Yelnats, the slogan, "a new puzzle every day". */
function drawEnd(g, k) {
  const rise = (1 - k) * 60;
  g.save();
  g.globalAlpha = k;
  g.textAlign = 'center';
  g.fillStyle = C.cream;
  g.font = `800 132px ${FONT}`;
  g.fillText('Yelnats', W / 2, 470 + rise);
  g.fillStyle = C.butter;
  g.font = `800 46px ${FONT}`;
  g.fillText('Say it backwards.', W / 2, 580 + rise);
  g.fillText('Hear it forwards.', W / 2, 638 + rise);
  g.fillStyle = C.muted;
  g.font = `600 32px ${FONT}`;
  g.fillText('A new puzzle every day', W / 2, 716 + rise);
  g.restore();
}

const SCENE_AT = 0.2; // seconds after the last play before the scene changes
const SCENE_LEN = 1.0; // how long the change takes

function drawFrame(g, t, frame) {
  g.fillStyle = C.bg;
  g.fillRect(0, 0, W, H);
  const at = t - frame.end - SCENE_AT;
  // One after the other, never overlapping: the brag fades out (first ~half),
  // then the end card fades in; the site button glides into place across the whole change.
  const out = smooth(at / (SCENE_LEN * 0.5));
  const inn = smooth((at - SCENE_LEN * 0.45) / (SCENE_LEN * 0.55));
  const move = smooth(at / SCENE_LEN);
  if (out < 1) {
    g.save();
    g.globalAlpha = 1 - out; // fades out in place
    drawMain(g, t, frame);
    g.restore();
  }
  if (inn > 0) drawEnd(g, inn);
  const inA = Math.min(1, t / 0.5);
  drawSiteButton(g, lerp(1152, 860, move), lerp(1, 1.12, move), inA * lerp(0.55, 1, move));
}

const FPS = 30;
const RATE = 48000;
const unsupported = (why) => Object.assign(new Error(why), { unsupported: true });

async function firstSupported(Encoder, configs) {
  for (const c of configs) {
    try {
      if ((await Encoder.isConfigSupported(c)).supported) return c;
    } catch (e) {
      // try the next one
    }
  }
  return null;
}

/** The whole soundtrack, mixed offline (the plan schedules clips and sound effects). */
async function mixAudio(plan, total, rate = RATE) {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new OAC(1, Math.ceil(total * rate), rate);
  plan.schedule(ctx, ctx.destination, 0);
  return ctx.startRendering();
}

/** The 2-byte AAC-LC AudioSpecificConfig for a sample rate and channel count. */
export function aacConfig(sampleRate, channels) {
  const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  const idx = rates.indexOf(sampleRate);
  const v = (2 << 11) | ((idx < 0 ? 3 : idx) << 7) | (channels << 3); // object type 2 = AAC LC
  return new Uint8Array([v >> 8, v & 0xff]);
}

/** H.264 video + AAC audio in an MP4 with a proper length, via WebCodecs. */
async function encodeMp4({ plan, total, n, onProgress }) {
  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw unsupported('no WebCodecs');
  }
  const video = await firstSupported(
    VideoEncoder,
    ['avc1.4d0028', 'avc1.42001f', 'avc1.640028'].map((codec) => ({ codec, width: W, height: H, bitrate: 2500000, framerate: FPS }))
  );
  // AAC only: it's what phones and Instagram play. (Opus in an MP4 plays silent on iPhone.)
  const aacConfigs = [];
  for (const sampleRate of [48000, 44100]) for (const numberOfChannels of [1, 2]) aacConfigs.push({ codec: 'mp4a.40.2', sampleRate, numberOfChannels, bitrate: 128000 });
  const audio = await firstSupported(AudioEncoder, aacConfigs);
  if (!video) throw unsupported('no H.264 encoder');
  if (!audio) throw unsupported('no AAC encoder');

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width: W, height: H, frameRate: FPS },
    audio: { codec: 'aac', numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });
  let failed = null;
  let audioChunks = 0;
  const diag = { desc: 'no meta' };
  const venc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => (failed = e) });
  venc.configure({ ...video, avc: { format: 'avc' } });
  const aenc = new AudioEncoder({
    output: (chunk, meta) => {
      audioChunks++;
      if (meta && meta.decoderConfig) {
        const d = meta.decoderConfig.description;
        diag.desc = d ? d.byteLength || d.length || 0 : 'none';
        // Safari hands over a 39-byte descriptor here instead of the 2-byte AAC setup,
        // which made the audio undecodable (silent). Always write the standard one.
        meta = { ...meta, decoderConfig: { ...meta.decoderConfig, description: aacConfig(audio.sampleRate, audio.numberOfChannels) } };
      }
      if (audioChunks === 1) diag.firstChunk = chunk.byteLength;
      muxer.addAudioChunk(chunk, meta);
    },
    error: (e) => (failed = e),
  });
  aenc.configure(audio);

  // Audio first (quick), then the frames.
  const rate = audio.sampleRate;
  const ch = audio.numberOfChannels;
  const mixed = await mixAudio(plan, total, rate);
  const samples = mixed.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < samples.length; i += 64) peak = Math.max(peak, Math.abs(samples[i]));
  diag.peak = Math.round(peak * 1000) / 1000;
  const BLOCK = 1024;
  for (let i = 0; i < samples.length; i += BLOCK) {
    const mono = samples.slice(i, Math.min(samples.length, i + BLOCK));
    let data = mono;
    if (ch === 2) {
      data = new Float32Array(mono.length * 2); // planar: left then right
      data.set(mono, 0);
      data.set(mono, mono.length);
    }
    const ad = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: mono.length, numberOfChannels: ch, timestamp: Math.round((i / rate) * 1e6), data });
    aenc.encode(ad);
    ad.close();
  }

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  const frames = Math.ceil(total * FPS);
  for (let i = 0; i < frames; i++) {
    if (failed) throw failed;
    plan.draw(g, i / FPS);
    const vf = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    venc.encode(vf, { keyFrame: i % (FPS * 2) === 0 });
    vf.close();
    if (venc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 0)); // let the encoder catch up
    if (onProgress && i % 5 === 0) onProgress((i / frames) * 0.95);
  }
  await venc.flush();
  await aenc.flush();
  if (failed) throw failed;
  if (!audioChunks) throw new Error('the AAC encoder produced no audio');
  muxer.finalize();
  if (onProgress) onProgress(1);
  const file = new File([target.buffer], `yelnats-${n}.mp4`, { type: 'video/mp4' });
  file.buildInfo = { path: 'webcodecs', vcodec: video.codec, acodec: `${audio.codec} ${rate}/${ch}`, achunks: audioChunks, adesc: String(diag.desc), afirst: diag.firstChunk || 0, apeak: diag.peak };
  return file;
}

/** Every format this browser claims to record, best first. */
function videoMimeTypes() {
  if (typeof window === 'undefined' || !window.MediaRecorder) return [];
  const types = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  return MediaRecorder.isTypeSupported ? types.filter((t) => MediaRecorder.isTypeSupported(t)) : [];
}

/** Errors carry the step that failed, so reports say where it broke. */
const step = (name, fn) =>
  Promise.resolve()
    .then(fn)
    .catch((e) => {
      const err = new Error(`${name}: ${(e && e.message) || e}`);
      err.name = (e && e.name) || 'Error';
      err.step = name;
      throw err;
    });

/** Cuts silence off both ends (keeping a little), caps the length, and returns a gain that evens out loudness. */
function tidy(ctx, buffer, maxSeconds = 6) {
  const data = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  const gain = peak > 0 ? Math.min(4, 0.9 / peak) : 1;
  const floor = peak * 0.06;
  let a = 0;
  let b = data.length - 1;
  while (a < b && Math.abs(data[a]) < floor) a++;
  while (b > a && Math.abs(data[b]) < floor) b--;
  const pad = Math.round(0.12 * buffer.sampleRate);
  a = Math.max(0, a - pad);
  b = Math.min(data.length, b + pad, a + Math.round(maxSeconds * buffer.sampleRate));
  if (b - a < buffer.sampleRate * 0.2) return { buffer, gain };
  const out = ctx.createBuffer(buffer.numberOfChannels, b - a, buffer.sampleRate);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) out.copyToChannel(buffer.getChannelData(ch).subarray(a, b), ch);
  return { buffer: out, gain };
}

/**
 * blob: the puzzle's (backwards) audio. mimic: the player's own attempt, as they
 * recorded it (still backwards, so no spoiler). The video plays only the attempt;
 * without one, the puzzle audio plays instead.
 * result: { tries, used, failed, mindReader, actions, streak } for the brag.
 * Resolves to a File (MP4 or WebM).
 */
/** A copy of an AudioBuffer played backwards. */
function reversed(ctx, buf) {
  const out = ctx.createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) out.getChannelData(c).set(Float32Array.from(buf.getChannelData(c)).reverse());
  return out;
}

export async function makePuzzleVideo({ blob, mimic, n, date, result, spoiler = false, showText = false, style = null, onProgress }) {
  if (!videoMimeTypes().length) throw new Error('This browser can’t make videos.');
  if (document.fonts && document.fonts.load) {
    await Promise.all([document.fonts.load(`800 96px ${FONT}`), document.fonts.load(`600 36px ${FONT}`)]).catch(() => {});
  }
  const ctx = getAudioContext();
  if (ctx.state !== 'running') await ctx.resume().catch(() => {});
  // Old Safari only has the callback form of decodeAudioData.
  const decode = async (b, name) => {
    const bytes = await step(`read ${name}`, () => b.arrayBuffer());
    return step(`decode ${name}`, () => new Promise((res, rej) => ctx.decodeAudioData(bytes, res, rej)));
  };
  const puzzleBuf = await decode(blob, 'puzzle');
  const mimicBuf = mimic ? await decode(mimic, 'mimic').catch(() => null) : null;

  const p = { buffer: puzzleBuf, gain: 1 };
  const m = mimicBuf ? tidy(ctx, mimicBuf) : null;
  // Just the player's own attempt (as recorded, still backwards: no spoiler). If they
  // never mimicked, the puzzle audio stands in so the video isn't silent.
  const only = m || p;
  // Played twice: once to hear it, once more to try to catch it. Spoiler version: the
  // second play is flipped, so it comes out forwards and you hear the phrase.
  const d = only.buffer.duration;
  const peaks = peaksOf(only.buffer, 44);
  const second = spoiler ? { ...only, buffer: reversed(ctx, only.buffer) } : only;
  const clips = [
    { ...only, at: INTRO, d, peaks, color: C.butter },
    { ...second, at: INTRO + d + GAP, d, peaks, dir: spoiler ? -1 : 1, color: spoiler ? C.sky : C.butter },
  ];
  const end = clips[1].at + clips[1].d;
  const dateLabel = date
    ? new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${date}T12:00:00Z`))
    : null;
  const frame = { n, clips, end, result, dateLabel, showText };
  // A plan: what to draw at time t, and what to play when. The standard video, or one of
  // the candidate styles being compared in the video lab.
  const plan =
    style && STYLES[style]
      ? STYLES[style]({ back: only.buffer, fwd: reversed(ctx, only.buffer), gain: only.gain, peaks, d, phrase: result && result.phrase, result, n, dateLabel })
      : {
          total: end + OUTRO,
          draw: (g, t) => drawFrame(g, t, frame),
          schedule(actx, out, base) {
            for (const c of clips) {
              const src = actx.createBufferSource();
              src.buffer = c.buffer;
              const gain = actx.createGain();
              gain.gain.value = c.gain;
              src.connect(gain);
              gain.connect(out);
              src.start(base + c.at);
            }
          },
        };
  const total = plan.total;
  let whyNot = null;

  // Best: build a proper MP4 frame by frame (exact length, plays everywhere, faster than
  // real time). Recording a live canvas (below) is the fallback: on phones it can come out
  // without a length, which Instagram treats as a long "broadcast".
  try {
    return await encodeMp4({ plan, total, n, onProgress });
  } catch (e) {
    whyNot = (e && e.message) || String(e);
    if (!(e && e.unsupported)) console.warn('MP4 encode failed, falling back to recording:', e);
  }

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  // Safari only produces frames from a canvas that's in the page: add it, invisibly.
  Object.assign(canvas.style, { position: 'fixed', left: '0', bottom: '0', width: '2px', height: '2px', opacity: '0.01', pointerEvents: 'none', zIndex: '-1' });
  document.body.appendChild(canvas);
  const g = canvas.getContext('2d');
  plan.draw(g, 0);

  // Audio goes only into the recording (not the speakers).
  const dest = ctx.createMediaStreamDestination();
  const stream = await step('capture', () => new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]));
  // Some browsers claim a format and then refuse it: try each until one starts.
  let recorder = null;
  let mimeType = null;
  let lastErr = null;
  for (const t of videoMimeTypes()) {
    try {
      recorder = new MediaRecorder(stream, { mimeType: t, videoBitsPerSecond: 2500000 });
      // No timeslice: Safari is more reliable handing over the whole video at the end.
      recorder.start();
      mimeType = t;
      break;
    } catch (e) {
      lastErr = e;
      recorder = null;
    }
  }
  if (!recorder) {
    canvas.remove();
    throw Object.assign(new Error(`start recorder: ${(lastErr && lastErr.message) || 'no format worked'}`), { name: (lastErr && lastErr.name) || 'Error' });
  }
  const chunks = [];
  recorder.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
  const stopped = new Promise((res) => (recorder.onstop = res));
  // Recording really begins a moment after start(): wait for it (and a little more)
  // before starting the timeline, so the beginning isn't lost.
  await new Promise((res) => {
    recorder.onstart = res;
    setTimeout(res, 800);
  });
  await new Promise((res) => setTimeout(res, 250));
  const t0 = ctx.currentTime + 0.05;
  plan.schedule(ctx, dest, t0);

  await new Promise((resolve) => {
    const tick = () => {
      const t = ctx.currentTime - t0;
      plan.draw(g, Math.max(0, t));
      if (onProgress) onProgress(Math.min(1, Math.max(0, t / (total + TAIL))));
      // Keep recording the last frame a bit longer: the end of a recording can get clipped.
      if (t >= total + TAIL) return resolve();
      // rAF pauses in background tabs; a timer keeps going.
      setTimeout(tick, 1000 / 30);
    };
    tick();
  });
  recorder.stop();
  await stopped;
  stream.getTracks().forEach((tr) => tr.stop());
  canvas.remove();
  if (!chunks.length) throw new Error('record: the video came out empty');

  const type = (recorder.mimeType || mimeType).split(';')[0] || 'video/mp4';
  const ext = type === 'video/mp4' ? 'mp4' : 'webm';
  const file = new File(chunks, `yelnats-${n}.${ext}`, { type });
  file.buildInfo = { path: 'recorder', mime: (recorder.mimeType || mimeType).slice(0, 60), why: String(whyNot || '').slice(0, 80) };
  return file;
}
