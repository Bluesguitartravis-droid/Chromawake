// Gamepad navigation for the DOM menus (title / boon pick / pause / game over).
// Left stick or D-pad moves focus, A confirms. Menu presses are ignored for a short grace period after
// an overlay opens so a combat button-mash can't instantly pick a boon.
import type { GamepadInput } from './GamepadInput';

const GRACE_MS = 280;

export class PadMenu {
  private activeOverlay: HTMLElement | null = null;
  private openedAt = 0;
  /** Optional sound hooks (ISLANDS uses Andy's menu_move / menu_confirm). */
  public onMove: ((dir: number, overlayId: string) => void) | null = null;
  public onConfirm: ((overlayId: string) => void) | null = null;

  private static visibleOverlay(): HTMLElement | null {
    const list = document.querySelectorAll<HTMLElement>('.overlay-backdrop.show');
    return list.length ? list[list.length - 1] : null;
  }

  public get isMenuOpen(): boolean {
    return this.activeOverlay !== null;
  }

  /** Call every frame after pad.poll(). Returns true if the menu consumed input this frame. */
  public update(pad: GamepadInput, nowMs: number): boolean {
    const overlay = PadMenu.visibleOverlay();
    if (overlay !== this.activeOverlay) {
      this.activeOverlay = overlay;
      this.openedAt = nowMs;
    }
    if (!overlay) return false;
    if (nowMs - this.openedAt < GRACE_MS) {
      pad.clearEdges();
      return true;
    }

    const buttons = Array.from(overlay.querySelectorAll<HTMLButtonElement>('button')).filter(
      (b) => b.style.display !== 'none'
    );
    if (buttons.length === 0) return true;
    let idx = buttons.indexOf(document.activeElement as HTMLButtonElement);

    const spatial = overlay.hasAttribute('data-spatial');
    let moved = 0;
    if (spatial) {
      // v0.3.2 pause screen: a relic grid next to a button column, so D-pad / stick moves to the nearest control in that direction.
      const dir = pad.consume('up') ? 'up' : pad.consume('down') ? 'down' : pad.consume('left') ? 'left' : pad.consume('right') ? 'right' : null;
      if (dir) {
        const cur = idx >= 0 ? buttons[idx] : null;
        const target = cur ? PadMenu.nearest(buttons, cur, dir) : (overlay.querySelector<HTMLButtonElement>('.inv-cell') ?? buttons[0]);
        if (target && target !== cur) {
          target.focus();
          moved = dir === 'up' || dir === 'left' ? -1 : 1;
        }
      }
    } else if (overlay.hasAttribute('data-tabnav')) {
      // v0.4.1 INDEX / WORKSHOP: left / right switch tabs (like LB / RB), up / down walk the list (scrolling it into view).
      const l = pad.consume('left');
      const r = pad.consume('right');
      if (l || r) overlay.dispatchEvent(new CustomEvent('padtab', { detail: { dir: l ? -1 : 1 } }));
      const prev = pad.consume('up');
      const next = pad.consume('down');
      if (prev) idx = idx <= 0 ? buttons.length - 1 : idx - 1;
      else if (next) idx = idx + 1 >= buttons.length ? 0 : idx + 1;
      if (prev || next) {
        buttons[idx].focus();
        buttons[idx].scrollIntoView({ block: 'nearest' });
        moved = prev ? -1 : 1;
      }
      if (l || r) moved = l ? -1 : 1;
    } else {
      const prev = pad.consume('left') || pad.consume('up');
      const next = pad.consume('right') || pad.consume('down');
      if (prev) idx = idx <= 0 ? buttons.length - 1 : idx - 1;
      else if (next) idx = idx + 1 >= buttons.length ? 0 : idx + 1;
      if (prev || next) {
        buttons[idx].focus();
        moved = prev ? -1 : 1;
      }
    }
    if (moved) this.onMove?.(moved, overlay.id);

    // LB / RB page through tabbed overlays (the shrine menu listens for 'padtab').
    const lb = pad.consume('lb');
    const rb = pad.consume('rb');
    if (lb || rb) {
      overlay.dispatchEvent(new CustomEvent('padtab', { detail: { dir: lb ? -1 : 1 } }));
      this.onMove?.(lb ? -1 : 1, overlay.id);
    }

    if (overlay.hasAttribute('data-anykey')) {
      // v0.4.2 studio splash / start screen: any face button or Start presses the overlay's [data-start] button.
      if (pad.consume('a') || pad.consume('b') || pad.consume('x') || pad.consume('y') || pad.consume('start')) {
        this.onConfirm?.(overlay.id);
        overlay.querySelector<HTMLButtonElement>('button[data-start]')?.click();
      }
      pad.clearEdges();
      return true;
    }
    if (pad.consume('a')) {
      const target = (document.activeElement && buttons.includes(document.activeElement as HTMLButtonElement)) ? (document.activeElement as HTMLButtonElement) : overlay.querySelector<HTMLButtonElement>('.cta-btn') ?? buttons[0];
      this.onConfirm?.(overlay.id);
      target.click();
    } else if (pad.consume('start') && overlay.id === 'pause-overlay') {
      document.getElementById('btn-resume')?.click();
    } else if (overlay.querySelector('button[data-start]') && pad.consume('start')) {
      // v0.4.0: Start presses the overlay's [data-start] button (intro "PRESS ANY BUTTON", death splash EXIT).
      overlay.querySelector<HTMLButtonElement>('button[data-start]')?.click();
    } else if (pad.consume('b') || pad.consume('start')) {
      // B (or Start) backs out of overlays that have a [data-back] button (e.g. the Islands shrine menu).
      overlay.querySelector<HTMLButtonElement>('button[data-back]')?.click();
    }
    pad.clearEdges();
    return true;
  }

  /** Nearest button from `cur` in a direction (centre-to-centre; the cross-axis offset counts double). Falls back to wrapping in DOM order. */
  private static nearest(buttons: HTMLButtonElement[], cur: HTMLButtonElement, dir: 'up' | 'down' | 'left' | 'right'): HTMLButtonElement | null {
    const c = cur.getBoundingClientRect();
    const cx = c.left + c.width / 2;
    const cy = c.top + c.height / 2;
    let best: HTMLButtonElement | null = null;
    let bestScore = Infinity;
    for (const b of buttons) {
      if (b === cur) continue;
      const r = b.getBoundingClientRect();
      const dx = r.left + r.width / 2 - cx;
      const dy = r.top + r.height / 2 - cy;
      const along = dir === 'up' ? -dy : dir === 'down' ? dy : dir === 'left' ? -dx : dx;
      const across = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy);
      if (along < 4) continue;
      const score = along + 2 * across;
      if (score < bestScore) { bestScore = score; best = b; }
    }
    if (best) return best;
    // nothing that way: step through the controls in DOM order (wrapping), so the whole screen stays reachable
    const all = buttons;
    const i = all.indexOf(cur);
    if (dir === 'up' || dir === 'left') return all[(i - 1 + all.length) % all.length];
    return all[(i + 1) % all.length];

  }
}
