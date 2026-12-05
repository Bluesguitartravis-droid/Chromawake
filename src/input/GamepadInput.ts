// Hardware gamepad polling (standard-mapping Gamepad API) with edge detection and a left/right stick model.
// Poll once per rendered frame; edges accumulate until consumed so hit-stop/pause frames never drop a press.

export type PadButton =
  | 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'lt' | 'rt'
  | 'select' | 'start' | 'up' | 'down' | 'left' | 'right';

const BUTTON_INDEX: Record<PadButton, number> = {
  a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, select: 8, start: 9, up: 12, down: 13, left: 14, right: 15,
};

const STICK_DEADZONE = 0.22;

export interface StickState {
  x: number;
  y: number;
  mag: number;
}

export class GamepadInput {
  public connected = false;
  public left: StickState = { x: 0, y: 0, mag: 0 };
  public right: StickState = { x: 0, y: 0, mag: 0 };
  private down = new Set<PadButton>();
  private edges = new Set<PadButton>();

  private static findPad(): Gamepad | null {
    let pads: (Gamepad | null)[] | undefined;
    try {
      pads = navigator.getGamepads?.() as (Gamepad | null)[] | undefined;
    } catch {
      return null;
    }
    if (!pads) return null;
    for (const p of pads) {
      if (p && p.connected) return p;
    }
    return null;
  }

  private static stick(rawX: number, rawY: number): StickState {
    const mag = Math.hypot(rawX, rawY);
    if (mag < STICK_DEADZONE) return { x: 0, y: 0, mag: 0 };
    const scaled = Math.min(1, (mag - STICK_DEADZONE) / (1 - STICK_DEADZONE));
    return { x: (rawX / mag) * scaled, y: (rawY / mag) * scaled, mag: scaled };
  }

  public poll(): void {
    const pad = GamepadInput.findPad();
    this.connected = !!pad;
    if (!pad) {
      this.down.clear();
      this.left = { x: 0, y: 0, mag: 0 };
      this.right = { x: 0, y: 0, mag: 0 };
      return;
    }
    this.left = GamepadInput.stick(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
    this.right = GamepadInput.stick(pad.axes[2] ?? 0, pad.axes[3] ?? 0);

    const now = new Set<PadButton>();
    (Object.keys(BUTTON_INDEX) as PadButton[]).forEach((name) => {
      const b = pad.buttons[BUTTON_INDEX[name]];
      if (b && (b.pressed || b.value > 0.55)) now.add(name);
    });
    // Left stick doubles as a D-pad for menu navigation.
    if (this.left.x < -0.6) now.add('left');
    if (this.left.x > 0.6) now.add('right');
    if (this.left.y < -0.6) now.add('up');
    if (this.left.y > 0.6) now.add('down');

    now.forEach((n) => {
      if (!this.down.has(n)) this.edges.add(n);
    });
    this.down = now;
  }

  /** Raw D-pad direction (buttons only, no stick) for digital movement. */
  public dpadAxis(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    const p = GamepadInput.findPad();
    if (!p) return { x, y };
    if (p.buttons[BUTTON_INDEX.left]?.pressed) x -= 1;
    if (p.buttons[BUTTON_INDEX.right]?.pressed) x += 1;
    if (p.buttons[BUTTON_INDEX.up]?.pressed) y -= 1;
    if (p.buttons[BUTTON_INDEX.down]?.pressed) y += 1;
    return { x, y };
  }

  public isDown(b: PadButton): boolean {
    return this.down.has(b);
  }

  /** Returns true once per fresh press. */
  public consume(b: PadButton): boolean {
    return this.edges.delete(b);
  }

  public clearEdges(): void {
    this.edges.clear();
  }
}
