// Controller rumble. When the Android wrapper's NativeHaptics bridge exists it is always used; otherwise the
// Gamepad API vibrationActuator (dual-rumble) is used. All calls are best-effort.

interface RumbleActuator {
  playEffect?: (type: string, params: Record<string, number>) => Promise<unknown>;
}

declare global {
  interface Window {
    NativeHaptics?: { vibrate(ms: number, amplitude: number): void };
  }
}

let enabled = true;
let lastAt = 0;
export type HapticsPath = 'native' | 'actuator' | 'none';
let lastPath: HapticsPath = 'none';
const fired = { native: 0, actuator: 0 };

export function setHapticsEnabled(on: boolean): void {
  enabled = on;
}

function findActuator(): RumbleActuator | null {
  const pads = navigator.getGamepads?.() ?? [];
  for (const p of pads) {
    const act = (p as (Gamepad & { vibrationActuator?: RumbleActuator }) | null)?.vibrationActuator;
    if (p && p.connected && act?.playEffect) return act;
  }
  return null;
}

/** Which path rumble() would take right now. The Android wrapper's NativeHaptics bridge always wins. */
export function availableHapticsPath(): HapticsPath {
  if (window.NativeHaptics) return 'native';
  try {
    return findActuator() ? 'actuator' : 'none';
  } catch {
    return 'none';
  }
}

export function getHapticsInfo(): { available: HapticsPath; lastPath: HapticsPath; nativeFired: number; actuatorFired: number } {
  return { available: availableHapticsPath(), lastPath, nativeFired: fired.native, actuatorFired: fired.actuator };
}

/** strong/weak in 0..1, duration in ms. */
export function rumble(strong: number, weak: number, durationMs: number): void {
  if (!enabled) return;
  const now = performance.now();
  if (now - lastAt < 30) return; // collapse same-frame double triggers
  lastAt = now;
  try {
    // Native bridge present (Android wrapper): always use it. A WebView can expose a stub vibrationActuator
    // that reports success but never moves a motor, so the web actuator is only used when there is no bridge.
    if (window.NativeHaptics) {
      window.NativeHaptics.vibrate(durationMs, Math.round(Math.max(strong, weak) * 255));
      lastPath = 'native';
      fired.native++;
      return;
    }
    const act = findActuator();
    if (act?.playEffect) {
      void act.playEffect('dual-rumble', {
        startDelay: 0,
        duration: durationMs,
        strongMagnitude: strong,
        weakMagnitude: weak,
      }).catch(() => undefined);
      lastPath = 'actuator';
      fired.actuator++;
    }
  } catch {
    // ignore
  }
}

export const Rumble = {
  hit: () => rumble(0.25, 0.45, 55),
  kill: () => rumble(0.55, 0.6, 95),
  hurt: () => rumble(0.95, 0.6, 200),
  shieldBreak: () => rumble(0.6, 0.9, 130),
  snare: () => rumble(0.35, 0.5, 120),
  /** Rising light rumble while a dash charges (frac 0..1). */
  charge: (frac: number) => rumble(0.05 + 0.3 * frac, 0.12 + 0.4 * frac, 70),
  chargeFull: () => rumble(0.5, 0.7, 90),
  dashReset: () => rumble(0.3, 0.8, 80),
};
