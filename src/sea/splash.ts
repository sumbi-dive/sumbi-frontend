import { calmOn } from '../access';
/**
 * 수면을 지나는 순간의 연출 (화면 위 DOM으로)
 * - 들어갈 때: 화면이 잠깐 뿌옇다가 맑아지고, 얼굴 주변 공기방울이 위로 올라가요
 * - 나올 때: 마스크에 맺힌 물방울이 흘러내려요
 * - 물속에서는 마스크 테두리처럼 가장자리가 살짝 어두워요
 * - 수면에서 마스크를 쓰고 있으면 유리에 작은 물방울이 맺혀 있고, 가끔 하나씩 흘러내려요
 */
const GLASS_DROPS = 22;

export class Splash {
  private layer: HTMLElement;
  private veil: HTMLElement;
  private glass: HTMLElement;
  private wet = false;
  private spawnT = 0;
  private runT = 3;

  constructor(private canvas: HTMLCanvasElement) {
    this.layer = document.getElementById('splash')!;
    this.veil = document.getElementById('veil')!;
    this.glass = document.createElement('div');
    this.glass.className = 'glass dry';
    this.layer.appendChild(this.glass);
  }

  /** 유리가 젖어 있는지: 수면 위이고 마스크를 쓰고 있을 때 */
  setWet(wet: boolean) {
    if (wet === this.wet) return;
    this.wet = wet;
    this.glass.classList.toggle('dry', !wet);
    if (!wet) {
      // 물에 들어가면 물방울이 씻겨 나가요
      const old = [...this.glass.children];
      setTimeout(() => old.forEach((d) => d.remove()), 500);
    } else {
      this.spawnT = 0.6;
    }
  }

  update(dt: number) {
    // 움직임 줄이기에선 유리 물방울이 맺히지도 흘러내리지도 않아요
    if (!this.wet || calmOn()) return;
    // 물방울이 하나씩 다시 맺혀요
    this.spawnT -= dt;
    const live = this.glass.querySelectorAll('.gdrop:not(.run)').length;
    if (this.spawnT <= 0 && live < GLASS_DROPS) {
      this.spawnT = 0.12 + Math.random() * 0.25;
      this.addDrop();
    }
    // 가끔 하나가 무거워져 흘러내려요
    this.runT -= dt;
    if (this.runT <= 0) {
      this.runT = 2.5 + Math.random() * 3;
      const drops = this.glass.querySelectorAll<HTMLElement>('.gdrop:not(.run)');
      const d = drops[Math.floor(Math.random() * drops.length)];
      if (d) {
        d.classList.add('run');
        d.style.top = `${parseFloat(d.style.top) + 16 + Math.random() * 14}%`;
        d.style.height = `${parseFloat(d.style.height) * 1.6}px`;
        setTimeout(() => d.remove(), 3500);
      }
    }
  }

  private addDrop() {
    const d = document.createElement('i');
    d.className = 'gdrop';
    // 가운데는 비워 두고 가장자리 쪽에 더 많이
    let x = 0;
    let y = 0;
    do {
      x = Math.random();
      y = Math.random() * 0.92;
    } while (((x - 0.5) / 0.32) ** 2 + ((y - 0.48) / 0.3) ** 2 < 1);
    const size = 4 + Math.random() ** 2 * 14;
    d.style.left = `${x * 100}%`;
    d.style.top = `${y * 100}%`;
    d.style.width = `${size}px`;
    d.style.height = `${size * 1.15}px`;
    this.glass.appendChild(d);
  }

  setUnder(under: boolean) {
    this.veil.classList.toggle('on', under);
  }

  enter() {
    // 움직임 줄이기: 흐림만 짧게, 번쩍임·물방울 없이
    if (calmOn()) return this.blur(4, 400);
    this.blur(9, 900);
    this.flash('enter');
    for (let i = 0; i < 26; i++) {
      const b = document.createElement('i');
      b.className = 'bubble';
      const size = 6 + Math.random() * 26;
      b.style.width = b.style.height = `${size}px`;
      b.style.left = `${10 + Math.random() * 80}%`;
      b.style.top = `${55 + Math.random() * 45}%`;
      b.style.animationDuration = `${0.7 + Math.random() * 0.9}s`;
      b.style.animationDelay = `${Math.random() * 0.25}s`;
      b.style.setProperty('--drift', `${(Math.random() - 0.5) * 80}px`);
      this.spawn(b, 1900);
    }
  }

  exit() {
    if (calmOn()) return this.blur(3, 300);
    this.blur(5, 700);
    this.flash('exit');
    for (let i = 0; i < 18; i++) {
      const d = document.createElement('i');
      d.className = 'drop';
      const size = 5 + Math.random() * 16;
      d.style.width = `${size}px`;
      d.style.height = `${size * 1.25}px`;
      d.style.left = `${Math.random() * 100}%`;
      d.style.top = `${Math.random() * 70}%`;
      d.style.animationDuration = `${1.6 + Math.random() * 2.2}s`;
      d.style.animationDelay = `${Math.random() * 0.4}s`;
      this.spawn(d, 4400);
    }
  }

  private blur(px: number, ms: number) {
    const c = this.canvas;
    c.style.transition = 'none';
    c.style.filter = `blur(${px}px)`;
    // 다음 프레임에 풀어줘야 전환이 보여요
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        c.style.transition = `filter ${ms}ms ease-out`;
        c.style.filter = 'blur(0px)';
      }),
    );
  }

  private flash(kind: 'enter' | 'exit') {
    const f = document.createElement('i');
    f.className = `flash ${kind}`;
    this.spawn(f, 1000);
  }

  private spawn(el: HTMLElement, life: number) {
    this.layer.appendChild(el);
    setTimeout(() => el.remove(), life);
  }
}
