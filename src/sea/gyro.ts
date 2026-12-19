import * as THREE from 'three';

/**
 * 폰을 기울여 둘러보기.
 * 폰이 바라보는 방향(뒷면 카메라 쪽)의 좌우·위아래 각도를 구하고,
 * 지난번과 달라진 만큼만 시선에 더해요. 그래서 손가락으로 끄는 둘러보기와 같이 써도 돼요.
 */
type PermissionApi = { requestPermission?: () => Promise<'granted' | 'denied'> };

const ZEE = new THREE.Vector3(0, 0, 1);
const euler = new THREE.Euler();
const q = new THREE.Quaternion();
const q0 = new THREE.Quaternion();
// 폰을 세워 들었을 때 화면 뒤쪽을 보게 (x축으로 -90도)
const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
const fwd = new THREE.Vector3();

export class Gyro {
  enabled = false;
  private last: { yaw: number; pitch: number } | null = null;

  constructor(private turn: (dYaw: number, dPitch: number) => void) {
    window.addEventListener('deviceorientation', (e) => this.onOrient(e));
    // 화면을 돌리면 기준이 바뀌어서 처음부터 다시 재요
    window.addEventListener('orientationchange', () => (this.last = null));
    screen.orientation?.addEventListener?.('change', () => (this.last = null));
  }

  /** 센서가 있는 기기인지 */
  static get supported() {
    return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  }

  /**
   * 켜기. 아이폰은 사용자가 누른 순간에 허락을 받아야 해서,
   * 버튼 누를 때(시작하기) 불러야 해요. 거절하면 false
   */
  async enable(): Promise<boolean> {
    if (!Gyro.supported) return false;
    const api = DeviceOrientationEvent as unknown as PermissionApi;
    if (typeof api.requestPermission === 'function') {
      try {
        if ((await api.requestPermission()) !== 'granted') return false;
      } catch {
        return false;
      }
    }
    this.enabled = true;
    this.last = null;
    return true;
  }

  disable() {
    this.enabled = false;
    this.last = null;
  }

  /** 멈췄다 돌아올 때처럼 기준을 다시 잡아요 (그 사이 움직임은 반영하지 않게) */
  reset() {
    this.last = null;
  }

  private onOrient(e: DeviceOrientationEvent) {
    if (!this.enabled || e.alpha === null || e.beta === null || e.gamma === null) return;
    const d = THREE.MathUtils.degToRad;
    euler.set(d(e.beta), d(e.alpha), -d(e.gamma), 'YXZ');
    q.setFromEuler(euler);
    q.multiply(q1);
    const screenAngle = screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0;
    q.multiply(q0.setFromAxisAngle(ZEE, -d(screenAngle)));
    fwd.set(0, 0, -1).applyQuaternion(q);
    const yaw = Math.atan2(-fwd.x, -fwd.z);
    const pitch = Math.asin(THREE.MathUtils.clamp(fwd.y, -1, 1));
    if (this.last) {
      let dy = yaw - this.last.yaw;
      if (dy > Math.PI) dy -= Math.PI * 2;
      if (dy < -Math.PI) dy += Math.PI * 2;
      const dp = pitch - this.last.pitch;
      // 똑바로 위·아래를 볼 때는 좌우 값이 갑자기 튀어요. 그런 값은 버려요
      if (Math.abs(dy) < 0.5 && Math.abs(dp) < 0.5) this.turn(dy, dp);
    }
    this.last = { yaw, pitch };
  }
}
