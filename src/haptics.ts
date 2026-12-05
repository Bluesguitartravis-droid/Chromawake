// Controller rumble. Prefers the Gamepad API vibrationActuator (dual-rumble); falls back to the Android
// wrapper's NativeHaptics bridge (phone/handheld vibrator) when no actuator exists. All calls are best-effort.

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

export function setHapticsEnabled(on: boolean): void {
  enabled = on;
}

/** strong/weak in 0..1, duration in ms. */
export function rumble(strong: number, weak: number, durationMs: number): void {
  if (!enabled) return;
  const now = performance.now();
  if (now - lastAt < 30) return; // collapse same-frame double triggers
  lastAt = now;
  try {
    const pads = navigator.getGamepads?.() ?? [];
    for (const p of pads) {
      const act = (p as (Gamepad & { vibrationActuator?: RumbleActuator }) | null)?.vibrationActuator;
      if (p && p.connected && act?.playEffect) {
        void act.playEffect('dual-rumble', {
          startDelay: 0,
          duration: durationMs,
          strongMagnitude: strong,
          weakMagnitude: weak,
        }).catch(() => undefined);
        return;
      }
    }
    window.NativeHaptics?.vibrate(durationMs, Math.round(Math.max(strong, weak) * 255));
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
};
