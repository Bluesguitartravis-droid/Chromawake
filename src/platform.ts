const memoryStore = new Map<string, string>();

function safeLocalGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memoryStore.get(key) ?? null;
  }
}

function safeLocalSet(key: string, val: string): void {
  memoryStore.set(key, val);
  try {
    window.localStorage.setItem(key, val);
  } catch {
    // Sandboxed iframe without localStorage access; in-memory fallback already updated.
  }
}

export interface SaveRecord {
  bestScore: number;
  bestWave: number;
  bestCombo: number;
}

const SAVE_KEY = 'chromawake_records_v1';

export async function loadRecords(): Promise<SaveRecord> {
  const fallback: SaveRecord = { bestScore: 0, bestWave: 0, bestCombo: 0 };
  try {
    const pfStorage = window.pillowfort?.storage;
    if (pfStorage) {
      const data = await Promise.race([
        pfStorage.get<SaveRecord>(SAVE_KEY, fallback),
        new Promise<SaveRecord>((resolve) => setTimeout(() => resolve(fallback), 600)),
      ]);
      if (data && typeof data.bestScore === 'number') {
        return {
          bestScore: data.bestScore || 0,
          bestWave: data.bestWave || 0,
          bestCombo: data.bestCombo || 0,
        };
      }
    }
  } catch {
    // Fall back to local/memory
  }

  const raw = safeLocalGet(SAVE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<SaveRecord>;
      return {
        bestScore: parsed.bestScore || 0,
        bestWave: parsed.bestWave || 0,
        bestCombo: parsed.bestCombo || 0,
      };
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export async function saveRecords(rec: SaveRecord): Promise<void> {
  try {
    safeLocalSet(SAVE_KEY, JSON.stringify(rec));
    const pfStorage = window.pillowfort?.storage;
    if (pfStorage) {
      await pfStorage.set(SAVE_KEY, rec);
    }
  } catch {
    // Ignore storage errors so gameplay never stalls
  }
}

export function setTouchControls(enabled: boolean): void {
  try {
    if (!enabled) {
      window.pillowfort?.gamepad?.setControls(null);
      return;
    }
    window.pillowfort?.gamepad?.setControls({
      dpad: 'arrows',
      a: { label: 'Jump', key: 'Space' },
      b: { label: 'Dash', key: 'Shift' },
      x: { label: 'Strike', key: 'J' },
    });
  } catch {
    // Ignore gamepad host errors
  }
}
