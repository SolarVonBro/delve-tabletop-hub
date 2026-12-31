import type { SharedRuler } from '@delve/engine';
import type { EphemeralWireMessage, PresenceMessage } from '@delve/networking';

export interface RemoteCursor {
  readonly userId: string;
  readonly color: string;
  readonly x: number;
  readonly y: number;
}

export interface PresenceOptions {
  canvas: {
    setRemoteRuler(userId: string, ruler: (SharedRuler & { color: string }) | null): void;
  };
  getViewer: () => { id: string; color: string };
  /** The scene the viewer looks at. */
  getSceneId: () => string | null;
  /** Whether the viewer may show their cursor or ruler to the others. */
  may: (what: 'showCursor' | 'showRuler') => boolean;
  listen: (heard: (msg: EphemeralWireMessage) => void) => () => void;
  send: (msg: PresenceMessage) => void;
  /** Cursors of the others on the scene the viewer looks at. */
  onCursors: (cursors: RemoteCursor[]) => void;
}

/** Cursor and ruler go to the others this often at most; the screens smooth out the steps. */
const SEND_EVERY_MS = 100;
/** A ruler that stands still is repeated: the channel may lose messages. */
const REPEAT_RULER_MS = 3000;
const FORGET_RULER_MS = 8000;

/** Runs `action` at once and then at most every `ms`; the last call is never lost. */
function throttled(action: () => void, ms: number): { call(): void; stop(): void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let again = false;
  const run = (): void => {
    again = false;
    action();
    timer = setTimeout(() => {
      timer = null;
      if (again) run();
    }, ms);
  };
  return {
    call() {
      if (timer === null) run();
      else again = true;
    },
    stop() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      again = false;
    },
  };
}

/**
 * Cursors and rulers of the people at the table, both ways. They are shown to everybody who looks at the
 * same scene; nothing is sent or drawn while nobody moves anything.
 */
export class Presence {
  private readonly cursors = new Map<string, Extract<PresenceMessage, { type: 'cursor' }>>();
  private readonly rulerTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private pointer: { x: number; y: number } | null = null;
  private ruler: SharedRuler | null = null;
  private repeat: ReturnType<typeof setInterval> | null = null;
  private readonly cursorSender = throttled(() => this.sendCursor(), SEND_EVERY_MS);
  private readonly rulerSender = throttled(() => this.sendRuler(), SEND_EVERY_MS);
  private readonly offListen: () => void;

  constructor(private readonly options: PresenceOptions) {
    this.offListen = options.listen((msg) => this.hear(msg));
  }

  /** The viewer moved the pointer over the scene. */
  pointerMoved(world: { x: number; y: number }): void {
    this.pointer = { x: Math.round(world.x), y: Math.round(world.y) };
    this.cursorSender.call();
  }

  /** The ruler of the viewer changed; `null` when it is put away. */
  rulerChanged(ruler: SharedRuler | null): void {
    this.ruler = ruler;
    this.rulerSender.call();
    if (ruler && this.repeat === null) {
      this.repeat = setInterval(() => this.rulerSender.call(), REPEAT_RULER_MS);
    } else if (!ruler && this.repeat !== null) {
      clearInterval(this.repeat);
      this.repeat = null;
    }
  }

  /** The viewer looks at another scene now: the others lose their cursor, and they see other people. */
  sceneChanged(): void {
    for (const userId of [...this.rulerTimers.keys()]) this.dropRuler(userId);
    if (this.pointer) this.cursorSender.call();
    this.showCursors();
  }

  dispose(): void {
    this.offListen();
    this.cursorSender.stop();
    this.rulerSender.stop();
    if (this.repeat !== null) clearInterval(this.repeat);
    for (const userId of [...this.rulerTimers.keys()]) this.dropRuler(userId);
    this.cursors.clear();
    this.options.onCursors([]);
  }

  private sendCursor(): void {
    const { getSceneId, getViewer, may, send } = this.options;
    const sceneId = getSceneId();
    if (!this.pointer || !sceneId || !may('showCursor')) return;
    const { id: userId, color } = getViewer();
    send({ type: 'cursor', userId, sceneId, color, ...this.pointer });
  }

  private sendRuler(): void {
    const { getSceneId, getViewer, may, send } = this.options;
    const sceneId = getSceneId();
    if (!sceneId || !may('showRuler')) return;
    const { id: userId, color } = getViewer();
    const { waypoints, label, tokenId } = this.ruler ?? { waypoints: [], label: '', tokenId: null };
    send({ type: 'ruler.preview', userId, sceneId, color, waypoints, label, tokenId });
  }

  private hear(msg: EphemeralWireMessage): void {
    if (msg.type !== 'cursor' && msg.type !== 'ruler.preview') return;
    const { userId, sceneId } = msg;
    if (userId === this.options.getViewer().id) return;
    if (msg.type === 'cursor') {
      if (sceneId) this.cursors.set(userId, msg);
      else this.cursors.delete(userId);
      this.showCursors();
      return;
    }
    if (sceneId !== this.options.getSceneId() || msg.waypoints.length < 2) {
      this.dropRuler(userId);
      return;
    }
    clearTimeout(this.rulerTimers.get(userId));
    this.rulerTimers.set(
      userId,
      setTimeout(() => this.dropRuler(userId), FORGET_RULER_MS),
    );
    const { waypoints, label, color, tokenId = null } = msg;
    this.options.canvas.setRemoteRuler(userId, { waypoints, label, color, tokenId });
  }

  private dropRuler(userId: string): void {
    clearTimeout(this.rulerTimers.get(userId));
    if (this.rulerTimers.delete(userId)) this.options.canvas.setRemoteRuler(userId, null);
  }

  private showCursors(): void {
    const here = this.options.getSceneId();
    this.options.onCursors(
      [...this.cursors.values()]
        .filter((cursor) => cursor.sceneId === here)
        .map(({ userId, color, x, y }) => ({ userId, color, x, y })),
    );
  }
}
