import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GROWN, PLOTS, coralStage, type Coral } from '../health';
import { save } from '../save';
import { freeSpot } from './litter';
import { bedHeight } from './reef';
import { NURSERY, SEABED_DEPTH } from './scene';
import { waterize } from './water';
import { bakeStatic } from './bake';

/**
 * 27-2단계 산호 심기: 줄 남쪽 모래밭의 산호 묘목장.
 *
 * - 산호 나무: 바닥에 묶인 하얀 기둥에 가로대 셋, 조각 여섯이 매달려 자라요 (실제 복원 단체가 쓰는 방식)
 * - 둘레 빈자리 여섯: 돌 조각 위에 이름표 말뚝이 꽂혀 있어요. 조각을 옮겨 심어요
 * - 심은 산호는 다이빙할 때마다 자라요 (조각 → 작게 → 반쯤 → 다 자람). 다 자라면 작은 물고기가 모여들어요
 */

const BED_Y = -SEABED_DEPTH;
const COLORS = ['#ec8aa2', '#b88be0', '#f2c24f', '#7fd6c4', '#f0925c', '#9fd86c'];
/** 자란 정도마다 크기 */
const SCALE = [0.45, 0.75, 1.1, 1.5];

const lambert = (color: THREE.ColorRepresentation, opts: THREE.MeshLambertMaterialParameters = {}) =>
  waterize(new THREE.MeshLambertMaterial({ color, emissive: new THREE.Color(color).multiplyScalar(0.2), ...opts }), true);

/** 늘 같은 모양이 나오는 난수 */
function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/** 가지 산호 한 그루 (높이 약 0.35m). 갈래가 두세 번 나뉘어요 */
function branchCoral(seed: number) {
  const R = rng(seed * 7919 + 13);
  const parts: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, depth: number) => {
    const g = new THREE.CylinderGeometry(r * 0.75, r, len, 6, 1);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
    g.translate(from.x, from.y, from.z);
    parts.push(g);
    const tip = from.clone().addScaledVector(dir, len);
    if (depth === 0) {
      const cap = new THREE.SphereGeometry(r * 0.9, 6, 4);
      cap.translate(tip.x, tip.y, tip.z);
      parts.push(cap);
      return;
    }
    const n = 2 + (R() < 0.4 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2;
      const tilt = 0.35 + R() * 0.45;
      const d = new THREE.Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt)).lerp(dir, 0.35).normalize();
      grow(tip, d, len * (0.7 + R() * 0.15), r * 0.72, depth - 1);
    }
  };
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + R();
    grow(new THREE.Vector3(Math.cos(a) * 0.03, 0, Math.sin(a) * 0.03), new THREE.Vector3(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35).normalize(), 0.12, 0.018, 2);
  }
  const geo = mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
  geo.computeVertexNormals();
  return geo;
}

interface Plot {
  pos: THREE.Vector3;
  /** 돌 조각과 이름표 */
  base: THREE.Group;
  coral: THREE.Mesh;
  fish: THREE.InstancedMesh | null;
  stage: number;
  planted: boolean;
}

export interface PlotTarget {
  plot: number;
  /** empty: 빈자리, coral: 심은 산호 */
  kind: 'empty' | 'coral';
  stage: number;
}

export class Nursery {
  readonly group = new THREE.Group();
  readonly center: THREE.Vector3;
  private plots: Plot[] = [];
  /** 산호 나무에 매달린 조각 (심을 때마다 하나씩 줄어요) */
  private hanging: THREE.Mesh[] = [];
  private camDir = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private dummy = new THREE.Object3D();
  private time = 0;
  private coralGeo: THREE.BufferGeometry[] = [];

  constructor() {
    const bed = BED_Y + bedHeight(NURSERY.x, NURSERY.z);
    this.center = new THREE.Vector3(NURSERY.x, bed, NURSERY.z);
    for (let i = 0; i < PLOTS; i++) this.coralGeo.push(branchCoral(i + 1));
    this.buildTree(bed);
    this.buildPlots();
    // 자리 여섯의 돌·말뚝·이름표도 하나로 (심은 산호는 따로 보였다 숨어요)
    this.group.updateWorldMatrix(true, true);
    bakeStatic(this.group, [this.group.children[0], ...this.plots.map((p) => p.coral)]);
    this.group.visible = false;
  }

  /** 산호 나무: 바닥 닻에서 부표까지 기둥, 가로대 셋에 조각이 줄로 매달려요 */
  private buildTree(bed: number) {
    const white = lambert('#eef1ec');
    const tree = new THREE.Group();
    tree.position.set(NURSERY.x, bed, NURSERY.z);
    const anchor = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.12, 10), lambert('#7d8284'));
    anchor.position.y = 0.06;
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.5, 4), lambert('#d9c9a0'));
    rope.position.y = 0.35;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.5, 8), white);
    pole.position.y = 1.35;
    const buoy = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), lambert('#f08a2c'));
    buoy.position.y = 2.2;
    tree.add(anchor, rope, pole, buoy);
    let k = 0;
    for (let b = 0; b < 3; b++) {
      const y = 0.85 + b * 0.45;
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.9, 6), white);
      arm.rotation.z = Math.PI / 2;
      arm.rotation.y = b * (Math.PI / 3);
      arm.position.y = y;
      tree.add(arm);
      for (const side of [-1, 1]) {
        if (k >= PLOTS) break;
        const a = b * (Math.PI / 3);
        const x = Math.cos(a) * 0.35 * side;
        const z = -Math.sin(a) * 0.35 * side;
        const line = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.12, 3), lambert('#cfe3da'));
        line.position.set(x, y - 0.06, z);
        const frag = new THREE.Mesh(this.coralGeo[k], lambert(new THREE.Color(COLORS[k]).lerp(new THREE.Color('#e8e0cc'), 0.35)));
        frag.scale.setScalar(0.3);
        frag.rotation.x = Math.PI; // 거꾸로 매달려 자라요
        frag.position.set(x, y - 0.11, z);
        frag.userData.line = line;
        tree.add(line, frag);
        this.hanging.push(frag);
        k++;
      }
    }
    // 기둥·부표·가로대는 하나로 합쳐요 (매달린 조각과 줄은 따로 보였다 숨어요)
    bakeStatic(tree, [...this.hanging, ...this.hanging.map((h) => h.userData.line as THREE.Object3D)]);
    this.group.add(tree);
  }

  /** 둘레 빈자리 여섯 (바위를 피해 고리 모양으로) */
  private buildPlots() {
    const stone = lambert('#8a8f88');
    const spots: THREE.Vector3[] = [];
    for (let k = 0; k < 36 && spots.length < PLOTS; k++) {
      const a = (k / 12) * Math.PI * 2 + (k >= 12 ? 0.26 : 0);
      const r = k < 12 ? 1.7 : k < 24 ? 2.3 : 1.3;
      const x = NURSERY.x + Math.cos(a) * r;
      const z = NURSERY.z + Math.sin(a) * r;
      // 묘목장 둘레는 쓰레기 자리에서 빼 두었으니, 여기선 바위·구멍만 봐요
      if (!freeSpot(x, z, true)) continue;
      if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 1.0)) continue;
      spots.push(new THREE.Vector3(x, BED_Y + bedHeight(x, z), z));
    }
    spots.forEach((pos, i) => {
      const base = new THREE.Group();
      base.position.copy(pos);
      // 산호가 붙을 돌 조각 몇 개
      const R = rng(i + 101);
      for (let j = 0; j < 4; j++) {
        const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.06 + R() * 0.04, 0), stone);
        s.position.set((R() - 0.5) * 0.25, 0.02, (R() - 0.5) * 0.25);
        s.scale.y = 0.5;
        s.rotation.set(R() * 3, R() * 3, R() * 3);
        base.add(s);
      }
      // 이름표 말뚝
      const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 4), lambert('#e6e8e2'));
      stake.position.set(0.2, 0.15, -0.16);
      const tag = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.005), lambert('#f4f1e4'));
      tag.position.set(0.2, 0.28, -0.16);
      tag.rotation.y = 0.5;
      base.add(stake, tag);
      const coral = new THREE.Mesh(this.coralGeo[i], lambert(COLORS[i]));
      coral.position.set(0, 0.03, 0);
      coral.rotation.y = R() * Math.PI * 2;
      coral.visible = false;
      base.add(coral);
      this.group.add(base);
      this.plots.push({ pos, base, coral, fish: null, stage: 0, planted: false });
    });
  }

  /** 저장된 산호를 보고 자란 정도를 맞춰요. 지난번 본 것보다 자란 산호를 돌려줘요 */
  refresh(): Coral[] {
    const corals = save.corals ?? [];
    const grew: Coral[] = [];
    this.plots.forEach((p, i) => {
      const c = corals.find((x) => x.plot === i);
      p.planted = !!c;
      p.stage = c ? coralStage(c) : 0;
      p.coral.visible = p.planted;
      p.coral.scale.setScalar(SCALE[p.stage]);
      // 조각일 땐 빛이 바랜 색, 자라면서 제 색이 나요
      const m = p.coral.material as THREE.MeshLambertMaterial;
      const col = new THREE.Color(COLORS[i]).lerp(new THREE.Color('#e8e0cc'), [0.4, 0.2, 0.05, 0][p.stage]);
      m.color.copy(col);
      m.emissive.copy(col).multiplyScalar(0.2);
      this.setFish(p, p.stage >= GROWN);
      if (c && p.stage > (c.seen ?? 0)) grew.push(c);
    });
    this.placeFish();
    // 나무에는 아직 심지 않은 만큼만 조각이 남아요
    this.hanging.forEach((h, k) => {
      const left = k >= corals.length;
      h.visible = left;
      (h.userData.line as THREE.Mesh).visible = left;
    });
    return grew;
  }

  /** 다 자란 산호 둘레를 맴도는 작은 물고기 일곱 */
  private setFish(p: Plot, on: boolean) {
    if (on && !p.fish) {
      const geo = new THREE.SphereGeometry(0.035, 6, 4).scale(0.5, 0.9, 1.6);
      p.fish = new THREE.InstancedMesh(geo, lambert('#8ff0e2'), 7);
      p.fish.frustumCulled = false;
      p.base.add(p.fish);
    }
    if (p.fish) p.fish.visible = on;
  }

  show(on: boolean) {
    this.group.visible = on;
  }

  get count() {
    return this.plots.length;
  }

  update(dt: number) {
    if (!this.group.visible) return;
    this.time += dt;
    this.placeFish();
  }

  /** 다 자란 산호 둘레 물고기 자리 */
  private placeFish() {
    const t = this.time;
    for (const [i, p] of this.plots.entries()) {
      if (!p.fish?.visible) continue;
      for (let k = 0; k < 7; k++) {
        const a = t * (0.5 + (k % 3) * 0.12) + k * 0.9 + i;
        const r = 0.3 + (k % 4) * 0.06;
        this.dummy.position.set(Math.cos(a) * r, 0.35 + 0.15 * Math.sin(a * 0.7 + k), Math.sin(a) * r);
        // 도는 방향을 봐요
        this.dummy.rotation.set(0, -a, 0);
        this.dummy.updateMatrix();
        p.fish.setMatrixAt(k, this.dummy.matrix);
      }
      p.fish.instanceMatrix.needsUpdate = true;
    }
  }

  /** 손 닿는 빈자리나 심은 산호 (1.7m 안, 화면 가운데 25도 안) */
  target(camera: THREE.Camera): PlotTarget | null {
    if (!this.group.visible) return null;
    camera.getWorldDirection(this.camDir);
    let best: PlotTarget | null = null;
    let bestDot = Math.cos(THREE.MathUtils.degToRad(25));
    this.plots.forEach((p, i) => {
      const v = this.tmp.copy(p.pos).sub(camera.position);
      v.y += 0.1;
      const d = v.length();
      if (d > 1.7 || d < 0.05) return;
      const dot = v.divideScalar(d).dot(this.camDir);
      if (dot > bestDot) {
        bestDot = dot;
        best = { plot: i, kind: p.planted ? 'coral' : 'empty', stage: p.stage };
      }
    });
    return best;
  }

  /** 산호 나무 둘레에 왔는지 (처음 알려주려고) */
  near(pos: THREE.Vector3, r = 5) {
    return Math.hypot(pos.x - NURSERY.x, pos.z - NURSERY.z) < r && pos.y < -3;
  }
}
