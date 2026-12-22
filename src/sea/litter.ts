import * as THREE from 'three';
import { BLUE_HOLE, KELP_VALLEY, NURSERY, SEABED_DEPTH, WRECK } from './scene';
import { OBSTACLES, bedHeight } from './reef';
import { waterize } from './water';
import { bakeStatic } from './bake';

/**
 * 27-1단계 바다 지키기: 펀다이빙 중 바닥에 떨어진 쓰레기를 줍고, 낚싯줄에 걸린 거북을 풀어 줘요.
 *
 * - 쓰레기: 비닐봉지, 캔, 페트병, 낚싯줄 뭉치, 장갑. 다이빙마다 자리가 바뀌어요
 * - 몇 개는 누군가의 집이에요 (병 속 작은 문어, 캔 속 망둑어). 그건 그대로 둬요
 * - 거북: 앞발에 낚싯줄이 세 바퀴 감겨 바닥에 엎드려 있어요. 천천히 다가가 한 바퀴씩 풀어요
 */

export type LitterKind = 'bag' | 'can' | 'bottle' | 'line' | 'glove';
export const LITTER_NAME: Record<LitterKind, string> = {
  bag: '비닐봉지',
  can: '캔',
  bottle: '페트병',
  line: '낚싯줄 뭉치',
  glove: '목장갑',
};
/** 집으로 쓰는 친구 (병 속 문어, 캔 속 망둑어) */
const RESIDENT = { bottle: '작은 문어', can: '망둑어' } as const;

interface Item {
  kind: LitterKind;
  mesh: THREE.Object3D;
  pos: THREE.Vector3;
  /** 안에 사는 친구 이름 (있으면 줍지 않아요) */
  home: string | null;
  picked: boolean;
  /** 집인 걸 알고 그대로 두었는지 */
  left: boolean;
  /** 비닐봉지는 물결에 살랑여요 */
  sway: number;
}

export interface LitterTarget {
  kind: 'litter' | 'turtle';
  name: string;
  home: string | null;
  item?: Item;
}

const BED_Y = -SEABED_DEPTH;
const COUNT = 14;
const LOOPS = 3;

/** 바닥은 10m 넘게 깊어 어두워요. 스스로 조금 밝혀서 알아볼 수 있게 해요 */
const mat = (color: THREE.ColorRepresentation, opts: THREE.MeshLambertMaterialParameters = {}) =>
  waterize(new THREE.MeshLambertMaterial({ color, emissive: new THREE.Color(color).multiplyScalar(0.22), ...opts }), true);

/** 쓰레기 모양 (모두 작아서 한 번에 만들어 둬요) */
function makeLitter(kind: LitterKind, home: boolean): THREE.Object3D {
  const g = new THREE.Group();
  if (kind === 'bag') {
    // 반쯤 가라앉은 비닐봉지: 구겨진 반투명 막
    const geo = new THREE.PlaneGeometry(0.34, 0.42, 6, 6);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      p.setZ(i, 0.05 * Math.sin(x * 19 + y * 7) + 0.04 * Math.cos(y * 23) + 0.12 * (0.21 - Math.abs(y)) * (0.17 - Math.abs(x)) * 8);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat('#eef3f2', { transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2 + 0.25;
    m.position.y = 0.04;
    // 손잡이 구멍 쪽
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 4, 10, Math.PI), m.material);
    h.position.set(0, 0.05, -0.22);
    h.rotation.x = -0.4;
    g.add(m, h);
  } else if (kind === 'can') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.12, 12, 1, true), mat('#c8322c'));
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0335, 0.0335, 0.03, 12, 1, true), mat('#e8e6e0'));
    const top = new THREE.Mesh(new THREE.CircleGeometry(0.033, 12), mat('#b9bcbf'));
    top.position.y = 0.06;
    top.rotation.x = -Math.PI / 2;
    g.add(body, band, top);
    // 바닥 쪽은 열려 있어 안이 어두워요
    const inside = new THREE.Mesh(new THREE.CircleGeometry(0.031, 12), new THREE.MeshBasicMaterial({ color: '#0d1514' }));
    inside.position.y = -0.059;
    inside.rotation.x = Math.PI / 2;
    g.add(inside);
    g.rotation.z = Math.PI / 2;
    g.position.y = 0.032;
    if (home) {
      // 캔 입구로 고개를 내민 망둑어
      const fish = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6).scale(1, 1, 1.4), mat('#d7b98c'));
      fish.position.set(0, -0.068, 0);
      fish.rotation.x = Math.PI / 2;
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.005, 6, 4), new THREE.MeshBasicMaterial({ color: '#101010' }));
      eye.position.set(0.012, -0.078, 0.008);
      const eye2 = eye.clone();
      eye2.position.x = -0.012;
      g.add(fish, eye, eye2);
    }
  } else if (kind === 'bottle') {
    const glass = mat('#a9d9cf', { transparent: true, opacity: 0.55, depthWrite: false });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.19, 12, 1, true), glass);
    const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.042, 0.05, 12, 1, true), glass);
    shoulder.position.y = 0.12;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.035, 10, 1, true), glass);
    neck.position.y = 0.16;
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.0425, 0.0425, 0.06, 12, 1, true), mat('#3f7fc4'));
    label.position.y = -0.01;
    g.add(body, shoulder, neck, label);
    if (!home) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.016, 10), mat('#f0f0ea'));
      cap.position.y = 0.185;
      g.add(cap);
    } else {
      // 병 속에 들어앉은 작은 문어: 입구 밖으로 머리를 반쯤 내밀고, 다리를 병에 감아요
      const skin = mat('#e0773d');
      const inside = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8).scale(1, 1.8, 1), skin);
      inside.position.y = 0.06;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10).scale(1, 1.15, 1), skin);
      head.position.y = 0.2;
      g.add(inside, head);
      const white = new THREE.MeshBasicMaterial({ color: '#f4ecc8' });
      const black = new THREE.MeshBasicMaterial({ color: '#050505' });
      for (const sx of [-1, 1]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), white);
        eye.position.set(0.017 * sx, 0.19, 0.022);
        const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.004, 0.004), black);
        pupil.position.set(0.017 * sx, 0.19, 0.032);
        g.add(eye, pupil);
      }
      // 다리 셋: 병 목과 어깨를 감싸요
      for (let i = 0; i < 3; i++) {
        const arm = new THREE.Mesh(new THREE.TorusGeometry(0.03 + i * 0.006, 0.006, 5, 14, Math.PI * 1.1), skin);
        arm.position.set(0, 0.165 - i * 0.018, 0);
        arm.rotation.set(Math.PI / 2, 0, i * 2.1);
        g.add(arm);
      }
    }
    g.rotation.z = Math.PI / 2;
    g.rotation.y = 0.3;
    g.position.y = 0.04;
  } else if (kind === 'line') {
    // 엉킨 낚싯줄과 낡은 봉돌
    const line = mat('#d5ebe0', { transparent: true, opacity: 0.85 });
    for (let i = 0; i < 5; i++) {
      const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(0.05 + i * 0.012, 0.0028, 48, 4, 2 + (i % 3), 3 + (i % 2)), line);
      knot.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      knot.scale.y = 0.45;
      g.add(knot);
    }
    const sinker = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), mat('#6f7275'));
    sinker.position.set(0.09, -0.02, 0.03);
    g.add(sinker);
    g.position.y = 0.035;
  } else {
    // 손바닥이 빨간 목장갑
    const palmGeo = new THREE.BoxGeometry(0.1, 0.022, 0.11, 2, 1, 2);
    const palm = new THREE.Mesh(palmGeo, mat('#e5dfcd'));
    const coat = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.004, 0.108), mat('#c43b2f'));
    coat.position.y = 0.012; // 손바닥이 위로 오게 떨어졌어요
    g.add(palm, coat);
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.055, 2, 6), mat('#e5dfcd'));
      f.rotation.x = Math.PI / 2;
      f.position.set(-0.036 + i * 0.024, 0, 0.09 + (i === 0 || i === 3 ? -0.01 : 0));
      f.rotation.y = (i - 1.5) * 0.12;
      g.add(f);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.04, 2, 6), mat('#e5dfcd'));
    thumb.rotation.set(Math.PI / 2, 0, 0.9);
    thumb.position.set(0.065, 0, 0.02);
    g.add(thumb);
    g.position.y = 0.014;
  }
  const wrap = new THREE.Group();
  wrap.add(g);
  return wrap;
}

/** 바닥에서 쓰레기를 둘 수 있는 자리인지 (구멍·골짜기 깊은 곳, 난파선, 바위 안은 피해요) */
export function freeSpot(x: number, z: number, nurseryOk = false) {
  if (Math.hypot(x - BLUE_HOLE.x, z - BLUE_HOLE.z) < BLUE_HOLE.outer + 1) return false;
  if (Math.hypot(x - KELP_VALLEY.x, z - KELP_VALLEY.z) < KELP_VALLEY.inner + 1.5) return false;
  if (Math.hypot(x - WRECK.x, z - WRECK.z) < WRECK.len * 0.6 + 1) return false;
  if (!nurseryOk && Math.hypot(x - NURSERY.x, z - NURSERY.z) < 3.6) return false;
  const y = BED_Y + bedHeight(x, z);
  for (const o of OBSTACLES) {
    const q = Math.hypot((x - o.c.x) / (o.r.x + 0.25), (y - o.c.y) / (o.r.y + 0.25), (z - o.c.z) / (o.r.z + 0.25));
    if (q < 1) return false;
  }
  return true;
}

// ── 거북 ───────────────────────────────────────────────
/** 푸른바다거북: 등딱지·배딱지·머리·네 발. 앞발 둘은 따로 움직여요 */
class Turtle {
  readonly group = new THREE.Group();
  private finL: THREE.Mesh;
  private finR: THREE.Mesh;
  private rearL: THREE.Mesh;
  private rearR: THREE.Mesh;
  private head: THREE.Mesh;
  private loops: THREE.Mesh[] = [];
  private trail: THREE.Mesh;
  /** 남은 감긴 바퀴 */
  left = LOOPS;
  /** 풀려난 뒤 지난 시간 (풀리기 전엔 -1) */
  freeT = -1;
  private vel = new THREE.Vector3();
  private t = Math.random() * 10;
  home = new THREE.Vector3();

  constructor() {
    // 등딱지: 눌린 공에 비늘판 무늬
    const shell = new THREE.SphereGeometry(0.42, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    shell.scale(1, 0.42, 1.22);
    const col = new THREE.Color();
    const dark = new THREE.Color('#5e4527');
    const light = new THREE.Color('#b89155');
    const p = shell.attributes.position;
    const colors: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const plate = Math.abs(Math.sin(x * 11) * Math.sin(z * 9 + 0.5));
      col.copy(dark).lerp(light, 0.35 + 0.5 * plate);
      colors.push(col.r, col.g, col.b);
    }
    shell.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const shellMesh = new THREE.Mesh(shell, waterize(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#2a2010' }), true));
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.4, 18, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(0.95, 0.18, 1.15), mat('#d9c48e'));
    const skin = mat('#8a9868');
    this.head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8).scale(0.9, 0.8, 1.25), skin);
    this.head.position.set(0, 0.03, 0.58);
    const eyeM = new THREE.MeshBasicMaterial({ color: '#141414' });
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 4), eyeM);
      e.position.set(0.07 * s, 0.03, 0.06);
      this.head.add(e);
    }
    const fin = (len: number, w: number) => {
      const g = new THREE.SphereGeometry(1, 12, 6).scale(len, 0.035, w);
      g.translate(len * 0.9, 0, 0);
      return g;
    };
    this.finL = new THREE.Mesh(fin(0.36, 0.11), skin);
    this.finR = new THREE.Mesh(fin(0.36, 0.11), skin);
    this.finL.position.set(0.3, -0.02, 0.28);
    this.finR.position.set(-0.3, -0.02, 0.28);
    this.finR.rotation.y = Math.PI;
    this.rearL = new THREE.Mesh(fin(0.15, 0.07), skin);
    this.rearR = new THREE.Mesh(fin(0.15, 0.07), skin);
    this.rearL.position.set(0.22, -0.02, -0.4);
    this.rearR.position.set(-0.22, -0.02, -0.4);
    this.rearL.rotation.y = -0.6;
    this.rearR.rotation.y = Math.PI + 0.6;
    this.group.add(shellMesh, belly, this.head, this.finL, this.finR, this.rearL, this.rearR);

    // 왼쪽 앞발에 감긴 낚싯줄 세 바퀴와 바닥으로 늘어진 줄
    const lineMat = mat('#e2f2ea', { transparent: true, opacity: 0.9 });
    for (let i = 0; i < LOOPS; i++) {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.075 - i * 0.008, 0.006, 4, 16), lineMat);
      loop.position.set(0.18 + i * 0.09, 0, 0);
      loop.rotation.y = Math.PI / 2 + (i - 1) * 0.35;
      this.finL.add(loop);
      this.loops.push(loop);
    }
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.35, -0.02, 0.28),
      new THREE.Vector3(0.6, -0.08, 0.5),
      new THREE.Vector3(0.85, -0.13, 0.35),
      new THREE.Vector3(1.1, -0.15, 0.7),
    ]);
    this.trail = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.004, 4), lineMat);
    this.group.add(this.trail);
  }

  /** 바닥에 엎드린 채로 둬요 */
  place(x: number, z: number, yaw: number) {
    this.home.set(x, BED_Y + bedHeight(x, z) + 0.12, z);
    this.group.position.copy(this.home);
    this.group.rotation.set(0, yaw, 0);
    this.left = LOOPS;
    this.freeT = -1;
    this.vel.set(0, 0, 0);
    this.group.visible = true;
    this.loops.forEach((l) => (l.visible = true));
    this.trail.visible = true;
  }

  /** 한 바퀴 풀어요. 다 풀리면 true */
  loosen() {
    if (this.left <= 0) return false;
    this.left--;
    this.loops[this.left].visible = false;
    if (this.left > 0) return false;
    this.trail.visible = false;
    this.freeT = 0;
    return true;
  }

  get tangled() {
    return this.left > 0;
  }

  update(dt: number, from: THREE.Vector3) {
    this.t += dt;
    const t = this.t;
    if (this.freeT < 0) {
      // 걸린 채로: 가끔 앞발을 버둥이고 고개를 들어요
      const tug = Math.max(0, Math.sin(t * 0.7)) ** 6;
      this.finL.rotation.z = -0.15 + 0.35 * tug;
      this.finR.rotation.z = -0.1 - 0.4 * tug;
      this.head.rotation.x = -0.15 - 0.25 * Math.max(0, Math.sin(t * 0.45));
      return;
    }
    // 풀려나면 나에게서 멀어지며 천천히 떠올라 헤엄쳐 가요
    this.freeT += dt;
    const g = this.group;
    const away = new THREE.Vector3(g.position.x - from.x, 0, g.position.z - from.z);
    if (away.lengthSq() < 1e-4) away.set(0, 0, 1);
    away.normalize();
    const up = g.position.y < -4 ? 0.35 : 0;
    const want = away.multiplyScalar(0.7).setY(up);
    this.vel.lerp(want, Math.min(1, dt * 0.6));
    g.position.addScaledVector(this.vel, dt);
    const yaw = Math.atan2(this.vel.x, this.vel.z);
    g.rotation.y += (Math.atan2(Math.sin(yaw - g.rotation.y), Math.cos(yaw - g.rotation.y))) * Math.min(1, dt * 1.5);
    g.rotation.x = -Math.atan2(this.vel.y, Math.hypot(this.vel.x, this.vel.z)) * 0.8;
    // 앞발로 크게 날갯짓
    const flap = Math.sin(t * 3.2);
    this.finL.rotation.z = 0.55 * flap;
    this.finR.rotation.z = -0.55 * flap;
    this.finL.rotation.y = 0.3 * Math.cos(t * 3.2);
    this.finR.rotation.y = Math.PI - 0.3 * Math.cos(t * 3.2);
    this.head.rotation.x = 0;
    if (this.freeT > 25) g.visible = false;
  }
}

/** 거북이 걸려 있을 만한 자리 (산호초 둘레 모래밭) */
const TURTLE_SPOTS: [number, number][] = [
  [8.5, 8],
  [-6, 9],
  [11, -9],
  [-9, -1.5],
  [5, 13],
];

export class Litter {
  readonly group = new THREE.Group();
  private items: Item[] = [];
  private turtle = new Turtle();
  private camDir = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  /** 이번 다이빙에 주운 개수 */
  picked = 0;
  /** 이번 다이빙에 거북을 풀어 줬는지 */
  freed = false;
  private time = 0;

  constructor() {
    this.group.add(this.turtle.group);
    this.group.visible = false;
  }

  /** 새 다이빙: 쓰레기를 새로 흩고 거북을 다시 걸어 둬요 */
  reset() {
    for (const it of this.items) this.group.remove(it.mesh);
    this.items = [];
    this.picked = 0;
    this.freed = false;
    const kinds: LitterKind[] = ['bag', 'can', 'bottle', 'line', 'glove'];
    let homes = 0;
    for (let tries = 0; this.items.length < COUNT && tries < 400; tries++) {
      // 줄 둘레 산호초에 많고, 몇 개는 켈프 골짜기 비탈까지
      const valley = this.items.length >= COUNT - 2;
      const a = Math.random() * Math.PI * 2;
      const r = valley ? KELP_VALLEY.outer - 1.2 + Math.random() * 1.5 : 2.5 + Math.sqrt(Math.random()) * 18;
      const x = (valley ? KELP_VALLEY.x : 0) + Math.cos(a) * r;
      const z = (valley ? KELP_VALLEY.z : 0) + Math.sin(a) * r;
      if (!freeSpot(x, z)) continue;
      if (this.items.some((o) => Math.hypot(o.pos.x - x, o.pos.z - z) < 2.2)) continue;
      const kind = kinds[this.items.length % kinds.length];
      // 병·캔 가운데 둘은 누군가의 집이에요
      const home = (kind === 'bottle' || kind === 'can') && homes < 2 && Math.random() < 0.6 ? RESIDENT[kind] : null;
      if (home) homes++;
      const mesh = makeLitter(kind, !!home);
      // 조각을 하나로 (비닐봉지 막은 따로 살랑여요)
      bakeStatic(mesh, kind === 'bag' ? [mesh.children[0]] : []);
      const pos = new THREE.Vector3(x, BED_Y + bedHeight(x, z), z);
      mesh.position.copy(pos);
      mesh.rotation.y = Math.random() * Math.PI * 2;
      this.group.add(mesh);
      this.items.push({ kind, mesh, pos, home, picked: false, left: false, sway: Math.random() * 6 });
    }
    const spots = TURTLE_SPOTS.filter(([x, z]) => freeSpot(x, z));
    const [tx, tz] = spots[Math.floor(Math.random() * spots.length)] ?? TURTLE_SPOTS[0];
    this.turtle.place(tx, tz, Math.random() * Math.PI * 2);
  }

  show(on: boolean) {
    this.group.visible = on;
  }

  get turtlePos() {
    return this.turtle.group.position;
  }

  get turtleTangled() {
    return this.turtle.tangled;
  }

  get turtleLeft() {
    return this.turtle.left;
  }

  update(dt: number, from: THREE.Vector3) {
    if (!this.group.visible) return;
    this.time += dt;
    for (const it of this.items) {
      if (it.picked || it.kind !== 'bag') continue;
      // 비닐봉지는 바닥 물결에 살랑여요
      const c = it.mesh.children[0];
      c.rotation.x = 0.12 * Math.sin(this.time * 0.9 + it.sway);
      c.position.y = 0.02 + 0.025 * Math.max(0, Math.sin(this.time * 0.6 + it.sway));
    }
    this.turtle.update(dt, from);
  }

  /** 손 닿는 곳 (1.6m 안, 화면 가운데 22도 안)에서 가장 가운데 있는 것 */
  target(camera: THREE.Camera): LitterTarget | null {
    if (!this.group.visible) return null;
    camera.getWorldDirection(this.camDir);
    let best: LitterTarget | null = null;
    let bestDot = Math.cos(THREE.MathUtils.degToRad(22));
    for (const it of this.items) {
      if (it.picked || it.left) continue;
      const v = this.tmp.copy(it.pos).sub(camera.position);
      const d = v.length();
      if (d > 1.6 || d < 0.05) continue;
      const dot = v.divideScalar(d).dot(this.camDir);
      if (dot > bestDot) {
        bestDot = dot;
        best = { kind: 'litter', name: LITTER_NAME[it.kind], home: it.home, item: it };
      }
    }
    if (this.turtle.tangled) {
      const v = this.tmp.copy(this.turtle.group.position).sub(camera.position);
      const d = v.length();
      // 거북은 커서 조금 멀리서도, 조금 비껴 봐도 돼요
      if (d < 2.0 && d > 0.05 && v.divideScalar(d).dot(this.camDir) > Math.max(bestDot, Math.cos(THREE.MathUtils.degToRad(28)))) {
        best = { kind: 'turtle', name: '거북', home: null };
      }
    }
    return best;
  }

  /** 멀리 보이는 첫 쓰레기 (처음 한 번 알려주려고): 6m 안, 화면 가운데 18도 안 */
  spotted(camera: THREE.Camera): string | null {
    if (!this.group.visible) return null;
    camera.getWorldDirection(this.camDir);
    const minDot = Math.cos(THREE.MathUtils.degToRad(18));
    for (const it of this.items) {
      if (it.picked || it.left || it.home) continue;
      const v = this.tmp.copy(it.pos).sub(camera.position);
      const d = v.length();
      if (d < 6 && d > 1.6 && v.divideScalar(d).dot(this.camDir) > minDot) return LITTER_NAME[it.kind];
    }
    return null;
  }

  /** 주웠어요 */
  take(t: LitterTarget) {
    if (!t.item || t.item.picked) return;
    t.item.picked = true;
    t.item.mesh.visible = false;
    this.picked++;
  }

  /** 누군가의 집이라 그대로 둬요 (다시 줍자고 하지 않아요) */
  leave(t: LitterTarget) {
    if (t.item) t.item.left = true;
  }

  /** 거북 앞발 줄을 한 바퀴 풀어요. 다 풀리면 true */
  loosen() {
    const done = this.turtle.loosen();
    if (done) this.freed = true;
    return done;
  }

  /** 아직 남은 쓰레기 수 (집 빼고) */
  get remaining() {
    return this.items.filter((i) => !i.picked && !i.home).length;
  }
}
