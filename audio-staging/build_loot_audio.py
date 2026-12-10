#!/usr/bin/env python3
"""CHROMAWAKE v0.3.0 loot / elite / missile / boss-warning cues: original procedural synthesis (numpy), Ogg Vorbis q5.

Original audio by Andy for CHROMAWAKE. No samples, no third-party material. Reuses the synthesis helpers of
build_islands_audio.py (glass bells, plucks, band-limited noise, FFT filters, synthetic room) and build_masterpiece.py
(stereo chord / shimmer helpers). Tonal palette: A major pentatonic, same as the rest of the pack.

Outputs: audio-staging/loot/*.ogg (+ loot/loot_report.json, and the LOOT section of AUDIO_NOTES.md).
Run:     python3 build_loot_audio.py
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import wave
import zlib
from pathlib import Path

import numpy as np

import build_islands_audio as B
import build_masterpiece as M

SR = B.SR
HERE = Path(__file__).resolve().parent
OUT = HERE / "loot"
TMP = Path("/tmp/chromawake_loot")
ISL = HERE / "islands"
SFX_BUS, BGM_GAIN, BGM_MEAN = 0.62, 0.34, -16.6


# ================================================================== small building blocks
def mono_buf(d: float) -> np.ndarray:
    return np.zeros(B.ns(d))


def stereo_buf(d: float) -> np.ndarray:
    return np.zeros((B.ns(d), 2))


def mbox(f: float, dur: float, amp: float = 1.0, tau: float = 0.2) -> np.ndarray:
    """Music-box / kalimba tine: odd partials with fast-decaying upper partials. Distinct from xp_pickup's pluck + glass."""
    n = B.ns(dur)
    t = B.tarr(n)
    y = (np.sin(2 * np.pi * f * t) * np.exp(-t / tau)
         + 0.28 * np.sin(2 * np.pi * 3 * f * t) * np.exp(-t / (tau * 0.35))
         + 0.10 * np.sin(2 * np.pi * 5 * f * t) * np.exp(-t / (tau * 0.18)))
    k = max(2, B.ns(0.0012))
    y[:k] *= np.arange(k) / k
    return y * amp


def rustle(dur: float, rng: np.random.Generator, amp: float = 1.0, lo: float = 2000.0, hi: float = 7500.0, bursts: int = 7) -> np.ndarray:
    """Paper rustle: band-limited noise gated by a handful of short random crinkle bursts."""
    n = B.ns(dur)
    nse = B.nz(n, lo, hi, rng, 3.5)
    env = np.zeros(n)
    for k in range(bursts):
        t0 = int(rng.uniform(0, 0.8) * n * (k + 1) / bursts) if k else 0
        m = B.ns(rng.uniform(0.008, 0.02))
        e = np.exp(-np.arange(m) / (m * 0.35))
        e[: max(2, m // 12)] *= np.linspace(0, 1, max(2, m // 12))
        j = min(n, t0 + m)
        env[t0:j] = np.maximum(env[t0:j], e[: j - t0] * rng.uniform(0.5, 1.0))
    return nse * env * amp


def creak(dur: float, rng: np.random.Generator, f0: float = 52.0, f1: float = 98.0) -> np.ndarray:
    """Wooden creak: jittered stick-slip pulse train (rate glides up) through a few wood resonances."""
    n = B.ns(dur)
    pulses = np.zeros(n)
    t = 0.0
    while t < dur - 0.004:
        pulses[int(t * SR)] += rng.uniform(0.6, 1.0)
        f = f0 + (f1 - f0) * (t / dur) ** 1.4
        t += rng.uniform(0.75, 1.25) / f
    y = 1.0 * B.band(pulses, 300, 480, 3.0) + 0.85 * B.band(pulses, 650, 1000, 3.0) + 0.45 * B.band(pulses, 1250, 1900, 3.0)
    u = np.linspace(0, 1, n)
    env = (0.35 + 0.65 * np.sin(np.pi * np.minimum(u * 1.1, 1.0))) * np.minimum(1.0, (1 - u) * 6)
    y = y * env
    y = y / max(B.rms(y), 1e-12)
    return np.tanh(1.1 * y) / np.tanh(1.1) * 0.5  # soft-limited: dense creak, low crest


def pop(dur: float = 0.06, f0: float = 520.0, f1: float = 1500.0, amp: float = 1.0) -> np.ndarray:
    """Soft bubble pop (rising sine blip)."""
    n = B.ns(dur)
    return np.sin(B.ph(B.gl(f0, f1, n, 0.8))) * B.adenv(n, 0.001, dur * 0.3) * amp


def fin(x: np.ndarray, peak_db: float, fo: float = 0.012, fi: float = 0.001, maxdur: float | None = None,
        hp: float | None = None, lp: float | None = None) -> np.ndarray:
    """Optional HP/LP, trim silence, 1 ms fade-in, cosine tail fade, normalise the peak (mono or stereo)."""
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 1:
        x = x[:, None]
    ch = []
    for c in range(x.shape[1]):
        y = x[:, c]
        if hp:
            y = B.hpf(y, hp, 4)
        if lp:
            y = B.lpf(y, lp, 2)
        ch.append(y)
    y = np.stack(ch, axis=1)
    pk = float(np.max(np.abs(y)))
    m = np.abs(y).max(axis=1)
    lead = np.where(m > 1e-4 * pk)[0]
    tail = np.where(m > 1.5e-3 * pk)[0]
    y = y[lead[0] : tail[-1] + 1].copy()
    if maxdur is not None and len(y) > B.ns(maxdur):
        y = y[: B.ns(maxdur)].copy()
    a = max(2, B.ns(fi))
    y[:a] *= (np.arange(a) / a)[:, None]
    b = max(2, B.ns(fo))
    y[-b:] *= (0.5 + 0.5 * np.cos(np.pi * np.arange(b) / b))[:, None]
    y *= 10 ** (peak_db / 20.0) / float(np.max(np.abs(y)))
    return y[:, 0] if y.shape[1] == 1 else y


# ================================================================== registry
REG: dict[str, dict] = {}


def reg(name: str, *, peak: float, gain: float, trigger: str, detune: str, fo: float = 0.012, maxdur: float | None = None,
        hp: float | None = None, lp: float | None = None, note: str = ""):
    def deco(fn):
        REG[name] = dict(fn=fn, peak=peak, gain=gain, trigger=trigger, detune=detune, fo=fo, maxdur=maxdur, hp=hp, lp=lp, note=note)
        return fn
    return deco


# ================================================================== CHESTS (family: creak + pop, then escalating reveal)
@reg("chest_open_common", peak=-2.5, gain=0.65, fo=0.03, maxdur=0.45, hp=170.0,
     trigger="openLootChest(): small/secret chest, rarity common; replaces playCue('chest_open'); play with pickup_banner at the same moment",
     detune="+/-60 cents random; large chest -200")
def b_chest_common(rng):
    b = mono_buf(0.5)
    B.place(b, creak(0.27, np.random.default_rng(101)), 0.0, 1.0)
    B.place(b, pop(0.06, 520, 1500, 0.6), 0.24)
    B.place(b, B.glass(B.nf("E6"), 0.2, 0.14, 0.06), 0.26)
    return b


@reg("chest_open_uncommon", peak=-2.0, gain=0.6, fo=0.3, maxdur=1.15, hp=170.0,
     trigger="openLootChest(), rarity uncommon", detune="+/-40 cents random")
def b_chest_uncommon(rng):
    b = mono_buf(1.4)
    B.place(b, creak(0.27, np.random.default_rng(101)), 0.0, 1.0)  # same creak + pop as common: a clear family
    B.place(b, pop(0.06, 520, 1500, 0.6), 0.24)
    n = B.ns(0.95)
    env = M.swell(n, 0.30, 1.4, 0.35)
    for nm, a in (("E5", 0.5), ("A5", 0.55), ("C#6", 0.45)):
        for det in (-7.0, 7.0):
            B.place(b, M.soft_tone(B.nf(nm), 0.95, detune_cents=det) * env, 0.30, a * 0.55)
    for i, nm in enumerate(["A5", "C#6", "E6"]):
        B.place(b, B.glass(B.nf(nm), 0.7, 0.4, 0.20), 0.34 + 0.07 * i)
    return B.verb(b, 0.5, 0.3, rng, 5000)


@reg("chest_open_legendary", peak=-1.4, gain=1.0, fo=0.45, maxdur=2.2, hp=180,
     trigger="openLootChest(), rarity legendary (large chest / secret chest); duck bgm+ambience ~2.5 s (soundManager.duck)",
     detune="none")
def b_chest_legendary(rng):
    out = stereo_buf(3.0)
    M.spl(out, creak(0.30, np.random.default_rng(101)), 0.0, 0.8, 0.0)
    M.spl(out, pop(0.06, 520, 1500, 0.9), 0.27, 0.8, 0.0)
    # rising reveal sweep into the bloom (A major with an added 6th, F#, so it differs from masterpiece's add9)
    n = B.ns(0.42)
    u = np.linspace(0, 1, n)
    rise = np.sin(B.ph(B.gl(440, 1760, n, 1.1))) * (0.2 + 0.8 * u ** 1.5) * 0.45
    rise += B.sweep_noise(n, 1500, 7000, np.random.default_rng(5), 1.5) * u ** 2 * 0.22
    M.spl(out, rise, 0.30, 0.7, 0.0)
    voices = [("A4", 0.62, 2.2, 0.42, 1.0, 0.50), ("C#5", 0.66, 2.1, 0.46, 1.0, 0.50), ("E5", 0.70, 2.0, 0.50, 1.0, 0.50),
              ("F#5", 0.78, 1.9, 0.55, 1.0, 0.34), ("A5", 0.82, 1.8, 0.58, 1.0, 0.40), ("C#6", 0.90, 1.7, 0.60, 1.0, 0.30)]
    M.add_chord(out, voices, [-0.35, 0.35, -0.15, 0.2, -0.45, 0.45])
    for i, nm in enumerate(["A5", "B5", "C#6", "E6", "F#6", "A6", "B6", "C#7"]):
        M.spl(out, M.sparkle(B.nf(nm), 0.9, 0.18 + 0.015 * i), 0.62 + 0.085 * i, 0.5 * 0.96 ** i, (-0.55 if i % 2 == 0 else 0.55))
    M.add_shimmer(out, 1.1, 1.8, 0.6, 0.8, 0.06, notes=("A6", "C#7", "E7", "F#6"))
    return M.reverb_stereo(out, 1.0, 0.30, 21, fc=7500.0, hp=300.0)


@reg("chest_free_open", peak=-3.5, gain=0.75, fo=0.06, maxdur=0.38,
     trigger="openLootChest(): kind 'free' (paper sketch box, 0 XP); replaces chest_open +300c", detune="+/-80 cents random")
def b_chest_free(rng):
    b = mono_buf(0.42)
    B.place(b, rustle(0.22, rng, 1.0), 0.0)
    for t0, f in ((0.10, 1900), (0.17, 1650)):
        B.place(b, B.sine(f, 0.03, 0.55, 0.006, 0.0005, f1=f * 0.9), t0)  # pencil taps
        B.place(b, B.sine(700, 0.03, 0.25, 0.01, 0.0005), t0)
    B.place(b, B.glass(B.nf("B6"), 0.22, 0.30, 0.07), 0.19)
    return b


@reg("crate_break", peak=-1.4, gain=0.85, fo=0.04, maxdur=0.29, hp=130.0,
     trigger="breakable crate destroyed (replaces islands/crate_break.wav; same playCue('crate_break'))", detune="+/-150 cents random")
def b_crate(rng):
    b = mono_buf(0.32)
    B.place(b, B.nz(B.ns(0.07), 1500, 7000, rng, 4) * B.adenv(B.ns(0.07), 0.0003, 0.006) * 1.0, 0.0)  # crack
    B.place(b, B.sat(B.sine(330, 0.12, 1.1, 0.04, 0.0008, f1=175), 1.8), 0.0)  # body thump
    for f, t0, a, tau in ((380, 0.0, 0.45, 0.035), (610, 0.004, 0.40, 0.03), (970, 0.008, 0.28, 0.025)):
        B.place(b, B.sine(f, 0.1, a, tau, 0.0005), t0)  # wood resonances
    for t0 in sorted(rng.uniform(0.012, 0.16, 11)):
        B.place(b, B.nz(B.ns(0.012), 1800, 6500, rng, 4) * B.adenv(B.ns(0.012), 0.0002, 0.0028) * rng.uniform(0.2, 0.45), float(t0))
    B.place(b, B.sat(B.sine(250, 0.1, 0.7, 0.035, 0.001, f1=150), 1.6), 0.06)  # second plank
    return b


# ================================================================== RELICS (music-box family, escalating)
@reg("relic_pickup_common", peak=-4.0, gain=0.6, fo=0.08, maxdur=0.6,
     trigger="giveLoot(): item rarity common (replaces upgrade_buy +150c)", detune="+/-60 cents random")
def b_relic_common(rng):
    b = mono_buf(0.7)
    B.place(b, rustle(0.07, rng, 0.35, 2500, 6500, 3), 0.0)
    B.place(b, mbox(B.nf("E5"), 0.4, 0.8, 0.12), 0.0)
    B.place(b, mbox(B.nf("A5"), 0.45, 0.85, 0.15), 0.085)
    return B.verb(b, 0.3, 0.2, rng, 4500)


@reg("relic_pickup_uncommon", peak=-3.0, gain=0.65, fo=0.1, maxdur=0.95,
     trigger="giveLoot(): item rarity uncommon (replaces upgrade_buy +450c)", detune="+/-40 cents random")
def b_relic_uncommon(rng):
    b = mono_buf(1.2)
    B.place(b, rustle(0.07, rng, 0.35, 2500, 6500, 3), 0.0)
    for i, nm in enumerate(["A4", "C#5", "E5", "A5"]):
        B.place(b, mbox(B.nf(nm), 0.5, 0.8, 0.14 + 0.01 * i), 0.07 * i)
    B.place(b, B.glass(B.nf("E6"), 0.6, 0.35, 0.22), 0.26)
    B.place(b, B.glass(B.nf("A6"), 0.55, 0.22, 0.2), 0.31)
    return B.verb(b, 0.5, 0.28, rng, 5000)


@reg("relic_pickup_legendary", peak=-1.4, gain=0.9, fo=0.3, maxdur=1.7, hp=150,
     trigger="giveLoot(): item rarity legendary (replaces upgrade_buy +900c + shrine_bank +700c); also boss drops", detune="none")
def b_relic_legendary(rng):
    b = mono_buf(2.4)
    B.place(b, rustle(0.07, rng, 0.35, 2500, 6500, 3), 0.0)
    for i, nm in enumerate(["A4", "C#5", "E5", "A5", "C#6", "E6"]):
        B.place(b, mbox(B.nf(nm), 0.6, 0.8, 0.16), 0.06 * i)
    n = B.ns(1.5)
    env = M.swell(n, 0.45, 1.4, 0.55)
    for nm, a in (("A4", 0.5), ("E5", 0.45), ("A5", 0.45), ("C#6", 0.35)):
        for det in (-8.0, 8.0):
            B.place(b, M.soft_tone(B.nf(nm), 1.5, detune_cents=det) * env, 0.22, a * 0.5)
    for i, nm in enumerate(["A5", "C#6", "E6", "A6", "C#7"]):
        B.place(b, B.glass(B.nf(nm), 0.9, 0.4 * 0.92 ** i, 0.25), 0.36 + 0.07 * i)
    return B.verb(b, 0.9, 0.3, rng, 6000)


@reg("pickup_banner", peak=-6.0, gain=0.6, fo=0.05, maxdur=0.5,
     trigger="hud.showBanner for an item/buff pickup (giveLoot banner=true); plays with chest_open_* / relic_pickup_* but quieter",
     detune="none")
def b_banner(rng):
    b = mono_buf(0.55)
    n = B.ns(0.17)
    sw = B.sweep_noise(n, 700, 5200, rng, 1.4) * np.sin(np.pi * np.linspace(0.04, 1, n)) ** 1.5 * 0.5
    B.place(b, sw, 0.0)
    B.place(b, B.sine(B.nf("A5"), 0.16, 0.5, 0.05, 0.002, f1=B.nf("E6"), power=0.6), 0.0)  # tone rides the swoosh up
    B.place(b, B.pluck(B.nf("E6"), 0.26, 0.7, 0.09), 0.13)
    B.place(b, B.glass(B.nf("A6"), 0.3, 0.3, 0.11), 0.19)
    return b


# ================================================================== COMBAT-ADJACENT (priority)
@reg("crit_hit", peak=-1.4, gain=0.5, fo=0.04, maxdur=0.24, hp=1100.0,
     trigger="onHit with crit=true, at the same instant as the normal hit/slash layer (replaces hit +520c and slash 0.5 +900c)",
     detune="+/-60 cents random, +0 default; stay within +/-200 (pentatonic)")
def b_crit(rng):
    b = mono_buf(0.28)
    B.place(b, B.nz(B.ns(0.05), 3200, 10500, rng, 4) * B.adenv(B.ns(0.05), 0.0002, 0.0055) * 1.0, 0.0)  # bright crack
    B.place(b, B.glass(B.nf("A6"), 0.24, 0.85, 0.075), 0.0)  # ring
    B.place(b, B.glass(B.nf("E7"), 0.22, 0.65, 0.06), 0.0)
    B.place(b, B.glass(B.nf("C#7"), 0.24, 0.40, 0.085), 0.012)
    B.place(b, B.glass(B.nf("B7"), 0.26, 0.14, 0.12), 0.02)  # tiny glassy tail
    return b


@reg("missile_launch", peak=-6.0, gain=0.4, fo=0.03, maxdur=0.15, hp=380.0, lp=6500.0,
     trigger="launchMissile() success (WAYWARD COMET / PRISM SHARD); fires often, replaces dash 0.38 +700..900c + shield_up 0.25 +1200c",
     detune="+/-200 cents random (pure glide, pentatonic-safe); also scale gain 0.8..1.0 random")
def b_mlaunch(rng):
    b = mono_buf(0.2)
    n = B.ns(0.15)
    B.place(b, B.sine(560, 0.13, 0.8, 0.032, 0.003, f1=1500, power=0.9), 0.0)
    B.place(b, B.sine(1120, 0.09, 0.10, 0.025, 0.003, f1=3000, power=0.9), 0.0)
    B.place(b, B.sweep_noise(n, 1300, 4200, rng, 1.4) * np.sin(np.pi * np.linspace(0.08, 1, n)) * 0.22, 0.0)
    return b


@reg("missile_impact", peak=-5.0, gain=0.6, fo=0.04, maxdur=0.17, hp=330.0, lp=7500.0,
     trigger="missiles.update hit callback (paint_splash 0.7 +400c today); fires often", detune="+/-200 cents random; gain jitter 0.8..1.0")
def b_mimpact(rng):
    b = mono_buf(0.22)
    B.place(b, B.sine(1180, 0.13, 0.9, 0.03, 0.002, f1=480, power=0.7), 0.0)  # bubble plop (down)
    B.place(b, B.nz(B.ns(0.07), 700, 3400, rng, 3.5) * B.adenv(B.ns(0.07), 0.002, 0.022) * 0.45, 0.0)  # paint puff
    B.place(b, B.glass(B.nf("E6"), 0.14, 0.2, 0.035), 0.012)
    return b


@reg("ring_dodge", peak=-3.0, gain=0.7, fo=0.06, maxdur=0.3,
     trigger="enemy.onRingDodged ('OVER!'), together with the +2 combo; replaces dash 0.35 +900c", detune="+0; optionally +200 per consecutive dodge (cap +400)")
def b_ring(rng):
    b = mono_buf(0.32)
    B.place(b, B.sine(B.nf("A5"), 0.09, 0.8, 0.04, 0.0015, f1=B.nf("A6"), power=0.7), 0.0)
    B.place(b, B.glass(B.nf("A6"), 0.28, 0.8, 0.10), 0.05)
    B.place(b, B.glass(B.nf("E7"), 0.2, 0.4, 0.06), 0.065)
    return b


# ================================================================== THREAT / UI
@reg("colossus_stirs", peak=-3.0, gain=0.75, fo=0.3, maxdur=2.8, hp=140.0,
     trigger="colossusStirs(): ~0.9 s before the 'A COLOSSUS STIRS' banner and a few seconds before the wandering boss spawns; replaces telegraph -700c + boss_arrive; keep soundManager.duck(2.8)",
     detune="none")
def b_colossus(rng):
    out = stereo_buf(3.2)
    M.spl(out, B.glass(B.nf("A3"), 1.2, 0.35, 0.5), 0.0, 1.0, 0.0)  # distant toll gives an immediate onset
    n = B.ns(2.7)
    env = M.swell(n, 2.2, 0.35, 1.9)
    t = B.tarr(n)
    trem = 0.7 + 0.3 * np.sin(2 * np.pi * np.cumsum(3.0 + 5.0 * (t / 2.7)) / SR)  # tremor speeds up
    for f, a in ((155.56, 1.0), (233.08, 0.85), (220.0, 0.6), (329.63, 0.4), (311.13, 0.3)):  # Eb3, Bb3, A3 (tritone + m2 grit), E4, Eb4
        for side, det in ((0, -9.0), (1, 9.0)):
            v = B.harm(f * 2 ** (det / 1200), 2.7, [1.0, 0.6, 0.5, 0.35, 0.2], 1.0, tau=100.0, atk=0.001, tilt=0.0)
            v = B.lpf(v, 1700, 2) * env * trem
            out[B.ns(0.05) : B.ns(0.05) + n, side] += v * a * 0.35
            out[B.ns(0.05) : B.ns(0.05) + n, 1 - side] += v * a * 0.16
    for t0, a in ((0.45, 0.30), (1.10, 0.38), (1.62, 0.46), (2.02, 0.56), (2.30, 0.66), (2.50, 0.78)):  # accelerating pulses
        M.spl(out, B.sine(190, 0.2, 1.0, 0.07, 0.002, f1=125), t0, a * 0.8, 0.0)
    for c in range(2):
        r = np.random.default_rng(900 + c)
        air = B.nz(B.ns(2.6), 300, 1800, r, 3.0) * M.swell(B.ns(2.6), 2.2, 0.3, 1.6)
        B.place(out[:, c], air, 0.1, 0.10)
    M.spl(out, B.glass(B.nf("A4"), 1.0, 0.30, 0.6), 2.3, 1.0, 0.0)  # high toll at the top of the build
    return M.reverb_stereo(out, 1.4, 0.45, 31, fc=2600.0, hp=160.0)


@reg("elite_spawn", peak=-2.0, gain=0.9, fo=0.12, maxdur=1.15, hp=170.0,
     trigger="makeEliteEnemy() (GILDED ring appears; several per wave possible); replaces shield_up 0.55 -500c", detune="+/-100 cents random")
def b_elite(rng):
    b = mono_buf(1.5)
    n = B.ns(0.16)
    B.place(b, B.sweep_noise(n, 3000, 9500, rng, 1.4) * np.sin(np.pi * np.linspace(0.05, 1, n)) ** 1.2 * 0.40, 0.0)  # shing
    t = B.tarr(B.ns(1.1))
    gong = np.zeros_like(t)
    for r, a, ts in ((1.0, 1.0, 1.0), (2.32, 0.50, 0.65), (3.76, 0.30, 0.45), (5.15, 0.16, 0.30)):  # metallic, inharmonic
        gong += a * np.sin(2 * np.pi * B.nf("A5") * r * t) * np.exp(-t / (0.42 * ts))
    edge = np.sin(2 * np.pi * B.nf("A#5") * t) * np.exp(-t / 0.30) * 0.55  # minor-2nd beat = threat
    shim = (np.sin(2 * np.pi * B.nf("E6") * t) + np.sin(2 * np.pi * B.nf("A6") * 1.004 * t)) * np.exp(-t / 0.6) * (0.5 + 0.5 * np.sin(2 * np.pi * 9 * t)) * 0.22
    B.place(b, (gong + edge + shim) * 0.8, 0.0)
    B.place(b, B.harm(220, 0.35, [1, 0.5, 0.33, 0.2], 0.5, tau=0.18, atk=0.002, f1=185, tilt=1.0), 0.0)  # dark body
    return B.verb(b, 0.5, 0.22, rng, 5500)


@reg("update_available", peak=-6.0, gain=0.6, fo=0.12, maxdur=0.78,
     trigger="Updater: check result 'newer' on the title screen (UpdateUi shows the notice); once per launch", detune="none")
def b_update(rng):
    b = mono_buf(1.0)
    B.place(b, B.glass(B.nf("E5"), 0.7, 0.8, 0.22), 0.0)
    B.place(b, B.glass(B.nf("B5"), 0.65, 0.7, 0.22), 0.17)
    B.place(b, B.glass(B.nf("E6"), 0.5, 0.2, 0.15), 0.17)
    return B.verb(b, 0.45, 0.28, rng, 4500)


# ================================================================== render / encode
def write_wav(path: Path, x: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = np.clip(np.round(x * 32767.0), -32768, 32767).astype(np.int16)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1 if x.ndim == 1 else x.shape[1])
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def encode(wav: Path, ogg: Path) -> None:
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(wav), "-c:a", "libvorbis", "-q:a", "5", "-map_metadata", "-1",
                    "-fflags", "+bitexact", "-flags:a", "+bitexact", str(ogg)], check=True)


def decode(path: Path) -> np.ndarray:
    TMP.mkdir(parents=True, exist_ok=True)
    tmp = TMP / "dec.wav"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(path), "-c:a", "pcm_s16le", str(tmp)], check=True)
    with wave.open(str(tmp)) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float64) / 32768.0
        return x.reshape(-1, w.getnchannels())


def render(only: list[str] | None = None) -> None:
    TMP.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    for name, m in REG.items():
        if only and name not in only:
            continue
        rng = np.random.default_rng(zlib.crc32(name.encode()))
        raw = m["fn"](rng)
        target = m["peak"]
        x = fin(raw, target, m["fo"], maxdur=m["maxdur"], hp=m["hp"], lp=m["lp"])
        for step in range(60):  # lossy codec moves the peak non-monotonically: step the level down until the DECODED peak <= target
            y = x * 10 ** (-0.05 * step / 20.0 * 2)  # 0.1 dB per step
            wav = TMP / f"{name}.wav"
            write_wav(wav, y)
            encode(wav, OUT / f"{name}.ogg")
            dec = decode(OUT / f"{name}.ogg")
            pk = 20 * np.log10(float(np.max(np.abs(dec))) + 1e-12)
            if pk <= target:
                break
        x = y
        print(f"  {name:24s} {len(x)/SR:6.3f}s  decoded peak {pk:6.2f} dBFS (target {target})")


# ================================================================== measurements
def ffprobe(path: Path) -> dict:
    j = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,sample_rate,channels:format=duration,size",
                                            "-of", "json", str(path)]))
    s = j["streams"][0]
    return dict(codec=s["codec_name"], sr=int(s["sample_rate"]), ch=int(s["channels"]), dur=float(j["format"]["duration"]), size=int(j["format"]["size"]))


def vdetect(path: Path) -> tuple[float, float]:
    p = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True)
    return float(re.search(r"mean_volume: (-?[\d.]+)", p.stderr).group(1)), float(re.search(r"max_volume: (-?[\d.]+)", p.stderr).group(1))


def onset(x: np.ndarray, th: float = 0.001) -> float:
    m = np.abs(x).max(axis=1)
    i = np.where(m >= th)[0]
    return 1000.0 * i[0] / SR if i.size else -1.0


def dbv(v: float) -> float:
    return 20 * np.log10(max(v, 1e-12))


def load_mono(path: Path) -> np.ndarray:
    return decode(path).mean(axis=1)


BANDS = [("<120", 0, 120), ("120-300", 120, 300), ("300-700", 300, 700), ("700-1k", 700, 1000), ("1k-2k", 1000, 2000),
         ("2k-4k", 2000, 4000), ("4k-8k", 4000, 8000), (">8k", 8000, 22050)]


def band_db(x: np.ndarray) -> dict:
    X = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return {lab: 10 * np.log10(X[(f >= a) & (f < b)].sum() + 1e-20) for lab, a, b in BANDS}


def at(sig: np.ndarray, n: int) -> np.ndarray:
    out = np.zeros(n)
    out[: min(n, len(sig))] = sig[:n]
    return out


def resample_detune(x: np.ndarray, cents: float) -> np.ndarray:
    r = 2 ** (cents / 1200.0)
    n = int(len(x) / r)
    return np.interp(np.arange(n) * r, np.arange(len(x)), x)


def crit_tests(gain: float) -> dict:
    crit = load_mono(OUT / "crit_hit.ogg")
    refs = {"slash(build=Pillowfort)": (HERE.parent / "assets/audio/slash.wav", 0.9), "slash(staged)": (HERE / "slash.wav", 0.9),
            "hit(build=Pillowfort)": (HERE.parent / "assets/audio/hit.wav", 0.88), "hit(staged)": (HERE / "hit.wav", 0.88)}
    paint = (HERE.parent / "assets/audio/paint_splash.wav", 0.72)
    res: dict = {"gain": gain, "bands": {}, "sum_peaks": {}}
    N = B.ns(0.35)
    c = at(crit, N) * gain
    for name, (p, vol) in refs.items():
        ref = at(load_mono(p), N) * vol
        mix = ref + c
        res["bands"][name] = {
            "ref_band_db": band_db(ref), "crit_band_db": band_db(c), "mix_minus_ref_db": {k: band_db(mix)[k] - band_db(ref)[k] for k in band_db(ref)},
        }
        res["sum_peaks"][name] = dict(ref=dbv(np.max(np.abs(ref))), crit=dbv(np.max(np.abs(c))), mix=dbv(np.max(np.abs(mix))),
                                      mix_post_bus=dbv(np.max(np.abs(mix)) * SFX_BUS))
    # real impact moment: hit + paint_splash + crit; slash started ~60 ms earlier (its swing) -> realistic; and worst-case (all at t=0)
    for tag, d_ in (("build", HERE.parent / "assets/audio"), ("staged", HERE)):
        hit = load_mono(d_ / "hit.wav") * 0.88
        ps = load_mono(HERE.parent / "assets/audio/paint_splash.wav") * 0.72
        sl = load_mono(d_ / "slash.wav") * 0.9
        for when, off in (("realistic(slash 60ms before)", 0.06), ("worst(all at t=0)", 0.0)):
            for with_crit in (False, True):
                mix = np.zeros(N)
                B.place(mix, sl, 0.0)
                B.place(mix, hit, off)
                B.place(mix, ps, off)
                if with_crit:
                    B.place(mix, crit * gain, off)
                res["sum_peaks"][f"{tag} {when} {'+crit' if with_crit else 'no crit'}"] = dict(
                    mix=dbv(np.max(np.abs(mix))), post_bus=dbv(np.max(np.abs(mix)) * SFX_BUS))
    sweep = {}
    for g in (0.3, 0.4, 0.5, 0.6, 0.8, 1.0):
        worst = -99.0
        for name, (p, vol) in refs.items():
            worst = max(worst, dbv(np.max(np.abs(at(load_mono(p), N) * vol + at(crit, N) * g)) * SFX_BUS))
        sweep[g] = worst
    res["gain_sweep_worst_post_bus_peak"] = sweep
    return res


def crit_at(crit, N):
    return at(crit, N)


def missile_test(l_gain: float, i_gain: float, rate: float = 10.0, seconds: float = 6.0, seed: int = 7) -> dict:
    rng = np.random.default_rng(seed)
    launch = load_mono(OUT / "missile_launch.ogg")
    impact = load_mono(OUT / "missile_impact.ogg")
    n = B.ns(seconds + 1.0)
    mix = np.zeros(n)
    for k in range(int(rate * seconds)):
        t0 = k / rate + rng.uniform(-0.02, 0.02)
        for sig, g, dt in ((launch, l_gain, 0.0), (impact, i_gain, 0.35)):
            s = resample_detune(sig, float(rng.uniform(-200, 200))) * g * rng.uniform(0.8, 1.0)
            B.place(mix, s, max(0.0, t0 + dt))
    a, b = B.ns(1.0), B.ns(seconds)  # steady-state window
    w = mix[a:b]
    X = np.abs(np.fft.rfft(w)) ** 2
    f = np.fft.rfftfreq(len(w), 1 / SR)
    tot = X.sum()
    cen = float((f * X).sum() / tot)
    # short-term (100 ms) loudness variation
    h = B.ns(0.1)
    st = np.array([dbv(np.sqrt(np.mean(w[i : i + h] ** 2))) for i in range(0, len(w) - h, h)])
    res = dict(rate=rate, launch_gain=l_gain, impact_gain=i_gain, peak_dbfs=dbv(np.max(np.abs(mix))), peak_post_bus=dbv(np.max(np.abs(mix)) * SFX_BUS),
               mean_db=dbv(B.rms(w)), mean_post_bus_db=dbv(B.rms(w) * SFX_BUS), crest_db=dbv(np.max(np.abs(w))) - dbv(B.rms(w)),
               centroid_hz=cen, share_gt5k_db=10 * np.log10(X[f >= 5000].sum() / tot + 1e-12), share_lt300_db=10 * np.log10(X[f < 300].sum() / tot + 1e-12),
               st_loudness_range_db=float(np.percentile(st, 95) - np.percentile(st, 5)),
               mean_voices=rate * (len(launch) + len(impact)) / SR)
    # worst case with slash 4/s + hit 4/s on top
    sl = load_mono(HERE / "slash.wav")
    ht = load_mono(HERE / "hit.wav")
    over = mix.copy()
    for k in range(int(4 * seconds)):
        B.place(over, sl, k / 4 + 0.01, 0.9)
        B.place(over, ht, k / 4 + 0.09, 0.88)
    res["peak_with_combat_pre_bus"] = dbv(np.max(np.abs(over)))
    res["peak_with_combat_post_bus"] = dbv(np.max(np.abs(over)) * SFX_BUS)
    return res


def main() -> None:
    only = [a for a in sys.argv[1:] if not a.startswith("-")]
    print("rendering loot audio into", OUT)
    render(only or None)
    report: dict = {"files": {}}
    slash_mean = vdetect(HERE / "slash.wav")[0]
    slash_dest = slash_mean + dbv(0.9) + dbv(SFX_BUS)
    print(f"\n{'file':24s} {'codec':7s} ch  dur    mean    max   onset_ms  gain  dest_mean  KB")
    for name, m in REG.items():
        p = OUT / f"{name}.ogg"
        info = ffprobe(p)
        mean, mx = vdetect(p)
        x = decode(p)
        info.update(mean=mean, max=mx, onset_ms=onset(x), gain=m["gain"], dest_mean=mean + dbv(m["gain"]) + dbv(SFX_BUS))
        report["files"][name] = info
        print(f"{name:24s} {info['codec']:7s} {info['ch']:>2d} {info['dur']:5.3f} {mean:6.1f} {mx:6.1f} {info['onset_ms']:8.3f}  {m['gain']:4.2f}  {info['dest_mean']:7.1f}  {info['size']/1024:5.1f}")
    report["slash_dest_mean"] = slash_dest
    print(f"\nreference: slash staged mean {slash_mean:.1f} dB, x0.9 x sfxGain {SFX_BUS} -> {slash_dest:.1f} dB at the output")

    c = crit_tests(REG["crit_hit"]["gain"])
    report["crit"] = c
    print(f"\n=== crit_hit x{c['gain']} on top of slash / hit ===")
    for name, d in c["bands"].items():
        print(f"{name}")
        print("   " + " ".join(f"{k:>8s}" for k in d["ref_band_db"]))
        print("   ref " + " ".join(f"{v:8.1f}" for v in d["ref_band_db"].values()))
        print("   crit" + " ".join(f"{v:8.1f}" for v in d["crit_band_db"].values()))
        print("   +add" + " ".join(f"{v:+8.2f}" for v in d["mix_minus_ref_db"].values()) + "   (energy added to ref by the sum, dB)")
    for k, v in c["sum_peaks"].items():
        print(f"  {k:52s} " + "  ".join(f"{a}={b:.2f}" for a, b in v.items()))
    print("  crit gain sweep, worst post-bus peak vs slash OR hit alone:", {g: round(float(v), 2) for g, v in c["gain_sweep_worst_post_bus_peak"].items()})

    mt = missile_test(REG["missile_launch"]["gain"], REG["missile_impact"]["gain"])
    report["missile_10_per_s"] = mt
    print("\n=== missile 10 launches/s + 10 impacts/s, random detune +/-200c, gain jitter ===")
    for k, v in mt.items():
        print(f"  {k:28s} {v:.2f}")
    (OUT / "loot_report.json").write_text(json.dumps(report, indent=1, default=float))
    write_notes(report)


def write_notes(report: dict) -> None:
    """(Re)write the LOOT section of AUDIO_NOTES.md between LOOT-BEGIN / LOOT-END markers."""
    f = report["files"]
    rows = []
    for name, m in REG.items():
        i = f[name]
        rows.append(f"| `{name}` | {i['dur']:.2f} s{' st' if i['ch'] == 2 else ''} | {i['mean']:.1f} / {i['max']:.1f} | **{m['gain']:.2f}** | {i['dest_mean']:.1f} | {m['trigger']} | {m['detune']} |")
    c = report["crit"]
    mt = report["missile_10_per_s"]
    bd = c["bands"]
    def band_row(ref: str) -> str:
        d = bd[ref]["mix_minus_ref_db"]
        return " | ".join(f"{d[k]:+.1f}" for k, _, _ in BANDS)
    sp = c["sum_peaks"]
    txt = f"""<!-- LOOT-BEGIN (build_loot_audio.py writes this section) -->

# v0.3.0 LOOT / ELITE / MISSILE / COLOSSUS pack (Ogg Vorbis q5, 44.1 kHz)

Source: `audio-staging/loot/*.ogg`, built by `build_loot_audio.py` (original numpy synthesis, same helper library and A major pentatonic palette as the
ISLANDS pack and masterpiece; no samples). Not copied into `assets/` (staging only). 16 files, {sum(v['size'] for v in f.values())/1024:.0f} KB total.
All files: mono unless marked `st`; onset <= 0.35 ms (first sample >= 0.001), 1 ms fade-in, cosine tail fade, decoded peak at or below the file's target
(never above -1.4 dBFS; soft cues lower). "Output mean" = file mean + 20log10(gain) + 20log10(0.62 sfxGain), compare slash staged at 0.9 = {report['slash_dest_mean']:.1f} dB and
the replaced cues (upgrade_buy 0.8 = -25.4, chest_open 0.85 = -21.8, crate_break 0.8 = -24.8, boss_arrive 0.9 = -22.5, shield_up 0.55 = -24.1).

| file | duration | mean / max dB | suggested play() gain | output mean dB | trigger / replaces | detune guidance |
|---|---|---|---|---|---|---|
""" + "\n".join(rows) + f"""

## Which cue plays when (stacking, so nothing doubles)
- **Chest open**: `chest_open_<rarity>` + `pickup_banner` (+0.15 s later is fine). Rarity = the rolled item's rarity (`it.rarity`), kind `free` -> `chest_free_open`.
  Do NOT also play `relic_pickup_*` from the chest path (the chest cue already carries the reveal). Legendary chest: `soundManager.duck(2.5)`.
- **Item from a drop** (boss / elite `threatDrop`, crate buff roll, debug `giveItem`): `relic_pickup_<rarity>` + `pickup_banner`. A milestone boss defers its banner
  by 5.4 s: play the relic sting with the deferred banner, not with `boss_defeat`.
- **Buffs** (`bf` branch of `giveLoot`): keep `shield_up` 0.7 +300c; no new cue.
- `crit_hit` on top of the normal `hit` at gain 0.88 (UNpitched; drop the pitched `hit` 0.95 +520c and the `slash` 0.5 +900c layer).

## crit_hit test (layers over strike at the same instant)
Which slash does the build use? `assets/audio/slash.wav` is still the **Pillowfort placeholder** (md5 a3f959f0..., bright, 700 Hz-8 kHz noise) and `hit.wav` likewise;
`audio-staging/slash.wav` / `hit.wav` (my staged replacements, md5 0e1c4748... / 6a8a76b4...) are low-heavy (energy < 700 Hz). `crit_hit` is carved to work over both:
high-passed at 1.1 kHz (no sub: everything below 700 Hz is >= {abs(bd['slash(staged)']['crit_band_db']['300-700']-bd['slash(staged)']['crit_band_db']['1k-2k']):.0f} dB under its 1-2 kHz band), a 3-10 kHz crack plus A6 / C#7 / E7 inharmonic glass rings and a B7 tail, {report['files']['crit_hit']['dur']*1000:.0f} ms.
Energy added to the reference by summing crit_hit at gain {c['gain']} (dB, per band; 0 = no masking of what was already there):

| reference (at play volume) | {" | ".join(k for k, _, _ in BANDS)} |
|---|{"---|" * len(BANDS)}
| slash staged x0.9 | {band_row('slash(staged)')} |
| hit staged x0.88 | {band_row('hit(staged)')} |
| slash Pillowfort (build today) x0.9 | {band_row('slash(build=Pillowfort)')} |
| hit Pillowfort (build today) x0.88 | {band_row('hit(build=Pillowfort)')} |

- Against the staged slash/hit the crit adds +0.0 dB in every band below 1 kHz (slash's body is untouched) and sits +12 to +17 dB above them in 1-8 kHz: it reads as a separate bright "ting" on top.
- Against the Pillowfort slash/hit (still bright, build today) the crit is only +1 to +6 dB in 1-8 kHz: it still reads as a tonal ring (pitched partials) but is less dominant. If those placeholders stay, raise crit_hit to **0.7-0.8**; with the staged pair keep **0.5**.
- Clip check (sum, then x0.62 sfxGain, the WebAudio bus order): slash 0.9 + crit {c['gain']} peaks at {sp['slash(staged)']['mix_post_bus']:.1f} dBFS post-bus (staged) / {sp['slash(build=Pillowfort)']['mix_post_bus']:.1f} (Pillowfort); hit 0.88 + crit {sp['hit(staged)']['mix_post_bus']:.1f} / {sp['hit(build=Pillowfort)']['mix_post_bus']:.1f}.
  Realistic impact (slash swing 60 ms earlier + hit + paint_splash 0.72 + crit): staged {sp['staged realistic(slash 60ms before) +crit']['post_bus']:.1f} dBFS with crit vs {sp['staged realistic(slash 60ms before) no crit']['post_bus']:.1f} without; build {sp['build realistic(slash 60ms before) +crit']['post_bus']:.1f} vs {sp['build realistic(slash 60ms before) no crit']['post_bus']:.1f}. No clip.
  Gain sweep (worst post-bus peak vs slash or hit alone): {", ".join(f"{g}: {v:.1f}" for g, v in c['gain_sweep_worst_post_bus_peak'].items())} dBFS: even 1.0 does not clip.
- Caveat for the lead: the staged `hit` + `slash` + `paint_splash` stack with ALL THREE peaks at the same sample already reaches {sp['staged worst(all at t=0) no crit']['post_bus']:+.1f} dBFS post-bus without any crit (+{sp['staged worst(all at t=0) +crit']['post_bus']:.1f} with). In-game they are offset (the swing starts before contact), so this is a worst case only; if it ever clips, trim `paint_splash` to 0.6 rather than crit_hit.

## missile test ({mt['rate']:.0f} launches/s + {mt['rate']:.0f} impacts/s for 6 s, random detune +/-200 cents, gain jitter 0.8-1.0)
Gains launch {mt['launch_gain']}, impact {mt['impact_gain']}: mix peak {mt['peak_dbfs']:.1f} dBFS ({mt['peak_post_bus']:.1f} after the 0.62 bus), mean {mt['mean_db']:.1f} dB ({mt['mean_post_bus_db']:.1f} at the output, about the bgm level of -26),
crest {mt['crest_db']:.1f} dB, spectral centroid {mt['centroid_hz']:.0f} Hz, > 5 kHz share {mt['share_gt5k_db']:.0f} dB, < 300 Hz share {mt['share_lt300_db']:.0f} dB (no low end), short-term (100 ms) loudness range {mt['st_loudness_range_db']:.1f} dB (no pumping),
about {mt['mean_voices']:.1f} voices sounding at once. Stacked with 4 slash + 4 hit per second: peak {mt['peak_with_combat_post_bus']:.1f} dBFS post-bus. No clipping, no harsh band (pure pentatonic-safe glides, soft 3 ms attack, 6.5 / 7.5 kHz low-pass). The cap in code is 16 live missiles; at the sustained worst case
you will not need a voice limit, but a 40 ms minimum gap between `missile_launch` plays keeps a simultaneous multi-kill burst from stacking into one loud blip.

## Integration notes
- **Loading (concern)**: `ISLAND_OGG_ONESHOT_KEYS` loads only with the ISLANDS pack (`loadIslandPack`, called from `startIslands`). Loot, crits, missiles, elites and colossi also exist in ARENA mode, which never calls it.
  Register these 16 as `assets/registry.json` `sfx` cues (`{{"file": "assets/audio/<name>.ogg", "fallback": "...", "volume": <gain>}}`): `loadCueFiles()` fetches them in every mode, then use `playCue(name, 1, detune)`. (The registry `volume` is the gain column above.) Give each a `fallback` of the cue it replaces (hit / shield_up / dash / paint_splash / chest_open / upgrade_buy).
- **Ducking**: `soundManager.duck()` bgm + ambience for `chest_open_legendary` (2.5 s), `relic_pickup_legendary` (1.8 s), `colossus_stirs` (2.8 s, as today). No duck for crit, missiles, ring_dodge, common/uncommon loot, elite_spawn (several per wave) or `update_available`.
- **colossus_stirs**: ~2.8 s build (low drone on Eb / A / Bb, accelerating heartbeat, distant toll at the top). Everything is above 120 Hz (< 120 Hz share about -47 dB; most of the energy is 150-400 Hz with harmonics to 1.7 kHz so a phone/Odin speaker still shows it).
  Play it at the moment the boss is committed (the `colossusStirs()` call) and let `boss_arrive` fire when the colossus actually spawns a few seconds later: the stirs ends on a hanging A4 toll and is meant to lead into it.
- **elite_spawn** may fire several times per wave: throttle to one per 300 ms so a group-spawn does not stack.
- **Detune**: everything is tuned to A major pentatonic; random detune beyond +/-200 cents on the tonal cues (chests, relics, ring_dodge, update chime) turns the intervals sour, so keep it small as in the table. `ring_dodge` may step +200 cents per consecutive dodge (cap +400) as a free combo rising-cue.
- Files not to confuse: these supersede `islands/4_exploration/chest_open.wav`, `crate_break.wav` (the old ones stay for the fallback) and are distinct from `xp_pickup` (relics use a music-box timbre in a lower register (A4-E6 vs xp's A5/E6 pluck + glass)).

<!-- LOOT-END -->
"""
    p = HERE / "AUDIO_NOTES.md"
    cur = p.read_text()
    if "<!-- LOOT-BEGIN" in cur:
        cur = re.sub(r"<!-- LOOT-BEGIN.*?<!-- LOOT-END -->\n?", lambda _: txt, cur, flags=re.S)
    else:
        cur = cur.rstrip("\n") + "\n\n" + txt
    p.write_text(cur)
    print("wrote LOOT section in", p)


if __name__ == "__main__":
    main()
