import * as THREE from 'three';
import { seaHealth } from '../health';
import { persist, save } from '../save';
import { SEA } from '../seas';
import { KELP_VALLEY } from './scene';
import { waterize } from './water';

/**
 * 28-1단계 드문 만남: 혹등고래.
 *
 * 물속에 있는 동안 가끔 멀리서 노래가 들려와요. 노래가 이어지다 보면 큰 그림자가 천천히 지나가요.
 * - 45초마다 한 번 운을 봐요. 열대 바다가 제주보다 자주 와요. 바다 건강이 높을수록, 오래 못 만났을수록 더 자주 와요
 * - 고래는 14~16m 떨어져 지나가요. 물이 뿌옇게 가려 그림자처럼 보여요
 * - 1.5초 바라보면 만나요. 쫓아가 가까이 가면(11m 안) 고래가 비켜 가요
 */

export type RareEvent = 'song' | 'pass' | 'met' | 'close' | 'gone';

const LEN = 10;
/** 운을 보는 간격 (물속에 있는 시간, 초) */
const CHECK = 45;
const SONG_TIME = 28;
const SPEED = 1.7;
const PATH = 46;

/** 혹등고래: 길쭉한 몸, 몸의 1/3이나 되는 긴 가슴지느러미, 넓은 꼬리. 등은 짙고 배는 하얘요 */
class Whale {
  readonly group = new THREE.Group();
  private tail = new THREE.Group();
  private flukes = new THREE.Group();
  private finL: THREE.Mesh;
  private finR: THREE.Mesh;

  constructor() {
    // 몸통: 옆에서 본 굵기를 돌려 만들고 z축으로 눕혀요 (머리 +z)
    const prof: THREE.Vector2[] = [];
    const N = 28;
    for (let i = 0; i <= N; i++) {
      const u = i / N; // 0 꼬리 ~ 1 머리
      const r = u < 0.02 ? 0.05 : 1.25 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.75)), 0.8) * (u > 0.85 ? 1 - (u - 0.85) * 1.6 : 1) + 0.06;
      prof.push(new THREE.Vector2(Math.max(0.02, r), (u - 0.5) * LEN));
    }
    const body = new THREE.LatheGeometry(prof, 20);
    body.rotateX(Math.PI / 2);
    body.scale(1, 0.85, 1);
    const colors: number[] = [];
    const p = body.attributes.position;
    const top = new THREE.Color('#2b3238');
    const belly = new THREE.Color('#c9cfd0');
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const z = p.getZ(i);
      // 아래쪽은 하얗고, 배의 주름(세로 줄)은 앞쪽 아래에만
      const pale = THREE.MathUtils.smoothstep(-y, 0.15, 0.7) * (z > -1 ? 1 : 0.5);
      c.copy(top).lerp(belly, pale * (0.85 + 0.15 * Math.sin(p.getX(i) * 18)));
      colors.push(c.r, c.g, c.b);
    }
    body.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const skin = waterize(new THREE.MeshLambertMaterial({ vertexColors: true }));
    // 앞쪽 몸과 꼬리 쪽을 나눠, 꼬리만 위아래로 저어요
    const front = new THREE.Mesh(body, skin);
    this.group.add(front);

    const dark = waterize(new THREE.MeshLambertMaterial({ color: '#2f363c' }));
    const pale = waterize(new THREE.MeshLambertMaterial({ color: '#d6dbdb' }));
    // 긴 가슴지느러미 (흰색, 가장자리에 혹)
    const fin = new THREE.SphereGeometry(1, 14, 6).scale(1.7, 0.08, 0.34);
    fin.translate(1.6, 0, 0);
    this.finL = new THREE.Mesh(fin, pale);
    this.finR = new THREE.Mesh(fin, pale);
    this.finL.position.set(0.85, -0.55, 1.8);
    this.finR.position.set(-0.85, -0.55, 1.8);
    this.finR.rotation.y = Math.PI;
    this.finL.rotation.set(0, 0.55, -0.55);
    this.finR.rotation.set(0, Math.PI - 0.55, -0.55);
    // 작은 등지느러미
    const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 6).scale(0.5, 1, 1.6), dark);
    dorsal.position.set(0, 0.85, -1.6);
    dorsal.rotation.x = -0.6;
    // 꼬리: 몸 끝에 붙어 위아래로 저어요
    this.tail.position.z = -LEN * 0.36;
    const lobe = new THREE.SphereGeometry(1, 12, 6).scale(1.25, 0.07, 0.5);
    lobe.translate(1.1, 0, -0.1);
    const l = new THREE.Mesh(lobe, dark);
    const r = new THREE.Mesh(lobe, dark);
    l.rotation.y = 0.35;
    r.rotation.y = Math.PI - 0.35;
    this.flukes.position.z = -LEN * 0.15;
    this.flukes.add(l, r);
    this.tail.add(this.flukes);
    this.group.add(this.finL, this.finR, dorsal, this.tail);
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  animate(t: number) {
    const s = Math.sin(t * 0.85);
    this.tail.rotation.x = 0.12 * s;
    this.flukes.rotation.x = 0.28 * Math.sin(t * 0.85 - 0.8);
    this.finL.rotation.z = -0.55 + 0.12 * Math.sin(t * 0.4);
    this.finR.rotation.z = -0.55 + 0.12 * Math.sin(t * 0.4);
    this.group.position.y += 0.002 * s;
  }
}

export class RareVisitors {
  readonly group = new THREE.Group();
  private whale = new Whale();
  state: 'idle' | 'song' | 'pass' | 'gone' = 'idle';
  private checkT = 0;
  private stateT = 0;
  private nextPhrase = 0;
  private t = 0;
  private start = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private side = new THREE.Vector3();
  private s = 0;
  /** 쫓아오면 바깥쪽으로 비켜 간 거리 */
  private dodge = 0;
  private closeSaid = false;
  private lookT = 0;
  private met = false;
  private camDir = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  onEvent?: (e: RareEvent) => void;
  /** 노래 한 소절 (크기 0~1) */
  onSong?: (volume: number) => void;

  constructor() {
    this.whale.group.visible = false;
    this.group.add(this.whale.group);
  }

  /** 새로 바다에 들어왔어요 (다이빙 한 번에 한 번만 와요) */
  reset() {
    this.state = 'idle';
    this.checkT = 0;
    this.whale.group.visible = false;
    this.met = false;
    this.lookT = 0;
  }

  /** 이번에 올 확률 */
  private chance() {
    const base = SEA.id === 'jeju' ? 0.035 : 0.08;
    return Math.min(0.8, base * (1 + 0.5 * seaHealth().level) + 0.03 * (save.rarePity ?? 0));
  }

  /** 개발용·시험용: 바로 노래부터 시작해요 */
  trigger(from: THREE.Vector3) {
    this.beginSong(from);
  }

  private beginSong(from: THREE.Vector3) {
    this.state = 'song';
    this.stateT = 0;
    this.nextPhrase = 0.5;
    save.rarePity = 0;
    persist();
    this.planPath(from);
    this.onEvent?.('song');
  }

  /** 지나갈 길: 나에게서 15m 옆을 46m 동안 곧게. 켈프 숲(지붕이 수면까지)은 피해요 */
  private planPath(from: THREE.Vector3) {
    for (let k = 0; k < 12; k++) {
      const a = Math.random() * Math.PI * 2;
      this.dir.set(Math.cos(a), 0, Math.sin(a));
      this.side.set(-this.dir.z, 0, this.dir.x).multiplyScalar(Math.random() < 0.5 ? -1 : 1);
      const mid = this.tmp.copy(from).setY(0).addScaledVector(this.side, 15);
      this.start.copy(mid).addScaledVector(this.dir, -PATH / 2);
      let ok = true;
      for (let s = 0; s <= PATH; s += 4) {
        const x = this.start.x + this.dir.x * s;
        const z = this.start.z + this.dir.z * s;
        if (Math.hypot(x - KELP_VALLEY.x, z - KELP_VALLEY.z) < KELP_VALLEY.outer + 4) ok = false;
      }
      if (ok) break;
    }
    this.start.y = -4.3;
  }

  get passing() {
    return this.state === 'pass';
  }

  /** 바라보는 중인 정도 (0~1, 처음 만날 때 고리) */
  get progress() {
    return this.met || this.state !== 'pass' || save.rare?.humpback ? 0 : Math.min(1, this.lookT / 1.5);
  }

  get position() {
    return this.whale.group.position;
  }

  update(dt: number, camera: THREE.Camera, under: boolean) {
    this.t += dt;
    if (this.state === 'idle') {
      if (!under) return;
      this.checkT += dt;
      if (this.checkT < CHECK) return;
      this.checkT = 0;
      if (Math.random() < this.chance()) this.beginSong(camera.position);
      else {
        save.rarePity = (save.rarePity ?? 0) + 1;
        persist();
      }
      return;
    }
    if (this.state === 'gone') return;
    this.stateT += dt;
    // 노래는 지나가는 동안에도 이어져요. 가까이 올수록 조금 커져요
    this.nextPhrase -= dt;
    if (this.nextPhrase <= 0 && under) {
      const vol = this.state === 'song' ? 0.35 + 0.5 * Math.min(1, this.stateT / SONG_TIME) : 0.85 * (1 - Math.abs(this.s / PATH - 0.5));
      this.onSong?.(vol);
      this.nextPhrase = 7 + Math.random() * 4;
    }
    if (this.state === 'song') {
      if (this.stateT > SONG_TIME) {
        this.state = 'pass';
        this.stateT = 0;
        this.s = 0;
        this.dodge = 0;
        this.closeSaid = false;
        this.whale.group.visible = true;
        this.onEvent?.('pass');
      }
      return;
    }
    // 지나가요
    this.s += SPEED * dt;
    const g = this.whale.group;
    g.position.copy(this.start).addScaledVector(this.dir, this.s).addScaledVector(this.side, this.dodge);
    g.position.y = -4.3 - this.dodge * 0.3;
    g.rotation.y = Math.atan2(this.dir.x, this.dir.z);
    this.whale.animate(this.t);
    const d = g.position.distanceTo(camera.position);
    // 쫓아와 가까워지면 바깥으로 비켜요
    if (d < 11) {
      this.dodge += dt * 1.6;
      if (!this.closeSaid) {
        this.closeSaid = true;
        this.onEvent?.('close');
      }
    }
    // 바라보면 만나요 (몸이 커서 조금 비껴 봐도 돼요)
    if (!this.met && d < 40) {
      camera.getWorldDirection(this.camDir);
      const v = this.tmp.copy(g.position).sub(camera.position).divideScalar(d);
      if (v.dot(this.camDir) > Math.cos(THREE.MathUtils.degToRad(16))) this.lookT += dt;
      else this.lookT = Math.max(0, this.lookT - dt);
      if (this.lookT >= 1.5) {
        this.met = true;
        this.onEvent?.('met');
      }
    }
    if (this.s > PATH) {
      this.state = 'gone';
      g.visible = false;
      this.onEvent?.('gone');
    }
  }

  /** 사진: 화면 가운데(20도 안), 40m 안에 고래가 있으면 */
  inView(camera: THREE.Camera) {
    if (this.state !== 'pass') return false;
    camera.getWorldDirection(this.camDir);
    const v = this.tmp.copy(this.whale.group.position).sub(camera.position);
    const d = v.length();
    return d < 40 && v.divideScalar(d).dot(this.camDir) > Math.cos(THREE.MathUtils.degToRad(20));
  }
}
