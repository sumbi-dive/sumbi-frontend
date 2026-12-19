/**
 * 입력
 * - PC: 화면을 누르면 마우스가 잠기고, 마우스로 둘러봐요. 왼쪽 버튼이나 스페이스를 누르고 있으면 핀킥. Esc로 풀어요
 * - 모바일: 한 손가락으로 끌어서 둘러보고, 오른쪽 아래 버튼을 누르고 있으면 핀킥
 */
export interface ControlHandlers {
  look(dx: number, dy: number): void;
  kick(on: boolean): void;
  /** 마우스 잠금이 바뀔 때 (PC) */
  lockChange(locked: boolean): void;
  /** 마우스 잠금 대신 끌어서 둘러보기로 바뀌었을 때 */
  dragMode(): void;
  toggleTuning(): void;
}

export const isTouch = () => window.matchMedia('(pointer: coarse)').matches;

export class Controls {
  locked = false;
  private keyKick = false;
  private mouseKick = false;
  private touchKick = false;
  private lookTouch: { id: number; x: number; y: number } | null = null;

  constructor(private canvas: HTMLCanvasElement, kickButton: HTMLElement, private on: ControlHandlers) {
    // PC 마우스
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) {
        this.mouseKick = false;
        this.keyKick = false;
        this.sync();
      }
      on.lockChange(this.locked);
    });
    document.addEventListener('pointerlockerror', () => this.useDragLook());
    document.addEventListener('mousemove', (e) => {
      if (this.locked) on.look(e.movementX, e.movementY);
      // 잠금이 안 되는 곳에서는 누른 채로 끌어서 둘러봐요
      else if (this.dragLook && e.buttons & 1) on.look(e.movementX, e.movementY);
    });
    canvas.addEventListener('mousedown', (e) => {
      if (isTouch() || e.button !== 0 || this.dragLook) return;
      if (!this.locked) {
        this.requestLock();
        return;
      }
      this.mouseKick = true;
      this.sync();
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button !== 0) return;
      this.mouseKick = false;
      this.sync();
    });

    // 키보드
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'Space') {
        e.preventDefault();
        this.keyKick = true;
        this.sync();
      } else if (e.code === 'KeyT') {
        on.toggleTuning();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.keyKick = false;
        this.sync();
      }
    });
    window.addEventListener('blur', () => {
      this.keyKick = this.mouseKick = this.touchKick = false;
      this.sync();
    });

    // 모바일 터치
    canvas.addEventListener('touchstart', (e) => {
      if (this.lookTouch) return;
      const t = e.changedTouches[0];
      this.lookTouch = { id: t.identifier, x: t.clientX, y: t.clientY };
    }, { passive: true });
    canvas.addEventListener('touchmove', (e) => {
      for (const t of Array.from(e.changedTouches)) {
        if (this.lookTouch && t.identifier === this.lookTouch.id) {
          // 손가락은 마우스보다 크게 움직여서 조금 줄여요
          on.look((t.clientX - this.lookTouch.x) * 1.4, (t.clientY - this.lookTouch.y) * 1.4);
          this.lookTouch.x = t.clientX;
          this.lookTouch.y = t.clientY;
        }
      }
    }, { passive: true });
    const endLook = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (this.lookTouch && t.identifier === this.lookTouch.id) this.lookTouch = null;
      }
    };
    canvas.addEventListener('touchend', endLook);
    canvas.addEventListener('touchcancel', endLook);

    kickButton.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      kickButton.setPointerCapture(e.pointerId);
      this.touchKick = true;
      this.sync();
    });
    const endKick = () => {
      this.touchKick = false;
      this.sync();
    };
    kickButton.addEventListener('pointerup', endKick);
    kickButton.addEventListener('pointercancel', endKick);
  }

  requestLock() {
    if (isTouch()) return;
    if (this.dragLook) {
      this.on.lockChange(true);
      return;
    }
    try {
      const result = this.canvas.requestPointerLock() as unknown;
      if (result instanceof Promise) result.catch(() => this.useDragLook());
    } catch {
      this.useDragLook();
    }
    // 아무 응답도 없이 무시하는 브라우저도 있어요
    setTimeout(() => {
      if (!this.locked) this.useDragLook();
    }, 600);
  }

  /**
   * 마우스 잠금이 막힌 브라우저(앱 안 미리보기 등)를 위한 방식:
   * 마우스를 누른 채 끌어서 둘러보고, 스페이스로 핀킥해요
   */
  dragLook = false;
  private useDragLook() {
    if (this.dragLook) return;
    this.dragLook = true;
    this.on.dragMode();
    this.on.lockChange(true);
  }

  private sync() {
    this.on.kick(this.keyKick || this.mouseKick || this.touchKick);
  }
}
