import * as THREE from 'three';
import { LINE_POS, SEABED_DEPTH, WORLD_RADIUS } from './scene';
import type { Tuning } from './tuning';

/** 수면에 떠 있을 때 눈 높이 (m). 머리가 살짝 물 밖에 나와 있어요 */
const FLOAT_EYE = 0.25;
/** 바닥에 너무 붙지 않게 */
const BED_GAP = 0.5;

/**
 * 1인칭 다이버의 몸: 위치, 속도, 바라보는 방향.
 * 수심은 눈 위치 기준이에요 (y가 아래로 갈수록 음수).
 */
export class DiverBody {
  readonly position = new THREE.Vector3(1.4, FLOAT_EYE, 0.8);
  readonly velocity = new THREE.Vector3();
  /** 좌우 (라디안) */
  yaw = 0;
  /** 위아래 (라디안). 음수면 아래를 봐요 */
  pitch = -1.0;
  kicking = false;
  /** 물속에 있었던 시간 (초) */
  underwaterTime = 0;
  private kickPhase = 0;
  private kickAmount = 0;
  private lastStroke = 0;
  /** 발차기 횟수. 바뀔 때마다 물 가르는 소리를 내요 */
  strokes = 0;
  private forward = new THREE.Vector3();

  constructor() {
    // 처음엔 줄 쪽을 바라봐요
    this.yaw = Math.atan2(-(LINE_POS.x - this.position.x), -(LINE_POS.y - this.position.z));
  }

  get depth() {
    return Math.max(0, -this.position.y);
  }

  get speed() {
    return this.velocity.length();
  }

  look(dx: number, dy: number, t: Tuning) {
    const k = 0.0022 * t.lookSpeed;
    this.yaw -= dx * k;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * k, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02);
  }

  /** 바라보는 방향 */
  facing(out = this.forward) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  update(dt: number, t: Tuning) {
    const p = this.position;
    const v = this.velocity;
    const underwater = p.y < 0;

    // 핀킥: 바라보는 방향으로 밀어줘요
    if (this.kicking) {
      const dir = this.facing();
      // 물 밖에서는 아래로만 잠길 수 있어요 (덕다이브)
      if (!underwater && dir.y > 0) dir.y = 0;
      v.addScaledVector(dir, t.kick * dt);
    }

    // 부력: 얕을수록 떠올라요. 부력 0 수심보다 깊으면 살짝 가라앉아요
    if (underwater) {
      const b = t.buoyancy * (1 - this.depth / t.neutralDepth);
      v.y += b * dt;
    } else if (!this.kicking) {
      // 물 밖에서 가만히 있으면 수면 높이로 돌아와요. 핀킥하는 동안에는 덕다이브를 막지 않아요
      v.y += (FLOAT_EYE - p.y) * 3 * dt;
      v.y *= 1 - Math.min(1, 3 * dt);
    }

    // 물 저항
    v.multiplyScalar(Math.max(0, 1 - t.drag * dt));
    p.addScaledVector(v, dt);

    // 수면 위로 튀어나가지 않게
    if (p.y > FLOAT_EYE) {
      p.y = FLOAT_EYE;
      if (v.y > 0) v.y = 0;
    }
    // 바닥
    const floor = -SEABED_DEPTH + BED_GAP;
    if (p.y < floor) {
      p.y = floor;
      if (v.y < 0) v.y = 0;
    }
    // 너무 멀리 가지 않게
    const r = Math.hypot(p.x, p.z);
    if (r > WORLD_RADIUS) {
      p.x *= WORLD_RADIUS / r;
      p.z *= WORLD_RADIUS / r;
    }

    this.underwaterTime = underwater ? this.underwaterTime + dt : 0;

    // 발차기 리듬 (시야 흔들림에 써요)
    this.kickAmount += ((this.kicking ? 1 : 0) - this.kickAmount) * Math.min(1, dt * 4);
    this.kickPhase += dt * (1.5 + 2.5 * this.kickAmount);
    const stroke = Math.sin(this.kickPhase * 2);
    if (this.kicking && this.lastStroke < 0 && stroke >= 0) this.strokes++;
    this.lastStroke = stroke;
  }

  /** 카메라에 위치와 방향을 옮겨요. 핀킥할 때 아주 살짝 오르내려요 */
  applyTo(camera: THREE.PerspectiveCamera, t: Tuning, time: number) {
    const bob = t.bob * this.kickAmount;
    const floatBob = this.position.y >= 0 ? Math.sin(time * 1.4) * 0.03 : 0;
    camera.position.copy(this.position);
    camera.position.y += Math.sin(this.kickPhase * 2) * 0.03 * bob + floatBob;
    camera.rotation.order = 'YXZ';
    camera.rotation.set(this.pitch + Math.sin(this.kickPhase * 2 + 0.6) * 0.006 * bob, this.yaw, Math.sin(this.kickPhase) * 0.008 * bob);
    if (camera.fov !== t.fov) {
      camera.fov = t.fov;
      camera.updateProjectionMatrix();
    }
  }
}
