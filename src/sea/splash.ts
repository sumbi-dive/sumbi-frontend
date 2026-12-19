/**
 * 수면을 지나는 순간의 연출 (화면 위 DOM으로)
 * - 들어갈 때: 화면이 잠깐 뿌옇다가 맑아지고, 얼굴 주변 공기방울이 위로 올라가요
 * - 나올 때: 마스크에 맺힌 물방울이 흘러내려요
 * - 물속에서는 마스크 테두리처럼 가장자리가 살짝 어두워요
 */
export class Splash {
  private layer: HTMLElement;
  private veil: HTMLElement;

  constructor(private canvas: HTMLCanvasElement) {
    this.layer = document.getElementById('splash')!;
    this.veil = document.getElementById('veil')!;
  }

  setUnder(under: boolean) {
    this.veil.classList.toggle('on', under);
  }

  enter() {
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
