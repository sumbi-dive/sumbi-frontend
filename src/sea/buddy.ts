import * as THREE from 'three';
import type { DiverBody } from './diver';
import { HUMAN_SCALE, Rig, eyeCenter, loadHuman, wearGloves } from './human';
import { SUIT } from '../seas';
import { waterize } from './water';

/**
 * 버디 해솔. 사람 모델(Quaternius, CC0)에 웻슈트 색을 입히고 마스크·스노클·긴 핀을 달았어요.
 * 동작은 뼈를 코드로 직접 돌려요 (핀킥, 손 젓기, OK 사인, 구조할 때 안기).
 *
 * 몸 기준: 머리가 +y, 얼굴이 +z, 왼쪽이 +x.
 * 움직일 때는 "머리 방향"과 "얼굴 방향"만 정하면 몸 전체가 그쪽으로 돌아가요.
 *
 * mode
 * - surface: 수면에서 지켜봐요. 내가 물속이면 엎드려서 아래를, 수면이면 서서 나를 봐요
 * - meet: 올라오는 나를 마중하러 머리부터 내려가요
 * - escort: 내 옆에서 같이 올라가요
 * - rescue: 블랙아웃 난 나에게 빠르게 내려와요
 * - carry: 나를 붙잡고 같이 올라가요
 * - face: 수면에서 바로 앞에서 내 얼굴을 봐요 (구조 후)
 * - follow: 펀다이빙. 내 오른쪽 앞에서 같이 헤엄쳐요
 */
export type BuddyMode = 'surface' | 'meet' | 'escort' | 'rescue' | 'carry' | 'face' | 'follow' | 'puppet';

/** 생김새: 해솔(기본) 또는 해녀 삼촌 (검은 고무옷, 둥근 수경, 짧은 핀) */
export type BuddyLook = 'haesol' | 'haenyeo';

/** puppet: 바깥(해녀 삼촌 물질)에서 가는 곳과 몸 방향을 정해 줘요 */
export interface BuddySteer {
  target: THREE.Vector3;
  head: THREE.Vector3;
  face: THREE.Vector3;
  speed: number;
  /** rest 편히, stream 팔을 몸에 붙여 유선형, reach 앞으로 뻗어 따기 */
  arms: 'rest' | 'stream' | 'reach';
  /** 수면에 떠 있어도 돼요 */
  surface: boolean;
}

const FIN = 0xffc93c;
const STRIPE = 0x2ec4b6;
const UP = new THREE.Vector3(0, 1, 0);
/** 나와 나란히 있을 때 해솔이 있는 쪽 */
const SIDE = new THREE.Vector3(0.85, 0, 0.55).normalize();
/** 모델의 엉덩이 높이 (원본 단위) */
const HIPS_Y = 264.6;

export class Buddy {
  readonly group = new THREE.Group();
  readonly position = this.group.position;
  mode: BuddyMode = 'surface';
  private velocity = new THREE.Vector3();
  private anchor = new THREE.Vector3();
  private hasAnchor = false;
  private rig: Rig | null = null;
  /** 어깨에서 손까지 (몸 기준, 부드럽게 바뀌어요) */
  private handL = new THREE.Vector3(0.12, -0.38, 0.22);
  private handR = new THREE.Vector3(-0.12, -0.38, 0.22);
  private kickPhase = 0;
  private kick = 0;
  private okT = 0;
  private target = new THREE.Vector3();
  private headDir = new THREE.Vector3(0, 1, 0);
  private faceDir = new THREE.Vector3(0, 0, 1);
  private tmp = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();

  readonly steer: BuddySteer = {
    target: new THREE.Vector3(),
    head: new THREE.Vector3(0, 1, 0),
    face: new THREE.Vector3(0, 0, 1),
    speed: 1,
    arms: 'rest',
    surface: true,
  };

  constructor(private look: BuddyLook = 'haesol') {
    this.group.visible = false;
    loadHuman().then((model) => this.setModel(model));
  }

  /** 해녀 삼촌: 웻슈트 색을 검은 고무옷으로 (살색과 눈은 그대로) */
  private dressHaenyeo(rig: Rig) {
    const geo = rig.mesh.geometry.clone();
    const c = geo.attributes.color;
    for (let i = 0; i < c.count; i++) {
      const r = c.getX(i);
      const g = c.getY(i);
      const b = c.getZ(i);
      const skin = r > 0.45 && r > b + 0.12 && g > b;
      const dark = r < 0.06 && g < 0.06 && b < 0.06;
      if (!skin && !dark) c.setXYZ(i, 0.16, 0.16, 0.2);
    }
    c.needsUpdate = true;
    rig.mesh.geometry = geo;
  }

  /** 모델이 불러와지면 장비를 달고 몸에 붙여요 */
  private setModel(model: THREE.Object3D) {
    model.scale.setScalar(HUMAN_SCALE);
    model.updateMatrixWorld(true);
    const rig = new Rig(model);
    const mat = (c: number) => waterize(new THREE.MeshLambertMaterial({ color: c }));
    const haenyeo = this.look === 'haenyeo';
    if (haenyeo) this.dressHaenyeo(rig);
    if (SUIT.gloves) wearGloves(rig.mesh);
    const place = (obj: THREE.Object3D, at: THREE.Vector3, fwd: THREE.Vector3, bone: string) => {
      const z = fwd.clone().normalize();
      const x = new THREE.Vector3(1, 0, 0).addScaledVector(z, -z.x).normalize();
      const y = new THREE.Vector3().crossVectors(z, x);
      obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
      obj.position.copy(at);
      model.add(obj);
      obj.updateMatrixWorld(true);
      // 모델 안에서는 크기가 줄어 있어서 붙이기 전에 월드 크기를 맞춰요
      obj.scale.setScalar(1 / HUMAN_SCALE);
      rig.bone(bone).attach(obj);
    };

    // 긴 핀: 발끝 방향으로 길게
    for (const side of ['Left', 'Right']) {
      const foot = rig.pos(`${side}Foot`);
      const toe = rig.pos(`${side}ToeBase`).sub(foot);
      const fin = new THREE.Group();
      // 해녀는 짧고 검은 오리발
      const blade = haenyeo
        ? new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.014, 0.36).translate(0, 0, 0.24), mat(0x1a1a1a))
        : new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.012, 0.72).translate(0, 0, 0.42), mat(FIN));
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.2).translate(0, 0, 0.08), mat(0x1b2633));
      fin.add(blade, pocket);
      place(fin, foot.clone().applyMatrix4(model.matrixWorld.clone().invert()), toe, `${side}Foot`);
    }

    // 마스크와 스노클: 눈 위치를 찾아 그 앞에 달아요
    const eye = eyeCenter(rig.mesh);
    const headPos = rig.pos('Head');
    const fwd = eye.clone().sub(headPos).setY(0).normalize();
    const mask = new THREE.Group();
    if (haenyeo) {
      // 둥근 왕눈 수경 하나, 스노클 없이. 머리는 고무옷 모자로 덮어요
      mask.add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 20).rotateX(Math.PI / 2), mat(0x111418)));
      mask.add(new THREE.Mesh(new THREE.CircleGeometry(0.058, 20).translate(0, 0, 0.026), new THREE.MeshBasicMaterial({ color: 0xbfe8ee })));
      const hood = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62).translate(0, 0.0, -0.09), mat(0x121214));
      mask.add(hood);
    } else {
      mask.add(new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.075, 0.05), mat(0x111418)));
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.01).translate(0, 0, 0.026), new THREE.MeshBasicMaterial({ color: 0x9fe3f0 }));
      mask.add(lens);
      const snorkel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 6).translate(0.1, 0.12, -0.04), mat(STRIPE));
      mask.add(snorkel);
    }
    const local = model.matrixWorld.clone().invert();
    place(mask, eye.clone().addScaledVector(fwd, 0.02).applyMatrix4(local), fwd, 'Head');

    // 엉덩이가 몸 기준 원점 근처에 오게
    model.position.y = -HIPS_Y * HUMAN_SCALE - 0.05;
    this.group.add(model);
    this.rig = rig;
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
      case 'follow': {
        // 내가 보는 쪽 기준 앞 2.6m, 오른쪽 1m, 조금 아래. 세로 화면에서도 보이는 곳에서 같이 헤엄쳐요
        const f = diver.facing(this.tmp.clone()).setY(0);
        if (f.lengthSq() < 1e-4) f.set(0, 0, -1);
        f.normalize();
        const right = new THREE.Vector3(-f.z, 0, f.x);
        this.target.copy(d).addScaledVector(right, 1.0).addScaledVector(f, 2.6).add(this.tmp.set(0, -0.5, 0));
        if (this.target.y > -0.6) this.target.y = -0.6;
        // 움직이면 몸을 눕혀 가는 쪽으로, 멈추면 나를 보며 떠 있어요
        if (this.velocity.length() > 0.3) {
          this.headDir.copy(this.velocity);
          this.faceDir.set(0, -1, 0);
        } else {
          this.headDir.set(0, 1, 0);
          this.faceDir.copy(d).sub(this.position).setY(0);
        }
        speed = 2.4;
        break;
      }
      case 'puppet': {
        const st = this.steer;
        this.target.copy(st.target);
        this.headDir.copy(st.head);
        this.faceDir.copy(st.face);
        speed = st.speed;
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
    const floats = this.mode === 'surface' || this.mode === 'face' || (this.mode === 'puppet' && this.steer.surface);
    if (this.position.y > -0.1 && !floats) this.position.y = -0.1;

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
    this.okT = Math.max(0, this.okT - dt);
    this.pose(dt, time);
  }

  /** 뼈를 돌려 자세를 잡아요 (매 프레임 처음 자세에서 새로) */
  private pose(dt: number, time: number) {
    const rig = this.rig;
    if (!rig) return;
    rig.reset();
    this.group.updateMatrixWorld(true);
    const bq = this.group.getWorldQuaternion(new THREE.Quaternion());
    const W = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(bq);

    // 몸통을 곧게
    const curUp = rig.pos('Spine').sub(rig.pos('Hips'));
    const curLeft = rig.pos('LeftUpLeg').sub(rig.pos('RightUpLeg'));
    rig.orient('Hips', curUp, curLeft, W(0, 1, 0), W(1, 0, 0));
    rig.aim('Spine', 'Spine1', W(0, 1, 0.02));
    rig.aim('Spine1', 'Spine2', W(0, 1, 0.04));
    rig.aim('Spine2', 'Neck', W(0, 1, 0.06));
    rig.aim('Neck', 'Head', W(0, 1, 0.1));
    rig.aim('Head', 'HeadTop_End', W(0, 1, -0.05));

    // 다리: 무릎을 거의 펴고 엉덩이부터 차요 (프리다이빙 핀킥)
    const k = Math.sin(this.kickPhase) * 0.42 * this.kick;
    const bend = Math.cos(this.kickPhase) * 0.14 * this.kick;
    for (const [side, sx, sign] of [['Left', 1, 1], ['Right', -1, -1]] as const) {
      const kk = k * sign;
      rig.aim(`${side}UpLeg`, `${side}Leg`, W(sx * 0.07, -1, kk));
      rig.aim(`${side}Leg`, `${side}Foot`, W(sx * 0.04, -1, kk * 0.8 - Math.abs(bend) - 0.04));
      // 발끝을 쭉 펴서 핀이 다리와 한 줄이 되게
      rig.aim(`${side}Foot`, `${side}ToeBase`, W(sx * 0.02, -1, kk * 0.6 - 0.12));
    }

    // 팔: 손 위치를 정하면 팔꿈치는 알아서 굽어요
    const sway = Math.sin(time * 1.3) * 0.08;
    let l = new THREE.Vector3(0.12 + sway, -0.38, 0.22);
    let r = new THREE.Vector3(-0.12 - sway, -0.38, 0.22);
    let poleR = new THREE.Vector3(-1, -0.3, -0.6);
    if (this.mode === 'meet' || this.mode === 'escort' || this.mode === 'rescue' || (this.mode === 'follow' && this.kick > 0.6)) {
      // 유선형: 팔을 몸 옆에 붙여요
      l = new THREE.Vector3(0.05, -0.56, -0.02);
      r = new THREE.Vector3(-0.05, -0.56, -0.02);
    }
    if (this.mode === 'puppet' && this.steer.arms === 'stream') {
      l = new THREE.Vector3(0.05, -0.56, -0.02);
      r = new THREE.Vector3(-0.05, -0.56, -0.02);
    }
    if (this.mode === 'puppet' && this.steer.arms === 'reach') {
      // 두 손을 앞으로 뻗어 바위에서 따요 (번갈아 조금씩)
      const w = Math.sin(time * 3) * 0.06;
      l = new THREE.Vector3(0.1, -0.1 + w, 0.5);
      r = new THREE.Vector3(-0.1, -0.1 - w, 0.5);
    }
    if (this.mode === 'carry') {
      // 두 팔로 나를 감싸요
      l = new THREE.Vector3(-0.12, -0.12, 0.45);
      r = new THREE.Vector3(0.12, -0.12, 0.45);
    }
    if (this.okT > 0) {
      // 오른손을 머리 위에 얹어 큰 OK (수면에서 쓰는 신호)
      r = new THREE.Vector3(0.14, 0.4, 0.04);
      poleR = new THREE.Vector3(-1, 0.6, 0);
    }
    const s = Math.min(1, dt * 5);
    this.handL.lerp(l, s);
    this.handR.lerp(r, s);
    const shL = rig.pos('LeftArm');
    const shR = rig.pos('RightArm');
    rig.ik('LeftArm', 'LeftForeArm', 'LeftHand', shL.clone().add(W(this.handL.x, this.handL.y, this.handL.z)), shL.clone().add(W(1, -0.3, -0.6)));
    rig.ik('RightArm', 'RightForeArm', 'RightHand', shR.clone().add(W(this.handR.x, this.handR.y, this.handR.z)), shR.clone().add(W(poleR.x, poleR.y, poleR.z)));
    // 손목은 팔과 한 줄로
    for (const side of ['Left', 'Right']) {
      rig.aim(`${side}Hand`, `${side}HandIndex1`, rig.pos(`${side}Hand`).sub(rig.pos(`${side}ForeArm`)));
    }
  }
}
