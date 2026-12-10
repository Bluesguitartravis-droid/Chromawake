// DOM bits for the ISLANDS mode: XP panel, shrine prompt, recall bar, boss bar, shrine upgrade menu.
import { IslandSaveData, UPGRADE_PAGES, UPGRADES, UpgradeId, upgradeCost } from './IslandSave';

export class IslandsHud {
  private where = document.getElementById('isl-where')!;
  private carried = document.getElementById('isl-carried')!;
  private banked = document.getElementById('isl-banked')!;
  private boss = document.getElementById('isl-boss')!;
  private bossFill = document.getElementById('isl-boss-fill')!;
  private bossName = document.getElementById('isl-boss-name')!;
  private prompt = document.getElementById('isl-prompt')!;
  private recall = document.getElementById('isl-recall')!;
  private recallFill = document.getElementById('isl-recall-fill')!;
  private overlay = document.getElementById('upgrade-overlay')!;
  private list = document.getElementById('upg-list')!;
  private bank = document.getElementById('upg-bank')!;

  private tabs = document.getElementById('upg-tabs')!;
  /** Shrine menu page (0 = DASH & BODY, 1 = COMBAT & FORTUNE); LB / RB or tapping a tab switches. */
  public page = 0;
  private lastSave: IslandSaveData | null = null;

  constructor(private onBuy: (id: UpgradeId) => void, private onClose: () => void) {
    document.getElementById('btn-upg-close')!.addEventListener('click', () => this.onClose());
    this.overlay.addEventListener('padtab', (ev) => this.setPage(this.page + ((ev as CustomEvent<{ dir: number }>).detail.dir > 0 ? 1 : -1), true));
  }

  public setPage(p: number, focusFirst = false): void {
    const n = UPGRADE_PAGES.length;
    this.page = ((p % n) + n) % n;
    if (this.lastSave) this.renderMenu(this.lastSave);
    if (focusFirst) this.list.querySelector<HTMLButtonElement>('button')?.focus();
  }

  public setActive(on: boolean): void {
    document.body.classList.toggle('islands-mode', on);
    if (!on) {
      this.boss.classList.remove('show');
      this.prompt.classList.remove('show');
      this.recall.classList.remove('show');
      this.closeMenu();
    }
  }

  public sync(where: string, carried: number, banked: number): void {
    if (this.where.textContent !== where) this.where.textContent = where;
    const c = String(carried);
    const b = String(banked);
    if (this.carried.textContent !== c) this.carried.textContent = c;
    if (this.banked.textContent !== b) this.banked.textContent = b;
  }

  public setPrompt(text: string | null): void {
    this.prompt.classList.toggle('show', !!text);
    if (text && this.prompt.textContent !== text) this.prompt.textContent = text;
  }

  public setRecall(frac: number | null): void {
    this.recall.classList.toggle('show', frac !== null);
    if (frac !== null) this.recallFill.style.width = `${Math.round(Math.min(1, frac) * 100)}%`;
  }

  public setBoss(info: { name: string; hp: number; maxHp: number } | null): void {
    this.boss.classList.toggle('show', !!info);
    if (info) {
      this.bossName.textContent = info.name;
      this.bossFill.style.width = `${Math.max(0, Math.min(100, (info.hp / info.maxHp) * 100))}%`;
    }
  }

  public get menuOpen(): boolean {
    return this.overlay.classList.contains('show');
  }

  public openMenu(save: IslandSaveData): void {
    this.page = 0;
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.renderMenu(save);
    this.overlay.classList.add('show');
  }

  public closeMenu(): void {
    this.overlay.classList.remove('show');
  }

  /** Rebuild the upgrade buttons, keeping pad focus on the same upgrade. */
  public renderMenu(save: IslandSaveData): void {
    const focusedId = (document.activeElement as HTMLElement | null)?.dataset?.upg;
    this.lastSave = save;
    this.bank.textContent = `BANKED ${save.banked} XP`;
    this.tabs.innerHTML = '';
    UPGRADE_PAGES.forEach((name, k) => {
      const t = document.createElement('div');
      t.className = 'upg-tab' + (k === this.page ? ' on' : '');
      t.dataset.tab = String(k);
      t.textContent = name;
      t.addEventListener('click', () => this.setPage(k));
      this.tabs.appendChild(t);
    });
    this.list.innerHTML = '';
    for (const u of UPGRADES) {
      if (u.page !== this.page) continue;
      const lvl = save.upgrades[u.id];
      const cost = upgradeCost(save, u.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'upg-btn';
      btn.dataset.upg = u.id;
      if (cost === null) btn.classList.add('maxed');
      else if (cost > save.banked) btn.classList.add('cant');
      const pips = '◆'.repeat(lvl) + '◇'.repeat(u.costs.length - lvl);
      btn.innerHTML =
        `<span><span class="upg-name">${u.name}</span> <span class="upg-pips">${pips}</span>` +
        `<span class="upg-desc">${u.desc}</span></span>` +
        `<span class="upg-cost">${cost === null ? 'MAX' : `${cost} XP`}</span>`;
      btn.addEventListener('click', () => this.onBuy(u.id));
      this.list.appendChild(btn);
      if (focusedId === u.id) btn.focus();
    }
  }
}
