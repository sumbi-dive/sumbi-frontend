import * as THREE from 'three';
import type { CoralKind } from '../data';
import { SEA } from '../seas';
import { QUALITY } from '../quality';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BLUE_HOLE, KELP_VALLEY, PILLAR, SEABED_DEPTH, WRECK } from './scene';
import { wreckCoralSpots, wreckGeometry, wreckObstacles, wreckOpenings, wreckTransform } from './wreck';
import { waterize } from './water';
import { cullByDistance } from './cull';

/**
 * 산호를 나눠 담는 칸 크기 (m).
 * 가벼움 모드는 삼각형이 적어서 칸을 크게 잡아 그리기 횟수를 줄여요
 */
const CELL = QUALITY.mode === 'light' ? 24 : 12;

/**
 * 6-1단계 산호초. 모두 코드로 만들어요.
 *
 * - 모래 바닥: 잔물결과 완만한 모래 언덕
 * - 암초 덩이(봄미): 울퉁불퉁한 바위 위에 산호가 자라요
 * - 산호 기둥: 줄 옆에 5m 수심까지 솟은 바위. 꼭대기에 가지 산호 숲이 있어 파랑자리돔이 숨어요
 * - 산호 다섯 가지: 가지 산호, 테이블 산호, 뇌 산호, 손가락 산호(연산호), 부채 산호
 * - 해초, 자갈
 *
 * 같은 모양은 한 번에 그려요 (InstancedMesh). 색은 하나하나 조금씩 달라요.
 * 물고기와 다이버가 뚫고 지나가지 않게 부딪힘 모양(타원체)도 함께 내보내요.
 */

const BED_Y = -SEABED_DEPTH;

// ── 늘 같은 결과가 나오는 난수 ────────────────────────
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = rng(20261220);
const rand = (a: number, b: number) => a + R() * (b - a);
const pick = <T>(list: T[]) => list[Math.floor(R() * list.length)];
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ── 모래 바닥 높이 ─────────────────────────────────────
/** 모래 바닥 높이 (BED_Y 기준 위아래, m). 줄 근처는 평평하게 */
export function bedHeight(x: number, z: number) {
  const d = Math.hypot(x, z);
  const ripple = 0.035 * Math.sin(x * 2.2 + Math.sin(z * 0.7) * 1.5 + z * 0.4);
  const dunes = 0.16 * Math.sin(x * 0.33 + 1.2) * Math.sin(z * 0.27 + 0.5) + 0.08 * Math.sin((x + z) * 0.6);
  // 블루홀: 둘레에서 안쪽으로 가파르게 꺼져요
  const hd = Math.hypot(x - BLUE_HOLE.x, z - BLUE_HOLE.z);
  const hole = -(BLUE_HOLE.depth - SEABED_DEPTH) * smooth(BLUE_HOLE.outer, BLUE_HOLE.inner, hd);
  // 켈프 골짜기: 둘레에서 바닥까지 비탈이 길고, 바닥은 살짝 울퉁불퉁해요
  const vd = Math.hypot(x - KELP_VALLEY.x, z - KELP_VALLEY.z);
  const valley = -(KELP_VALLEY.depth - SEABED_DEPTH) * smooth(KELP_VALLEY.outer, KELP_VALLEY.inner, vd) + dunes * 2 * smooth(KELP_VALLEY.inner, 2, vd);
  return ripple * (1 - smooth(34, 46, d)) + dunes * smooth(3, 9, d) * (1 - smooth(34, 46, d)) - 0.15 * smooth(34, 46, d) + hole + valley;
}

/** 블루홀이나 켈프 골짜기 안쪽인지 (바위·산호를 두지 않아요) */
const inHole = (x: number, z: number, margin = 0) =>
  Math.hypot(x - BLUE_HOLE.x, z - BLUE_HOLE.z) < BLUE_HOLE.outer + margin || Math.hypot(x - KELP_VALLEY.x, z - KELP_VALLEY.z) < KELP_VALLEY.outer + margin;

// ── 부딪힘 ─────────────────────────────────────────────
interface Blob {
  c: THREE.Vector3;
  r: THREE.Vector3;
}
/** 암초의 부딪힘 모양 (타원체 목록) */
export const OBSTACLES: Blob[] = [];

/** 타원체 안으로 들어왔으면 겉으로 밀어내요. margin만큼 더 떨어져요 */
export function pushOut(p: THREE.Vector3, margin: number) {
  for (const o of OBSTACLES) {
    const rx = o.r.x + margin;
    const ry = o.r.y + margin;
    const rz = o.r.z + margin;
    const qx = (p.x - o.c.x) / rx;
    const qy = (p.y - o.c.y) / ry;
    const qz = (p.z - o.c.z) / rz;
    const l = Math.hypot(qx, qy, qz);
    if (l < 1 && l > 1e-5) {
      p.set(o.c.x + (qx / l) * rx, o.c.y + (qy / l) * ry, o.c.z + (qz / l) * rz);
    }
  }
  return p;
}

/** 암초 덩이 바위들 (곰치가 틈을 찾아 살아요) */
export const ROCKS: THREE.Mesh[] = [];

/** 산호가 자란 자리 (비늘돔이 쪼아 먹으러 가요) */
export const CORAL_SPOTS: THREE.Vector3[] = [];

/** 난파선의 어두운 입구들 (조타실 문, 갑판 해치). 가까이 가면 수칙을 알려줘요 */
export const WRECK_OPENINGS: THREE.Vector3[] = [];

/** 산호 기둥: 줄 옆 5m 수심까지 솟아 있어요 */
export const PINNACLE = { x: 3.2, z: -3.0, top: -5.2, rTop: 1.0, rBottom: 1.6 };
/** 파랑자리돔이 놀라면 숨는 곳: 산호 기둥 꼭대기의 가지 산호 숲 */
export const CHROMIS_HIDE = new THREE.Vector3(PINNACLE.x, PINNACLE.top + 0.35, PINNACLE.z);

// ── 셰이더 조각: 물결에 흔들려요 ──────────────────────────
const swayExtra = (key: string, amount: number) => ({
  key,
  header: 'uniform float uTime;',
  vertex: `
    vec2 ip = vec2(0.0);
    #ifdef USE_INSTANCING
      ip = instanceMatrix[3].xz;
    #endif
    float k = max(0.0, position.y);
    float w = sin(uTime * 1.1 + ip.x * 0.8 + ip.y * 0.6) + 0.4 * sin(uTime * 2.3 + ip.y * 1.7);
    transformed.x += w * ${amount.toFixed(3)} * k * k;
    transformed.z += cos(uTime * 0.9 + ip.x * 1.3) * ${(amount * 0.6).toFixed(3)} * k * k;
  `,
});

// ── 모양 만들기 ───────────────────────────────────────
const UP = new THREE.Vector3(0, 1, 0);

function shade(geo: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => number) {
  const pos = geo.attributes.position;
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = fn(pos.getX(i), pos.getY(i), pos.getZ(i));
    arr[i * 3] = arr[i * 3 + 1] = arr[i * 3 + 2] = v;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function clean(g: THREE.BufferGeometry) {
  const n = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(n.attributes)) if (!['position', 'normal', 'color'].includes(name)) n.deleteAttribute(name);
  return n;
}

/**
 * 가지 산호: 가지가 계속 둘로 갈라져요. 끝으로 갈수록 밝아요.
 * 가벼움 화질에선 한 번 덜 갈라지고 가지를 조금 굵고 길게 해서, 삼각형은 1/4쯤이고 크기는 비슷해요
 */
function branchingCoral(seed: number) {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const q = new THREE.Quaternion();
  const LEVELS = QUALITY.coralDetail ? 4 : 3;
  const stretch = QUALITY.coralDetail ? 1 : 1.3;
  const grow = (start: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, level: number) => {
    const end = start.clone().addScaledVector(dir, len);
    // 마디는 앞뒤로 이어져서 뚜껑은 필요 없어요 (보이지 않는 삼각형 아끼기)
    const g = new THREE.CylinderGeometry(rad * 0.72, rad, len, QUALITY.coralDetail ? 5 : 4, 1, true);
    q.setFromUnitVectors(UP, dir);
    g.applyQuaternion(q).translate((start.x + end.x) / 2, (start.y + end.y) / 2, (start.z + end.z) / 2);
    const t0 = 0.45 + 0.55 * (level / LEVELS);
    parts.push(shade(clean(g), () => t0));
    if (level >= LEVELS) {
      const tip = QUALITY.coralDetail ? new THREE.IcosahedronGeometry(rad * 0.85, 0) : new THREE.OctahedronGeometry(rad * 0.95, 0);
      parts.push(shade(clean(tip.translate(end.x, end.y, end.z)), () => 1.15));
      return;
    }
    const kids = r() < 0.3 ? 3 : 2;
    for (let k = 0; k < kids; k++) {
      const axis = new THREE.Vector3(r() - 0.5, 0, r() - 0.5).normalize();
      const nd = dir.clone().applyAxisAngle(axis, 0.35 + r() * 0.4);
      nd.y += 0.35;
      nd.normalize();
      grow(end, nd, len * (0.7 + r() * 0.15), rad * (QUALITY.coralDetail ? 0.72 : 0.78), level + 1);
    }
  };
  const trunks = 3;
  for (let i = 0; i < trunks; i++) {
    const a = (i / trunks) * Math.PI * 2 + r();
    const dir = new THREE.Vector3(Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5).normalize();
    grow(new THREE.Vector3(0, -0.02, 0), dir, 0.13 * stretch, 0.03, 1);
  }
  return mergeGeometries(parts)!;
}

/** 테이블 산호: 짧은 기둥 위에 넓고 납작한 판 */
function tableCoral() {
  const stem = shade(clean(new THREE.CylinderGeometry(0.05, 0.08, 0.22, 7).translate(0, 0.11, 0)), () => 0.55);
  const plate = new THREE.CylinderGeometry(0.42, 0.36, 0.05, 22, 1).translate(0, 0.24, 0);
  const pos = plate.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const k = 1 + 0.1 * Math.sin(a * 5) + 0.06 * Math.sin(a * 11 + 1);
    pos.setXYZ(i, x * k, pos.getY(i) + Math.hypot(x, z) * 0.12, z * k);
  }
  plate.computeVertexNormals();
  const p = shade(clean(plate), (x, _y, z) => 0.7 + 0.35 * Math.min(1, Math.hypot(x, z) / 0.45));
  return mergeGeometries([stem, p])!;
}

/** 뇌 산호: 반쯤 묻힌 공에 구불구불한 홈 */
function brainCoral() {
  const g = QUALITY.coralDetail ? new THREE.SphereGeometry(0.3, 30, 18) : new THREE.SphereGeometry(0.3, 20, 12);
  const pos = g.attributes.position;
  const groove = (x: number, y: number, z: number) => Math.sin(x * 38 + Math.sin(z * 22) * 2.2 + y * 9);
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const gr = groove(x, y, z);
    const k = 1 - Math.max(0, gr) * 0.04;
    x *= k;
    z *= k;
    y = y < 0 ? y * 0.25 : y * 0.8 * k;
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return shade(clean(g), (x, y, z) => (groove(x, y, z) > 0 ? 0.72 : 1.05));
}

/** 손가락 산호 (연산호): 통통하고 끝이 둥근 손가락 여러 개 */
function fingerCoral(seed: number) {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const q = new THREE.Quaternion();
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2;
    const tilt = 0.15 + r() * 0.5;
    const len = 0.12 + r() * 0.16;
    const dir = new THREE.Vector3(Math.cos(a) * tilt, 1, Math.sin(a) * tilt).normalize();
    const g = QUALITY.coralDetail ? new THREE.CapsuleGeometry(0.035, len, 2, 6) : new THREE.CapsuleGeometry(0.035, len, 1, 5);
    q.setFromUnitVectors(UP, dir);
    g.translate(0, len / 2, 0).applyQuaternion(q).translate(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05);
    parts.push(shade(clean(g), (_x, y) => 0.7 + 0.4 * Math.min(1, y / 0.3)));
  }
  return mergeGeometries(parts)!;
}

/** 부채 산호: 한 장의 얇은 그물. 그림을 코드로 그려 붙여요 */
function seaFanTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#fff';
  g.lineCap = 'round';
  const r = rng(77);
  const branch = (x: number, y: number, ang: number, len: number, w: number, depth: number) => {
    const x2 = x + Math.cos(ang) * len;
    const y2 = y - Math.sin(ang) * len;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x2, y2);
    g.stroke();
    if (depth <= 0) return;
    branch(x2, y2, ang + 0.25 + r() * 0.25, len * 0.8, w * 0.75, depth - 1);
    branch(x2, y2, ang - 0.25 - r() * 0.25, len * 0.8, w * 0.75, depth - 1);
  };
  branch(128, 256, Math.PI / 2, 52, 9, 6);
  // 가지 사이를 잇는 가는 그물
  g.lineWidth = 1.2;
  g.globalAlpha = 0.85;
  for (let i = 0; i < 260; i++) {
    const a = Math.PI * (0.15 + r() * 0.7);
    const d = 40 + r() * 190;
    const x = 128 + Math.cos(a) * d * 0.95;
    const y = 250 - Math.sin(a) * d;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (r() - 0.5) * 16, y + (r() - 0.5) * 16);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function seaFan() {
  const g = new THREE.PlaneGeometry(0.9, 0.8, 4, 4).translate(0, 0.4, 0);
  // 살짝 오목하게 휘어요
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.pow(pos.getX(i), 2) * 0.35);
  g.computeVertexNormals();
  return g;
}

/** 해초 한 가닥 */
function seagrassBlade() {
  const g = new THREE.PlaneGeometry(0.035, 0.42, 1, 5).translate(0, 0.21, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / 0.42;
    pos.setX(i, pos.getX(i) * (1 - t * 0.7));
  }
  g.computeVertexNormals();
  return shade(g, (_x, y) => 0.55 + y);
}

/** 연산호(수지맨드라미): 연한 줄기 끝에 작은 폴립 송이가 뭉쳐 있어요 */
function softCoral(seed: number) {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const q = new THREE.Quaternion();
  const seg = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) => {
    const dir = b.clone().sub(a);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(r1, r0, len, 5, 1, true);
    q.setFromUnitVectors(UP, dir.normalize());
    g.applyQuaternion(q).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    parts.push(shade(clean(g), () => 1.25));
  };
  const base = new THREE.Vector3(0, 0, 0);
  const trunk = new THREE.Vector3(0, 0.16, 0);
  seg(base, trunk, 0.04, 0.03);
  const arms = 4 + Math.floor(r() * 2);
  for (let i = 0; i < arms; i++) {
    const a = (i / arms) * Math.PI * 2 + r() * 0.6;
    const tip = trunk.clone().add(new THREE.Vector3(Math.cos(a) * 0.1, 0.07 + r() * 0.1, Math.sin(a) * 0.1));
    seg(trunk, tip, 0.024, 0.016);
    // 폴립 송이
    for (let k = 0; k < 6; k++) {
      const p = tip.clone().add(new THREE.Vector3((r() - 0.5) * 0.07, r() * 0.07, (r() - 0.5) * 0.07));
      parts.push(shade(clean(new THREE.IcosahedronGeometry(0.022 + r() * 0.016, 0).translate(p.x, p.y, p.z)), () => 0.85 + r() * 0.2));
    }
  }
  return mergeGeometries(parts)!;
}

/** 감태: 짧은 줄기 끝에서 넓적한 잎이 여러 장 늘어져요 */
function kelp(seed: number) {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const stem = new THREE.CylinderGeometry(0.01, 0.016, 0.26, 5, 1, true).translate(0, 0.13, 0);
  parts.push(shade(clean(stem), () => 0.7));
  for (let i = 0; i < 7; i++) {
    const g = new THREE.PlaneGeometry(0.075, 0.42, 1, 5);
    const pos = g.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const t = (pos.getY(k) + 0.21) / 0.42;
      // 끝으로 갈수록 좁아지고 바깥으로 휘어져요
      pos.setX(k, pos.getX(k) * (1 - t * 0.55));
      pos.setY(k, t * 0.36);
      pos.setZ(k, t * t * 0.22);
    }
    g.rotateY((i / 7) * Math.PI * 2 + r() * 0.4).translate(0, 0.24, 0);
    parts.push(shade(clean(g), (_x, y) => 0.75 + (y - 0.24) * 0.9));
  }
  const m = mergeGeometries(parts)!;
  m.computeVertexNormals();
  return m;
}

/** 성게: 납작한 공에 긴 가시가 사방으로 */
function urchinGeometry() {
  const parts: THREE.BufferGeometry[] = [shade(clean(new THREE.IcosahedronGeometry(0.06, 1).scale(1, 0.65, 1)), () => 0.9)];
  const n = 26;
  const q = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    const y = 1 - (i + 0.5) / n;
    const rr = Math.sqrt(1 - y * y);
    const a = i * 2.39996;
    const d = new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr);
    const g = new THREE.ConeGeometry(0.006, 0.1, 3).translate(0, 0.05, 0);
    q.setFromUnitVectors(UP, d);
    g.applyQuaternion(q).translate(d.x * 0.055, d.y * 0.035, d.z * 0.055);
    parts.push(shade(clean(g), () => 1.1));
  }
  return mergeGeometries(parts)!;
}

// ── 바위 ─────────────────────────────────────────────
function lumpy(phase: number) {
  return (x: number, y: number, z: number) =>
    0.16 * Math.sin(x * 3 + phase) * Math.sin(y * 2.7 + phase * 0.7) * Math.sin(z * 3.3 + phase * 1.3) +
    0.07 * Math.sin(x * 7.1 + z * 5.3 + phase) +
    0.04 * Math.sin(y * 11 + x * 3 + phase * 2);
}

function rockGeometry(rx: number, ry: number, rz: number, phase: number) {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const n = lumpy(phase);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const k = 1 + n(x, y, z) - pit(x, y, z);
    pos.setXYZ(i, x * rx * k, y * ry * k, z * rz * k);
  }
  g.computeVertexNormals();
  return g;
}

/** 현무암: 용암이 식을 때 가스가 빠져나간 구멍이 숭숭 (제주 바다만) */
function pit(x: number, y: number, z: number) {
  if (!SEA.basalt) return 0;
  const v = Math.sin(x * 9.1 + 1.3) * Math.sin(y * 8.3 + 0.7) * Math.sin(z * 9.7 + 2.1);
  return v > 0.35 ? (v - 0.35) * 0.32 : 0;
}

function pinnacleGeometry() {
  const h = PINNACLE.top - BED_Y + 0.3;
  const g = new THREE.CylinderGeometry(PINNACLE.rTop, PINNACLE.rBottom, h, 16, 10);
  const n = lumpy(2.1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const k = 1 + n(x, y * 0.8, z) * 1.3 - pit(x * 0.7, y * 0.5, z * 0.7) * 0.6;
    pos.setXYZ(i, x * k, y + (y > h / 2 - 0.01 ? n(x, 0, z) * 0.5 : 0), z * k);
  }
  g.translate(PINNACLE.x, BED_Y + h / 2 - 0.3, PINNACLE.z);
  g.computeVertexNormals();
  return g;
}

// ── 산호 종류와 색 ────────────────────────────────────
// 바다마다 다른 색과 섞는 비율 (seas.json)
const PALETTE = SEA.coral;
const MIX_ORDER: CoralKind[] = ['branch', 'finger', 'brain', 'table', 'fan'];
/** 바다마다 같은 자리에 다른 생물이 자라요 (제주: 가지 산호 → 감태, 테이블 산호 → 연산호, 뇌 산호 → 성게) */
const REMAP = SEA.remap ?? {};

interface Placement {
  kind: CoralKind;
  variant: number;
  pos: THREE.Vector3;
  normal: THREE.Vector3;
  scale: number;
}

export function createReef() {
  const group = new THREE.Group();
  OBSTACLES.length = 0;
  CORAL_SPOTS.length = 0;
  const placements: Placement[] = [];
  // 가벼움 모드에서 산호를 솎아낼 때 쓰는 따로 된 주사위 (배치 순서는 그대로 두려고)
  const thin = rng(7);
  let keepAll = true;
  const place = (kind: CoralKind, pos: THREE.Vector3, normal: THREE.Vector3, scale: number, variant = 0) => {
    if (!keepAll && thin() > QUALITY.coralDensity) return;
    kind = REMAP[kind] ?? kind;
    if (kind === 'urchin') scale *= 0.8;
    placements.push({ kind, variant, pos, normal, scale });
    if (kind !== 'fan') CORAL_SPOTS.push(pos.clone().addScaledVector(normal, 0.25));
  };
  const randomKind = (): CoralKind => {
    const x = R();
    let acc = 0;
    for (const k of MIX_ORDER) {
      acc += SEA.coralMix[k] ?? 0;
      if (x < acc) return k;
    }
    return 'fan';
  };
  const scaleOf = (k: CoralKind) => (k === 'table' ? rand(0.8, 1.6) : k === 'fan' ? rand(0.8, 1.4) : k === 'branch' ? rand(1.2, 2.3) : rand(1.0, 1.9));

  // 모래 바닥
  const sand = new THREE.PlaneGeometry(92, 92, QUALITY.sandSegments, QUALITY.sandSegments).rotateX(-Math.PI / 2);
  {
    const pos = sand.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, BED_Y + bedHeight(pos.getX(i), pos.getZ(i)));
    sand.computeVertexNormals();
  }
  group.add(new THREE.Mesh(sand, waterize(new THREE.MeshLambertMaterial({ color: SEA.sand }), true)));

  // 바위는 석회조류가 덮여 살짝 분홍·초록빛이 돌아요
  const rockMat = waterize(new THREE.MeshLambertMaterial({ color: SEA.rock, flatShading: true }), true);

  // 산호 기둥
  const pinnacle = new THREE.Mesh(pinnacleGeometry(), rockMat);
  group.add(pinnacle);
  for (let y = BED_Y + 0.6; y < PINNACLE.top - 0.8; y += 0.6) {
    const k = (y - BED_Y) / (PINNACLE.top - BED_Y);
    const r = PINNACLE.rBottom + (PINNACLE.rTop - PINNACLE.rBottom) * k + 0.12;
    OBSTACLES.push({ c: new THREE.Vector3(PINNACLE.x, y, PINNACLE.z), r: new THREE.Vector3(r, 0.7, r) });
  }
  // 꼭대기: 가지 산호 숲 (파랑자리돔의 집)
  for (let i = 0; i < 22; i++) {
    const a = rand(0, Math.PI * 2);
    const d = i === 0 ? 0 : Math.sqrt(R()) * 1.05;
    const p = new THREE.Vector3(PINNACLE.x + Math.cos(a) * d, PINNACLE.top - 0.08 - d * 0.25, PINNACLE.z + Math.sin(a) * d);
    const n = new THREE.Vector3(Math.cos(a) * d, 1, Math.sin(a) * d).normalize();
    place(i % 5 === 4 ? 'finger' : i % 7 === 6 ? 'brain' : 'branch', p, n, rand(1.3, 2.2), i % 3);
  }
  // 옆구리에 튀어나온 테이블 산호와 부채 산호
  for (let i = 0; i < 20; i++) {
    const a = rand(0, Math.PI * 2);
    const y = rand(BED_Y + 0.6, PINNACLE.top - 0.5);
    const k = (y - BED_Y) / (PINNACLE.top - BED_Y);
    const r = PINNACLE.rBottom + (PINNACLE.rTop - PINNACLE.rBottom) * k;
    const n = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const kind = (['table', 'fan', 'finger', 'branch'] as CoralKind[])[i % 4];
    place(kind, new THREE.Vector3(PINNACLE.x, y, PINNACLE.z).addScaledVector(n, r * 0.95), n, rand(0.8, 1.3), i % 3);
  }

  // 여기부터 바위 기둥·암초·모래 위 산호는 가벼움 모드에서 솎아내요
  keepAll = false;

  // 바위 기둥 (공기방울) 가장자리에도 산호
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + rand(-0.2, 0.2);
    const n = new THREE.Vector3(Math.cos(a), 0.8, Math.sin(a)).normalize();
    place(randomKind(), new THREE.Vector3(PILLAR.x + Math.cos(a) * PILLAR.rTop * 0.85, PILLAR.top - 0.05, PILLAR.z + Math.sin(a) * PILLAR.rTop * 0.85), n, rand(0.8, 1.3), i % 3);
  }
  for (let y = BED_Y + 0.5; y < PILLAR.top; y += 0.6) {
    const k = (y - BED_Y) / (PILLAR.top - BED_Y);
    const r = PILLAR.rBottom + (PILLAR.rTop - PILLAR.rBottom) * k + 0.1;
    OBSTACLES.push({ c: new THREE.Vector3(PILLAR.x, y, PILLAR.z), r: new THREE.Vector3(r, 0.65, r) });
  }

  // 암초 덩이: 줄 가까이는 비워두고 둘레에 흩어놓아요
  const keepClear = [
    [0, 0, 3.4],
    [PINNACLE.x, PINNACLE.z, 2.6],
    [PILLAR.x, PILLAR.z, 3.2],
    [WRECK.x, WRECK.z, 7.5],
  ];
  const bommies: { x: number; z: number; rx: number; ry: number; rz: number }[] = [];
  for (let tries = 0; bommies.length < 32 && tries < 900; tries++) {
    const a = rand(0, Math.PI * 2);
    const d = Math.sqrt(R()) * 24 + 3;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const rx = rand(0.9, 2.4);
    const rz = rx * rand(0.6, 1.1);
    const ry = rand(0.9, 2.0);
    const free =
      !inHole(x, z, rx + 0.8) &&
      keepClear.every(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) > cr + rx) &&
      bommies.every((b) => Math.hypot(x - b.x, z - b.z) > b.rx + rx + 0.5);
    if (free) bommies.push({ x, z, rx, ry, rz });
  }
  for (const b of bommies) {
    const phase = rand(0, 10);
    const geo = rockGeometry(b.rx, b.ry, b.rz, phase);
    const rock = new THREE.Mesh(geo, rockMat);
    ROCKS.push(rock);
    const cy = BED_Y + bedHeight(b.x, b.z) - b.ry * 0.25;
    rock.position.set(b.x, cy, b.z);
    rock.rotation.y = rand(0, Math.PI);
    group.add(rock);
    OBSTACLES.push({ c: new THREE.Vector3(b.x, cy, b.z), r: new THREE.Vector3(Math.max(b.rx, b.rz) * 0.95, b.ry * 1.05 + 0.3, Math.max(b.rx, b.rz) * 0.95) });

    // 윗면에 산호를 심어요
    const n = lumpy(phase);
    const count = Math.round(8 + b.rx * b.rz * 5.5);
    for (let i = 0; i < count; i++) {
      const dir = new THREE.Vector3(rand(-1, 1), rand(0.35, 1), rand(-1, 1)).normalize();
      const k = 1 + n(dir.x, dir.y, dir.z);
      const local = new THREE.Vector3(dir.x * b.rx * k, dir.y * b.ry * k, dir.z * b.rz * k).applyAxisAngle(UP, rock.rotation.y);
      const normal = new THREE.Vector3(dir.x / b.rx, dir.y / b.ry, dir.z / b.rz).normalize().applyAxisAngle(UP, rock.rotation.y);
      const kind = randomKind();
      place(kind, local.add(rock.position), normal, scaleOf(kind), Math.floor(R() * 3));
    }
  }

  // 블루홀 비탈: 바위가 층층이 박혀 있고, 안쪽을 보고 부채 산호가 자라요
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rand(-0.12, 0.12);
    const r = rand(BLUE_HOLE.inner + 0.4, BLUE_HOLE.outer - 0.6);
    const x = BLUE_HOLE.x + Math.cos(a) * r;
    const z = BLUE_HOLE.z + Math.sin(a) * r;
    const rx = rand(1.2, 2.2);
    const ry = rand(1.0, 1.8);
    const rz = rx * rand(0.7, 1.0);
    const phase = rand(0, 10);
    const rock = new THREE.Mesh(rockGeometry(rx, ry, rz, phase), rockMat);
    const cy = BED_Y + bedHeight(x, z);
    rock.position.set(x, cy, z);
    rock.rotation.y = rand(0, Math.PI);
    group.add(rock);
    OBSTACLES.push({ c: new THREE.Vector3(x, cy, z), r: new THREE.Vector3(Math.max(rx, rz) * 0.9, ry * 0.95, Math.max(rx, rz) * 0.9) });
    // 안쪽(구멍 가운데)을 보는 면에 부채 산호
    const inward = new THREE.Vector3(-Math.cos(a), 0.15, -Math.sin(a)).normalize();
    for (let k = 0; k < 2; k++) {
      const at = new THREE.Vector3(x, cy + rand(-0.3, ry * 0.6), z).addScaledVector(inward, rx * 0.8);
      place(k === 0 ? 'fan' : pick<CoralKind>(['fan', 'finger', 'table']), at, inward.clone(), rand(0.9, 1.5), (i + k) % 3);
    }
  }

  // 켈프 골짜기 비탈: 바위가 층층이 박혀 있고, 둘레에 부채 산호가 듬성듬성
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2 + rand(-0.1, 0.1);
    const r = rand(KELP_VALLEY.inner + 0.6, KELP_VALLEY.outer - 0.4);
    const x = KELP_VALLEY.x + Math.cos(a) * r;
    const z = KELP_VALLEY.z + Math.sin(a) * r;
    const rx = rand(1.3, 2.6);
    const ry = rand(1.2, 2.4);
    const rz = rx * rand(0.7, 1.0);
    const phase = rand(0, 10);
    const rock = new THREE.Mesh(rockGeometry(rx, ry, rz, phase), rockMat);
    const cy = BED_Y + bedHeight(x, z);
    rock.position.set(x, cy, z);
    rock.rotation.y = rand(0, Math.PI);
    group.add(rock);
    OBSTACLES.push({ c: new THREE.Vector3(x, cy, z), r: new THREE.Vector3(Math.max(rx, rz) * 0.9, ry * 0.95, Math.max(rx, rz) * 0.9) });
    if (i % 3 === 0) {
      const inward = new THREE.Vector3(-Math.cos(a), 0.2, -Math.sin(a)).normalize();
      place('fan', new THREE.Vector3(x, cy + rand(0, ry * 0.5), z).addScaledVector(inward, rx * 0.8), inward, rand(0.9, 1.4), i % 3);
    }
  }
  // 골짜기 바닥: 둥근 바위 몇 개 (켈프가 붙어 자라는 자리)
  for (let i = 0; i < 9; i++) {
    const a = rand(0, Math.PI * 2);
    const r = rand(2.6, KELP_VALLEY.inner - 0.5);
    const x = KELP_VALLEY.x + Math.cos(a) * r;
    const z = KELP_VALLEY.z + Math.sin(a) * r;
    const rx = rand(0.6, 1.2);
    const rock = new THREE.Mesh(rockGeometry(rx, rx * 0.6, rx * 0.9, rand(0, 10)), rockMat);
    const cy = BED_Y + bedHeight(x, z) - 0.1;
    rock.position.set(x, cy, z);
    group.add(rock);
    OBSTACLES.push({ c: new THREE.Vector3(x, cy, z), r: new THREE.Vector3(rx, rx * 0.6 + 0.2, rx) });
  }

  // 난파선: 녹슨 배 한 척. 뱃전과 조타실 지붕에 산호가 자랐어요
  {
    const wreck = new THREE.Mesh(
      wreckGeometry(),
      waterize(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), true),
    );
    wreckTransform(wreck);
    group.add(wreck);
    OBSTACLES.push(...wreckObstacles(wreck));
    WRECK_OPENINGS.length = 0;
    WRECK_OPENINGS.push(...wreckOpenings(wreck));
    for (const { p, n } of wreckCoralSpots(wreck, R)) {
      const kind = randomKind();
      place(kind === 'fan' ? 'finger' : kind, p, n, scaleOf(kind) * 0.75, Math.floor(R() * 3));
    }
  }

  // 모래 위의 작은 산호들 (줄 근처에서도 보이게)
  for (let i = 0; i < 45; i++) {
    const a = rand(0, Math.PI * 2);
    const d = rand(3.6, 18);
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (keepClear.slice(1).some(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) < cr) || inHole(x, z, 0.5)) continue;
    const kind = pick<CoralKind>(['brain', 'finger', 'brain', 'branch']);
    place(kind, new THREE.Vector3(x, BED_Y + bedHeight(x, z) - 0.02, z), UP.clone(), scaleOf(kind) * 0.8, i % 3);
  }

  // ── 산호를 종류별로 한 번에 그려요 ──
  const geos: Record<string, THREE.BufferGeometry> = {
    'branch-0': branchingCoral(11),
    'branch-1': branchingCoral(23),
    'branch-2': branchingCoral(37),
    'finger-0': fingerCoral(5),
    'finger-1': fingerCoral(9),
    'finger-2': fingerCoral(13),
    'table-0': tableCoral(),
    'brain-0': brainCoral(),
    'fan-0': seaFan(),
  };
  // 제주 바다에만 있는 생물
  if (Object.values(REMAP).includes('soft')) Object.assign(geos, { 'soft-0': softCoral(3), 'soft-1': softCoral(17) });
  if (Object.values(REMAP).includes('kelp')) geos['kelp-0'] = kelp(5);
  if (Object.values(REMAP).includes('urchin')) geos['urchin-0'] = urchinGeometry();
  const coralMat = waterize(new THREE.MeshLambertMaterial({ vertexColors: true }), true);
  const fanMat = waterize(
    new THREE.MeshLambertMaterial({ map: seaFanTexture(), alphaTest: 0.5, side: THREE.DoubleSide }),
    false,
    swayExtra('fan', 0.06),
  );
  const fingerMat = waterize(new THREE.MeshLambertMaterial({ vertexColors: true }), true, swayExtra('finger', 0.12));
  const softMat = waterize(new THREE.MeshLambertMaterial({ vertexColors: true }), false, swayExtra('soft', 0.35));
  const kelpMat = waterize(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), false, swayExtra('kelp', 0.55));

  // 29-1: 같은 모양도 CELL 칸마다 나눠 담아요. 화면 밖·안개 너머 칸은 통째로 안 그려요 (cull.ts)
  const chunks: THREE.Mesh[] = [];
  const groups = new Map<string, Placement[]>();
  for (const p of placements) {
    const variant = p.kind === 'soft' ? p.variant % 2 : ['table', 'brain', 'fan', 'kelp', 'urchin'].includes(p.kind) ? 0 : p.variant;
    const key = `${p.kind}-${variant}|${Math.floor(p.pos.x / CELL)},${Math.floor(p.pos.z / CELL)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(p);
  }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const color = new THREE.Color();
  for (const [cellKey, list] of groups) {
    const key = cellKey.split('|')[0];
    const kind = key.split('-')[0] as CoralKind;
    const mat = kind === 'fan' ? fanMat : kind === 'finger' ? fingerMat : kind === 'soft' ? softMat : kind === 'kelp' ? kelpMat : coralMat;
    const mesh = new THREE.InstancedMesh(geos[key], mat, list.length);
    list.forEach((p, i) => {
      // 바위 면을 따라 조금 기울고, 대체로 위(빛)를 향해 자라요
      const toUp = { table: 0.85, fan: 1, kelp: 0.9, soft: 0.35, urchin: 0.2 } as Partial<Record<CoralKind, number>>;
      const up = p.normal.clone().lerp(UP, toUp[kind] ?? 0.55).normalize();
      q.setFromUnitVectors(UP, up);
      // 부채 산호는 물살을 마주 보게 (모두 비슷한 방향)
      const spin = kind === 'fan' ? rand(-0.4, 0.4) : rand(0, Math.PI * 2);
      q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, spin));
      s.setScalar(p.scale);
      m.compose(p.pos, q, s);
      mesh.setMatrixAt(i, m);
      color.set(pick(PALETTE[kind] ?? ['#999999'])).offsetHSL(rand(-0.02, 0.02), 0, rand(-0.05, 0.05));
      // 연산호: 깊은 곳에선 물이 빨강을 먼저 먹어 보라색이 돼요. 눈에 보이는 분홍·주황이 남게 빨강을 더 넣어요
      if (kind === 'soft') color.setRGB(color.r * 3.6, color.g * 1.9, color.b * 0.55);
      mesh.setColorAt(i, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
    group.add(mesh);
    chunks.push(mesh);
  }

  // 해초 밭
  const blades: THREE.Matrix4[] = [];
  const patches = [
    [-3.5, 4.5],
    [4.5, 3.2],
    [-6, -6.5],
    [1, 7.5],
    [8.5, -7],
  ];
  for (const [px, pz] of patches) {
    for (let i = 0; i < QUALITY.grassPerPatch; i++) {
      const a = rand(0, Math.PI * 2);
      const d = Math.sqrt(R()) * 1.4;
      const x = px + Math.cos(a) * d;
      const z = pz + Math.sin(a) * d;
      q.setFromAxisAngle(UP, rand(0, Math.PI));
      s.set(1, rand(SEA.grassHeight[0], SEA.grassHeight[1]), 1);
      blades.push(new THREE.Matrix4().compose(new THREE.Vector3(x, BED_Y + bedHeight(x, z) - 0.02, z), q, s));
    }
  }
  const grass = new THREE.InstancedMesh(
    seagrassBlade(),
    waterize(new THREE.MeshLambertMaterial({ color: SEA.grass, vertexColors: true, side: THREE.DoubleSide }), false, swayExtra('grass', 0.5)),
    blades.length,
  );
  blades.forEach((mm, i) => grass.setMatrixAt(i, mm));
  group.add(grass);

  // 자갈
  const pebbles = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.06, 0), rockMat, QUALITY.pebbles);
  for (let i = 0; i < QUALITY.pebbles; i++) {
    const a = rand(0, Math.PI * 2);
    const d = rand(1.2, 22);
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (inHole(x, z)) {
      // 골짜기 안 자갈은 안 보이게 (빈 자리는 원점에 그려지니까 크기를 0으로)
      pebbles.setMatrixAt(i, m.makeScale(0, 0, 0));
      continue;
    }
    q.setFromEuler(new THREE.Euler(rand(0, 3), rand(0, 3), rand(0, 3)));
    s.set(rand(0.6, 2), rand(0.4, 1), rand(0.6, 2));
    m.compose(new THREE.Vector3(x, BED_Y + bedHeight(x, z), z), q, s);
    pebbles.setMatrixAt(i, m);
  }
  group.add(pebbles);

  // 바위도 칸마다 하나로 합쳐 그려요. 물고기·해녀가 쓰는 바위 정보(ROCKS)는 그대로 남아요
  group.updateMatrixWorld(true);
  const rockCells = new Map<string, THREE.BufferGeometry[]>();
  for (const o of [...group.children]) {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || o.material !== rockMat || o === pinnacle) continue;
    const key = `${Math.floor(o.position.x / CELL)},${Math.floor(o.position.z / CELL)}`;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    g = g.applyMatrix4(o.matrixWorld);
    if (!rockCells.has(key)) rockCells.set(key, []);
    rockCells.get(key)!.push(g);
    group.remove(o);
  }
  for (const geos of rockCells.values()) {
    const merged = mergeGeometries(geos);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const m = new THREE.Mesh(merged, rockMat);
    group.add(m);
    chunks.push(m);
  }

  // 산호·바위 칸은 멀어지면 안 그려요 (안개 너머라 어차피 안 보여요)
  for (const c of chunks) cullByDistance(c);
  return group;
}
