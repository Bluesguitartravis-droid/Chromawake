#!/usr/bin/env python3
"""CHROMAWAKE MASTERPIECE sting: original procedural synthesis (numpy), stereo Ogg Vorbis q5.

Original audio by Andy for CHROMAWAKE. No samples, no third-party material.
Reuses the synthesis helpers of build_islands_audio.py (glass bells, plucks, band-limited noise).

Plays on top of boss_defeat (same moment, onBossDefeated(..., masterpiece=True)) and is followed by
new_home at +3.4 s. Harmony: A major pentatonic, A major chord voicings blooming upward into A add9
(the chord new_home resolves to).

Outputs (audio-staging/islands/):
  masterpiece.ogg        main take, ~3.5 s, stereo
  masterpiece_short.ogg  backup take, ~1.8 s, stereo
  masterpiece_report.json  measurements (levels, onset, bands, mixdown with boss_defeat)

Run:  python3 build_masterpiece.py
"""
from __future__ import annotations

import json
import re
import subprocess
import wave
from pathlib import Path

import numpy as np

import build_islands_audio as B

SR = B.SR
HERE = Path(__file__).resolve().parent
OUT = HERE / "islands"
TMP = Path("/tmp/chromawake_masterpiece")
PEAK_DB = -1.6  # at or below -1.4 dBFS
HP_HZ = 420.0  # carve: keep masterpiece out of boss_defeat's <120 / 120-300 Hz body
BOSS_VOL, MP_VOL, MP_SHORT_VOL = 0.9, 0.7, 0.75

PENTA = ["A", "B", "C#", "E", "F#"]
# 9 sparkles, strictly ascending A major pentatonic, all >= E6 so they sit above boss_defeat's bells
SPARKLE_NOTES = [B.nf(n) for n in ("E6", "F#6", "A6", "B6", "C#7", "E7", "F#7", "A7", "B7")]


def pent(i: int, octave0: int = 5) -> float:
    return B.nf(f"{PENTA[i % 5]}{octave0 + i // 5}")


# ------------------------------------------------------------------ helpers
def stereo_buf(dur: float) -> np.ndarray:
    return np.zeros((B.ns(dur), 2))


def spl(buf: np.ndarray, mono: np.ndarray, t0: float, g: float = 1.0, pan: float = 0.0) -> None:
    """Place a mono event at t0 with equal-power pan (-1 left .. +1 right)."""
    a = (pan + 1.0) * np.pi / 4.0
    B.place(buf[:, 0], mono, t0, g * np.cos(a))
    B.place(buf[:, 1], mono, t0, g * np.sin(a))


def swell(n: int, t_peak: float, attack_power: float, decay_tau: float) -> np.ndarray:
    t = B.tarr(n)
    up = np.clip(t / t_peak, 0.0, 1.0) ** attack_power
    dn = np.exp(-np.maximum(t - t_peak, 0.0) / decay_tau)
    return up * dn


def soft_tone(f: float, dur: float, harmonics=(1.0, 0.18, 0.05), detune_cents: float = 0.0, vib_hz: float = 5.0,
              vib_depth: float = 0.0025) -> np.ndarray:
    """Warm pad voice: few harmonics (kept dull so it stays clear of the sparkle band), slow vibrato."""
    n = B.ns(dur)
    t = B.tarr(n)
    fq = f * 2 ** (detune_cents / 1200.0) * (1 + vib_depth * np.sin(2 * np.pi * vib_hz * t + f % 1.0))
    p = B.ph(fq)
    out = np.zeros(n)
    for k, w in enumerate(harmonics, 1):
        out += w * np.sin(k * p)
    return out


def sparkle(f: float, dur: float = 0.9, tau: float = 0.22) -> np.ndarray:
    """Bright glass ping with a little shimmer (two slightly detuned bells)."""
    a = B.glass(f, dur, 1.0, tau)
    b = B.glass(f * 2 ** (7 / 1200.0), dur, 0.6, tau)
    return a + b


def hpf_stereo(x: np.ndarray, fc: float, order: int = 4) -> np.ndarray:
    y = np.stack([B.hpf(x[:, c], fc, order) for c in range(2)], axis=1)
    return y


def reverb_stereo(x: np.ndarray, tail: float, wet: float, seed: int, fc: float = 7000.0, hp: float = 500.0) -> np.ndarray:
    out = np.zeros((len(x) + B.ns(tail), 2))
    for c in range(2):
        rng = np.random.default_rng(seed + c)
        w = B.verb(x[:, c], tail, wet, rng, fc)
        w = B.hpf(w, hp, 2) if c == 0 else B.hpf(w, hp, 2)
        out[: len(w), c] += w
    # early decorrelated reflections for width
    return out


def finish(x: np.ndarray, dur: float, fo: float, fi: float = 0.001) -> np.ndarray:
    """Exact output length `dur`, 1 ms fade-in, `fo` fade-out, high-pass, peak at PEAK_DB."""
    y = hpf_stereo(x, HP_HZ, 4)
    n = B.ns(dur)
    if len(y) < n:
        y = np.concatenate([y, np.zeros((n - len(y), 2))])
    y = y[:n].copy()
    a = max(2, B.ns(fi))
    y[:a] *= (np.arange(a) / a)[:, None]
    b = max(2, B.ns(fo))
    ramp = (0.5 + 0.5 * np.cos(np.pi * np.arange(b) / b))[:, None]
    y[-b:] *= ramp
    y -= y.mean(axis=0)
    y *= 10 ** (PEAK_DB / 20.0) / float(np.max(np.abs(y)))
    return y


# ------------------------------------------------------------------ composition
def rising_pickup(dur: float, notes: list[tuple[float, float, float]], seed: int) -> np.ndarray:
    """Rising pickup: staggered bright plucks climbing in pitch + a rising airy sweep. First pluck starts at t=0."""
    n = B.ns(dur + 0.3)
    out = np.zeros(n)
    for f, t0, amp in notes:
        B.place(out, B.pluck(f, 0.22, amp, 0.07), t0)
    rng = np.random.default_rng(seed)
    m = B.ns(dur)
    u = np.linspace(0, 1, m)
    air = B.sweep_noise(m, 1800, 6500, rng, 1.5) * (0.15 + 0.85 * u ** 1.2) * 0.30
    out[:m] += air
    return out


def chord_env(n: int, t_peak: float, decay_tau: float, power: float = 1.3) -> np.ndarray:
    t = B.tarr(n)
    up = np.clip(t / t_peak, 0.0, 1.0) ** power
    dn = np.exp(-np.maximum(t - t_peak, 0.0) / decay_tau)
    return up * dn


def add_chord(out, voices, pans, detune=8.0):
    """voices: (note, start, dur, t_peak, decay_tau, amp). Two detuned copies spread L/R."""
    for (nm, t0, dur, tp, tau, amp), pan in zip(voices, pans):
        n = B.ns(dur)
        env = chord_env(n, tp, tau)
        pl = (pan + 1) / 2
        for side in (-detune, detune):
            v = soft_tone(B.nf(nm), dur, detune_cents=side) * env
            g_l = 1.0 if side < 0 else 0.55
            g_r = 1.0 if side > 0 else 0.55
            B.place(out[:, 0], v, t0, amp * g_l * (1.0 - 0.5 * pl))
            B.place(out[:, 1], v, t0, amp * g_r * (0.5 + 0.5 * pl))


def add_shimmer(out, t0, dur, t_peak, tau, amp, notes=("A6", "C#7", "E7", "B6")):
    n = B.ns(dur)
    env = swell(n, t_peak, 1.5, tau)
    tt = B.tarr(n)
    for j, nm in enumerate(notes):
        for side in (-6.0, 6.0):
            f = B.nf(nm) * 2 ** (side / 1200.0)
            trem = 0.8 + 0.2 * np.sin(2 * np.pi * (4.5 + 0.7 * j) * tt + j)
            v = np.sin(2 * np.pi * f * tt) * env * trem
            ch = 0 if side < 0 else 1
            B.place(out[:, ch], v, t0, amp)
            B.place(out[:, 1 - ch], v, t0, amp * 0.45)


def build_main() -> np.ndarray:
    T = 3.5
    out = stereo_buf(T + 1.0)

    # 1) pickup 0 -> ~0.3 s: three rising pings E5 -> A5 -> C#6 (bridges into the bloom, no dip)
    spl(out, rising_pickup(0.40, [(B.nf("A5"), 0.0, 0.8), (B.nf("C#6"), 0.085, 0.9), (B.nf("E6"), 0.17, 1.0), (B.nf("A6"), 0.26, 1.0)], 11), 0.0, 1.0)

    # 2) chord bloom upward. boss_defeat's descending bells (A5 F#5 E5 C#5 A4, 0.35-0.87 s) own ~440-880 Hz, so the chord
    #    is voiced from A5 upward with the major third and fifth an octave up (C#6, E6): bright, and clear of those bells.
    #    It opens to the A add9 colour (B6) that new_home resolves to.
    voices = [
        ("A5", 0.18, 3.1, 0.45, 1.35, 0.42),
        ("C#6", 0.26, 3.0, 0.52, 1.40, 0.52),
        ("E6", 0.34, 2.9, 0.60, 1.40, 0.46),
        ("A6", 0.46, 2.8, 0.70, 1.40, 0.30),
        ("B6", 0.72, 2.6, 0.85, 1.40, 0.14),  # added 9th
    ]
    add_chord(out, voices, [-0.3, 0.0, 0.3, -0.45, 0.45])

    # 3) 9-note sparkle cascade (one ping per paint bloom: 2 centre + 7 ring), ascending A pentatonic from E6, alternating pan
    t_start, spacing = 0.36, 0.105
    for i in range(9):
        f = SPARKLE_NOTES[i]
        pan = (-0.6 if i % 2 == 0 else 0.6) * (1.0 - 0.04 * i)
        spl(out, sparkle(f, 0.9, 0.20 + 0.02 * i), t_start + spacing * i, 0.46 * (0.97 ** i), pan)

    # 4) shimmer + 5) airy tail
    add_shimmer(out, 0.9, 2.6, 0.9, 1.1, 0.07)
    for c in range(2):
        rng = np.random.default_rng(77 + c)
        n = B.ns(2.8)
        air = B.nz(n, 3000, 9000, rng, 3.0) * swell(n, 1.0, 1.6, 1.2)
        B.place(out[:, c], air, 0.8, 0.028)

    out = reverb_stereo(out, 1.2, 0.32, 5, fc=8000.0, hp=600.0)
    return finish(out, T, fo=0.45)


def build_short() -> np.ndarray:
    T = 1.8
    out = stereo_buf(T + 0.8)

    spl(out, rising_pickup(0.32, [(B.nf("A5"), 0.0, 0.8), (B.nf("C#6"), 0.07, 0.9), (B.nf("E6"), 0.14, 1.0), (B.nf("A6"), 0.21, 1.0)], 12), 0.0, 1.0)

    voices = [
        ("A5", 0.16, 1.6, 0.32, 0.62, 0.42),
        ("C#6", 0.22, 1.55, 0.36, 0.62, 0.52),
        ("E6", 0.28, 1.5, 0.42, 0.64, 0.46),
        ("A6", 0.36, 1.4, 0.48, 0.64, 0.30),
        ("B6", 0.48, 1.3, 0.52, 0.64, 0.14),
    ]
    add_chord(out, voices, [-0.3, 0.0, 0.3, -0.45, 0.45])

    t_start, spacing = 0.30, 0.058
    for i in range(9):
        f = SPARKLE_NOTES[i]
        pan = (-0.6 if i % 2 == 0 else 0.6) * (1.0 - 0.04 * i)
        spl(out, sparkle(f, 0.6, 0.14 + 0.01 * i), t_start + spacing * i, 0.46 * (0.97 ** i), pan)

    add_shimmer(out, 0.6, 1.2, 0.5, 0.5, 0.07)
    out = reverb_stereo(out, 0.8, 0.30, 6, fc=8000.0, hp=600.0)
    return finish(out, T, fo=0.30)


# ------------------------------------------------------------------ io / analysis
def write_wav(path: Path, x: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = np.clip(np.round(x * 32767.0), -32768, 32767).astype(np.int16)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(x.shape[1] if x.ndim == 2 else 1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def encode(wav: Path, ogg: Path, q: int = 5) -> None:
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(wav), "-c:a", "libvorbis", "-q:a", str(q),
                    "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact", str(ogg)], check=True)


def decode(path: Path) -> np.ndarray:
    tmp = TMP / "dec.wav"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(path), "-c:a", "pcm_s16le", str(tmp)], check=True)
    with wave.open(str(tmp), "rb") as w:
        ch = w.getnchannels()
        x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float64) / 32768.0
    return x.reshape(-1, ch)


def ffprobe(path: Path) -> dict:
    j = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
                                            "stream=codec_name,sample_rate,channels:format=duration,size", "-of", "json", str(path)]))
    s = j["streams"][0]
    return dict(codec=s["codec_name"], sr=int(s["sample_rate"]), ch=int(s["channels"]),
                dur=float(j["format"]["duration"]), size=int(j["format"]["size"]))


def volumedetect(path: Path) -> tuple[float, float]:
    p = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
                       capture_output=True, text=True)
    return (float(re.search(r"mean_volume: (-?[\d.]+)", p.stderr).group(1)),
            float(re.search(r"max_volume: (-?[\d.]+)", p.stderr).group(1)))


BANDS = [("<120", 0, 120), ("120-300", 120, 300), ("300-700", 300, 700), ("700-1.5k", 700, 1500),
         ("1.5k-4k", 1500, 4000), ("4k-8k", 4000, 8000), (">8k", 8000, 22050)]


def band_energy(x: np.ndarray, t0: float = 0.0, t1: float | None = None) -> dict:
    """Energy (dB, absolute, summed power over the window) per band for a mono signal."""
    i0 = B.ns(t0)
    i1 = len(x) if t1 is None else min(len(x), B.ns(t1))
    s = x[i0:i1]
    X = np.abs(np.fft.rfft(s)) ** 2
    f = np.fft.rfftfreq(len(s), 1 / SR)
    return {lab: 10 * np.log10(X[(f >= a) & (f < b)].sum() + 1e-20) for lab, a, b in BANDS}


def share(x: np.ndarray) -> dict:
    e = band_energy(x)
    tot = 10 * np.log10(sum(10 ** (v / 10) for v in e.values()))
    return {k: v - tot for k, v in e.items()}


def onset_ms(x: np.ndarray, thresh: float = 0.001) -> float:
    m = np.abs(x).max(axis=1) if x.ndim == 2 else np.abs(x)
    idx = np.where(m >= thresh)[0]
    return 1000.0 * idx[0] / SR if idx.size else -1.0


def dbv(v: float) -> float:
    return 20 * np.log10(max(v, 1e-12))


def main() -> None:
    TMP.mkdir(parents=True, exist_ok=True)
    takes = {"masterpiece": build_main(), "masterpiece_short": build_short()}
    for name, x in takes.items():
        wav = TMP / f"{name}.wav"
        write_wav(wav, x)
        encode(wav, OUT / f"{name}.ogg", 5)

    boss = decode(OUT / "5_boss/boss_defeat.wav")[:, 0]
    report: dict = {"files": {}, "mix": {}}
    print(f"{'file':20s} {'codec':8s} ch  dur    mean    max   onset_ms  KB")
    for name in takes:
        p = OUT / f"{name}.ogg"
        info = ffprobe(p)
        mean, mx = volumedetect(p)
        x = decode(p)
        info.update(mean=mean, max=mx, onset_ms=onset_ms(x), frames=len(x), share=share(x.mean(axis=1)))
        report["files"][name] = info
        print(f"{p.name:20s} {info['codec']:8s} {info['ch']:>2d} {info['dur']:5.3f} {mean:6.1f} {mx:6.1f} {info['onset_ms']:8.3f} {info['size']/1024:6.1f}")

    bm, bx = volumedetect(OUT / "5_boss/boss_defeat.wav")
    print(f"{'boss_defeat.wav':20s} {'pcm':8s}  1 {len(boss)/SR:5.3f} {bm:6.1f} {bx:6.1f}")
    report["files"]["boss_defeat"] = dict(mean=bm, max=bx, share=share(boss))

    windows = [(0.0, 0.3, "0-0.3 s (transient)"), (0.3, 0.8, "0.3-0.8 s (bells)"), (0.8, 1.5, "0.8-1.5 s"),
               (1.5, 3.0, "1.5-3.0 s (low pad)"), (0.0, 3.5, "whole")]
    for name, vol in (("masterpiece", MP_VOL), ("masterpiece_short", MP_SHORT_VOL)):
        mp = decode(OUT / f"{name}.ogg")
        n = max(len(boss), len(mp))
        b = np.zeros(n); b[: len(boss)] = boss * BOSS_VOL
        m = np.zeros((n, 2)); m[: len(mp)] = mp * vol
        mix = m + b[:, None]
        peak = float(np.max(np.abs(mix)))
        entry = dict(vol=vol, peak_dbfs=dbv(peak), clips=bool(peak >= 1.0), windows={})
        print(f"\n=== mixdown: boss_defeat x{BOSS_VOL} + {name} x{vol} ===  peak {dbv(peak):.2f} dBFS  clip={peak >= 1.0}")
        print(f"{'window':22s} " + " ".join(f"{lab:>9s}" for lab, _, _ in BANDS))
        mono_mix = mix.mean(axis=1)
        for t0, t1, lab in windows:
            eb = band_energy(b, t0, t1)
            em = band_energy(mono_mix, t0, t1)
            delta = {k: em[k] - eb[k] for k in eb}
            entry["windows"][lab] = delta
            print(f"{lab:22s} " + " ".join(f"{delta[k]:+9.2f}" for k in delta))
        # overall loudness of mix vs boss alone
        rb = 20 * np.log10(np.sqrt(np.mean(b ** 2)) + 1e-12)
        rm = 20 * np.log10(np.sqrt(np.mean(mono_mix ** 2)) + 1e-12)
        entry["rms_boss_alone_db"] = rb
        entry["rms_mix_db"] = rm
        print(f"  RMS boss alone {rb:.1f} dB -> mix {rm:.1f} dB ({rm - rb:+.1f} dB)")
        report["mix"][name] = entry

    print("\nband share of total energy (dB rel total):")
    for k, v in report["files"].items():
        print(f"  {k:18s} " + " ".join(f"{lab}:{v['share'][lab]:6.1f}" for lab, _, _ in BANDS))
    (OUT / "masterpiece_report.json").write_text(json.dumps(report, indent=1, default=float))


if __name__ == "__main__":
    main()
