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
 * - 수면에 오면 해솔의 수면 프로토콜(후크 호흡 → 마스크 → OK)을 끝까지 보고 판단해요
 * - 두 번째 판부터 한 번은 해솔에게 삼바가 와요: 붙잡고 → 얼굴을 물 밖으로 → 숨 쉬라고 말 걸기.
 *   삼바가 온 날은 더 들어가지 않아요
 */
export type WatchState = 'breathe' | 'down' | 'bottom' | 'up' | 'surface' | 'samba' | 'rest' | 'done';

/** 수면에서 내 판단 */
export type WatchJudge = 'ok' | 'early' | 'missed' | 'cautious' | 'helped' | 'late-help';

/** 판단 버튼을 보여줄 곳 (Overlay) */
export interface ChoiceUI {
  showChoices(kicker: string, items: { id: string; label: string }[], hint: string): void;
  updateChoices(done: string[], frac: number, hint?: string): void;
  hideChoices(): void;
}

const NORMAL_CHOICES = [
  { id: 'w-ok', label: '괜찮아요 · OK 확인' },
  { id: 'w-help', label: '붙잡아 도와요' },
];
const SAMBA_STEPS = ['w-hold', 'w-face', 'w-talk'];
const SAMBA_CHOICES = [
  { id: 'w-hold', label: '붙잡기' },
  { id: 'w-face', label: '얼굴을 물 밖으로' },
  { id: 'w-talk', label: '"숨 쉬어!"' },
];
const JUDGE_SECONDS = 15;
/** 해솔의 수면 프로토콜 (올라온 뒤 초): 후크 호흡 세 번 → 마스크 → OK */
const HOOK_AT = [0.6, 1.7, 2.8];
const MASK_AT = 3.9;
const OK_AT = 5.0;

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
  /** 수면에서 내 판단 */
  judge: WatchJudge;
  /** 이번 판에 삼바가 왔는지 */
  samba: boolean;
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
  private t2 = 0;
  rounds = 0;
  /** 수면 판단 */
  private judge: WatchJudge | null = null;
  private sambaRound = false;
  private sambaDone = false;
  private steps: string[] = [];
  private sambaT = 0;
  /** 이 판에 삼바가 오게 (확인용) */
  forceSamba = false;
  /** 한 판이 끝나 해솔이 수면에서 OK 하면 불러요 */
  onRound?: (r: WatchRound) => void;
  /** 처음 일어난 일 (수칙을 알려줄 때) */
  onEvent?: (e: 'start' | 'met' | 'lost' | 'ok-seen' | 'samba' | 'samba-end') => void;
  /** 잠깐 띄울 말 */
  onSay?: (text: string, warn?: boolean) => void;

  constructor(
    private body: DiverBody,
    private buddy: Buddy,
    private ui: ChoiceUI,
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
    this.ui.hideChoices();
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
      this.judge = null;
      this.steps = [];
      // 두 번째 판부터 반쯤, 늦어도 세 번째 판엔 한 번 삼바가 와요 (하루에 한 번)
      this.sambaRound = this.forceSamba || (!this.sambaDone && this.rounds >= 1 && (this.rounds >= 2 || Math.random() < 0.5));
    }
    if (s === 'surface') this.ui.showChoices('해솔의 수면 프로토콜 · 끝까지 보고 판단해요', NORMAL_CHOICES, '후크 호흡 → 마스크 → OK 사인을 하는지 봐요');
    if (s === 'samba') {
      this.sambaT = 0;
      this.t2 = 0;
      this.ui.showChoices('삼바! · 순서대로 도와요', SAMBA_CHOICES, '붙잡기 → 얼굴을 물 밖으로 → 숨 쉬라고 말하기');
    }
    if (s === 'rest' || s === 'done') this.ui.hideChoices();
  }

  /** 판단 버튼 (1, 2, 3 키도 돼요) */
  choose(id: string) {
    if (this.state === 'surface' && !this.judge) {
      if (id === 'w-ok') {
        if (this.t < OK_AT + 0.2) {
          this.judge = null;
          this.ui.updateChoices([], 1 - this.t / JUDGE_SECONDS, '아직이에요. OK 사인을 볼 때까지 지켜봐요');
          this.early = true;
          return;
        }
        this.finish(this.early ? 'early' : 'ok');
      } else if (id === 'w-help') {
        this.finish('cautious');
      }
      return;
    }
    if (this.state === 'samba') {
      const want = SAMBA_STEPS[this.steps.length];
      if (id !== want) {
        this.ui.updateChoices(this.steps, 1 - this.sambaT / JUDGE_SECONDS, want === 'w-hold' ? '먼저 붙잡아요' : want === 'w-face' ? '다음은 얼굴이 물에 잠기지 않게' : '이제 숨 쉬라고 말해요');
        return;
      }
      this.steps.push(id);
      if (id === 'w-talk') this.onSay?.('숨 쉬어! 숨 쉬어, 해솔!');
      this.ui.updateChoices(this.steps, 1 - this.sambaT / JUDGE_SECONDS, this.steps.length < 3 ? undefined : '해솔이 숨을 쉬어요');
    }
  }
  private early = false;

  /** 수면 판단이 끝났어요: 결과를 알리고 쉬러 가요 */
  private finish(judge: WatchJudge) {
    this.judge = judge;
    this.early = false;
    this.ui.hideChoices();
    if (judge === 'ok' || judge === 'early') this.onEvent?.('ok-seen');
    this.rounds++;
    this.onRound?.({
      time: this.diveT,
      depth: this.plate,
      watched: this.diveT > 0 ? 1 - this.lostT / this.diveT : 1,
      lost: this.lostT,
      met: this.met,
      myDepth: this.myDepth,
      judge,
      samba: this.sambaRound,
    });
    if (this.sambaRound) {
      this.sambaDone = true;
      this.onEvent?.('samba-end');
      this.enter('done');
    } else this.enter('rest');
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
        // 수면에 올라와 후크 호흡 → 마스크 → OK (내 쪽을 보며). 삼바가 오는 판엔 첫 호흡 뒤 몸이 떨려요
        st.target.copy(this.rest);
        st.head.set(0, 1, 0);
        st.face.copy(b.position).sub(p).setY(0);
        st.speed = 0.6;
        st.arms = 'rest';
        st.surface = true;
        if (this.sambaRound && this.t > 1.3) {
          this.enter('samba');
          this.onEvent?.('samba');
          break;
        }
        // 후크 호흡: 숨을 들이켜며 몸이 살짝 솟아요
        for (const at of HOOK_AT) if (this.t > at && this.t - at < 0.5) st.target.y += 0.12;
        if (this.t > OK_AT && this.t - dt <= OK_AT) this.buddy.ok();
        if (this.t > OK_AT + 2 && Math.floor(this.t) !== Math.floor(this.t - dt)) this.buddy.ok();
        if (!this.judge) {
          this.ui.updateChoices([], 1 - this.t / JUDGE_SECONDS);
          if (this.t > JUDGE_SECONDS) this.finish('missed');
        }
        break;
      }
      case 'samba': {
        // 삼바: 떨리고 고개가 떨어져요. 붙잡으면 내 앞으로, 얼굴을 들면 고개가 뒤로, 말을 걸면 숨을 쉬고 돌아와요
        this.sambaT += dt;
        const held = this.steps.includes('w-hold');
        const faceUp = this.steps.includes('w-face');
        const talked = this.steps.includes('w-talk');
        const f = b.facing(this.face).setY(0).normalize();
        if (held) st.target.copy(b.position).addScaledVector(f, 1.1).setY(faceUp ? -0.3 : -0.5);
        else st.target.copy(this.rest).setY(-0.68);
        const shake = talked ? 0 : 1;
        st.target.x += Math.sin(this.sambaT * 23) * 0.03 * shake;
        st.target.z += Math.cos(this.sambaT * 19) * 0.03 * shake;
        st.head.set(Math.sin(this.sambaT * 2.1) * 0.5 * shake, 1, faceUp ? -0.35 : 0.55 * shake);
        st.face.copy(b.position).sub(p).setY(0);
        st.speed = held ? 2.5 : 0.9;
        st.arms = 'rest';
        st.surface = true;
        if (!talked) this.ui.updateChoices(this.steps, 1 - this.sambaT / JUDGE_SECONDS);
        // 말을 걸고 1.5초 뒤 숨을 크게 쉬고 OK
        if (talked) {
          this.t2 += dt;
          if (this.t2 > 1.5 && this.t2 - dt <= 1.5) this.buddy.ok();
          if (this.t2 > 3) this.finish('helped');
        } else if (this.sambaT > JUDGE_SECONDS) {
          // 아무도 돕지 않아도 이번엔 스스로 돌아와요 (무섭지 않게)
          this.buddy.ok();
          this.finish('late-help');
        }
        break;
      }
      case 'done': {
        st.target.copy(this.rest);
        st.head.set(0, 1, 0);
        st.face.copy(b.position).sub(p).setY(0);
        st.speed = 0.6;
        st.arms = 'rest';
        st.surface = true;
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
      case 'surface': {
        const hook = Math.max(1, HOOK_AT.filter((a) => this.t > a).length);
        if (this.t < MASK_AT) return { text: `해솔: 후크 호흡 ${hook}/3 · 숨을 크게 들이켜요` };
        if (this.t < OK_AT) return { text: '해솔: 마스크를 벗어요 · 얼굴이 보여요' };
        return { text: '해솔: OK 사인! 확인했으면 "괜찮아요"를 눌러요' };
      }
      case 'samba': {
        if (this.steps.includes('w-talk')) return { text: '해솔이 숨을 쉬어요. 곁에서 계속 지켜봐요' };
        return { text: '해솔의 몸이 떨리고 고개가 떨어져요. 삼바예요! 순서대로 도와요', tone: 'warn' };
      }
      case 'done':
        return { text: '삼바가 온 날은 더 들어가지 않아요. 오늘 버디 연습은 여기까지예요' };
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
