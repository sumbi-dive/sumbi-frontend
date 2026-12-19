import { SoundEngine } from '../audio/sound';
import { ruleById } from '../data';
import { learnRule } from '../save';
import { DiverBody, FLOAT_EYE } from '../sea/diver';
import { LINE_POS, PLATE_DEPTH } from '../sea/scene';
import { Splash } from '../sea/splash';
import type { HandsState } from '../sea/hands';
import { Overlay, PROTOCOL_STEPS } from '../ui/overlay';

/**
 * 다이빙 한 번의 흐름 (Lv.1 기준)
 *
 *  breathe ──입수──▶ dive ──수면──▶ protocol ──▶ breathe (휴식)
 *                     └──숨 바닥──▶ blackout ──▶ breathe (긴 휴식)
 *
 * 숨 여유는 숫자로 보여주지 않아요. 몸의 신호(움찔, 좁아지는 시야)로만 느껴요.
 */
export type Phase = 'intro' | 'breathe' | 'dive' | 'protocol' | 'blackout';

// ── Lv.1 숫자들 ───────────────────────────────────────
const INHALE = 4;
const EXHALE = 6;
const FIRST_CYCLES = 3;
/** 이만큼 내려가면 귀가 아파요 (m) */
const EAR_LIMIT = 1.4;
/** 가만히 있을 때 숨이 바닥나기까지 (초) */
const O2_SECONDS = 58;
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

  hint = '';
  private hintLock = 0;

  constructor(
    private body: DiverBody,
    private sound: SoundEngine,
    private splash: Splash,
    private ui: Overlay,
  ) {}

  // ── 바깥에서 부르는 것들 ─────────────────────────────
  begin() {
    this.enterBreathe(FIRST_CYCLES, 0);
    this.learn('buddy');
    this.ui.toast('버디', '해솔이 수면에서 지켜볼게요', '4-2단계에서 해솔이 직접 나와요. 지금은 글로만 함께해요.');
  }

  hold(on: boolean) {
    if (on && !this.holding && this.phase === 'breathe') this.presses.push(this.clock);
    this.holding = on;
    this.body.kicking = on && this.phase === 'dive';
  }

  go() {
    if (this.phase !== 'breathe' || !this.ready || this.paused) return;
    this.quality = this.totalTime > 0 ? this.syncTime / this.totalTime : 0.5;
    this.setPhase('dive');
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
    this.say('아래를 보고 누르고 있으면 핀킥 · 조금 내려갈 때마다 E로 이퀄라이징', 4);
  }

  equalize() {
    if (this.phase !== 'dive' || this.paused || this.body.depth < 0.3) return;
    const ear = this.ear;
    this.equalizeT = 0.7;
    if (this.pain && ear > 0.8) {
      this.say('아직 아파요. 손을 놓으면 몸이 조금 떠올라요. 그다음 다시 이퀄라이징', 2.5);
      return;
    }
    this.sound.pop();
    if (ear >= 0.5) this.learn('equalize-early');
    this.eqBase = this.body.depth;
    if (this.pain) this.say('귀가 편해졌어요', 1.5);
    this.pain = false;
  }

  protocolStep(id: string) {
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
      this.splash.setUnder(false);
    }
    if (id === 'ok') this.okT = 1.4;
    this.ui.updateProtocol(this.protocolDone, this.protocolLeft);
    if (this.protocolDone.length === PROTOCOL_STEPS.length) {
      const inTime = this.protocolLeft > 0;
      this.ui.toast('수면 프로토콜', inTime ? '화이트카드 · 잘 올라왔어요' : '조금 늦었지만 괜찮아요. 다음엔 바로 숨부터 쉬어요');
      this.learn('surface-protocol');
      // 물속에 있던 시간의 두 배만큼 쉬어요 (15~60초)
      this.enterBreathe(1, clamp(this.diveTime * 2, 15, 60));
      this.learn('rest');
    }
  }

  get ear() {
    return Math.max(0, this.body.depth - this.eqBase) / EAR_LIMIT;
  }

  get ready() {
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
      diveTime: this.phase === 'dive' ? this.diveTime : 0,
    };
  }

  // ── 매 프레임 ───────────────────────────────────────
  update(dt: number) {
    if (this.paused) return;
    this.clock += dt;
    this.hintLock = Math.max(0, this.hintLock - dt);
    this.equalizeT = Math.max(0, this.equalizeT - dt);
    this.okT = Math.max(0, this.okT - dt);
    this.maskT = Math.max(0, this.maskT - dt);

    if (this.phase === 'breathe') this.tickBreathe(dt);
    else if (this.phase === 'dive') this.tickDive(dt);
    else if (this.phase === 'protocol') this.tickProtocol(dt);
    else if (this.phase === 'blackout') this.tickBlackout(dt);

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
    this.body.kicking = p === 'dive' && this.holding;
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
    this.syncTime = 0;
    this.totalTime = 0;
    this.presses = [];
    this.lastInhale = null;
    this.pain = false;
    this.hintLock = 0;
    this.say('원이 커질 때 누르고(들이쉬기), 작아질 때 떼요(내쉬기)');
  }

  private tickBreathe(dt: number) {
    this.o2 = Math.min(1, this.o2 + dt / 12);
    this.restLeft = Math.max(0, this.restLeft - dt);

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
      this.learn('no-hyperventilation', true);
    }

    let sub: string;
    if (this.restLeft > 0) sub = `쉬는 중 · ${Math.ceil(this.restLeft)}초`;
    else if (this.cycles < this.needCycles) sub = `호흡 ${this.cycles} / ${this.needCycles}`;
    else sub = '준비됐어요 · 입수하면 고개를 숙여 들어가요';
    this.ui.updateBreath(scale, inhale, sub, this.ready);
  }

  private tickDive(dt: number) {
    const b = this.body;
    this.diveTime += dt;
    const depth = b.depth;
    if (depth > 0.4) this.wentUnder = true;
    this.maxDepth = Math.max(this.maxDepth, depth);

    // 귀 압력: 올라가면 저절로 풀려요
    if (depth < this.eqBase) this.eqBase = depth;
    const ear = this.ear;
    if (ear >= 1 && !this.pain) {
      this.pain = true;
      this.say('귀가 아파요. 더 내려가지 말고 손을 놓아 조금 떠오른 뒤 E', 3);
      this.learn('pain-stop');
    } else if (ear >= 0.6 && !this.pain) {
      this.say('귀가 먹먹해요 · E로 이퀄라이징');
    }
    b.blockDown = this.pain;

    // 숨: 발차기하면 더 빨리 써요. 브리드업을 잘 따라 했으면 조금 아껴요
    const rate = (1 / O2_SECONDS) * (b.kicking ? 1.5 : 1) * (1 - 0.15 * this.quality);
    this.o2 -= rate * dt;

    // 횡격막 수축: 몸이 움찔하고 둔한 소리
    if (this.o2 < CONTRACTION_AT) {
      this.nextContraction -= dt;
      if (this.nextContraction <= 0) {
        this.nextContraction = 2.5 + Math.random() * 2;
        b.jolt(1);
        this.sound.contraction();
        this.ui.pulse();
        this.say('배가 꿀렁여요. 이제 위를 보고 올라갈 때예요', 2.5);
        this.learn('contractions');
      }
    }

    if (this.diveTime > 7 && this.diveTime - dt <= 7) this.learn('dive-reflex');

    // 바닥 플레이트
    const nearLine = Math.hypot(b.position.x - LINE_POS.x, b.position.z - LINE_POS.y) < 1.2;
    if (depth >= PLATE_DEPTH - 0.3 && nearLine) this.say('바닥 플레이트예요. 위를 보고 핀킥해서 올라가요');

    // 마지막 5m
    if (!this.lastMetersShown && this.maxDepth > 5.5 && depth < 5 && b.velocity.y > 0) {
      this.lastMetersShown = true;
      this.say('여기서부터가 가장 위험한 구간이에요. 천천히, 끝까지', 3);
      this.learn('last-meters');
    }

    if (this.hintLock <= 0 && ear < 0.6 && depth < PLATE_DEPTH - 0.3 && this.o2 >= CONTRACTION_AT) {
      this.hint = b.velocity.y > 0.1 ? '위를 보고 누르고 있으면 올라가요' : '';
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
    this.setPhase('protocol');
    this.protocolLeft = PROTOCOL_SECONDS;
    this.protocolDone = [];
    const order = [...PROTOCOL_STEPS].sort(() => Math.random() - 0.5);
    this.ui.showProtocol(order);
    this.ui.updateProtocol([], this.protocolLeft);
    this.hint = '';
  }

  private tickProtocol(dt: number) {
    this.o2 = Math.min(1, this.o2 + dt / 12);
    this.protocolLeft -= dt;
    this.ui.updateProtocol(this.protocolDone, this.protocolLeft);
  }

  private startBlackout() {
    this.setPhase('blackout');
    this.blackoutT = 0;
    this.body.kicking = false;
    this.ui.setBlackout(1, 1500);
    this.sound.setBlackout(1);
    this.hint = '';
  }

  private tickBlackout(dt: number) {
    this.blackoutT += dt;
    if (this.blackoutT < 2.2 || this.blackoutT > 100) return;
    this.blackoutT = 1000;
    // 버디가 데리고 올라왔어요 (4-2에서 해솔이 직접 나와요)
    const b = this.body;
    b.mode = 'float';
    b.position.y = FLOAT_EYE;
    b.velocity.set(0, 0, 0);
    b.pitch = 0.9; // 눈을 뜨면 하늘
    b.pitchTarget = null;
    this.o2 = 0.4;
    const rule = ruleById('blackout')!;
    learnRule('blackout');
    this.ui.modal('해솔이 데리고 올라왔어요', rule.title, ['괜찮아요. 버디가 함께 있었어요.', rule.body], '알겠어요', () => {
      this.ui.setBlackout(0, 1800);
      this.sound.setBlackout(0);
      this.enterBreathe(2, 60);
    });
  }

  // ── 수칙과 안내 ─────────────────────────────────────
  private learn(id: string, blocking = false) {
    const rule = ruleById(id);
    if (!rule) return;
    const isNew = learnRule(id);
    if (blocking) this.ui.modal('강사 한마디', rule.title, [rule.body], '알겠어요');
    else if (isNew) this.ui.toast('강사 한마디', rule.title, rule.body, 'rule');
  }

  /** 아래쪽 안내 한 줄. lock초 동안은 다른 안내로 바뀌지 않아요 */
  private say(text: string, lock = 0) {
    if (this.hintLock > 0 && lock === 0) return;
    this.hint = text;
    this.hintLock = lock;
  }
}
