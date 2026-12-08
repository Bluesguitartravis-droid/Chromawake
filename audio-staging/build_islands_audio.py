#!/usr/bin/env python3
"""CHROMAWAKE ISLANDS audio pack: original procedural synthesis (numpy only).

No samples, no third-party material. Original audio by Andy for CHROMAWAKE.
Tonal centre: A major pentatonic (A B C# E F#), the same warm "Atelier" A chord
used by the Godot build (build_trailer_sfx_v4.py harvest: 110/138/165/220 Hz).

Outputs (under audio-staging/islands/<tier>/):
  one-shots : 44.1 kHz 16-bit PCM mono WAV
  loops     : Ogg Vorbis (libvorbis -q 4), period-exact construction so the
              rendered buffer is circular: every oscillator is quantised to a
              whole number of cycles per loop, noise is filtered in the
              frequency domain (circular), events are wrap-added.

Run:  python3 build_islands_audio.py        (then verify_islands_audio.py)
"""
from __future__ import annotations

import subprocess
import sys
import wave
import zlib
from pathlib import Path

import numpy as np

SR = 44100
HERE = Path(__file__).resolve().parent
OUT = HERE / "islands"
TMP = Path("/tmp/chromawake_islands_build")

# ----------------------------------------------------------------- basics
NOTE_IDX = {"C": 0, "C#": 1, "D": 2, "D#": 3, "E": 4, "F": 5, "F#": 6, "G": 7, "G#": 8, "A": 9, "A#": 10, "B": 11}


def nf(name: str) -> float:
    """'A4' -> 440.0 Hz."""
    letter = name[:-1]
    octv = int(name[-1])
    midi = 12 * (octv + 1) + NOTE_IDX[letter]
    return 440.0 * 2.0 ** ((midi - 69) / 12.0)


def ns(d: float) -> int:
    return int(round(d * SR))


def tarr(n: int) -> np.ndarray:
    return np.arange(n) / SR


def rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(x)))) if x.size else 0.0


def db(v: float) -> float:
    return 20.0 * np.log10(max(v, 1e-12))


def sig(x: np.ndarray) -> np.ndarray:
    return 0.5 * (1.0 + np.tanh(0.5 * x))


# ----------------------------------------------------------------- oscillators / envelopes
def adenv(n: int, atk: float, tau: float) -> np.ndarray:
    e = np.exp(-tarr(n) / tau)
    a = min(ns(atk), n)
    if a > 1:
        e[:a] *= np.arange(a) / a
    return e


def gl(f0: float, f1: float, n: int, power: float = 1.0) -> np.ndarray:
    u = (np.arange(n) / max(n - 1, 1)) ** power
    return f0 * (f1 / f0) ** u


def ph(f: np.ndarray) -> np.ndarray:
    return 2.0 * np.pi * np.cumsum(f) / SR


def sine(f: float, dur: float, amp: float = 1.0, tau: float = 0.1, atk: float = 0.002,
         f1: float | None = None, power: float = 1.0) -> np.ndarray:
    n = ns(dur)
    fr = np.full(n, f) if f1 is None else gl(f, f1, n, power)
    return np.sin(ph(fr)) * adenv(n, atk, tau) * amp


def harm(f: float, dur: float, w: list[float], amp: float = 1.0, tau: float = 0.1, atk: float = 0.002,
         f1: float | None = None, tilt: float = 1.0, power: float = 1.0) -> np.ndarray:
    n = ns(dur)
    fr = np.full(n, f) if f1 is None else gl(f, f1, n, power)
    p = ph(fr)
    t = tarr(n)
    out = np.zeros(n)
    for k, wk in enumerate(w, 1):
        ok = (fr * k) < 0.45 * SR
        out += wk * np.sin(k * p) * ok * np.exp(-t / (tau / (1.0 + tilt * (k - 1))))
    a = min(ns(atk), n)
    if a > 1:
        out[:a] *= np.arange(a) / a
    return out * amp


GLASS = [(1.0, 1.0, 1.0), (2.76, 0.30, 0.50), (5.40, 0.10, 0.28), (8.93, 0.035, 0.14)]


def glass(f: float, dur: float, amp: float = 1.0, tau: float = 0.4, atk: float = 0.001) -> np.ndarray:
    """Soft glass/bottle bell (inharmonic partials, warm top)."""
    n = ns(dur)
    t = tarr(n)
    out = np.zeros(n)
    for r, a, ts in GLASS:
        if f * r < 17000:
            out += a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / (tau * ts))
    k = min(ns(atk), n)
    if k > 1:
        out[:k] *= np.arange(k) / k
    return out * amp


def pluck(f: float, dur: float, amp: float = 1.0, tau: float = 0.12) -> np.ndarray:
    return harm(f, dur, [1.0, 0.35, 0.12], amp=amp, tau=tau, atk=0.001, tilt=1.6)


def winenv(n: int, atk: float, rel: float) -> np.ndarray:
    e = np.ones(n)
    a, r = min(ns(atk), n), min(ns(rel), n)
    if a > 1:
        e[:a] = 0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a)
    if r > 1:
        e[-r:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(r) / r)
    return e


def place(dst: np.ndarray, src: np.ndarray, t0: float, g: float = 1.0) -> None:
    i = ns(t0)
    j = min(len(dst), i + len(src))
    if j > i:
        dst[i:j] += src[: j - i] * g


def wplace(dst: np.ndarray, src: np.ndarray, t0: float, g: float = 1.0) -> None:
    """Wrap-add (circular) for loop construction."""
    n = len(dst)
    i = ns(t0) % n
    first = min(len(src), n - i)
    dst[i : i + first] += src[:first] * g
    rest = len(src) - first
    if rest > 0:
        dst[:rest] += src[first : first + rest] * g


# ----------------------------------------------------------------- noise / filters (FFT, circular)
def fftfilt(x: np.ndarray, h) -> np.ndarray:
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1.0 / SR)
    return np.fft.irfft(X * h(f), n=len(x))


def band(x: np.ndarray, lo: float, hi: float, slope: float = 5.0) -> np.ndarray:
    def h(f):
        f = np.maximum(f, 1e-3)
        out = np.ones_like(f)
        if lo > 0:
            out = out * sig(slope * np.log(f / lo))
        if hi > 0:
            out = out * sig(-slope * np.log(f / hi))
        return out

    return fftfilt(x, h)


def nz(n: int, lo: float, hi: float, rng: np.random.Generator, slope: float = 5.0) -> np.ndarray:
    y = band(rng.standard_normal(n), lo, hi, slope)
    return y / max(rms(y), 1e-12)


def lpf(x: np.ndarray, fc: float, order: int = 2) -> np.ndarray:
    return fftfilt(x, lambda f: 1.0 / np.sqrt(1.0 + (f / fc) ** (2 * order)))


def hpf(x: np.ndarray, fc: float, order: int = 2) -> np.ndarray:
    def h(f):
        with np.errstate(divide="ignore", over="ignore"):
            return 1.0 / np.sqrt(1.0 + (fc / np.maximum(f, 1e-3)) ** (2 * order))

    return fftfilt(x, h)


def sweep_noise(n: int, f0: float, f1: float, rng: np.random.Generator, width: float = 1.5, bands: int = 10) -> np.ndarray:
    """Band-passed noise whose centre glides f0 -> f1 (log), built from gated bands."""
    out = np.zeros(n)
    u = np.arange(n) / max(n - 1, 1)
    sigma = 0.75 / bands
    for k in range(bands):
        uk = k / (bands - 1)
        c = f0 * (f1 / f0) ** uk
        y = nz(n, c / width, c * width, rng, 4.0)
        out += y * np.exp(-0.5 * ((u - uk) / sigma) ** 2)
    return out / max(rms(out), 1e-12)


def verb(x: np.ndarray, tail: float, wet: float, rng: np.random.Generator, fc: float = 3200.0) -> np.ndarray:
    """Soft synthetic room: exponentially decaying low-passed noise IR (FFT convolution)."""
    m = ns(tail)
    t = tarr(m)
    ir = rng.standard_normal(m) * np.exp(-6.9 * t / tail)
    ir = lpf(ir, fc, 2)
    k = ns(0.006)
    ir[:k] *= np.linspace(0, 1, k)
    ir /= np.sqrt(np.sum(ir ** 2))
    L = len(x) + m
    nfft = 1 << (L - 1).bit_length()
    y = np.fft.irfft(np.fft.rfft(x, nfft) * np.fft.rfft(ir, nfft), nfft)[:L]
    out = np.zeros(L)
    out[: len(x)] = x
    return out + wet * y


def sat(x: np.ndarray, drive: float) -> np.ndarray:
    return np.tanh(drive * x) / np.tanh(drive)


def buf(dur: float) -> np.ndarray:
    return np.zeros(ns(dur))


# ----------------------------------------------------------------- finishing
def finish_shot(x: np.ndarray, peak_db: float, fo: float = 0.01, fi: float = 0.001, maxdur: float | None = None) -> np.ndarray:
    x = np.asarray(x, dtype=np.float64).copy()
    pk = float(np.max(np.abs(x)))
    lead = np.where(np.abs(x) > 1e-4 * pk)[0]
    tail = np.where(np.abs(x) > 1.5e-3 * pk)[0]
    x = x[lead[0] : tail[-1] + 1].copy()
    if maxdur is not None and len(x) > ns(maxdur):
        x = x[: ns(maxdur)].copy()
    a = max(2, ns(fi))
    x[:a] *= np.arange(a) / a
    b = max(2, ns(fo))
    x[-b:] *= np.linspace(1.0, 0.0, b)
    x *= 10.0 ** (peak_db / 20.0) / float(np.max(np.abs(x)))
    return x


def finish_loop(x: np.ndarray, mean_db: float, peak_cap_db: float = -3.0) -> np.ndarray:
    """No trimming or fades (the buffer is circular). Remove DC, set RMS, cap peak."""
    x = np.asarray(x, dtype=np.float64).copy()
    x -= x.mean(axis=0)
    x *= 10.0 ** (mean_db / 20.0) / max(rms(x), 1e-12)
    pk = float(np.max(np.abs(x)))
    cap = 10.0 ** (peak_cap_db / 20.0)
    if pk > cap:
        x *= cap / pk
    return x


def write_wav(path: Path, x: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    x = np.asarray(x)
    ch = 1 if x.ndim == 1 else x.shape[1]
    pcm = np.clip(np.round(x * 32767.0), -32768, 32767).astype(np.int16)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(ch)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def encode_ogg(wav: Path, ogg: Path, q: int = 4) -> None:
    ogg.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", str(wav), "-c:a", "libvorbis", "-q:a", str(q), "-map_metadata", "-1",
         "-fflags", "+bitexact", "-flags:a", "+bitexact", str(ogg)],
        check=True,
    )


# ----------------------------------------------------------------- registry
REG: dict[str, dict] = {}


def reg(key: str, folder: str, *, loop: bool = False, peak: float = -3.0, mean: float | None = None, fo: float = 0.01, maxdur: float | None = None,
        vol: float = 0.8, trigger: str = "", detune: str = "none", note: str = ""):
    def deco(fn):
        REG[key] = dict(fn=fn, folder=folder, loop=loop, peak=peak, mean=mean, fo=fo, maxdur=maxdur, vol=vol, trigger=trigger,
                        detune=detune, note=note)
        return fn

    return deco


# ================================================================= TIER 1: ambience
def gust(n: int, T: float, rng: np.random.Generator, cycles=(1, 2, 3), depth: float = 0.5) -> np.ndarray:
    t = np.arange(n) / SR
    g = np.zeros(n)
    for c in cycles:
        g += rng.uniform(0.5, 1.0) / c * np.sin(2 * np.pi * c * t / T + rng.uniform(0, 2 * np.pi))
    g /= np.max(np.abs(g))
    return 1.0 - depth + depth * (0.5 + 0.5 * g)


def ptone(f: float, T: float, n: int, p0: float = 0.0, harmonics: tuple[float, ...] = (1.0,)) -> np.ndarray:
    """Periodic oscillator: frequency quantised to whole cycles per loop."""
    fq = round(f * T) / T
    t = np.arange(n) / SR
    out = np.zeros(n)
    for k, w in enumerate(harmonics, 1):
        out += w * np.sin(2 * np.pi * fq * k * t + p0 * k)
    return out


def lfo(n: int, T: float, cyc: int, p0: float = 0.0) -> np.ndarray:
    return np.sin(2 * np.pi * cyc * np.arange(n) / SR / T + p0)


@reg("amb_island", "1_ambience", loop=True, mean=-31.0, vol=1.0,
     trigger="Islands mode, any non-home island (start on load, crossfade out when entering the home island)",
     detune="none (use gain only)", note="stereo, 16 s")
def b_amb_island(rng):
    T = 16.0
    n = int(T * SR)
    chans = []
    for _ in range(2):
        r = np.random.default_rng(int(rng.integers(1 << 31)))
        w1 = nz(n, 140, 700, r, 4) * gust(n, T, r, (1, 2, 3), 0.6)
        w2 = nz(n, 600, 2200, r, 4) * gust(n, T, r, (2, 3, 5), 0.7) * 0.30
        rum = nz(n, 25, 110, r, 4) * gust(n, T, r, (1, 2), 0.5) * 0.45
        chans.append(w1 + w2 + rum)
    drone = 0.34 * ptone(55.0, T, n, 0.3, (1.0, 0.25)) * (0.75 + 0.25 * lfo(n, T, 3))
    drone += 0.22 * ptone(82.41, T, n, 1.1) * (0.7 + 0.3 * lfo(n, T, 2, 0.6))
    out = np.stack([chans[0] + drone, chans[1] + drone], axis=1)
    # sparse glassy whispers (tonal, not noisy), spread L/R, wrapped
    for f, t0, pan, a in [(nf("E6"), 2.0, 0.2, 0.10), (nf("A5"), 6.2, 0.8, 0.12), (nf("C#6"), 9.6, 0.35, 0.09),
                          (nf("F#6"), 13.0, 0.7, 0.07)]:
        d = ns(2.8)
        tt = tarr(d)
        w = np.sin(2 * np.pi * f * tt) * np.hanning(d) ** 2 * a * (1 + 0.15 * np.sin(2 * np.pi * 5 * tt))
        for c in range(2):
            wplace(out[:, c], w, t0, (1 - pan) if c == 0 else pan)
    return out


@reg("amb_home", "1_ambience", loop=True, mean=-32.0, vol=1.0,
     trigger="Standing on / near the home island (crossfade with amb_island over ~1.5 s)",
     detune="none (use gain only)", note="stereo, 16 s")
def b_amb_home(rng):
    T = 16.0
    n = int(T * SR)
    out = np.zeros((n, 2))
    voices = [(nf("A2"), 0.55), (nf("E3"), 0.38), (nf("A3"), 0.30), (nf("C#4"), 0.18), (nf("B4"), 0.07)]
    for i, (f, a) in enumerate(voices):
        for side, det in ((0, -2.0 / T), (1, +2.0 / T)):
            fq = round((f + det) * T) / T
            t = np.arange(n) / SR
            env = 0.72 + 0.28 * np.sin(2 * np.pi * (1 + (i % 3)) * t / T + i * 1.3 + side)
            v = (np.sin(2 * np.pi * fq * t + i) + 0.22 * np.sin(2 * np.pi * 2 * fq * t + 0.5 * i)) * env * a
            out[:, side] += v * (0.8 if (i + side) % 2 else 1.0)
    for c in range(2):
        r = np.random.default_rng(int(rng.integers(1 << 31)))
        out[:, c] += nz(n, 220, 1100, r, 4) * gust(n, T, r, (1, 2), 0.4) * 0.16
    for f, t0, pan, a in [(nf("A4"), 1.0, 0.3, 0.16), (nf("E5"), 4.6, 0.7, 0.13), (nf("C#5"), 7.7, 0.45, 0.14),
                          (nf("F#4"), 10.3, 0.65, 0.12), (nf("A5"), 12.9, 0.35, 0.09), (nf("B4"), 14.6, 0.6, 0.10)]:
        g = glass(f, 3.6, a, tau=1.1)
        wplace(out[:, 0], g, t0, 1 - pan)
        wplace(out[:, 1], g, t0, pan)
    return out


def _pulse_grid(n, T, step, fn, rng_g=None):
    out = np.zeros(n)
    k = 0
    t0 = 0.0
    while t0 < T - 1e-9:
        wplace(out, fn(k), t0)
        t0 += step
        k += 1
    return out


@reg("amb_layer_1", "1_ambience", loop=True, mean=-34.0, vol=1.0,
     trigger="Difficulty tier 1 (islands ~1-9): fade in on top of amb_island; start all layers on the same ctx time",
     detune="none", note="mono, 12 s, 8 beats at 40 bpm")
def b_layer_1(rng):
    T = 12.0
    n = int(T * SR)

    def beat(k):
        b = buf(0.9)
        place(b, sine(95, 0.6, 1.0, 0.12, 0.004, f1=62), 0.0)
        place(b, sine(190, 0.3, 0.3, 0.06, 0.004, f1=124), 0.0)
        place(b, sine(105, 0.5, 0.5, 0.09, 0.004, f1=70), 0.28)
        return b

    pulse = _pulse_grid(n, T, 1.5, beat)
    pad = (0.5 * ptone(nf("A2"), T, n, 0.2, (1.0, 0.3)) + 0.32 * ptone(nf("E3"), T, n, 1.4, (1.0, 0.2))) * (0.7 + 0.3 * lfo(n, T, 2))
    out = 0.9 * pulse + 0.6 * pad
    for f, t0 in [(nf("A5"), 3.0), (nf("E5"), 9.0)]:
        wplace(out, glass(f, 2.4, 0.07, tau=0.8), t0)
    return out


@reg("amb_layer_2", "1_ambience", loop=True, mean=-32.0, vol=1.0,
     trigger="Difficulty tier 2 (islands ~10-24 or boss alive): fade in on top of layer_1",
     detune="none", note="mono, 12 s, 16 beats at 80 bpm")
def b_layer_2(rng):
    T = 12.0
    n = int(T * SR)
    r = np.random.default_rng(int(rng.integers(1 << 31)))

    def beat(k):
        b = buf(0.5)
        place(b, sine(125, 0.3, 0.9 if k % 2 == 0 else 0.55, 0.07, 0.003, f1=78), 0.0)
        place(b, sine(250, 0.15, 0.22, 0.04, 0.002, f1=160), 0.0)
        tick = nz(ns(0.08), 200, 900, r, 4) * adenv(ns(0.08), 0.002, 0.02) * 0.25
        place(b, tick, 0.0)
        return b

    pulse = _pulse_grid(n, T, 0.75, beat)
    drone = (0.5 * ptone(110.0, T, n, 0.0, (1.0, 0.3)) + 0.42 * ptone(116.54, T, n, 0.9, (1.0, 0.25))) * (0.7 + 0.3 * lfo(n, T, 4))
    drone += 0.25 * ptone(nf("E3"), T, n, 0.3)
    sw = np.zeros(n)
    half = n // 2
    s = nz(half, 500, 3200, r, 4) * (np.linspace(0, 1, half) ** 2.2)
    s *= np.concatenate([np.ones(half - ns(0.05)), np.linspace(1, 0, ns(0.05))])
    sw[:half] += s
    sw[half:] += s
    return 0.9 * pulse + 0.7 * drone + 0.35 * sw


@reg("amb_layer_3", "1_ambience", loop=True, mean=-30.0, vol=1.0,
     trigger="Difficulty tier 3 (islands 25+ or heavy waves): fade in on top of layers 1+2",
     detune="none", note="mono, 12 s, 32 steps at 160 bpm")
def b_layer_3(rng):
    T = 12.0
    n = int(T * SR)
    r = np.random.default_rng(int(rng.integers(1 << 31)))
    ost = [nf("A2"), nf("A2"), nf("E3"), nf("A2"), nf("C3"), nf("A2"), nf("E3"), 116.54]

    def step(k):
        b = buf(0.4)
        if k % 2 == 0:
            place(b, sine(118, 0.22, 1.0 if k % 8 == 0 else 0.75, 0.06, 0.002, f1=64), 0.0)
            place(b, sine(236, 0.1, 0.25, 0.03, 0.001, f1=130), 0.0)
        else:
            tk = nz(ns(0.05), 3500, 9000, r, 4) * adenv(ns(0.05), 0.001, 0.008) * 0.12
            place(b, tk, 0.0)
        place(b, pluck(ost[k % 8] * 2.0, 0.25, 0.28, 0.07), 0.0)
        return b

    pulse = _pulse_grid(n, T, 0.375, step)
    drone = sat(0.5 * ptone(55.0, T, n, 0.0, (1.0, 0.5, 0.33)) + 0.35 * ptone(77.78, T, n, 0.4, (1.0, 0.4)), 1.8) * (0.75 + 0.25 * lfo(n, T, 6))
    return 0.9 * pulse + 0.55 * drone


# ---------------------------------------------------------------- creature / bird calls
def chirp(f0: float, f1: float, f2: float, dur: float, amp: float = 1.0, vib: float = 0.0) -> np.ndarray:
    n = ns(dur)
    u = np.linspace(0, 1, n)
    f = np.where(u < 0.4, f0 + (f1 - f0) * (u / 0.4), f1 + (f2 - f1) * ((u - 0.4) / 0.6))
    f = f * (1 + vib * np.sin(2 * np.pi * 35 * np.arange(n) / SR))
    p = ph(f)
    return (np.sin(p) + 0.16 * np.sin(2 * p)) * np.sin(np.pi * u) ** 1.2 * amp


@reg("call_bird_1", "1_ambience", peak=-16.0, fo=0.04, vol=0.7,
     trigger="Random sparse scheduler on islands with grass (every 6-18 s, 0-1 call, skip during combat)",
     detune="+/-150 cents random per play; pan -0.7..0.7", note="three rising chirps")
def b_bird_1(rng):
    b = buf(0.45)
    for i, (a, bb, c) in enumerate([(2400, 3100, 2900), (2600, 3400, 3200), (2800, 3700, 3500)]):
        place(b, chirp(a, bb, c, 0.08, 1.0 - 0.1 * i), 0.11 * i)
    return verb(b, 0.35, 0.18, rng, 5000)


@reg("call_bird_2", "1_ambience", peak=-16.0, fo=0.04, vol=0.7,
     trigger="Random sparse scheduler (as call_bird_1); weight lower than bird_1",
     detune="+/-150 cents random per play", note="fast trill")
def b_bird_2(rng):
    b = buf(0.32)
    for i in range(7):
        f = 2900 if i % 2 == 0 else 3500
        place(b, chirp(f * 0.95, f, f * 0.98, 0.032, 1.0 - 0.06 * i), 0.04 * i)
    return verb(b, 0.3, 0.16, rng, 5000)


@reg("call_bird_3", "1_ambience", maxdur=0.7, peak=-16.0, fo=0.05, vol=0.7,
     trigger="Random sparse scheduler (as call_bird_1); good for home island",
     detune="+/-120 cents random per play", note="two-note whistle")
def b_bird_3(rng):
    b = buf(0.5)
    place(b, chirp(1900, 2450, 2300, 0.17, 1.0), 0.0)
    place(b, chirp(2150, 1750, 1500, 0.24, 0.9, vib=0.012), 0.2)
    return verb(b, 0.4, 0.2, rng, 4500)


@reg("call_creature_1", "1_ambience", maxdur=0.8, peak=-14.0, fo=0.06, vol=0.6,
     trigger="Random sparse scheduler on non-home islands at night/void edge (every 20-45 s)",
     detune="+/-100 cents random per play", note="soft two-hoot owl-like call")
def b_creature_1(rng):
    b = buf(0.75)
    for i, t0 in enumerate([0.0, 0.3]):
        h = harm(300 - 20 * i, 0.26, [1.0, 0.3, 0.08], 1.0 - 0.15 * i, tau=0.12, atk=0.03, f1=255 - 20 * i, tilt=2.0)
        place(b, h, t0)
    return verb(b, 0.5, 0.25, rng, 2500)


@reg("call_creature_2", "1_ambience", maxdur=1.4, peak=-14.0, fo=0.1, vol=0.55,
     trigger="Random sparse scheduler near the void edge / pits (every 30-60 s); keep away from boss fights",
     detune="-300..+100 cents random per play (lower = bigger creature)", note="slow void-whale glide")
def b_creature_2(rng):
    d = 1.2
    n = ns(d)
    u = np.linspace(0, 1, n)
    f = np.where(u < 0.45, 150 + 95 * (u / 0.45), 245 - 125 * (np.clip(u - 0.45, 0, None) / 0.55) ** 0.8)
    f = f * (1 + 0.015 * np.sin(2 * np.pi * 5 * np.arange(n) / SR) * u)
    p = ph(f)
    env = np.maximum(np.sin(np.pi * u) ** 2, 0.3 * np.exp(-u * 14))  # soft but immediate onset
    y = (np.sin(p) + 0.5 * np.sin(2 * p + 0.5) + 0.22 * np.sin(3 * p + 1.0)) * env
    return verb(y, 0.8, 0.35, rng, 2200)


# ================================================================= TIER 2: traversal
@reg("jump_island", "2_traversal", peak=-3.0, vol=0.72,
     trigger="Player jumps in ISLANDS mode (replaces/augments 'jump')", detune="+/-60 cents random; +100 on double/air jump")
def b_jump(rng):
    b = buf(0.24)
    place(b, sine(110, 0.05, 0.55, 0.02, 0.001, f1=70), 0.0)
    place(b, sine(nf("A3"), 0.22, 0.8, 0.09, 0.002, f1=nf("E4"), power=0.8), 0.0)
    place(b, sine(nf("A4"), 0.2, 0.22, 0.07, 0.004, f1=nf("E5"), power=0.8), 0.01)
    br = nz(ns(0.16), 800, 3200, rng, 4) * adenv(ns(0.16), 0.02, 0.05) * 0.22
    place(b, br, 0.0)
    return b


@reg("land_soft", "2_traversal", peak=-9.0, vol=0.8,
     trigger="Grounded after fall/jump < ~2.5 units", detune="+/-80 cents random")
def b_land_soft(rng):
    b = buf(0.16)
    place(b, sine(115, 0.15, 1.0, 0.05, 0.002, f1=58), 0.0)
    place(b, nz(ns(0.1), 200, 900, rng, 4) * adenv(ns(0.1), 0.001, 0.025) * 0.35, 0.0)
    return b


@reg("land_hard", "2_traversal", peak=-4.0, vol=0.85,
     trigger="Grounded after fall >= ~2.5 units or after a dash-drop", detune="+/-50 cents random; scale -200 for very long falls")
def b_land_hard(rng):
    b = buf(0.3)
    place(b, sat(sine(85, 0.28, 1.0, 0.1, 0.002, f1=36), 1.6), 0.0)
    place(b, sine(220, 0.1, 0.35, 0.03, 0.001, f1=150), 0.0)
    place(b, nz(ns(0.12), 200, 1800, rng, 4) * adenv(ns(0.12), 0.001, 0.03) * 0.5, 0.0)
    return b


def _step_stone(rng, f_tock, f_ring, k):
    b = buf(0.1)
    place(b, sine(f_tock, 0.09, 1.0, 0.022, 0.001, f1=f_tock * 0.5), 0.0)
    place(b, nz(ns(0.03), 1800, 5000, rng, 4) * adenv(ns(0.03), 0.0005, 0.006) * 0.45, 0.0)
    place(b, sine(f_ring, 0.08, 0.22, 0.02, 0.001), 0.0)
    return b


for _i, (_ft, _fr) in enumerate([(150, 820), (170, 900), (190, 760), (140, 980)], 1):
    def _mk(i=_i, ft=_ft, fr=_fr):
        @reg(f"step_stone_{i}", "2_traversal", peak=-13.0, fo=0.02, vol=0.7,
             trigger="Footfall on stone/ruin blocks (every ~0.28 s walking); cycle variants, never repeat same twice",
             detune="+/-100 cents random per step; -150 when running slower, +100 when sprinting")
        def f(rng):
            return _step_stone(rng, ft, fr, i)

    _mk()


def _step_grass(rng, lo, hi):
    n = ns(0.108)
    sw = nz(n, lo, hi, rng, 3.5) * adenv(n, 0.008, 0.03)
    th = nz(n, 120, 500, rng, 4) * adenv(n, 0.003, 0.025) * 0.5
    return sw * 0.8 + th


for _i, (_lo, _hi) in enumerate([(2500, 6500), (2200, 5500), (3000, 7500), (1900, 5000)], 1):
    def _mkg(i=_i, lo=_lo, hi=_hi):
        @reg(f"step_grass_{i}", "2_traversal", peak=-15.0, fo=0.025, vol=0.7,
             trigger="Footfall on grass/soft island tops (every ~0.28 s walking); cycle variants",
             detune="+/-120 cents random per step")
        def f(rng):
            return _step_grass(rng, lo, hi)

    _mkg()


@reg("pit_fall", "2_traversal", maxdur=0.9, peak=-6.0, fo=0.08, vol=0.8,
     trigger="handlePitFall() start (player y < ISLANDS_PIT_Y + margin), before respawn", detune="none")
def b_pit(rng):
    d = 0.95
    n = ns(d)
    env = adenv(n, 0.03, 0.34)
    w = sweep_noise(n, 3200, 260, rng, 1.6) * env * 0.55
    f = gl(520, 70, n, 0.7)
    vib = 1 + 0.01 * np.sin(2 * np.pi * 7 * tarr(n))
    s = np.sin(ph(f * vib)) * env * 0.8
    s2 = np.sin(ph(gl(780, 105, n, 0.7) * vib)) * env * 0.25
    return w + s + s2


# ================================================================= TIER 3: shrine / UI / recall
@reg("shrine_bank", "3_loop_ui", maxdur=0.75, peak=-3.0, fo=0.1, vol=0.75,
     trigger="useShrine(): carriedXp > 0 banked (replaces shield_up +300c)",
     detune="+0 default; optionally +200 / +400 for larger banks (0, +200, +400 stay in A pentatonic)")
def b_bank(rng):
    b = buf(0.8)
    place(b, glass(nf("A5"), 0.8, 0.9, 0.3), 0.0)
    place(b, glass(nf("E6"), 0.7, 0.55, 0.26), 0.09)
    place(b, glass(nf("C#6"), 0.7, 0.4, 0.24), 0.18)
    place(b, sine(nf("A3"), 0.7, 0.35, 0.2, 0.02), 0.0)
    return verb(b, 0.5, 0.3, rng, 4000)


@reg("upgrade_buy", "3_loop_ui", maxdur=0.85, peak=-2.0, fo=0.1, vol=0.8,
     trigger="buyIslandUpgrade() success (replaces shield_up +600c)",
     detune="+0; optionally +0/+200/+400/+700 by track tier (charge/cooldown/distance/maxHp) - all stay in A pentatonic")
def b_upgrade(rng):
    b = buf(0.95)
    for i, nm in enumerate(["A4", "C#5", "E5", "A5"]):
        place(b, pluck(nf(nm), 0.3, 0.7, 0.1), 0.065 * i)
    for nm, a in [("A5", 0.7), ("C#6", 0.5), ("E6", 0.4)]:
        place(b, glass(nf(nm), 0.7, a, 0.28), 0.27)
    place(b, harm(nf("A2"), 0.7, [1, 0.3], 0.3, tau=0.25, atk=0.02), 0.2)
    return verb(b, 0.55, 0.3, rng, 4200)


@reg("menu_move", "3_loop_ui", peak=-9.0, fo=0.012, vol=0.6,
     trigger="Shrine menu focus move (stick/D-pad); PadMenu focus change",
     detune="+/-40 cents random; or -100/+100 for up/down direction")
def b_menu_move(rng):
    b = buf(0.08)
    place(b, pluck(nf("E5"), 0.075, 1.0, 0.03), 0.0)
    place(b, sine(nf("E6"), 0.06, 0.25, 0.015, 0.001), 0.0)
    return b


@reg("menu_confirm", "3_loop_ui", peak=-6.0, fo=0.04, vol=0.7,
     trigger="Shrine menu A/confirm, title menu confirm (islands flavour of ui_click)",
     detune="none or +200 for confirm-on-last-item")
def b_menu_confirm(rng):
    b = buf(0.28)
    place(b, pluck(nf("E5"), 0.18, 0.85, 0.05), 0.0)
    place(b, glass(nf("A5"), 0.26, 0.8, 0.09), 0.06)
    return b


@reg("recall_channel", "3_loop_ui", loop=True, mean=-24.0, peak=-5.0, vol=0.8,
     trigger="LB / R held (recallHeld > 0) away from home: start loop, ramp gain 0->1 over 2.0 s",
     detune="Drive source.playbackRate or detune from 0 -> +300 cents over the 2.0 s hold for extra rise",
     note="mono, 2 s Shepard rising glissando (one octave per loop)")
def b_recall_channel(rng):
    T = 2.0
    n = int(T * SR)
    m = 159
    f0 = m * np.log(2.0) / T  # f0*T/ln2 is an integer so phase is exactly periodic after each octave
    t = np.arange(n) / SR
    out = np.zeros(n)
    K = 9
    for k in range(K):
        fk = f0 * 2 ** k * 2 ** (t / T)
        phase = 2 * np.pi * f0 * 2 ** k * T / np.log(2.0) * (2 ** (t / T) - 1.0)
        lg = np.log2(fk / 330.0)
        w = np.exp(-0.5 * (lg / 1.5) ** 2)
        w = np.where(fk < 0.45 * SR, w, 0.0)
        out += w * (np.sin(phase) + 0.2 * np.sin(2 * phase))
    out *= 0.8 + 0.2 * np.sin(2 * np.pi * 8 * t / T)
    return out


@reg("recall_teleport", "3_loop_ui", maxdur=1.3, peak=-2.0, fo=0.15, vol=0.9,
     trigger="recallHome() fires (2 s hold complete): stop recall_channel, play, then respawn",
     detune="none")
def b_recall_tp(rng):
    b = buf(1.5)
    n = ns(0.5)
    u = np.linspace(0, 1, n)
    sw = np.sin(ph(gl(200, 1700, n, 1.3))) * u ** 1.5
    sw += 0.4 * np.sin(ph(gl(300, 2550, n, 1.3))) * u ** 1.5
    nse = sweep_noise(n, 400, 5000, rng, 1.5) * u ** 2 * 0.35
    place(b, (sw + nse) * 0.8, 0.0)
    place(b, harm(nf("A3"), 0.08, [1, 0.4], 0.6, tau=0.03), 0.0)
    place(b, sine(70, 0.2, 0.9, 0.06, 0.002, f1=45), 0.5)
    for nm, a, t0 in [("A5", 0.8, 0.52), ("E6", 0.5, 0.56), ("C#6", 0.45, 0.6), ("A4", 0.5, 0.52)]:
        place(b, glass(nf(nm), 0.9, a, 0.32), t0)
    return verb(b, 0.7, 0.3, rng, 4000)


@reg("recall_interrupt", "3_loop_ui", peak=-4.0, fo=0.04, vol=0.85,
     trigger="interruptRecall() (damage while channelling or release early): stop recall_channel immediately, play",
     detune="none")
def b_recall_int(rng):
    b = buf(0.42)
    place(b, sine(440, 0.35, 0.8, 0.12, 0.002, f1=190), 0.0)
    place(b, sine(466.2, 0.35, 0.7, 0.12, 0.002, f1=201), 0.0)
    place(b, nz(ns(0.08), 1800, 6000, rng, 4) * adenv(ns(0.08), 0.001, 0.02) * 0.25, 0.0)
    place(b, sine(95, 0.2, 0.8, 0.05, 0.002, f1=55), 0.16)
    return b


# ================================================================= TIER 4: exploration
@reg("chest_open", "4_exploration", maxdur=0.85, peak=-2.0, fo=0.1, vol=0.85,
     trigger="Secret cache / chest interacted", detune="none (cache reveal); +0/+200 for rarer caches")
def b_chest(rng):
    b = buf(1.0)
    place(b, sine(185, 0.12, 0.9, 0.035, 0.001, f1=118), 0.0)
    place(b, nz(ns(0.05), 600, 2500, rng, 4) * adenv(ns(0.05), 0.0005, 0.01) * 0.5, 0.0)
    place(b, sine(300, 0.1, 0.4, 0.03, 0.001, f1=220), 0.045)
    for i, nm in enumerate(["A5", "C#6", "E6", "A6"]):
        place(b, glass(nf(nm), 0.75, 0.6 - 0.08 * i, 0.26), 0.12 + 0.075 * i)
    return verb(b, 0.5, 0.28, rng, 4500)


@reg("crate_break", "4_exploration", peak=-2.0, fo=0.04, vol=0.8,
     trigger="Breakable crate destroyed", detune="+/-150 cents random per break")
def b_crate(rng):
    b = buf(0.32)
    place(b, nz(ns(0.14), 500, 5000, rng, 4) * adenv(ns(0.14), 0.0005, 0.035) * 0.8, 0.0)
    for f, t0, a in [(140, 0.0, 1.0), (190, 0.035, 0.6), (110, 0.075, 0.5)]:
        place(b, sine(f, 0.12, a, 0.03, 0.001, f1=f * 0.6), t0)
    for t0 in rng.uniform(0.02, 0.2, 9):
        place(b, nz(ns(0.012), 1500, 6000, rng, 4) * adenv(ns(0.012), 0.0003, 0.003) * 0.35, float(t0))
    return b


@reg("xp_pickup", "4_exploration", peak=-6.0, fo=0.04, vol=0.55,
     trigger="Each XP orb picked up / carriedXp increment",
     detune="Designed for detune: ladder 0, +200, +400, +700, +900 cents (A pentatonic) with consecutive pickups within 0.6 s; reset after 0.8 s idle; max +900")
def b_xp(rng):
    b = buf(0.22)
    place(b, pluck(nf("A5"), 0.18, 0.9, 0.05), 0.0)
    place(b, glass(nf("E6"), 0.2, 0.7, 0.07), 0.045)
    place(b, sine(nf("A6"), 0.08, 0.15, 0.02, 0.001), 0.02)
    return b


# ================================================================= TIER 5: boss
def swell_env(n: int, t_peak: float, tau_dec: float, power: float = 2.0) -> np.ndarray:
    t = tarr(n)
    up = np.minimum(t / t_peak, 1.0) ** power
    dn = np.exp(-np.maximum(t - t_peak, 0.0) / tau_dec)
    return up * dn


@reg("boss_arrive", "5_boss", maxdur=2.8, peak=-1.4, fo=0.3, vol=0.9,
     trigger="Boss island entered / boss spawned (HUD boss bar appears)", detune="none")
def b_boss_arrive(rng):
    d = 3.0
    b = buf(d + 0.2)
    n = ns(d)
    place(b, glass(nf("A3"), 2.0, 0.55, 0.7), 0.0)  # ink-drop toll gives an immediate onset
    ns_n = ns(1.3)
    u = np.linspace(0, 1, ns_n)
    place(b, nz(ns_n, 300, 2500, rng, 4) * u ** 3 * 0.45, 0.0)
    env = swell_env(n, 1.3, 0.9, 1.6)
    for f, a in [(55.0, 1.0), (77.78, 0.55), (110.0, 0.5), (164.8, 0.3)]:
        v = harm(f, d, [1, 0.5, 0.33, 0.2, 0.12], a, tau=100.0, atk=0.001, tilt=0.0)
        place(b, v * env * 0.45, 0.0)
    place(b, sat(sine(70, 0.9, 1.3, 0.28, 0.002, f1=34), 1.8), 1.3)
    place(b, nz(ns(0.2), 200, 3000, rng, 4) * adenv(ns(0.2), 0.0005, 0.03) * 0.6, 1.3)
    place(b, glass(nf("A4"), 1.6, 0.4, 0.6), 1.3)
    return verb(b, 1.0, 0.28, rng, 2800)


@reg("boss_shock_charge", "5_boss", peak=-3.0, fo=0.012, vol=0.85,
     trigger="Boss starts shockwave windup (~1.0 s before impact); cut off by boss_shock_impact",
     detune="none; stretch via playbackRate if windup time differs (1.0 = 1.15 s)")
def b_shock_charge(rng):
    d = 1.15
    n = ns(d)
    u = np.linspace(0, 1, n)
    env = 0.10 + 0.9 * u ** 1.6
    p = ph(gl(55, 220, n, 1.0))
    saw = sum(np.sin(k * p) / k for k in range(1, 7)) * 0.5
    hi = np.sin(ph(gl(440, 1760, n, 1.2))) * 0.28
    pulse_f = 4 + 20 * u ** 1.4
    am = 0.65 + 0.35 * np.sin(np.cumsum(2 * np.pi * pulse_f / SR))
    x = (saw + hi) * env * am
    x += nz(n, 300, 3500, rng, 4) * (u ** 2.5) * 0.25
    x[:ns(0.012)] += 0.45 * np.sin(2 * np.pi * 180 * tarr(ns(0.012))) * np.exp(-tarr(ns(0.012)) / 0.004)
    return x


@reg("boss_shock_impact", "5_boss", maxdur=0.9, peak=-1.4, fo=0.12, vol=0.95,
     trigger="Shockwave ring expands (impact frame); also on boss slam attacks", detune="none; -200 for bigger variants")
def b_shock_impact(rng):
    d = 0.9
    b = buf(d)
    place(b, sat(sine(52, d, 1.4, 0.26, 0.001, f1=28), 2.2), 0.0)
    place(b, sat(sine(98, 0.4, 0.9, 0.1, 0.001, f1=60), 2.0), 0.0)
    place(b, sat(sine(190, 0.3, 0.7, 0.07, 0.001, f1=100), 1.8), 0.0)
    place(b, nz(ns(0.5), 40, 260, rng, 3) * adenv(ns(0.5), 0.001, 0.14) * 0.9, 0.0)
    place(b, nz(ns(0.05), 300, 3500, rng, 4) * adenv(ns(0.05), 0.0004, 0.008) * 0.9, 0.0)
    place(b, harm(110, 0.6, [1, 0.5, 0.25], 0.35, tau=0.25, atk=0.002), 0.0)
    return verb(b, 0.6, 0.2, rng, 1800)


@reg("boss_defeat", "5_boss", maxdur=3.0, peak=-1.4, fo=0.3, vol=0.9,
     trigger="onBossDefeated() start (enemy.isBoss killed); play before new_home",
     detune="none")
def b_boss_defeat(rng):
    b = buf(3.2)
    place(b, sat(sine(80, 0.7, 1.0, 0.2, 0.001, f1=40), 1.6), 0.0)
    place(b, nz(ns(0.15), 200, 3000, rng, 4) * adenv(ns(0.15), 0.0005, 0.03) * 0.5, 0.0)
    place(b, harm(220, 1.2, [1, 0.45, 0.2], 0.45, tau=0.5, atk=0.01, f1=110, tilt=1.2), 0.05)
    for i, nm in enumerate(["A5", "F#5", "E5", "C#5", "A4"]):
        place(b, glass(nf(nm), 1.4, 0.55 - 0.05 * i, 0.5), 0.35 + 0.13 * i)
    n = ns(2.2)
    for f, a in [(nf("A2"), 0.5), (nf("E3"), 0.4), (nf("A3"), 0.35), (nf("C#4"), 0.25)]:
        v = (np.sin(2 * np.pi * f * tarr(n)) + 0.25 * np.sin(4 * np.pi * f * tarr(n))) * a * winenv(n, 0.6, 1.2)
        place(b, v * 0.7, 0.9)
    return verb(b, 1.4, 0.35, rng, 3500)


@reg("new_home", "5_boss", maxdur=3.0, peak=-1.4, fo=0.35, vol=0.95,
     trigger="onBossDefeated() after boss_defeat tail (~1.2 s later) when homeIndex/homeTier updates; banner 'NEW HOME'",
     detune="none")
def b_new_home(rng):
    b = buf(3.8)

    def pad(freqs, t0, dur, atk, rel, amp):
        n = ns(dur)
        tt = tarr(n)
        for f, a in freqs:
            for det in (0.9985, 1.0015):
                v = np.sin(2 * np.pi * f * det * tt) + 0.28 * np.sin(4 * np.pi * f * det * tt + 0.7)
                place(b, v * winenv(n, atk, rel) * a * amp, t0)

    place(b, glass(nf("A4"), 1.6, 0.6, 0.6), 0.0)  # bell strike: crisp onset
    pad([(nf("A2"), 0.7), (nf("E3"), 0.5), (nf("B3"), 0.4), (nf("D4"), 0.35)], 0.0, 1.5, 0.5, 0.5, 0.45)  # sus
    pad([(nf("A2"), 0.8), (nf("E3"), 0.55), (nf("A3"), 0.5), (nf("C#4"), 0.4), (nf("E4"), 0.3), (nf("B4"), 0.18)],
        1.05, 2.4, 0.6, 1.3, 0.5)  # resolve to A add9
    place(b, glass(nf("A5"), 2.2, 0.55, 0.8), 1.1)
    for i, nm in enumerate(["A4", "C#5", "E5", "A5", "C#6", "E6"]):
        place(b, glass(nf(nm), 1.2, 0.30 + 0.01 * i, 0.4), 1.25 + 0.09 * i)
    return verb(b, 1.3, 0.35, rng, 3800)


@reg("portal_hum", "5_boss", loop=True, mean=-24.0, peak=-5.0, vol=0.7,
     trigger="Portal open (after 3rd boss; hook currently TODO(portal)); distance-attenuate gain 1 -> 0 over ~14 units",
     detune="none; optional playbackRate 0.97-1.03 slow drift for life",
     note="mono, 6 s")
def b_portal(rng):
    T = 6.0
    n = int(T * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for k, a in [(1, 1.0), (2, 0.55), (3, 0.35), (4, 0.22), (6, 0.1)]:
        base = round(110 * k * T) / T
        for det, ph0 in ((0.0, 0.0), (3.0 / T, 1.7)):
            out += a * 0.6 * np.sin(2 * np.pi * (base + det) * t + ph0 * k)
    out *= 0.75 + 0.25 * lfo(n, T, 2)
    r = np.random.default_rng(int(rng.integers(1 << 31)))
    out += 0.12 * nz(n, 700, 1500, r, 4) * (0.6 + 0.4 * lfo(n, T, 1, 0.5))
    shimmer = np.sin(2 * np.pi * round(nf("E5") * T) / T * t) * (0.5 + 0.5 * lfo(n, T, 12)) * 0.12
    return out + shimmer


# ----------------------------------------------------------------- build
def render_all(only: list[str] | None = None) -> dict:
    TMP.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for key, m in REG.items():
        if only and key not in only:
            continue
        rng = np.random.default_rng(zlib.crc32(key.encode()))
        x = m["fn"](rng)
        folder = OUT / m["folder"]
        if m["loop"]:
            x = finish_loop(x, m["mean"], m["peak"])
            wav = TMP / f"{key}.wav"
            write_wav(wav, x)
            encode_ogg(wav, folder / f"{key}.ogg", 4)
            rel = f"{m['folder']}/{key}.ogg"
        else:
            x = finish_shot(x, m["peak"], m["fo"], maxdur=m["maxdur"])
            write_wav(folder / f"{key}.wav", x)
            rel = f"{m['folder']}/{key}.wav"
        manifest[key] = rel
        print(f"  {key:20s} -> {rel}  ({len(x)/SR:.3f}s)")
    return manifest


if __name__ == "__main__":
    only = sys.argv[1:] or None
    print(f"rendering islands audio into {OUT}")
    render_all(only)
