import React, { useEffect, useState } from 'react';
import { fetchRecording } from '../api/client';
import { unlockAudio } from '../audio/context';
import { canMakeVideo, makePuzzleVideo } from '../lib/puzzleVideo';
import { track } from '../lib/analytics';
import { reportError } from '../lib/errors';
import './HowToPlaySheet.css';
import './StorySheet.css';

export { canMakeVideo };

/**
 * "Post to your story": a sheet with an Image / Video switch and one Post button that
 * shares just that file (what Instagram, Snapchat and WhatsApp stories want). The video
 * is made on the phone the first time Video is picked.
 * image: a story-shaped PNG File (or null while it's drawn). video: { url, n, date, result, mimic }.
 */
export default function StorySheet({ open, onClose, image, video, n }) {
  const videoOk = !!video && canMakeVideo();
  const [kind, setKind] = useState('image');
  const [spoiler, setSpoiler] = useState(true); // on by default: hearing it forwards is the fun part
  const [videos, setVideos] = useState({}); // { normal: File, spoiler: File }
  const videoFile = videos[spoiler ? 'spoiler' : 'normal'] || null;
  const [making, setMaking] = useState(null); // 0..1 while making
  const [status, setStatus] = useState(null);
  const [errMsg, setErrMsg] = useState(null);
  const [urls, setUrls] = useState({});

  useEffect(() => {
    const next = { image: image ? URL.createObjectURL(image) : null, video: videoFile ? URL.createObjectURL(videoFile) : null };
    setUrls(next);
    return () => Object.values(next).forEach((u) => u && URL.revokeObjectURL(u));
  }, [image, videoFile]);

  useEffect(() => {
    if (open) track('share', { puzzle: n, method: 'story', result: 'open' });
    setStatus(null);
  }, [open, n]);

  const makeVideo = async (spoil = spoiler) => {
    if (videos[spoil ? 'spoiler' : 'normal'] || making != null) return;
    unlockAudio();
    setMaking(0);
    setErrMsg(null);
    try {
      const blob = await fetchRecording(video.url, { retries: 1 });
      const made = await makePuzzleVideo({
        blob,
        mimic: video.mimic,
        n: video.n,
        date: video.date,
        result: video.result,
        spoiler: spoil,
        onProgress: setMaking,
      });
      // Which way it was built (WebCodecs MP4 or live recording), to debug phones.
      track('share', { puzzle: n, method: 'video-built', spoiler: spoil, ...(made.buildInfo || {}), bytes: made.size });
      setVideos((v) => ({ ...v, [spoil ? 'spoiler' : 'normal']: made }));
    } catch (e) {
      reportError('crash', { msg: e && e.message, err: e && e.name, where: 'puzzle-video' });
      setErrMsg(`Couldn’t make the video. ${(e && e.name) || 'Error'}: ${(e && e.message) || e}`);
    } finally {
      setMaking(null);
    }
  };

  const toggleSpoiler = () => {
    const next = !spoiler;
    setSpoiler(next);
    setStatus(null);
    makeVideo(next);
  };

  const pick = (k) => {
    setKind(k);
    setStatus(null);
    if (k === 'video') makeVideo(spoiler);
  };

  const file = kind === 'video' ? videoFile : image;
  const canShare = () => {
    try {
      return !!(file && navigator.canShare && navigator.canShare({ files: [file] }));
    } catch (e) {
      return false;
    }
  };

  const post = async () => {
    let res = 'failed';
    try {
      if (canShare()) {
        await navigator.share({ files: [file] }); // the file alone: no text, no link bubbles
        res = 'shared';
      } else {
        const a = document.createElement('a');
        a.href = urls[kind];
        a.download = file.name;
        a.click();
        res = 'downloaded';
      }
    } catch (e) {
      res = e && e.name === 'AbortError' ? 'cancelled' : 'failed';
      if (res === 'failed') setErrMsg(`${(e && e.name) || 'Error'}: ${(e && e.message) || e}`);
    }
    track('share', { puzzle: n, method: kind === 'video' ? 'story-video' : 'story-image', result: res });
    setStatus({ shared: 'Nice! 🎉', downloaded: 'Saved.', failed: "Couldn't share this time." }[res] || null);
  };

  if (!open) return null;
  const pct = making != null ? Math.round(making * 100) : null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet story-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Post to your story"
        onClick={(e) => e.stopPropagation()}
      >
        <button className="story-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        {videoOk && (
          <div className="story-switch" role="tablist">
            <button
              role="tab"
              aria-selected={kind === 'image'}
              className={kind === 'image' ? 'on' : ''}
              onClick={() => pick('image')}
            >
              🖼 Image
            </button>
            <button
              role="tab"
              aria-selected={kind === 'video'}
              className={kind === 'video' ? 'on' : ''}
              onClick={() => pick('video')}
            >
              🎬 Video
            </button>
          </div>
        )}
        <div className="story-preview">
          {kind === 'image' ? (
            urls.image ? (
              <img src={urls.image} alt="Your result, as a story" />
            ) : (
              <div className="story-making">Drawing…</div>
            )
          ) : urls.video ? (
            <video src={urls.video} controls playsInline autoPlay />
          ) : (
            <div className="story-making" role="status">
              {pct != null ? (
                <>
                  <div className="story-bar">
                    <i style={{ width: `${pct}%` }} />
                  </div>
                  Making your video… {pct}%
                </>
              ) : (
                errMsg || 'Making your video…'
              )}
            </div>
          )}
        </div>
        {kind === 'video' && (
          <button
            type="button"
            role="switch"
            aria-checked={spoiler}
            className={'story-spoiler' + (spoiler ? ' on' : '')}
            onClick={toggleSpoiler}
            disabled={making != null}
          >
            <span className="story-spoiler-text">
              <b>⏪ Spoiler version</b>
              <em>{spoiler ? 'Then flipped, so you hear it forwards' : 'Your recording, played twice'}</em>
            </span>
            <span className="story-switch-track" aria-hidden="true">
              <i />
            </span>
          </button>
        )}
        <button className="btn btn-primary" onClick={post} disabled={!file}>
          📲 Post
        </button>
        <p className="story-note">Pick Instagram, Snapchat or WhatsApp, then Story. “Save” puts it in Photos.</p>
        {status && <p className="story-note">{status}</p>}
        {errMsg && file && <p className="story-err">{errMsg}</p>}
      </div>
    </div>
  );
}
