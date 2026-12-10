// src/constants.ts
var PLAYER_CONFIG = {
  maxHp: 5,
  radius: 0.56,
  moveSpeed: 8.6,
  jumpVelocity: 11.2,
  gravity: 30,
  dashSpeed: 21.5,
  dashDuration: 0.21,
  dashCooldown: 0.44,
  attackDuration: 0.26,
  attackCooldown: 0.22,
  slashReach: 3.35,
  baseDamage: 24,
  shieldComboThreshold: 8,
  comboDecayTime: 4.8
};
var DASH_CONFIG = {
  baseDistance: 4.5,
  chargedDistance: 9.5,
  chargeTime: 0.6,
  tapThreshold: 0.15,
  baseSpeed: 21.5,
  chargedSpeed: 27,
  chargeMoveSpeedMult: 0.4,
  chargedHitThreshold: 0.5,
  // charge fraction at which a dash damages enemies it passes through even without Tidal Cloak
  chargedHitDamageMult: 0.5,
  minChargeTime: 0.3,
  // floor for the full-charge time after "Rising Tide" stacks
  minCooldownMult: 0.4
  // floor for the dash cooldown multiplier after all boons
};

// src/systems/Gauntlet.ts
var GT_LEVEL = 1.2;
var GT_REJECTS = {};
var rej = (k) => {
  GT_REJECTS[k] = (GT_REJECTS[k] ?? 0) + 1;
  return null;
};
function platCenter(p, t, period) {
  if (p.kind === "move") {
    const s = Math.sin((t / period + (p.phase ?? 0)) * Math.PI * 2) * (p.amp ?? 0);
    return { x: p.cx + (p.ax ?? 0) * s, z: p.cz + (p.az ?? 0) * s };
  }
  if (p.kind === "circle") {
    const a = (t / period + (p.phase ?? 0)) * Math.PI * 2;
    return { x: p.cx + Math.cos(a) * (p.amp ?? 0), z: p.cz + Math.sin(a) * (p.amp ?? 0) };
  }
  return { x: p.cx, z: p.cz };
}
var moving = (p) => p.kind === "move" || p.kind === "circle";
function rectAt(p, t, period) {
  if ("kind" in p) {
    const c = platCenter(p, t, period);
    return { minX: c.x - p.w / 2, maxX: c.x + p.w / 2, minZ: c.z - p.d / 2, maxZ: c.z + p.d / 2, top: p.top };
  }
  return p;
}
var OPTS = [
  { release: null, dashAt: null },
  { release: 0.5, dashAt: null },
  { release: 0.38, dashAt: null },
  { release: 0.28, dashAt: null },
  { release: 0.2, dashAt: null },
  { release: 0.12, dashAt: null },
  { release: 0.05, dashAt: null },
  { release: 0, dashAt: null },
  { release: null, dashAt: 0.12 },
  { release: null, dashAt: 0.25 },
  { release: null, dashAt: 0.37 },
  { release: 0.45, dashAt: 0.2 },
  { release: 0.4, dashAt: 0.3 },
  { release: null, dashAt: null, stand: true },
  { release: 0.3, dashAt: null, stand: true },
  { release: 0.18, dashAt: null, stand: true },
  { release: 0.1, dashAt: null, stand: true }
];
function simHop(src, dst, t0, period, speedMult, o) {
  const DT = 1 / 60;
  const g = PLAYER_CONFIG.gravity;
  const vmax = PLAYER_CONFIG.moveSpeed * speedMult;
  const S = rectAt(src, t0, period);
  const air = o.dashAt === null ? 0.75 : 0.95;
  const D0 = rectAt(dst, t0 + air, period);
  const scx = (S.minX + S.maxX) / 2;
  const scz = (S.minZ + S.maxZ) / 2;
  let dx = (D0.minX + D0.maxX) / 2 - scx;
  let dz = (D0.minZ + D0.maxZ) / 2 - scz;
  const L = Math.hypot(dx, dz) || 1;
  dx /= L;
  dz /= L;
  const tx = dx !== 0 ? ((dx > 0 ? S.maxX : S.minX) - scx) / dx : Infinity;
  const tz = dz !== 0 ? ((dz > 0 ? S.maxZ : S.minZ) - scz) / dz : Infinity;
  const tEdge = Math.min(Math.abs(tx), Math.abs(tz)) - 0.15;
  const runup = Math.max(0.3, Math.min(1, tEdge * 2 - 0.3));
  let v = 0;
  let run = 0;
  const blend = Math.min(1, DT * 16);
  while (!o.stand && run < runup) {
    v += (vmax - v) * blend;
    run += v * DT;
  }
  let x = scx + dx * tEdge;
  let z = scz + dz * tEdge;
  let y = S.top;
  let vx = dx * v;
  let vz = dz * v;
  let vy = PLAYER_CONFIG.jumpVelocity;
  let t = 0;
  let dashLeft = 0;
  let dashed = false;
  const floor = Math.min(S.top, rectAt(dst, t0, period).top) - 4;
  const rad = PLAYER_CONFIG.radius;
  while (t < 3) {
    const D = rectAt(dst, t0 + t, period);
    if (o.dashAt !== null && !dashed && t >= o.dashAt) {
      dashed = true;
      dashLeft = DASH_CONFIG.baseDistance;
    }
    if (dashLeft > 0) {
      const step = Math.min(DASH_CONFIG.baseSpeed * DT, dashLeft);
      vx = dx * step / DT;
      vz = dz * step / DT;
      vy = 0;
      dashLeft -= step;
      if (dashLeft <= 1e-4) {
        dashLeft = 0;
        x += vx * DT;
        z += vz * DT;
        vx = dx * 5;
        vz = dz * 5;
        t += DT;
        continue;
      }
    } else {
      const held = o.release === null || t < o.release ? 1 : 0;
      vx += (dx * vmax * held - vx) * blend;
      vz += (dz * vmax * held - vz) * blend;
      vy -= g * DT;
    }
    const py = y;
    x += vx * DT;
    y += vy * DT;
    z += vz * DT;
    t += DT;
    if (py < D.top - 0.05) {
      const cx = Math.max(D.minX, Math.min(x, D.maxX));
      const cz = Math.max(D.minZ, Math.min(z, D.maxZ));
      if (Math.hypot(x - cx, z - cz) < rad) return false;
    }
    const inside = x >= D.minX && x <= D.maxX && z >= D.minZ && z <= D.maxZ;
    if (inside && py >= D.top - 0.05 && y <= D.top) {
      const m = 0.25;
      if (!(x >= D.minX + m && x <= D.maxX - m && z >= D.minZ + m && z <= D.maxZ - m)) return false;
      let lx = x - (D.minX + D.maxX) / 2;
      let lz = z - (D.minZ + D.maxZ) / 2;
      for (let k = 0; k < 40; k++) {
        vx -= vx * blend;
        vz -= vz * blend;
        lx += vx * DT;
        lz += vz * DT;
      }
      const w = (D.maxX - D.minX) / 2 - 0.05;
      const d = (D.maxZ - D.minZ) / 2 - 0.05;
      return Math.abs(lx) <= w && Math.abs(lz) <= d;
    }
    if (y < floor) return false;
  }
  return false;
}
function hopWindow(src, dst, period, speedMult) {
  const mov = "kind" in src && moving(src) || "kind" in dst && moving(dst);
  const ts = [];
  if (mov) for (let t = 0; t < period - 1e-6; t += 0.05) ts.push(t);
  else ts.push(0);
  let jumpOnly = false;
  let dash = false;
  const okAt = ts.map((t0) => {
    for (const o of OPTS) {
      if (simHop(src, dst, t0, period, speedMult, o)) {
        if (o.dashAt === null) jumpOnly = true;
        else dash = true;
        return true;
      }
    }
    return false;
  });
  if (!mov) return { window: okAt[0] ? Infinity : 0, jumpOnly, dash };
  if (okAt.every(Boolean)) return { window: period, jumpOnly, dash };
  let best = 0;
  let run = 0;
  for (let k = 0; k < okAt.length * 2; k++) {
    if (okAt[k % okAt.length]) best = Math.max(best, ++run);
    else run = 0;
  }
  return { window: Math.min(best, okAt.length) * 0.05, jumpOnly, dash };
}
var MIN_WINDOW = 0.3;
function gauntletReach(def, speedMult = 1) {
  const hops = [];
  let prev = def.launch;
  def.plats.forEach((p, k) => {
    const w = hopWindow(prev, p, def.period, speedMult);
    const okW = w.window >= MIN_WINDOW;
    hops.push({ to: k, kind: p.kind, ok: okW, window: Number.isFinite(w.window) ? Number(w.window.toFixed(2)) : -1, jumpOnly: w.jumpOnly, dash: w.dash && !w.jumpOnly });
    prev = p;
  });
  return { ok: hops.every((h) => h.ok), hops };
}
function mulberry(a) {
  return () => {
    a |= 0;
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function gauntletTier(island, large) {
  return Math.min(5, Math.max(0, Math.floor((island - 2) / 3))) + (large ? 1 : 0);
}
function generateGauntlet(sp) {
  const tier = gauntletTier(sp.island, sp.large);
  const s = sp.side;
  const launch = { minX: sp.bx - 3, maxX: sp.bx + 3, minZ: s > 0 ? sp.edge - 3 : sp.edge, maxZ: s > 0 ? sp.edge : sp.edge + 3, top: sp.top };
  const start = { x: sp.bx, y: sp.top, z: sp.edge - s * 0.9 };
  for (let attempt = 1; attempt <= 8; attempt++) {
    const r = mulberry((Math.imul(sp.seed | 0, 739982445) ^ Math.imul(sp.island + 11, 695872825) ^ Math.imul(attempt, 461845907)) >>> 0);
    const t = attempt <= 5 ? tier : Math.max(0, tier - (attempt - 5));
    const def = layout(sp, r, t, launch, start, attempt);
    if (def && gauntletReach(def).ok && gauntletReach(def, 1.8).ok) return def;
    if (def) rej("reach:" + gauntletReach(def).hops.filter((h) => !h.ok).map((h) => h.kind + (def.plats[h.to].dashGap ? "D" : "")).join("+"));
  }
  for (let k = 0; ; k++) {
    const def = layout(sp, mulberry((sp.seed ^ Math.imul(sp.island, 977)) + k), -1, launch, start, 9 + k);
    if (def && (k > 50 || gauntletReach(def).ok && gauntletReach(def, 1.8).ok)) {
      def.fallback = true;
      return def;
    }
  }
}
function layout(sp, r, tier, launch, start, attempt) {
  const range = (lo, hi) => lo + (hi - lo) * r();
  const s = sp.side;
  const i = sp.island;
  const easy = tier < 0;
  const T = Math.max(0, tier);
  const nHops = easy ? 4 : Math.min(9, 3 + T + (sp.large ? 1 : 0));
  const gapLo = easy ? 2 : Math.min(3.4, 1.6 + 0.35 * T);
  const gapHi = easy ? 2 : Math.min(4.6, 2.8 + 0.4 * T);
  const size = easy ? 3 : Math.max(2, 3 - 0.18 * T);
  const period = Number(range(3.2, 4.2).toFixed(2));
  const plats = [];
  const checkpoints = [];
  let dashLeft = easy || i < 7 ? 0 : sp.large && i >= 12 ? 2 : 1;
  let cx = sp.bx;
  let cz = sp.edge;
  let pw = 0;
  let pd = 0;
  let top = sp.top;
  let prevKind = "launch";
  const swept = (p) => {
    const ex = p.kind === "circle" ? p.amp ?? 0 : p.kind === "move" ? Math.abs(p.ax ?? 0) * (p.amp ?? 0) : 0;
    const ez = p.kind === "circle" ? p.amp ?? 0 : p.kind === "move" ? Math.abs(p.az ?? 0) * (p.amp ?? 0) : 0;
    return { minX: p.cx - p.w / 2 - ex, maxX: p.cx + p.w / 2 + ex, minZ: p.cz - p.d / 2 - ez, maxZ: p.cz + p.d / 2 + ez };
  };
  const sweeps = [];
  const zLimit = 24;
  const latDir = sp.bx - sp.xMin > sp.xMax - sp.bx ? -1 : 1;
  for (let k = 0; k <= nHops; k++) {
    const goal = k === nHops;
    const cpHere = !easy && nHops >= 6 && k === Math.floor(nHops / 2);
    let kind = "stone";
    if (goal) kind = "goal";
    else if (cpHere) kind = "checkpoint";
    else if (!easy && k > 0) {
      const roll = r();
      if (i >= 8 && prevKind !== "crumble" && roll < 0.14 + 0.02 * T) kind = "circle";
      else if (i >= 6 && prevKind !== "crumble" && roll < 0.32 + 0.03 * T) kind = "move";
      else if (i >= 4 && roll < 0.5 + 0.04 * T) kind = "crumble";
    }
    const dashGap = kind === "stone" && dashLeft > 0 && k >= 1 && prevKind !== "crumble" && r() < 0.45;
    if (dashGap) dashLeft--;
    const w = kind === "goal" ? range(6.5, 7.5) : kind === "checkpoint" ? 3.6 : size + range(-0.2, 0.3);
    const d = kind === "goal" ? range(5, 6) : kind === "checkpoint" ? 3.6 : size + range(-0.2, 0.3);
    let dirX = 0;
    let dirZ = s;
    if (k > 0 && !goal) {
      if (r() < 0.55 && (latDir > 0 ? cx + 7 < sp.xMax : cx - 7 > sp.xMin)) [dirX, dirZ] = [latDir, 0];
    }
    if (!goal && Math.abs(cz - sp.edge) > zLimit - 6 && (latDir > 0 ? cx + 7 < sp.xMax : cx - 7 > sp.xMin)) [dirX, dirZ] = [latDir, 0];
    const gap = dashGap ? range(7.4, 8.4) : easy ? 2 : range(gapLo, gapHi);
    let dy = 0;
    if (!easy && !goal) {
      const h = r();
      if (h < 0.4 && !dashGap && top < sp.top + 2 * GT_LEVEL - 1e-6) dy = GT_LEVEL;
      else if (h < 0.6 && top > sp.top - GT_LEVEL + 1e-6) dy = -GT_LEVEL;
    }
    const halfPrev = k === 0 ? 0 : dirX !== 0 ? pw / 2 : pd / 2;
    const half = dirX !== 0 ? w / 2 : d / 2;
    const ncx = dirX !== 0 ? cx + dirX * (halfPrev + gap + half) : cx;
    const ncz = dirZ !== 0 ? cz + dirZ * (halfPrev + gap + half) : cz;
    const p = { kind, block: null, cx: Number(ncx.toFixed(3)), cz: Number(ncz.toFixed(3)), w, d, top: top + dy };
    if (dashGap) p.dashGap = true;
    if (kind === "move") {
      p.ax = dirX !== 0 ? 0 : 1;
      p.az = dirX !== 0 ? 1 : 0;
      p.amp = range(1, 1.6 + 0.15 * T);
      p.phase = r();
    } else if (kind === "circle") {
      p.amp = range(1, 1.5);
      p.phase = r();
    }
    const sw = swept(p);
    if (sw.minX < sp.xMin || sw.maxX > sp.xMax) return rej("x");
    if (s > 0 ? sw.minZ < sp.edge + 1.2 : sw.maxZ > sp.edge - 1.2) return rej("island");
    for (const q of sweeps.slice(0, -1)) if (sw.minX < q.maxX + 1 && sw.maxX > q.minX - 1 && sw.minZ < q.maxZ + 1 && sw.maxZ > q.minZ - 1) return rej("overlap");
    sweeps.push(sw);
    plats.push(p);
    if (kind === "checkpoint") checkpoints.push(plats.length - 1);
    cx = p.cx;
    cz = p.cz;
    pw = w;
    pd = d;
    top = p.top;
    prevKind = kind;
  }
  const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const q of sweeps) {
    b.minX = Math.min(b.minX, q.minX);
    b.maxX = Math.max(b.maxX, q.maxX);
    b.minZ = Math.min(b.minZ, q.minZ);
    b.maxZ = Math.max(b.maxZ, q.maxZ);
  }
  plats.forEach((p, k) => {
    p.block = { name: p.kind === "goal" ? `isl${i}_branch` : `isl${i}_gt${k}_${p.kind}`, minX: p.cx - p.w / 2, maxX: p.cx + p.w / 2, minZ: p.cz - p.d / 2, maxZ: p.cz + p.d / 2, top: p.top };
  });
  return { island: i, side: s, tier: easy ? 0 : T, large: sp.large, period, start, launch, plats, bounds: b, checkpoints, attempts: attempt, fallback: false };
}

// src/systems/Islands.ts
var LEVEL = 1.2;
var BOSS_EVERY = 10;
var ISLAND_DEPTH = 4.5;
var LINK_RUNUP = 0.6;
var LINK_LANDING = 0.6;
var BRANCH_RUNUP = 0.3;
var ELEV_REJECTS = {};
var LOOT_CHEST_COST = { small: 10, large: 22, free: 0 };
var PICKUP_XP = { branchChest: 25, highChest: 12, crate: 2, mote: 1 };
function chargeNeeded(gap, runup = LINK_RUNUP) {
  const need = gap + runup + LINK_LANDING;
  return Math.max(0, (need - DASH_CONFIG.baseDistance) / (DASH_CONFIG.chargedDistance - DASH_CONFIG.baseDistance));
}
var PALETTE_COUNT = 6;
function mulberry32(a) {
  return () => {
    a |= 0;
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function rngFor(seed, index, stream = 0) {
  return mulberry32((Math.imul(seed | 0, 2654435761) ^ Math.imul(index + 1, 2246822507) ^ Math.imul(stream + 7, 3266489909)) >>> 0);
}
var inRect = (r, x, z) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
var IslandChain = class _IslandChain {
  constructor(seed) {
    this.seed = seed;
  }
  seed;
  skels = [];
  islands = /* @__PURE__ */ new Map();
  get(i) {
    let d = this.islands.get(i);
    if (!d) {
      d = this.build(i);
      this.islands.set(i, d);
    }
    return d;
  }
  /** Index of the island whose x-span (extended halfway into the gaps) contains x. */
  indexAtX(x) {
    const s0 = this.skel(0);
    if (x <= s0.minX + s0.w) return 0;
    let i = 1;
    for (; ; ) {
      const s = this.skel(i);
      const n = this.skel(i + 1);
      const split = (s.minX + s.w + n.minX) / 2;
      if (x < split) return i;
      i++;
      if (i > 5e3) return i;
    }
  }
  blocksInRange(a, b) {
    const out2 = [];
    for (let i = Math.max(0, a); i <= b; i++) out2.push(...this.get(i).blocks);
    return out2;
  }
  skel(i) {
    while (this.skels.length <= i) this.skels.push(this.makeSkel(this.skels.length));
    return this.skels[i];
  }
  makeSkel(i) {
    const r = rngFor(this.seed, i);
    const range = (lo, hi) => lo + (hi - lo) * r();
    const shape = i === 0 ? "home" : i % BOSS_EVERY === 0 ? "boss" : "normal";
    const w = shape === "home" ? 26 : shape === "boss" ? 30 : Math.round(range(22, 30));
    const d = shape === "home" ? 20 : shape === "boss" ? 24 : Math.round(range(17, 23));
    if (i === 0) return { i, shape, w, d, top: 0, minX: -w / 2, cz: 0, gapIn: 0 };
    const prev = this.skel(i - 1);
    const roll = r();
    const delta = shape === "boss" ? 0 : roll < 0.3 ? LEVEL : roll < 0.6 ? -LEVEL : 0;
    const top = Math.max(-3 * LEVEL, Math.min(3 * LEVEL, prev.top + delta));
    const rise = top > prev.top + 1e-6;
    const gapIn = Number((rise ? range(2.5, 5.5) : range(2.5, 7)).toFixed(2));
    const minX = prev.minX + prev.w + gapIn;
    let cz = prev.cz + range(-6, 6);
    cz = Math.max(prev.cz - prev.d / 2 + 6 - d / 2, Math.min(prev.cz + prev.d / 2 - 6 + d / 2, cz));
    return { i, shape, w, d, top, minX, cz: Number(cz.toFixed(2)), gapIn };
  }
  static lane(a, b) {
    const lo = Math.max(a.cz - a.d / 2, b.cz - b.d / 2);
    const hi = Math.min(a.cz + a.d / 2, b.cz + b.d / 2);
    return Number(((lo + hi) / 2).toFixed(2));
  }
  build(i) {
    const S = this.skel(i);
    const N = this.skel(i + 1);
    const P = i > 0 ? this.skel(i - 1) : null;
    const r = rngFor(this.seed, i, 1);
    const range = (lo, hi) => lo + (hi - lo) * r();
    const x0 = S.minX;
    const x1 = S.minX + S.w;
    const z0 = S.cz - S.d / 2;
    const z1 = S.cz + S.d / 2;
    const top = S.top;
    const laneIn = P ? _IslandChain.lane(P, S) : S.cz;
    const laneOut = _IslandChain.lane(S, N);
    const lanes = [laneIn, laneOut];
    if (S.shape !== "normal") lanes.push(S.cz);
    let cMin = Math.max(z0 + 1, Math.min(...lanes) - 3.2);
    let cMax = Math.min(z1 - 1, Math.max(...lanes) + 3.2);
    if (S.shape === "boss") {
      cMin = z0 + 2;
      cMax = z1 - 2;
    }
    const floors = [];
    const innerLinks = [];
    if (S.shape === "normal" && S.w >= 24 && r() < 0.5) {
      const gx = Number((x0 + S.w * range(0.56, 0.66)).toFixed(2));
      const g = Number(range(2, 3.2).toFixed(2));
      floors.push({ name: `isl${i}_floorA`, minX: x0, maxX: gx, minZ: z0, maxZ: z1, top });
      floors.push({ name: `isl${i}_floorB`, minX: gx + g, maxX: x1, minZ: z0, maxZ: z1, top });
      innerLinks.push({ fromX: gx, toX: gx + g, laneZ: laneOut, fromTop: top, toTop: top, gap: g, baseCharge: chargeNeeded(g) });
    } else {
      floors.push({ name: `isl${i}_floor`, minX: x0, maxX: x1, minZ: z0, maxZ: z1, top });
    }
    const main = floors[0];
    const blocks = [...floors];
    const pickups = [];
    const EDGE = 1.5;
    const towers = [];
    const terraces = [];
    const strips = [
      [cMax + 0.4, z1 - EDGE],
      [z0 + EDGE, cMin - 0.4]
    ];
    for (const [za, zb] of strips) {
      if (S.shape === "boss") break;
      if (zb - za < 2.6) continue;
      let used = 0;
      for (const f of floors) {
        const fw = f.maxX - f.minX;
        if (fw < 8 || r() < 0.25 || used >= 2) continue;
        used++;
        const tw = range(5, Math.min(11, fw - 2));
        const tx = f.minX + range(1, fw - 1 - tw);
        const depth = Math.min(zb - za, range(2.6, 6));
        const tz = za + range(0, zb - za - depth);
        const t = { name: `isl${i}_terrace${terraces.length}`, minX: tx, maxX: tx + tw, minZ: tz, maxZ: tz + depth, top: top + LEVEL };
        terraces.push(t);
        blocks.push(t);
        if (r() < 0.6 && tw >= 5.5 && depth >= 2.6) {
          const ow = Math.max(2.4, tw * range(0.35, 0.5));
          const left = r() < 0.5;
          const ox = left ? tx + 0 : tx + tw - ow;
          const od = Math.max(2.2, depth * range(0.55, 0.85));
          const oz = za === cMax + 0.4 ? tz + depth - od : tz;
          const tower = { name: `isl${i}_tower${towers.length}`, minX: ox, maxX: ox + ow, minZ: oz, maxZ: oz + od, top: top + 2 * LEVEL };
          towers.push(tower);
          blocks.push(tower);
        }
      }
    }
    const cEndX = floors.length > 1 ? floors[0].maxX - 1.5 : x1 - 4;
    const combat = { minX: x0 + 5, maxX: Math.max(x0 + 11, cEndX), minZ: cMin + 0.3, maxZ: cMax - 0.3 };
    const spawnSpots = [];
    for (let k = 0; k < 10; k++) {
      spawnSpots.push({ x: range(combat.minX + 1, combat.maxX - 1), z: range(combat.minZ + 0.8, combat.maxZ - 0.8) });
    }
    let branch = null;
    if (S.shape === "normal" && i >= 2 && r() < 0.45) {
      const s = r() < 0.5 ? 1 : -1;
      const f = floors[Math.floor(r() * floors.length)];
      const fw = f.maxX - f.minX;
      if (fw >= 9) {
        const bx = Number((f.minX + range(4.5, fw - 4.5)).toFixed(2));
        range(8, 8.4);
        range(7, 9);
        range(6, 8);
        const edge = s > 0 ? z1 : z0;
        const r5 = rngFor(this.seed, i, 5);
        const large = i >= 5 && r5() < 0.3;
        const gt = generateGauntlet({ island: i, seed: this.seed, side: s, bx, top, edge, xMin: x0 + 0.5, xMax: x1 - 0.5, large });
        const goal = gt.plats[gt.plats.length - 1];
        const block = goal.block;
        for (const p of gt.plats) blocks.push(p.block);
        const gap = Math.abs((s > 0 ? gt.plats[0].block.minZ : gt.plats[0].block.maxZ) - edge);
        branch = {
          takeoff: { x: gt.start.x, y: top, z: gt.start.z },
          dir: { x: 0, z: s },
          gap: Number(gap.toFixed(2)),
          baseCharge: chargeNeeded(gap, BRANCH_RUNUP),
          block,
          gauntlet: gt
        };
        const gcx = (block.minX + block.maxX) / 2;
        const gcz = (block.minZ + block.maxZ) / 2;
        pickups.push({ id: `${i}:chest:branch`, kind: "chest", where: "branch", x: gcx - 1.6, y: block.top, z: gcz, baseXp: PICKUP_XP.branchChest });
        pickups.push({ id: `${i}:loot:gt`, kind: "loot", loot: large ? "large" : "small", x: gcx + 1.6, y: block.top, z: gcz, baseXp: LOOT_CHEST_COST[large ? "large" : "small"] });
        let m = 0;
        gt.plats.forEach((p, k) => {
          if (p.kind === "goal" || p.kind === "move" || p.kind === "circle" || k % 2 === 0) return;
          m++;
          pickups.push({ id: `${i}:mote:b${m}`, kind: "mote", x: p.cx, y: p.top + 0.9, z: p.cz, baseXp: PICKUP_XP.mote });
        });
      }
    }
    if (towers.length > 0 && r() < 0.6) {
      const t = towers[Math.floor(r() * towers.length)];
      pickups.push({ id: `${i}:chest:high`, kind: "chest", where: "high", x: (t.minX + t.maxX) / 2, y: t.top, z: (t.minZ + t.maxZ) / 2, baseXp: PICKUP_XP.highChest });
    }
    for (const L of innerLinks) {
      const mx = (L.fromX + L.toX) / 2;
      pickups.push({ id: `${i}:mote:g1`, kind: "mote", x: mx, y: top + 0.9, z: L.laneZ - 1.4, baseXp: PICKUP_XP.mote });
      pickups.push({ id: `${i}:mote:g2`, kind: "mote", x: mx, y: top + 0.9, z: L.laneZ + 1.4, baseXp: PICKUP_XP.mote });
    }
    terraces.forEach((t, k) => {
      if (k > 1) return;
      pickups.push({ id: `${i}:mote:t${k}`, kind: "mote", x: (t.minX + t.maxX) / 2 + 0.7, y: t.top + 0.9, z: (t.minZ + t.maxZ) / 2, baseXp: PICKUP_XP.mote });
    });
    if (S.shape !== "home") {
      const nCrates = 2 + Math.floor(r() * 3);
      for (let k = 0; k < nCrates; k++) {
        const f = floors[k % floors.length];
        const cx = range(f.minX + 2, f.maxX - 2);
        const cz = r() < 0.5 ? cMin + 0.8 : cMax - 0.8;
        pickups.push({ id: `${i}:crate:${k}`, kind: "crate", x: cx, y: top, z: cz, baseXp: PICKUP_XP.crate });
      }
    }
    const footprint = { minX: x0, maxX: x1, minZ: z0, maxZ: z1 };
    const center = { x: (x0 + x1) / 2, z: S.cz };
    const entry = i === 0 ? { x: center.x, z: center.z } : { x: x0 + 0.6, z: laneIn };
    const exit = { x: x1 - 0.6, z: laneOut };
    const features = this.buildElevation(i, S, floors, blocks, combat, pickups, branch, innerLinks, footprint, entry, exit);
    this.placeLoot(i, S, features, blocks, terraces, towers, strips, floors, pickups);
    const beacon = { x: x0 + 2.2, y: top, z: laneIn };
    const decor = this.buildDecor(i, S, blocks, { minZ: cMin, maxZ: cMax }, center, branch, pickups);
    return {
      index: i,
      shape: S.shape,
      main,
      floors,
      blocks,
      top,
      footprint,
      center,
      linkIn: P ? { fromX: P.minX + P.w, toX: x0, laneZ: laneIn, fromTop: P.top, toTop: top, gap: S.gapIn, baseCharge: chargeNeeded(S.gapIn) } : null,
      innerLinks,
      corridor: { minZ: cMin, maxZ: cMax },
      combat,
      entry,
      exit,
      features,
      spawnSpots,
      branch,
      pickups,
      beacon,
      decor
    };
  }
  /**
   * v0.3.0 elevation pass (own RNG stream 3, so older layouts / tests keep their floors, terraces, pickups):
   * multi-tier plateaus, pillar step chains ending on a high ledge, and sunken bowls, all in the side strips.
   * Every feature is validated with the full reachability check (walk / one-step dash / jump, gaps <= 7 m) and
   * dropped if it would strand any cell. Tall (3-level) features only go on the far (-z) strip so the camera
   * (+x,+z) never looks through them at the hero. Home and boss islands stay flat and readable.
   */
  buildElevation(i, S, floors, blocks, combat, pickups, branch, innerLinks, fp, entry, exit) {
    const out2 = [];
    if (S.shape !== "normal") return out2;
    const r = rngFor(this.seed, i, 3);
    const range = (lo, hi) => lo + (hi - lo) * r();
    const top = S.top;
    const x0 = S.minX;
    const x1 = S.minX + S.w;
    const overlaps = (a, b, pad) => a.minX < b.maxX + pad && a.maxX > b.minX - pad && a.minZ < b.maxZ + pad && a.maxZ > b.minZ - pad;
    const isFloor = (b) => floors.includes(b) || /_floor/.test(b.name);
    const why = ELEV_REJECTS;
    const no = (k) => {
      why[k] = (why[k] ?? 0) + 1;
      return null;
    };
    const free = (rc) => {
      if (rc.minX < x0 + 3 || rc.maxX > x1 - 2) return no("band");
      const f = floors.find((q) => rc.minX >= q.minX + 0.4 && rc.maxX <= q.maxX - 0.4 && rc.minZ >= q.minZ + 0.2 && rc.maxZ <= q.maxZ - 0.2);
      if (!f) return no("floor");
      for (const b of blocks) if (!isFloor(b) && overlaps(rc, b, 0.7)) return no("block");
      for (const q of pickups) if (q.kind !== "mote" && q.x > rc.minX - 1.1 && q.x < rc.maxX + 1.1 && q.z > rc.minZ - 1.1 && q.z < rc.maxZ + 1.1) return no("pickup");
      if (branch && Math.abs(branch.takeoff.x - (rc.minX + rc.maxX) / 2) < (rc.maxX - rc.minX) / 2 + 3) return no("branch");
      for (const L of innerLinks) if (rc.maxX > L.fromX - 1.5 && rc.minX < L.toX + 1.5) return no("gap");
      return f;
    };
    const valid = () => islandReachability(blocks, fp, entry, exit).ok;
    const z0 = S.cz - S.d / 2;
    const z1 = S.cz + S.d / 2;
    for (const side of [-1, 1]) {
      if (r() >= (side < 0 ? 0.8 : 0.4)) continue;
      const tiers = side < 0 ? i >= 3 && r() < 0.55 ? 3 : 2 : 1;
      const w = range(6.5, Math.min(11, x1 - x0 - 6));
      const ax = range(x0 + 3, x1 - 2 - w);
      if (branch && branch.dir.z === side && ax < branch.gauntlet.bounds.maxX + 10 && ax + w > branch.gauntlet.bounds.minX - 2) continue;
      const edge = side < 0 ? z0 : z1;
      const D = 1.8 + 1.7 * tiers;
      const added = [];
      for (let k = 0; k < tiers; k++) {
        const inner = edge - side * (0.8 - 1.7 * k);
        const outer = edge + side * D;
        const ins = 1.1 * k;
        added.push({
          name: `isl${i}_cliff${out2.length}_t${k}`,
          minX: ax + ins,
          maxX: ax + w - ins,
          minZ: Math.min(inner, outer),
          maxZ: Math.max(inner, outer),
          top: top + (k + 1) * LEVEL
        });
      }
      const band = { minX: ax - 0.3, maxX: ax + w + 0.3, minZ: Math.min(edge, edge - side * 1.2), maxZ: Math.max(edge, edge - side * 1.2) };
      if (blocks.some((b) => !isFloor(b) && overlaps(band, b, 0.2))) continue;
      if (pickups.some((q) => q.kind !== "mote" && q.x > band.minX - 1 && q.x < band.maxX + 1 && q.z > band.minZ - 1 && q.z < band.maxZ + 1)) continue;
      if (innerLinks.some((L) => band.maxX > L.fromX - 1 && band.minX < L.toX + 1)) continue;
      const fpSave = { ...fp };
      if (side < 0) fp.minZ = Math.min(fp.minZ, edge - D);
      else fp.maxZ = Math.max(fp.maxZ, edge + D);
      blocks.push(...added);
      if (!valid()) {
        blocks.splice(blocks.length - added.length, added.length);
        Object.assign(fp, fpSave);
        no("reach");
        continue;
      }
      const t = added[added.length - 1];
      out2.push({ kind: "cliff", blocks: added, spot: { x: (t.minX + t.maxX) / 2, y: t.top, z: (t.minZ + t.maxZ) / 2 }, levels: tiers });
    }
    const want = out2.length + (i >= 3 ? 1 : 0) + (r() < 0.5 ? 1 : 0);
    let bowls = 0;
    for (let tries = 0; out2.length < want && tries < 40; tries++) {
      const roll = r();
      const kind = roll < 0.4 ? "plateau" : roll < 0.75 ? "pillars" : "bowl";
      const added = [];
      let spot = { x: 0, y: top, z: 0 };
      let levels = 0;
      const place = (w, d) => {
        if (x1 - 2 - w <= x0 + 3 || z1 - 0.3 - d <= z0 + 0.3) return null;
        const bx = range(x0 + 3, x1 - 2 - w);
        const bz = range(z0 + 0.3, z1 - 0.3 - d);
        const rc = { minX: bx, maxX: bx + w, minZ: bz, maxZ: bz + d };
        if (overlaps(rc, combat, 0.6)) return no("combat");
        return free(rc) ? rc : null;
      };
      if (kind === "plateau") {
        const tiers = r() < 0.5 ? 3 : 2;
        const depth = range(2.6 + 1.4 * (tiers - 1), 3.6 + 1.4 * (tiers - 1));
        const w = range(Math.max(6.2, 2.6 + 3 * (tiers - 1)), 9.5);
        const base = place(w, depth);
        if (!base) continue;
        const tall = base.maxZ < combat.minZ;
        const nt = tall ? tiers : 2;
        const inwardPlus = (base.minZ + base.maxZ) / 2 < S.cz;
        for (let k = 0; k < nt; k++) {
          const ins = 1.5 * k;
          const zin = 1.4 * k;
          const rc = inwardPlus ? { minX: base.minX + ins, maxX: base.maxX - ins, minZ: base.minZ, maxZ: base.maxZ - zin } : { minX: base.minX + ins, maxX: base.maxX - ins, minZ: base.minZ + zin, maxZ: base.maxZ };
          added.push({ name: `isl${i}_plateau${out2.length}_t${k}`, ...rc, top: top + (k + 1) * LEVEL });
        }
        const t = added[added.length - 1];
        spot = { x: (t.minX + t.maxX) / 2, y: t.top, z: (t.minZ + t.maxZ) / 2 };
        levels = nt;
      } else if (kind === "pillars") {
        const P = 2.4;
        const ledgeW = 3;
        const ledgeD = 3;
        const nMax = 2;
        const gaps = [];
        for (let k = 0; k < nMax; k++) gaps.push(r() < 0.5 ? 0 : range(0.6, 1));
        const len = nMax * P + gaps.reduce((q, g) => q + g, 0) + ledgeW;
        const whole = place(len, ledgeD);
        if (!whole) continue;
        const n = whole.maxZ < combat.minZ ? nMax : 1;
        const dir = r() < 0.5 ? 1 : -1;
        const zc = (whole.minZ + whole.maxZ) / 2;
        let cx = dir > 0 ? whole.minX : whole.maxX;
        for (let k = 0; k < n; k++) {
          const a02 = dir > 0 ? cx : cx - P;
          added.push({ name: `isl${i}_pillar${out2.length}_${k}`, minX: a02, maxX: a02 + P, minZ: zc - P / 2, maxZ: zc + P / 2, top: top + (k + 1) * LEVEL });
          cx += dir * (P + gaps[k]);
        }
        const a0 = dir > 0 ? cx : cx - ledgeW;
        const ledge = { name: `isl${i}_ledge${out2.length}`, minX: a0, maxX: a0 + ledgeW, minZ: zc - ledgeD / 2, maxZ: zc + ledgeD / 2, top: top + (n + 1) * LEVEL };
        added.push(ledge);
        spot = { x: (ledge.minX + ledge.maxX) / 2, y: ledge.top, z: zc };
        levels = n + 1;
      } else {
        if (bowls > 0) continue;
        const rc = place(range(4.6, 6.4), range(3.4, 5));
        if (!rc) continue;
        const f = free(rc);
        const fi = blocks.indexOf(f);
        if (fi < 0) continue;
        const xsI = [[f.minX, rc.minX], [rc.minX, rc.maxX], [rc.maxX, f.maxX]];
        const zsI = [[f.minZ, rc.minZ], [rc.minZ, rc.maxZ], [rc.maxZ, f.maxZ]];
        const parts = [];
        for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) {
          if (a === 1 && c === 1) continue;
          const [ax, bx2] = xsI[a];
          const [az, bz2] = zsI[c];
          if (bx2 - ax > 0.05 && bz2 - az > 0.05) parts.push({ name: `${f.name}_b${a}${c}`, minX: ax, maxX: bx2, minZ: az, maxZ: bz2, top });
        }
        const bowl = { name: `isl${i}_bowl`, ...rc, top: top - LEVEL };
        const saved = blocks.slice();
        blocks.splice(fi, 1, ...parts, bowl);
        if (!valid()) {
          blocks.length = 0;
          blocks.push(...saved);
          continue;
        }
        bowls++;
        out2.push({ kind, blocks: [bowl], spot: { x: (rc.minX + rc.maxX) / 2, y: bowl.top, z: (rc.minZ + rc.maxZ) / 2 }, levels: -1 });
        continue;
      }
      blocks.push(...added);
      if (!valid()) {
        no("reach");
        blocks.splice(blocks.length - added.length, added.length);
        continue;
      }
      out2.push({ kind, blocks: added, spot, levels });
    }
    return out2;
  }
  /** Loot chests (own RNG stream 4): 0-2 per normal island scaling with depth, preferring high ledges; plus an occasional free sketch box. */
  placeLoot(i, S, features, blocks, terraces, towers, strips, floors, pickups) {
    if (S.shape !== "normal") return;
    const r = rngFor(this.seed, i, 4);
    const range = (lo, hi) => lo + (hi - lo) * r();
    const n = i <= 2 ? r() < 0.55 ? 1 : 0 : i <= 6 ? 1 + (r() < 0.4 ? 1 : 0) : 1 + (r() < 0.7 ? 1 : 0);
    const clearOf = (x, z) => pickups.every((q) => q.kind === "mote" || Math.hypot(q.x - x, q.z - z) > 2.4);
    const topAt = (x, z, y) => {
      let best = -Infinity;
      for (const b of blocks) if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && b.top > best) best = b.top;
      return Number.isFinite(best) ? best : y;
    };
    const high = features.filter((f) => f.levels > 0).map((f) => f.spot);
    const mid = [...towers, ...terraces].map((t) => ({ x: (t.minX + t.maxX) / 2 - 0.9, y: t.top, z: (t.minZ + t.maxZ) / 2 }));
    const low = [];
    for (const [za, zb] of strips) {
      if (zb - za < 1.4) continue;
      for (const f of floors) for (let k = 0; k < 3; k++) {
        const x = range(f.minX + 3, f.maxX - 2);
        const z = range(za + 0.5, zb - 0.5);
        let best = null;
        for (const b of blocks) if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && (best === null || b.top > best)) best = b.top;
        if (best !== null && Math.abs(best - S.top) < 0.01) low.push({ x, y: S.top, z });
      }
    }
    const order = [...high, ...mid, ...low];
    let placed = 0;
    for (const s of order) {
      if (placed >= n) break;
      if (!clearOf(s.x, s.z)) continue;
      const large = i >= 5 && r() < 0.25;
      const kind = large ? "large" : "small";
      pickups.push({ id: `${i}:loot:${placed}`, kind: "loot", loot: kind, x: s.x, y: topAt(s.x, s.z, s.y), z: s.z, baseXp: LOOT_CHEST_COST[kind] });
      placed++;
    }
    if (i >= 2 && r() < 0.2) {
      const bowl = features.find((f) => f.kind === "bowl");
      const spots = bowl ? [bowl.spot, ...high, ...mid] : [...high, ...mid];
      const s = spots.find((q) => clearOf(q.x, q.z));
      if (s) pickups.push({ id: `${i}:loot:free`, kind: "loot", loot: "free", x: s.x, y: topAt(s.x, s.z, s.y), z: s.z, baseXp: 0 });
    }
  }
  /** Decoration spots use their own RNG stream, so density / art changes never move gameplay objects. */
  buildDecor(i, S, blocks, corridor, center, branch, pickups) {
    const r = rngFor(this.seed, i, 2);
    const range = (lo, hi) => lo + (hi - lo) * r();
    const topAt = (x, z) => {
      let best = null;
      for (const b of blocks) if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && (best === null || b.top > best)) best = b.top;
      return best;
    };
    const area = S.w * S.d;
    const pick = (n, opts) => {
      const out2 = [];
      for (let k = 0, tries = 0; k < n && tries < n * 6; tries++) {
        const b = blocks[Math.floor(r() * blocks.length)];
        if (/_gt\d/.test(b.name)) continue;
        const m = opts.margin;
        if (b.maxX - b.minX < 2 * m + 0.2 || b.maxZ - b.minZ < 2 * m + 0.2) continue;
        const x = range(b.minX + m, b.maxX - m);
        const z = range(b.minZ + m, b.maxZ - m);
        const y = topAt(x, z);
        if (y === null || y !== b.top) continue;
        if (opts.maxRise !== void 0 && b.top > S.top + opts.maxRise + 1e-6) continue;
        if (opts.avoidCorridor && b.top === S.top && !(branch && b === branch.block) && z > corridor.minZ && z < corridor.maxZ) continue;
        if (S.shape === "home" && Math.hypot(x - center.x, z - center.z) < 3.2) continue;
        if (opts.clear > 0 && pickups.some((q) => q.kind !== "mote" && Math.hypot(q.x - x, q.z - z) < opts.clear)) continue;
        if (pickups.some((q) => (q.kind === "loot" || q.kind === "chest") && Math.abs(q.x - x) < 0.9 + opts.margin && z < q.z + 0.1 && z > q.z - 1.9 - opts.margin)) continue;
        out2.push({ x, y, z, s: range(opts.s[0], opts.s[1]), r: range(0, Math.PI * 2) });
        k++;
      }
      return out2;
    };
    const palette = S.shape === "home" ? 0 : S.shape === "boss" ? PALETTE_COUNT - 1 : 1 + Math.floor(r() * (PALETTE_COUNT - 2));
    const floaters = [];
    for (let k = 0; k < 5; k++) {
      floaters.push({ x: range(S.minX + 2, S.minX + S.w - 2), y: S.top - ISLAND_DEPTH - range(1.5, 5), z: S.cz + range(-S.d / 2 + 2, S.d / 2 - 2), s: range(0.6, 1.6), r: range(0, Math.PI * 2) });
    }
    return {
      palette,
      grass: pick(Math.round(area / 2.4), { avoidCorridor: true, margin: 0.3, s: [1, 1.8], clear: 0.7 }),
      bushes: pick(Math.round(area / 45), { avoidCorridor: true, margin: 0.7, s: [0.7, 1.2], clear: 1.8 }),
      trees: pick(Math.round(area / 75), { avoidCorridor: true, margin: 1, s: [0.8, 1.3], clear: 2.6, maxRise: LEVEL }),
      rocks: pick(Math.round(area / 70), { avoidCorridor: true, margin: 0.6, s: [0.5, 1.1], clear: 1.4 }),
      floaters,
      flock: S.shape !== "boss" && r() < 0.7 ? { x: center.x + range(-4, 4), y: S.top + range(5, 7.5), z: center.z + range(-3, 3), n: 4 + Math.floor(r() * 3) } : null
    };
  }
};
function islandReachability(blocks, fp, entry, exit) {
  const STEP = 0.5;
  const nx = Math.ceil((fp.maxX - fp.minX) / STEP) + 1;
  const nz = Math.ceil((fp.maxZ - fp.minZ) / STEP) + 1;
  const H = new Float64Array(nx * nz).fill(NaN);
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const x = fp.minX + ix * STEP;
    const z = fp.minZ + iz * STEP;
    let best = NaN;
    for (const b of blocks) if (inRect(b, x, z) && (Number.isNaN(best) || b.top > best)) best = b.top;
    H[iz * nx + ix] = best;
  }
  const cell = (x, z) => [Math.max(0, Math.min(nx - 1, Math.round((x - fp.minX) / STEP))), Math.max(0, Math.min(nz - 1, Math.round((z - fp.minZ) / STEP)))];
  const maxGap = Math.floor(7 / STEP);
  const bfs = (sx, sz, reverse) => {
    const seen = new Uint8Array(nx * nz);
    if (Number.isNaN(H[sz * nx + sx])) return seen;
    const q = [sz * nx + sx];
    seen[q[0]] = 1;
    for (let qi = 0; qi < q.length; qi++) {
      const c = q[qi];
      const cx = c % nx;
      const cz = c / nx | 0;
      const ch = H[c];
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        for (let k = 1; k <= maxGap; k++) {
          const tx = cx + dx * k;
          const tz = cz + dz * k;
          if (tx < 0 || tz < 0 || tx >= nx || tz >= nz) break;
          const t = tz * nx + tx;
          const th = H[t];
          if (Number.isNaN(th)) continue;
          const okEdge = reverse ? ch <= th + LEVEL + 1e-6 : th <= ch + LEVEL + 1e-6;
          if (okEdge && !seen[t]) {
            seen[t] = 1;
            q.push(t);
          }
          break;
        }
      }
    }
    return seen;
  };
  const [ex, ez] = cell(entry.x, entry.z);
  const [gx, gz] = cell(exit.x, exit.z);
  const fwd = bfs(ex, ez, false);
  const back = bfs(gx, gz, true);
  let cells = 0;
  let nf = 0;
  let nb = 0;
  const stranded = [];
  for (let c = 0; c < nx * nz; c++) {
    if (Number.isNaN(H[c])) continue;
    cells++;
    if (fwd[c]) nf++;
    if (back[c]) nb++;
    if (!fwd[c] || !back[c]) {
      if (stranded.length < 20) stranded.push({ x: fp.minX + c % nx * STEP, z: fp.minZ + (c / nx | 0) * STEP, y: H[c] });
    }
  }
  return { ok: cells > 0 && nf === cells && nb === cells, cells, forward: nf, back: nb, stranded };
}

// tools/gauntlet-sweep.ts
var nSeeds = Number(process.argv[2] ?? 40);
var maxI = Number(process.argv[3] ?? 40);
var out = {
  seeds: nSeeds,
  islands: 0,
  islandBad: 0,
  gauntlets: 0,
  okBase: 0,
  okFast: 0,
  firstTry: 0,
  fallback: 0,
  maxAttempts: 0,
  kinds: {},
  hops: 0,
  dashHops: 0,
  minWindow: 99,
  byTier: {},
  bad: []
};
for (let k = 0; k < nSeeds; k++) {
  const seed = k === 0 ? 1 : k * 2654435761 >>> 0;
  const chain = new IslandChain(seed);
  for (let i = 0; i <= maxI; i++) {
    const d = chain.get(i);
    out.islands++;
    if (!islandReachability(d.blocks, d.footprint, d.entry, d.exit).ok) out.islandBad++;
    const g = d.branch?.gauntlet;
    if (!g) continue;
    out.gauntlets++;
    const a = gauntletReach(g, 1);
    const b = gauntletReach(g, 1.8);
    if (a.ok) out.okBase++;
    else out.bad.push({ seed, i, hops: a.hops.filter((h) => !h.ok) });
    if (b.ok) out.okFast++;
    if (g.attempts === 1) out.firstTry++;
    if (g.fallback) out.fallback++;
    out.maxAttempts = Math.max(out.maxAttempts, g.attempts);
    for (const p of g.plats) out.kinds[p.kind] = (out.kinds[p.kind] ?? 0) + 1;
    for (const h of a.hops) {
      out.hops++;
      if (h.dash) out.dashHops++;
      if (h.window > 0) out.minWindow = Math.min(out.minWindow, h.window);
    }
    const t = out.byTier[g.tier] ??= { n: 0, plats: 0 };
    t.n++;
    t.plats += g.plats.length;
  }
}
for (const t of Object.values(out.byTier)) t.plats = Number((t.plats / t.n).toFixed(1));
console.log(JSON.stringify(out));
console.log(JSON.stringify(GT_REJECTS));
var fastBad = {};
for (let k = 0; k < 6; k++) {
  const chain = new IslandChain(k === 0 ? 1 : k * 2654435761 >>> 0);
  for (let i = 0; i <= maxI; i++) {
    const g = chain.get(i).branch?.gauntlet;
    if (!g) continue;
    for (const h of gauntletReach(g, 1.8).hops) if (!h.ok) {
      const key = h.kind + (g.plats[h.to].dashGap ? "D" : "") + (h.to > 0 ? "<" + g.plats[h.to - 1].kind : "<launch");
      fastBad[key] = (fastBad[key] ?? 0) + 1;
    }
  }
}
console.log("fastBad", JSON.stringify(fastBad));
