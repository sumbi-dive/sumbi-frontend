import * as THREE from 'three';
import { QUALITY } from '../quality';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PILLAR, SEABED_DEPTH } from './scene';
import { waterize } from './water';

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
  return ripple * (1 - smooth(34, 46, d)) + dunes * smooth(3, 9, d) * (1 - smooth(34, 46, d)) - 0.15 * smooth(34, 46, d);
}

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

/** 가지 산호: 가지가 계속 둘로 갈라져요. 끝으로 갈수록 밝아요 */
function branchingCoral(seed: number) {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const q = new THREE.Quaternion();
  const LEVELS = 4;
  const grow = (start: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, level: number) => {
    const end = start.clone().addScaledVector(dir, len);
    // 마디는 앞뒤로 이어져서 뚜껑은 필요 없어요 (보이지 않는 삼각형 아끼기)
    const g = new THREE.CylinderGeometry(rad * 0.72, rad, len, QUALITY.coralDetail ? 5 : 4, 1, true);
    q.setFromUnitVectors(UP, dir);
    g.applyQuaternion(q).translate((start.x + end.x) / 2, (start.y + end.y) / 2, (start.z + end.z) / 2);
    const t0 = 0.45 + 0.55 * (level / LEVELS);
    parts.push(shade(clean(g), () => t0));
    if (level >= LEVELS) {
      parts.push(shade(clean(new THREE.IcosahedronGeometry(rad * 0.85, 0).translate(end.x, end.y, end.z)), () => 1.15));
      return;
    }
    const kids = r() < 0.3 ? 3 : 2;
    for (let k = 0; k < kids; k++) {
      const axis = new THREE.Vector3(r() - 0.5, 0, r() - 0.5).normalize();
      const nd = dir.clone().applyAxisAngle(axis, 0.35 + r() * 0.4);
      nd.y += 0.35;
      nd.normalize();
      grow(end, nd, len * (0.7 + r() * 0.15), rad * 0.72, level + 1);
    }
  };
  const trunks = 3;
  for (let i = 0; i < trunks; i++) {
    const a = (i / trunks) * Math.PI * 2 + r();
    const dir = new THREE.Vector3(Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5).normalize();
    grow(new THREE.Vector3(0, -0.02, 0), dir, 0.13, 0.03, 1);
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
    const k = 1 + n(x, y, z);
    pos.setXYZ(i, x * rx * k, y * ry * k, z * rz * k);
  }
  g.computeVertexNormals();
  return g;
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
    const k = 1 + n(x, y * 0.8, z) * 1.3;
    pos.setXYZ(i, x * k, y + (y > h / 2 - 0.01 ? n(x, 0, z) * 0.5 : 0), z * k);
  }
  g.translate(PINNACLE.x, BED_Y + h / 2 - 0.3, PINNACLE.z);
  g.computeVertexNormals();
  return g;
}

// ── 산호 종류와 색 ────────────────────────────────────
type CoralKind = 'branch' | 'table' | 'brain' | 'finger' | 'fan';
const PALETTE: Record<CoralKind, string[]> = {
  branch: ['#d9a0c8', '#9ad8cf', '#e9c27d', '#a8b8e8', '#f0a9a0'],
  table: ['#b9a07a', '#8fb88a', '#c7b48a'],
  brain: ['#c9b27c', '#9fbf7f', '#d79a6e'],
  finger: ['#f2b8c6', '#c7e6a5', '#f0d58c', '#e8c4f2'],
  fan: ['#d94f7c', '#e07a3c', '#c35bd1', '#e8a23a'],
};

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
    placements.push({ kind, variant, pos, normal, scale });
    if (kind !== 'fan') CORAL_SPOTS.push(pos.clone().addScaledVector(normal, 0.25));
  };
  const randomKind = (): CoralKind => {
    const x = R();
    if (x < 0.36) return 'branch';
    if (x < 0.52) return 'finger';
    if (x < 0.68) return 'brain';
    if (x < 0.84) return 'table';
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
  group.add(new THREE.Mesh(sand, waterize(new THREE.MeshLambertMaterial({ color: 0xe2d3ad }), true)));

  // 바위는 석회조류가 덮여 살짝 분홍·초록빛이 돌아요
  const rockMat = waterize(new THREE.MeshLambertMaterial({ color: 0x8c8274, flatShading: true }), true);

  // 산호 기둥
  group.add(new THREE.Mesh(pinnacleGeometry(), rockMat));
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

  // 모래 위의 작은 산호들 (줄 근처에서도 보이게)
  for (let i = 0; i < 45; i++) {
    const a = rand(0, Math.PI * 2);
    const d = rand(3.6, 18);
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (keepClear.slice(1).some(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) < cr)) continue;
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
  const coralMat = waterize(new THREE.MeshLambertMaterial({ vertexColors: true }), true);
  const fanMat = waterize(
    new THREE.MeshLambertMaterial({ map: seaFanTexture(), alphaTest: 0.5, side: THREE.DoubleSide }),
    false,
    swayExtra('fan', 0.06),
  );
  const fingerMat = waterize(new THREE.MeshLambertMaterial({ vertexColors: true }), true, swayExtra('finger', 0.12));

  const groups = new Map<string, Placement[]>();
  for (const p of placements) {
    const variant = p.kind === 'table' || p.kind === 'brain' || p.kind === 'fan' ? 0 : p.variant;
    const key = `${p.kind}-${variant}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(p);
  }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const color = new THREE.Color();
  for (const [key, list] of groups) {
    const kind = key.split('-')[0] as CoralKind;
    const mat = kind === 'fan' ? fanMat : kind === 'finger' ? fingerMat : coralMat;
    const mesh = new THREE.InstancedMesh(geos[key], mat, list.length);
    list.forEach((p, i) => {
      // 바위 면을 따라 조금 기울고, 대체로 위(빛)를 향해 자라요
      const up = p.normal.clone().lerp(UP, kind === 'table' ? 0.85 : kind === 'fan' ? 1 : 0.55).normalize();
      q.setFromUnitVectors(UP, up);
      // 부채 산호는 물살을 마주 보게 (모두 비슷한 방향)
      const spin = kind === 'fan' ? rand(-0.4, 0.4) : rand(0, Math.PI * 2);
      q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, spin));
      s.setScalar(p.scale);
      m.compose(p.pos, q, s);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, color.set(pick(PALETTE[kind])).offsetHSL(rand(-0.02, 0.02), 0, rand(-0.05, 0.05)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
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
      s.set(1, rand(0.6, 1.4), 1);
      blades.push(new THREE.Matrix4().compose(new THREE.Vector3(x, BED_Y + bedHeight(x, z) - 0.02, z), q, s));
    }
  }
  const grass = new THREE.InstancedMesh(
    seagrassBlade(),
    waterize(new THREE.MeshLambertMaterial({ color: 0x6f9a4a, vertexColors: true, side: THREE.DoubleSide }), false, swayExtra('grass', 0.5)),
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
    q.setFromEuler(new THREE.Euler(rand(0, 3), rand(0, 3), rand(0, 3)));
    s.set(rand(0.6, 2), rand(0.4, 1), rand(0.6, 2));
    m.compose(new THREE.Vector3(x, BED_Y + bedHeight(x, z), z), q, s);
    pebbles.setMatrixAt(i, m);
  }
  group.add(pebbles);

  return group;
}
