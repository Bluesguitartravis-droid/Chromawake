import * as THREE from 'three';
import { VIB_TIER_NAMES } from './Vibrance';
import { BoonDef, GameStateSnapshot } from '../types';

/** v0.3.2 pause inventory: everything the pause screen shows (relics carried, active buffs, run stats). */
export interface PauseInfo {
  where: string;
  stats: { key: string; label: string; value: string; cls?: string }[];
  relics: { id: string; name: string; rarity: string; rarityName: string; color: string; desc: string; count: number; icon?: string; glyph: string }[];
  buffs: { id: string; name: string; desc: string; secs: number; frac: number; icon?: string; glyph: string }[];
}

export interface HudCallbacks {
  onStart: () => void;
  onRestart: () => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onPickBoon: (boonId: string) => void;
}

interface FloatingTextItem {
  el: HTMLDivElement;
  worldPos: THREE.Vector3;
  age: number;
  duration: number;
}

/** Meter colour per vibrance tier (never red: that stays the hero's). */
const HUD_TIER_COLORS = ['#C8C4BC', '#D9A5B3', '#5CC8C8', '#B07CFF', '#FF4FB0'];

/** v0.3.0 HUD extras the snapshot does not carry (dash readout, combo hold, carried-XP meter, item row). */
export interface HudExtra {
  dash: { state: 'ready' | 'charging' | 'cool' | 'dashing'; frac: number };
  comboFrac: number;
  comboDrain: boolean;
  bonus: number;
  /** v0.3.6 alt ability readout (null = not equipped). */
  alt?: { frac: number; ready: boolean; secs: number } | null;
  xp: { carried: number; thresholds: number[]; xpTier: number } | null;
  /** Active timed buffs only (relics live in the pause inventory). */
  items: { key: string; glyph: string; name: string; count: number; color: string; buff: boolean; frac: number; rarity?: 'common' | 'uncommon' | 'legendary'; icon?: string; secs?: number }[];
}

export class DomHud {
  private cb: HudCallbacks;

  private hudTop: HTMLElement;
  private hpFill!: HTMLElement;
  private osFill!: HTMLElement;
  private hpText!: HTMLElement;
  private shieldPip: HTMLElement;
  private shieldFill: HTMLElement;
  private waveText: HTMLElement;
  private scoreText: HTMLElement;
  private comboVal: HTMLElement;
  private hueState: HTMLElement;
  private hueFill: HTMLElement;
  private muteBtn: HTMLButtonElement;
  private pauseBtn: HTMLButtonElement;

  private titleOverlay: HTMLElement;
  /** v0.4.0: the main menu card shows only in the title's 'menu' view (not on the intro / character select). */
  public menuVisible = true;
  private boonOverlay: HTMLElement;
  private boonGrid: HTMLElement;
  private pauseOverlay: HTMLElement;
  private gameoverOverlay: HTMLElement;
  private goStats: HTMLElement;

  private waveBanner: HTMLElement;
  private waveBannerNum: HTMLElement;
  private waveBannerSub: HTMLElement;
  private bannerTimeout: number | null = null;

  private worldFxLayer: HTMLElement;
  private floatingTexts: FloatingTextItem[] = [];
  private enemyBars = new Map<number, { wrap: HTMLDivElement; fill: HTMLDivElement }>();

  private currentBoons: BoonDef[] = [];
  private lastCombo = 0;

  constructor(callbacks: HudCallbacks) {
    this.cb = callbacks;

    this.hudTop = document.getElementById('hud-top')!;
    this.hpFill = document.getElementById('hp-fill')!;
    this.osFill = document.getElementById('os-fill')!;
    this.hpText = document.getElementById('hp-text')!;

    this.shieldPip = document.getElementById('shield-pip')!;
    this.shieldFill = document.getElementById('shield-fill')!;
    this.waveText = document.getElementById('wave-text')!;
    this.scoreText = document.getElementById('score-text')!;
    this.comboVal = document.getElementById('combo-val')!;
    this.hueState = document.getElementById('hue-state')!;
    this.hueFill = document.getElementById('hue-fill')!;
    this.muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;
    this.pauseBtn = document.getElementById('btn-pause') as HTMLButtonElement;

    this.titleOverlay = document.getElementById('title-overlay')!;
    this.boonOverlay = document.getElementById('boon-overlay')!;
    this.boonGrid = document.getElementById('boon-grid')!;
    this.pauseOverlay = document.getElementById('pause-overlay')!;
    this.gameoverOverlay = document.getElementById('gameover-overlay')!;
    this.goStats = document.getElementById('go-stats')!;

    this.waveBanner = document.getElementById('wave-banner')!;
    this.waveBannerNum = document.getElementById('wave-banner-num')!;
    this.waveBannerSub = document.getElementById('wave-banner-sub')!;
    this.worldFxLayer = document.getElementById('world-fx-layer')!;

    document.getElementById('btn-start')!.addEventListener('click', () => this.cb.onStart());
    document.getElementById('btn-retry')!.addEventListener('click', () => this.cb.onRestart());
    document.getElementById('btn-resume')!.addEventListener('click', () => this.cb.onTogglePause());
    this.muteBtn.addEventListener('click', () => this.cb.onToggleMute());
    this.pauseBtn.addEventListener('click', () => this.cb.onTogglePause());
  }

  public showWaveBanner(wave: number, label: string): void {
    this.showBanner(`WAVE ${wave}`, label);
  }

  private extraEls: Record<string, HTMLElement> | null = null;
  private itemSig = '';
  private extraOn = false;
  private lastXpTier = -1;
  private toastTimeout: number | null = null;

  public syncExtra(x: HudExtra, combo: number): void {
    const el = (this.extraEls ??= {
      dashPip: document.getElementById('dash-pip')!,
      dashFill: document.getElementById('dash-fill')!,
      timer: document.getElementById('combo-timer-fill')!,
      xpFill: document.getElementById('xp-fill')!,
      items: document.getElementById('hud-items')!,
      altPip: document.getElementById('alt-pip')!,
      altFill: document.getElementById('alt-fill')!,
    });
    el.altPip.classList.toggle('off', !x.alt);
    if (x.alt) {
      el.altPip.classList.toggle('ready', x.alt.ready);
      el.altFill.style.width = `${Math.round(Math.max(0, Math.min(1, x.alt.frac)) * 100)}%`;
      el.altPip.title = x.alt.ready ? 'Alt ability ready (Y / Q)' : `Alt ability ${x.alt.secs.toFixed(1)} s`;
    }
    const d = x.dash;
    el.dashPip.classList.toggle('ready', d.state === 'ready');
    el.dashPip.classList.toggle('cool', d.state === 'cool');
    el.dashPip.dataset.state = d.state;
    el.dashFill.style.width = `${Math.round(Math.max(0, Math.min(1, d.frac)) * 100)}%`;
    el.timer.style.width = `${Math.round(Math.max(0, Math.min(1, x.comboFrac)) * 100)}%`;
    el.timer.classList.toggle('drain', x.comboDrain);
    this.extraOn = !!x.xp;
    if (x.xp) {
      const html = `${combo}×${x.bonus > 0 ? `<span class="bonus">+${x.bonus}</span>` : ''}`;
      if (this.comboVal.innerHTML !== html) this.comboVal.innerHTML = html;
    }
    if (x.xp) {
      const th = x.xp.thresholds;
      const k = Math.min(4, x.xp.xpTier);
      const frac = k >= 4 ? 0 : Math.max(0, Math.min(1, (x.xp.carried - th[k]) / Math.max(1, th[k + 1] - th[k])));
      el.xpFill.style.width = `${Math.min(100, (k + frac) * 25).toFixed(1)}%`;
      // tier changes pop a brief toast instead of living on the HUD (MAX TIER, NEXT ... are on the pause screen)
      if (this.lastXpTier >= 0 && k > this.lastXpTier) {
        this.showToast(k >= 4 ? 'MAX TIER' : `${VIB_TIER_NAMES[k]} TIER`, `CARRIED ${x.xp.carried} XP`, HUD_TIER_COLORS[Math.min(4, k)], undefined, 1500);
      }
      this.lastXpTier = k;
    } else {
      this.lastXpTier = -1;
    }
    const sig = x.items.map((q) => q.key).join('|');
    if (sig !== this.itemSig) {
      this.itemSig = sig;
      el.items.innerHTML = '';
      for (const q of x.items) {
        const c = document.createElement('div');
        // Only timed buffs live on the HUD: Tim's round clock-frame icon + a timer sweep + a small seconds readout.
        c.className = 'item-chip buff' + (q.icon ? ' icon' : ' ph');
        c.dataset.item = q.key;
        c.style.color = q.color;
        c.title = q.name;
        const face = q.icon ? `<img src="${q.icon}" alt="" draggable="false">` : `<span class="g">${q.glyph}</span>`;
        c.innerHTML = `${face}<span class="sweep"></span><span class="bs">${q.secs ?? ''}</span>`;
        el.items.appendChild(c);
      }
    }
    for (const q of x.items) {
      const c = el.items.querySelector<HTMLElement>(`[data-item="${q.key}"]`);
      const sw = c?.querySelector<HTMLElement>('.sweep');
      if (sw) sw.style.setProperty('--p', `${(Math.max(0, Math.min(1, q.frac)) * 360).toFixed(1)}deg`);
      const bs = c?.querySelector<HTMLElement>('.bs');
      if (bs && q.secs !== undefined && bs.textContent !== String(q.secs)) bs.textContent = String(q.secs);
    }
  }

  /** Small centre-top toast (relic / buff pickups, banking, tier changes). One at a time; a new one replaces the old. */
  public showToast(title: string, sub: string, color = '#E5E1D8', icon?: string, ms = 2000): void {
    const t = document.getElementById('hud-toast')!;
    const ic = document.getElementById('toast-icon') as HTMLImageElement;
    document.getElementById('toast-title')!.textContent = title;
    document.getElementById('toast-sub')!.textContent = sub;
    document.getElementById('toast-title')!.style.color = color;
    (document.getElementById('toast-sub') as HTMLElement).style.display = sub ? '' : 'none';
    t.style.color = color;
    if (icon) { ic.src = icon; ic.hidden = false; } else ic.hidden = true;
    t.classList.add('show');
    if (this.toastTimeout !== null) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => { t.classList.remove('show'); this.toastTimeout = null; }, ms);
  }

  // ---- v0.3.2 pause inventory ----
  private pauseSig = '';
  private invSel = 0;
  private invWired = false;

  /** Fill the pause screen (relic grid, buffs, run stats). Cheap: only rebuilds the DOM when the content changed. */
  public syncPause(info: PauseInfo): void {
    const grid = document.getElementById('inv-grid')!;
    if (!this.invWired) {
      this.invWired = true;
      grid.addEventListener('focusin', (ev) => {
        const b = (ev.target as HTMLElement).closest<HTMLElement>('.inv-cell');
        if (b) this.selectRelic(Number(b.dataset.idx));
      });
      grid.addEventListener('click', (ev) => {
        const b = (ev.target as HTMLElement).closest<HTMLElement>('.inv-cell');
        if (b) this.selectRelic(Number(b.dataset.idx));
      });
    }
    document.getElementById('pause-where')!.textContent = info.where;
    const sig = JSON.stringify([info.stats.map((q) => q.value), info.relics.map((r) => r.id + r.count), info.buffs.map((b) => b.id + b.secs)]);
    if (sig === this.pauseSig) return;
    this.pauseSig = sig;
    const statsEl = document.getElementById('pause-stats')!;
    statsEl.innerHTML = info.stats.map((q) => `<div class="st ${q.cls ?? ''}" data-stat="${q.key}"><span>${q.label}</span><b>${q.value}</b></div>`).join('');
    const buffsEl = document.getElementById('pause-buffs')!;
    buffsEl.innerHTML = info.buffs.length
      ? info.buffs.map((b) => `<div class="pbuff" data-buff="${b.id}">${b.icon ? `<img src="${b.icon}" alt="">` : `<span>${b.glyph}</span>`}<span>${b.name}<br><span class="pd">${b.desc}</span></span><span class="bar"><i style="width:${Math.round(b.frac * 100)}%"></i></span><span class="pt">${b.secs}s</span></div>`).join('')
      : '<div class="pnone">none active</div>';
    document.getElementById('inv-count')!.textContent = info.relics.length ? `· ${info.relics.reduce((n, r) => n + r.count, 0)} HELD` : '';
    this.relics = info.relics;
    const focusedIdx = (document.activeElement as HTMLElement | null)?.classList.contains('inv-cell') ? Number((document.activeElement as HTMLElement).dataset.idx) : -1;
    grid.innerHTML = '';
    info.relics.forEach((r, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'inv-cell';
      b.dataset.idx = String(i);
      b.id = `inv-${r.id}`;
      b.dataset.item = r.id;
      b.style.setProperty('--rc', r.color);
      b.title = r.name;
      const face = r.icon ? `<img src="${r.icon}" alt="" draggable="false">` : `<span>${r.glyph}</span>`;
      b.innerHTML = `${face}${r.count > 1 ? `<span class="n">x${r.count}</span>` : ''}`;
      grid.appendChild(b);
      if (i === focusedIdx) b.focus();
    });
    if (!info.relics.length) grid.innerHTML = '<div class="pnone">No relics yet. Open chests to find some.</div>';
    this.selectRelic(Math.min(this.invSel, Math.max(0, info.relics.length - 1)));
  }

  private relics: PauseInfo['relics'] = [];

  private selectRelic(i: number): void {
    this.invSel = i;
    const r = this.relics[i];
    const grid = document.getElementById('inv-grid')!;
    grid.querySelectorAll('.inv-cell').forEach((c, k) => c.classList.toggle('sel', k === i));
    const name = document.getElementById('inv-name')!;
    if (!r) {
      name.textContent = 'RELICS';
      name.style.color = '';
      document.getElementById('inv-meta')!.textContent = '';
      document.getElementById('inv-desc')!.textContent = 'Relics you find in chests stack up here. Move over one to read it.';
      return;
    }
    name.textContent = r.name + (r.count > 1 ? `  ×${r.count}` : '');
    name.style.color = r.color;
    document.getElementById('inv-meta')!.textContent = `${r.rarityName}${r.count > 1 ? ` · ${r.count} STACKS` : ''}`;
    document.getElementById('inv-desc')!.textContent = r.desc;
  }

  public showBanner(title: string, label: string, ms = 1750, color?: string): void {
    this.waveBannerNum.textContent = title;
    this.waveBannerSub.textContent = label;
    this.waveBannerNum.style.color = color ?? '';
    this.waveBanner.classList.toggle('loot', !!color);
    this.waveBannerSub.style.color = color ? '#E5E1D8' : '';
    this.waveBanner.classList.add('show');
    if (this.bannerTimeout !== null) {
      window.clearTimeout(this.bannerTimeout);
    }
    this.bannerTimeout = window.setTimeout(() => {
      this.waveBanner.classList.remove('show');
      this.bannerTimeout = null;
    }, ms);
  }

  public showBoons(boons: BoonDef[]): void {
    this.currentBoons = boons;
    this.boonGrid.innerHTML = '';

    boons.forEach((b, idx) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'boon-card';
      card.style.borderColor = b.accentCss;

      const bar = document.createElement('div');
      bar.className = 'boon-bar';
      bar.style.backgroundColor = b.accentCss;

      const keyTag = document.createElement('div');
      keyTag.className = 'boon-key';
      keyTag.textContent = `[${idx + 1}]`;

      const title = document.createElement('div');
      title.className = 'boon-title';
      title.textContent = b.title;

      const desc = document.createElement('div');
      desc.className = 'boon-desc';
      desc.textContent = b.subtitle;

      card.append(bar, keyTag, title, desc);
      card.addEventListener('click', () => this.cb.onPickBoon(b.id));
      this.boonGrid.appendChild(card);
    });

    this.boonOverlay.classList.add('show');
  }

  public hideBoons(): void {
    this.boonOverlay.classList.remove('show');
    this.currentBoons = [];
  }

  public getCurrentBoonIdByIndex(idx: number): string | null {
    return this.currentBoons[idx]?.id ?? null;
  }

  public spawnFloatingText(x: number, y: number, z: number, text: string, color: string, cls?: string): void {
    const el = document.createElement('div');
    el.className = cls ? `float-dmg ${cls}` : 'float-dmg';
    el.textContent = text;
    el.style.color = color;
    this.worldFxLayer.appendChild(el);
    this.floatingTexts.push({
      el,
      worldPos: new THREE.Vector3(x, y, z),
      age: 0,
      duration: 0.62,
    });
  }

  public clearWorldFx(): void {
    for (const ft of this.floatingTexts) ft.el.remove();
    this.floatingTexts = [];
    for (const bar of this.enemyBars.values()) bar.wrap.remove();
    this.enemyBars.clear();
  }

  public updateWorldProjections(
    dt: number,
    camera: THREE.Camera,
    viewW: number,
    viewH: number,
    enemyList: Array<{ id: number; x: number; y: number; z: number; hp: number; maxHp: number; damaged: boolean }>
  ): void {
    const proj = new THREE.Vector3();

    // Floating damage/callout texts
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.age += dt;
      if (ft.age >= ft.duration) {
        ft.el.remove();
        this.floatingTexts.splice(i, 1);
        continue;
      }
      const p = ft.age / ft.duration;
      proj.copy(ft.worldPos);
      proj.y += p * 1.45;
      proj.project(camera);
      if (proj.z > 1) {
        ft.el.style.display = 'none';
      } else {
        ft.el.style.display = 'block';
        const sx = (proj.x * 0.5 + 0.5) * viewW;
        const sy = (-proj.y * 0.5 + 0.5) * viewH;
        ft.el.style.left = `${sx}px`;
        ft.el.style.top = `${sy}px`;
        ft.el.style.opacity = `${Math.max(0, 1 - p * p)}`;
      }
    }

    // Enemy HP bars
    const activeIds = new Set<number>();
    for (const e of enemyList) {
      if (!e.damaged) continue;
      activeIds.add(e.id);
      let bar = this.enemyBars.get(e.id);
      if (!bar) {
        const wrap = document.createElement('div');
        wrap.className = 'enemy-hp-wrap';
        const fill = document.createElement('div');
        fill.className = 'enemy-hp-fill';
        wrap.appendChild(fill);
        this.worldFxLayer.appendChild(wrap);
        bar = { wrap, fill };
        this.enemyBars.set(e.id, bar);
      }
      proj.set(e.x, e.y, e.z).project(camera);
      if (proj.z > 1) {
        bar.wrap.style.display = 'none';
      } else {
        bar.wrap.style.display = 'block';
        bar.wrap.style.left = `${(proj.x * 0.5 + 0.5) * viewW}px`;
        bar.wrap.style.top = `${(-proj.y * 0.5 + 0.5) * viewH}px`;
        bar.fill.style.width = `${Math.max(0, Math.min(100, (e.hp / e.maxHp) * 100))}%`;
      }
    }

    for (const [id, bar] of this.enemyBars.entries()) {
      if (!activeIds.has(id)) {
        bar.wrap.remove();
        this.enemyBars.delete(id);
      }
    }
  }

  public sync(snap: GameStateSnapshot, shieldThreshold: number): void {
    const onTitle = snap.screen === 'title';
    this.hudTop.style.display = onTitle || snap.screen === 'dead' ? 'none' : 'flex';
    this.titleOverlay.classList.toggle('show', onTitle && this.menuVisible);
    this.pauseOverlay.classList.toggle('show', snap.paused && snap.screen === 'playing');
    this.gameoverOverlay.classList.toggle('show', snap.screen === 'gameover');

    if (snap.screen === 'gameover') {
      this.goStats.innerHTML =
        `Wave Reached: <b>${snap.wave}</b><br>` +
        `Peak Combo: <b>${snap.maxCombo}x</b><br>` +
        `Score: <b>${snap.score}</b> &nbsp;•&nbsp; Best: <b>${snap.bestScore}</b>`;
    }

    {
      // v0.3.6 numeric HP bar: HP fill + glaze overshield segment (the bar spans max HP + overshield).
      const hp = Math.max(0, Math.ceil(snap.player.hp));
      const mx = Math.max(1, snap.player.maxHp);
      const os = Math.max(0, snap.player.overshield ?? 0);
      const span = Math.max(mx, hp + os);
      const hw = (hp / span) * 100;
      this.hpFill.style.width = `${hw.toFixed(1)}%`;
      this.osFill.style.left = `${hw.toFixed(1)}%`;
      this.osFill.style.width = `${((os / span) * 100).toFixed(1)}%`;
      const t = `HP ${hp}/${mx}${os > 0 ? ` +${os}` : ''}`;
      if (this.hpText.textContent !== t) this.hpText.textContent = t;
    }

    if (snap.shieldActive) {
      this.shieldPip.classList.add('ready');
      this.shieldPip.title = 'Color shield ready';
      this.shieldFill.style.width = '100%';
    } else {
      const steps = Math.min(shieldThreshold, Math.round(snap.shieldCharge * shieldThreshold));
      this.shieldPip.classList.remove('ready');
      this.shieldPip.title = `Color shield ${steps}/${shieldThreshold}`;
      this.shieldFill.style.width = `${Math.round(Math.max(0, Math.min(1, snap.shieldCharge)) * 100)}%`;
    }

    const wt = `WAVE ${snap.wave} · ${snap.enemiesAlive} FOES`;
    if (this.waveText.textContent !== wt) this.waveText.textContent = wt;
    const sc = String(snap.score);
    if (this.scoreText.textContent !== sc) this.scoreText.textContent = sc;

    if (!this.extraOn) this.comboVal.textContent = `${snap.combo}×`;
    this.comboVal.style.color = snap.combo >= 8 ? '#FF2A3A' : snap.combo >= 3 ? '#F4A261' : '#E5E1D8';
    if (snap.combo > this.lastCombo && snap.combo > 0) {
      this.comboVal.style.transform = 'scale(1.15)';
      window.setTimeout(() => {
        this.comboVal.style.transform = 'scale(1)';
      }, 120);
    }
    this.lastCombo = snap.combo;

    // Harbor saturation meter = the live vibrance level (same value that colours the world), named by tier.
    const pct = Math.round(snap.vibrancy * 100);
    const tier = Math.max(0, Math.min(VIB_TIER_NAMES.length - 1, snap.vibTier));
    const tierColor = HUD_TIER_COLORS[tier];
    this.hueFill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    this.hueState.textContent = VIB_TIER_NAMES[tier];
    this.hueState.title = `${pct}%`;
    this.hueState.style.color = tierColor;
    this.hueFill.style.backgroundColor = tierColor;

    this.muteBtn.textContent = snap.muted ? 'SOUND: OFF' : 'SOUND: ON';
    this.pauseBtn.textContent = snap.paused ? '▶' : 'II';
  }
}
