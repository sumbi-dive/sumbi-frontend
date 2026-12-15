import { Application, Container } from 'pixi.js';
import { SeaAudio } from '../audio/audio';
import { fishById, ruleById } from '../data';
import { t } from '../i18n';
import { learnRule, meetFish, persist, save } from '../save';
import { Diver } from '../sea/diver';
import { Reef } from '../sea/fish';
import { PLATE_DEPTH, PX, SEABED_DEPTH, SeaWorld } from '../sea/world';
import { UI, type Screen } from '../ui/ui';

// ── 다이빙 숫자들 (Lv.1 기준) ─────────────────────────────
/** 들이쉬기 4초, 내쉬기 6초 */
const INHALE = 4;
const EXHALE = 6;
/** 첫 입수 전에 필요한 호흡 횟수 */
const FIRST_CYCLES = 3;
/** 이만큼 내려가면 귀가 아파요 (m) */
const EAR_LIMIT = 1.4;
/** 가만히 미끄러질 때 숨이 바닥나기까지 (초) */
const O2_SECONDS = 58;
const PROTOCOL_SECONDS = 15;

type Dir = 'down' | 'up';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(x, 0, 1));

export class Game {
  private ui: UI;
  private audio = new SeaAudio();
  private world = new SeaWorld();
  private camera = new Container();
  private reef: Reef;
  private me = new Diver(0x1f2f45, 0x2ec4b6, 0x2ec4b6);
  private buddy = new Diver(0x3a2f45, 0xff9f6e, 0xff9f6e);
  private vignette: HTMLElement;

  private screen: Screen = 'title';
  private paused = false;
  private holding = false;

  // 세션
  private sessionLen = 300;
  private sessionTime = 0;
  private dives = 0;
  private maxDepth = 0;
  private metToday = new Set<string>();
  private timeUpShown = false;

  // 수면 (브리드업과 휴식)
  private cycleT = 0;
  private cycles = 0;
  private needCycles = FIRST_CYCLES;
  private restLeft = 0;
  private syncTime = 0;
  private totalTime = 0;
  private presses: number[] = [];
  private quality = 0.5;

  // 물속
  private depth = 0;
  private vel = 0;
  private dir: Dir = 'down';
  private o2 = 1;
  private eqBase = 0;
  private pain = false;
  private diveTime = 0;
  private nextContraction = 0;
  private shake = 0;
  private hintLock = 0;
  private atPlate = false;
  private seen = new Map<string, number>();

  // 버디
  private buddyDepth = 0;
  private buddyX = 160;

  // 수면 프로토콜과 구조
  private protocolLeft = 0;
  private protocolDone: string[] = [];
  private rescueT = 0;
  private rescueDone = false;

  private camY = 0;
  private bob = 0;

  constructor(private app: Application, uiRoot: HTMLElement) {
    this.vignette = document.getElementById('vignette')!;
    this.camera.addChild(this.world.root);
    app.stage.addChild(this.camera);

    this.reef = new Reef(this.world.actors, this.halfW());
    this.me.view.scale.set(0.7);
    this.buddy.view.scale.set(0.7);
    this.world.actors.addChild(this.buddy.view, this.me.view);

    this.ui = new UI(uiRoot, {
      onStart: (m) => this.startSession(m),
      onGo: () => this.startDive(),
      onEqualize: () => this.equalize(),
      onUp: () => this.turnUp(),
      onProtocol: (id) => this.protocolStep(id),
      onMute: () => this.toggleMute(),
      onHome: () => this.goTitle(),
      onAgain: () => this.startSession(this.sessionLen / 60),
      onPause: (p) => (this.paused = p),
    });
    this.ui.setMuted(save.muted);
    this.audio.setMuted(save.muted);

    this.bindInput();
    this.layout();
    window.addEventListener('resize', () => this.layout());
    app.ticker.add((tk) => this.tick(Math.min(0.05, tk.deltaMS / 1000)));

    this.goTitle();
    if (!save.safetySeen) {
      this.ui.showSafety(() => {
        save.safetySeen = true;
        persist();
      });
    }
  }

  // ── 화면 크기 ───────────────────────────────────────
  private get scale() {
    const { width, height } = this.app.screen;
    return clamp(Math.min(width / 720, height / 780), 0.62, 1.2);
  }

  private halfW() {
    return this.app.screen.width / 2 / this.scale;
  }

  private layout() {
    this.camera.scale.set(this.scale);
    this.camera.x = this.app.screen.width / 2;
  }

  // ── 입력 ───────────────────────────────────────────
  private bindInput() {
    const sea = this.app.canvas;
    const down = () => this.press(true);
    const up = () => this.press(false);
    sea.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('blur', up);
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      if (k === ' ') {
        e.preventDefault();
        this.press(true);
      } else if (k === 'e') this.equalize();
      else if (k === 'arrowup' || k === 'w') this.turnUp();
      else if (k === 'enter' && this.screen === 'surface' && !this.paused) this.startDive();
      else if (this.screen === 'protocol' && ['1', '2', '3'].includes(k)) {
        const btn = document.querySelectorAll<HTMLButtonElement>('.pbtn')[Number(k) - 1];
        btn?.click();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === ' ') this.press(false);
    });
  }

  private press(on: boolean) {
    if (on) this.audio.start();
    if (on && !this.holding && this.screen === 'surface') this.presses.push(this.sessionTime);
    this.holding = on;
  }

  private toggleMute() {
    save.muted = !save.muted;
    persist();
    this.audio.setMuted(save.muted);
    this.ui.setMuted(save.muted);
  }

  // ── 수칙 ───────────────────────────────────────────
  /** 처음 배우는 수칙이면 카드로 보여줘요 */
  private learn(id: string, blocking = false, onClose?: () => void) {
    const rule = ruleById(id);
    const isNew = learnRule(id);
    if (!rule) return;
    if (blocking) {
      this.ui.modal(t('rule.new'), rule.title, [rule.body], t('safety.ok'), onClose);
      if (isNew) this.audio.chime();
    } else if (isNew) {
      this.ui.toast(t('rule.new'), rule.title, rule.body, 'rule');
      this.audio.chime();
    }
  }

  private hint(text: string, lock = 0) {
    if (this.hintLock > 0 && lock === 0) return;
    this.hintLock = lock;
    this.ui.setHint(text);
  }

  // ── 흐름 ───────────────────────────────────────────
  private setScreen(s: Screen) {
    this.screen = s;
    this.ui.setScreen(s);
  }

  private goTitle() {
    this.setScreen('title');
    this.depth = 0;
    this.ui.showTitle();
  }

  private startSession(minutes: number) {
    this.audio.start();
    save.minutes = minutes;
    persist();
    this.sessionLen = minutes * 60;
    this.sessionTime = 0;
    this.dives = 0;
    this.maxDepth = 0;
    this.metToday.clear();
    this.timeUpShown = false;
    this.o2 = 1;
    this.enterSurface(FIRST_CYCLES, 0);
    this.learn('buddy');
    this.ui.toast(t('buddy.name'), t('buddy.hello'));
  }

  private enterSurface(cycles: number, rest: number) {
    this.setScreen('surface');
    this.depth = 0;
    this.vel = 0;
    this.cycleT = 0;
    this.cycles = 0;
    this.needCycles = cycles;
    this.restLeft = rest;
    this.syncTime = 0;
    this.totalTime = 0;
    this.presses = [];
    this.me.rotationTarget = Math.PI / 2;
    this.audio.heartOn = false;
    this.hintLock = 0;
    this.hint(t('breathe.hint'));
  }

  private get surfaceReady() {
    return this.cycles >= this.needCycles && this.restLeft <= 0;
  }

  private startDive() {
    if (this.screen !== 'surface' || !this.surfaceReady || this.paused) return;
    this.quality = this.totalTime > 0 ? this.syncTime / this.totalTime : 0.5;
    this.setScreen('dive');
    this.ui.setUpVisible(true);
    this.ui.setUpEmphasis(false);
    this.depth = 0.4;
    this.vel = 0.8;
    this.dir = 'down';
    this.eqBase = 0;
    this.pain = false;
    this.diveTime = 0;
    this.atPlate = false;
    this.lastDiveMax = 0;
    this.nextContraction = 0;
    this.me.rotationTarget = Math.PI;
    this.audio.heartOn = true;
    this.hintLock = 0;
    this.hint(t('dive.kickHint'), 3);
  }

  private equalize() {
    if (this.screen !== 'dive' || this.paused) return;
    const ear = this.ear;
    if (this.pain && ear > 0.8) {
      this.hint(t('dive.painStop'), 2);
      return;
    }
    if (ear > 0.15) {
      this.hint(t('dive.eqDone'), 1.2);
      if (ear >= 0.5) this.learn('equalize-early');
    }
    this.eqBase = this.depth;
    this.pain = false;
  }

  private turnUp() {
    if (this.screen !== 'dive' || this.dir === 'up' || this.paused) return;
    this.dir = 'up';
    this.pain = false;
    this.me.rotationTarget = 0;
    this.ui.setUpVisible(false);
    this.hintLock = 0;
    this.hint(t('dive.ascendHint'), 2.5);
  }

  private surfaceFromDive() {
    this.dives++;
    save.dives++;
    this.maxDepth = Math.max(this.maxDepth, this.lastDiveMax);
    save.maxDepth = Math.max(save.maxDepth, this.lastDiveMax);
    persist();
    this.depth = 0;
    this.vel = 0;
    this.audio.heartOn = false;
    this.me.rotationTarget = Math.PI / 2;
    this.setScreen('protocol');
    this.protocolLeft = PROTOCOL_SECONDS;
    this.protocolDone = [];
    const order = ['breathe', 'mask', 'ok'].sort(() => Math.random() - 0.5);
    this.ui.showProtocol(order);
    this.ui.updateProtocol([], this.protocolLeft);
  }

  private protocolStep(id: string) {
    if (this.screen !== 'protocol' || this.paused) return;
    const want = ['breathe', 'mask', 'ok'][this.protocolDone.length];
    if (id !== want) {
      this.ui.updateProtocol(this.protocolDone, this.protocolLeft, t('protocol.wrong'));
      return;
    }
    this.protocolDone.push(id);
    this.ui.updateProtocol(this.protocolDone, this.protocolLeft);
    if (this.protocolDone.length === 3) {
      const inTime = this.protocolLeft > 0;
      this.ui.toast(t('protocol.title'), inTime ? t('protocol.white') : t('protocol.late'), '', 'soft');
      this.learn('surface-protocol');
      // 물속에 있던 시간의 두 배만큼 쉬어요 (15초~60초)
      const rest = clamp(this.diveTime * 2, 15, 60);
      this.enterSurface(1, rest);
      this.learn('rest');
    }
  }

  private startRescue() {
    this.setScreen('rescue');
    this.rescueT = 0;
    this.rescueDone = false;
    this.audio.heartOn = false;
  }

  private endSession() {
    this.setScreen('summary');
    this.audio.heartOn = false;
    this.ui.showSummary({
      seconds: this.sessionTime,
      dives: this.dives,
      maxDepth: this.maxDepth,
      met: [...this.metToday],
    });
  }

  private get ear() {
    return Math.max(0, this.depth - this.eqBase) / EAR_LIMIT;
  }

  private lastDiveMax = 0;

  // ── 매 프레임 ───────────────────────────────────────
  private tick(dt: number) {
    const s = this.screen;
    const running = !this.paused && s !== 'title' && s !== 'summary';
    if (running) this.sessionTime += dt;
    if (this.hintLock > 0) this.hintLock = Math.max(0, this.hintLock - dt);

    if (running) {
      if (s === 'surface') this.tickSurface(dt);
      else if (s === 'dive') this.tickDive(dt);
      else if (s === 'protocol') this.tickProtocol(dt);
      else if (s === 'rescue') this.tickRescue(dt);
      this.ui.setClock(this.sessionLen - this.sessionTime);
    }

    this.tickBuddy(dt);
    this.tickView(dt);
  }

  private tickSurface(dt: number) {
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
    if ((inhale && this.holding) || (!inhale && !this.holding)) this.syncTime += dt;
    this.totalTime += dt;

    // 몰아쉬기: 6초 안에 네 번 넘게 누르면
    this.presses = this.presses.filter((p) => this.sessionTime - p < 6);
    if (this.presses.length >= 4) {
      this.presses = [];
      this.cycles = 0;
      this.cycleT = 0;
      this.holding = false;
      this.hint(t('breathe.fast'), 3);
      this.learn('no-hyperventilation', true);
    }

    let sub: string;
    if (this.restLeft > 0) sub = t('breathe.resting', { n: Math.ceil(this.restLeft) });
    else if (this.cycles < this.needCycles) sub = t('breathe.cycles', { n: this.cycles, m: this.needCycles });
    else sub = t('breathe.ready');
    this.ui.updateBreath(scale, inhale, sub, this.surfaceReady);

    if (this.sessionTime >= this.sessionLen) this.endSession();
  }

  private tickDive(dt: number) {
    this.diveTime += dt;
    const kicking = this.holding ? 1 : 0;

    // 얕은 곳에서는 슈트 때문에 몸이 떠올라요 (양성 부력)
    let buoy = -0.35 * (1 - this.depth / 11);
    if (this.pain && !this.holding) buoy -= 0.25;
    const push = kicking * (this.dir === 'down' ? 1.6 : -1.6);
    this.vel += (push + buoy - 1.4 * this.vel) * dt;
    if (this.pain && this.vel > 0) this.vel = 0;
    const prevDepth = this.depth;
    this.depth += this.vel * dt;

    // 바닥 플레이트
    this.atPlate = this.dir === 'down' && this.depth >= PLATE_DEPTH;
    if (this.atPlate) {
      this.depth = PLATE_DEPTH;
      this.vel = Math.min(0, this.vel);
      this.hint(t('dive.plate'));
      this.ui.setUpEmphasis(true);
    }
    this.lastDiveMax = Math.max(this.lastDiveMax, this.depth);

    // 귀 압력: 올라가면 저절로 풀려요
    if (this.depth < this.eqBase) this.eqBase = this.depth;
    const ear = this.ear;
    if (ear >= 1 && !this.pain) {
      this.pain = true;
      this.vel = Math.min(0, this.vel);
      this.hint(t('dive.painStop'), 2.5);
      this.learn('pain-stop');
    } else if (ear >= 0.6 && !this.pain) {
      this.hint(t('dive.eqSoon'));
    }

    // 숨: 발차기하면 더 빨리 써요. 브리드업을 잘 따라 했으면 조금 아껴요
    const rate = (1 / O2_SECONDS) * (kicking ? 1.5 : 1) * (1 - 0.15 * this.quality);
    this.o2 -= rate * dt;

    // 몸이 보내는 신호
    if (this.o2 < 0.42) {
      this.nextContraction -= dt;
      if (this.nextContraction <= 0) {
        this.shake = 0.35;
        this.nextContraction = 2.5 + Math.random() * 2;
        if (this.dir === 'down') this.hint(t('dive.contraction'), 2);
        this.learn('contractions');
        this.ui.setUpEmphasis(true);
      }
    }
    if (this.diveTime > 7 && this.diveTime - dt <= 7) this.learn('dive-reflex');
    if (this.dir === 'up' && this.depth < 5 && prevDepth >= 5) {
      this.hint(t('dive.buddyComing'), 2);
      this.learn('last-meters');
    }
    if (this.sessionTime >= this.sessionLen && !this.timeUpShown) {
      this.timeUpShown = true;
      this.hint(t('dive.timeUp'), 4);
    }
    if (this.hintLock <= 0 && ear < 0.6 && !this.atPlate && this.o2 >= 0.42) {
      this.hint(this.dir === 'down' ? t('dive.kickHint') : t('dive.ascendHint'));
    }

    this.audio.bpm = 72 - Math.min(this.depth, 10) * 1.8;
    this.ui.updateHud(this.depth, this.diveTime, this.o2, ear);
    this.checkMeetings(dt);

    if (this.o2 <= 0) this.startRescue();
    else if (this.depth <= 0) this.surfaceFromDive();
  }

  private checkMeetings(dt: number) {
    // 발차기하는 동안에는 물고기를 제대로 볼 수 없어요. 가만히 있어야 만나요
    if (this.holding) return;
    const dy = this.depth * PX;
    const near = new Set<string>();
    for (const f of this.reef.fish) {
      if (Math.hypot(f.x, f.y - dy) < 130) near.add(f.sp.id);
    }
    for (const id of near) {
      const v = (this.seen.get(id) ?? 0) + dt;
      this.seen.set(id, v);
      if (v >= 1.2 && !this.metToday.has(id)) {
        this.metToday.add(id);
        const sp = fishById(id)!;
        if (meetFish(id)) {
          this.ui.toast(t('meet.new'), sp.name, sp.note, 'fish');
          this.audio.chime();
        }
        if (sp.rule) this.learn(sp.rule);
      }
    }
  }

  private tickProtocol(dt: number) {
    this.o2 = Math.min(1, this.o2 + dt / 12);
    this.protocolLeft -= dt;
    this.ui.updateProtocol(this.protocolDone, this.protocolLeft);
  }

  private tickRescue(dt: number) {
    this.rescueT += dt;
    if (this.rescueT > 1.5) {
      this.depth = Math.max(0, this.depth - dt * 3);
    }
    if (this.depth <= 0 && this.rescueT > 2 && !this.rescueDone) {
      this.rescueDone = true;
      this.depth = 0;
      this.dives++;
      this.me.rotationTarget = Math.PI / 2;
      this.ui.modal(t('rescue.title'), ruleById('blackout')!.title, [t('rescue.body'), ruleById('blackout')!.body], t('safety.ok'), () => {
        this.o2 = 0.4;
        this.enterSurface(2, 60);
      });
      learnRule('blackout');
    }
  }

  private tickBuddy(dt: number) {
    let target = 0;
    let x = 160;
    if (this.screen === 'dive' && this.dir === 'up' && this.depth < 5.5) {
      target = clamp(this.depth - 0.4, 0, 3.6);
      x = 60;
    } else if (this.screen === 'rescue') {
      target = this.depth;
      x = 26;
    }
    this.buddyDepth += (target - this.buddyDepth) * Math.min(1, dt * (this.screen === 'rescue' ? 2.5 : 1.2));
    this.buddyX += (x - this.buddyX) * Math.min(1, dt * 1.2);
    this.buddy.rotationTarget = this.buddyDepth > 0.4 ? 0 : Math.PI / 2;
    this.buddy.update(dt, this.buddyDepth > 0.3 ? 0.6 : 0.15);
    this.buddy.view.position.set(this.buddyX, this.buddyDepth * PX + (this.buddyDepth < 0.3 ? Math.sin(this.bob + 1) * 3 : 0));
  }

  private tickView(dt: number) {
    this.bob += dt * 1.6;
    const atSurface = this.depth < 0.3;
    const y = this.depth * PX + (atSurface ? Math.sin(this.bob) * 3 : 0);
    // 수심은 손끝(머리 쪽) 기준이에요. 몸은 회전에 맞춰 그 뒤에 그려요
    const rot = this.me.view.rotation;
    const reach = 46;
    this.me.view.position.set(-reach * Math.sin(rot), y + reach * Math.cos(rot));
    this.me.update(dt, this.screen === 'dive' && this.holding ? 1 : this.screen === 'surface' ? 0.1 : 0);

    // 카메라: 내려갈 땐 아래를, 올라갈 땐 위를 조금 더 보여줘요. 모래 아래로는 내려가지 않아요
    const viewH = this.app.screen.height / this.scale;
    const lead = this.screen === 'dive' ? (this.dir === 'down' ? 70 : -70) : 40;
    const lowest = (SEABED_DEPTH + 1.4) * PX - viewH * 0.54;
    const focus = Math.min(y + lead, lowest);
    this.camY += (focus - this.camY) * Math.min(1, dt * 2.5);
    let shakeX = 0;
    if (this.shake > 0) {
      this.shake -= dt;
      shakeX = Math.sin(this.shake * 60) * 5 * this.shake;
    }
    this.camera.y = this.app.screen.height * 0.46 - this.camY * this.scale;
    this.camera.x = this.app.screen.width / 2 + shakeX;

    const viewDepth = this.camY / PX;
    this.world.update(dt, this.camY, viewH, viewDepth);
    this.reef.update(
      dt,
      { x: 0, y, speed: Math.abs(this.vel) * PX * (this.holding ? 1 : 0.5), underwater: this.depth > 0.5 && this.screen === 'dive' },
      this.halfW(),
    );
    this.audio.update(this.depth, this.sessionTime);

    // 숨이 모자라면 시야가 좁아지고 색이 빠져요
    let dim = 0;
    if (this.screen === 'dive') dim = clamp((0.25 - this.o2) / 0.25, 0, 1);
    if (this.screen === 'rescue') dim = this.rescueDone ? 1 : clamp(1 - Math.max(0, this.rescueT - 1.5) / 3, 0.6, 1);
    this.vignette.style.opacity = dim.toFixed(3);
    this.app.canvas.style.filter = dim > 0.01 ? `saturate(${(1 - dim * 0.75).toFixed(2)})` : '';
  }
}
