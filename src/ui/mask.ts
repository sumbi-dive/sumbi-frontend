/**
 * 마스크 테두리: 화면 가장자리의 검은 실리콘과 아래 가운데 코 주머니, 유리의 옅은 반사.
 * 화면 크기에 맞춰 SVG 경로를 다시 그려요 (늘리면 모서리가 찌그러져서).
 * 수면 프로토콜에서 마스크를 벗으면 사라지고, 다음 입수 때 다시 써요.
 */
const NS = 'http://www.w3.org/2000/svg';

export class MaskFrame {
  private svg: SVGSVGElement;
  private rim: SVGPathElement;
  private edge: SVGPathElement;
  private on = true;

  constructor(private root: HTMLElement) {
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.innerHTML = `
      <defs>
        <linearGradient id="mask-glare" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity="0.13"/>
          <stop offset="0.5" stop-color="#fff" stop-opacity="0"/>
        </linearGradient>
        <radialGradient id="mask-shade" cx="0.5" cy="0.5" r="0.75">
          <stop offset="0.7" stop-color="#02141f" stop-opacity="0"/>
          <stop offset="1" stop-color="#02141f" stop-opacity="0.35"/>
        </radialGradient>
      </defs>
      <rect class="shade" width="100%" height="100%" fill="url(#mask-shade)"/>
      <path class="glare"/>
      <path class="rim" fill-rule="evenodd"/>
      <path class="edge"/>`;
    this.rim = this.svg.querySelector('.rim')!;
    this.edge = this.svg.querySelector('.edge')!;
    root.appendChild(this.svg);
    this.layout();
    window.addEventListener('resize', () => this.layout());
  }

  /** 마스크를 쓰고 있는지 */
  set(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    this.root.classList.toggle('off', !on);
  }

  private layout() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    // 폰처럼 작은 화면에서는 테두리를 얇게
    const m = Math.max(6, Math.min(w, h) * 0.03);
    const r = Math.min(w, h) * 0.2;
    // 코 주머니: 아래 가운데가 위로 솟아요
    const nw = Math.min(w * 0.17, h * 0.34);
    const nh = Math.min(h * 0.1, 90);
    const cx = w / 2;
    const L = m, R = w - m, T = m, B = h - m;
    const lens = [
      `M ${L + r} ${T}`,
      `L ${R - r} ${T}`,
      `Q ${R} ${T} ${R} ${T + r}`,
      `L ${R} ${B - r}`,
      `Q ${R} ${B} ${R - r} ${B}`,
      `L ${cx + nw / 2} ${B}`,
      `C ${cx + nw * 0.35} ${B} ${cx + nw * 0.22} ${B - nh} ${cx} ${B - nh}`,
      `C ${cx - nw * 0.22} ${B - nh} ${cx - nw * 0.35} ${B} ${cx - nw / 2} ${B}`,
      `L ${L + r} ${B}`,
      `Q ${L} ${B} ${L} ${B - r}`,
      `L ${L} ${T + r}`,
      `Q ${L} ${T} ${L + r} ${T}`,
      'Z',
    ].join(' ');
    this.rim.setAttribute('d', `M -2 -2 H ${w + 2} V ${h + 2} H -2 Z ${lens}`);
    this.edge.setAttribute('d', lens);
    // 유리 왼쪽 위에 비스듬한 반사 두 줄
    const g = this.svg.querySelector('.glare')!;
    const s = Math.min(w, h);
    g.setAttribute(
      'd',
      `M ${L + r * 0.6} ${T + s * 0.04} L ${L + r * 0.6 + s * 0.16} ${T + s * 0.04} L ${L + s * 0.04} ${T + r * 0.6 + s * 0.16} L ${L + s * 0.04} ${T + r * 0.6} Z ` +
        `M ${L + r * 0.6 + s * 0.22} ${T + s * 0.04} L ${L + r * 0.6 + s * 0.27} ${T + s * 0.04} L ${L + s * 0.04} ${T + r * 0.6 + s * 0.27} L ${L + s * 0.04} ${T + r * 0.6 + s * 0.22} Z`,
    );
    g.setAttribute('fill', 'url(#mask-glare)');
  }
}
