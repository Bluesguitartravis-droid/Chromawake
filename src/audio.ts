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

/** ISLANDS pack one-shots (Andy, audio-staging/islands): flat assets/audio/<key>.wav, loaded on first ISLANDS entry. */
export const ISLAND_SFX_KEYS = [
  'jump_island', 'land_soft', 'land_hard', 'pit_fall',
  'step_stone_1', 'step_stone_2', 'step_stone_3', 'step_stone_4',
  'step_grass_1', 'step_grass_2', 'step_grass_3', 'step_grass_4',
  'call_bird_1', 'call_bird_2', 'call_bird_3', 'call_creature_1', 'call_creature_2',
  'shrine_bank', 'upgrade_buy', 'menu_move', 'menu_confirm',
  'recall_teleport', 'recall_interrupt',
  'chest_open', 'crate_break', 'xp_pickup',
  'boss_arrive', 'boss_shock_charge', 'boss_shock_impact', 'boss_defeat', 'new_home',
] as const;
/** v0.2.9 Ogg Vorbis one-shots: ISLANDS one-shots that ship as .ogg (Andy, audio-staging/islands). Loaded with the ISLANDS pack, into
 * the same one-shot buffer map, so play() and pendingCues treat them like the WAV one-shots. */
export const ISLAND_OGG_ONESHOT_KEYS = ['masterpiece'] as const;
export type IslandSfxKey = (typeof ISLAND_SFX_KEYS)[number] | (typeof ISLAND_OGG_ONESHOT_KEYS)[number];
/** ISLANDS loops: assets/audio/<key>.ogg. */
export const LOOP_KEYS = ['amb_island', 'amb_home', 'amb_layer_1', 'amb_layer_2', 'amb_layer_3', 'recall_channel', 'portal_hum'] as const;
export type LoopKey = (typeof LOOP_KEYS)[number];
/** Suggested loop gains from AUDIO_NOTES.md (before the ambient bus). */
export const LOOP_GAIN: Record<LoopKey, number> = { amb_island: 1.0, amb_home: 1.0, amb_layer_1: 0.7, amb_layer_2: 0.75, amb_layer_3: 0.8, recall_channel: 0.8, portal_hum: 0.7 };
const AMB_BUS = 0.5;

interface LoopHandle {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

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

export interface CueDef {
  file: string | null;
  fallback: SfxKey | null;
  volume: number;
  detune: number;
  loop?: boolean;
}

export class SoundManager {
  private cues = new Map<string, CueDef>();
  private ambGain: GainNode | null = null;
  private loopFiles: Partial<Record<LoopKey, string>> = {};
  private loopBuffers = new Map<LoopKey, AudioBuffer>();
  private islandPackPromise: Promise<void> | null = null;
  private ambLoops = new Map<LoopKey, LoopHandle>();
  private ambTargets: Partial<Record<LoopKey, number>> = {};
  private recall: LoopHandle | null = null;
  private duckUntil = 0;
  /** Debug/test: recent cue requests (key, whether a decoded buffer existed, ctx time). */
  public readonly cueLog: { key: string; loaded: boolean; t: number; vol?: number; detune?: number }[] = [];
  public recallStops = 0;

  private cueBuffers = new Map<string, AudioBuffer>();

  private ctx: AudioContext | null = null;
  private buffers = new Map<string, AudioBuffer>();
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

      this.ambGain = this.ctx.createGain();
      this.ambGain.gain.value = this.muted ? 0 : AMB_BUS;
      this.ambGain.connect(this.ctx.destination);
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
      await this.loadCueFiles();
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

  public play(key: SfxKey | IslandSfxKey, volume = 1.0, detuneCents = 0): void {
    this.logCue(key, this.buffers.has(key), volume, detuneCents);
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

  private logCue(key: string, loaded: boolean, vol?: number, detune?: number): void {
    this.cueLog.push({ key, loaded, t: this.ctx ? this.ctx.currentTime : 0, vol, detune });
    if (this.cueLog.length > 300) this.cueLog.splice(0, this.cueLog.length - 300);
  }

  /** Decode the ISLANDS pack (31 one-shot WAVs + 7 ogg loops) once, on first ISLANDS entry (not at boot). */
  public loadIslandPack(): Promise<void> {
    if (this.islandPackPromise) return this.islandPackPromise;
    if (!this.ctx) return Promise.resolve();
    this.islandPackPromise = (async () => {
      const tasks: Promise<void>[] = [];
      for (const key of ISLAND_SFX_KEYS) {
        tasks.push(this.fetchDecode(`assets/audio/${key}.wav`).then((b) => void (b && this.buffers.set(key, b))));
      }
      for (const key of LOOP_KEYS) {
        tasks.push(this.fetchDecode(this.loopFiles[key] ?? `assets/audio/${key}.ogg`).then((b) => void (b && this.loopBuffers.set(key, b))));
      }
      // ogg one-shots: same fetch + decodeAudioData path as the ogg loops, stored as one-shots
      for (const key of ISLAND_OGG_ONESHOT_KEYS) {
        tasks.push(
          this.fetchDecode(`assets/audio/${key}.ogg`).then((b) => {
            if (!b) return;
            this.buffers.set(key, b);
            if (this.cues.has(key)) this.cueBuffers.set(key, b); // same decode also backs the registry cue
          })
        );
      }
      await Promise.all(tasks);
      if (Object.keys(this.ambTargets).length) this.ensureAmbience();
    })();
    return this.islandPackPromise;
  }

  public audioDebug(): Record<string, unknown> {
    const gains: Record<string, number> = {};
    for (const [k, h] of this.ambLoops) gains[k] = Number(h.gain.gain.value.toFixed(3));
    return {
      ctx: this.ctx?.state ?? null,
      oneShotsLoaded: ISLAND_SFX_KEYS.filter((k) => this.buffers.has(k)).length,
      oggOneShotsLoaded: ISLAND_OGG_ONESHOT_KEYS.filter((k) => this.buffers.has(k)),
      loopsLoaded: LOOP_KEYS.filter((k) => this.loopBuffers.has(k)),
      loopsPlaying: [...this.ambLoops.keys()],
      ambTargets: { ...this.ambTargets },
      ambGains: gains,
      vibLevel: Number(this.vibLevel.toFixed(3)),
      layerTargets: { amb_layer_1: this.ambGainFor('amb_layer_1'), amb_layer_2: this.ambGainFor('amb_layer_2'), amb_layer_3: this.ambGainFor('amb_layer_3') },
      ambBus: this.ambGain ? Number(this.ambGain.gain.value.toFixed(3)) : null,
      bgmBus: this.bgmGain ? Number(this.bgmGain.gain.value.toFixed(3)) : null,
      ducked: this.ctx ? this.ctx.currentTime < this.duckUntil : false,
      recallActive: !!this.recall,
      recallStops: this.recallStops,
      cues: [...this.cues.keys()].map((k) => ({ cue: k, source: this.cueSource(k) })),
    };
  }

  /**
   * ISLANDS ambience: amb_island + amb_layer_1..3 start together (pulse grids stay locked) and keep running;
   * only gains move. home = crossfade to amb_home; tier 0..3 stacks layers; null = stop everything.
   */
  private vibLevel = 0;
  private vibStep = -1;

  /**
   * Vibrance -> ambience intensity: amb_layer_1..3 swell from 0.55x (bleached) to 1.45x (richly painted) of their tier gain.
   * Quantised to 0.05 steps so the gain automation is only re-issued a handful of times per tier change.
   */
  public setVibrance(level: number): void {
    this.vibLevel = level;
    const step = Math.round(level * 20);
    if (step === this.vibStep) return;
    this.vibStep = step;
    if (!this.ctx || !Object.keys(this.ambTargets).length) return;
    const t = this.ctx.currentTime;
    for (const k of ['amb_layer_1', 'amb_layer_2', 'amb_layer_3'] as const) {
      const h = this.ambLoops.get(k);
      if (!h || !(this.ambTargets[k])) continue;
      h.gain.gain.cancelScheduledValues(t);
      h.gain.gain.setTargetAtTime(this.ambGainFor(k), t, 0.6);
    }
  }
  private ambGainFor(k: LoopKey): number {
    const base = this.ambTargets[k] ?? 0;
    return k === 'amb_layer_1' || k === 'amb_layer_2' || k === 'amb_layer_3' ? base * (0.55 + 0.9 * this.vibLevel) : base;
  }

  public setIslandAmbience(state: { home: boolean; tier: number } | null): void {
    if (!state) {
      this.ambTargets = {};
      for (const h of this.ambLoops.values()) this.stopLoop(h, 0.3);
      this.ambLoops.clear();
      return;
    }
    const eq = (on: boolean, k: LoopKey) => (on ? LOOP_GAIN[k] : 0);
    const away = !state.home;
    const next: Partial<Record<LoopKey, number>> = {
      amb_home: eq(state.home, 'amb_home'),
      amb_island: eq(away, 'amb_island'),
      amb_layer_1: eq(away && state.tier >= 1, 'amb_layer_1'),
      amb_layer_2: eq(away && state.tier >= 2, 'amb_layer_2'),
      amb_layer_3: eq(away && state.tier >= 3, 'amb_layer_3'),
    };
    const changed = (Object.keys(next) as LoopKey[]).some((k) => next[k] !== this.ambTargets[k]);
    this.ambTargets = next;
    this.ensureAmbience();
    if (!changed || !this.ctx) return;
    const t = this.ctx.currentTime;
    for (const [k, h] of this.ambLoops) {
      h.gain.gain.cancelScheduledValues(t);
      h.gain.gain.setTargetAtTime(this.ambGainFor(k), t, k === 'amb_home' || k === 'amb_island' ? 0.5 : 0.8);
    }
  }

  private ensureAmbience(): void {
    if (!this.ctx || !this.ambGain || this.ambLoops.size) return;
    const keys: LoopKey[] = ['amb_home', 'amb_island', 'amb_layer_1', 'amb_layer_2', 'amb_layer_3'];
    if (!keys.every((k) => this.loopBuffers.has(k))) return;
    const t0 = this.ctx.currentTime + 0.05;
    for (const k of keys) {
      const h = this.makeLoop(k, this.ambGain, 0);
      if (!h) continue;
      h.src.start(t0);
      h.gain.gain.setTargetAtTime(this.ambGainFor(k), t0, 0.5);
      this.ambLoops.set(k, h);
    }
  }

  private makeLoop(k: LoopKey, bus: AudioNode, gain: number): LoopHandle | null {
    const buf = this.loopBuffers.get(k);
    if (!buf || !this.ctx) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(bus);
    return { src, gain: g };
  }

  private stopLoop(h: LoopHandle, tc: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    try {
      h.gain.gain.cancelScheduledValues(t);
      h.gain.gain.setTargetAtTime(0, t, tc);
      h.src.stop(t + tc * 6);
    } catch {
      // ignore
    }
  }

  /** Recall channel: rising loop on the SFX bus, gain 0 -> 1 over the 2 s hold. Returns false if not loaded. */
  public startRecallChannel(holdSeconds = 2.0): boolean {
    this.logCue('recall_channel', this.loopBuffers.has('recall_channel'));
    if (this.recall || !this.ctx || !this.sfxGain || this.muted) return !!this.recall;
    const h = this.makeLoop('recall_channel', this.sfxGain, 0);
    if (!h) return false;
    const t = this.ctx.currentTime;
    h.gain.gain.setValueAtTime(0, t);
    h.gain.gain.linearRampToValueAtTime(LOOP_GAIN.recall_channel, t + holdSeconds);
    if (h.src.detune) {
      h.src.detune.setValueAtTime(0, t);
      h.src.detune.linearRampToValueAtTime(300, t + holdSeconds);
    }
    h.src.start(t);
    this.recall = h;
    return true;
  }

  /** Stop the recall loop (interrupt: 15 ms, complete: ~50 ms). Safe to call when nothing is playing. */
  public stopRecallChannel(tc = 0.015): void {
    const h = this.recall;
    this.recall = null;
    if (!h) return;
    this.recallStops++;
    this.stopLoop(h, tc);
  }

  public isRecallChannelActive(): boolean {
    return !!this.recall;
  }

  /** Duck ambience + music under a boss stinger, restoring after `seconds`. */
  public duck(seconds: number): void {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    this.duckUntil = Math.max(this.duckUntil, t + seconds);
    for (const [g, normal] of [[this.ambGain, AMB_BUS], [this.bgmGain, 0.34]] as [GainNode | null, number][]) {
      if (!g) continue;
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(0.15 * normal, t, 0.05);
      g.gain.setTargetAtTime(normal, this.duckUntil, 0.6);
    }
  }

  /** Loop file paths / gains from the asset registry. */
  public registerLoops(loops: Partial<Record<LoopKey, { file: string; gain: number }>>): void {
    for (const k of LOOP_KEYS) {
      const e = loops[k];
      if (!e) continue;
      this.loopFiles[k] = e.file;
      if (typeof e.gain === 'number') LOOP_GAIN[k] = e.gain;
    }
  }

  /** Register named cues from the asset registry (WAV file or fallback to a built-in key). */
  public registerCues(cues: Record<string, CueDef>): void {
    for (const [k, v] of Object.entries(cues)) this.cues.set(k, v);
    if (this.ctx && this.unlocked) void this.loadCueFiles();
  }

  private async loadCueFiles(): Promise<void> {
    await Promise.all(
      [...this.cues.entries()].map(async ([k, c]) => {
        if (!c.file || this.cueBuffers.has(k)) return;
        const buf = await this.fetchDecode(c.file);
        if (buf) this.cueBuffers.set(k, buf);
      })
    );
  }

  /** Which source a cue resolves to right now ('file', 'fallback:<key>' or 'none'). */
  public cueSource(name: string): string {
    const c = this.cues.get(name);
    if (!c) return 'none';
    if (this.cueBuffers.has(name)) return 'file';
    return c.fallback ? `fallback:${c.fallback}` : 'none';
  }

  /** Play a registry cue. `detune` (cents) overrides the cue's own detune; it applies to WAV files and fallbacks alike. */
  public playCue(name: string, volumeMul = 1, detune?: number): void {
    const c = this.cues.get(name);
    if (!c) return;
    const buf = this.cueBuffers.get(name);
    this.logCue(`cue:${name}`, !!buf, c.volume * volumeMul, detune ?? c.detune);
    if (!buf) {
      if (c.fallback) this.play(c.fallback, c.volume * volumeMul, detune ?? c.detune);
      return;
    }
    if (this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const d = detune ?? c.detune;
      if (d && src.detune) src.detune.value = d;
      const gain = this.ctx.createGain();
      gain.gain.value = c.volume * volumeMul;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(0);
    } catch {
      // ignore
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
    if (this.ambGain && this.ctx) {
      this.ambGain.gain.setTargetAtTime(muted ? 0 : AMB_BUS, this.ctx.currentTime, 0.04);
    }
    if (muted) this.stopRecallChannel();
  }

  public isMutedNow(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }
}

export const soundManager = new SoundManager();
soundManager.installResumeHooks();
