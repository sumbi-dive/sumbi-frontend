import { Container, Graphics } from 'pixi.js';
import { FISH, type FishSpecies } from '../data';
import { PX } from './world';

const hex = (c: string) => parseInt(c.replace('#', ''), 16);
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** 오른쪽을 바라보는 물고기 한 마리를 그려요. 꼬리는 따로 움직여요 */
function drawFish(sp: FishSpecies): { body: Container; tail: Graphics } {
  const L = 34 * sp.size;
  const H = (sp.tall ? 24 : 14) * sp.size;
  const look = sp.look;
  const body = new Container();
  const tail = new Graphics();
  const g = new Graphics();

  if (sp.crawler) {
    // 갯민숭달팽이: 납작하고 긴 몸, 주황 테두리, 뒤쪽 아가미, 앞쪽 더듬이
    g.ellipse(0, 0, L * 0.9, H * 0.35).fill(hex(look.body)).stroke({ width: 2, color: hex(look.fin) });
    g.ellipse(2, -1, L * 0.6, H * 0.15).fill({ color: hex(look.belly), alpha: 0.6 });
    for (let i = 0; i < 5; i++) {
      g.moveTo(-L * 0.6, -H * 0.2).lineTo(-L * 0.6 + (i - 2) * 3, -H * 0.2 - 9).stroke({ width: 2, color: hex(look.fin), cap: 'round' });
    }
    g.moveTo(L * 0.6, -H * 0.2).lineTo(L * 0.7, -H * 0.2 - 8).stroke({ width: 2.5, color: hex(look.fin), cap: 'round' });
    g.moveTo(L * 0.7, -H * 0.2).lineTo(L * 0.82, -H * 0.2 - 7).stroke({ width: 2.5, color: hex(look.fin), cap: 'round' });
    body.addChild(g, tail);
    return { body, tail };
  }

  // 꼬리
  tail.poly([0, 0, -L * 0.32, -H * 0.5, -L * 0.24, 0, -L * 0.32, H * 0.5]).fill(hex(look.tail ?? look.fin));
  tail.x = -L * 0.42;

  if (sp.spiny) {
    // 쏠배감펭: 부채 같은 지느러미와 가시
    for (let a = -2.6; a <= -0.4; a += 0.22) {
      g.moveTo(-L * 0.05, -H * 0.2).lineTo(-L * 0.05 + Math.cos(a) * L * 0.75, -H * 0.2 + Math.sin(a) * L * 0.75).stroke({ width: 1.2, color: hex(look.stripes!), alpha: 0.9 });
    }
    g.poly([L * 0.05, H * 0.1, -L * 0.7, H * 1.3, -L * 0.1, H * 1.6, L * 0.25, H * 0.5]).fill({ color: hex(look.fin), alpha: 0.55 });
    g.poly([L * 0.05, H * 0.1, -L * 0.4, -H * 0.2, -L * 0.75, H * 0.9]).fill({ color: hex(look.fin), alpha: 0.4 });
  } else {
    // 등지느러미
    g.poly([L * 0.18, -H * 0.42, -L * 0.3, -H * (sp.tall ? 0.6 : 0.75), -L * 0.36, -H * 0.2]).fill(hex(look.fin));
  }

  // 몸통과 배
  g.ellipse(0, 0, L / 2, H / 2).fill(hex(look.body));
  g.ellipse(L * 0.04, H * 0.18, L * 0.36, H * 0.24).fill({ color: hex(look.belly), alpha: 0.75 });

  switch (sp.id) {
    case 'clownfish':
      for (const x of [L * 0.24, -L * 0.04, -L * 0.33]) {
        g.ellipse(x, 0, 2.6 * sp.size, H * (x < -L * 0.2 ? 0.3 : 0.47)).fill(hex(look.stripes!)).stroke({ width: 1, color: hex(look.edge!) });
      }
      break;
    case 'bluetang':
      g.ellipse(-L * 0.05, -H * 0.08, L * 0.3, H * 0.2).fill(hex(look.mark!));
      g.ellipse(-L * 0.2, H * 0.05, L * 0.12, H * 0.1).fill(hex(look.body));
      break;
    case 'butterflyfish':
      g.rect(L * 0.27, -H * 0.42, 3, H * 0.84).fill(hex(look.band!));
      g.circle(-L * 0.28, -H * 0.22, 2.4).fill(hex(look.band!));
      g.ellipse(-L * 0.18, 0, L * 0.18, H * 0.42).fill({ color: hex(look.fin), alpha: 0.35 });
      break;
    case 'parrotfish':
      for (let i = 0; i < 6; i++) g.circle(-L * 0.3 + i * L * 0.1, (i % 2 ? -1 : 1) * H * 0.12, 1.6).fill(hex(look.mark!));
      g.ellipse(L * 0.48, H * 0.05, 4, 3).fill(0xeafff7);
      break;
    case 'lionfish':
      for (let i = 0; i < 6; i++) g.rect(-L * 0.36 + i * L * 0.13, -H * 0.42, 2, H * 0.84).fill({ color: hex(look.stripes!), alpha: 0.85 });
      break;
  }

  // 눈
  g.circle(L * 0.32, -H * 0.1, 2.2 * sp.size + 0.6).fill(0xffffff);
  g.circle(L * 0.33, -H * 0.1, 1.2 * sp.size + 0.4).fill(0x14202b);

  body.addChild(tail, g);
  return { body, tail };
}

export interface DiverView {
  x: number;
  y: number;
  /** 다이버가 움직이는 빠르기 (px/s) */
  speed: number;
  underwater: boolean;
}

export class Fish {
  x: number;
  y: number;
  vx = 0;
  vy = 0;
  tx = 0;
  ty = 0;
  retarget = 0;
  wag = Math.random() * 10;
  facing = 1;
  readonly view: Container;
  private tail: Graphics;
  private ox = rand(-40, 40);
  private oy = rand(-18, 18);

  constructor(readonly sp: FishSpecies, private halfW: number) {
    const drawn = drawFish(sp);
    this.view = drawn.body;
    this.tail = drawn.tail;
    this.x = this.homeX();
    this.y = rand(sp.depth[0], sp.depth[1]) * PX;
    this.pickTarget();
  }

  private homeX() {
    return this.sp.home !== undefined ? this.sp.home + rand(-50, 50) : rand(-this.halfW, this.halfW);
  }

  pickTarget() {
    this.tx = this.homeX();
    this.ty = rand(this.sp.depth[0], this.sp.depth[1]) * PX;
    this.retarget = rand(3, 8);
  }

  update(dt: number, diver: DiverView, schoolTarget?: { x: number; y: number }) {
    const sp = this.sp;
    const maxSpeed = sp.speed * 40;
    this.retarget -= dt;

    let tx = this.tx;
    let ty = this.ty;
    if (schoolTarget) {
      tx = schoolTarget.x + this.ox;
      ty = schoolTarget.y + this.oy;
    } else if (this.retarget <= 0 || Math.hypot(tx - this.x, ty - this.y) < 12) {
      this.pickTarget();
    }

    let want = maxSpeed;
    const dx = this.x - diver.x;
    const dy = this.y - diver.y;
    const dist = Math.hypot(dx, dy) || 1;

    if (diver.underwater && !sp.crawler) {
      const fleeRadius = 110 + 170 * sp.shyness;
      const hurried = diver.speed > 48;
      if (hurried && dist < fleeRadius && sp.shyness > 0.05) {
        // 서두르는 다이버를 피해 도망가요
        tx = this.x + (dx / dist) * 200;
        ty = this.y + (dy / dist) * 120;
        want = maxSpeed * 2.4;
      } else if (diver.speed < 30 && sp.shyness < 0.65 && dist < 300) {
        // 가만히 있으면 궁금해서 다가와요
        const side = dx >= 0 ? 1 : -1;
        tx = diver.x + side * (70 + sp.shyness * 80);
        ty = Math.min(Math.max(diver.y + this.oy, sp.depth[0] * PX - 60), sp.depth[1] * PX + 30);
        want = maxSpeed * 0.7;
      }
    }

    const ddx = tx - this.x;
    const ddy = ty - this.y;
    const dd = Math.hypot(ddx, ddy) || 1;
    const slow = Math.min(1, dd / 40);
    const desiredX = (ddx / dd) * want * slow;
    const desiredY = (ddy / dd) * want * slow * 0.6;
    const k = Math.min(1, dt * (want > maxSpeed ? 4 : 1.4));
    this.vx += (desiredX - this.vx) * k;
    this.vy += (desiredY - this.vy) * k;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // 수면 위나 모래 속으로는 못 가요
    this.y = Math.min(Math.max(this.y, 0.8 * PX), (sp.crawler ? sp.depth[1] : 10.4) * PX);

    // 방향 전환은 부드럽게
    if (Math.abs(this.vx) > 3) this.facing += ((this.vx > 0 ? 1 : -1) - this.facing) * Math.min(1, dt * 6);
    const sp2 = Math.hypot(this.vx, this.vy);
    this.wag += dt * (3 + sp2 * 0.25);
    this.tail.rotation = Math.sin(this.wag) * (sp.crawler ? 0 : 0.35);
    this.view.position.set(this.x, this.y);
    this.view.scale.x = this.facing;
    this.view.rotation = sp.crawler ? 0 : Math.atan2(this.vy, Math.abs(this.vx) + 20) * 0.5 * Math.sign(this.facing);
  }
}

/** 바다 전체의 물고기들 */
export class Reef {
  readonly fish: Fish[] = [];
  private schools = new Map<string, { x: number; y: number; tx: number; ty: number; t: number }>();

  constructor(private layer: Container, halfW: number) {
    for (const sp of FISH) {
      for (let i = 0; i < sp.count; i++) {
        this.fish.push(new Fish(sp, halfW));
      }
      if (sp.school) {
        const y = ((sp.depth[0] + sp.depth[1]) / 2) * PX;
        this.schools.set(sp.id, { x: -200, y, tx: 200, ty: y, t: 0 });
      }
    }
    // 바닥에 사는 친구들은 뒤쪽에 그려요
    this.fish.sort((a, b) => Number(!!b.sp.crawler) - Number(!!a.sp.crawler));
    for (const f of this.fish) this.layer.addChild(f.view);
  }

  update(dt: number, diver: DiverView, halfW: number) {
    for (const [id, s] of this.schools) {
      const sp = FISH.find((f) => f.id === id)!;
      s.t -= dt;
      const scared = diver.underwater && diver.speed > 48 && Math.hypot(s.x - diver.x, s.y - diver.y) < 200;
      if (s.t <= 0 || scared) {
        s.tx = scared ? s.x + Math.sign(s.x - diver.x || 1) * 260 : rand(-halfW * 0.8, halfW * 0.8);
        s.ty = rand(sp.depth[0], sp.depth[1]) * PX;
        s.t = scared ? 2 : rand(5, 10);
      }
      const k = Math.min(1, dt * (scared ? 1.2 : 0.25));
      s.x += (s.tx - s.x) * k;
      s.y += (s.ty - s.y) * k;
    }
    for (const f of this.fish) {
      f.update(dt, diver, f.sp.school ? this.schools.get(f.sp.id) : undefined);
    }
  }
}
