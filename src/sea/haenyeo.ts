import * as THREE from 'three';
import type { DiverBody } from './diver';
import { waterize } from './water';

const MAX_ITEMS = 40;
const ITEM_COLOR: Record<string, THREE.ColorRepresentation> = { urchin: 0x3b2a48, sora: 0x7a6448 };

/**
 * 물질 도구: 수면에 띄우는 주황 테왁과, 아래에 매단 그물 자루 망사리.
 * 숨을 고를 때는 테왁이 내 앞으로 와요. 들어가 있는 동안엔 그 자리에 떠 있어요.
 * 딴 성게·소라가 망사리에 하나씩 쌓여요
 */
export class Tewak {
  readonly group = new THREE.Group();
  private items: THREE.InstancedMesh;
  private count = 0;
  private m = new THREE.Matrix4();
  private want = new THREE.Vector3();

  constructor() {
    const g = this.group;
    const lambert = (color: THREE.ColorRepresentation) => waterize(new THREE.MeshLambertMaterial({ color }));
    // 테왁: 납작한 주황 공에 검은 띠
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.24, 20, 14), lambert(0xff6f1e));
    ball.scale.y = 0.72;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.018, 6, 24).rotateX(Math.PI / 2), lambert(0x222222));
    // 망사리: 테왁 아래로 늘어진 그물 자루
    const net = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.08, 0.75, 12, 5, true),
      new THREE.MeshBasicMaterial({ color: 0x2f3d2c, wireframe: true, transparent: true, opacity: 0.75 }),
    );
    net.position.y = -0.5;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.012, 6, 20).rotateX(Math.PI / 2), lambert(0x4a3a28));
    ring.position.y = -0.12;
    g.add(ball, band, net, ring);

    this.items = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.055, 0), lambert(0xffffff), MAX_ITEMS);
    this.items.count = 0;
    this.items.frustumCulled = false;
    g.add(this.items);
    g.visible = false;
  }

  /** 물질을 시작할 때: 내 앞 수면에 띄워요 */
  show(body: DiverBody) {
    this.group.visible = true;
    this.count = 0;
    this.items.count = 0;
    this.front(body, this.group.position);
  }

  hide() {
    this.group.visible = false;
  }

  /** 딴 것 하나를 망사리 바닥부터 쌓아요 */
  add(id: string) {
    if (this.count >= MAX_ITEMS) return;
    const i = this.count++;
    const layer = Math.floor(i / 6);
    const a = i * 2.3;
    const r = 0.04 + Math.min(0.06, layer * 0.01);
    this.m.makeRotationY(a).setPosition(Math.cos(a) * r, -0.82 + layer * 0.07, Math.sin(a) * r);
    this.items.setMatrixAt(i, this.m);
    this.items.setColorAt(i, new THREE.Color(ITEM_COLOR[id] ?? 0x888888));
    this.items.count = this.count;
    this.items.instanceMatrix.needsUpdate = true;
    if (this.items.instanceColor) this.items.instanceColor.needsUpdate = true;
  }

  /** 수면에 떠 있으면(atSurface) 테왁이 천천히 내 앞으로 와요 */
  update(dt: number, time: number, body: DiverBody, atSurface: boolean) {
    if (!this.group.visible) return;
    const p = this.group.position;
    if (atSurface) {
      this.front(body, this.want);
      p.x += (this.want.x - p.x) * Math.min(1, dt * 1.5);
      p.z += (this.want.z - p.z) * Math.min(1, dt * 1.5);
    }
    // 물결 따라 살짝 오르내리고 기울어요
    p.y = 0.04 + Math.sin(time * 1.3) * 0.03;
    this.group.rotation.z = Math.sin(time * 0.9) * 0.08;
    this.group.rotation.x = Math.sin(time * 1.1 + 1) * 0.06;
  }

  private front(body: DiverBody, out: THREE.Vector3) {
    const f = body.facing(new THREE.Vector3()).setY(0).normalize();
    // 앞으로 1.4m, 오른쪽으로 0.6m: 숨 고르는 원을 가리지 않게
    return out.set(body.position.x + f.x * 1.4 - f.z * 0.6, 0, body.position.z + f.z * 1.4 + f.x * 0.6);
  }
}
