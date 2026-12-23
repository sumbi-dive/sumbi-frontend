import * as THREE from 'three';
import { HUMAN_SCALE, Rig, eyeCenter, loadHuman, wearGloves } from './human';
import { SUIT } from '../seas';
import { waterize } from './water';

/**
 * 1인칭으로 보이는 내 팔. 해솔과 같은 사람 모델에서 팔만 남겨 카메라에 붙였어요.
 * 손 위치(카메라 기준)를 정하면 팔꿈치는 알아서 굽어요.
 *
 * 동작
 * - 가만히: 물속에서 천천히 손을 저어요
 * - 핀킥: 손을 몸 쪽으로 붙여 화면 아래로 내려가요 (유선형)
 * - 이퀄라이징: 오른손이 코로 올라와요
 * - 손목 보기: 왼손을 들어 다이빙 컴퓨터를 봐요
 * - OK 사인 / 마스크 벗기: 수면 프로토콜
 */

export interface HandsState {
  under: boolean;
  kicking: number;
  equalizing: boolean;
  wrist: boolean;
  ok: boolean;
  mask: boolean;
  /** 손목 컴퓨터에 보여줄 값 */
  depth: number;
  diveTime: number;
}

/** 손 하나의 목표: 손 위치, 손가락 방향, 손등 방향 (모두 카메라 기준) */
interface HandPose {
  at: THREE.Vector3;
  fingers: THREE.Vector3;
  back: THREE.Vector3;
}
const hp = (at: [number, number, number], fingers: [number, number, number], back: [number, number, number]): HandPose => ({
  at: new THREE.Vector3(...at),
  fingers: new THREE.Vector3(...fingers).normalize(),
  back: new THREE.Vector3(...back).normalize(),
});

/** 아래팔과 손만 남겨요 (윗팔은 카메라에 너무 가까워 화면을 가려요) */
const ARM_BONE = /ForeArm|Hand/;

export class Hands {
  readonly group = new THREE.Group();
  private rig: Rig | null = null;
  private canvas = document.createElement('canvas');
  private ctx2d: CanvasRenderingContext2D;
  private face: THREE.CanvasTexture;
  private faceTimer = 0;
  private time = 0;
  private cur = { l: hp([-0.2, -0.27, -0.42], [0, -0.3, -1], [0, 1, 0]), r: hp([0.2, -0.27, -0.42], [0, -0.3, -1], [0, 1, 0]) };

  constructor() {
    this.canvas.width = this.canvas.height = 256;
    this.ctx2d = this.canvas.getContext('2d')!;
    this.face = new THREE.CanvasTexture(this.canvas);
    this.face.colorSpace = THREE.SRGBColorSpace;
    this.drawFace(0, 0);
    loadHuman().then((model) => this.setModel(model));
  }

  private setModel(model: THREE.Object3D) {
    const rig = new Rig(model);
    const mesh = rig.mesh;
    model.scale.setScalar(HUMAN_SCALE);
    model.updateMatrixWorld(true);

    // 눈 위치를 먼저 찾아요 (카메라가 눈 자리)
    const geo = mesh.geometry.clone();
    mesh.geometry = geo;
    const eye = eyeCenter(mesh);

    // 아래팔·손 뼈가 움직이는 삼각형만 남겨요
    const names = mesh.skeleton.bones.map((b) => b.name);
    const si = geo.attributes.skinIndex;
    const sw = geo.attributes.skinWeight;
    const isArm = (i: number) => {
      let best = 0;
      let bw = -1;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (w > bw) {
          bw = w;
          best = si.getComponent(i, k);
        }
      }
      return ARM_BONE.test(names[best] ?? '');
    };
    const src = geo.index ? Array.from(geo.index.array) : Array.from({ length: geo.attributes.position.count }, (_, i) => i);
    const keep: number[] = [];
    for (let t = 0; t < src.length; t += 3) {
      // 팔꿈치 쪽 꼭짓점은 윗팔 뼈에 묶여 있어서, 한 점이라도 아래팔·손이면 남겨요
      if (isArm(src[t]) || isArm(src[t + 1]) || isArm(src[t + 2])) keep.push(src[t], src[t + 1], src[t + 2]);
    }
    geo.setIndex(keep);
    // 찬물에선 장갑을 껴요
    if (SUIT.gloves) wearGloves(mesh);

    // 카메라 기준으로: 몸의 앞(+z)이 카메라 앞(-z)이 되게 돌리고, 눈이 카메라 자리에 오게.
    // 이 모델은 고개를 앞으로 내민 자세라 어깨가 눈보다 한참 뒤에 있어서, 몸을 조금 앞으로 당겨요
    model.rotation.y = Math.PI;
    model.position.copy(eye.applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI).negate()).add(new THREE.Vector3(0, 0, -0.12));
    this.group.add(model);
    this.group.updateWorldMatrix(true, true);

    // 손등에 다이빙 컴퓨터
    const f = new THREE.Vector3();
    const back = new THREE.Vector3();
    rig.handFrame(1, f, back);
    const wristPos = rig.pos('LeftHand').addScaledVector(back, 0.035).addScaledVector(f, -0.05);
    const watch = this.buildWatch();
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(back, f), back, f));
    const bone = rig.bone('LeftHand');
    bone.updateWorldMatrix(true, false);
    const local = bone.matrixWorld.clone().invert().multiply(new THREE.Matrix4().compose(wristPos, q, new THREE.Vector3(1, 1, 1)));
    local.decompose(watch.position, watch.quaternion, watch.scale);
    bone.add(watch);

    this.rig = rig;
  }

  private buildWatch() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.014, 24), waterize(new THREE.MeshLambertMaterial({ color: 0x202428 })));
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.025, 32).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.face, fog: false }));
    face.position.y = 0.0075;
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.01, 0.03), waterize(new THREE.MeshLambertMaterial({ color: 0x2b3138 })));
    strap.position.y = -0.006;
    g.add(body, face, strap);
    return g;
  }

  update(dt: number, s: HandsState) {
    this.time += dt;
    const t = this.time;
    const scull = s.under && s.kicking < 0.3 ? 1 : 0.3;
    const swayL = Math.sin(t * 1.1) * 0.025 * scull;
    const swayR = Math.sin(t * 1.1 + 1.4) * 0.025 * scull;

    // 기본: 화면 아래쪽 양옆에 손이 살짝 보여요. 핀킥하면 몸에 붙여 더 내려가요
    const low = s.kicking * 0.12 + (s.under ? 0 : 0.03);
    let l = hp([-0.18 + swayL, -0.17 - low, -0.4], [0.25, -0.15, -1], [0.1, 1, 0.1]);
    let r = hp([0.18 + swayR, -0.17 - low, -0.4], [-0.25, -0.15, -1], [-0.1, 1, 0.1]);
    if (s.wrist) l = hp([-0.07, -0.13, -0.38], [1, 0.2, 0.15], [0, 0.35, 1]);
    // 코를 잡는 손은 화면 아래에서 손끝만 보여요 (자주 하는 동작이라 시야를 가리지 않게)
    if (s.equalizing) r = hp([0.05, -0.24, -0.24], [-0.35, 1, -0.25], [0.6, 0, 0.8]);
    else if (s.ok) r = hp([0.16, -0.03, -0.4], [0, 1, 0], [0, 0, 1]);
    if (s.mask) {
      l = hp([-0.17, -0.1, -0.3], [0.3, 1, 0], [-0.3, 0, 1]);
      r = hp([0.17, -0.1, -0.3], [-0.3, 1, 0], [0.3, 0, 1]);
    }
    const k = Math.min(1, dt * (s.equalizing || s.wrist ? 9 : 5));
    for (const [cur, want] of [[this.cur.l, l], [this.cur.r, r]] as const) {
      cur.at.lerp(want.at, k);
      cur.fingers.lerp(want.fingers, k).normalize();
      cur.back.lerp(want.back, k).normalize();
    }
    this.pose();

    // 손목 화면은 1초에 네 번만 다시 그려요
    this.faceTimer -= dt;
    if (this.faceTimer <= 0) {
      this.faceTimer = 0.25;
      this.drawFace(s.depth, s.diveTime);
    }
  }

  private pose() {
    const rig = this.rig;
    if (!rig) return;
    rig.reset();
    this.group.updateWorldMatrix(true, true);
    const toWorld = (p: THREE.Vector3) => this.group.localToWorld(p.clone());
    const dirWorld = (d: THREE.Vector3) => d.clone().transformDirection(this.group.matrixWorld);
    const f = new THREE.Vector3();
    const back = new THREE.Vector3();
    for (const [side, cur, sx] of [['Left', this.cur.l, -1], ['Right', this.cur.r, 1]] as const) {
      const sh = rig.pos(`${side}Arm`);
      // 팔꿈치는 바깥 아래로 굽어요
      const pole = sh.clone().add(dirWorld(new THREE.Vector3(sx * 0.7, -1, 0.3)));
      rig.ik(`${side}Arm`, `${side}ForeArm`, `${side}Hand`, toWorld(cur.at), pole);
      rig.handFrame(side === 'Left' ? 1 : -1, f, back);
      rig.orient(`${side}Hand`, f.clone(), back.clone(), dirWorld(cur.fingers), dirWorld(cur.back));
    }
  }

  private drawFace(depth: number, seconds: number) {
    const c = this.ctx2d;
    c.clearRect(0, 0, 256, 256);
    c.fillStyle = '#0b1418';
    c.beginPath();
    c.arc(128, 128, 128, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#2ec4b6';
    c.lineWidth = 6;
    c.beginPath();
    c.arc(128, 128, 118, 0, Math.PI * 2);
    c.stroke();

    c.fillStyle = '#e6fffb';
    c.textAlign = 'center';
    c.font = 'bold 84px -apple-system, sans-serif';
    c.fillText(depth.toFixed(1), 128, 140);
    c.font = '28px -apple-system, sans-serif';
    c.fillStyle = '#8fe3d9';
    c.fillText('m', 128, 176);
    const v = Math.floor(seconds);
    c.font = '30px -apple-system, sans-serif';
    c.fillStyle = '#c8d6da';
    c.fillText(`${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`, 128, 70);
    this.face.needsUpdate = true;
  }
}
