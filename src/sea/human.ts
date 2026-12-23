import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { waterize } from './water';

/**
 * 사람 모델 (Quaternius "Animated Human", CC0).
 * 원본 FBX를 GLB로 바꾸면서 동작은 빼고 웻슈트 색을 꼭짓점 색으로 칠해뒀어요 (90KB, tools/convert-human.mjs).
 * 모델은 머리가 +y, 얼굴이 +z, 왼쪽이 +x예요. 키가 약 525 단위라서 1.75m로 줄여 써요.
 *
 * 동작은 따로 없어요. 뼈를 코드로 직접 돌려요 (Rig).
 */
export const HUMAN_SCALE = 1.75 / 525;

let source: Promise<THREE.Object3D> | null = null;

export function loadHuman() {
  source ??= new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/human.glb`).then((gltf) => {
    // 파일을 줄이려고 법선을 빼 뒀어요. 각진 음영은 화면에서 계산해요
    const material = waterize(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    gltf.scene.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
        const m = o as THREE.SkinnedMesh;
        m.material = material;
        m.frustumCulled = false;
      }
    });
    return gltf.scene;
  });
  return source.then((s) => cloneSkinned(s));
}

/** 눈 색(회색 #1a1a1a)으로 칠한 꼭짓점들의 가운데 = 얼굴 앞쪽 눈 높이 (월드 좌표) */
export function eyeCenter(mesh: THREE.SkinnedMesh) {
  mesh.updateWorldMatrix(true, false);
  const color = mesh.geometry.attributes.color;
  const v = new THREE.Vector3();
  const sum = new THREE.Vector3();
  let n = 0;
  for (let i = 0; i < color.count; i++) {
    const r = color.getX(i);
    // 후드(#1b2633)도 어두워서 회색인지(빨강=초록=파랑)로 가려요
    if (r < 0.05 && Math.abs(r - color.getY(i)) < 0.002 && Math.abs(r - color.getZ(i)) < 0.002) {
      mesh.getVertexPosition(i, v);
      sum.add(mesh.localToWorld(v));
      n++;
    }
  }
  return sum.divideScalar(Math.max(1, n));
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpP = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();

function basis(u: THREE.Vector3, v: THREE.Vector3, out: THREE.Quaternion) {
  const x = u.clone().normalize();
  const z = new THREE.Vector3().crossVectors(x, v).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  tmpM.makeBasis(x, y, z);
  return out.setFromRotationMatrix(tmpM);
}

/**
 * 뼈를 방향으로 돌리는 도구.
 * - aim: 뼈에서 자식 뼈로 가는 방향을 원하는 방향으로
 * - ik: 어깨-팔꿈치-손목처럼 두 마디를 목표 지점에 닿게 (팔꿈치는 pole 쪽으로 굽어요)
 * - orient: 두 방향을 한꺼번에 맞춰요 (손가락 방향 + 손등 방향)
 */
export class Rig {
  readonly mesh: THREE.SkinnedMesh;
  readonly bones: Record<string, THREE.Bone> = {};
  private rest = new Map<THREE.Bone, THREE.Quaternion>();

  constructor(readonly root: THREE.Object3D) {
    let mesh: THREE.SkinnedMesh | null = null;
    root.traverse((o) => {
      if ((o as THREE.Bone).isBone) {
        const b = o as THREE.Bone;
        this.bones[b.name] = b;
        this.rest.set(b, b.quaternion.clone());
      }
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
    });
    this.mesh = mesh!;
  }

  bone(name: string) {
    return this.bones[name];
  }

  /** 처음 자세로 되돌려요. 매 프레임 자세를 새로 잡기 전에 불러요 */
  reset() {
    for (const [b, q] of this.rest) b.quaternion.copy(q);
    this.root.updateMatrixWorld(true);
  }

  pos(name: string, out = new THREE.Vector3()) {
    return this.bones[name].getWorldPosition(out);
  }

  /** 뼈 회전을 월드 기준 q만큼 더 돌려요 */
  private rotateWorld(bone: THREE.Bone, q: THREE.Quaternion) {
    bone.getWorldQuaternion(tmpQ);
    tmpQ.premultiply(q);
    bone.parent!.getWorldQuaternion(tmpP);
    bone.quaternion.copy(tmpP.invert().multiply(tmpQ));
    bone.updateMatrixWorld(true);
  }

  aim(name: string, child: string, dir: THREE.Vector3) {
    const b = this.bones[name];
    const cur = this.pos(child, tmpA).sub(this.pos(name, tmpB)).normalize();
    this.rotateWorld(b, new THREE.Quaternion().setFromUnitVectors(cur, dir.clone().normalize()));
  }

  /** 지금 두 방향(curA, curB)을 원하는 두 방향(toA, toB)으로 */
  orient(name: string, curA: THREE.Vector3, curB: THREE.Vector3, toA: THREE.Vector3, toB: THREE.Vector3) {
    const from = basis(curA, curB, new THREE.Quaternion());
    const to = basis(toA, toB, new THREE.Quaternion());
    this.rotateWorld(this.bones[name], to.multiply(from.invert()));
  }

  ik(upper: string, lower: string, end: string, target: THREE.Vector3, pole: THREE.Vector3) {
    const a = this.pos(upper);
    const b = this.pos(lower);
    const c = this.pos(end);
    const la = a.distanceTo(b);
    const lb = b.distanceTo(c);
    const toT = target.clone().sub(a);
    const d = THREE.MathUtils.clamp(toT.length(), Math.abs(la - lb) + 1e-4, la + lb - 1e-4);
    const dir = toT.normalize();
    const cosA = (la * la + d * d - lb * lb) / (2 * la * d);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const side = pole.clone().sub(a);
    side.addScaledVector(dir, -side.dot(dir));
    if (side.lengthSq() < 1e-8) side.set(0, -1, 0).addScaledVector(dir, -dir.y);
    side.normalize();
    const elbow = a.clone().addScaledVector(dir, la * cosA).addScaledVector(side, la * sinA);
    this.aim(upper, lower, elbow.clone().sub(a));
    const reach = a.clone().addScaledVector(dir, d);
    this.aim(lower, end, reach.sub(this.pos(lower)));
  }

  /** 손: 손가락 방향과 손등 방향 (side는 1이 왼손, -1이 오른손) */
  handFrame(side: 1 | -1, outFwd: THREE.Vector3, outBack: THREE.Vector3) {
    const p = side === 1 ? 'Left' : 'Right';
    const h = this.pos(`${p}Hand`);
    outFwd.copy(this.pos(`${p}HandIndex1`)).sub(h).normalize();
    const thumb = this.pos(`${p}HandThumb1`).sub(h).normalize();
    // 손등 쪽: 왼손과 오른손은 엄지가 반대쪽이라 곱하는 순서가 달라요
    outBack.crossVectors(outFwd, thumb).multiplyScalar(side).normalize();
  }
}

/**
 * 찬물에서 끼는 장갑: 손 뼈(손가락 포함)에 묶인 살색 꼭짓점을 검은 네오프렌 색으로 칠해요.
 * 모델끼리 꼭짓점 색을 같이 쓰니까 기하를 복제해서 칠해요
 */
export function wearGloves(mesh: THREE.SkinnedMesh) {
  const geo = mesh.geometry.clone();
  const names = mesh.skeleton.bones.map((b) => b.name);
  const c = geo.attributes.color;
  const si = geo.attributes.skinIndex;
  const sw = geo.attributes.skinWeight;
  for (let i = 0; i < c.count; i++) {
    let best = 0;
    let bw = -1;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w > bw) {
        bw = w;
        best = si.getComponent(i, k);
      }
    }
    if (!/Hand/.test(names[best] ?? '')) continue;
    const r = c.getX(i);
    const g = c.getY(i);
    const b = c.getZ(i);
    if (r > 0.45 && r > b + 0.12 && g > b) c.setXYZ(i, 0.07, 0.08, 0.1);
  }
  c.needsUpdate = true;
  mesh.geometry = geo;
}
