import * as THREE from 'three';
import type { Buddy } from '../sea/buddy';
import { FLOAT_EYE, type DiverBody } from '../sea/diver';
import type { DiveLine } from '../sea/scene';
import type { Caption } from './flow';

/**
 * 버디 되기: 역할을 바꿔서 해솔이 줄 따라 내려가고, 나는 수면에서 지켜봐요.
 * 한 번 = 해솔의 브리드업 → 덕다이브 → 줄 따라 내려가기 → 플레이트 → 올라오기 → 수면.
 * - 해솔이 물속에 있는 동안 눈으로 끝까지 따라가요. 시선이 1.2초 넘게 벗어나면 알려주고, 놓친 시간을 재요
 * - 해솔이 올라오며 깊이의 1/3쯤 오면 내려가서 마중해요 (나란히 올라와요)
 */
export type WatchState = 'breathe' | 'down' | 'bottom' | 'up' | 'surface' | 'rest';

/** 한 번 지켜본 결과 */
export interface WatchRound {
  /** 해솔이 물속에 있었던 시간 (초) */
  time: number;
  /** 해솔이 간 깊이 (m) */
  depth: number;
  /** 해솔을 눈으로 따라간 비율 (0~1) */
  watched: number;
  /** 놓친 시간 (초) */
  lost: number;
  /** 1/3 지점에서 마중했는지 */
  met: boolean;
  /** 내가 내려간 가장 깊은 곳 (m) */
  myDepth: number;
}

const BREATHE_SECONDS = 12;
const REST_SECONDS = 14;
const DOWN_SPEED = 0.85;
const UP_SPEED = 0.8;
/** 해솔 쪽에서 이만큼(라디안) 넘게 벗어나 보면 놓친 거예요 (약 40도) */
const LOOK_LIMIT = 0.7;
const LOST_GRACE = 1.2;

export class BuddyWatch {
  state: WatchState = 'rest';
  private t = 0;
  private line!: DiveLine;
  private target = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private face = new THREE.Vector3();
  /** 해솔이 쉬는 자리와 줄 따라 내려가는 자리 (부표에 가리지 않게 내 쪽에서 보아 옆으로 비켜요) */
  private rest = new THREE.Vector3();
  private lane = new THREE.Vector3();
  /** 이번 판 기록 */
  private diveT = 0;
  private lostT = 0;
  private lostRun = 0;
  private met = false;
  private myDepth = 0;
  private holding = false;
  rounds = 0;
  /** 한 판이 끝나 해솔이 수면에 올라오면 불러요 */
  onRound?: (r: WatchRound) => void;
  /** 처음 일어난 일 (수칙을 알려줄 때) */
  onEvent?: (e: 'start' | 'met' | 'lost') => void;

  constructor(
    private body: DiverBody,
    private buddy: Buddy,
  ) {}

  /** 해솔이 사는 깊이 */
  get haesolDepth() {
    return Math.max(0, -this.buddy.position.y);
  }
  private get plate() {
    return this.line.plate;
  }

  begin(line: DiveLine) {
    this.line = line;
    const b = this.body;
    const lp = line.pos;
    // 나는 줄 옆 수면, 해솔은 줄 반대편에서 숨을 골라요
    b.position.set(lp.x + 1.5, FLOAT_EYE, lp.y + 0.9);
    b.velocity.set(0, 0, 0);
    b.mode = 'float';
    b.neutral = false;
    b.sinkBelow = null;
    b.kicking = false;
    b.faceLine(lp);
    b.pitchTarget = -0.35;
    const to = new THREE.Vector3(lp.x - b.position.x, 0, lp.y - b.position.z).normalize();
    const right = new THREE.Vector3(-to.z, 0, to.x);
    this.rest.set(lp.x, -0.55, lp.y).addScaledVector(right, 1.1).addScaledVector(to, -0.2);
    this.lane.set(lp.x, 0, lp.y).addScaledVector(right, 0.4);
    this.buddy.appear(b);
    this.buddy.position.copy(this.rest);
    this.buddy.mode = 'puppet';
    this.rounds = 0;
    this.enter('breathe');
    this.onEvent?.('start');
  }

  stop() {
    if (this.buddy.mode === 'puppet') this.buddy.mode = 'surface';
    this.holding = false;
  }

  private enter(s: WatchState) {
    this.state = s;
    this.t = 0;
    if (s === 'breathe') {
      this.diveT = 0;
      this.lostT = 0;
      this.lostRun = 0;
      this.met = false;
      this.myDepth = 0;
    }
  }

  /** 누르기: 마중 나갈 때만 내려가요. 물속에선 바라보는 쪽으로 헤엄쳐요 */
  hold(on: boolean) {
    this.holding = on;
    const b = this.body;
    if (on && b.mode === 'float' && this.canMeet) {
      b.mode = 'swim';
      b.pitchTarget = -1.1;
      b.position.y = 0.05;
      b.velocity.set(0, -0.8, 0);
    }
    b.kicking = on && b.mode === 'swim';
  }

  /** 마중 나가도 되는 때: 해솔이 올라오며 깊이의 2/3 위로 왔을 때부터 */
  private get canMeet() {
    return this.state === 'up' && this.haesolDepth < this.plate * 0.6;
  }

  tick(dt: number) {
    this.t += dt;
    const p = this.buddy.position;
    const st = this.buddy.steer;
    const lp = this.line.pos;
    const along = this.lane;
    const b = this.body;
    this.myDepth = Math.max(this.myDepth, b.depth);

    switch (this.state) {
      case 'breathe':
      case 'rest': {
        // 줄 옆 수면에서 숨 고르기. 얼굴은 나를 봐요
        st.target.copy(this.rest);
        st.head.set(0, 1, 0);
        st.face.copy(b.position).sub(p).setY(0);
        st.speed = 0.7;
        st.arms = 'rest';
        st.surface = true;
        const wait = this.state === 'breathe' ? BREATHE_SECONDS : REST_SECONDS;
        if (this.t > wait) this.enter(this.state === 'rest' ? 'breathe' : 'down');
        break;
      }
      case 'down': {
        // 머리부터 줄 옆을 따라 곧게 내려가요
        this.target.set(along.x, -this.plate + 0.7, along.z);
        st.target.copy(this.target);
        st.head.copy(this.target).sub(p);
        st.face.set(lp.x - p.x, 0, lp.y - p.z);
        st.speed = this.t < 1.5 ? 1.2 : DOWN_SPEED;
        st.arms = 'stream';
        st.surface = false;
        if (p.distanceTo(this.target) < 0.35) this.enter('bottom');
        break;
      }
      case 'bottom': {
        // 플레이트에 손을 대고 몸을 돌려요
        st.target.copy(this.target);
        st.head.set(0, -1, 0).lerp(this.face.set(0, 1, 0), Math.min(1, this.t / 2));
        st.face.set(lp.x - p.x, 0, lp.y - p.z);
        st.speed = 0.3;
        st.arms = 'reach';
        if (this.t > 2.2) this.enter('up');
        break;
      }
      case 'up': {
        // 줄을 따라 올라와요. 마중 나온 내가 옆에 있으면 나란히
        st.target.set(along.x, -0.2, along.z);
        st.head.set(0, 1, 0);
        st.face.set(lp.x - p.x, 0, lp.y - p.z);
        st.speed = UP_SPEED;
        st.arms = 'stream';
        st.surface = true;
        if (!this.met && b.depth > 1.2 && b.position.distanceTo(p) < 2.2) {
          this.met = true;
          this.onEvent?.('met');
        }
        if (p.y > -0.75) this.enter('surface');
        break;
      }
      case 'surface': {
        // 수면에 올라와 숨을 쉬고 OK
        st.target.copy(this.rest);
        st.head.set(0, 1, 0);
        st.face.copy(b.position).sub(p).setY(0);
        st.speed = 0.6;
        st.arms = 'rest';
        st.surface = true;
        if (this.t > 0.6 && this.t - dt <= 0.6) {
          this.buddy.ok();
          this.rounds++;
          this.onRound?.({
            time: this.diveT,
            depth: this.plate,
            watched: this.diveT > 0 ? 1 - this.lostT / this.diveT : 1,
            lost: this.lostT,
            met: this.met,
            myDepth: this.myDepth,
          });
        }
        if (this.t > 3) this.enter('rest');
        break;
      }
    }

    // 해솔이 물속에 있는 동안: 눈으로 따라가는지 봐요
    const under = this.state === 'down' || this.state === 'bottom' || this.state === 'up';
    if (under) {
      this.diveT += dt;
      // 마중해서 바로 곁(3m 안)에 있으면 위를 봐도 함께 있는 거예요
      const beside = this.met && b.position.distanceTo(p) < 3;
      if (!beside && this.angleToHaesol() > LOOK_LIMIT) {
        this.lostRun += dt;
        if (this.lostRun > LOST_GRACE) {
          this.lostT += dt;
          if (this.lostRun - dt <= LOST_GRACE) this.onEvent?.('lost');
        }
      } else this.lostRun = 0;
    } else this.lostRun = 0;

    // 마중 갔다가 수면에 다시 오면 떠서 쉬어요
    if (b.mode === 'swim' && b.depth < 0.25 && (!this.holding || b.velocity.y > 0) && this.state !== 'up') {
      b.mode = 'float';
      b.kicking = false;
      b.pitchTarget = -0.35;
    }
  }

  /** 내 시선과 해솔 사이 각도 (라디안) */
  private angleToHaesol() {
    const to = this.tmp.copy(this.buddy.position).sub(this.body.position).normalize();
    const f = this.body.facing(this.face);
    return Math.acos(THREE.MathUtils.clamp(to.dot(f), -1, 1));
  }

  /** 해솔이 화면 어느 쪽에 있는지 (놓쳤을 때 알려줘요) */
  private whereIsHaesol() {
    const to = this.tmp.copy(this.buddy.position).sub(this.body.position);
    const f = this.body.facing(this.face);
    const right = new THREE.Vector3(-f.z, 0, f.x).normalize();
    const side = to.dot(right);
    const vertical = to.y - f.y * to.length();
    if (Math.abs(vertical) > Math.abs(side)) return vertical < 0 ? '아래' : '위';
    return side > 0 ? '오른쪽' : '왼쪽';
  }

  private clock() {
    const s = Math.floor(this.diveT);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  caption(): Caption | null {
    const d = this.haesolDepth;
    const info = `해솔 ${d.toFixed(1)}m · ${this.clock()}`;
    const b = this.body;
    switch (this.state) {
      case 'breathe': {
        const left = Math.max(0, Math.ceil(BREATHE_SECONDS - this.t));
        return { text: `해솔이 숨 고르는 중이에요 · ${left}초 뒤 내려가요. 내려가면 끝까지 눈으로 따라가요` };
      }
      case 'rest':
        return { text: '해솔이 수면에서 쉬는 중이에요. 쉬고 나면 다시 내려가요' };
      case 'surface':
        return { text: '해솔이 올라왔어요. 숨 쉬고 OK 사인을 하는지 봐요' };
    }
    if (this.lostRun > LOST_GRACE) return { text: `해솔을 놓쳤어요! ${this.whereIsHaesol()}쪽을 봐요`, tone: 'warn' };
    if (b.mode === 'swim') {
      if (this.met) return { text: `${info} · 나란히 올라가요. 위를 보고 누르고 있어요`, key: 'hold' };
      return { text: `${info} · 해솔 쪽을 보고 누르고 있으면 다가가요`, key: 'hold' };
    }
    if (this.state === 'up' && this.canMeet) return { text: `${info} · 지금 마중 나가요! 해솔 쪽을 보고 누르고 있어요`, key: 'hold', tone: 'do' };
    if (this.state === 'up') return { text: `${info} · 올라오고 있어요. 1/3쯤 오면 마중 나가요` };
    if (this.state === 'bottom') return { text: `${info} · 플레이트에 닿았어요` };
    return { text: `${info} · 눈으로 따라가요` };
  }
}
