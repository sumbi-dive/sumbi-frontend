import * as THREE from 'three';
import { QUALITY } from '../quality';

/**
 * 비: 물 밖에서는 내리는 빗줄기와 수면에 퍼지는 작은 물결,
 * 물속에서 올려다보면 수면이 빗방울로 반짝여요 (그건 atmosphere.ts의 수면 셰이더가 해요).
 * 늘 내 둘레에만 만들어서 가벼워요
 */
const BOX = 11;
const TOP = 9;
const FALL = 8;
const LEN = 0.75;
/** 바람에 비스듬히 */
const SLANT = new THREE.Vector3(0.18, 0, 0.08);

export class Rain {
  readonly group = new THREE.Group();
  private streaks: THREE.LineSegments;
  private pos: Float32Array;
  private drops: { x: number; y: number; z: number }[] = [];
  private rings: THREE.InstancedMesh;
  private ringAge: Float32Array;
  private ringAt: THREE.Vector3[] = [];
  private nextRing = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  private s = new THREE.Vector3();

  constructor(private amount: number) {
    const n = Math.round((QUALITY.mode === 'high' ? 900 : 450) * amount);
    this.pos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) this.drops.push({ x: (Math.random() - 0.5) * BOX * 2, y: Math.random() * TOP, z: (Math.random() - 0.5) * BOX * 2 });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.streaks = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xf4f8fa, transparent: true, opacity: 0.6, depthWrite: false, fog: false }));
    this.streaks.frustumCulled = false;

    const ringCount = 48;
    this.rings = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.8, 1, 20),
      new THREE.MeshBasicMaterial({ color: 0xe8eef2, transparent: true, opacity: 0.28, depthWrite: false, fog: false }),
      ringCount,
    );
    this.rings.frustumCulled = false;
    this.ringAge = new Float32Array(ringCount).fill(1);
    for (let i = 0; i < ringCount; i++) this.ringAt.push(new THREE.Vector3());
    this.group.add(this.streaks, this.rings);
  }

  update(dt: number, camera: THREE.Camera) {
    const c = camera.position;
    // 물속에선 빗줄기가 안 보여요
    this.group.visible = c.y > 0;
    if (!this.group.visible) return;
    const p = this.pos;
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      d.y -= FALL * dt;
      d.x += SLANT.x * FALL * dt;
      d.z += SLANT.z * FALL * dt;
      if (d.y < 0) {
        d.y += TOP;
        d.x = c.x + (Math.random() - 0.5) * BOX * 2;
        d.z = c.z + (Math.random() - 0.5) * BOX * 2;
      }
      // 내 둘레에서 멀어지면 반대편으로 옮겨요
      if (d.x - c.x > BOX) d.x -= BOX * 2;
      if (d.x - c.x < -BOX) d.x += BOX * 2;
      if (d.z - c.z > BOX) d.z -= BOX * 2;
      if (d.z - c.z < -BOX) d.z += BOX * 2;
      const k = i * 6;
      p[k] = d.x;
      p[k + 1] = d.y;
      p[k + 2] = d.z;
      p[k + 3] = d.x - SLANT.x * LEN;
      p[k + 4] = d.y + LEN;
      p[k + 5] = d.z - SLANT.z * LEN;
    }
    this.streaks.geometry.attributes.position.needsUpdate = true;

    // 수면 물결: 가까운 곳에 빗방울이 떨어질 때마다 작은 고리가 퍼져요
    this.nextRing -= dt;
    while (this.nextRing < 0) {
      this.nextRing += 0.025 / this.amount;
      const i = this.ringAge.indexOf(Math.max(...this.ringAge));
      this.ringAge[i] = 0;
      const a = Math.random() * Math.PI * 2;
      const r = 0.6 + Math.sqrt(Math.random()) * 5;
      this.ringAt[i].set(c.x + Math.cos(a) * r, 0.02, c.z + Math.sin(a) * r);
    }
    for (let i = 0; i < this.ringAge.length; i++) {
      this.ringAge[i] = Math.min(1, this.ringAge[i] + dt / 0.6);
      const age = this.ringAge[i];
      const size = age >= 1 ? 0 : 0.03 + age * 0.22;
      this.m.compose(this.ringAt[i], this.q, this.s.set(size, size, size));
      this.rings.setMatrixAt(i, this.m);
    }
    this.rings.instanceMatrix.needsUpdate = true;
  }
}
