import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SEABED_DEPTH, WRECK } from './scene';
import { bedHeight } from './reef';

/**
 * 난파선: 모래에 반쯤 묻혀 기울어진 작은 나무·철 배 한 척.
 * - 뱃머리는 뾰족하고 고물(뒤)은 평평해요. 뒤쪽 갑판 위에 조타실이 있고, 앞쪽은 뚫린 짐칸이에요
 * - 부러져 비스듬히 기운 돛대, 모래 위에 떨어진 닻
 * - 조타실 문과 갑판 해치는 어두운 입구예요. 머리 위가 막힌 곳이라 들어가지 않아요 (19-2 수칙)
 * 파일 없이 코드로 만들고, 꼭짓점 색으로 녹·이끼·그늘을 칠해요. 한 덩어리로 합쳐 한 번에 그려요
 *
 * 배 안 좌표: x 앞(뱃머리 +), y 위, z 옆. 원점은 고물 쪽이 아니라 배 한가운데 뱃전 높이예요
 */
const L = WRECK.len;
const B = WRECK.beam;
const H = WRECK.depth;

/** 길이 방향 t(0 고물 ~ 1 뱃머리)에서 배 폭의 절반 */
export function halfBeam(t: number) {
  const bow = Math.pow(Math.min(1, (1 - t) / 0.38), 0.65);
  const stern = 0.86 + 0.14 * Math.min(1, t / 0.15);
  return (B / 2) * bow * stern;
}
/** 뱃전 높이: 뱃머리 쪽이 살짝 솟아요 */
const gunwale = (t: number) => 0.55 * Math.pow(t, 3);
const xOf = (t: number) => (t - 0.5) * L;

type Paint = (x: number, y: number, z: number, out: THREE.Color) => void;

const RUST = new THREE.Color('#b0683c');
const RUST2 = new THREE.Color('#d98f52');
const MOSS = new THREE.Color('#86a067');
const WOOD = new THREE.Color('#b39a72');
const DARK = new THREE.Color('#14181a');
const tmp = new THREE.Color();

/** 녹슨 철판: 세로로 흘러내린 녹 줄, 위쪽은 이끼, 아래로 갈수록 그늘 */
const hullPaint: Paint = (x, y, z, out) => {
  const streak = 0.5 + 0.5 * Math.sin(x * 5.3 + Math.sin(x * 1.7) * 2) * Math.sin(x * 2.1 + z);
  out.copy(RUST).lerp(RUST2, streak * 0.6);
  const top = THREE.MathUtils.clamp((y + 0.6) / 0.8, 0, 1);
  out.lerp(MOSS, top * 0.55);
  const shadow = THREE.MathUtils.clamp((y + H) / H, 0, 1);
  out.multiplyScalar(0.62 + 0.38 * shadow);
};
const woodPaint: Paint = (_x, _y, z, out) => {
  // 갑판 널빤지: 옆으로 줄무늬
  const plank = Math.abs(Math.sin(z * 9)) < 0.12 ? 0.6 : 0.95 + 0.08 * Math.sin(z * 31);
  out.copy(WOOD).multiplyScalar(plank).lerp(MOSS, 0.25);
};
const solid =
  (c: THREE.Color, k = 1): Paint =>
  (_x, _y, _z, out) =>
    out.copy(c).multiplyScalar(k);

function paint(g: THREE.BufferGeometry, fn: Paint) {
  const n = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(n.attributes)) if (!['position', 'normal'].includes(name)) n.deleteAttribute(name);
  const pos = n.attributes.position;
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    fn(pos.getX(i), pos.getY(i), pos.getZ(i), tmp);
    tmp.toArray(arr, i * 3);
  }
  n.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!n.attributes.normal) n.computeVertexNormals();
  return n;
}

/** 선체: 단면이 U자인 고리를 길이 방향으로 이어 붙여요 */
function hull() {
  const NS = 22;
  const NA = 10;
  const pts: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= NS; i++) {
    const t = i / NS;
    const hb = Math.max(0.02, halfBeam(t));
    const g = gunwale(t);
    // 뱃머리 쪽은 바닥이 살짝 올라와요
    const d = H * (1 - 0.35 * Math.pow(t, 4));
    for (let j = 0; j <= NA; j++) {
      const a = -Math.PI / 2 + (j / NA) * Math.PI;
      pts.push(xOf(t), g - d * Math.pow(Math.cos(a), 0.8), hb * Math.sin(a));
    }
  }
  const row = NA + 1;
  for (let i = 0; i < NS; i++)
    for (let j = 0; j < NA; j++) {
      const a = i * row + j;
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  // 고물 판(트랜섬): 첫 단면을 부채꼴로 막아요
  const c = pts.length / 3;
  pts.push(xOf(0), gunwale(0) - H * 0.5, 0);
  for (let j = 0; j < NA; j++) idx.push(c, j + 1, j);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return paint(g, hullPaint);
}

/** 뒤쪽 갑판 (고물에서 0.45까지): 뱃전 조금 아래에 널빤지 */
function deck(to: number) {
  const NS = 10;
  const NW = 8;
  const pts: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= NS; i++) {
    const t = (i / NS) * to;
    const hb = halfBeam(t) * 0.97;
    for (let j = 0; j <= NW; j++) pts.push(xOf(t), gunwale(t) - 0.14, -hb + (2 * hb * j) / NW);
  }
  const row = NW + 1;
  for (let i = 0; i < NS; i++)
    for (let j = 0; j < NW; j++) {
      const a = i * row + j;
      idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return paint(g, woodPaint);
}

/** 판 하나 (어두운 입구, 창) */
const quad = (w: number, h: number, c: THREE.Color) => paint(new THREE.PlaneGeometry(w, h), solid(c));

/** 둥근 막대: a에서 b까지 */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, fn: Paint, seg = 5) {
  const dir = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r * 0.85, r, dir.length(), seg, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return paint(g, fn);
}

/** 갑판 위 입구들 (배 안 좌표): 조타실 문과 짐칸 해치. 여기에 가까이 가면 수칙을 알려줘요 */
export const OPENINGS_LOCAL = [
  // 조타실 문 (앞쪽 면)
  new THREE.Vector3(xOf(0.27) + 0.01, gunwale(0.27) + 0.45, 0),
  // 갑판 해치
  new THREE.Vector3(xOf(0.36), gunwale(0.36) - 0.12, 0.35),
];

export function wreckGeometry() {
  const parts: THREE.BufferGeometry[] = [hull()];
  const deckTo = 0.45;
  parts.push(deck(deckTo));

  // 조타실: 갑판 뒤쪽의 작은 상자 집
  const cx0 = xOf(0.07);
  const cx1 = xOf(0.27);
  const cw = halfBeam(0.17) * 1.35;
  const ch = 1.45;
  const cy = gunwale(0.17) - 0.14;
  const cabin = new THREE.BoxGeometry(cx1 - cx0, ch, cw).translate((cx0 + cx1) / 2, cy + ch / 2, 0);
  parts.push(paint(cabin, (x, y, z, out) => hullPaint(x, y - 0.4, z, out)));
  // 지붕은 조금 넓게, 이끼가 덮였어요
  parts.push(paint(new THREE.BoxGeometry(cx1 - cx0 + 0.3, 0.1, cw + 0.3).translate((cx0 + cx1) / 2, cy + ch + 0.05, 0), solid(MOSS, 0.9)));
  // 문: 앞쪽 면의 어두운 구멍
  parts.push(quad(0.62, 1.05, DARK).rotateY(Math.PI / 2).translate(cx1 + 0.012, cy + 0.55, 0));
  // 옆 창 (양쪽 두 개씩)
  for (const s of [-1, 1])
    for (const k of [0.35, 0.7]) {
      const w = quad(0.34, 0.3, DARK);
      if (s < 0) w.rotateY(Math.PI);
      parts.push(w.translate(cx0 + (cx1 - cx0) * k, cy + 1.0, (s * cw) / 2 + s * 0.012));
    }
  // 갑판 해치: 네모난 어두운 구멍과 테두리
  const hx = xOf(0.36);
  const hy = gunwale(0.36) - 0.14;
  parts.push(quad(0.9, 0.9, DARK).rotateX(-Math.PI / 2).translate(hx, hy + 0.012, 0.35));
  for (const [dx, dz, w, d] of [
    [0, -0.5, 1.0, 0.1],
    [0, 0.5, 1.0, 0.1],
    [-0.5, 0, 0.1, 1.0],
    [0.5, 0, 0.1, 1.0],
  ])
    parts.push(paint(new THREE.BoxGeometry(w, 0.14, d).translate(hx + dx, hy + 0.07, 0.35 + dz), solid(WOOD, 0.8)));

  // 앞쪽 짐칸: 뚫린 채로 바닥만 어둡게 (안쪽은 그늘이 져요)
  {
    const t0 = deckTo;
    const t1 = 0.86;
    const fl = new THREE.PlaneGeometry(xOf(t1) - xOf(t0), halfBeam(0.6) * 1.5).rotateX(-Math.PI / 2);
    fl.translate((xOf(t0) + xOf(t1)) / 2, -H * 0.62, 0);
    parts.push(paint(fl, solid(new THREE.Color('#3a352c'), 0.8)));
    // 짐칸과 갑판 사이 벽 (갑판 밑은 깜깜해요)
    const wall = new THREE.PlaneGeometry(halfBeam(t0) * 1.9, H * 0.62 - 0.14).rotateY(Math.PI / 2);
    wall.translate(xOf(t0), (-H * 0.62 - 0.14) / 2, 0);
    parts.push(paint(wall, solid(DARK, 1.6)));
  }

  // 뱃전 난간: 뱃전을 따라 이어진 막대와 기둥
  for (const s of [-1, 1]) {
    let prev: THREE.Vector3 | null = null;
    for (let i = 0; i <= 8; i++) {
      const t = deckTo + (i / 8) * (0.93 - deckTo);
      const p = new THREE.Vector3(xOf(t), gunwale(t) + 0.45, s * halfBeam(t) * 0.96);
      const foot = new THREE.Vector3(p.x, gunwale(t), p.z);
      if (i % 2 === 0) parts.push(rod(foot, p, 0.035, hullPaint, 4));
      if (prev) parts.push(rod(prev, p, 0.03, hullPaint, 4));
      prev = p;
    }
  }

  // 돛대: 짐칸 앞쪽에서 부러져 옆으로 비스듬히 기울었어요
  {
    const base = new THREE.Vector3(xOf(0.62), -H * 0.6, 0);
    const dir = new THREE.Vector3(0.3, 1, 0.42).normalize();
    const top = base.clone().addScaledVector(dir, 4.6);
    parts.push(rod(base, top, 0.11, hullPaint, 6));
    // 가로 활대
    const at = base.clone().addScaledVector(dir, 3.3);
    const side = new THREE.Vector3(-0.4, 0.15, 0.2).normalize();
    parts.push(rod(at.clone().addScaledVector(side, -1.2), at.clone().addScaledVector(side, 1.1), 0.05, hullPaint, 4));
  }

  // 닻: 뱃머리 앞 모래 위에 떨어져 있어요
  {
    const a = new THREE.Vector3(L / 2 + 1.4, -H * 0.85, -0.8);
    const shank = rod(a, a.clone().add(new THREE.Vector3(0.9, 0.12, 0.35)), 0.06, solid(RUST, 0.8), 5);
    const ring = new THREE.TorusGeometry(0.42, 0.05, 4, 10, Math.PI).rotateX(Math.PI / 2).rotateY(0.4).translate(a.x, a.y + 0.06, a.z);
    const stock = rod(
      a.clone().add(new THREE.Vector3(0.75, 0.1, -0.2)),
      a.clone().add(new THREE.Vector3(0.95, 0.15, 0.85)),
      0.04,
      solid(RUST, 0.8),
      4,
    );
    parts.push(shank, paint(ring, solid(RUST, 0.75)), stock);
  }

  return mergeGeometries(parts)!;
}

/** 배를 놓는 자리: 모래 높이에 맞춰 묻고, 옆으로 기울여요 */
export function wreckTransform(obj: THREE.Object3D) {
  const bed = -SEABED_DEPTH + bedHeight(WRECK.x, WRECK.z);
  obj.position.set(WRECK.x, bed + H - WRECK.sink, WRECK.z);
  obj.rotation.order = 'YXZ';
  obj.rotation.set(WRECK.list, WRECK.yaw, 0);
  obj.updateMatrixWorld(true);
}

/** 부딪힘: 선체를 따라 둥근 덩이를 늘어놓고, 조타실과 돛대 아래쪽도 막아요 (배 안 좌표 → 세상 좌표) */
export function wreckObstacles(obj: THREE.Object3D) {
  const out: { c: THREE.Vector3; r: THREE.Vector3 }[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = 0.04 + (i / 8) * 0.88;
    const hb = halfBeam(t);
    const c = new THREE.Vector3(xOf(t), gunwale(t) - H * 0.45, 0).applyMatrix4(obj.matrixWorld);
    out.push({ c, r: new THREE.Vector3(hb + 0.25, H * 0.55 + 0.15, hb + 0.25) });
  }
  const cab = new THREE.Vector3(xOf(0.17), gunwale(0.17) + 0.6, 0).applyMatrix4(obj.matrixWorld);
  out.push({ c: cab, r: new THREE.Vector3(1.25, 0.95, 1.25) });
  return out;
}

/** 산호가 자랄 자리 (세상 좌표와 바깥을 보는 방향): 뱃전, 조타실 지붕, 갑판 모서리 */
export function wreckCoralSpots(obj: THREE.Object3D, rand: () => number) {
  const spots: { p: THREE.Vector3; n: THREE.Vector3 }[] = [];
  const q = new THREE.Quaternion().setFromRotationMatrix(obj.matrixWorld);
  const add = (p: THREE.Vector3, n: THREE.Vector3) => spots.push({ p: p.applyMatrix4(obj.matrixWorld), n: n.applyQuaternion(q).normalize() });
  for (let i = 0; i < 14; i++) {
    const t = 0.05 + rand() * 0.88;
    const s = rand() < 0.5 ? -1 : 1;
    add(new THREE.Vector3(xOf(t), gunwale(t) + 0.02, s * halfBeam(t)), new THREE.Vector3(0, 1, s * 0.6));
  }
  for (let i = 0; i < 5; i++) add(new THREE.Vector3(xOf(0.09 + rand() * 0.16), gunwale(0.17) + 1.42, (rand() - 0.5) * 1.4), new THREE.Vector3(0, 1, 0));
  // 선체 옆면 아래쪽 (모래 가까이)
  for (let i = 0; i < 8; i++) {
    const t = 0.1 + rand() * 0.75;
    const s = rand() < 0.5 ? -1 : 1;
    add(new THREE.Vector3(xOf(t), -H * 0.45, s * halfBeam(t) * 0.92), new THREE.Vector3(0, 0.4, s));
  }
  return spots;
}

/** 배 안 좌표의 입구들을 세상 좌표로 */
export function wreckOpenings(obj: THREE.Object3D) {
  return OPENINGS_LOCAL.map((p) => p.clone().applyMatrix4(obj.matrixWorld));
}
