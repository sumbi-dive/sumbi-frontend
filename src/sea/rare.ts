import * as THREE from 'three';
import { seaHealth } from '../health';
import { persist, save } from '../save';
import type { SeaId, TimeId, WeatherId } from '../data';
import { SEA, TIME, WEATHER } from '../seas';
import { KELP_VALLEY } from './scene';
import { waterize } from './water';

/**
 * 28단계 드문 만남: 혹등고래 · 고래상어 · 남방큰돌고래 · 개복치.
 *
 * 물속에 있는 동안 45초마다 한 번 운을 봐요. 오면 바다·시간대·날씨에 맞는 손님 하나가 찾아와요.
 * - 소리가 있는 손님(고래 노래, 돌고래 휘파람)은 먼저 소리로 알리고, 나머지는 해솔이 "저기 봐요" 해요
 * - 손님은 정해진 거리만큼 옆을 곧게 지나가요. 1.5초 바라보면 만나요
 * - 쫓아가 가까이 가면 비켜 가고, 손님마다 수칙을 배워요
 * - 바다 건강이 높을수록, 오래 못 만났을수록 더 자주 와요
 */

export type RareEvent = 'song' | 'pass' | 'met' | 'close' | 'gone';

export interface RareDef {
  id: string;
  name: string;
  scientific: string;
  icon: string;
  /** 도감: 언제 어디서 오는지 */
  where: string;
  note: string;
  seas: SeaId[];
  times: TimeId[];
  weathers?: WeatherId[];
  /** 얼마나 자주 오는지 (날씨에 따라 바뀌기도 해요) */
  weight: (w: WeatherId) => number;
  sound: 'whale' | 'dolphin' | null;
  rule: string;
  /** 지나가는 길: 나와의 거리, 높이, 빠르기, 길이, 비켜 가기 시작하는 거리 */
  dist: number;
  y: number;
  speed: number;
  path: number;
  close: number;
  /** 소리 없이 올 때 해솔이 하는 말 */
  spot: string;
}

export const RARE: RareDef[] = [
  {
    id: 'humpback',
    name: '혹등고래',
    scientific: 'Megaptera novaeangliae',
    icon: '🐋',
    where: '두 바다 · 언제든 · 노래가 먼저 들려요',
    note: '수컷은 같은 노래를 몇 시간씩 되풀이해요. 그 노래는 물을 타고 수십 km까지 가요.',
    seas: ['tropical', 'jeju'],
    times: ['day', 'sunset', 'night'],
    weight: () => 1,
    sound: 'whale',
    rule: 'whale-distance',
    dist: 15,
    y: -4.3,
    speed: 1.7,
    path: 46,
    close: 11,
    spot: '저 멀리 큰 그림자가 지나가요 · 천천히 둘러봐요',
  },
  {
    id: 'whaleshark',
    name: '고래상어',
    scientific: 'Rhincodon typus',
    icon: '🦈',
    where: '열대 바다 · 낮과 노을 · 비 오지 않는 날',
    note: '세상에서 가장 큰 물고기예요. 이빨 대신 넓은 입으로 작은 플랑크톤을 걸러 먹어요. 점무늬는 사람 지문처럼 하나하나 달라요.',
    seas: ['tropical'],
    times: ['day', 'sunset'],
    weathers: ['clear', 'cloudy'],
    weight: () => 1.2,
    sound: null,
    rule: 'whaleshark-space',
    dist: 8,
    y: -3.2,
    speed: 1.0,
    path: 30,
    close: 4,
    spot: '저기 봐요! 커다란 점무늬 그림자가 다가와요',
  },
  {
    id: 'jejudolphin',
    name: '남방큰돌고래',
    scientific: 'Tursiops aduncus',
    icon: '🐬',
    where: '제주 바다 · 낮과 노을 · 휘파람이 먼저 들려요',
    note: '제주 바다에만 백여 마리가 살아요. 해안 가까이를 무리 지어 다니며 서로 휘파람으로 이름을 불러요.',
    seas: ['jeju'],
    times: ['day', 'sunset'],
    weight: () => 2,
    sound: 'dolphin',
    rule: 'dolphin-wild',
    dist: 10,
    y: -2.6,
    speed: 3.6,
    path: 60,
    close: 5,
    spot: '돌고래 떼가 와요!',
  },
  {
    id: 'mola',
    name: '개복치',
    scientific: 'Mola mola',
    icon: '🐡',
    where: '두 바다 · 낮 · 흐린 날에 더 자주',
    note: '꼬리 대신 둥근 키지느러미가 있는 커다란 물고기예요. 깊은 찬물에서 먹이를 찾고, 가끔 얕은 곳에 올라와 몸을 데우거나 청소물고기에게 몸을 맡겨요.',
    seas: ['tropical', 'jeju'],
    times: ['day'],
    weight: (w) => (w === 'cloudy' || w === 'rain' ? 2 : 1),
    sound: null,
    rule: 'mola-calm',
    dist: 7,
    y: -2.8,
    speed: 0.5,
    path: 18,
    close: 3.5,
    spot: '저기, 둥글고 납작한 물고기가 떠 있어요',
  },
];

const LEN = 10;
/** 운을 보는 간격 (물속에 있는 시간, 초) */
const CHECK = 45;
const SONG_TIME = { whale: 28, dolphin: 9 };

/** 혹등고래: 길쭉한 몸, 몸의 1/3이나 되는 긴 가슴지느러미, 넓은 꼬리. 등은 짙고 배는 하얘요 */
class Whale {
  readonly group = new THREE.Group();
  private tail = new THREE.Group();
  private flukes = new THREE.Group();
  private finL: THREE.Mesh;
  private finR: THREE.Mesh;

  constructor() {
    // 몸통: 옆에서 본 굵기를 돌려 만들고 z축으로 눕혀요 (머리 +z)
    const prof: THREE.Vector2[] = [];
    const N = 28;
    for (let i = 0; i <= N; i++) {
      const u = i / N; // 0 꼬리 ~ 1 머리
      const r = u < 0.02 ? 0.05 : 1.25 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.75)), 0.8) * (u > 0.85 ? 1 - (u - 0.85) * 1.6 : 1) + 0.06;
      prof.push(new THREE.Vector2(Math.max(0.02, r), (u - 0.5) * LEN));
    }
    const body = new THREE.LatheGeometry(prof, 20);
    body.rotateX(Math.PI / 2);
    body.scale(1, 0.85, 1);
    const colors: number[] = [];
    const p = body.attributes.position;
    const top = new THREE.Color('#2b3238');
    const belly = new THREE.Color('#c9cfd0');
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const z = p.getZ(i);
      // 아래쪽은 하얗고, 배의 주름(세로 줄)은 앞쪽 아래에만
      const pale = THREE.MathUtils.smoothstep(-y, 0.15, 0.7) * (z > -1 ? 1 : 0.5);
      c.copy(top).lerp(belly, pale * (0.85 + 0.15 * Math.sin(p.getX(i) * 18)));
      colors.push(c.r, c.g, c.b);
    }
    body.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const skin = waterize(new THREE.MeshLambertMaterial({ vertexColors: true }));
    // 앞쪽 몸과 꼬리 쪽을 나눠, 꼬리만 위아래로 저어요
    const front = new THREE.Mesh(body, skin);
    this.group.add(front);

    const dark = waterize(new THREE.MeshLambertMaterial({ color: '#2f363c' }));
    const pale = waterize(new THREE.MeshLambertMaterial({ color: '#d6dbdb' }));
    // 긴 가슴지느러미 (흰색, 가장자리에 혹)
    const fin = new THREE.SphereGeometry(1, 14, 6).scale(1.7, 0.08, 0.34);
    fin.translate(1.6, 0, 0);
    this.finL = new THREE.Mesh(fin, pale);
    this.finR = new THREE.Mesh(fin, pale);
    this.finL.position.set(0.85, -0.55, 1.8);
    this.finR.position.set(-0.85, -0.55, 1.8);
    this.finR.rotation.y = Math.PI;
    this.finL.rotation.set(0, 0.55, -0.55);
    this.finR.rotation.set(0, Math.PI - 0.55, -0.55);
    // 작은 등지느러미
    const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 6).scale(0.5, 1, 1.6), dark);
    dorsal.position.set(0, 0.85, -1.6);
    dorsal.rotation.x = -0.6;
    // 꼬리: 몸 끝에 붙어 위아래로 저어요
    this.tail.position.z = -LEN * 0.36;
    const lobe = new THREE.SphereGeometry(1, 12, 6).scale(1.25, 0.07, 0.5);
    lobe.translate(1.1, 0, -0.1);
    const l = new THREE.Mesh(lobe, dark);
    const r = new THREE.Mesh(lobe, dark);
    l.rotation.y = 0.35;
    r.rotation.y = Math.PI - 0.35;
    this.flukes.position.z = -LEN * 0.15;
    this.flukes.add(l, r);
    this.tail.add(this.flukes);
    this.group.add(this.finL, this.finR, dorsal, this.tail);
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  animate(t: number) {
    const s = Math.sin(t * 0.85);
    this.tail.rotation.x = 0.12 * s;
    this.flukes.rotation.x = 0.28 * Math.sin(t * 0.85 - 0.8);
    this.finL.rotation.z = -0.55 + 0.12 * Math.sin(t * 0.4);
    this.finR.rotation.z = -0.55 + 0.12 * Math.sin(t * 0.4);
    this.group.position.y += 0.002 * s;
  }
}

/** 손님 모양: 그룹과 움직임 */
interface Visitor {
  group: THREE.Group;
  animate(t: number): void;
}

/** 몸통 만들기: 옆에서 본 굵기(u 0 꼬리 ~ 1 머리)를 돌려 z축으로 눕혀요 */
function lathe(len: number, radius: (u: number) => number, seg = 18, N = 24) {
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    prof.push(new THREE.Vector2(Math.max(0.01, radius(u)), (u - 0.5) * len));
  }
  const g = new THREE.LatheGeometry(prof, seg);
  g.rotateX(Math.PI / 2);
  return g;
}

/** 꼭짓점마다 색: 등은 짙고 배는 밝게, mark가 true면 무늬 색 */
function paint(g: THREE.BufferGeometry, top: string, belly: string, mark?: (x: number, y: number, z: number) => string | null) {
  const p = g.attributes.position;
  const a = new THREE.Color(top);
  const b = new THREE.Color(belly);
  const c = new THREE.Color();
  const out: number[] = [];
  g.computeBoundingBox();
  const h = g.boundingBox!.max.y - g.boundingBox!.min.y;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    c.copy(a).lerp(b, THREE.MathUtils.smoothstep(-y / (h / 2), 0.05, 0.6));
    const m = mark?.(x, y, z);
    if (m) c.set(m);
    out.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(out, 3));
  return g;
}

const skinMat = () => waterize(new THREE.MeshLambertMaterial({ vertexColors: true }));
const flat = (color: string) => waterize(new THREE.MeshLambertMaterial({ color }));

/** 고래상어: 길이 8m. 넓고 납작한 머리와 큰 입, 흰 점무늬, 세로로 선 초승달 꼬리 */
class WhaleShark implements Visitor {
  readonly group = new THREE.Group();
  private tail = new THREE.Group();
  constructor() {
    const L = 8;
    // 머리는 뭉툭하고 넓적해요 (앞 끝까지 굵기를 유지하다 둥글게 닫혀요)
    const body = lathe(L, (u) => {
      if (u < 0.05) return 0.08;
      const base = 0.95 * Math.pow(Math.sin(Math.PI * Math.min(0.5, Math.pow(u, 0.6))), 0.9) + 0.05;
      return u > 0.9 ? base * Math.sqrt(Math.max(0, 1 - ((u - 0.9) / 0.1) ** 2)) : base;
    }, 40, 64);
    body.scale(1.25, 0.75, 1);
    paint(body, '#3d4f5e', '#dfe4e2', (x, y, z) => {
      if (y < -0.05) return null;
      // 흰 점무늬와 옆구리 세로 줄
      const spot = Math.sin(x * 14) * Math.sin(z * 11 + Math.sin(x * 3)) > 0.72;
      return spot ? '#f2f5f4' : null;
    });
    const mat = skinMat();
    this.group.add(new THREE.Mesh(body, mat));
    const dark = flat('#3a4b59');
    // 큰 입 (앞쪽 아래, 짙은 틈)
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.12), new THREE.MeshBasicMaterial({ color: '#121a20' }));
    mouth.position.set(0, -0.12, L * 0.5 - 0.15);
    // 등지느러미, 가슴지느러미
    const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1.1, 4).scale(0.2, 1, 1.4), dark);
    dorsal.position.set(0, 1.0, -0.6);
    dorsal.rotation.x = -0.45;
    const pec = new THREE.SphereGeometry(1, 10, 6).scale(1.2, 0.06, 0.45);
    pec.translate(1.1, 0, 0);
    const pl = new THREE.Mesh(pec, dark);
    const pr = new THREE.Mesh(pec, dark);
    pl.position.set(0.9, -0.35, 1.2);
    pr.position.set(-0.9, -0.35, 1.2);
    pl.rotation.set(0, 0.5, -0.25);
    pr.rotation.set(0, Math.PI - 0.5, -0.25);
    // 꼬리: 세로 초승달 (위가 더 길어요). 옆으로 저어요
    this.tail.position.z = -L * 0.47;
    const upper = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6).scale(0.06, 1.2, 0.35), dark);
    upper.position.set(0, 0.85, -0.35);
    upper.rotation.x = 0.6;
    const lower = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6).scale(0.06, 0.7, 0.3), dark);
    lower.position.set(0, -0.45, -0.25);
    lower.rotation.x = -0.6;
    this.tail.add(upper, lower);
    this.group.add(mouth, dorsal, pl, pr, this.tail);
    this.group.traverse((o) => (o.frustumCulled = false));
  }
  animate(t: number) {
    this.tail.rotation.y = 0.32 * Math.sin(t * 0.9);
    this.group.children[0].rotation.y = 0.04 * Math.sin(t * 0.9 + 1.2);
  }
}

/** 돌고래 한 마리: 길이 2.4m, 짧은 부리, 굽은 등지느러미, 가로 꼬리 */
function dolphin() {
  const g = new THREE.Group();
  const L = 2.4;
  const body = lathe(L, (u) => (u < 0.04 ? 0.04 : u > 0.93 ? 0.08 + (1 - u) * 1.2 : 0.33 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 0.85) + 0.03), 14);
  body.scale(1, 1.05, 1);
  paint(body, '#5f6a73', '#d7dcde');
  g.add(new THREE.Mesh(body, skinMat()));
  const dark = flat('#58636c');
  const fin = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.38, 4).scale(0.25, 1, 1.4), dark);
  fin.position.set(0, 0.42, -0.1);
  fin.rotation.x = -0.55;
  const flip = new THREE.SphereGeometry(1, 8, 4).scale(0.28, 0.03, 0.1);
  flip.translate(0.24, 0, 0);
  const fl = new THREE.Mesh(flip, dark);
  const fr = new THREE.Mesh(flip, dark);
  fl.position.set(0.18, -0.15, 0.45);
  fr.position.set(-0.18, -0.15, 0.45);
  fl.rotation.set(0, 0.6, -0.4);
  fr.rotation.set(0, Math.PI - 0.6, -0.4);
  const tail = new THREE.Group();
  tail.position.z = -L * 0.46;
  const lobe = new THREE.SphereGeometry(1, 8, 4).scale(0.3, 0.025, 0.11);
  lobe.translate(0.25, 0, -0.04);
  const l = new THREE.Mesh(lobe, dark);
  const r = new THREE.Mesh(lobe, dark);
  l.rotation.y = 0.4;
  r.rotation.y = Math.PI - 0.4;
  tail.add(l, r);
  g.add(fin, fl, fr, tail);
  g.userData.tail = tail;
  return g;
}

/** 남방큰돌고래 무리 다섯: 앞뒤로 엇갈려 오르내리며 빠르게 지나가요 */
class DolphinPod implements Visitor {
  readonly group = new THREE.Group();
  private members: THREE.Group[] = [];
  private offsets = [
    [0, 0, 0],
    [1.4, 0.5, -1.8],
    [-1.3, -0.4, -1.4],
    [0.5, -0.9, -3.4],
    [-0.6, 0.7, -3.9],
  ];
  constructor() {
    for (const [x, y, z] of this.offsets) {
      const d = dolphin();
      d.position.set(x, y, z);
      // 새끼 한 마리는 작아요
      if (z < -3.5) d.scale.setScalar(0.65);
      this.group.add(d);
      this.members.push(d);
    }
    this.group.traverse((o) => (o.frustumCulled = false));
  }
  animate(t: number) {
    this.members.forEach((m, i) => {
      const ph = t * 2.2 + i * 1.3;
      const [x, y, z] = this.offsets[i];
      m.position.set(x, y + 0.35 * Math.sin(ph), z);
      m.rotation.x = -0.25 * Math.cos(ph);
      (m.userData.tail as THREE.Group).rotation.x = 0.45 * Math.sin(ph * 2.2);
    });
  }
}

/** 개복치: 키 1.6m 둥글고 납작한 몸, 위아래로 길게 선 지느러미 둘, 꼬리 대신 둥근 키지느러미 */
class Mola implements Visitor {
  readonly group = new THREE.Group();
  private dorsal: THREE.Mesh;
  private anal: THREE.Mesh;
  private body = new THREE.Group();
  constructor() {
    const g = new THREE.SphereGeometry(1, 20, 14).scale(0.22, 0.75, 0.85);
    paint(g, '#8b939a', '#c9ced1', (_x, y, z) => (Math.sin(y * 9 + z * 4) * Math.sin(z * 7) > 0.75 ? '#a7aeb3' : null));
    const skin = skinMat();
    const m = new THREE.Mesh(g, skin);
    const grey = flat('#7f878e');
    // 키지느러미: 몸 뒤쪽 가장자리의 물결 모양 띠
    const clavus = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.07, 6, 18, Math.PI * 0.9).scale(1, 1, 0.3), grey);
    clavus.rotation.set(0, Math.PI / 2, Math.PI / 2 + Math.PI * 0.05);
    clavus.position.z = -0.25;
    const fin = new THREE.ConeGeometry(0.22, 1.1, 4).scale(0.18, 1, 1);
    fin.translate(0, 0.55, 0);
    this.dorsal = new THREE.Mesh(fin, grey);
    this.dorsal.position.set(0, 0.6, -0.35);
    this.dorsal.rotation.x = -0.35;
    this.anal = new THREE.Mesh(fin, grey);
    this.anal.position.set(0, -0.6, -0.35);
    this.anal.rotation.x = Math.PI + 0.35;
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: '#151b20' }));
    eye.position.set(0.17, 0.12, 0.55);
    const eye2 = eye.clone();
    eye2.position.x = -0.17;
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.02, 4, 10), grey);
    mouth.position.set(0, 0.0, 0.84);
    this.body.add(m, clavus, this.dorsal, this.anal, eye, eye2, mouth);
    this.group.add(this.body);
    this.group.traverse((o) => (o.frustumCulled = false));
  }
  animate(t: number) {
    // 위아래 지느러미를 함께 좌우로 저어요. 가끔 몸을 옆으로 눕혀 햇볕을 쬐어요
    const s = Math.sin(t * 1.6);
    this.dorsal.rotation.z = 0.5 * s;
    this.anal.rotation.z = 0.5 * s;
    this.body.rotation.z = 0.35 * Math.max(0, Math.sin(t * 0.25)) ** 2;
  }
}

export class RareVisitors {
  readonly group = new THREE.Group();
  private visitors: Record<string, Visitor> = {};
  /** 지금 온 손님 */
  def: RareDef | null = null;
  state: 'idle' | 'song' | 'pass' | 'gone' = 'idle';
  private checkT = 0;
  private stateT = 0;
  private nextPhrase = 0;
  private t = 0;
  private start = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private side = new THREE.Vector3();
  private s = 0;
  /** 쫓아오면 바깥쪽으로 비켜 간 거리 */
  private dodge = 0;
  private closeSaid = false;
  private lookT = 0;
  private met = false;
  private camDir = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  onEvent?: (e: RareEvent, def: RareDef) => void;
  /** 소리 한 소절 (크기 0~1) */
  onSound?: (kind: 'whale' | 'dolphin', volume: number) => void;

  constructor() {
    this.visitors = { humpback: new Whale(), whaleshark: new WhaleShark(), jejudolphin: new DolphinPod(), mola: new Mola() };
    for (const v of Object.values(this.visitors)) {
      v.group.visible = false;
      this.group.add(v.group);
    }
  }

  /** 새로 바다에 들어왔어요 (다이빙 한 번에 한 번만 와요) */
  reset() {
    this.state = 'idle';
    this.def = null;
    this.checkT = 0;
    for (const v of Object.values(this.visitors)) v.group.visible = false;
    this.met = false;
    this.lookT = 0;
  }

  /** 지금 바다·시간대·날씨에 올 수 있는 손님 */
  static eligible() {
    return RARE.filter((d) => d.seas.includes(SEA.id) && d.times.includes(TIME.id) && (!d.weathers || d.weathers.includes(WEATHER.id)));
  }

  /** 이번에 올 확률 */
  chance() {
    if (!RareVisitors.eligible().length) return 0;
    const base = SEA.id === 'jeju' ? 0.08 : 0.09;
    return Math.min(0.8, base * (1 + 0.5 * seaHealth().level) + 0.03 * (save.rarePity ?? 0));
  }

  /** 올 수 있는 손님 가운데 하나 (자주 오는 손님일수록 잘 뽑혀요) */
  private pick(): RareDef | null {
    const list = RareVisitors.eligible();
    const total = list.reduce((a, d) => a + d.weight(WEATHER.id), 0);
    let r = Math.random() * total;
    for (const d of list) {
      r -= d.weight(WEATHER.id);
      if (r <= 0) return d;
    }
    return list[0] ?? null;
  }

  /** 개발용·시험용: 손님을 바로 불러요 (id를 안 주면 지금 올 수 있는 손님 가운데서) */
  trigger(from: THREE.Vector3, id?: string) {
    const def = id ? RARE.find((d) => d.id === id) : this.pick();
    if (def) this.arrive(def, from);
  }

  private arrive(def: RareDef, from: THREE.Vector3) {
    this.def = def;
    this.stateT = 0;
    this.nextPhrase = 0.5;
    this.met = false;
    this.lookT = 0;
    save.rarePity = 0;
    persist();
    this.planPath(from);
    if (def.sound) {
      this.state = 'song';
      this.onEvent?.('song', def);
    } else this.beginPass();
  }

  /** 지나갈 길: 나에게서 dist만큼 옆을 곧게. 켈프 숲(지붕이 수면까지)은 피해요 */
  private planPath(from: THREE.Vector3) {
    const d = this.def!;
    for (let k = 0; k < 12; k++) {
      const a = Math.random() * Math.PI * 2;
      this.dir.set(Math.cos(a), 0, Math.sin(a));
      this.side.set(-this.dir.z, 0, this.dir.x).multiplyScalar(Math.random() < 0.5 ? -1 : 1);
      const mid = this.tmp.copy(from).setY(0).addScaledVector(this.side, d.dist);
      this.start.copy(mid).addScaledVector(this.dir, -d.path / 2);
      let ok = true;
      for (let s = 0; s <= d.path; s += 3) {
        const x = this.start.x + this.dir.x * s;
        const z = this.start.z + this.dir.z * s;
        if (Math.hypot(x - KELP_VALLEY.x, z - KELP_VALLEY.z) < KELP_VALLEY.outer + 3) ok = false;
      }
      if (ok) break;
    }
    this.start.y = d.y;
  }

  private beginPass() {
    const d = this.def!;
    this.state = 'pass';
    this.stateT = 0;
    this.s = 0;
    this.dodge = 0;
    this.closeSaid = false;
    this.visitors[d.id].group.visible = true;
    this.onEvent?.('pass', d);
  }

  get passing() {
    return this.state === 'pass';
  }

  /** 바라보는 중인 정도 (0~1, 처음 만날 때 고리) */
  get progress() {
    const d = this.def;
    return !d || this.met || this.state !== 'pass' || save.rare?.[d.id] ? 0 : Math.min(1, this.lookT / 1.5);
  }

  get position() {
    return this.def ? this.visitors[this.def.id].group.position : this.tmp.set(0, 100, 0);
  }

  update(dt: number, camera: THREE.Camera, under: boolean) {
    this.t += dt;
    if (this.state === 'idle') {
      if (!under) return;
      this.checkT += dt;
      if (this.checkT < CHECK) return;
      this.checkT = 0;
      const p = this.chance();
      if (!p) return;
      const def = Math.random() < p ? this.pick() : null;
      if (def) this.arrive(def, camera.position);
      else {
        save.rarePity = (save.rarePity ?? 0) + 1;
        persist();
      }
      return;
    }
    if (this.state === 'gone' || !this.def) return;
    const d = this.def;
    this.stateT += dt;
    // 소리는 지나가는 동안에도 이어져요. 가까이 올수록 조금 커져요
    if (d.sound) {
      this.nextPhrase -= dt;
      if (this.nextPhrase <= 0 && under) {
        const vol = this.state === 'song' ? 0.35 + 0.5 * Math.min(1, this.stateT / SONG_TIME[d.sound]) : 0.85 * (1 - Math.abs(this.s / d.path - 0.5));
        this.onSound?.(d.sound, vol);
        this.nextPhrase = d.sound === 'whale' ? 7 + Math.random() * 4 : 2.5 + Math.random() * 2.5;
      }
    }
    if (this.state === 'song') {
      if (this.stateT > SONG_TIME[d.sound ?? 'whale']) this.beginPass();
      return;
    }
    // 지나가요
    this.s += d.speed * dt;
    const g = this.visitors[d.id].group;
    g.position.copy(this.start).addScaledVector(this.dir, this.s).addScaledVector(this.side, this.dodge);
    g.position.y = d.y - this.dodge * 0.3;
    g.rotation.y = Math.atan2(this.dir.x, this.dir.z);
    this.visitors[d.id].animate(this.t);
    const dist = g.position.distanceTo(camera.position);
    // 쫓아와 가까워지면 바깥으로 비켜요
    if (dist < d.close) {
      this.dodge += dt * 1.6;
      if (!this.closeSaid) {
        this.closeSaid = true;
        this.onEvent?.('close', d);
      }
    }
    // 바라보면 만나요 (몸이 커서 조금 비껴 봐도 돼요)
    if (!this.met && dist < 40) {
      camera.getWorldDirection(this.camDir);
      const v = this.tmp.copy(g.position).sub(camera.position).divideScalar(dist);
      if (v.dot(this.camDir) > Math.cos(THREE.MathUtils.degToRad(16))) this.lookT += dt;
      else this.lookT = Math.max(0, this.lookT - dt);
      if (this.lookT >= 1.5) {
        this.met = true;
        this.onEvent?.('met', d);
      }
    }
    if (this.s > d.path) {
      this.state = 'gone';
      g.visible = false;
      this.onEvent?.('gone', d);
    }
  }

  /** 사진: 화면 가운데(20도 안), 40m 안에 손님이 있으면 */
  inView(camera: THREE.Camera): RareDef | null {
    if (this.state !== 'pass' || !this.def) return null;
    camera.getWorldDirection(this.camDir);
    const v = this.tmp.copy(this.position).sub(camera.position);
    const d = v.length();
    return d < 40 && v.divideScalar(d).dot(this.camDir) > Math.cos(THREE.MathUtils.degToRad(20)) ? this.def : null;
  }
}
