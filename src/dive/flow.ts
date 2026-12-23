import { floatTalk } from './talk';
import { restTalk } from './talk';
import type { PhotoSubject } from '../photos';
import { checkGoals, todayGoals } from '../goals';
import * as THREE from 'three';
import { RARE, type RareDef } from '../sea/rare';
import { HEALTH_NAMES, PLANT_PER_DIVE, healthRose, refreshClarity } from '../health';
import { SoundEngine } from '../audio/sound';
import { ruleById } from '../data';
import { journey, reach } from '../journey';
import { checkBadges } from '../badges';
import { bestHold } from '../progress';
import { addLog, dayKey, learnRule, persist, recordDive, save, today, type LogEntry } from '../save';
import { DiverBody, FLOAT_EYE } from '../sea/diver';
import type { Buddy } from '../sea/buddy';
import { KELP_VALLEY, LINES, type DiveLine } from '../sea/scene';
import { pickedLevel } from '../badges';
import { PINNACLE } from '../sea/reef';
import { ROUGH } from '../seas';
import { Splash } from '../sea/splash';
import type { HandsState } from '../sea/hands';
import { Overlay, PROTOCOL_STEPS } from '../ui/overlay';
import { BuddyWatch, type WatchRound } from './watch';

/**
 * 다이빙 한 번의 흐름 (Lv.1 기준)
 *
 *  breathe ──입수──▶ dive ──수면──▶ protocol ──▶ breathe (휴식)
 *                     └──숨 바닥──▶ blackout ──▶ breathe (긴 휴식)
 *
 * 버디 해솔: 브리드업 때 옆에서 OK, 내가 내려가면 수면에서 지켜보고,
 * 깊이 다녀오면 마지막 구간을 마중 나오고, 블랙아웃이면 데리고 올라와요.
 *
 * 숨 여유는 숫자로 보여주지 않아요. 몸의 신호(움찔, 좁아지는 시야)로만 느껴요.
 *
 * 펀다이빙(fun)은 규칙 없이 놀기: 물속에서 바로 시작하고, 이퀄라이징·숨·수면 프로토콜이 없어요.
 * 해솔은 옆에서 같이 헤엄치고, 멈춤 메뉴에서 끝내면 "오늘 만난 친구"를 보여줘요.
 *
 * 물질(haenyeo)은 제주 바다에서 해녀처럼: 테왁을 잡고 짧게 숨 고르고, 내려가 성게·소라를 따요.
 * 작은 건 놓아주고, 올라오면 수면 프로토콜 대신 숨비소리('호오이')로 숨을 되찾아요.
 *
 *  breathe ──입수──▶ dive (따기) ──수면──▶ sumbi ──숨비소리──▶ breathe (잠깐 쉬기)
 */
/** 그냥 떠 있기: 들이쉬고 내쉬는 시간 (초) */
const FLOAT_IN = 4;
const FLOAT_OUT = 6;

export type Phase = 'intro' | 'breathe' | 'dive' | 'protocol' | 'blackout' | 'fun' | 'sumbi' | 'watch' | 'float';
export type DiveMode = 'free' | 'fun' | 'haenyeo' | 'buddy' | 'float';

/** 그냥 떠 있기를 마쳤을 때 */
export interface FloatSummary {
  time: number;
  /** 숨을 원에 맞춘 정도 (0~1, 평균) */
  calm: number;
}

/** 펀다이빙을 끝냈을 때 */
export interface FunSummary {
  time: number;
  /** 이번에 처음 만난 물고기 */
  fish: string[];
  /** 주운 쓰레기 수 */
  litter: number;
  /** 낚싯줄에 걸린 거북을 풀어 줬는지 */
  freed: boolean;
}

/** 물질을 마쳤을 때 */
export interface HaenyeoSummary {
  time: number;
  /** 들어간 횟수 */
  dives: number;
  /** 오늘 망사리 (종 id → 개수) */
  net: Record<string, number>;
  /** 이번에 처음 만난 물고기 */
  fish: string[];
}

/**
 * 화면 아래 "지금 할 일" 자막 한 줄.
 * key는 누를 것 (hold: 숨·핀킥, go: 입수, eq: 이퀄라이징). 화면에서 키 이름이나 버튼 이름으로 바꿔 보여줘요.
 * warn은 몸이 보내는 위험 신호라 안내 자막을 꺼도 보여요.
 */
export interface Caption {
  text: string;
  key?: 'hold' | 'go' | 'eq' | 'pick' | 'care';
  /** name은 바라보는 물고기 이름 */
  tone?: 'do' | 'say' | 'warn' | 'name';
}

/** 다이빙 한 번이 끝났을 때 보여주는 "오늘 본 바다" */
export interface DiveSummary {
  /** 몇 번째 다이빙인지 */
  number: number;
  maxDepth: number;
  diveTime: number;
  /** 최고 수심을 새로 넘었는지 */
  best: boolean;
  /** 숨 참기 기록을 새로 넘었는지 (깔끔하게 올라왔을 때만), 넘기 전 기록 (초) */
  holdBest: boolean;
  prevHold: number;
  /** 이번 다이빙에서 처음 만난 물고기와 처음 배운 수칙 */
  fish: string[];
  rules: string[];
  result: 'clean' | 'late' | 'blackout';
}

// ── Lv.1 숫자들 ───────────────────────────────────────
const INHALE = 4;
const EXHALE = 6;
const FIRST_CYCLES = 3;
/**
 * 귀 속 공기가 이만큼(14%) 눌리면 아파요.
 * 물은 10m마다 1기압씩 늘어서, 수면 근처는 약 1.6m, 5m에선 약 2.4m, 9m에선 약 3.1m 내려가면 아파요.
 * 얕을수록 압력이 빨리 변해서 자주 해야 하는 실제 원리를 따라요
 */
const EAR_LIMIT = 0.14;
/** 수심 d(m)에서의 압력 (기압) */
const pressure = (d: number) => 1 + Math.max(0, d) / 10;
/** 가만히 있을 때 숨이 바닥나기까지 (초). 레벨이 오를수록 숨 참는 힘이 늘어서 더 길어요 */
const O2_SECONDS = { 1: 58, 2: 95, 3: 135 } as const;
/** Lv.2·3: 이 수심부터 프리폴로 가라앉아요 (m) */
const FREEFALL_AT = 11;
/** Lv.3 마우스필: 이 사이에서 이퀄라이징하면 볼에 공기를 채워요. 더 깊으면 마우스필 없이는 귀를 못 맞춰요 (m) */
const MOUTHFILL_FROM = 16;
const MOUTHFILL_BY = 24;
/** 이 아래로 숨이 줄면 횡격막 수축이 와요 */
const CONTRACTION_AT = 0.42;
/** 이 아래로 숨이 줄면 시야가 좁아져요 */
const TUNNEL_AT = 0.25;
const PROTOCOL_SECONDS = 15;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(x, 0, 1));

export class DiveFlow {
  phase: Phase = 'intro';
  paused = false;
  holding = false;
  wrist = false;

  /** 프리다이빙 레벨과 그 줄 */
  level: 1 | 2 | 3 = 1;
  line: DiveLine = LINES[0];
  private freefallShown = false;
  /** 이번 다이빙에 마우스필을 했는지 */
  private mouthFilled = false;

  // 숨
  o2 = 1;
  private quality = 0.5;

  // 브리드업과 휴식
  private cycleT = 0;
  private cycles = 0;
  private needCycles = FIRST_CYCLES;
  private restLeft = 0;
  private syncTime = 0;
  private totalTime = 0;
  private presses: number[] = [];
  private clock = 0;
  private lastInhale: boolean | null = null;

  // 물속
  diveTime = 0;
  private eqBase = 0;
  private pain = false;
  private wentUnder = false;
  private maxDepth = 0;
  private nextContraction = 0;
  private equalizeT = 0;
  private lastMetersShown = false;

  // 수면 프로토콜과 블랙아웃
  private protocolLeft = 0;
  private protocolDone: string[] = [];
  private okT = 0;
  private maskT = 0;
  private blackoutT = 0;
  private rescue: 'fade' | 'reach' | 'carry' | 'wake' | 'done' = 'done';
  private buddyOkGiven = false;
  private met = false;

  // 이번 다이빙 기록
  private fishAtGo = 0;
  private rulesAtGo = 0;
  /** 펀다이빙·물질 한 번 동안 가장 깊이 간 곳 (일지) */
  private logDepth = 0;
  private summaryT = 0;
  private result: DiveSummary['result'] = 'clean';
  /** 이번 다이빙에 난파선 둘레를 다녀왔는지 (일지에 남겨요) */
  private wreckSeen = false;
  /** 이번에 켈프 숲에 들어가 봤는지 */
  private kelpSeen = false;
  private openingT = 0;
  /** 너울이 높아 오늘은 들어가지 않기로 했는지 */
  private calledOff = false;
  private waveT = 0;
  /** 다이빙이 끝나면 불러요 */
  onDiveEnd?: (s: DiveSummary) => void;
  /** 펀다이빙을 끝내면 불러요 */
  onFunEnd?: (s: FunSummary) => void;
  onFloatEnd?: (s: FloatSummary) => void;
  private funT = 0;

  // 물질
  private haenyeo = false;
  /** 망사리에 담은 것 (종 id → 개수) */
  readonly net: Record<string, number> = {};
  /** 이번에 들어가서 딴 개수 */
  private caught = 0;
  /** 손 닿는 곳에 있는 것 (바깥에서 매 프레임 알려줘요) */
  pickable: { name: string; small: boolean } | null = null;

  // 바다 지키기 (펀다이빙)
  /** 손 닿는 쓰레기·거북 (바깥에서 매 프레임 알려줘요). home은 안에 사는 친구 */
  care: { name: string; home: string | null; turtle: boolean; left?: number; plot?: { kind: 'empty' | 'coral'; stage: number } } | null = null;
  /** 이번에 주운 쓰레기 수 */
  private litter = 0;
  /** 이번에 심은 산호 조각 수 */
  private planted = 0;
  private freed = false;
  private sumbiT = 0;
  private sumbiHeld = false;
  /** 숨비소리를 낼 때 불러요 (테왁 쪽 소리, 화면 효과) */
  onSumbi?: () => void;
  /** 물질 중 삼촌이 한마디 할 일 */
  onMulgil?: (e: 'letgo' | 'greed') => void;
  /** 물질을 마치면 불러요 */
  onHaenyeoEnd?: (s: HaenyeoSummary) => void;
  private mulT = 0;
  private mulDives = 0;

  /** 마스크를 쓰고 있는지 (수면 프로토콜에서 벗고, 입수할 때 다시 써요) */
  maskOn = true;
  /** 잠깐 띄우는 말 (해솔 마중, 위험 구간 등). lock초 동안 기본 안내 대신 보여요 */
  private said: Caption | null = null;
  private hintLock = 0;

  constructor(
    private body: DiverBody,
    private sound: SoundEngine,
    private splash: Splash,
    private ui: Overlay,
    private buddy: Buddy,
  ) {
    this.watch = new BuddyWatch(body, buddy, ui);
    this.watch.onEvent = (e) => this.onWatchEvent(e);
    this.watch.onSay = (text, warn) => this.say({ text, tone: warn ? 'warn' : 'say' }, 2.5);
    this.watch.onRound = (r) => this.onWatchRound(r);
  }

  /** 버디 되기: 해솔이 내려가고 내가 지켜봐요 */
  private watch: BuddyWatch;

  // ── 바깥에서 부르는 것들 ─────────────────────────────
  /** 지금 모드 (펀다이빙 중이면 fun) */
  get mode(): DiveMode {
    return this.phase === 'fun' ? 'fun' : this.phase === 'watch' ? 'buddy' : this.phase === 'float' ? 'float' : this.haenyeo ? 'haenyeo' : 'free';
  }

  begin(mode: DiveMode = 'free') {
    this.clearDive();
    // 너울이 높은 날은 어떤 다이빙도 하지 않아요. 수면에서 바다를 바라보기만 해요
    if (ROUGH) mode = 'free';
    this.haenyeo = mode === 'haenyeo';
    if (mode === 'fun') {
      this.beginFun();
      return;
    }
    if (mode === 'haenyeo') {
      this.beginHaenyeo();
      return;
    }
    if (mode === 'float') {
      this.beginFloat();
      return;
    }
    if (mode === 'buddy') {
      this.setPhase('watch');
      this.watch.begin(LINES[0]);
      reach(1);
      return;
    }
    this.body.neutral = false;
    this.level = pickedLevel();
    this.line = LINES[this.level - 1];
    this.body.sinkBelow = this.level >= 2 ? FREEFALL_AT : null;
    // 그 레벨 줄 옆 수면에서 시작해요 (다른 줄에 있었거나 멀리 헤엄쳐 갔으면 옮겨요)
    const b = this.body;
    const lp = this.line.pos;
    if (Math.hypot(b.position.x - lp.x, b.position.z - lp.y) > 5) {
      b.position.set(lp.x + 1.4, FLOAT_EYE, lp.y + 0.8);
      b.velocity.set(0, 0, 0);
      b.mode = 'float';
    }
    b.faceLine(lp);
    this.buddy.appear(this.body);
    reach(1);
    this.enterBreathe(FIRST_CYCLES, 0);
    if (ROUGH) {
      this.callOff();
      return;
    }
    this.ui.toast('해솔', '오늘 버디는 나예요', '내가 수면에서 지켜볼게요. 준비되면 OK 사인 보낼게요.');
    // 알림이 한꺼번에 쌓이면 폰에선 화면을 가려서, 수칙은 조금 뒤에 알려줘요
    setTimeout(() => {
      if (!this.haenyeo) this.learn('buddy');
    }, 4500);
  }

  /** 오늘은 들어가지 않아요: 해솔이 바다를 보고 다이빙을 접어요 */
  private callOff() {
    this.calledOff = true;
    this.waveT = 4;
    this.ui.modal(
      '해솔',
      '오늘은 들어가지 않아요',
      [
        '너울이 높고 바람이 세요. 이런 날은 수면에서 숨을 고르기도, 내가 너를 지켜보기도 어려워요.',
        '잠깐 떠서 바다가 어떤지 느껴 봐요. 다른 날씨는 메뉴에서 고를 수 있어요.',
      ],
      '알겠어요',
      () => {
        const isNew = learnRule('read-the-sea');
        const rule = ruleById('read-the-sea');
        if (isNew && rule) this.ui.toast('강사 한마디', rule.title, rule.body, 'rule');
        const got = checkBadges();
        for (const b of got) this.ui.toast('새 배지', `${b.icon} ${b.title}`, b.how, 'badge');
      },
    );
  }

  hold(on: boolean) {
    if (this.phase === 'watch' && !this.paused) {
      this.holding = on;
      this.watch.hold(on);
      return;
    }
    if (this.phase === 'sumbi' && !this.paused) {
      // 숨비소리: 누르고 있다가 떼면 '호오이'
      if (on) this.sumbiHeld = true;
      else if (this.sumbiHeld) this.sumbi();
    }
    if (on && !this.holding && this.phase === 'breathe') this.presses.push(this.clock);
    this.holding = on;
    this.body.kicking = on && (this.phase === 'dive' || this.phase === 'fun');
  }

  /** 모드를 바꿀 때 하던 다이빙의 흔적(블랙아웃 화면, 귀 통증 등)을 지워요 */
  private clearDive() {
    this.watch.stop();
    this.ui.setCalm(0);
    this.calledOff = false;
    this.wreckSeen = false;
    this.kelpSeen = false;
    this.rescue = 'done';
    this.ui.setBlackout(0, 300);
    this.sound.setBlackout(0);
    this.pain = false;
    this.body.blockDown = false;
    this.body.pitchTarget = null;
    this.o2 = 1;
    this.summaryT = 0;
    this.maskOn = true;
    this.said = null;
    this.hintLock = 0;
  }

  private beginFun() {
    const b = this.body;
    b.sinkBelow = null;
    b.mode = 'swim';
    b.neutral = true;
    b.velocity.set(0, 0, 0);
    // 수면 근처였다면 3m 아래, 줄 옆에서 산호 기둥을 바라보며 시작해요 (줄에 막히지 않게)
    if (b.position.y > -1.5) {
      b.position.set(1.4, -3, 0.8);
      b.yaw = Math.atan2(-(PINNACLE.x - b.position.x), -(PINNACLE.z - b.position.z));
      b.pitch = -0.15;
    }
    this.buddy.appear(b);
    this.buddy.position.copy(b.position).add(new THREE.Vector3(1.2, -0.3, -0.6));
    this.buddy.mode = 'follow';
    this.splash.setUnder(true);
    this.funT = 0;
    this.litter = 0;
    this.freed = false;
    this.planted = 0;
    this.care = null;
    this.diveTime = 0;
    this.fishAtGo = save.fish.length;
    this.rulesAtGo = save.rules.length;
    this.logDepth = 0;
    this.setPhase('fun');
    journey.funDives++;
    if (!save.funSeen) {
      save.funSeen = true;
      persist();
      this.ui.toast('펀다이빙', '게임 속 상상 바다예요', '실제 바다에선 이퀄라이징과 버디, 숨 관리가 꼭 필요해요. 여기선 마음껏 헤엄쳐요.');
    } else {
      this.ui.toast('해솔', '같이 둘러보자', '천천히 따라갈게요.');
    }
  }

  private beginHaenyeo() {
    const b = this.body;
    b.sinkBelow = null;
    b.neutral = false;
    // 바위 덩이가 모인 쪽 수면에서 시작해요
    b.mode = 'float';
    b.position.set(3, FLOAT_EYE, 4);
    b.velocity.set(0, 0, 0);
    b.yaw = Math.atan2(-(PINNACLE.x - b.position.x), -(PINNACLE.z - b.position.z));
    this.buddy.appear(b);
    for (const k of Object.keys(this.net)) delete this.net[k];
    this.mulT = 0;
    this.mulDives = 0;
    this.fishAtGo = save.fish.length;
    this.rulesAtGo = save.rules.length;
    this.logDepth = 0;
    // 해녀는 짧게 숨 고르고 자주 들어가요
    this.enterBreathe(1, 0);
    if (!save.haenyeoSeen) {
      save.haenyeoSeen = true;
      persist();
      this.ui.toast('물질', '해녀처럼 성게와 소라를 따 봐요', '실제 바다에선 어촌계 해녀만 해산물을 딸 수 있어요. 해녀는 장갑과 갈고리(골갱이)로 따요.');
    } else {
      this.ui.toast('해솔', '오늘도 물질하러 가요', '테왁 옆에서 지켜볼게요.');
    }
  }

  /** 물질: 손 닿는 것을 망사리에 담았어요 */
  addCatch(id: string, name: string) {
    this.net[id] = (this.net[id] ?? 0) + 1;
    this.caught++;
    this.sound.pop();
    // 숨이 모자란데도 따고 있으면: 물숨
    if (this.o2 < CONTRACTION_AT) {
      this.learn('no-greed');
      this.onMulgil?.('greed');
      this.say({ text: '물숨 조심! 욕심내지 말고 지금 올라가요', key: 'hold', tone: 'warn' }, 3);
    } else this.say({ text: `${name} 하나 망사리에 담았어요` }, 1.6);
  }

  /** 물질: 작아서 놓아줬어요 */
  letGo(name: string) {
    this.learn('small-let-go');
    this.onMulgil?.('letgo');
    this.say({ text: `작은 ${name}는 바다에 돌려줘요` }, 2);
  }

  get netTotal() {
    return Object.values(this.net).reduce((t, n) => t + n, 0);
  }

  /** 물질 마치기 (멈춤 메뉴에서): 오늘 망사리를 저장하고 보여줘요 */
  endHaenyeo() {
    if (!this.haenyeo || this.phase === 'intro') return;
    for (const [id, n] of Object.entries(this.net)) save.catch[id] = (save.catch[id] ?? 0) + n;
    save.mulgilDays++;
    persist();
    const summary: HaenyeoSummary = { time: this.mulT, dives: this.mulDives, net: { ...this.net }, fish: save.fish.slice(this.fishAtGo) };
    this.log({
      mode: 'haenyeo',
      depth: this.logDepth,
      sec: this.mulT,
      fish: summary.fish,
      rules: save.rules.slice(this.rulesAtGo),
      dives: this.mulDives,
      net: summary.net,
    });
    this.clearDive();
    this.setPhase('intro');
    this.body.kicking = false;
    this.haenyeo = false;
    this.onHaenyeoEnd?.(summary);
  }

  // ── 그냥 떠 있기 ─────────────────────────────────────
  private floatT = 0;
  private calm = 0;
  private calmSum = 0;
  private floatTalkT = 0;
  private floatTalkNext = 0;
  private floatLines: string[] = [];
  private calmSaid = false;

  /** 수면에 누워 하늘을 보며 느린 원에 맞춰 숨만 쉬어요 */
  private beginFloat() {
    const b = this.body;
    b.sinkBelow = null;
    b.neutral = false;
    b.mode = 'float';
    b.velocity.set(0, 0, 0);
    // 줄과 부표에서 조금 떨어진 수면
    const lp = LINES[0].pos;
    if (b.position.y < FLOAT_EYE - 0.1 || Math.hypot(b.position.x - lp.x, b.position.z - lp.y) > 6) b.position.set(lp.x + 3, FLOAT_EYE, lp.y + 2.5);
    b.pitchTarget = 1.15;
    this.buddy.appear(b);
    this.buddy.mode = 'surface';
    this.splash.setUnder(false);
    this.floatT = 0;
    this.calm = 0;
    this.calmSum = 0;
    this.cycleT = 0;
    this.lastInhale = null;
    this.floatTalkT = 0;
    this.floatTalkNext = 9;
    this.floatLines = floatTalk();
    this.calmSaid = false;
    this.setPhase('float');
    this.ui.toast('해솔', '오늘은 그냥 떠 있어요', '내가 옆에 있을게요. 원에 맞춰 천천히 숨 쉬고, 하늘만 봐요.');
  }

  private tickFloat(dt: number) {
    this.floatT += dt;
    // 4초 들이쉬고 6초 내쉬어요 (브리드업보다 느리게)
    const period = FLOAT_IN + FLOAT_OUT;
    this.cycleT = (this.cycleT + dt) % period;
    const inhale = this.cycleT < FLOAT_IN;
    const scale = inhale ? 0.55 + 0.45 * ease(this.cycleT / FLOAT_IN) : 1 - 0.45 * ease((this.cycleT - FLOAT_IN) / FLOAT_OUT);
    if (inhale !== this.lastInhale) {
      this.lastInhale = inhale;
      this.sound.breathCue(inhale);
    }
    // 원에 맞춰 숨 쉬면 조금씩 차분해져요 (6초쯤에 걸쳐)
    const sync = inhale === this.holding ? 1 : 0;
    this.calm += (sync - this.calm) * Math.min(1, dt / 6);
    this.calmSum += this.calm * dt;
    this.body.breathLift = (scale - 0.55) / 0.45;
    this.ui.updateBreath(scale, inhale, `떠 있은 시간 ${Math.floor(this.floatT / 60)}:${String(Math.floor(this.floatT % 60)).padStart(2, '0')}`, false, true);
    this.ui.setCalm(this.calm);
    // 해솔이 가끔 한 마디
    this.floatTalkT += dt;
    if (this.calm > 0.85 && !this.calmSaid && this.floatT > 20) {
      this.calmSaid = true;
      this.ui.talk('해솔', '숨이 길어졌어요. 지금 이 느낌을 기억해 둬요.');
      this.floatTalkNext = this.floatTalkT + 30;
    } else if (this.floatTalkT >= this.floatTalkNext && this.floatLines.length) {
      this.ui.talk('해솔', this.floatLines.shift()!);
      this.floatTalkNext = this.floatTalkT + 35;
    }
  }

  /** 그냥 떠 있기 마치기 (멈춤 메뉴에서) */
  endFloat() {
    if (this.phase !== 'float') return;
    const calm = this.floatT > 0 ? this.calmSum / this.floatT : 0;
    this.log({ mode: 'float', depth: 0, sec: this.floatT, fish: [], rules: [], float: { calm } });
    this.ui.setCalm(0);
    this.body.pitchTarget = -0.25;
    this.setPhase('intro');
    this.onFloatEnd?.({ time: this.floatT, calm });
  }

  /** 펀다이빙 끝내기 (멈춤 메뉴에서) */
  endFun() {
    if (this.phase !== 'fun') return;
    save.funTime += this.funT;
    persist();
    const summary: FunSummary = { time: this.funT, fish: save.fish.slice(this.fishAtGo), litter: this.litter, freed: this.freed };
    if (this.litter) {
      save.cleaned = (save.cleaned ?? 0) + this.litter;
      persist();
    }
    this.log({
      mode: 'fun',
      depth: this.logDepth,
      sec: this.funT,
      fish: summary.fish,
      rules: save.rules.slice(this.rulesAtGo),
      ...(this.litter ? { litter: this.litter } : {}),
      ...(this.freed ? { freed: true } : {}),
      ...(this.planted ? { corals: this.planted } : {}),
    });
    this.care = null;
    this.setPhase('intro');
    this.body.kicking = false;
    this.onFunEnd?.(summary);
  }

  go() {
    if (this.phase !== 'breathe' || !this.ready || this.paused) return;
    this.quality = this.totalTime > 0 ? this.syncTime / this.totalTime : 0.5;
    this.setPhase('dive');
    reach(2);
    journey.dives++;
    this.maskOn = true;
    // 덕다이브: 고개를 숙이며 물속으로
    const b = this.body;
    b.mode = 'swim';
    b.pitchTarget = -1.3;
    b.position.y = 0.05;
    b.velocity.set(0, -1.0, 0);
    b.kicking = this.holding;
    this.diveTime = 0;
    this.eqBase = 0;
    this.pain = false;
    this.wentUnder = false;
    this.maxDepth = 0;
    this.nextContraction = 0;
    this.lastMetersShown = false;
    this.met = false;
    this.mouthFilled = false;
    this.fishAtGo = save.fish.length;
    this.rulesAtGo = save.rules.length;
    this.caught = 0;
    this.learn('one-up-one-down');
    this.hintLock = 0;
  }

  equalize() {
    if (this.phase !== 'dive' || this.paused || this.body.depth < 0.3) return;
    const ear = this.ear;
    this.equalizeT = 0.7;
    if (this.pain && ear > 0.8) {
      this.say({ text: '아직 아파요. 손을 놓아 조금 떠오른 뒤 다시', key: 'eq', tone: 'warn' }, 2.5);
      return;
    }
    // Lv.3 마우스필: 깊은 곳에선 폐의 공기를 끌어올 수 없어서, 그 전에 볼에 채워 둔 공기로 귀를 맞춰요
    if (this.level === 3 && !this.haenyeo && !this.mouthFilled) {
      const d = this.body.depth;
      if (d >= MOUTHFILL_BY) {
        this.say({ text: '폐가 눌려 공기를 끌어올 수 없어요. 조금 올라가 20m쯤에서 마우스필부터', key: 'eq', tone: 'warn' }, 3);
        this.learn('mouthfill');
        return;
      }
      if (d >= MOUTHFILL_FROM) {
        this.mouthFilled = true;
        this.say({ text: '마우스필: 볼에 공기를 채웠어요. 이제 이 공기로 귀를 맞춰요' }, 2.5);
        this.learn('mouthfill');
      }
    }
    this.sound.pop();
    if (ear >= 0.5) this.learn('equalize-early');
    // Lv.2: 깊은 곳에서 처음 이퀄라이징하면 방법을 알려줘요
    if (this.level >= 2 && !this.haenyeo && this.body.depth > 12) this.learn('deep-eq');
    this.eqBase = this.body.depth;
    if (this.pain) this.say({ text: '귀가 편해졌어요' }, 1.5);
    this.pain = false;
  }

  protocolStep(id: string) {
    if (this.phase === 'watch' && !this.paused) {
      this.watch.choose(id);
      return;
    }
    if (this.phase !== 'protocol' || this.paused) return;
    const want = PROTOCOL_STEPS[this.protocolDone.length];
    if (id !== want) {
      this.ui.updateProtocol(this.protocolDone, this.protocolLeft, '먼저 숨부터 쉬어요. 후크 호흡 → 마스크 → OK');
      return;
    }
    this.protocolDone.push(id);
    if (id === 'breathe') this.sound.breathe();
    if (id === 'mask') {
      this.maskT = 0.8;
      this.maskOn = false;
      this.splash.setUnder(false);
    }
    if (id === 'ok') this.okT = 1.4;
    this.ui.updateProtocol(this.protocolDone, this.protocolLeft);
    if (this.protocolDone.length === PROTOCOL_STEPS.length) {
      const inTime = this.protocolLeft > 0;
      reach(5);
      if (!inTime) journey.lateProtocol++;
      this.ui.toast('수면 프로토콜', inTime ? '화이트카드 · 잘 올라왔어요' : '조금 늦었지만 괜찮아요. 다음엔 바로 숨부터 쉬어요');
      this.learn('surface-protocol');
      this.buddy.ok();
      this.ui.toast('해솔', 'OK 확인했어요', '숨 고르면서 푹 쉬어요.');
      // 물속에 있던 시간의 두 배만큼 쉬어요 (15~60초)
      this.enterBreathe(1, clamp(this.diveTime * 2, 15, 60));
      this.learn('rest');
      // 해솔의 OK를 잠깐 본 뒤에 오늘 본 바다를 보여줘요
      this.result = inTime ? 'clean' : 'late';
      this.summaryT = 2.2;
    }
  }

  get ear() {
    // 마지막으로 이퀄라이징한 깊이의 압력에 맞춰진 귀 속 공기가 지금 얼마나 눌렸는지
    const squeeze = 1 - pressure(this.eqBase) / pressure(this.body.depth);
    return Math.max(0, squeeze) / EAR_LIMIT;
  }

  get ready() {
    if (this.calledOff) return false;
    return this.cycles >= this.needCycles && this.restLeft <= 0;
  }

  handsState(): HandsState {
    return {
      under: this.body.position.y < 0,
      kicking: this.body.kickLevel,
      equalizing: this.equalizeT > 0,
      wrist: this.wrist,
      ok: this.okT > 0,
      mask: this.maskT > 0,
      depth: this.body.depth,
      diveTime: this.phase === 'dive' || this.phase === 'fun' ? this.diveTime : 0,
    };
  }

  // ── 매 프레임 ───────────────────────────────────────
  update(dt: number) {
    if (this.paused) return;
    this.clock += dt;
    this.hintLock = Math.max(0, this.hintLock - dt);
    this.equalizeT = Math.max(0, this.equalizeT - dt);
    this.okT = Math.max(0, this.okT - dt);
    if (this.summaryT > 0) {
      this.summaryT -= dt;
      if (this.summaryT <= 0) this.finishDive();
    }
    this.maskT = Math.max(0, this.maskT - dt);

    if (this.phase === 'breathe') this.tickBreathe(dt);
    else if (this.phase === 'float') this.tickFloat(dt);
    else if (this.phase === 'dive') this.tickDive(dt);
    else if (this.phase === 'protocol') this.tickProtocol(dt);
    else if (this.phase === 'blackout') this.tickBlackout(dt);
    else if (this.phase === 'sumbi') this.tickSumbi(dt);
    else if (this.phase === 'watch') this.watch.tick(dt);
    else if (this.phase === 'fun') {
      this.funT += dt;
      // 손목 시계는 물속에 있는 동안만 시간이 가요
      this.diveTime = this.body.depth > 0.3 ? this.diveTime + dt : 0;
      this.checkKelp();
    }
    if (this.haenyeo) this.mulT += dt;
    if (this.phase !== 'intro') this.logDepth = Math.max(this.logDepth, this.body.depth);

    // 귀와 시야 효과
    const ear = this.phase === 'dive' ? this.ear : 0;
    this.sound.setRinging(ear);
    this.ui.setEarWarning(ear);
    this.body.fovOffset += ((this.pain ? -4 : 0) - this.body.fovOffset) * Math.min(1, dt * 3);
    const tunnel = this.phase === 'dive' ? clamp((TUNNEL_AT - this.o2) / TUNNEL_AT, 0, 1) : 0;
    this.ui.setTunnel(tunnel);
  }

  // ── 단계별 ──────────────────────────────────────────
  private setPhase(p: Phase) {
    this.phase = p;
    this.ui.setPhase(p);
    this.body.kicking = (p === 'dive' || p === 'fun') && this.holding;
  }

  private enterBreathe(cycles: number, rest: number) {
    this.setPhase('breathe');
    const b = this.body;
    b.mode = 'float';
    b.blockDown = false;
    b.velocity.set(0, 0, 0);
    if (b.position.y < FLOAT_EYE - 0.1) b.position.y = FLOAT_EYE;
    // 숨 쉬는 동안에는 고개를 들어 수평선을 봐요
    b.pitchTarget = -0.25;
    this.cycleT = 0;
    this.cycles = 0;
    this.needCycles = cycles;
    this.restLeft = rest;
    this.buddyOkGiven = false;
    // 구조 뒤 얼굴 앞에 있던 해솔도 평소 거리로 물러나요
    if (this.buddy.mode === 'face') this.buddy.comeInFront(this.body);
    else this.buddy.mode = 'surface';
    this.syncTime = 0;
    this.totalTime = 0;
    this.presses = [];
    this.lastInhale = null;
    this.pain = false;
    this.hintLock = 0;
  }

  private tickBreathe(dt: number) {
    // 너울이 높은 날: 가끔 파도가 얼굴을 덮어요
    if (this.calledOff) {
      this.waveT -= dt;
      if (this.waveT <= 0) {
        this.waveT = 7 + Math.random() * 6;
        this.splash.exit();
        this.sound.waveSlap();
        this.say({ text: '파도가 얼굴을 덮었어요. 이런 날은 쉬어요' }, 3);
      }
    }
    this.o2 = Math.min(1, this.o2 + dt / 12);
    this.restLeft = Math.max(0, this.restLeft - dt);
    // 해솔의 이야기: 쉬기 시작하고 조금 뒤 한 마디, 시간이 남으면 한 마디 더
    if (this.talkQueue.length) {
      this.talkT += dt;
      if (this.talkT >= this.talkNext) {
        if (this.restLeft > 3) this.ui.talk('해솔', this.talkQueue.shift()!);
        else this.talkQueue = [];
        this.talkNext = this.talkT + 11;
      }
    }

    this.cycleT += dt;
    const period = INHALE + EXHALE;
    if (this.cycleT >= period) {
      this.cycleT -= period;
      this.cycles++;
    }
    const inhale = this.cycleT < INHALE;
    const scale = inhale ? 0.55 + 0.45 * ease(this.cycleT / INHALE) : 1 - 0.45 * ease((this.cycleT - INHALE) / EXHALE);
    if (inhale !== this.lastInhale) {
      this.lastInhale = inhale;
      this.sound.breathCue(inhale);
    }
    if ((inhale && this.holding) || (!inhale && !this.holding)) this.syncTime += dt;
    this.totalTime += dt;
    this.body.breathLift = (scale - 0.55) / 0.45;

    // 몰아쉬기: 6초 안에 네 번 넘게 누르면
    this.presses = this.presses.filter((p) => this.clock - p < 6);
    if (this.presses.length >= 4) {
      this.presses = [];
      this.cycles = 0;
      this.cycleT = 0;
      journey.hyper++;
      this.learn('no-hyperventilation', true);
    }

    let sub: string;
    if (this.calledOff) sub = '오늘은 쉬어요';
    else if (this.restLeft > 0) sub = `쉬는 중 · ${Math.ceil(this.restLeft)}초`;
    else if (this.cycles < this.needCycles) sub = `호흡 ${this.cycles} / ${this.needCycles}`;
    else sub = '준비됐어요';
    // 준비되면 해솔이 OK 사인을 보내요
    if (this.ready && !this.buddyOkGiven) {
      this.buddyOkGiven = true;
      this.buddy.ok();
      this.say({ text: '해솔이 OK 사인을 보냈어요. 입수해도 돼요', key: 'go' }, 3);
    }
    this.ui.updateBreath(scale, inhale, sub, this.ready, this.calledOff);
  }

  private tickDive(dt: number) {
    const b = this.body;
    this.diveTime += dt;
    const depth = b.depth;
    if (depth > 0.4) this.wentUnder = true;
    if (depth >= this.line.plate - 0.6) reach(3);
    this.maxDepth = Math.max(this.maxDepth, depth);

    // 귀 압력: 올라가면 저절로 풀려요
    if (depth < this.eqBase) this.eqBase = depth;
    const ear = this.ear;
    if (ear >= 1 && !this.pain) {
      this.pain = true;
      journey.pains++;
      this.learn('pain-stop');
    }
    b.blockDown = this.pain;

    // 숨: 발차기하면 더 빨리 써요. 브리드업을 잘 따라 했으면 조금 아껴요
    const rate = (1 / O2_SECONDS[this.haenyeo ? 1 : this.level]) * (b.kicking ? 1.5 : 1) * (1 - 0.15 * this.quality);

    // 프리폴: 처음으로 힘을 빼고 가라앉으면 알려줘요
    if (b.sinkBelow !== null && !this.freefallShown && depth > FREEFALL_AT + 0.5 && !b.kicking && b.velocity.y < -0.25) {
      this.freefallShown = true;
      this.learn('freefall');
    }
    this.o2 -= rate * dt;

    this.checkKelp();

    // 횡격막 수축: 몸이 움찔하고 둔한 소리
    if (this.o2 < CONTRACTION_AT) {
      this.nextContraction -= dt;
      if (this.nextContraction <= 0) {
        this.nextContraction = 2.5 + Math.random() * 2;
        b.jolt(1);
        this.sound.contraction();
        this.ui.pulse();
        this.learn('contractions');
      }
    }

    if (this.diveTime > 7 && this.diveTime - dt <= 7) this.learn('dive-reflex');


    // 깊이 다녀오면 해솔이 마지막 구간을 마중 나와요.
    // 돌아서 올라오기 시작하면 바로 출발해서, 5m 근처에서 만나요
    // Lv.2·3은 깊이 내려가 있는 동안 수면에서 기다렸다가, 올라오는 게 보이면 내려가 1/3 지점쯤(Lv.2 6m, Lv.3 10m)에서 만나요
    if (!this.met && this.maxDepth > 5.5 && b.velocity.y > 0.05 && depth < ({ 1: 99, 2: 10, 3: 15 } as const)[this.level]) {
      this.met = true;
      this.buddy.mode = 'meet';
      this.say({ text: '해솔이 마중 나와요' }, 2.5);
      if (this.level >= 2) this.learn('buddy-third');
    }

    // 마지막 5m
    if (!this.lastMetersShown && this.maxDepth > 5.5 && depth < 5 && b.velocity.y > 0) {
      this.lastMetersShown = true;
      this.say({ text: '여기서부터가 가장 위험한 구간이에요. 천천히, 끝까지' }, 3);
      this.learn('last-meters');
    }


    if (this.o2 <= 0) {
      this.startBlackout();
      return;
    }
    // 수면 도착
    if (this.wentUnder && b.position.y >= 0) this.surface();
  }

  private surface() {
    const b = this.body;
    b.mode = 'float';
    b.blockDown = false;
    b.kicking = false;
    b.pitchTarget = -0.1;
    if (this.haenyeo) {
      // 물질: 수면 프로토콜 대신 숨비소리
      this.setPhase('sumbi');
      this.sumbiT = 0;
      this.sumbiHeld = this.holding;
      this.buddy.comeInFront(b);
      this.hintLock = 0;
      return;
    }
    this.setPhase('protocol');
    reach(4);
    this.buddy.comeInFront(b);
    this.protocolLeft = PROTOCOL_SECONDS;
    this.protocolDone = [];
    const order = [...PROTOCOL_STEPS].sort(() => Math.random() - 0.5);
    this.ui.showProtocol(order);
    this.ui.updateProtocol([], this.protocolLeft);
    this.hintLock = 0;
  }

  private tickProtocol(dt: number) {
    this.o2 = Math.min(1, this.o2 + dt / 12);
    this.protocolLeft -= dt;
    this.ui.updateProtocol(this.protocolDone, this.protocolLeft);
  }

  private tickSumbi(dt: number) {
    this.sumbiT += dt;
    this.o2 = Math.min(1, this.o2 + dt / 12);
    // 한참 그대로 있으면 저절로 숨을 내쉬어요
    if (this.sumbiT > 7) this.sumbi();
  }

  /** '호오이' 하고 참았던 숨을 내쉬고, 테왁을 잡고 잠깐 쉬어요 */
  private sumbi() {
    if (this.phase !== 'sumbi') return;
    this.sumbiHeld = false;
    this.sound.sumbi();
    this.onSumbi?.();
    this.learn('sumbi');
    recordDive(this.maxDepth);
    this.mulDives++;
    const got = this.caught;
    const parts = Object.entries(this.net).map(([id, n]) => `${id === 'urchin' ? '성게' : id === 'sora' ? '소라' : id} ${n}`);
    this.ui.toast('호오이~', got ? `이번에 ${got}개 · 망사리 ${parts.join(' · ')}` : '이번엔 빈손이에요', got ? '테왁을 잡고 숨을 고른 뒤 다시 들어가요.' : '괜찮아요. 숨을 고르고 다시 찾아봐요.');
    // 물속에 있던 만큼 쉬어요 (10~40초)
    this.enterBreathe(1, clamp(this.diveTime * 1.2, 10, 40));
  }

  private startBlackout() {
    journey.blackouts++;
    this.setPhase('blackout');
    this.blackoutT = 0;
    this.rescue = 'fade';
    this.body.kicking = false;
    this.ui.setBlackout(1, 1500);
    this.sound.setBlackout(1);
    this.hintLock = 0;
  }

  /**
   * 블랙아웃 구조: 암전 → 해솔이 내려와 붙잡기 → 같이 올라오기
   * → 수면에서 바람 불며 깨우기 (화면이 반쯤 밝아지며 해솔 얼굴) → 안내 카드
   */
  private tickBlackout(dt: number) {
    this.blackoutT += dt;
    const b = this.body;
    const bd = this.buddy;
    if (this.rescue === 'fade') {
      if (this.blackoutT < 1.6) return;
      this.rescue = 'reach';
      bd.mode = 'rescue';
      // 화면이 까매서 보이지 않으니, 멀리 있으면 가까이 데려와요
      if (bd.position.distanceTo(b.position) > 4) bd.position.copy(b.position).add(new THREE.Vector3(1.2, 1.6, 0.8));
    } else if (this.rescue === 'reach') {
      if (bd.position.distanceTo(b.position) < 1.0 || this.blackoutT > 7) {
        this.rescue = 'carry';
        bd.mode = 'carry';
        b.mode = 'carried';
        b.blockDown = false;
      }
    } else if (this.rescue === 'carry') {
      b.position.y = Math.min(FLOAT_EYE, b.position.y + 1.0 * dt);
      if (b.position.y >= FLOAT_EYE - 0.01) {
        this.rescue = 'wake';
        this.blackoutT = 0;
        b.mode = 'float';
        b.velocity.set(0, 0, 0);
        b.pitch = -0.1;
        b.pitchTarget = null;
        bd.mode = 'face';
        this.o2 = 0.4;
        this.splash.setUnder(false);
        this.ui.setBlackout(0.5, 2500);
        this.sound.setBlackout(0.35);
        this.sound.blow();
        this.maskOn = false;
        this.ui.toast('해솔', '숨 쉬어! 숨 쉬어!', '마스크를 벗기고 얼굴에 바람을 불어요.');
      }
    } else if (this.rescue === 'wake' && this.blackoutT > 3.2) {
      this.rescue = 'done';
      const rule = ruleById('blackout')!;
      const help = ruleById('buddy-rescue')!;
      learnRule('blackout');
      learnRule('buddy-rescue');
      this.ui.setBlackout(0, 1500);
      this.sound.setBlackout(0);
      this.ui.modal('해솔이 데리고 올라왔어요', rule.title, ['괜찮아요. 해솔이 끝까지 함께 있었어요.', rule.body, help.body], '알겠어요', () => {
        this.enterBreathe(2, 60);
        this.result = 'blackout';
        this.finishDive();
      });
    }
  }

  /** 기록을 남기고 요약을 넘겨요. 요약 카드가 떠 있는 동안은 게임이 멈춰요 */
  private finishDive() {
    const best = recordDive(this.maxDepth);
    // 숨 참기 기록: 넘은 건 늘 남기고, 축하는 깔끔하게 올라왔을 때만
    const prevHold = save.maxHold ?? bestHold(save.log);
    const holdBest = this.result === 'clean' && prevHold > 0 && this.diveTime > prevHold + 1;
    save.maxHold = Math.max(prevHold, Math.round(this.diveTime));
    const photos = [...this.shotKeys];
    const summary: DiveSummary = {
      number: save.dives,
      maxDepth: this.maxDepth,
      diveTime: this.diveTime,
      best,
      holdBest,
      prevHold,
      fish: save.fish.slice(this.fishAtGo),
      rules: save.rules.slice(this.rulesAtGo),
      result: this.result,
    };
    this.log({ mode: 'free', level: this.level, depth: this.maxDepth, sec: this.diveTime, fish: summary.fish, rules: summary.rules, result: this.result });
    // 쉬는 동안 해솔이 들려줄 이야기 (요약 창을 닫고 쉬기 시작하면)
    const todayN = save.log.filter((e) => e.mode === 'free' && dayKey(new Date(e.at)) === today()).length;
    this.talkQueue = restTalk({ depth: this.maxDepth, time: this.diveTime, best, holdBest, holdGain: this.diveTime - prevHold, result: this.result, fish: summary.fish, photos, today: todayN });
    this.talkT = 0;
    this.talkNext = 2.5;
    this.onDiveEnd?.(summary);
  }

  /** 일지 한 장 남기고, 새로 얻은 배지를 알려줘요 */
  /** 일지에 함께 남길, 이번에 찍은 것 */
  private shotKeys: string[] = [];
  /** 일지에 함께 남길, 이번에 만난 드문 친구 */
  private rareKeys: string[] = [];
  /** 쉬는 동안 해솔이 할 말과 시간 */
  private talkQueue: string[] = [];
  private talkT = 0;
  private talkNext = 0;

  private log(e: Omit<LogEntry, 'at' | 'sea' | 'time'>) {
    const photos = this.shotKeys.splice(0);
    const rare = this.rareKeys.splice(0);
    addLog({ ...e, ...(rare.length ? { rare } : {}), ...(this.wreckSeen ? { wreck: true } : {}), ...(this.kelpSeen ? { kelp: true } : {}), ...(photos.length ? { photos } : {}) });
    this.wreckSeen = false;
    this.kelpSeen = false;
    // 바다 건강이 한 단계 오르면 물이 바로 맑아져요
    const rose = healthRose();
    if (rose !== null) {
      refreshClarity();
      this.ui.toast(
        '바다 건강',
        `${rose}단계 · 산호초가 ${HEALTH_NAMES[rose]}`,
        '물이 조금 더 멀리 보여요. 다음에 들어오면 떼 지어 다니는 친구도 늘어 있을 거예요.',
        'badge',
      );
    }
    const got = checkBadges();
    // 알림은 세 개까지만 보여서, 한꺼번에 많이 얻으면 하나로 모아요
    if (got.length >= 3) this.ui.toast('새 배지', `배지 ${got.length}개를 얻었어요`, got.map((b) => `${b.icon} ${b.title}`).join(' · '), 'badge');
    else for (const b of got) this.ui.toast('새 배지', `${b.icon} ${b.title}`, b.how, 'badge');
    const goals = checkGoals();
    if (goals.length) {
      const left = todayGoals().length - save.goals!.done.length;
      const title = goals.map((g) => `${g.icon} ${g.title}`).join(' · ');
      this.ui.toast('오늘의 목표', title, left ? `해냈어요! 남은 목표 ${left}개` : '오늘의 목표를 다 해냈어요. 오늘 바다 고마웠어요', 'badge');
    }
  }

  // ── 수칙과 안내 ─────────────────────────────────────
  // ── 버디 되기 ───────────────────────────────────────
  private onWatchEvent(e: 'start' | 'met' | 'lost' | 'ok-seen' | 'samba' | 'samba-end') {
    if (e === 'ok-seen') this.learn('watch-ok');
    if (e === 'samba') this.sound.waveSlap();
    if (e === 'samba-end') {
      this.learn('samba', true);
      this.ui.toast('안내', '게임 속 연습이에요', '실제 삼바·블랙아웃 대처는 꼭 자격 있는 강사에게 프리다이빙 교육으로 배워요.', 'soft');
    }
    if (e === 'start') {
      this.ui.toast('해솔', '오늘은 네가 내 버디예요', '내가 줄 따라 내려갈게요. 수면에서 끝까지 나를 봐 줘요. 올라올 때 1/3쯤에서 마중 나와 주면 더 좋아요.');
      this.learn('one-up-one-down');
    }
    if (e === 'met') {
      this.say({ text: '만났어요! 나란히 올라가요', tone: 'say' }, 2.5);
      this.learn('buddy-third');
    }
  }

  private onWatchRound(r: WatchRound) {
    const lost = Math.round(r.lost);
    const lines: string[] = [];
    if (r.samba) {
      if (r.judge === 'helped') lines.push('고마워요. 잠깐 몸이 말을 안 들었어요 (삼바). 바로 붙잡아 줘서 괜찮아요.');
      else lines.push('잠깐 몸이 말을 안 들었어요 (삼바). 다음엔 바로 붙잡고 얼굴을 물 밖으로, 숨 쉬라고 말해 줘요.');
      lines.push('삼바가 온 날은 더 들어가지 않아요.');
    } else if (r.judge === 'ok') lines.push('OK 사인까지 끝까지 봐 줬어요.');
    else if (r.judge === 'early') lines.push('OK 사인 전에 괜찮다고 하려 했죠? 끝까지 보는 게 버디예요.');
    else if (r.judge === 'cautious') lines.push('나 괜찮았어요! 그래도 헷갈리면 붙잡는 게 맞아요.');
    else if (r.judge === 'missed') lines.push('내 OK 사인을 확인해 줘요. 올라온 뒤 몇 초가 가장 중요해요.');
    if (r.met) lines.push('1/3쯤에서 마중 나와 줘서 든든했어요.');
    else lines.push('다음엔 내가 3~4m쯤 올라오면 마중 나와 줘요.');
    if (lost >= 1) lines.push(`중간에 나를 놓친 시간이 ${lost}초 있었어요. 버디는 끝까지 눈을 떼지 않아요.`);
    else lines.push('처음부터 끝까지 눈을 떼지 않았어요.');
    this.ui.toast('해솔', `${Math.round(r.time)}초 다녀왔어요 · 지켜본 시간 ${Math.round(r.watched * 100)}%`, lines.join(' '));
    this.log({ mode: 'buddy', depth: r.myDepth, sec: r.time, fish: [], rules: [], buddy: { watched: r.watched, met: r.met, judge: r.judge, samba: r.samba } });
  }

  /** 난파선 둘레에 왔어요 (main에서 매 프레임) */
  nearWreck(openingDist: number) {
    if (this.phase !== 'dive' && this.phase !== 'fun') return;
    if (!this.wreckSeen) {
      this.wreckSeen = true;
      if (!save.log.some((e) => e.wreck)) this.ui.toast('해솔', '난파선이에요', '오래전에 가라앉은 배예요. 둘레를 천천히 돌며 구경해요. 안으로는 들어가지 않아요.');
    }
    // 어두운 입구 앞: 수칙을 알려주고, 가까이 머무르면 다시 말해줘요
    this.openingT = Math.max(0, this.openingT - 1 / 60);
    if (openingDist < 1.8 && this.openingT <= 0) {
      this.openingT = 8;
      this.learn('no-overhead');
      this.say({ text: '입구 안은 머리 위가 막혀 있어요. 밖에서 들여다보기만 해요', tone: 'warn' }, 3);
    }
  }

  /** 바깥(물고기 만나기 등)에서 수칙을 알려줄 때 */
  /** 사진을 찍었어요: 숨을 조금 쓰고, 처음 찍은 친구면 알려줘요 */
  photo(subject: PhotoSubject, count: number) {
    // 숨 참는 중엔 찍을수록 숨이 줄어요
    if (this.phase === 'dive') this.o2 = Math.max(0, this.o2 - 0.025);
    const key = subject.id ?? subject.kind;
    if (subject.kind !== 'sea' && !this.shotKeys.includes(key)) this.shotKeys.push(key);
    const seen = save.photoOf ?? (save.photoOf = []);
    const first = subject.kind !== 'sea' && !seen.includes(key);
    if (first) seen.push(key);
    save.shots = (save.shots ?? 0) + 1;
    persist();
    const obj = `${subject.name}${hasBatchim(subject.name) ? '을' : '를'}`;
    if (first) this.ui.toast('수중 카메라', `${obj} 처음 찍었어요`, `사진첩 ${count}장`, 'soft');
    else this.say({ text: subject.kind === 'sea' ? `찰칵 · 사진첩 ${count}장` : `찰칵 · ${obj} 찍었어요`, tone: 'name' }, 1.6);
    if (this.phase === 'dive' || this.phase === 'fun') this.learn('camera-breath');
  }

  teach(id: string) {
    this.learn(id);
  }

  // ── 바다 지키기 ─────────────────────────────────────
  /** 쓰레기를 주웠어요 */
  pickLitter(name: string) {
    this.litter++;
    this.learn('take-litter');
    const obj = `${name}${hasBatchim(name) ? '을' : '를'}`;
    this.say({ text: `${obj} 주웠어요 · 오늘 ${this.litter}개`, tone: 'name' }, 1.8);
  }

  /** 안에 친구가 살아서 그대로 뒀어요 */
  leaveHome(name: string, resident: string) {
    this.learn('litter-home');
    this.say({ text: `${name} 안은 ${resident}의 집이에요. 그대로 둬요`, tone: 'say' }, 2.6);
  }

  /** 거북 앞발에 감긴 줄을 한 바퀴 풀었어요 (left: 남은 바퀴) */
  untangle(left: number) {
    if (left > 0) {
      this.learn('entangle');
      this.say({ text: `천천히… 한 바퀴 풀었어요 · 남은 줄 ${left}바퀴`, tone: 'say' }, 2.2);
      return;
    }
    this.freed = true;
    this.say({ text: '다 풀었어요! 거북이 천천히 헤엄쳐 가요', tone: 'say' }, 3);
    this.ui.toast('해솔', '거북이 자유로워졌어요', '줄은 끊지 않고 천천히 풀어 줬어요. 버려진 낚싯줄 하나가 바다 친구를 오래 괴롭혀요.');
  }

  /** 이번 다이빙에 더 심을 수 있는지 */
  get canPlant() {
    return this.planted < PLANT_PER_DIVE;
  }

  /** 빈자리에 산호 조각을 심었어요 */
  plantCoral(plot: number) {
    if (!this.canPlant) return;
    const list = save.corals ?? (save.corals = []);
    if (list.some((c) => c.plot === plot)) return;
    this.planted++;
    list.push({ plot, at: Date.now(), seen: 0 });
    persist();
    this.learn('coral-restore');
    this.say({ text: '산호 조각을 심었어요 · 다이빙할 때마다 조금씩 자라요', tone: 'say' }, 2.6);
  }

  // ── 드문 만남 ──────────────────────────────────────
  /** 소리가 먼저 들리기 시작했어요 (고래 노래, 돌고래 휘파람) */
  rareSong(def: RareDef) {
    const first = !save.rare?.[def.id];
    if (def.sound === 'dolphin') {
      this.say({ text: '휘파람 소리가 가까워져요 · 가만히 기다려요', tone: 'say' }, 4);
      this.ui.toast('해솔', first ? '들려요? 돌고래 휘파람이에요' : '돌고래들이 와요', first ? '제주 바다에 사는 남방큰돌고래예요. 서로 휘파람으로 부르며 다녀요.' : '이번엔 몇 마리일까요?', 'soft');
      return;
    }
    this.say({ text: '멀리서 노래가 들려요 · 가만히 떠서 귀 기울여요', tone: 'say' }, 4);
    this.ui.toast(
      '해솔',
      first ? '들려요? 혹등고래 노래예요' : '또 고래 노래가 들려요',
      first ? '고래 노래는 물을 타고 아주 멀리까지 와요. 가만히 있으면 지나가는 모습을 볼지도 몰라요.' : '이번에도 지나갈까요? 사방을 천천히 둘러봐요.',
      'soft',
    );
  }

  /** 손님이 지나가기 시작해요 */
  rarePass(def: RareDef) {
    this.say({ text: def.spot, tone: 'say' }, 3.5);
  }

  /** 쫓아가 너무 가까이 갔어요 */
  rareClose(def: RareDef) {
    this.learn(def.rule);
    this.say({ text: `${def.name}${hasBatchim(def.name) ? '이' : '가'} 비켜 가요. 쫓지 말고 멈춰서 지나가게 둬요`, tone: 'warn' }, 3);
  }

  /** 드문 친구를 눈으로 만났어요 */
  meetRare(def: RareDef) {
    if (!this.rareKeys.includes(def.id)) this.rareKeys.push(def.id);
    const met = save.rare ?? (save.rare = {});
    const first = !met[def.id];
    if (first) met[def.id] = today();
    persist();
    this.sound.chime();
    const n = RARE.filter((d) => met[d.id]).length;
    this.ui.toast(first ? `드문 친구 · 도감 ${n} / ${RARE.length}` : '드문 만남', `${def.icon} ${def.name}`, first ? def.note : '다시 만났어요. 오늘은 운이 좋은 날이에요.', 'badge');
    // 처음 만나면 그 친구의 수칙도 알려줘요 (가까이 가지 않아도)
    if (first) this.learn(def.rule);
  }

  /** 산호 묘목장에 처음 왔어요 */
  nearNursery() {
    const none = !(save.corals ?? []).length;
    this.say({ text: none ? '산호 묘목장이에요. 나무에서 기른 조각을 둘레 빈자리에 심어요' : '산호 묘목장이에요. 심은 산호가 얼마나 자랐나 봐요', tone: 'say' }, 3);
  }

  /** 너무 빨리 다가갔어요: 거북이 놀라지 않게 멈추라고 해요 */
  tooFast() {
    this.say({ text: '거북이 놀라요. 핀킥을 멈추고 천천히 손을 뻗어요', tone: 'warn' }, 2.2);
  }

  /** 멀리 쓰레기가 처음 보이면 한 번 알려줘요 */
  spotLitter(name: string) {
    this.say({ text: `바닥에 ${name}${hasBatchim(name) ? '이' : '가'} 있어요. 가까이 가서 주워요`, tone: 'say' }, 2.6);
  }

  /** 걸린 거북 가까이 왔어요 */
  nearTurtle() {
    this.say({ text: '거북 앞발에 낚싯줄이 감겼어요. 천천히 다가가 바라봐요', tone: 'say' }, 3);
  }

  /** 켈프 숲에 들어갔는지 남기고, 처음이면 수칙을 알려줘요 */
  private checkKelp() {
    if (this.kelpSeen) return;
    const b = this.body;
    if (b.depth > 2 && Math.hypot(b.position.x - KELP_VALLEY.x, b.position.z - KELP_VALLEY.z) < KELP_VALLEY.outer) {
      this.kelpSeen = true;
      this.learn('kelp-tangle');
    }
  }

  private learn(id: string, blocking = false) {
    const rule = ruleById(id);
    if (!rule) return;
    const isNew = learnRule(id);
    if (blocking) this.ui.modal('강사 한마디', rule.title, [rule.body], '알겠어요');
    else if (isNew) this.ui.toast('강사 한마디', rule.title, rule.body, 'rule');
  }

  /** 잠깐 띄우는 말. lock초 동안은 다른 말로 바뀌지 않아요 */
  private say(c: Caption, lock: number) {
    if (this.hintLock > 0 && this.said?.tone === 'warn' && c.tone !== 'warn') return;
    this.said = { tone: 'say', ...c };
    this.hintLock = lock;
  }

  /** 잠깐 띄운 말이 떠 있는지 (물고기 이름보다 먼저 보여요) */
  get saying() {
    return this.hintLock > 0 && !!this.said;
  }

  /** 지금 할 일 한 줄 (매 프레임 상태를 보고 정해요) */
  get caption(): Caption | null {
    const base = this.baseCaption();
    // 위험 신호는 다른 말에 가리지 않아요
    if (this.hintLock > 0 && this.said && (base?.tone !== 'warn' || this.said.tone === 'warn')) return this.said;
    return base;
  }

  private baseCaption(): Caption | null {
    const b = this.body;
    if (this.phase === 'watch') return this.watch.caption();
    if (this.phase === 'float') {
      if (this.calm < 0.3) return { text: '원이 커지면 누르고, 작아지면 떼요. 천천히', key: 'hold' };
      if (this.calm < 0.6) return { text: '좋아요. 내쉬는 숨을 조금 더 길게' };
      if (this.calm < 0.85) return { text: '몸이 물에 기대고 있어요. 어깨에 힘을 빼요' };
      return { text: '그대로 머물러요. 바다가 받쳐 주고 있어요' };
    }
    if (this.phase === 'fun') {
      const c = this.care;
      if (c?.plot?.kind === 'empty') {
        return this.canPlant
          ? { text: '빈자리 · 산호 조각 심기', key: 'care' }
          : { text: `오늘은 ${PLANT_PER_DIVE}조각까지 · 산호가 자리 잡을 시간을 줘요` };
      }
      if (c?.plot) return { text: `심은 산호 · ${CORAL_STAGE[c.plot.stage]}`, tone: 'name' };
      if (c?.turtle) return { text: `거북 앞발의 줄 · 풀기 (${c.left}바퀴)`, key: 'care' };
      if (c?.home) return { text: `${c.name} 안에 ${c.home}가 살아요 · 그대로 두기`, key: 'care' };
      if (c) return { text: `${c.name} · 줍기`, key: 'care' };
      if (this.funT < 8) return { text: '바라보는 쪽으로 누르고 있으면 헤엄쳐요', key: 'hold' };
      if (b.depth < 0.3 && !b.kicking) return { text: '아래를 보고 누르면 다시 들어가요', key: 'hold' };
      return null;
    }
    if (this.phase === 'sumbi') return { text: '숨비소리: 누르고 있다가 떼면 호오이~ 하고 숨을 내쉬어요', key: 'hold' };
    if (this.phase === 'breathe' && this.haenyeo) {
      if (this.restLeft > 0) return { text: '테왁을 잡고 쉬는 중이에요. 원에 맞춰 숨 쉬어요', key: 'hold' };
      if (!this.ready) return { text: '원이 커질 때 누르고, 작아지면 떼요', key: 'hold' };
      return { text: '준비됐어요. 들어가서 바위 위 성게·소라를 찾아요', key: 'go' };
    }
    if (this.phase === 'breathe' && this.calledOff) return { text: '오늘은 바다를 바라보며 쉬어요 · 날씨는 메뉴에서 바꿀 수 있어요' };
    if (this.phase === 'breathe') {
      if (this.restLeft > 0) return { text: '쉬는 중이에요. 원에 맞춰 편하게 숨 쉬어요', key: 'hold' };
      if (!this.ready) return { text: '원이 커질 때 누르고, 작아지면 떼요', key: 'hold' };
      return { text: '준비됐어요. 입수하면 고개를 숙여 들어가요', key: 'go' };
    }
    if (this.phase !== 'dive') return null;
    const depth = b.depth;
    const up = b.velocity.y > 0.1;
    if (this.pain) return { text: '귀가 아파요. 손을 놓아 조금 떠오른 뒤 이퀄라이징', key: 'eq', tone: 'warn' };
    if (this.ear >= 0.6) return { text: '귀가 먹먹해요. 이퀄라이징', key: 'eq', tone: 'warn' };
    if (this.o2 < CONTRACTION_AT && !up) return { text: '배가 꿀렁여요. 위를 보고 올라갈 때예요', key: 'hold', tone: 'warn' };
    if (up) return { text: '위를 보고 누르고 있으면 올라가요', key: 'hold' };
    if (this.haenyeo) {
      const p = this.pickable;
      if (p) return p.small ? { text: `작은 ${p.name}예요. 손을 대면 놓아줘요`, key: 'pick' } : { text: `${p.name} · 따기`, key: 'pick' };
      if (depth < 1.5) return { text: '아래를 보고 누르고 있으면 내려가요', key: 'hold' };
      if (depth > 7) return { text: '바위 위 성게·소라를 가까이에서 바라봐요' };
      return { text: '조금 내려갈 때마다 이퀄라이징', key: 'eq' };
    }
    if (b.sinkBelow !== null && depth < this.line.plate - 0.6) {
      // Lv.3: 마우스필할 때가 다가오면 (내려가는 중일 때만)
      if (this.level === 3 && !this.mouthFilled && b.velocity.y < 0) {
        if (depth >= MOUTHFILL_FROM && depth < MOUTHFILL_BY) return { text: '지금 마우스필: 이퀄라이징으로 볼에 공기를 채워요', key: 'eq' };
        if (depth > MOUTHFILL_FROM - 3 && depth < MOUTHFILL_FROM) return { text: '곧 마우스필: 16~24m에서 이퀄라이징하면 볼에 공기를 채워요', key: 'eq' };
      }
      // Lv.2·3 프리폴 안내
      if (depth > FREEFALL_AT) {
        return b.kicking
          ? { text: '이제 몸이 저절로 가라앉아요. 손을 떼고 힘을 빼요', key: 'hold' }
          : { text: '프리폴: 힘을 빼고 가라앉아요. 이퀄라이징은 계속', key: 'eq' };
      }
      if (depth > 8) return { text: '곧 몸이 무거워져요. 조금만 더 킥하고 힘을 빼요', key: 'eq' };
    }
    if (depth >= this.line.plate - 0.6) {
      // 줄에서 벗어나 바닥에 닿아도 같은 안내를 줘요
      const nearLine = Math.hypot(b.position.x - this.line.pos.x, b.position.z - this.line.pos.y) < 1.2;
      return { text: nearLine ? '바닥 플레이트예요. 위를 보고 올라가요' : '바닥이에요. 둘러본 뒤 위를 보고 올라가요', key: 'hold' };
    }
    if (depth < 1.5) return { text: '아래를 보고 누르고 있으면 내려가요', key: 'hold' };
    return { text: '조금 내려갈 때마다 이퀄라이징', key: 'eq' };
  }

}

/** 심은 산호가 자란 정도 */
const CORAL_STAGE = ['갓 심은 조각이에요', '조금 자랐어요', '반쯤 자랐어요', '다 자랐어요 · 작은 물고기가 모였어요'];

/** 받침이 있는지 (을/를 고르기) */
function hasBatchim(word: string) {
  const c = word.charCodeAt(word.length - 1);
  if (c < 0xac00 || c > 0xd7a3) return false;
  return (c - 0xac00) % 28 !== 0;
}
