import * as THREE from 'three';
import { bedHeight, pushOut } from './reef';
import { LINE_POS, SEABED_DEPTH, WORLD_RADIUS } from './scene';
import type { Tuning } from './tuning';
import { WEATHER, heave } from '../seas';
import { MOTION } from '../access';

/** 수면에 떠 있을 때 눈 높이 (m). 머리가 살짝 물 밖에 나와 있어요 */
export const FLOAT_EYE = 0.25;
/** 바닥에 너무 붙지 않게 */
const BED_GAP = 0.5;
/** 프리폴로 가라앉는 힘 (m/s²). 물 저항과 맞서 1초에 약 0.7m씩 내려가요 */
const FREEFALL = 0.95;

/**
 * 1인칭 다이버의 몸: 위치, 속도, 바라보는 방향.
 * 수심은 눈 위치 기준이에요 (y가 아래로 갈수록 음수).
 *
 * mode
 * - float: 수면에 떠서 숨 쉬는 중. 핀킥으로 움직이지 않아요
 * - swim: 물속. 바라보는 방향으로 핀킥해요
 * - carried: 블랙아웃. 버디가 안고 올라가요 (위치를 흐름이 직접 옮겨요)
 */
export class DiverBody {
  readonly position = new THREE.Vector3(1.4, FLOAT_EYE, 0.8);
  readonly velocity = new THREE.Vector3();
  /** 좌우 (라디안) */
  yaw = 0;
  /** 위아래 (라디안). 음수면 아래를 봐요 */
  pitch = -0.35;
  kicking = false;
  mode: 'float' | 'swim' | 'carried' = 'float';
  /**
   * 프리폴 (Lv.2): 이 수심(m)보다 깊으면 킥을 멈춰도 저절로 가라앉아요.
   * 물이 누르는 힘에 폐가 작아져 몸이 무거워지는 걸 흉내 내요. null이면 꺼져요
   */
  sinkBelow: number | null = null;
  /** 펀다이빙: 부력이 0이라 가만히 있으면 그 자리에 떠 있어요 */
  neutral = false;
  /** 귀가 아파서 더 내려갈 수 없어요 */
  blockDown = false;
  /** 숨을 들이쉬면 몸이 살짝 떠올라요 (0~1) */
  breathLift = 0;
  /** 이 값이 있으면 고개가 저절로 그쪽으로 돌아가요 (덕다이브) */
  pitchTarget: number | null = null;
  /** 시야각을 잠깐 줄여요 (귀 통증으로 화면이 조이는 느낌) */
  fovOffset = 0;
  /** 물속에 있었던 시간 (초) */
  underwaterTime = 0;
  /** 발차기 횟수. 바뀔 때마다 물 가르는 소리를 내요 */
  strokes = 0;
  private kickPhase = 0;
  private kickAmount = 0;
  private lastStroke = 0;
  private shake = 0;
  private forward = new THREE.Vector3();

  constructor() {
    this.faceLine();
  }

  /** 다이빙 줄 쪽을 바라봐요 */
  faceLine(line = LINE_POS) {
    this.yaw = Math.atan2(-(line.x - this.position.x), -(line.y - this.position.z));
  }

  get depth() {
    return Math.max(0, -this.position.y);
  }

  get speed() {
    return this.velocity.length();
  }

  get kickLevel() {
    return this.kickAmount;
  }

  look(dx: number, dy: number, t: Tuning) {
    const k = 0.0022 * t.lookSpeed;
    this.yaw -= dx * k;
    if (this.pitchTarget === null) {
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * k, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02);
    }
  }

  /** 각도로 바로 돌리기 (폰 기울이기). 위아래는 끝까지 가지 않게 막아요 */
  turn(dYaw: number, dPitch: number) {
    this.yaw += dYaw;
    if (this.pitchTarget === null) {
      this.pitch = THREE.MathUtils.clamp(this.pitch + dPitch, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02);
    }
  }

  /** 몸이 움찔해요 (횡격막 수축) */
  jolt(amount = 1) {
    this.shake = Math.max(this.shake, amount);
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

    if (this.pitchTarget !== null) {
      this.pitch += (this.pitchTarget - this.pitch) * Math.min(1, dt * 3.5);
      if (Math.abs(this.pitchTarget - this.pitch) < 0.02) this.pitchTarget = null;
    }

    if (this.mode === 'carried') {
      v.set(0, 0, 0);
    } else if (this.mode === 'float') {
      // 수면에 떠서 숨 쉬는 중: 숨에 맞춰 살짝 오르내리고 제자리에 머물러요
      const target = FLOAT_EYE + this.breathLift * 0.06;
      v.y += (target - p.y) * 6 * dt;
      v.multiplyScalar(Math.max(0, 1 - 3 * dt));
      p.addScaledVector(v, dt);
    } else {
      // 핀킥: 바라보는 방향으로 밀어줘요
      if (this.kicking) {
        const dir = this.facing();
        if (!underwater && dir.y > 0) dir.y = 0;
        v.addScaledVector(dir, t.kick * dt);
      }

      // 부력: 얕을수록 떠올라요. 부력 0 수심보다 깊으면 살짝 가라앉아요
      if (underwater && this.neutral) {
        // 아주 살짝만 위로 (바닥에 가라앉지 않게)
        v.y += 0.02 * dt;
      } else if (underwater) {
        const b = t.buoyancy * (1 - this.depth / t.neutralDepth);
        v.y += b * dt;
        // 귀가 아플 때 힘을 빼면 몸이 조금 떠올라요
        if (this.blockDown && !this.kicking) v.y += 0.3 * dt;
        // 프리폴: 깊이 들어가면 힘을 빼도 가라앉아요 (1m에 걸쳐 서서히 시작)
        else if (this.sinkBelow !== null && !this.kicking) {
          const k = THREE.MathUtils.clamp((this.depth - this.sinkBelow + 1) / 2, 0, 1);
          v.y -= FREEFALL * k * dt;
        }
      } else if (!this.kicking) {
        v.y += (FLOAT_EYE - p.y) * 3 * dt;
        v.y *= 1 - Math.min(1, 3 * dt);
      }

      v.multiplyScalar(Math.max(0, 1 - t.drag * dt));
      if (this.blockDown && v.y < 0) v.y = 0;
      p.addScaledVector(v, dt);
    }

    // 수면 위로 튀어나가지 않게
    const top = FLOAT_EYE + 0.08;
    if (p.y > top) {
      p.y = top;
      if (v.y > 0) v.y = 0;
    }
    const floor = -SEABED_DEPTH + bedHeight(p.x, p.z) + BED_GAP;
    if (p.y < floor) {
      p.y = floor;
      if (v.y < 0) v.y = 0;
    }
    // 암초와 산호 기둥
    if (p.y < -1) pushOut(p, 0.45);
    const r = Math.hypot(p.x, p.z);
    if (r > WORLD_RADIUS) {
      p.x *= WORLD_RADIUS / r;
      p.z *= WORLD_RADIUS / r;
    }

    this.underwaterTime = underwater ? this.underwaterTime + dt : 0;

    // 발차기 리듬 (시야 흔들림과 소리에 써요)
    const kickingNow = this.kicking && this.mode === 'swim';
    this.kickAmount += ((kickingNow ? 1 : 0) - this.kickAmount) * Math.min(1, dt * 4);
    this.kickPhase += dt * (1.5 + 2.5 * this.kickAmount);
    const stroke = Math.sin(this.kickPhase * 2);
    if (kickingNow && this.lastStroke < 0 && stroke >= 0) this.strokes++;
    this.lastStroke = stroke;

    this.shake = Math.max(0, this.shake - dt * 2.5);
  }

  /** 카메라에 위치와 방향을 옮겨요 */
  applyTo(camera: THREE.PerspectiveCamera, t: Tuning, time: number) {
    // 움직임 줄이기: 핀킥 출렁임·움찔·너울 기우뚱을 작게
    const k = MOTION.k;
    const bob = t.bob * this.kickAmount * k;
    const floatBob = this.mode === 'float' ? Math.sin(time * 1.4) * 0.025 * k : 0;
    // 움찔: 아래로 툭 떨어졌다 돌아와요
    const jolt = this.shake * this.shake * k;
    // 너울: 수면 가까이에선 몸이 물결 따라 오르내리고 기우뚱해요 (0.8m 아래로 가면 사라져요)
    const surf = THREE.MathUtils.clamp(1 + this.position.y / 0.8, 0, 1);
    const sway = WEATHER.swell * surf * k;
    camera.position.copy(this.position);
    camera.position.y += Math.sin(this.kickPhase * 2) * 0.03 * bob + floatBob - jolt * 0.035 + heave(time) * surf * (0.4 + 0.6 * k);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(
      this.pitch + Math.sin(this.kickPhase * 2 + 0.6) * 0.006 * bob - jolt * 0.05,
      this.yaw,
      Math.sin(this.kickPhase) * 0.008 * bob + Math.sin(time * 40) * jolt * 0.01 + sway * 0.06 * Math.sin(time * 0.85 + 0.9),
    );
    let fov = t.fov + this.fovOffset;
    // 세로 화면은 좌우가 너무 좁아져요. 좌우 시야가 정사각 화면만큼은 나오게 세로 각도를 넓혀요 (최대 100도)
    if (camera.aspect < 1) {
      const half = THREE.MathUtils.degToRad(fov / 2);
      fov = Math.min(100, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(half) / camera.aspect)));
    }
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
}
