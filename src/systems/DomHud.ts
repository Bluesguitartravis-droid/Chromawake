import * as THREE from 'three';
import { VIB_TIER_NAMES } from './Vibrance';
import { BoonDef, GameStateSnapshot } from '../types';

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
  xp: { carried: number; thresholds: number[]; xpTier: number } | null;
  items: { key: string; glyph: string; name: string; count: number; color: string; buff: boolean; frac: number; rarity?: 'common' | 'uncommon' | 'legendary'; icon?: string; secs?: number }[];
}

export class DomHud {
  private cb: HudCallbacks;

  private hudTop: HTMLElement;
  private hpDiamonds: HTMLDivElement[] = [];
  private shieldText: HTMLElement;
  private shieldFill: HTMLElement;
  private waveText: HTMLElement;
  private scoreText: HTMLElement;
  private comboVal: HTMLElement;
  private hueState: HTMLElement;
  private hueFill: HTMLElement;
  private muteBtn: HTMLButtonElement;
  private pauseBtn: HTMLButtonElement;

  private titleOverlay: HTMLElement;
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
    const hpRow = document.getElementById('hp-row')!;
    hpRow.innerHTML = '';
    for (let i = 0; i < 5; i++) {
      const d = document.createElement('div');
      d.className = 'hp-diamond active';
      hpRow.appendChild(d);
      this.hpDiamonds.push(d);
    }

    this.shieldText = document.getElementById('shield-text')!;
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

  public syncExtra(x: HudExtra, combo: number): void {
    const el = (this.extraEls ??= {
      dashText: document.getElementById('dash-text')!,
      dashFill: document.getElementById('dash-fill')!,
      timer: document.getElementById('combo-timer-fill')!,
      xpFill: document.getElementById('xp-fill')!,
      xpNext: document.getElementById('xp-next')!,
      items: document.getElementById('hud-items')!,
    });
    const d = x.dash;
    const dt = d.state === 'ready' ? 'DASH READY' : d.state === 'charging' ? `CHARGE ${Math.round(d.frac * 100)}%` : d.state === 'dashing' ? 'DASHING' : 'DASH …';
    if (el.dashText.textContent !== dt) el.dashText.textContent = dt;
    el.dashText.classList.toggle('cool', d.state === 'cool');
    el.dashFill.style.width = `${Math.round(Math.max(0, Math.min(1, d.frac)) * 100)}%`;
    el.timer.style.width = `${Math.round(Math.max(0, Math.min(1, x.comboFrac)) * 100)}%`;
    el.timer.classList.toggle('drain', x.comboDrain);
    this.extraOn = !!x.xp;
    if (x.xp) {
      const html = `${combo}× COMBO${x.bonus > 0 ? `<span class="bonus">+${x.bonus}</span>` : ''}`;
      if (this.comboVal.innerHTML !== html) this.comboVal.innerHTML = html;
    }
    if (x.xp) {
      const th = x.xp.thresholds;
      const k = Math.min(4, x.xp.xpTier);
      const frac = k >= 4 ? 0 : Math.max(0, Math.min(1, (x.xp.carried - th[k]) / Math.max(1, th[k + 1] - th[k])));
      el.xpFill.style.width = `${Math.min(100, (k + frac) * 25).toFixed(1)}%`;
      const nx = k >= 4 ? 'MAX TIER' : `NEXT ${th[k + 1]}`;
      if (el.xpNext.textContent !== nx) el.xpNext.textContent = nx;
    }
    const sig = x.items.map((q) => `${q.key}:${q.count}`).join('|');
    if (sig !== this.itemSig) {
      this.itemSig = sig;
      el.items.innerHTML = '';
      for (const q of x.items) {
        const c = document.createElement('div');
        // v0.3.0: Tim's painted icon (rim baked in) or a placeholder plate with a rarity rim; the xN badge is HUD-side,
        // inside the icon's reserved bottom-right zone (x >= 86, y >= 100 of 128); legendaries get a subtle pulse ring.
        c.className = 'item-chip' + (q.buff ? ' buff' : '') + (q.icon ? ' icon' : ' ph') + (q.rarity ? ` r-${q.rarity}` : '');
        c.dataset.item = q.key;
        c.style.color = q.color;
        c.title = q.name;
        const face = q.icon ? `<img src="${q.icon}" alt="" draggable="false">` : `<span class="g">${q.glyph}</span>`;
        // v0.3.1: buff chips (round clock frame) show no stack badge; instead a HUD-side timer sweep + a small seconds readout.
        c.innerHTML = q.buff
          ? `${face}<span class="sweep"></span><span class="bs">${q.secs ?? ''}</span>`
          : `${face}${q.count > 1 ? `<span class="n">x${q.count}</span>` : ''}`;
        el.items.appendChild(c);
      }
    }
    for (const q of x.items) {
      if (!q.buff) continue;
      const c = el.items.querySelector<HTMLElement>(`[data-item="${q.key}"]`);
      const sw = c?.querySelector<HTMLElement>('.sweep');
      if (sw) sw.style.setProperty('--p', `${(Math.max(0, Math.min(1, q.frac)) * 360).toFixed(1)}deg`);
      const bs = c?.querySelector<HTMLElement>('.bs');
      if (bs && q.secs !== undefined && bs.textContent !== String(q.secs)) bs.textContent = String(q.secs);
    }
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
    this.hudTop.style.display = onTitle ? 'none' : 'flex';
    this.titleOverlay.classList.toggle('show', onTitle);
    this.pauseOverlay.classList.toggle('show', snap.paused && snap.screen === 'playing');
    this.gameoverOverlay.classList.toggle('show', snap.screen === 'gameover');

    if (snap.screen === 'gameover') {
      this.goStats.innerHTML =
        `Wave Reached: <b>${snap.wave}</b><br>` +
        `Peak Combo: <b>${snap.maxCombo}x</b><br>` +
        `Score: <b>${snap.score}</b> &nbsp;•&nbsp; Best: <b>${snap.bestScore}</b>`;
    }

    if (snap.player.maxHp !== this.hpDiamonds.length) {
      // Max HP can change (Islands upgrades): rebuild the diamond row.
      const hpRow = document.getElementById('hp-row')!;
      while (this.hpDiamonds.length < snap.player.maxHp) {
        const d = document.createElement('div');
        d.className = 'hp-diamond active';
        hpRow.appendChild(d);
        this.hpDiamonds.push(d);
      }
      while (this.hpDiamonds.length > snap.player.maxHp) this.hpDiamonds.pop()!.remove();
    }
    for (let i = 0; i < this.hpDiamonds.length; i++) {
      this.hpDiamonds[i].classList.toggle('active', i < snap.player.hp);
    }

    if (snap.shieldActive) {
      this.shieldText.textContent = 'SHIELD READY';
      this.shieldText.classList.add('ready');
      this.shieldFill.style.width = '100%';
      this.shieldFill.style.backgroundColor = '#FF2A3A';
    } else {
      const steps = Math.min(shieldThreshold, Math.round(snap.shieldCharge * shieldThreshold));
      this.shieldText.textContent = `SHIELD ${steps}/${shieldThreshold}`;
      this.shieldText.classList.remove('ready');
      this.shieldFill.style.width = `${Math.round(Math.max(0, Math.min(1, snap.shieldCharge)) * 100)}%`;
      this.shieldFill.style.backgroundColor = '#F4A261';
    }

    this.waveText.textContent = `WAVE ${snap.wave} • ${snap.enemiesAlive} FOES`;
    this.scoreText.textContent = `SCORE ${snap.score}`;

    if (!this.extraOn) this.comboVal.textContent = `${snap.combo}x COMBO`;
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
    this.hueState.textContent = `${VIB_TIER_NAMES[tier]} ${pct}%`;
    this.hueState.style.color = tierColor;
    this.hueFill.style.backgroundColor = tierColor;

    this.muteBtn.textContent = snap.muted ? 'MUTE' : 'SFX';
    this.muteBtn.classList.toggle('muted', snap.muted);
    this.pauseBtn.textContent = snap.paused ? '▶' : 'II';
  }
}
