import type * as THREE from 'three';

/**
 * 프레임이 계속 늦으면 화면 해상도를 한 단계씩 낮춰요.
 * 반대로 한참 여유가 있으면 조금씩 되돌려요 (오르락내리락하지 않게 천천히).
 */
export class AutoResolution {
  private ratio: number;
  private sum = 0;
  private frames = 0;
  private window = 0;
  private calm = 0;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private max: number,
    private min: number,
  ) {
    this.ratio = Math.min(window.devicePixelRatio, max);
    renderer.setPixelRatio(this.ratio);
  }

  get pixelRatio() {
    return this.ratio;
  }

  /** dt는 실제 프레임 간격 (자르지 않은 값). 화면이 보일 때만 불러요 */
  update(dt: number) {
    // 탭을 다녀온 직후처럼 튀는 값은 빼요
    if (dt > 0.25) return;
    this.sum += dt;
    this.frames++;
    this.window += dt;
    if (this.window < 2) return;
    const avg = this.sum / this.frames;
    this.sum = this.frames = this.window = 0;
    if (avg > 1 / 45 && this.ratio > this.min) {
      // 45fps보다 느리면 낮춰요
      this.set(this.ratio - 0.25);
      this.calm = 0;
    } else if (avg < 1 / 58) {
      // 2초씩 다섯 번 연속 넉넉하면 한 단계 올려요
      if (++this.calm >= 5 && this.ratio < Math.min(window.devicePixelRatio, this.max)) {
        this.set(this.ratio + 0.25);
        this.calm = 0;
      }
    } else this.calm = 0;
  }

  private set(r: number) {
    this.ratio = Math.max(this.min, Math.min(this.max, Math.round(r * 4) / 4));
    this.renderer.setPixelRatio(this.ratio);
  }
}
