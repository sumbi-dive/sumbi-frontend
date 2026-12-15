import { Container, Graphics } from 'pixi.js';

/** 1m를 몇 픽셀로 그릴지 */
export const PX = 64;
/** 바닥 줄 끝(플레이트)과 모래 바닥 수심 */
export const PLATE_DEPTH = 10;
export const SEABED_DEPTH = 10.6;

const HALF_W = 1600;

type Stop = [depth: number, color: number];

// 깊어질수록 햇빛 파랑에서 짙은 파랑으로
const WATER: Stop[] = [
  [0, 0x58c4d8],
  [3, 0x3aa6c6],
  [7, 0x2685ad],
  [11, 0x1a6890],
  [16, 0x10476a],
];

const SKY: Stop[] = [
  [-10, 0x9fd8f0],
  [0, 0xe6f6fb],
];

export function lerpColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

function colorAt(stops: Stop[], depth: number): number {
  if (depth <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [d1, c1] = stops[i];
    const [d0, c0] = stops[i - 1];
    if (depth <= d1) return lerpColor(c0, c1, (depth - d0) / (d1 - d0));
  }
  return stops[stops.length - 1][1];
}

export function waterColor(depth: number) {
  return colorAt(WATER, depth);
}

/** 바다 전체 장면: 하늘, 물, 빛줄기, 줄, 산호, 플랑크톤 */
export class SeaWorld {
  readonly root = new Container();
  /** 물고기와 다이버가 들어가는 층 (산호 앞, 수면 뒤) */
  readonly actors = new Container();

  private surface = new Graphics();
  private rays = new Graphics();
  private anemone = new Graphics();
  private weeds = new Graphics();
  private plankton = new Graphics();
  private motes: { x: number; y: number; r: number; a: number; s: number }[] = [];
  private time = 0;

  constructor() {
    const back = new Graphics();
    this.drawWater(back);
    this.root.addChild(back);
    this.root.addChild(this.rays);

    const reefBack = new Graphics();
    this.drawReefBack(reefBack);
    this.root.addChild(reefBack);

    const line = new Graphics();
    this.drawLine(line);
    this.root.addChild(line);

    this.root.addChild(this.weeds);
    this.root.addChild(this.actors);

    const reefFront = new Graphics();
    this.drawReefFront(reefFront);
    this.root.addChild(reefFront);
    this.root.addChild(this.anemone);

    this.root.addChild(this.plankton);
    this.root.addChild(this.surface);

    for (let i = 0; i < 90; i++) {
      this.motes.push({
        x: (Math.random() - 0.5) * 1400,
        y: Math.random() * 900,
        r: 0.6 + Math.random() * 1.6,
        a: 0.15 + Math.random() * 0.35,
        s: 3 + Math.random() * 8,
      });
    }
  }

  private drawWater(g: Graphics) {
    // 하늘
    for (let d = -10; d < 0; d += 0.25) {
      g.rect(-HALF_W, d * PX, HALF_W * 2, 0.25 * PX + 1).fill(colorAt(SKY, d));
    }
    // 물: 0.25m 띠를 겹쳐 부드러운 그라데이션을 만들어요
    for (let d = 0; d < SEABED_DEPTH + 6; d += 0.25) {
      g.rect(-HALF_W, d * PX, HALF_W * 2, 0.25 * PX + 1).fill(waterColor(d));
    }
  }

  private drawLine(g: Graphics) {
    // 다이빙 줄
    g.moveTo(0, -4).lineTo(0, PLATE_DEPTH * PX).stroke({ width: 2, color: 0xf6efe0, alpha: 0.85 });
    // 깊이 표시 (2m마다)
    for (let d = 2; d < PLATE_DEPTH; d += 2) {
      g.rect(-5, d * PX - 1.5, 10, 3).fill({ color: 0xffd166, alpha: 0.9 });
    }
    // 바닥 플레이트
    g.roundRect(-16, PLATE_DEPTH * PX, 32, 6, 3).fill(0xffd166);
    g.moveTo(0, PLATE_DEPTH * PX + 6).lineTo(0, SEABED_DEPTH * PX).stroke({ width: 2, color: 0xf6efe0, alpha: 0.6 });
    // 수면 부이
    g.ellipse(0, -2, 26, 12).fill(0xff7b54);
    g.ellipse(0, -6, 18, 5).fill({ color: 0xffffff, alpha: 0.35 });
  }

  private drawReefBack(g: Graphics) {
    const bed = SEABED_DEPTH * PX;
    // 멀리 보이는 바위 언덕
    g.poly([-HALF_W, bed + 40, -900, bed - 90, -620, bed - 40, -420, bed - 130, -300, bed + 40]).fill({ color: 0x1d5f7c, alpha: 0.7 });
    g.poly([260, bed + 40, 420, bed - 110, 640, bed - 60, 860, bed - 150, HALF_W, bed + 40]).fill({ color: 0x1d5f7c, alpha: 0.7 });
    // 산호 바위 (봄미): 줄 왼쪽에 8m까지 솟아 있어요
    g.poly([-420, bed + 10, -380, bed - 120, -320, bed - 170, -240, bed - 160, -190, bed - 90, -160, bed + 10]).fill(0x5d6f6a);
    g.ellipse(-290, bed - 160, 70, 26).fill(0x6f857e);
  }

  private drawReefFront(g: Graphics) {
    const bed = SEABED_DEPTH * PX;
    // 모래 바닥
    const pts: number[] = [-HALF_W, bed + 1600, -HALF_W, bed];
    for (let x = -HALF_W; x <= HALF_W; x += 80) {
      pts.push(x, bed + Math.sin(x * 0.013) * 6 + Math.cos(x * 0.031) * 3);
    }
    pts.push(HALF_W, bed, HALF_W, bed + 1600);
    g.poly(pts).fill(0xe9d9b0);
    g.rect(-HALF_W, bed + 10, HALF_W * 2, 1600).fill(0xd9c597);

    // 뇌산호
    const brain = (x: number, r: number, c: number) => {
      g.ellipse(x, bed - r * 0.5, r, r * 0.75).fill(c);
      for (let i = 1; i < 4; i++) {
        g.ellipse(x, bed - r * 0.5, r * (1 - i * 0.22), r * 0.75 * (1 - i * 0.22)).stroke({ width: 1.5, color: 0xffffff, alpha: 0.18 });
      }
    };
    brain(-150, 34, 0xc9a26b);
    brain(210, 26, 0xb38d9e);
    brain(-520, 40, 0xa8b46b);

    // 가지산호
    const branch = (x: number, h: number, c: number) => {
      const twig = (x0: number, y0: number, ang: number, len: number, w: number, depth: number) => {
        const x1 = x0 + Math.sin(ang) * len;
        const y1 = y0 - Math.cos(ang) * len;
        g.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: w, color: c, cap: 'round' });
        if (depth > 0) {
          twig(x1, y1, ang - 0.45, len * 0.72, w * 0.75, depth - 1);
          twig(x1, y1, ang + 0.4, len * 0.7, w * 0.75, depth - 1);
        }
      };
      twig(x, bed, 0, h, 7, 3);
    };
    branch(-90, 28, 0xff9e8a);
    branch(120, 34, 0xf2c14e);
    branch(-330, 26, 0xff9e8a);
    branch(340, 30, 0xb8a1ff);
    branch(-240, 22, 0xf2c14e);

    // 부채산호
    const fan = (x: number, r: number, c: number) => {
      for (let a = -1.1; a <= 1.1; a += 0.18) {
        g.moveTo(x, bed).lineTo(x + Math.sin(a) * r, bed - Math.cos(a) * r).stroke({ width: 1.5, color: c, alpha: 0.85 });
      }
      g.arc(x, bed, r, -Math.PI / 2 - 1.1, -Math.PI / 2 + 1.1).stroke({ width: 2, color: c, alpha: 0.9 });
    };
    fan(270, 46, 0xe0607e);
    fan(-450, 52, 0xe0607e);

    // 쏠배감펭이 머무는 바위
    g.ellipse(80, bed - 4, 44, 18).fill(0x7c8a85);
    g.ellipse(70, bed - 10, 30, 10).fill({ color: 0xffffff, alpha: 0.08 });
  }

  /** 매 프레임 움직이는 것들: 수면 물결, 빛줄기, 말미잘, 해초, 플랑크톤 */
  update(dt: number, cameraY: number, viewH: number, depthOfView: number) {
    this.time += dt;
    const t = this.time;

    // 수면 물결
    const s = this.surface;
    s.clear();
    const wave: number[] = [];
    for (let x = -HALF_W; x <= HALF_W; x += 24) {
      wave.push(x, Math.sin(x * 0.02 + t * 1.4) * 3 + Math.sin(x * 0.007 - t * 0.8) * 2);
    }
    s.poly([...wave, HALF_W, 14, -HALF_W, 14]).fill({ color: 0xffffff, alpha: 0.16 });
    for (let i = 0; i < wave.length - 2; i += 2) {
      s.moveTo(wave[i], wave[i + 1]).lineTo(wave[i + 2], wave[i + 3]);
    }
    s.stroke({ width: 2, color: 0xffffff, alpha: 0.7 });

    // 빛줄기: 수면에서 비스듬히 내려와요
    const r = this.rays;
    r.clear();
    for (let i = 0; i < 7; i++) {
      const x = -700 + i * 230 + Math.sin(t * 0.25 + i * 1.7) * 60;
      const w = 40 + (i % 3) * 25;
      const len = 7 * PX + (i % 2) * 2 * PX;
      const alpha = 0.06 + 0.04 * Math.sin(t * 0.5 + i);
      r.poly([x, 0, x + w, 0, x + w + 140, len, x + 120, len]).fill({ color: 0xffffff, alpha });
    }

    // 말미잘: 흰동가리 집
    const a = this.anemone;
    a.clear();
    const bed = SEABED_DEPTH * PX;
    const ax = -40;
    for (let i = 0; i < 22; i++) {
      const base = ax - 22 + i * 2;
      const sway = Math.sin(t * 1.3 + i * 0.5) * 7;
      a.moveTo(base, bed - 4).quadraticCurveTo(base + sway * 0.5, bed - 22, base + sway + (i - 11) * 1.6, bed - 34 - (i % 3) * 5);
    }
    a.stroke({ width: 3, color: 0xf3b6d0, cap: 'round' });
    a.ellipse(ax, bed - 3, 24, 7).fill(0xc76b98);

    // 해초
    const w = this.weeds;
    w.clear();
    for (const [x, h] of [[-200, 70], [-185, 50], [170, 80], [185, 60], [420, 90], [-600, 75]] as const) {
      w.moveTo(x, bed);
      for (let k = 1; k <= 6; k++) {
        const yy = bed - (h * k) / 6;
        w.lineTo(x + Math.sin(t * 0.9 + k * 0.6 + x) * k * 2.2, yy);
      }
      w.stroke({ width: 4, color: 0x3f9e6b, alpha: 0.9, cap: 'round' });
    }

    // 플랑크톤: 화면 주변을 감싸며 천천히 떠다녀요. 깊을수록 반짝임이 잘 보여요
    const p = this.plankton;
    p.clear();
    const glow = Math.min(1, 0.35 + depthOfView / 14);
    for (const m of this.motes) {
      m.y -= m.s * dt;
      m.x += Math.sin(t * 0.3 + m.s) * 4 * dt;
      // 카메라 위치 기준으로 감싸기
      const top = cameraY - viewH * 0.6;
      const span = viewH * 1.2;
      let yy = ((((m.y - top) % span) + span) % span) + top;
      if (yy < 4) continue; // 물 밖에는 그리지 않아요
      p.circle(m.x, yy, m.r).fill({ color: 0xffffff, alpha: m.a * glow });
    }
  }
}
