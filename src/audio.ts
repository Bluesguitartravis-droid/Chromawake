export type SfxKey =
  | 'slash'
  | 'hit'
  | 'paint_splash'
  | 'dash'
  | 'jump'
  | 'telegraph'
  | 'shield_up'
  | 'shield_break'
  | 'snare'
  | 'hurt'
  | 'wave_clear'
  | 'ui_click';

const SFX_KEYS: SfxKey[] = [
  'slash',
  'hit',
  'paint_splash',
  'dash',
  'jump',
  'telegraph',
  'shield_up',
  'shield_break',
  'snare',
  'hurt',
  'wave_clear',
  'ui_click',
];

export class SoundManager {
  private ctx: AudioContext | null = null;
  private buffers = new Map<SfxKey, AudioBuffer>();
  private bgmBuffer: AudioBuffer | null = null;
  private bgmSource: AudioBufferSourceNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private loadingPromise: Promise<void> | null = null;
  private unlocked = false;
  public muted = false;
  private resumePending = false;
  private hooksInstalled = false;

  /** Resume a suspended context without blocking; at most one request in flight. */
  private resumeIfSuspended(): void {
    const ctx = this.ctx;
    if (!ctx || this.resumePending || ctx.state === 'running' || ctx.state === 'closed') return;
    this.resumePending = true;
    ctx.resume().then(
      () => {
        this.resumePending = false;
      },
      () => {
        this.resumePending = false;
      }
    );
  }

  /** Wire context resume to page lifecycle and the first user input (keyboard, pointer, gamepad button). */
  public installResumeHooks(): void {
    if (this.hooksInstalled) return;
    this.hooksInstalled = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.resumeIfSuspended();
    });
    window.addEventListener('pageshow', () => this.resumeIfSuspended());

    let padTimer = 0;
    const onFirstInput = (): void => {
      window.removeEventListener('keydown', onFirstInput);
      window.removeEventListener('pointerdown', onFirstInput);
      if (padTimer) window.clearInterval(padTimer);
      this.unlock();
    };
    window.addEventListener('keydown', onFirstInput);
    window.addEventListener('pointerdown', onFirstInput);
    padTimer = window.setInterval(() => {
      let pads: (Gamepad | null)[] = [];
      try {
        pads = Array.from(navigator.getGamepads?.() ?? []);
      } catch {
        return;
      }
      for (const p of pads) {
        if (p && p.buttons.some((b) => b.pressed)) {
          onFirstInput();
          return;
        }
      }
    }, 100);
  }

  public getDebugInfo(): { state: string | null; sampleRate: number | null; baseLatency: number | null; outputLatency: number | null } {
    const c = this.ctx as (AudioContext & { outputLatency?: number }) | null;
    if (!c) return { state: null, sampleRate: null, baseLatency: null, outputLatency: null };
    return {
      state: c.state ?? null,
      sampleRate: c.sampleRate ?? null,
      baseLatency: typeof c.baseLatency === 'number' ? c.baseLatency : null,
      outputLatency: typeof c.outputLatency === 'number' ? c.outputLatency : null,
    };
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.muted ? 0 : 0.34;
      this.bgmGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.muted ? 0 : 0.62;
      this.sfxGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    if (!this.unlocked) {
      this.unlocked = true;
      void this.preloadAll().then(() => {
        this.startBgm();
      });
    }
  }

  private async preloadAll(): Promise<void> {
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = (async () => {
      if (!this.ctx) return;
      const tasks: Promise<void>[] = [];

      tasks.push(
        this.fetchDecode('assets/audio/bgm_harbor.wav').then((buf) => {
          if (buf) this.bgmBuffer = buf;
        })
      );

      for (const key of SFX_KEYS) {
        tasks.push(
          this.fetchDecode(`assets/audio/${key}.wav`).then((buf) => {
            if (buf) this.buffers.set(key, buf);
          })
        );
      }

      await Promise.all(tasks);
    })();
    return this.loadingPromise;
  }

  private async fetchDecode(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const arr = await resp.arrayBuffer();
      return await this.ctx.decodeAudioData(arr);
    } catch {
      return null;
    }
  }

  public startBgm(): void {
    if (!this.ctx || !this.bgmBuffer || !this.bgmGain || this.bgmSource) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.bgmBuffer;
      src.loop = true;
      src.connect(this.bgmGain);
      src.start(0);
      this.bgmSource = src;
    } catch {
      // Ignore autoplay blocks
    }
  }

  public play(key: SfxKey, volume = 1.0, detuneCents = 0): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    const buf = this.buffers.get(key);
    if (!buf) return;
    try {
      if (this.ctx.state === 'suspended') this.resumeIfSuspended();
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      if (detuneCents !== 0 && src.detune) {
        src.detune.value = detuneCents;
      }
      const gain = this.ctx.createGain();
      gain.gain.value = volume;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(0);
    } catch {
      // Ignore playback errors
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.bgmGain && this.ctx) {
      this.bgmGain.gain.setTargetAtTime(muted ? 0 : 0.34, this.ctx.currentTime, 0.04);
    }
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(muted ? 0 : 0.62, this.ctx.currentTime, 0.04);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }
}

export const soundManager = new SoundManager();
soundManager.installResumeHooks();
