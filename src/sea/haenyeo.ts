import * as THREE from 'three';
import { Buddy } from './buddy';
import type { DiverBody } from './diver';
import { ROCKS } from './reef';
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

  /** 이 자리에 띄워 둬요 (삼촌 테왁) */
  placeAt(x: number, z: number) {
    this.group.visible = true;
    this.group.position.set(x, 0, z);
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

type SamchonState = 'rest' | 'down' | 'pick' | 'up';

/**
 * 해녀 삼촌: 내 옆에서 자기 물질을 해요.
 * 테왁 옆에서 쉬다가 → 머리부터 내려가 → 바위 위에서 손을 뻗어 따고 → 올라와 '호오이' 숨비소리.
 * 제주에선 나이 많은 어른을 남녀 없이 '삼촌'이라고 불러요
 */
export class Samchon {
  readonly person = new Buddy('haenyeo');
  readonly tewak = new Tewak();
  readonly group = new THREE.Group();
  /** 올라와 숨비소리를 낼 때 (나와의 거리) */
  onSumbi?: (distance: number) => void;
  private state: SamchonState = 'rest';
  private t = 0;
  private wait = 6;
  private spot = new THREE.Vector3();
  private rock = new THREE.Vector3();
  private tops: THREE.Vector3[] = [];
  private picked = 0;

  constructor() {
    this.group.add(this.person.group, this.tewak.group);
    // 따러 갈 바위 꼭대기들
    for (const r of ROCKS) {
      const box = new THREE.Box3().setFromObject(r);
      const c = box.getCenter(new THREE.Vector3());
      this.tops.push(new THREE.Vector3(c.x, box.max.y, c.z));
    }
    this.group.visible = false;
  }

  /** 물질 시작: 내 오른쪽 4m쯤에 테왁을 띄우고 그 옆에서 쉬어요 */
  start(diver: DiverBody) {
    const f = diver.facing(new THREE.Vector3()).setY(0).normalize();
    const x = diver.position.x + f.x * 1.5 - f.z * 4;
    const z = diver.position.z + f.z * 1.5 + f.x * 4;
    this.tewak.show(diver);
    this.tewak.placeAt(x, z);
    this.person.appear(diver);
    this.person.position.set(x + 0.5, -0.55, z);
    this.person.mode = 'puppet';
    this.group.visible = true;
    this.enter('rest', 4);
  }

  stop() {
    this.group.visible = false;
    this.person.group.visible = false;
  }

  get visible() {
    return this.group.visible;
  }

  private enter(s: SamchonState, wait: number) {
    this.state = s;
    this.t = 0;
    this.wait = wait;
  }

  update(dt: number, time: number, diver: DiverBody) {
    if (!this.group.visible) return;
    this.t += dt;
    const p = this.person.position;
    const st = this.person.steer;
    const home = this.tewak.group.position;
    switch (this.state) {
      case 'rest': {
        // 테왁을 잡고 서서 숨 고르기. 얼굴은 나를 봐요
        st.target.set(home.x + 0.45, -0.55, home.z);
        st.head.set(0, 1, 0);
        st.face.copy(diver.position).sub(p).setY(0);
        st.speed = 0.8;
        st.arms = 'rest';
        st.surface = true;
        if (this.t > this.wait) {
          // 테왁에서 8m 안의 바위 하나를 골라요
          const near = this.tops.filter((v) => Math.hypot(v.x - home.x, v.z - home.z) < 8);
          const pick = near.length ? near[Math.floor(Math.random() * near.length)] : this.tops[0];
          this.rock.copy(pick);
          const side = new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
          this.spot.copy(pick).addScaledVector(side, 0.6).add(new THREE.Vector3(0, 0.55, 0));
          this.enter('down', 0);
        }
        break;
      }
      case 'down': {
        // 머리부터 곧게 내려가요
        st.target.copy(this.spot);
        st.head.copy(this.spot).sub(p);
        st.face.set(0, -1, 0);
        st.speed = 1.1;
        st.arms = 'stream';
        st.surface = false;
        if (p.distanceTo(this.spot) < 0.5 || this.t > 25) this.enter('pick', 7 + Math.random() * 4);
        break;
      }
      case 'pick': {
        // 바위에 엎드려 손을 뻗어 따요
        st.target.copy(this.spot);
        st.head.copy(this.rock).sub(p).setY(0);
        if (st.head.lengthSq() < 1e-4) st.head.set(1, 0, 0);
        st.face.set(0, -1, 0);
        st.speed = 0.4;
        st.arms = 'reach';
        if (this.t > (this.picked + 1) * 2.8) {
          this.picked++;
          this.tewak.add(Math.random() < 0.5 ? 'urchin' : 'sora');
        }
        if (this.t > this.wait) {
          this.picked = 0;
          this.enter('up', 0);
        }
        break;
      }
      case 'up': {
        // 테왁 쪽으로 올라가요
        st.target.set(home.x + 0.45, -0.3, home.z);
        st.head.set(home.x - p.x, 3, home.z - p.z);
        st.face.copy(diver.position).sub(p).setY(0);
        st.speed = 1.0;
        st.arms = 'stream';
        st.surface = true;
        if (p.y > -0.7) {
          this.onSumbi?.(p.distanceTo(diver.position));
          this.enter('rest', 12 + Math.random() * 8);
        }
        break;
      }
    }
    this.person.update(dt, time, diver);
    this.tewak.update(dt, time, diver, false);
  }
}
