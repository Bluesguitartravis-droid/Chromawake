// v0.4.1 META PROGRESSION: the Workshop (spend Meta XP on permanent unlocks), achievements that unlock items, and the full
// tabbed INDEX. Data + DOM screens; Game3D owns the save, the gameplay triggers and the item effects.
import { ITEMS, RARITY_COLORS, RARITY_NAMES, iconUrl, ITEM_ICONS, setPoolLocked, type ItemId, type HeroId } from './Loot';
import { SKINS, ALTS } from './CharSelect';
import { BOSSES } from './Routes';
import { freshMeta, type MetaData } from './MetaSave';
import type { IslandSaveData } from './IslandSave';

export type ShopCat = 'skins' | 'alts' | 'items' | 'traits';
export interface ShopEntry { id: string; cat: ShopCat; name: string; desc: string; costs: number[]; hero?: HeroId }

export const META_ITEMS: ItemId[] = ['crimson_chain', 'vampiric_pigment', 'tremor_sole', 'golden_easel'];

export const TRAITS: { id: string; name: string; desc: string; per: number; costs: number[] }[] = [
  { id: 'vigor', name: 'DEEP CANVAS', desc: 'Starting max HP +10 per rank', per: 10, costs: [200, 450, 800] },
  { id: 'primer', name: 'PRIMER COAT', desc: 'Start every run with a +10 overshield per rank (regrows like TOPCOAT GLAZE)', per: 10, costs: [300, 700] },
  { id: 'patronage', name: 'PATRONAGE', desc: 'Meta XP gain +15% per rank', per: 0.15, costs: [250, 550, 1000] },
  { id: 'stride', name: 'LIGHT STEP', desc: 'Starting move speed +5% per rank', per: 0.05, costs: [300, 700] },
];

const itemName = (id: string): string => ITEMS.find((d) => d.id === id)?.name ?? id;
const itemDesc = (id: string): string => ITEMS.find((d) => d.id === id)?.desc ?? '';

export const SHOP: ShopEntry[] = [
  { id: 'gilded_leaf', cat: 'skins', name: 'GILDED LEAF', hero: 'swordsman', desc: 'Huekeeper skin: leaf-gold armour.', costs: [400] },
  { id: 'oil_slick', cat: 'skins', name: 'OIL SLICK', hero: 'gunslinger', desc: 'Splatter Jack skin: rainbow-black coat.', costs: [400] },
  { id: 'prism_parry', cat: 'alts', name: 'PRISM PARRY', hero: 'swordsman', desc: 'Huekeeper alt (Y): 0.45 s parry, counter-burst + 1 s invulnerable. 6 s.', costs: [600] },
  { id: 'pigment_grenade', cat: 'alts', name: 'PIGMENT GRENADE', hero: 'gunslinger', desc: 'Jack alt (Y): lob a grenade, AoE burst + slowing splash. 6 s.', costs: [600] },
  ...META_ITEMS.map((id, i): ShopEntry => ({ id, cat: 'items', name: itemName(id), desc: `Adds to the drop pool: ${itemDesc(id)}`, costs: [[350, 400, 450, 300][i]] })),
  ...TRAITS.map((t): ShopEntry => ({ id: t.id, cat: 'traits', name: t.name, desc: t.desc, costs: t.costs })),
];
export const SHOP_TABS: { id: ShopCat; name: string }[] = [
  { id: 'skins', name: 'SKINS' }, { id: 'alts', name: 'ALT ABILITIES' }, { id: 'items', name: 'POOL ITEMS' }, { id: 'traits', name: 'TRAITS' },
];

export interface AchDef { id: string; name: string; desc: string; reward: ItemId }
export const ACHIEVEMENTS: AchDef[] = [
  { id: 'wet_paint', name: 'WET PAINT', desc: 'Reach a boss within 60 s of starting a run', reward: 'quickdry_varnish' },
  { id: 'sky_painter', name: 'SKY PAINTER', desc: 'Make 20 mid-air jumps / air-dashes / air-rolls in one run', reward: 'cloud_brush' },
  { id: 'blur', name: 'BLUR OF PIGMENT', desc: 'Push movement speed to +60% (x1.6) in a run', reward: 'slipstream_ink' },
  { id: 'masterwork', name: 'MASTERWORK', desc: 'Defeat a boss with a MASTERPIECE finish (AWAKENED combo)', reward: 'gilt_frame' },
  { id: 'deeply_tinted', name: 'DEEPLY TINTED', desc: 'Reach TINTED +3', reward: 'tint_well' },
  { id: 'untouchable', name: 'UNTOUCHABLE', desc: 'Defeat a boss without taking HP damage, or reach a 100x combo', reward: 'halo_varnish' },
  { id: 'full_palette', name: 'FULL PALETTE', desc: 'Unlock both alt abilities, or clear Arena wave 10', reward: 'spectrum_core' },
];
export const ACH_ITEMS: ItemId[] = ACHIEVEMENTS.map((a) => a.reward);

/** Index foes: key -> name / role. Keys match Game3D.indexFoeKey. */
export const FOES: { key: string; name: string; role: string; boss?: boolean }[] = [
  { key: 'ash_porter', name: 'ASH PORTER', role: 'Grey dockhand brute; closes in and swings.' },
  { key: 'gull_drone', name: 'GULL DRONE', role: 'Flying pest that dives from above.' },
  { key: 'rope_wight', name: 'ROPE WIGHT', role: 'Lashes snaring ropes from mid range.' },
  { key: 'dock_capstan', name: 'DOCK CAPSTAN', role: 'Heavy; slams shockwave rings you must hop.' },
  { key: 'buffer', name: 'VARNISHER', role: 'Shield-buffer: tethers a varnish shield onto allies.' },
  { key: 'gilded', name: 'GILDED ELITES', role: 'Gold-ringed elites: tougher, faster, better drops.' },
  ...Object.values(BOSSES).map((b) => ({ key: `boss_${b.type}`, name: b.name, role: `Milestone boss (drops ${itemName(b.drop)}).`, boss: true })),
  { key: 'colossus', name: 'WANDERING COLOSSUS', role: 'Rare roaming boss: a bonus fight, never founds a home.', boss: true },
];

export const metaOf = (sv: IslandSaveData): MetaData => (sv.meta ??= freshMeta());
export const traitRank = (sv: IslandSaveData, id: string): number => metaOf(sv).traits[id] ?? 0;
export const traitVal = (sv: IslandSaveData, id: string): number => traitRank(sv, id) * (TRAITS.find((t) => t.id === id)?.per ?? 0);
export const hasUnlock = (sv: IslandSaveData, id: string): boolean => metaOf(sv).unlocks.includes(id);
export const hasAch = (sv: IslandSaveData, id: string): boolean => metaOf(sv).ach.includes(id);

/** Item unlocked into the drop pool? (base items always; meta items once bought; reward items once their achievement is earned). */
export function itemUnlocked(sv: IslandSaveData, id: string): boolean {
  if (META_ITEMS.includes(id as ItemId)) return hasUnlock(sv, id);
  const a = ACHIEVEMENTS.find((x) => x.reward === id);
  return a ? hasAch(sv, a.id) : true;
}

/** Push the save's unlocks into the shared data: skin / alt lock flags and the drop-pool lock set. Idempotent. */
export function syncLocks(sv: IslandSaveData): void {
  for (const h of ['swordsman', 'gunslinger'] as HeroId[]) {
    for (const s of SKINS[h]) if (SHOP.some((e) => e.id === s.id)) s.locked = !hasUnlock(sv, s.id);
    for (const a of ALTS[h]) if (SHOP.some((e) => e.id === a.id)) a.locked = !hasUnlock(sv, a.id);
  }
  setPoolLocked([...META_ITEMS, ...ACH_ITEMS].filter((id) => !itemUnlocked(sv, id)));
}

export function shopRank(sv: IslandSaveData, e: ShopEntry): number {
  return e.cat === 'traits' ? traitRank(sv, e.id) : hasUnlock(sv, e.id) ? 1 : 0;
}
export function shopCost(sv: IslandSaveData, e: ShopEntry): number | null {
  const r = shopRank(sv, e);
  return r >= e.costs.length ? null : e.costs[r];
}
/** Buy the next rank. Returns false when maxed or unaffordable. Caller saves + syncs. */
export function buyShop(sv: IslandSaveData, id: string): boolean {
  const e = SHOP.find((x) => x.id === id);
  if (!e) return false;
  const c = shopCost(sv, e);
  if (c === null || (sv.metaXp ?? 0) < c) return false;
  const m = metaOf(sv);
  sv.metaXp = (sv.metaXp ?? 0) - c;
  m.spent += c;
  if (e.cat === 'traits') m.traits[e.id] = (m.traits[e.id] ?? 0) + 1;
  else m.unlocks.push(e.id);
  syncLocks(sv);
  return true;
}

// ------------------------------------------------------------------ DOM screens
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const swatch = (id: string, color: string): string => {
  const ic = ITEM_ICONS[id];
  return ic ? `<img class="mx-ic" src="${iconUrl(ic)}" alt="">` : `<span class="mx-sw" style="background:${color}"></span>`;
};

export const INDEX_TABS = ['ITEMS', 'ABILITIES & SKINS', 'ENEMIES & BOSSES', 'ACHIEVEMENTS'] as const;

interface Row { key: string; title: string; sub: string; right: string; locked: boolean; icon: string }

export function indexRows(sv: IslandSaveData, tab: number): Row[] {
  const m = metaOf(sv);
  if (tab === 0) {
    return ITEMS.map((d) => {
      const unlocked = itemUnlocked(sv, d.id);
      const seen = m.seenItems.includes(d.id);
      const ach = ACHIEVEMENTS.find((a) => a.reward === d.id);
      const kind = d.kind === 'attack' ? `${d.hero === 'gunslinger' ? 'JACK' : 'HUEKEEPER'} ATTACK UPGRADE` : META_ITEMS.includes(d.id) ? 'META UNLOCK' : ach ? 'ACHIEVEMENT REWARD' : 'ITEM';
      const hint = !unlocked ? (ach ? `Earn ${ach.name}: ${ach.desc}` : 'Buy in the WORKSHOP with Meta XP') : '';
      return { key: d.id, title: d.name, sub: unlocked ? `${d.desc}${seen ? '' : ' • not found yet'}` : hint, right: `${RARITY_NAMES[d.rarity]} • ${kind}`, locked: !unlocked, icon: swatch(d.id, RARITY_COLORS[d.rarity]) };
    });
  }
  if (tab === 1) {
    const out: Row[] = [];
    const sheet: Record<HeroId, [string, string, string][]> = {
      swordsman: [['STRIKE', 'PRIMARY', 'X / RT sweeping slash'], ['CHARGED DASH', 'MOBILITY', 'B: tap to dash, hold to charge']],
      gunslinger: [['BRUSH-PISTOLS', 'PRIMARY', 'Right stick aims, RT / X fires'], ['ROLL', 'MOBILITY', 'B: invulnerable 4 m roll (mid-air too)']],
    };
    for (const h of ['swordsman', 'gunslinger'] as HeroId[]) {
      const hn = h === 'swordsman' ? 'HUEKEEPER' : 'JACK';
      for (const [n, slot, d] of sheet[h]) out.push({ key: `${h}_${n}`, title: `${hn}: ${n}`, sub: d, right: slot, locked: false, icon: `<span class="mx-sw" style="background:${h === 'swordsman' ? '#FF2A3A' : '#2F4FB8'}"></span>` });
      for (const a of ALTS[h]) out.push({ key: a.id, title: `${hn}: ${a.name}`, sub: a.locked ? `Buy in the WORKSHOP (${SHOP.find((e) => e.id === a.id)?.costs[0]} Meta XP) • ${a.desc}` : a.desc, right: 'ALT (Y)', locked: a.locked, icon: `<span class="mx-sw" style="background:#FF5ADC"></span>` });
      for (const s of SKINS[h]) out.push({ key: s.id, title: `${hn}: ${s.name}`, sub: s.locked ? `Buy in the WORKSHOP (${SHOP.find((e) => e.id === s.id)?.costs[0]} Meta XP)` : s.note, right: 'SKIN', locked: s.locked, icon: `<span class="mx-sw" style="background:#${(h === 'swordsman' && s.tint === 0xffffff ? s.accent : s.tint).toString(16).padStart(6, '0')}"></span>` });
    }
    return out;
  }
  if (tab === 2) {
    return FOES.map((f) => {
      const k = m.kills[f.key] ?? 0;
      return { key: f.key, title: k ? f.name : '??????', sub: k ? f.role : 'LOCKED / UNDISCOVERED — defeat one to record it', right: k ? `${f.boss ? 'BOSS' : 'FOE'} • ${k} KILL${k === 1 ? '' : 'S'}` : '🔒', locked: !k, icon: `<span class="mx-sw" style="background:${k ? (f.boss ? '#FF2A3A' : '#E5E1D8') : '#444'}"></span>` };
    });
  }
  return ACHIEVEMENTS.map((a) => {
    const got = m.ach.includes(a.id);
    return { key: a.id, title: a.name, sub: `${a.desc} → unlocks ${itemName(a.reward)}`, right: got ? 'UNLOCKED ✓' : 'LOCKED', locked: !got, icon: swatch(a.reward, got ? '#F4C95D' : '#555') };
  });
}

export function indexCompletion(sv: IslandSaveData): { done: number; total: number; pct: number } {
  let done = 0;
  let total = 0;
  for (let t = 0; t < 4; t++) for (const r of indexRows(sv, t)) { total++; if (!r.locked) done++; }
  return { done, total, pct: Math.round((100 * done) / Math.max(1, total)) };
}

export function rowHtml(r: Row, extraAttr = ''): string {
  return `<button type="button" class="mx-row${r.locked ? ' locked' : ''}" data-key="${esc(r.key)}" ${extraAttr}>${r.icon}<span class="mx-t"><b>${r.locked ? '🔒 ' : ''}${esc(r.title)}</b><i>${esc(r.sub)}</i></span><span class="mx-r">${esc(r.right)}</span></button>`;
}

export function shopRows(sv: IslandSaveData, cat: ShopCat): Row[] {
  return SHOP.filter((e) => e.cat === cat).map((e) => {
    const r = shopRank(sv, e);
    const c = shopCost(sv, e);
    const max = e.costs.length;
    const right = c === null ? (max > 1 ? `MAX ${r}/${max}` : 'OWNED ✓') : `${c} XP${max > 1 ? ` • ${r}/${max}` : ''}`;
    return { key: e.id, title: e.name, sub: e.desc, right, locked: c !== null && (sv.metaXp ?? 0) < c, icon: e.cat === 'items' ? swatch(e.id, '#62e06a') : `<span class="mx-sw" style="background:${e.cat === 'skins' ? '#F4C95D' : e.cat === 'alts' ? '#FF5ADC' : '#8FD6C8'}"></span>` };
  });
}
