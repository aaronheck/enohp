import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Screen } from '../ui/components';
import { getDaily, fetchRecording } from '../api/client';
import { unlockAudio } from '../audio/context';
import { getPuzzleState, rating, triesUsed, isMindReader, streak } from '../lib/daily';
import { listMimics } from '../lib/mimicStore';
import { makePuzzleVideo } from '../lib/puzzleVideo';
import { VIDEO_OPTIONS } from '../lib/videoOptions';
import './screens.css';

/**
 * TEMPORARY (local test site only): make the spoiler video in each candidate style from
 * your most recent recording, to compare side by side. Remove once a style is picked.
 */
export default function VideoLab() {
  const [src, setSrc] = useState(null);
  const [error, setError] = useState(null);
  const [videos, setVideos] = useState({});
  const [busy, setBusy] = useState({});

  useEffect(() => {
    (async () => {
      // Most recent puzzle on this device that has a recording.
      const saved = JSON.parse(localStorage.getItem('yelnats.daily') || '{"puzzles":{}}').puzzles;
      const nums = Object.keys(saved).map(Number).filter((n) => saved[n].mimics > 0).sort((a, b) => b - a);
      for (const n of nums) {
        const mimics = await listMimics(n);
        if (!mimics.length) continue;
        const puzzle = await getDaily(n);
        const state = getPuzzleState(n);
        const total = triesUsed(state);
        const actions = state.actions && state.actions.length ? state.actions : ['hit'];
        setSrc({
          n,
          puzzle,
          mimic: mimics[mimics.length - 1].blob,
          result: { tries: total, used: total, failed: !!state.failed, mindReader: isMindReader(state), actions, streak: streak(n), rating: rating(state), phrase: state.phrase },
        });
        return;
      }
      setError('No recording found on this device yet: play a puzzle and mimic it first.');
    })().catch((e) => setError(e.message));
  }, []);

  const make = async (opt) => {
    unlockAudio();
    setBusy((b) => ({ ...b, [opt.id]: 0 }));
    try {
      const url = src.puzzle.audio[Object.keys(src.puzzle.audio)[0]];
      const blob = await fetchRecording(url, { retries: 1 });
      const f = await makePuzzleVideo({ blob, mimic: src.mimic, n: src.n, date: src.puzzle.date, result: src.result, spoiler: true, showText: !!opt.showText, onProgress: (p) => setBusy((b) => ({ ...b, [opt.id]: p })) });
      setVideos((v) => ({ ...v, [opt.id]: URL.createObjectURL(f) }));
    } catch (e) {
      setVideos((v) => ({ ...v, [opt.id]: 'error:' + e.message }));
    } finally {
      setBusy((b) => ({ ...b, [opt.id]: undefined }));
    }
  };

  return (
    <Screen left={<Link to="/">← Game</Link>} right="video lab">
      <h1 className="title title-sm">Story video options</h1>
      <p className="lede" style={{ marginTop: 8 }}>
        Spoiler version, made on this phone from your latest recording{src ? ` (puzzle #${src.n})` : ''}. Tap Make on each, then compare.
      </p>
      {error && <p className="lede">{error}</p>}
      {src &&
        VIDEO_OPTIONS.map((opt) => {
          const v = videos[opt.id];
          const p = busy[opt.id];
          return (
            <section key={opt.id} className="lab-opt">
              <h2>
                {opt.id}. {opt.name}
              </h2>
              <p className="lab-desc">{opt.summary}</p>
              {v && !v.startsWith('error:') && <video src={v} controls playsInline className="lab-video" />}
              {v && v.startsWith('error:') && <p className="lab-err">{v.slice(6)}</p>}
              <button className="btn btn-primary" onClick={() => make(opt)} disabled={p !== undefined}>
                {p !== undefined ? `Making… ${Math.round(p * 100)}%` : v ? 'Make again' : 'Make'}
              </button>
            </section>
          );
        })}
    </Screen>
  );
}
