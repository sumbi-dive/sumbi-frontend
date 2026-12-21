import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { QUALITY } from '../quality';
import { KELP_VALLEY, SEABED_DEPTH } from './scene';
import { bedHeight } from './reef';
import { waterize } from './water';

/**
 * 켈프 숲 (Lv.3): 32m 골짜기 바닥에서 큰 켈프가 수면 가까이까지 자라요.
 * 줄기를 따라 잎이 번갈아 달리고, 꼭대기에선 잎이 물 위에 펼쳐진 것처럼 옆으로 누워요.
 * 줄기 수십 개를 한 덩어리로 합쳐 한 번에 그리고, 흔들림은 셰이더에서 줄기 높이에 비례해 줘요
 */

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = rng(20261222);
const rand = (a: number, b: number) => a + R() * (b - a);

/** 줄기와 잎 색 (황금빛 갈색) */
const BROWN = ['#c49a45', '#b08a3a', '#d0a64e', '#a88a36'];

/**
 * 셰이더: 줄기는 뿌리에서 멀수록 크게, 천천히 너울에 따라 기울어요. 잎 끝은 따로 팔랑여요.
 * aRoot = (뿌리 x, 뿌리 z, 줄기 높이), aH = 뿌리에서 이 점까지 높이, aFlutter = 잎 끝일수록 1
 */
const swayKelp = {
  key: 'giant-kelp',
  header: 'uniform float uTime;\nattribute vec3 aRoot;\nattribute float aH;\nattribute float aFlutter;',
  vertex: `
    float kh = clamp(aH / max(aRoot.z, 1.0), 0.0, 1.0);
    float ph = aRoot.x * 0.37 + aRoot.y * 0.29;
    float bend = pow(kh, 1.6) * (0.9 + 0.25 * aRoot.z / 25.0);
    transformed.x += bend * (sin(uTime * 0.32 + ph) * 1.1 + 0.25 * sin(uTime * 0.9 + ph * 2.0));
    transformed.z += bend * cos(uTime * 0.27 + ph * 1.3) * 0.7;
    transformed.y -= bend * bend * 0.35;
    transformed.xz += aFlutter * 0.06 * vec2(sin(uTime * 2.1 + aH * 1.7 + ph), cos(uTime * 1.8 + aH * 1.3));
  `,
};

/** 줄기 하나 (월드 좌표). 높이 h, 뿌리 (x, y, z) */
function stalk(x: number, y: number, z: number, h: number, color: THREE.Color): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const lean = new THREE.Vector2(rand(-0.06, 0.06), rand(-0.06, 0.06));
  const at = (k: number) => new THREE.Vector3(lean.x * k * h + 0.25 * Math.sin(k * 7 + x), k * h, lean.y * k * h + 0.25 * Math.cos(k * 5 + z));

  // 줄기: 엇갈린 리본 두 장
  const segs = Math.max(8, Math.round(h / 0.8));
  for (let side = 0; side < 2; side++) {
    const g = new THREE.PlaneGeometry(0.05, h, 1, segs).translate(0, h / 2, 0);
    if (side) g.rotateY(Math.PI / 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const c = at(pos.getY(i) / h);
      pos.setXYZ(i, pos.getX(i) + c.x, c.y, pos.getZ(i) + c.z);
    }
    parts.push(attrs(g, 0));
  }

  // 잎: 줄기를 따라 번갈아. 꼭대기 3m는 옆으로 눕는 잎 (물 위 캐노피)
  const step = QUALITY.coralDetail ? 0.32 : 0.5;
  for (let hy = 0.6; hy < h; hy += step * rand(0.8, 1.2)) {
    const top = hy > h - 3;
    const len = top ? rand(1.1, 1.7) : rand(0.75, 1.25);
    const g = new THREE.PlaneGeometry(top ? 0.34 : 0.26, len, 1, 4).translate(0, len / 2, 0);
    const pos = g.attributes.position;
    // 물결 모양 가장자리: 끝으로 갈수록 좁아지고 아래로 처져요
    for (let i = 0; i < pos.count; i++) {
      const t = pos.getY(i) / len;
      // 붙은 곳은 가늘고, 가운데가 넓고, 끝이 뾰족해요
      pos.setX(i, pos.getX(i) * Math.sin(Math.PI * Math.min(1, 0.15 + t)) * (1 + 0.12 * Math.sin(t * 22)));
      pos.setZ(i, -t * t * len * (top ? 0.15 : 0.5));
    }
    const yaw = R() * Math.PI * 2;
    const tilt = top ? rand(1.2, 1.5) : rand(0.7, 1.15);
    g.rotateX(tilt).rotateY(yaw);
    const c = at(hy / h);
    g.translate(c.x, c.y, c.z);
    const a = attrs(g, 1, len);
    // 잎 높이는 붙은 자리 기준 (흔들림이 줄기와 같이 움직이게)
    const ah = a.attributes.aH as THREE.BufferAttribute;
    for (let i = 0; i < ah.count; i++) ah.setX(i, hy);
    parts.push(a);
  }

  const m = mergeGeometries(parts)!;
  // 색: 줄기마다 조금씩 다르고, 위로 갈수록 햇빛에 밝아요
  const pos = m.attributes.position;
  const fl = m.attributes.aFlutter as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const k = pos.getY(i) / h;
    tmp.copy(color).multiplyScalar(0.85 + 0.45 * k + 0.15 * fl.getX(i));
    col.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  m.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const root = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) root.set([x, z, h], i * 3);
  m.setAttribute('aRoot', new THREE.BufferAttribute(root, 3));
  m.translate(x, y, z);
  return m;

  /** 흔들림 값: 높이(aH)와 팔랑임(잎 끝일수록 1) */
  function attrs(g: THREE.BufferGeometry, flutter: number, len = 1) {
    g.deleteAttribute('uv');
    const p = g.attributes.position;
    const ah = new Float32Array(p.count);
    const f = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      ah[i] = Math.max(0, p.getY(i));
      f[i] = flutter ? Math.min(1, i / p.count + 0.2) * Math.min(1, len) : 0;
    }
    g.setAttribute('aH', new THREE.BufferAttribute(ah, 1));
    g.setAttribute('aFlutter', new THREE.BufferAttribute(f, 1));
    return g;
  }
}

/** 켈프 숲 전체: 골짜기 바닥과 비탈에 줄기를 세워요 (가운데 줄 둘레는 비워요) */
export function createKelpForest() {
  const V = KELP_VALLEY;
  const n = QUALITY.coralDetail ? 46 : 28;
  const geos: THREE.BufferGeometry[] = [];
  const spots: THREE.Vector2[] = [];
  for (let tries = 0; spots.length < n && tries < 600; tries++) {
    const a = R() * Math.PI * 2;
    // 바닥에 대부분, 비탈과 둘레에도 조금
    const r = R() < 0.75 ? Math.sqrt(R()) * (V.inner + 0.5) : rand(V.inner + 0.5, V.outer + 2.5);
    const x = V.x + Math.cos(a) * r;
    const z = V.z + Math.sin(a) * r;
    if (r < 2.2) continue;
    if (spots.some((s) => Math.hypot(s.x - x, s.y - z) < 1.3)) continue;
    spots.push(new THREE.Vector2(x, z));
  }
  for (const s of spots) {
    const y = -SEABED_DEPTH + bedHeight(s.x, s.y) - 0.05;
    // 꼭대기는 수면 아래 1.5~6m. 둘레(얕은 곳)에서 자란 건 짧아요
    const top = -rand(1.5, 6);
    const h = top - y;
    if (h < 2) continue;
    geos.push(stalk(s.x, y, s.y, h, new THREE.Color(BROWN[Math.floor(R() * BROWN.length)])));
  }
  const geo = mergeGeometries(geos)!;
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    // 잎은 얇아서 햇빛이 비쳐요: 조금 스스로 빛나게 (황금빛)
    waterize(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x3a2a0c }), false, swayKelp),
  );
  // 흔들려서 경계 상자 밖으로 나가도 잘리지 않게
  mesh.frustumCulled = false;
  return mesh;
}
