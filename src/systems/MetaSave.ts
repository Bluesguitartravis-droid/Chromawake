// v0.4.1 permanent meta progression save block (lives inside the Islands save as `meta`; survives deaths and new runs).
// Pure data + parsing: no imports, so IslandSave can use it without an import cycle.
export interface MetaData {
  /** Bought permanent unlocks (skin / alt / pool item ids). */
  unlocks: string[];
  /** Permanent trait ranks. */
  traits: Record<string, number>;
  /** Earned achievement ids. */
  ach: string[];
  /** Index discoveries: items ever picked up, kills per Index foe key. */
  seenItems: string[];
  kills: Record<string, number>;
  /** Total Meta XP ever spent (Index summary). */
  spent: number;
}

export const freshMeta = (): MetaData => ({ unlocks: [], traits: {}, ach: [], seenItems: [], kills: {}, spent: 0 });

const strs = (a: unknown): string[] => (Array.isArray(a) ? [...new Set(a.filter((x): x is string => typeof x === 'string'))] : []);
const ints = (o: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o as Record<string, unknown>)) if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = Math.floor(v);
  return out;
};

/** Older saves (v0.3.x / v0.4.0) have no meta block -> a fresh one; malformed fields are dropped, never thrown on. */
export function parseMeta(raw: unknown): MetaData {
  const m = freshMeta();
  if (!raw || typeof raw !== 'object') return m;
  const r = raw as Record<string, unknown>;
  m.unlocks = strs(r.unlocks);
  m.traits = ints(r.traits);
  m.ach = strs(r.ach);
  m.seenItems = strs(r.seenItems);
  m.kills = ints(r.kills);
  m.spent = typeof r.spent === 'number' && r.spent > 0 ? Math.floor(r.spent) : 0;
  return m;
}
