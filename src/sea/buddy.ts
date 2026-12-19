import * as THREE from 'three';
import type { DiverBody } from './diver';
import { waterize } from './water';

/**
 * 버디 해솔. 지금은 간단한 도형으로 만든 마네킹이에요 (6단계에서 진짜 모델로 바꿔요).
 *
 * 모델은 서 있는 자세로 만들었어요: 머리가 +y, 얼굴이 +z.
 * 움직일 때는 "머리 방향"과 "얼굴 방향"만 정하면 몸 전체가 그쪽으로 돌아가요.
 *
 * mode
 * - surface: 수면에서 지켜봐요. 내가 물속이면 엎드려서 아래를, 수면이면 서서 나를 봐요
 * - meet: 올라오는 나를 마중하러 머리부터 내려가요
 * - escort: 내 옆에서 같이 올라가요
 * - rescue: 블랙아웃 난 나에게 빠르게 내려와요
 * - carry: 나를 붙잡고 같이 올라가요
 * - face: 수면에서 바로 앞에서 내 얼굴을 봐요 (구조 후)
 */
export type BuddyMode = 'surface' | 'meet' | 'escort' | 'rescue' | 'carry' | 'face';

const SUIT = 0x1d3550;
const STRIPE = 0x2ec4b6;
const FIN = 0xffc93c;
const UP = new THREE.Vector3(0, 1, 0);
/** 나와 나란히 있을 때 해솔이 있는 쪽 */
const SIDE = new THREE.Vector3(0.85, 0, 0.55).normalize();

export class Buddy {
  readonly group = new THREE.Group();
  readonly position = this.group.position;
  mode: BuddyMode = 'surface';
  private velocity = new THREE.Vector3();
  private anchor = new THREE.Vector3();
  private hasAnchor = false;
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private kickPhase = 0;
  private kick = 0;
  private okT = 0;
  private target = new THREE.Vector3();
  private headDir = new THREE.Vector3(0, 1, 0);
  private faceDir = new THREE.Vector3(0, 0, 1);
  private tmp = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();

  constructor() {
    const mat = (c: number) => waterize(new THREE.MeshLambertMaterial({ color: c }));
    const suit = mat(SUIT);
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };

    // 몸통과 줄무늬
    add(this.group, new THREE.CapsuleGeometry(0.16, 0.42, 6, 12), suit, 0, 0.15, 0);
    add(this.group, new THREE.BoxGeometry(0.06, 0.5, 0.02), mat(STRIPE), 0, 0.17, 0.155);

    // 머리, 마스크, 스노클
    add(this.group, new THREE.SphereGeometry(0.11, 16, 12), suit, 0, 0.6, 0);
    add(this.group, new THREE.BoxGeometry(0.17, 0.075, 0.06), mat(0x111418), 0, 0.62, 0.09);
    add(this.group, new THREE.BoxGeometry(0.14, 0.05, 0.01), new THREE.MeshBasicMaterial({ color: 0x9fe3f0 }), 0, 0.62, 0.122);
    add(this.group, new THREE.CylinderGeometry(0.012, 0.012, 0.32, 6), mat(STRIPE), -0.12, 0.72, 0.02);

    // 팔 (어깨를 축으로 돌아가요)
    for (const [arm, x] of [[this.armL, -0.21], [this.armR, 0.21]] as const) {
      arm.position.set(x, 0.42, 0);
      add(arm, new THREE.CylinderGeometry(0.045, 0.04, 0.55, 8), suit, 0, -0.27, 0);
      add(arm, new THREE.SphereGeometry(0.05, 8, 6), mat(0x16202b), 0, -0.57, 0);
      this.group.add(arm);
    }
    // 다리와 긴 핀 (엉덩이를 축으로 차요)
    for (const [leg, x] of [[this.legL, -0.09], [this.legR, 0.09]] as const) {
      leg.position.set(x, -0.18, 0);
      add(leg, new THREE.CylinderGeometry(0.065, 0.05, 0.8, 8), suit, 0, -0.4, 0);
      const fin = add(leg, new THREE.BoxGeometry(0.19, 0.62, 0.02), mat(FIN), 0, -1.08, 0.03);
      fin.rotation.x = 0.12;
      this.group.add(leg);
    }

    this.group.visible = false;
  }

  /** OK 사인 (오른팔을 머리 위로) */
  ok() {
    this.okT = 2.2;
  }

  /** 처음 나타나는 자리: 내가 보는 쪽 조금 앞 오른쪽 */
  appear(diver: DiverBody) {
    const f = diver.facing(this.tmp.clone());
    f.y = 0;
    f.normalize();
    const right = new THREE.Vector3(-f.z, 0, f.x);
    this.anchor.copy(diver.position).addScaledVector(f, 1.7).addScaledVector(right, 0.7);
    this.anchor.y = 0;
    this.hasAnchor = true;
    this.position.copy(this.anchor).setY(-0.55);
    this.group.visible = true;
    this.mode = 'surface';
  }

  /** 수면 프로토콜을 볼 수 있게 내가 보는 쪽 앞으로 와요 */
  comeInFront(diver: DiverBody) {
    const f = diver.facing(new THREE.Vector3()).setY(0);
    if (f.lengthSq() < 1e-4) f.set(0, 0, -1);
    this.anchor.copy(diver.position).addScaledVector(f.normalize(), 1.5);
    this.anchor.y = 0;
    this.hasAnchor = true;
    this.mode = 'surface';
  }

  get distanceToDiver() {
    return this.position.distanceTo(this.target);
  }

  update(dt: number, time: number, diver: DiverBody) {
    if (!this.group.visible) return;
    const d = diver.position;
    const diverUnder = d.y < -0.2;
    let speed = 1.2;

    switch (this.mode) {
      case 'surface': {
        if (!diverUnder) {
          // 내가 수면에 있으면 1.5m 거리까지 다가와 서서 나를 봐요
          const away = this.tmp.copy(this.position).sub(d).setY(0);
          if (away.length() > 2.2 || away.length() < 1.1 || !this.hasAnchor) {
            if (away.lengthSq() < 0.01) away.copy(SIDE);
            this.anchor.copy(d).addScaledVector(away.normalize(), 1.5);
            this.anchor.y = 0;
            this.hasAnchor = true;
          }
          this.target.copy(this.anchor).setY(-0.55);
          this.headDir.set(0, 1, 0);
          this.faceDir.copy(d).sub(this.position).setY(0);
          speed = 0.8;
        } else {
          // 내가 물속이면 엎드려서 나를 내려다봐요 (머리는 나 쪽, 얼굴은 아래)
          this.target.copy(this.anchor).setY(-0.15);
          this.headDir.copy(d).sub(this.position).setY(0);
          if (this.headDir.lengthSq() < 0.01) this.headDir.set(1, 0, 0);
          this.faceDir.copy(d).sub(this.position);
          speed = 0.6;
        }
        break;
      }
      case 'meet': {
        // 내 옆 조금 아래를 향해 머리부터 내려가요
        this.target.copy(d).addScaledVector(SIDE, 1.1).add(this.tmp.set(0, -0.4, 0));
        this.headDir.copy(this.target).sub(this.position);
        this.faceDir.copy(d).sub(this.position);
        speed = 1.6;
        if (this.position.distanceTo(this.target) < 1.0) this.mode = 'escort';
        break;
      }
      case 'escort': {
        this.target.copy(d).addScaledVector(SIDE, 1.1);
        this.headDir.set(0, 1, 0);
        this.faceDir.copy(d).sub(this.position).setY(0);
        speed = 2.2;
        if (!diverUnder) {
          this.anchor.copy(this.position).setY(0);
          this.mode = 'surface';
        }
        break;
      }
      case 'rescue': {
        this.target.copy(d).addScaledVector(SIDE, 0.6);
        this.headDir.copy(this.target).sub(this.position);
        this.faceDir.copy(d).sub(this.position);
        speed = 2.6;
        break;
      }
      case 'carry': {
        // 뒤에서 나를 안고 같이 올라가요
        this.target.copy(d).addScaledVector(SIDE, 0.45).add(this.tmp.set(0, -0.3, 0));
        this.headDir.set(0, 1, 0);
        this.faceDir.copy(d).sub(this.position).setY(0);
        speed = 3;
        break;
      }
      case 'face': {
        const f = diver.facing(this.tmp.clone()).setY(0).normalize();
        this.target.copy(d).addScaledVector(f, 0.85).setY(-0.5);
        this.headDir.set(0, 1, 0);
        this.faceDir.copy(d).sub(this.position).setY(0);
        speed = 3;
        break;
      }
    }

    // 목표로 부드럽게 움직여요
    const to = this.tmp.copy(this.target).sub(this.position);
    const dist = to.length();
    const want = dist > 0.001 ? to.multiplyScalar(Math.min(speed, dist * 1.6) / dist) : to.set(0, 0, 0);
    this.velocity.lerp(want, Math.min(1, dt * 2.2));
    this.position.addScaledVector(this.velocity, dt);
    if (this.position.y > -0.1 && this.mode !== 'surface' && this.mode !== 'face') this.position.y = -0.1;

    // 방향: 머리와 얼굴 방향으로 몸을 돌려요
    const up = this.headDir.lengthSq() > 1e-4 ? this.headDir.normalize() : UP;
    const face = this.faceDir.addScaledVector(up, -this.faceDir.dot(up));
    if (face.lengthSq() < 1e-4) face.set(0, 0, 1).addScaledVector(up, -up.z);
    face.normalize();
    const right = new THREE.Vector3().crossVectors(up, face);
    this.m.makeBasis(right, up, face);
    this.q.setFromRotationMatrix(this.m);
    this.group.quaternion.slerp(this.q, Math.min(1, dt * 2.5));

    // 핀킥과 팔
    const moving = this.velocity.length();
    this.kick += ((moving > 0.25 ? 1 : 0.25) - this.kick) * Math.min(1, dt * 3);
    this.kickPhase += dt * (2 + 4 * this.kick);
    const k = Math.sin(this.kickPhase) * 0.35 * this.kick;
    this.legL.rotation.x = k;
    this.legR.rotation.x = -k;

    this.okT = Math.max(0, this.okT - dt);
    const scull = Math.sin(time * 1.3) * 0.25;
    let lx = -0.15 + scull * 0.5;
    let lz = -0.25;
    let rx = -0.15 - scull * 0.5;
    let rz = 0.25;
    if (this.mode === 'meet' || this.mode === 'escort' || this.mode === 'rescue') {
      // 유선형: 팔을 몸에 붙여요
      lx = rx = 0;
      lz = -0.05;
      rz = 0.05;
    }
    if (this.mode === 'carry') {
      // 두 팔로 나를 감싸요
      lx = rx = -1.4;
      lz = 0.3;
      rz = -0.3;
    }
    if (this.okT > 0) {
      // 오른팔을 머리 위로 들어 OK
      rx = 0;
      rz = 2.7;
    }
    const s = Math.min(1, dt * 5);
    this.armL.rotation.x += (lx - this.armL.rotation.x) * s;
    this.armL.rotation.z += (lz - this.armL.rotation.z) * s;
    this.armR.rotation.x += (rx - this.armR.rotation.x) * s;
    this.armR.rotation.z += (rz - this.armR.rotation.z) * s;
  }
}
