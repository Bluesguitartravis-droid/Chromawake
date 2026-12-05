// Corner diagnostics overlay (fps, frame times, enemies, pad source, haptics path, audio latency).
// Off by default; toggled by pad Select / F3 / the wrapper's "chromawake-select" event. Text updates ~4x/second.
import { getHapticsInfo } from './haptics';

export interface DiagInfo {
  enemies: number;
  dash: string;
  padConnected: boolean;
  audio: { baseLatency: number | null; outputLatency: number | null; state: string | null };
}

const UPDATE_MS = 250;
const TOGGLE_DEBOUNCE_MS = 250;

export class DiagOverlay {
  private el: HTMLDivElement;
  private visible = false;
  private lastToggle = -1e9;
  private lastUpdate = 0;
  private lastFrame = 0;
  private fpsEma = 0;
  private times: { t: number; ms: number }[] = [];
  private calls = 0;
  private tris = 0;
  private callPeaks: { t: number; v: number }[] = [];

  constructor() {
    const el = document.createElement('div');
    el.id = 'diag-overlay';
    el.style.cssText =
      'position:fixed;left:8px;bottom:8px;z-index:60;display:none;pointer-events:none;white-space:pre;' +
      'font:11px/1.35 ui-monospace,Menlo,Consolas,monospace;color:#d8f5c8;background:rgba(10,12,10,.72);' +
      'padding:6px 8px;border:1px solid rgba(216,245,200,.35);border-radius:3px;';
    document.body.appendChild(el);
    this.el = el;
  }

  public get isVisible(): boolean {
    return this.visible;
  }

  /** Debounced so a Select press that arrives via two routes (Gamepad API + native event) toggles once. */
  public toggle(): void {
    const now = performance.now();
    if (now - this.lastToggle < TOGGLE_DEBOUNCE_MS) return;
    this.lastToggle = now;
    this.visible = !this.visible;
    this.el.style.display = this.visible ? 'block' : 'none';
    this.lastUpdate = 0;
    this.times.length = 0;
    this.callPeaks.length = 0;
    this.lastFrame = 0;
  }

  /**
   * Call immediately after renderer.render() with renderer.info.render.calls / .triangles. three resets these at the
   * start of every render() (autoReset), so reading right after render gives exactly the frame just drawn
   * (shadow pass included). Does nothing while hidden.
   */
  public sampleRender(now: number, calls: number, triangles: number): void {
    if (!this.visible) return;
    this.calls = calls;
    this.tris = triangles;
    this.callPeaks.push({ t: now, v: calls });
    while (this.callPeaks.length && now - this.callPeaks[0].t > 1000) this.callPeaks.shift();
  }

  /** Call once per rendered frame with the rAF timestamp. Does nothing while hidden. */
  public frame(now: number): void {
    if (!this.visible) return;
    if (this.lastFrame > 0) {
      const ms = now - this.lastFrame;
      this.times.push({ t: now, ms });
      this.fpsEma = this.fpsEma === 0 ? 1000 / ms : this.fpsEma + (1000 / ms - this.fpsEma) * 0.08;
    }
    this.lastFrame = now;
    while (this.times.length && now - this.times[0].t > 1000) this.times.shift();
  }

  /** Call once per frame; only touches the DOM about every 250 ms and only when visible. */
  public update(now: number, getInfo: () => DiagInfo): void {
    if (!this.visible || now - this.lastUpdate < UPDATE_MS) return;
    this.lastUpdate = now;
    let sum = 0;
    let worst = 0;
    for (const f of this.times) {
      sum += f.ms;
      if (f.ms > worst) worst = f.ms;
    }
    const avg = this.times.length ? sum / this.times.length : 0;
    let peak = 0;
    for (const c of this.callPeaks) if (c.v > peak) peak = c.v;
    const info = getInfo();
    const h = getHapticsInfo();
    const padSrc = (window as unknown as { __padSource?: string }).__padSource;
    const pad = padSrc === 'native' ? 'native bridge' : padSrc === 'web' || info.padConnected ? 'web Gamepad API' : 'none';
    const f1 = (v: number | null): string => (v === null ? 'n/a' : (v * 1000).toFixed(1) + 'ms');
    this.el.textContent =
      `fps ${this.fpsEma.toFixed(0)}  frame avg ${avg.toFixed(1)}ms  worst ${worst.toFixed(1)}ms\n` +
      `draw calls ${this.calls} (peak ${peak}/s)  tris ${this.tris}\n` +
      `enemies ${info.enemies}  dash ${info.dash}\n` +
      `pad ${pad}\n` +
      `haptics ${h.available} (fired native ${h.nativeFired} / actuator ${h.actuatorFired})\n` +
      `audio ${info.audio.state ?? 'n/a'} base ${f1(info.audio.baseLatency)} out ${f1(info.audio.outputLatency)}`;
  }

  /** Current text (for tests). */
  public get text(): string {
    return this.el.textContent ?? '';
  }
}
