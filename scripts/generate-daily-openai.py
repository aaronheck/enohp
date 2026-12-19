#!/usr/bin/env python3
"""Daily puzzle audio with OpenAI text-to-speech (gpt-4o-mini-tts): slow, over-enunciated,
a short pause between every word. Saved as voice id "Cedar" (the site's voice from #26).

For each puzzle it makes up to 3 takes with Cedar and keeps the first that passes:
  - a real pause between every pair of words (ffmpeg silencedetect)
  - not too slow (<= 0.9 s per word)
  - Whisper hears the right phrase (if whisper.cpp is on this machine; lambda/match.js rules)
If no Cedar take passes, it tries Marin (female voice), still saved under "Cedar".

  python3 -I scripts/generate-daily-openai.py --from 26 --to 60 [--upload] [--out .daily-audio]
Key: ~/.config/yelnats/openai_key (or OPENAI_API_KEY). Writes <out>/daily/<n>/Cedar-{answer,puzzle}.mp3
and <out>/openai-manifest.json (which voice/take each puzzle used).
"""
import argparse, json, os, re, shutil, subprocess, sys, tempfile, urllib.error, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VOICE_ID = 'Cedar'
INSTRUCTIONS = (
    "Speak slowly and over-enunciate every word, crisply pronouncing each consonant, especially the starts and ends of words. "
    "Say every word as its own separate word, with a clear short pause after each one, including small words like 'the', 'a', 'of', 'to' and 'and'. "
    "Never blend or link words together. Give small words the same care as big ones. "
    "Keep a warm, friendly, natural human tone, not robotic. Say the words exactly as written, with no extra words. "
    "This is for listeners who are not native English speakers.")
WHISPER = os.path.expanduser('~/yelnats-scoring-poc/whisper.cpp')

def key():
    k = os.environ.get('OPENAI_API_KEY')
    p = os.path.expanduser('~/.config/yelnats/openai_key')
    return (k or open(p).read()).strip()

def tts(text, voice, out):
    req = urllib.request.Request('https://api.openai.com/v1/audio/speech', method='POST',
        headers={'Authorization': 'Bearer ' + key(), 'Content-Type': 'application/json'},
        data=json.dumps({'model': 'gpt-4o-mini-tts', 'voice': voice, 'input': text, 'instructions': INSTRUCTIONS,
                         'response_format': 'mp3'}).encode())
    with urllib.request.urlopen(req, timeout=90) as r:
        open(out, 'wb').write(r.read())

def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)

def duration(f):
    return float(run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).stdout)

def inner_gaps(f):
    """Silences of 50 ms+ strictly inside the clip (seconds)."""
    e = run(['ffmpeg', '-i', f, '-af', 'silencedetect=noise=-38dB:d=0.05', '-f', 'null', '-']).stderr
    starts = [float(x) for x in re.findall(r'silence_start: ([\d.]+)', e)]
    lens = [float(m[1]) for m in re.findall(r'silence_end: ([\d.]+) \| silence_duration: ([\d.]+)', e)]
    d = duration(f)
    return [l for s, l in zip(starts, lens) if s > 0.05 and s + l < d - 0.05]

def heard(f):
    cli = f'{WHISPER}/build/bin/whisper-cli'
    if not os.path.exists(cli):
        return None
    wav = f + '.wav'
    run(['ffmpeg', '-v', 'error', '-y', '-i', f, '-ac', '1', '-ar', '16000', wav])
    return ' '.join(run([cli, '-m', f'{WHISPER}/models/ggml-base.en.bin', '-f', wav, '-nt', '-np', '-t', '4', '-ac', '400']).stdout.split())

def is_correct(guess, phrase):
    js = "const m=require(process.argv[1]);process.stdout.write(m.isCorrect(process.argv[2],process.argv[3])?'1':'0')"
    node = os.path.expanduser('~/.local/node/bin/node') if os.path.exists(os.path.expanduser('~/.local/node/bin/node')) else 'node'
    return run([node, '-e', js, os.path.join(ROOT, 'lambda/match.js'), guess, phrase]).stdout == '1'

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--from', dest='frm', type=int, required=True); ap.add_argument('--to', type=int, required=True)
    ap.add_argument('--out', default=os.path.join(ROOT, '.daily-audio')); ap.add_argument('--upload', action='store_true')
    a = ap.parse_args()
    phrases = json.load(open(os.path.join(ROOT, 'lambda/daily-phrases.json')))
    phrases = phrases['phrases'] if isinstance(phrases, dict) else phrases
    man_path = os.path.join(a.out, 'openai-manifest.json')
    manifest = json.load(open(man_path)) if os.path.exists(man_path) else {}
    tmp = tempfile.mkdtemp()
    for n in range(a.frm, a.to + 1):
        phrase = phrases[(n - 1) % len(phrases)]
        words = phrase.split()
        text = ', '.join(words)  # commas make the pause between words reliable
        chosen = None
        for voice, take in [('cedar', 1), ('cedar', 2), ('cedar', 3), ('marin', 1), ('marin', 2)]:
            raw = os.path.join(tmp, f'{n}-{voice}-{take}.mp3'); clip = raw.replace('.mp3', '-clip.mp3')
            try:
                tts(text, voice, raw)
            except urllib.error.HTTPError as e:
                sys.exit(f'OpenAI error {e.code}: {e.read()[:200].decode(errors="replace")}')
            # trim silence at both ends, then 150 ms padding each side (same as the Polly clips)
            run(['ffmpeg', '-v', 'error', '-y', '-i', raw, '-af',
                 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,adelay=150,apad=pad_dur=0.15',
                 '-codec:a', 'libmp3lame', '-q:a', '3', clip])
            gaps = [g for g in inner_gaps(clip) if g >= 0.12]
            secs = duration(clip)
            h = heard(clip)
            ok = len(gaps) >= len(words) - 1 and secs <= 0.6 + 0.9 * len(words) and (h is None or is_correct(h, phrase))
            if ok:
                chosen = {'voice': voice, 'take': take, 'secs': round(secs, 2), 'gaps': [round(g, 2) for g in gaps]}
                break
        if not chosen:  # nothing passed every check: keep the last Cedar take and flag it
            voice, take = 'cedar', 3
            clip = os.path.join(tmp, f'{n}-cedar-3-clip.mp3')
            chosen = {'voice': 'cedar', 'take': 3, 'secs': round(duration(clip), 2), 'flagged': True}
        d = os.path.join(a.out, 'daily', str(n)); os.makedirs(d, exist_ok=True)
        answer, puzzle = os.path.join(d, f'{VOICE_ID}-answer.mp3'), os.path.join(d, f'{VOICE_ID}-puzzle.mp3')
        shutil.move(os.path.join(tmp, f"{n}-{chosen['voice']}-{chosen['take']}-clip.mp3"), answer)
        run(['ffmpeg', '-v', 'error', '-y', '-i', answer, '-af', 'areverse', '-codec:a', 'libmp3lame', '-q:a', '3', puzzle])
        manifest[str(n)] = chosen
        json.dump(manifest, open(man_path, 'w'), indent=1)
        if a.upload:
            aws = os.path.expanduser('~/.local/bin/aws') if os.path.exists(os.path.expanduser('~/.local/bin/aws')) else 'aws'
            for f, k in ((answer, f'daily/{n}/{VOICE_ID}-answer.mp3'), (puzzle, f'daily/{n}/{VOICE_ID}-puzzle.mp3')):
                r = run([aws, 's3', 'cp', f, f's3://enohp/{k}', '--region', 'us-east-1', '--content-type', 'audio/mpeg', '--only-show-errors'])
                if r.returncode: sys.exit(f'upload failed: {r.stderr}')
        print(f"puzzle #{n}: {chosen['voice']} take {chosen['take']}{' FLAGGED' if chosen.get('flagged') else ''}{' (uploaded)' if a.upload else ''}", flush=True)

if __name__ == '__main__':
    main()
