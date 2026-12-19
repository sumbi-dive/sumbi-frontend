import * as THREE from 'three';
import { waterize } from './water';

/**
 * 1인칭으로 보이는 내 손. 카메라에 붙어 다녀요.
 * 지금은 간단한 도형으로 만들었고, 6단계 이후 진짜 모델로 바꿀 예정이에요.
 *
 * 동작
 * - 가만히: 물속에서 천천히 손을 저어요
 * - 핀킥: 손을 몸 쪽으로 붙여 화면 아래로 내려가요 (유선형)
 * - 이퀄라이징: 오른손이 코로 올라와요
 * - 손목 보기: 왼손을 들어 다이빙 컴퓨터를 봐요
 * - OK 사인 / 마스크 벗기: 수면 프로토콜
 */

type Pose = { pos: THREE.Vector3; rot: THREE.Euler };
const pose = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Pose => ({
  pos: new THREE.Vector3(x, y, z),
  rot: new THREE.Euler(rx, ry, rz),
});

const SUIT = 0x1b2330;
const SKIN = 0xe7b596;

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

class Hand {
  readonly group = new THREE.Group();
  private target: Pose;

  constructor(side: 1 | -1, withWatch: boolean, watchFace?: THREE.Texture) {
    const suit = waterize(new THREE.MeshLambertMaterial({ color: SUIT }));
    const skin = waterize(new THREE.MeshLambertMaterial({ color: SKIN }));

    // 팔뚝: 손목에서 화면 밖(뒤쪽)으로 뻗어요
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.045, 0.42, 10), suit);
    arm.rotation.x = Math.PI / 2;
    arm.position.z = 0.22;
    this.group.add(arm);

    // 손바닥과 손가락 (모아 붙인 모양)
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.026, 0.085), skin);
    palm.position.z = -0.04;
    this.group.add(palm);
    const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.02, 0.07), skin);
    fingers.position.set(0, -0.004, -0.115);
    fingers.rotation.x = 0.18;
    this.group.add(fingers);
    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.02, 0.06), skin);
    thumb.position.set(-0.045 * side, 0.004, -0.05);
    thumb.rotation.y = 0.5 * side;
    this.group.add(thumb);

    if (withWatch && watchFace) {
      // 손목 다이빙 컴퓨터
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 0.014, 24),
        waterize(new THREE.MeshLambertMaterial({ color: 0x202428 })),
      );
      body.position.set(0, 0.04, 0.03);
      this.group.add(body);
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.026, 32), new THREE.MeshBasicMaterial({ map: watchFace, fog: false }));
      face.rotation.x = -Math.PI / 2;
      face.position.set(0, 0.048, 0.03);
      this.group.add(face);
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.012, 0.03), waterize(new THREE.MeshLambertMaterial({ color: 0x2b3138 })));
      strap.position.set(0, 0.03, 0.03);
      this.group.add(strap);
    }

    this.target = pose(0, 0, 0);
  }

  setTarget(p: Pose) {
    this.target = p;
  }

  update(dt: number, speed = 6) {
    const k = Math.min(1, dt * speed);
    this.group.position.lerp(this.target.pos, k);
    const q = new THREE.Quaternion().setFromEuler(this.target.rot);
    this.group.quaternion.slerp(q, k);
  }
}

export class Hands {
  readonly group = new THREE.Group();
  private left: Hand;
  private right: Hand;
  private canvas = document.createElement('canvas');
  private ctx2d: CanvasRenderingContext2D;
  private face: THREE.CanvasTexture;
  private faceTimer = 0;
  private time = 0;

  constructor() {
    this.canvas.width = this.canvas.height = 256;
    this.ctx2d = this.canvas.getContext('2d')!;
    this.face = new THREE.CanvasTexture(this.canvas);
    this.face.colorSpace = THREE.SRGBColorSpace;
    this.left = new Hand(-1, true, this.face);
    this.right = new Hand(1, false);
    this.group.add(this.left.group, this.right.group);
    this.drawFace(0, 0);
  }

  update(dt: number, s: HandsState) {
    this.time += dt;
    const t = this.time;
    const scull = s.under && s.kicking < 0.3 ? 1 : 0.3;
    const swayL = Math.sin(t * 1.1) * 0.025 * scull;
    const swayR = Math.sin(t * 1.1 + 1.4) * 0.025 * scull;

    // 기본: 화면 아래쪽 양옆에 손이 살짝 보여요. 핀킥하면 몸에 붙여 더 내려가요
    const low = s.kicking * 0.12;
    let l = pose(-0.2 + swayL, -0.22 - low, -0.42, -0.25, 0.15, 0.25 + swayL * 2);
    let r = pose(0.2 + swayR, -0.22 - low, -0.42, -0.25, -0.15, -0.25 + swayR * 2);
    if (!s.under) {
      // 수면에 떠 있을 때는 손이 물속에 잠겨 조금 더 아래
      l.pos.y -= 0.05;
      r.pos.y -= 0.05;
    }

    if (s.wrist) {
      // 왼손을 들어 다이빙 컴퓨터를 눈앞으로
      l = pose(-0.03, -0.07, -0.36, 1.15, 0.15, 0.1);
    }
    if (s.equalizing) {
      // 오른손으로 코를 잡아요
      r = pose(0.03, -0.1, -0.2, 0.9, -0.5, -0.9);
    } else if (s.ok) {
      // OK 사인: 오른손을 머리 옆으로 들어요
      r = pose(0.16, 0.02, -0.38, 1.4, 0, -0.2);
    }
    if (s.mask) {
      // 마스크를 벗으려고 두 손이 얼굴로
      l = pose(-0.09, 0.0, -0.18, 1.3, 0.4, 0.6);
      r = pose(0.09, 0.0, -0.18, 1.3, -0.4, -0.6);
    }

    this.left.setTarget(l);
    this.right.setTarget(r);
    this.left.update(dt, s.wrist ? 8 : 5);
    this.right.update(dt, s.equalizing ? 10 : 5);

    // 손목 화면은 1초에 네 번만 다시 그려요
    this.faceTimer -= dt;
    if (this.faceTimer <= 0) {
      this.faceTimer = 0.25;
      this.drawFace(s.depth, s.diveTime);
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
