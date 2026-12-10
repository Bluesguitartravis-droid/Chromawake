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

    const prev = pad.consume('left') || pad.consume('up');
    const next = pad.consume('right') || pad.consume('down');
    if (prev) idx = idx <= 0 ? buttons.length - 1 : idx - 1;
    else if (next) idx = idx + 1 >= buttons.length ? 0 : idx + 1;
    if (prev || next) {
      buttons[idx].focus();
      this.onMove?.(prev ? -1 : 1, overlay.id);
    }

    // LB / RB page through tabbed overlays (the shrine menu listens for 'padtab').
    const lb = pad.consume('lb');
    const rb = pad.consume('rb');
    if (lb || rb) {
      overlay.dispatchEvent(new CustomEvent('padtab', { detail: { dir: lb ? -1 : 1 } }));
      this.onMove?.(lb ? -1 : 1, overlay.id);
    }

    if (pad.consume('a')) {
      const target = idx >= 0 ? buttons[idx] : overlay.querySelector<HTMLButtonElement>('.cta-btn') ?? buttons[0];
      this.onConfirm?.(overlay.id);
      target.click();
    } else if (pad.consume('start') && overlay.id === 'pause-overlay') {
      document.getElementById('btn-resume')?.click();
    } else if (pad.consume('b') || pad.consume('start')) {
      // B (or Start) backs out of overlays that have a [data-back] button (e.g. the Islands shrine menu).
      overlay.querySelector<HTMLButtonElement>('button[data-back]')?.click();
    }
    pad.clearEdges();
    return true;
  }
}
