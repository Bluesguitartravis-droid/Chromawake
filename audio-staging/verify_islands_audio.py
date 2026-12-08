#!/usr/bin/env python3
"""Verify the ISLANDS audio pack (ffprobe, volumedetect, onset, loop seams) and print a report.

Writes islands/report.json. Exits non-zero if any hard check fails.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

import build_islands_audio as B

HERE = Path(__file__).resolve().parent
ISL = HERE / "islands"
SR = 44100
ONSET_THRESH = 0.001  # |x| >= 0.001 (~ -60 dBFS)


def ffprobe(path: Path) -> dict:
    out = subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries",
         "stream=codec_name,sample_fmt,sample_rate,channels,bits_per_sample:format=duration,size,format_name",
         "-of", "json", str(path)])
    j = json.loads(out)
    s = j["streams"][0]
    return dict(codec=s["codec_name"], fmt=s.get("sample_fmt"), sr=int(s["sample_rate"]), ch=int(s["channels"]),
                bits=int(s.get("bits_per_sample") or 0), dur=float(j["format"]["duration"]), size=int(j["format"]["size"]),
                container=j["format"]["format_name"])


def volumedetect(path: Path) -> tuple[float, float]:
    p = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
                       capture_output=True, text=True)
    mean = float(re.search(r"mean_volume: (-?[\d.]+) dB", p.stderr).group(1))
    mx = float(re.search(r"max_volume: (-?[\d.]+) dB", p.stderr).group(1))
    return mean, mx


def decode(path: Path) -> np.ndarray:
    """Decode any file to float64 (n, ch) at native rate via ffmpeg (s16 wav pipe)."""
    tmp = Path("/tmp/_isl_dec.wav")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(path), "-c:a", "pcm_s16le", str(tmp)], check=True)
    with wave.open(str(tmp), "rb") as w:
        ch = w.getnchannels()
        x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float64) / 32768.0
    return x.reshape(-1, ch)


def seam(x: np.ndarray) -> dict:
    """Wrap jump vs in-loop sample-to-sample jumps, worst channel."""
    worst = dict(wrap=0.0, inmax=0.0, p999=0.0, ratio=0.0)
    for c in range(x.shape[1]):
        v = x[:, c]
        d = np.abs(np.diff(v))
        wrap = abs(float(v[0] - v[-1]))
        inmax = float(d.max())
        r = wrap / max(inmax, 1e-12)
        if r >= worst["ratio"]:
            worst = dict(wrap=wrap, inmax=inmax, p999=float(np.percentile(d, 99.9)), ratio=r)
    return worst


def main() -> int:
    ok = True
    rows = []
    files = sorted(ISL.rglob("*.wav")) + sorted(ISL.rglob("*.ogg"))
    for f in files:
        key = f.stem
        meta = B.REG.get(key)
        info = ffprobe(f)
        mean, mx = volumedetect(f)
        x = decode(f)
        mono = x.mean(axis=1)
        loop = f.suffix == ".ogg"
        first = np.where(np.abs(mono) >= ONSET_THRESH)[0]
        onset_ms = 1000.0 * first[0] / SR if first.size else -1.0
        row = dict(key=key, file=str(f.relative_to(HERE)), loop=loop, **info, mean=mean, max=mx, onset_ms=onset_ms,
                   nan=bool(np.isnan(x).any()), clipped=int(np.sum(np.abs(x) >= 0.9999)))
        problems = []
        if info["sr"] != SR:
            problems.append("sr")
        if loop:
            if info["codec"] != "vorbis":
                problems.append("codec")
            sm = seam(x)
            row["seam"] = sm
            expected = int(round(info["dur"] * SR))
            row["frames"] = int(x.shape[0])
            # period-exact source seam (pre-encode) for reference
            src = B.TMP / f"{key}.wav"
            if src.exists():
                with wave.open(str(src), "rb") as w:
                    sx = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float64) / 32768.0
                    sx = sx.reshape(-1, w.getnchannels()) / 1.0
                row["seam_src"] = seam(sx)
                row["frames_src"] = int(sx.shape[0])
                if sx.shape[0] != x.shape[0]:
                    problems.append("ogg-length")
            if sm["ratio"] > 1.0:
                problems.append("seam")
        else:
            if info["codec"] != "pcm_s16le" or info["bits"] != 16 or info["ch"] != 1:
                problems.append("format")
            if not (0 <= onset_ms <= 2.0):
                problems.append("onset")
            if mx > -1.3:
                problems.append("peak>-1.3")
        if row["nan"] or row["clipped"]:
            problems.append("nan/clip")
        row["problems"] = problems
        if problems:
            ok = False
        rows.append(row)

    (ISL / "report.json").write_text(json.dumps(rows, indent=1))
    tot = sum(r["size"] for r in rows)
    print(f"{'key':18s} {'ch':>2s} {'dur_s':>6s} {'mean':>6s} {'max':>6s} {'onset_ms':>8s} {'KB':>6s}  seam(wrap/inmax=ratio)  problems")
    for r in rows:
        sm = ""
        if r["loop"]:
            s = r["seam"]
            sm = f"{s['wrap']:.5f}/{s['inmax']:.5f}={s['ratio']:.2f}"
            if "seam_src" in r:
                s0 = r["seam_src"]
                sm += f" (src {s0['ratio']:.2f})"
        print(f"{r['key']:18s} {r['ch']:>2d} {r['dur']:6.3f} {r['mean']:6.1f} {r['max']:6.1f} {r['onset_ms']:8.3f} {r['size']/1024:6.1f}  {sm:34s} {','.join(r['problems'])}")
    print(f"\n{len(rows)} files, total {tot/1024:.1f} KB; hard-check {'PASS' if ok else 'FAIL'}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
