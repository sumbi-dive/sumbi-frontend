import * as THREE from 'three';
import { SEA, TIME, WEATHER, heave } from '../seas';
import { BLUE_HOLE } from '../sea/scene';

/**
 * 숨비의 소리. 파일 없이 Web Audio로 만들어요.
 *
 * 연결 구조
 *   수면 층: 바람 · 파도 · 물거품 · 수면 핀킥        → surface ─┐
 *   물속 층: 낮은 웅웅거림 · 핀킥(먹먹하게) · 공기방울 → under   ─┼→ master → 압축기 → 스피커
 *   산호초 탁탁 (물속, 바닥 가까울수록)               → reef    ─┤
 *   심장 (물속, 깊을수록 느리게)                       → heart   ─┤
 *   후크 호흡 (수면에 나올 때)                          ─────────┘
 * 수면을 지나는 순간 수면 층과 물속 층을 한 번에 바꿔 끼워요.
 *
 * 바다와 시간대마다 소리가 달라요 (seas.json, times.json의 sound)
 * - 제주: 파도가 세고, 물러가는 파도에 자갈이 자글자글 굴러요. 갈매기가 울어요
 * - 열대: 딱총새우가 더 많고, 제비갈매기가 높게 울어요
 * - 해 질 녘과 밤: 딱총새우가 더 시끄러워지고, 물고기들이 꾸르륵 하고 불러요. 밤엔 새가 없어요
 * - 블루홀: 깊고 넓은 물이라 먼 소리가 울려요. 열대는 혹등고래 노래, 제주는 남방큰돌고래 휘파람과 딸깍 소리
 * - 깊을수록 웅웅거림이 잦아들어 고요해지고, 아주 낮은 울림만 남아요
 * - 비: 수면에선 쏴아 소리와 톡톡 빗방울, 물속에선 수면을 두드리는 먹먹한 소리 (얕을수록 커요)
 */

export interface SoundFrame {
  camera: THREE.Camera;
  depth: number;
  under: boolean;
  /** 바닥에서 눈까지 높이 (m) */
  aboveBed: number;
  /** 움직이는 빠르기 (m/s) */
  speed: number;
  /** 발차기 횟수 (바뀌면 물 가르는 소리) */
  strokes: number;
  /** 물속에 있었던 시간 (초) */
  underTime: number;
  /** 킥을 멈추고 힘을 뺀 채 있어요 (프리폴, 가만히 떠 있기) */
  still: boolean;
  time: number;
  volume: number;
  heartVolume: number;
}

const LOOKAHEAD = 0.15;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class SoundEngine {
  private ctx?: AudioContext;
  private muted = false;
  /**
   * 30-2 소리 자막: 들리는 소리를 화면에 한 줄로 (소리를 꺼도, 못 들어도 알 수 있게).
   * text가 null이면 그 자막을 내려요. hold면 내릴 때까지 떠 있어요
   */
  onCaption: ((key: string, text: string | null, hold?: boolean) => void) | null = null;
  private ringing = false;
  private cc(key: string, text: string | null, hold = false) {
    this.onCaption?.(key, text, hold);
  }

  // 층
  private master!: GainNode;
  private surface!: GainNode;
  private under!: GainNode;
  private reef!: GainNode;
  private heart!: GainNode;
  // 물속 핀킥을 먹먹하게 만드는 필터
  private underMuffle!: BiquadFilterNode;
  // 배경음
  private windGain!: GainNode;
  private waveGain!: GainNode;
  private foamGain!: GainNode;
  private rumbleFilter!: BiquadFilterNode;
  private rumbleGain!: GainNode;
  // 방향 있는 공기방울 줄기
  private ventPanner!: PannerNode;
  private ventGain!: GainNode;

  private white!: AudioBuffer;
  private brown!: AudioBuffer;
  private click!: AudioBuffer;

  private nextClick = 0;
  private nextBeat = 0;
  private nextBubble = 0;
  private lastStrokes = 0;
  private wasUnder = false;
  private bpm = 72;
  private reefLevel = 0;
  private lastUpdate = 0;
  // 바다·시간대 소리
  private readonly shrimpK = SEA.sound.shrimp * TIME.sound.shrimp;
  private pebbleBus!: GainNode;
  private lastSwell = 0;
  private swellRising = false;
  private nextBird = 0;
  private nextGrunt = 0;
  // 블루홀: 먼 소리가 울리는 층과 깊은 곳의 낮은 울림
  private deepBus!: GainNode;
  private rareBus!: GainNode;
  private rainUnder?: GainNode;
  private nextDrop = 0;
  private droneGain!: GainNode;
  private nextDeep = 0;

  /** 확인용 숫자 (개발 중 콘솔에서 봐요) */
  readonly stats = { clicks: 0, beats: 0, bubbles: 0, swishes: 0, bpm: 72, muffleHz: 0, rumbleHz: 0, reef: 0, pebbles: 0, birds: 0, grunts: 0, deep: 0, deepLevel: 0, drone: 0 };

  constructor(private ventPosition: THREE.Vector3) {}

  get running() {
    return this.ctx?.state === 'running';
  }

  /** 화면이 숨겨지면 쉬고, 돌아오면 다시 (아직 시작 전이면 아무것도 안 해요) */
  setSuspended(off: boolean) {
    if (!this.ctx) return;
    void (off ? this.ctx.suspend() : this.ctx.resume());
  }

  /** 브라우저 정책상 사용자가 처음 누를 때 시작해야 해요 */
  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.white = this.noise('white', 3);
    this.brown = this.noise('brown', 4);
    this.click = this.makeClick();

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    comp.connect(ctx.destination);
    // 블랙아웃 때 모든 소리를 멀어지게 하는 층
    this.fade = this.gain(1, comp);
    this.master = this.gain(this.muted ? 0 : 0.8, this.fade);

    this.surface = this.gain(1, this.master);
    this.under = this.gain(0, this.master);
    this.reef = this.gain(0, this.master);
    this.heart = this.gain(0, this.master);

    this.underMuffle = ctx.createBiquadFilter();
    this.underMuffle.type = 'lowpass';
    this.underMuffle.frequency.value = 900;
    this.underMuffle.connect(this.under);

    // 수면: 바람 (분홍 잡음을 넓게 거른 소리)
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 520;
    windFilter.Q.value = 0.6;
    this.windGain = this.gain(0.12, this.surface);
    this.loop(this.noise('pink', 4), windFilter).connect(this.windGain);

    // 수면: 파도 (낮게 밀려왔다 빠지는 소리)
    const waveFilter = ctx.createBiquadFilter();
    waveFilter.type = 'lowpass';
    waveFilter.frequency.value = 700;
    this.waveGain = this.gain(0.3, this.surface);
    this.loop(this.brown, waveFilter).connect(this.waveGain);

    // 수면: 부서지는 물거품 (파도 꼭대기에서만)
    const foamFilter = ctx.createBiquadFilter();
    foamFilter.type = 'bandpass';
    foamFilter.frequency.value = 2600;
    foamFilter.Q.value = 0.7;
    this.foamGain = this.gain(0, this.surface);
    this.loop(this.white, foamFilter).connect(this.foamGain);

    // 물속: 낮고 깊은 웅웅거림
    this.rumbleFilter = ctx.createBiquadFilter();
    this.rumbleFilter.type = 'lowpass';
    this.rumbleFilter.frequency.value = 340;
    this.rumbleFilter.Q.value = 0.9;
    this.rumbleGain = this.gain(0.9, this.under);
    this.loop(this.brown, this.rumbleFilter).connect(this.rumbleGain);

    // 산호초 탁탁: 높은 소리만 남겨요
    const reefHp = ctx.createBiquadFilter();
    reefHp.type = 'highpass';
    reefHp.frequency.value = 1800;
    reefHp.connect(this.reef);
    this.reefInput = reefHp;

    // 방향 있는 공기방울 줄기: 머리에 맞춘 입체 음향(HRTF)
    this.ventPanner = new PannerNode(ctx, {
      panningModel: 'HRTF',
      distanceModel: 'inverse',
      refDistance: 1.5,
      maxDistance: 60,
      rolloffFactor: 1.1,
      positionX: this.ventPosition.x,
      positionY: this.ventPosition.y,
      positionZ: this.ventPosition.z,
    });
    this.ventGain = this.gain(0.9, this.ventPanner);
    this.ventPanner.connect(this.under);

    // 자갈 구르는 소리: 수면에선 그대로, 물속에선 얕을 때만 작게
    const pebbleLp = ctx.createBiquadFilter();
    pebbleLp.type = 'lowpass';
    pebbleLp.frequency.value = 3200;
    this.pebbleBus = this.gain(0, pebbleLp);
    pebbleLp.connect(this.master);

    // 블루홀의 먼 소리: 넓은 물속에서 길게 울리도록 잔향(만든 잔향)을 거쳐요
    const verb = ctx.createConvolver();
    verb.buffer = this.makeVerb(4.5);
    const deepLp = ctx.createBiquadFilter();
    deepLp.type = 'lowpass';
    deepLp.frequency.value = 2400;
    this.deepBus = this.gain(0, deepLp);
    deepLp.connect(verb);
    verb.connect(this.under);
    deepLp.connect(this.gain(0.25, this.under));

    // 드문 손님의 소리 (혹등고래 노래): 어디서나 멀리서 오는 소리라 더 길게 울려요
    const rareVerb = ctx.createConvolver();
    rareVerb.buffer = this.makeVerb(6);
    const rareLp = ctx.createBiquadFilter();
    rareLp.type = 'lowpass';
    rareLp.frequency.value = 1600;
    this.rareBus = this.gain(1, rareLp);
    rareLp.connect(rareVerb);
    rareVerb.connect(this.gain(1.2, this.under));
    rareLp.connect(this.gain(0.3, this.under));

    // 깊은 곳의 아주 낮은 울림 (블루홀의 '파란 고요')
    this.droneGain = this.gain(0, this.under);
    for (const [hz, v] of [[43, 1], [64.5, 0.45], [86, 0.2]] as const) {
      const o = ctx.createOscillator();
      o.frequency.value = hz;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rand(0.05, 0.11);
      const depth = this.gain(hz * 0.012);
      lfo.connect(depth).connect(o.frequency);
      o.connect(this.gain(v * 0.5, this.droneGain));
      o.start();
      lfo.start();
    }

    if (WEATHER.rain > 0) {
      // 수면: 넓게 쏴아 (높은 잡음)
      const hiss = ctx.createBiquadFilter();
      hiss.type = 'highpass';
      hiss.frequency.value = 2200;
      const hissLp = ctx.createBiquadFilter();
      hissLp.type = 'lowpass';
      hissLp.frequency.value = 9000;
      this.loop(this.noise('pink', 3), hiss).connect(hissLp).connect(this.gain(0.32 * WEATHER.rain, this.surface));
      // 물속: 수면을 두드리는 먹먹한 소리
      const thud = ctx.createBiquadFilter();
      thud.type = 'bandpass';
      thud.frequency.value = 700;
      thud.Q.value = 0.5;
      this.rainUnder = this.gain(0, this.under);
      this.loop(this.noise('pink', 3), thud).connect(this.rainUnder);
    }

    const now = ctx.currentTime;
    this.nextClick = this.nextBeat = this.nextBubble = now + 0.1;
    this.nextBird = now + rand(3, 8);
    this.nextDeep = now + rand(4, 9);
    this.nextGrunt = now + rand(2, 5);
  }

  private reefInput!: AudioNode;
  private fade!: GainNode;
  private ringGain?: GainNode;

  /** 귀 울림 (0~1): 압력이 쌓이면 가늘고 높은 소리가 들려요 */
  setRinging(level: number) {
    const ring = level >= 0.6;
    if (ring !== this.ringing) {
      this.ringing = ring;
      this.cc('ear', ring ? '👂 귀에서 삐— 울려요 · 이퀄라이징' : null, true);
    }
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (!this.ringGain) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 5200;
      const trem = ctx.createOscillator();
      trem.frequency.value = 5.5;
      const tremGain = this.gain(0.4);
      this.ringGain = this.gain(0, this.master);
      const body = this.gain(0.6, this.ringGain);
      trem.connect(tremGain).connect(body.gain);
      osc.connect(body);
      osc.start();
      trem.start();
    }
    const v = level < 0.6 ? 0 : Math.min(1, (level - 0.6) / 0.4) * 0.05;
    this.ringGain.gain.setTargetAtTime(v, ctx.currentTime, 0.15);
  }

  /** 이퀄라이징: 귀에서 작게 '뽁' */
  pop() {
    this.cc('pop', '👂 뽁 · 귀가 뚫렸어요');
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(900, t);
    osc.frequency.exponentialRampToValueAtTime(240, t + 0.05);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.1);
    this.burst(t, this.brown, 300, 0.15, 0.25, this.master);
  }

  /** 수중 카메라 셔터: 하우징 안에서 작게 '찰칵' */
  shutter() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    this.burst(t, this.white, 3200, 0.03, 0.22, this.master, 2);
    this.burst(t + 0.07, this.white, 2400, 0.04, 0.18, this.master, 2);
  }

  /** 횡격막 수축: 몸 안에서 울리는 둔한 '쿵' */
  contraction() {
    this.cc('contraction', '💓 꿀렁 · 배가 숨을 찾아요');
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(70, t);
    osc.frequency.exponentialRampToValueAtTime(32, t + 0.3);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.8, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.45);
  }

  /** 브리드업 숨소리: 들이쉴 때 4초, 내쉴 때 6초 */
  breathCue(inhale: boolean) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const len = inhale ? 3.6 : 5.4;
    const src = ctx.createBufferSource();
    src.buffer = this.white;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.1;
    f.frequency.setValueAtTime(inhale ? 700 : 520, t);
    f.frequency.linearRampToValueAtTime(inhale ? 1100 : 380, t + len);
    const g = ctx.createGain();
    const peak = inhale ? 0.07 : 0.05;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + len * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(f).connect(g).connect(this.surface);
    src.start(t, rand(0, 1));
    src.stop(t + len + 0.05);
  }

  /** 블랙아웃: 모든 소리가 멀어져요 (0이면 원래대로) */
  setBlackout(level: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.fade.gain.setTargetAtTime(1 - level * 0.97, ctx.currentTime, level > 0 ? 0.5 : 0.3);
  }

  /** 버디가 얼굴에 '후~' 하고 바람을 불어요 */
  blow() {
    this.cc('blow', '💨 훅 · 후크 호흡');
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    for (const at of [0, 1.1]) {
      const t = ctx.currentTime + at;
      const src = ctx.createBufferSource();
      src.buffer = this.white;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 900;
      f.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
      src.connect(f).connect(g).connect(this.master);
      src.start(t, rand(0, 1));
      src.stop(t + 0.85);
    }
  }

  /** 새 물고기를 만났을 때 맑은 두 음 */
  chime() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    [784, 1175].forEach((hz, i) => {
      const t = ctx.currentTime + i * 0.14;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = hz;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + 1.5);
    });
  }

  /**
   * 숨비소리: 해녀가 물 위로 올라와 오므린 입술 사이로 길게 내쉬는 '호오이~' 휘파람 같은 숨.
   * 좁은 대역의 바람 소리와 가는 휘파람 음을 같은 높낮이로 움직여요
   */
  sumbi(volume = 1, tone = 1) {
    this.cc('sumbi', volume < 0.5 ? '🌬️ 멀리서 휘이— 숨비소리' : '🌬️ 휘이— 숨비소리');
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || volume < 0.02) return;
    const t = ctx.currentTime + 0.02;
    const dur = 1.7 * (tone < 1 ? 1.25 : 1);
    // 높낮이: '호' 낮게 시작해 '오' 올라갔다가 '이~' 길게 끌며 조금 내려와요
    const pitch = (p: AudioParam, k: number) => {
      k *= tone;
      p.setValueAtTime(1350 * k, t);
      p.linearRampToValueAtTime(1900 * k, t + 0.35);
      p.linearRampToValueAtTime(2250 * k, t + 0.8);
      p.linearRampToValueAtTime(1800 * k, t + dur);
    };
    const env = (g: GainNode, peak: number) => {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.12);
      g.gain.setValueAtTime(peak, t + 0.9);
      g.gain.exponentialRampToValueAtTime(peak * 0.6, t + dur - 0.4);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    };
    // 바람 소리
    const src = ctx.createBufferSource();
    src.buffer = this.white;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 9;
    pitch(bp.frequency, 1);
    const g1 = ctx.createGain();
    env(g1, 0.5 * volume);
    src.connect(bp).connect(g1).connect(this.master);
    src.start(t, rand(0, 1));
    src.stop(t + dur + 0.05);
    // 가는 휘파람 음 (살짝 떨려요)
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    pitch(osc.frequency, 1);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.5;
    const lg = ctx.createGain();
    lg.gain.value = 18;
    lfo.connect(lg).connect(osc.frequency);
    const g2 = ctx.createGain();
    env(g2, 0.045 * volume);
    osc.connect(g2).connect(this.master);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + dur + 0.05);
    lfo.stop(t + dur + 0.05);
    // 내쉰 뒤 깊게 들이마셔요 (내 숨비소리일 때만)
    if (volume >= 1) this.hookBreath(t + dur + 0.25);
  }

  /** 수면 프로토콜의 후크 호흡 */
  breathe() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.hookBreath(ctx.currentTime + 0.02);
  }

  setMuted(m: boolean) {
    this.muted = m;
  }

  // ── 매 프레임 ───────────────────────────────────────
  update(f: SoundFrame) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    this.master.gain.setTargetAtTime(this.muted ? 0 : f.volume, now, 0.1);
    this.updateListener(f.camera);

    // 수면을 지나는 순간: 소리를 한 번에 바꿔 끼워요
    if (f.under !== this.wasUnder) {
      this.wasUnder = f.under;
      if (f.under) this.enterWater(now);
      else this.leaveWater(now, f.underTime);
    }

    const d = Math.max(0, f.depth);
    if (!f.under) {
      // 파도: 천천히 부풀었다 빠져요
      // 너울이 높은 날은 몸이 오르내리는 물결과 박자를 맞춰 크게 철썩여요
      const calm = 0.5 + 0.5 * Math.sin(f.time * 0.55) * Math.sin(f.time * 0.21 + 1.3);
      const big = 0.5 + heave(f.time) / (0.56 * Math.max(0.01, WEATHER.swell));
      const swell = calm + (big - calm) * WEATHER.swell;
      const W = SEA.sound.waves * (0.75 + 0.6 * WEATHER.swell);
      this.waveGain.gain.setTargetAtTime((0.18 + 0.4 * swell) * W, now, 0.25);
      this.foamGain.gain.setTargetAtTime((0.02 + 0.16 * Math.max(0, swell - 0.6) / 0.4) * W, now, 0.15);
      this.windGain.gain.setTargetAtTime((0.1 + 0.06 * Math.sin(f.time * 0.13) * Math.sin(f.time * 0.37)) * TIME.sound.wind, now, 0.5);
    }
    // 파도가 꼭대기를 지나 물러갈 때 자갈이 굴러요 (수면에서 크게, 물속은 얕을 때만)
    {
      const swell = 0.5 + 0.5 * Math.sin(f.time * 0.55) * Math.sin(f.time * 0.21 + 1.3);
      const rising = swell > this.lastSwell;
      if (this.swellRising && !rising && swell > 0.62 && SEA.sound.pebbles > 0) this.pebbles(now, swell);
      this.swellRising = rising;
      this.lastSwell = swell;
      const pebbleVol = SEA.sound.pebbles * (f.under ? 0.35 * Math.exp(-d / 2.5) : 1);
      this.pebbleBus.gain.setTargetAtTime(pebbleVol, now, 0.2);
    }
    // 비: 물속에선 얕을수록 크게, 수면에선 가까운 빗방울이 톡톡
    if (this.rainUnder) {
      this.rainUnder.gain.setTargetAtTime(f.under ? 0.5 * WEATHER.rain * Math.exp(-d / 4) : 0, now, 0.3);
      if (!f.under) this.scheduleDrops(now);
      else this.nextDrop = now + 0.1;
    }
    // 바닷새는 수면에 있을 때만 들려요
    if (!f.under && TIME.sound.birds > 0 && now > this.nextBird) {
      this.bird(now);
      this.nextBird = now + rand(7, 18) / TIME.sound.birds;
    }
    // 해 질 녘과 밤: 물고기들이 꾸르륵 불러요
    if (f.under && TIME.sound.chorus > 0 && now > this.nextGrunt) {
      this.grunt(now, TIME.sound.chorus);
      this.nextGrunt = now + rand(1.5, 6) / TIME.sound.chorus;
    } else if (!f.under) this.nextGrunt = Math.max(this.nextGrunt, now + 1);

    // 물속: 깊을수록 낮고 먹먹하게
    const rumbleHz = Math.max(110, 340 - d * 20);
    const muffleHz = 250 + 1300 * Math.exp(-d * 0.14);
    this.rumbleFilter.frequency.setTargetAtTime(rumbleHz, now, 0.3);
    // 12m까지는 웅웅거림이 커지다가, 그보다 깊으면 잦아들어 고요해져요
    const hush = 1 - 0.45 * Math.min(1, Math.max(0, (d - 12) / 8));
    this.rumbleGain.gain.setTargetAtTime((0.75 + Math.min(d, 12) * 0.03 + 0.08 * Math.sin(f.time * 0.17)) * hush, now, 0.4);
    this.underMuffle.frequency.setTargetAtTime(muffleHz, now, 0.3);
    this.stats.rumbleHz = Math.round(rumbleHz);
    this.stats.muffleHz = Math.round(muffleHz);

    // 블루홀: 가까울수록, 깊을수록 먼 소리가 또렷해요 (물 밖에선 안 들려요)
    {
      const p = f.camera.position;
      const away = Math.hypot(p.x - BLUE_HOLE.x, p.z - BLUE_HOLE.z);
      const near = Math.max(0, 1 - Math.max(0, away - BLUE_HOLE.outer) / 22);
      const deepLevel = f.under ? near * (0.35 + 0.65 * Math.min(1, d / 12)) : 0;
      this.deepBus.gain.setTargetAtTime(deepLevel, now, 0.8);
      this.stats.deepLevel = Number(deepLevel.toFixed(2));
      if (f.under && deepLevel > 0.05 && now > this.nextDeep) {
        if (SEA.sound.deep === 'whale') this.whale(now);
        else this.dolphins(now);
        this.nextDeep = now + (SEA.sound.deep === 'whale' ? rand(14, 28) : rand(9, 20));
      }
      // 12m 아래부터 낮은 울림이 깔려요
      const drone = f.under ? Math.min(1, Math.max(0, (d - 12) / 8)) * 0.28 : 0;
      this.droneGain.gain.setTargetAtTime(drone, now, 1.2);
      this.stats.drone = Number(drone.toFixed(2));
    }

    // 산호초 탁탁: 바닥에 가까울수록 커져요
    this.reefLevel = f.under ? Math.exp(-Math.max(0, f.aboveBed - 0.5) / 3.2) : 0;
    this.reef.gain.setTargetAtTime(this.reefLevel * Math.min(1.5, Math.sqrt(this.shrimpK)), now, 0.3);
    this.stats.reef = Number(this.reefLevel.toFixed(2));
    if (f.under) this.scheduleClicks(now);
    else this.nextClick = now + 0.1;

    // 심장: 물에 들어가고 2초에 걸쳐 들려오고, 깊을수록 느려져요 (잠수 반사)
    // 10m까지 52, 20m까지 46. 힘을 빼고 가만히 있으면(프리폴) 조금 더 느려져요
    const relax = f.under && f.still && d > 2 ? 5 : 0;
    const targetBpm = 72 - Math.min(d, 10) * 2 - Math.max(0, Math.min(d, 20) - 10) * 0.6 - relax;
    // 화면이 느리게 그려져도 같은 빠르기로 바뀌도록 실제 흐른 시간으로 계산해요
    const dt = Math.min(0.5, Math.max(0, now - this.lastUpdate));
    this.lastUpdate = now;
    this.bpm += (targetBpm - this.bpm) * Math.min(1, dt * 0.35);
    this.stats.bpm = Math.round(this.bpm);
    const heartOn = f.under ? Math.min(1, f.underTime / 2) * f.heartVolume : 0;
    this.heart.gain.setTargetAtTime(heartOn * 0.9, now, f.under ? 0.4 : 0.08);
    if (f.under) this.scheduleBeats(now);
    else this.nextBeat = now + 0.5;

    // 공기방울 줄기
    if (f.under) this.scheduleBubbles(now);
    else this.nextBubble = now + 0.1;

    // 발차기할 때마다 물 가르는 소리
    if (f.strokes !== this.lastStrokes) {
      this.lastStrokes = f.strokes;
      this.swish(now, f.under, f.speed);
    }
  }

  private updateListener(camera: THREE.Camera) {
    const l = this.ctx!.listener;
    const p = camera.position;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    if (l.positionX) {
      const t = this.ctx!.currentTime;
      l.positionX.setTargetAtTime(p.x, t, 0.02);
      l.positionY.setTargetAtTime(p.y, t, 0.02);
      l.positionZ.setTargetAtTime(p.z, t, 0.02);
      l.forwardX.setTargetAtTime(fwd.x, t, 0.02);
      l.forwardY.setTargetAtTime(fwd.y, t, 0.02);
      l.forwardZ.setTargetAtTime(fwd.z, t, 0.02);
      l.upX.setTargetAtTime(up.x, t, 0.02);
      l.upY.setTargetAtTime(up.y, t, 0.02);
      l.upZ.setTargetAtTime(up.z, t, 0.02);
    } else {
      // 오래된 브라우저 (사파리 일부)
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }
  }

  // ── 수면을 지날 때 ──────────────────────────────────
  private enterWater(now: number) {
    // 바깥 소리는 뚝 끊기고, 물속 소리가 밀려와요
    this.surface.gain.cancelScheduledValues(now);
    this.surface.gain.setTargetAtTime(0, now, 0.03);
    this.under.gain.cancelScheduledValues(now);
    this.under.gain.setTargetAtTime(1, now + 0.05, 0.25);
    // 얼굴 주변에서 쏟아지는 공기방울
    this.burst(now, this.brown, 500, 0.6, 0.7, this.under);
    for (let i = 0; i < 22; i++) this.blip(now + rand(0, 0.55), this.under, rand(0.08, 0.22));
  }

  private leaveWater(now: number, underTime: number) {
    this.under.gain.cancelScheduledValues(now);
    this.under.gain.setTargetAtTime(0, now, 0.04);
    this.surface.gain.cancelScheduledValues(now);
    this.surface.gain.setTargetAtTime(1, now, 0.06);
    // 물이 흘러내리는 소리
    this.burst(now, this.white, 2200, 0.4, 0.35, this.surface);
    // 후크 호흡은 수면 프로토콜에서 직접 해요
    void underTime;
  }

  // ── 소리 조각들 ───────────────────────────────────
  private scheduleClicks(now: number) {
    // 바닥 가까이일수록 더 자주
    const perSec = (14 + 46 * this.reefLevel) * this.shrimpK;
    while (this.nextClick < now + LOOKAHEAD) {
      const t = Math.max(this.nextClick, now);
      const src = this.ctx!.createBufferSource();
      src.buffer = this.click;
      src.playbackRate.value = rand(0.6, 1.7);
      const g = this.gain(rand(0.04, 0.35));
      const pan = this.ctx!.createStereoPanner();
      pan.pan.value = rand(-1, 1);
      src.connect(g).connect(pan).connect(this.reefInput);
      src.start(t);
      src.onended = () => pan.disconnect();
      this.stats.clicks++;
      this.nextClick += -Math.log(1 - Math.random()) / perSec;
    }
  }

  private scheduleBeats(now: number) {
    while (this.nextBeat < now + LOOKAHEAD) {
      const t = Math.max(this.nextBeat, now);
      // 두근: 강하게 한 번, 약하게 한 번
      this.thump(t, 0.9);
      this.thump(t + 0.17, 0.55);
      this.stats.beats++;
      this.nextBeat = t + 60 / this.bpm;
    }
  }

  private scheduleBubbles(now: number) {
    while (this.nextBubble < now + LOOKAHEAD) {
      const t = Math.max(this.nextBubble, now);
      this.blip(t, this.ventGain, rand(0.15, 0.5));
      this.stats.bubbles++;
      // 공기방울은 뭉쳐서 나왔다가 잠깐 쉬어요
      this.nextBubble += Math.random() < 0.15 ? rand(0.25, 0.6) : rand(0.03, 0.12);
    }
  }

  private thump(t: number, vol: number) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(58, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.15);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    osc.connect(g).connect(this.heart);
    osc.start(t);
    osc.stop(t + 0.22);
  }

  /** 물러가는 파도에 자갈이 자글자글 굴러요: 작은 딸깍 소리를 1.6초에 걸쳐 흩뿌려요 */
  private pebbles(now: number, swell: number) {
    const ctx = this.ctx!;
    const n = Math.round(26 + 30 * swell);
    for (let i = 0; i < n; i++) {
      // 처음에 몰려 있다가 점점 드문드문
      const t = now + 1.6 * Math.pow(Math.random(), 1.6);
      const src = ctx.createBufferSource();
      src.buffer = this.click;
      src.playbackRate.value = rand(0.35, 0.8);
      const g = this.gain(rand(0.03, 0.13) * (1 - (t - now) / 2));
      const pan = ctx.createStereoPanner();
      pan.pan.value = rand(-0.9, 0.9);
      src.connect(g).connect(pan).connect(this.pebbleBus);
      src.start(t);
      src.onended = () => pan.disconnect();
    }
    this.stats.pebbles++;
  }

  /** 가까이 떨어지는 빗방울: 짧고 높은 톡 소리 */
  private scheduleDrops(now: number) {
    const ctx = this.ctx!;
    const perSec = 22 * WEATHER.rain;
    while (this.nextDrop < now + LOOKAHEAD) {
      const t = Math.max(this.nextDrop, now);
      const o = ctx.createOscillator();
      const f0 = rand(1400, 4200);
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f0 * 1.6, t + 0.02);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(rand(0.01, 0.05), t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
      const pan = ctx.createStereoPanner();
      pan.pan.value = rand(-1, 1);
      o.connect(g).connect(pan).connect(this.surface);
      o.start(t);
      o.stop(t + 0.04);
      o.onended = () => pan.disconnect();
      this.nextDrop += -Math.log(1 - Math.random()) / perSec;
    }
  }

  /** 바닷새 한 마리가 두세 번 울어요. 제주는 갈매기(끼우우), 열대는 제비갈매기(키이익) */
  private bird(now: number) {
    const ctx = this.ctx!;
    const gull = SEA.sound.bird === 'gull';
    const pan = ctx.createStereoPanner();
    pan.pan.value = rand(-0.85, 0.85);
    pan.connect(this.surface);
    const calls = Math.floor(rand(2, gull ? 5 : 3));
    const far = rand(0.45, 1);
    for (let i = 0; i < calls; i++) {
      const t = now + i * (gull ? rand(0.42, 0.55) : rand(0.3, 0.4));
      const len = gull ? rand(0.3, 0.42) : rand(0.18, 0.26);
      const base = (gull ? 1250 : 2500) * rand(0.94, 1.06);
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.linearRampToValueAtTime(base * (gull ? 1.45 : 1.25), t + len * 0.25);
      osc.frequency.exponentialRampToValueAtTime(base * (gull ? 0.82 : 0.75), t + len);
      // 목소리처럼 좁은 대역만 남겨요
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = base * 1.3;
      bp.Q.value = 3.5;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09 * far, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      osc.connect(bp).connect(g).connect(pan);
      osc.start(t);
      osc.stop(t + len + 0.02);
      if (i === calls - 1) osc.onended = () => pan.disconnect();
    }
    this.stats.birds++;
  }

  /** 물고기 소리: 낮게 두드리는 '꾸르륵' (부레를 떨어 내는 소리) */
  private grunt(now: number, chorus: number) {
    const ctx = this.ctx!;
    const pan = ctx.createStereoPanner();
    pan.pan.value = rand(-1, 1);
    pan.connect(this.under);
    const pulses = Math.floor(rand(4, 11));
    const hz = rand(85, 160);
    const gap = rand(0.035, 0.06);
    const vol = rand(0.12, 0.3) * Math.min(1, chorus);
    for (let i = 0; i < pulses; i++) {
      const t = now + i * gap;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz * (1 + 0.04 * Math.sin(i)), t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol * (1 - (i / pulses) * 0.5), t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + gap * 0.9);
      osc.connect(g).connect(pan);
      osc.start(t);
      osc.stop(t + gap);
      if (i === pulses - 1) osc.onended = () => pan.disconnect();
    }
    this.stats.grunts++;
  }

  /**
   * 드문 만남: 멀리서 오는 혹등고래 노래 한 소절 (volume 0~1).
   * 블루홀의 먼 소리와 같은 노래를, 어디서나 들리는 따로 된 길로 보내요. 물 밖에선 안 들려요
   */
  whaleSong(volume = 1) {
    this.cc('whale', volume < 0.4 ? '🎵 아주 멀리서 고래 노래' : '🎵 고래 노래가 가까워요');
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.rareBus.gain.setValueAtTime(Math.max(0.05, Math.min(1, volume)), ctx.currentTime);
    this.whale(ctx.currentTime + 0.05, this.rareBus);
  }

  /** 드문 만남: 가까이 오는 남방큰돌고래 무리의 휘파람과 딸깍 소리 (volume 0~1) */
  dolphinCall(volume = 1) {
    this.cc('dolphin', '🎵 휘익 딸깍 · 돌고래 휘파람');
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.rareBus.gain.setValueAtTime(Math.max(0.05, Math.min(1, volume)) * 2.2, ctx.currentTime);
    this.dolphins(ctx.currentTime + 0.05, this.rareBus);
  }

  /** 혹등고래 노래 한 소절: 낮게 시작해 올라갔다 내려오는 긴 울음 두세 번 */
  private whale(now: number, bus: GainNode = this.deepBus) {
    const ctx = this.ctx!;
    const notes = Math.floor(rand(2, 5));
    let t = now;
    for (let i = 0; i < notes; i++) {
      const len = rand(1.6, 3.4);
      const f0 = rand(110, 230);
      const peak = f0 * rand(1.4, 2.3);
      const end = f0 * rand(0.75, 1.15);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.45);
      g.gain.setTargetAtTime(0.0001, t + len - 0.5, 0.25);
      g.connect(bus);
      // 바탕음과 배음을 함께 움직여 목소리처럼
      for (const [mul, v, type] of [[1, 1, 'sine'], [2, 0.35, 'triangle'], [3, 0.12, 'sine']] as const) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.setValueAtTime(f0 * mul, t);
        o.frequency.exponentialRampToValueAtTime(peak * mul, t + len * rand(0.3, 0.5));
        o.frequency.exponentialRampToValueAtTime(end * mul, t + len);
        const vib = ctx.createOscillator();
        vib.frequency.value = rand(3.5, 6);
        vib.connect(this.gain(f0 * mul * 0.015)).connect(o.frequency);
        o.connect(this.gain(v, g));
        o.start(t);
        vib.start(t);
        o.stop(t + len + 0.6);
        vib.stop(t + len + 0.6);
      }
      t += len + rand(0.5, 1.4);
    }
    this.stats.deep++;
  }

  /** 남방큰돌고래 무리: 높게 휘는 휘파람 몇 번과 빠른 딸깍 소리 (먹이 찾는 소리) */
  private dolphins(now: number, bus: GainNode = this.deepBus) {
    const ctx = this.ctx!;
    const whistles = Math.floor(rand(2, 6));
    for (let i = 0; i < whistles; i++) {
      const t = now + rand(0, 2.5);
      const len = rand(0.35, 0.9);
      const f0 = rand(2600, 4800);
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(f0, t);
      // 위로 휘거나, 올랐다 내리거나
      if (Math.random() < 0.5) o.frequency.exponentialRampToValueAtTime(f0 * rand(1.4, 1.9), t + len);
      else {
        o.frequency.exponentialRampToValueAtTime(f0 * rand(1.3, 1.6), t + len * 0.5);
        o.frequency.exponentialRampToValueAtTime(f0 * rand(0.8, 1.05), t + len);
      }
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(bus);
      o.start(t);
      o.stop(t + len + 0.05);
    }
    // 딸깍 소리 줄: 점점 빨라졌다가 '드르륵'
    let t = now + rand(0.5, 1.5);
    const end = t + rand(0.6, 1.4);
    let gap = rand(0.04, 0.08);
    while (t < end) {
      const src = ctx.createBufferSource();
      src.buffer = this.click;
      src.playbackRate.value = rand(1.4, 2);
      src.connect(this.gain(rand(0.08, 0.16), bus));
      src.start(t);
      t += gap;
      gap = Math.max(0.006, gap * 0.9);
    }
    this.stats.deep++;
  }

  /** 넓은 물속의 잔향: 점점 작아지는 잡음 (낮은 소리가 더 오래 남아요) */
  private makeVerb(seconds: number) {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < len; i++) {
        const k = i / len;
        // 시간이 갈수록 높은 소리부터 먼저 사라지게, 잡음을 점점 더 부드럽게 걸러요
        const a = 0.02 + 0.6 * k;
        low += ((Math.random() * 2 - 1) - low) * (1 - a);
        data[i] = low * Math.pow(1 - k, 2.2) * 0.6;
      }
    }
    return buf;
  }

  /** 공기방울 하나: 짧게 위로 미끄러지는 '뽀' 소리 */
  private blip(t: number, out: AudioNode, vol: number) {
    const ctx = this.ctx!;
    const f0 = rand(320, 900);
    const len = rand(0.03, 0.07);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f0 * rand(1.8, 2.8), t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.03);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + len + 0.05);
  }

  /** 핀킥 한 번: 물을 가르는 '쉬익' */
  private swish(now: number, under: boolean, speed: number) {
    const vol = (0.18 + 0.3 * Math.min(speed, 1.5)) * (under ? 1 : 0.6);
    this.burst(now, this.white, under ? 650 : 1700, 0.45, vol, under ? this.underMuffle : this.surface, 0.9);
    this.stats.swishes++;
  }

  /** 잡음을 짧게 거른 소리 (쏴아, 쉬익) */
  /** 파도가 얼굴을 덮을 때: 철썩, 그리고 쏴아 빠지는 소리 */
  waveSlap() {
    this.cc('wave', '🌊 철썩 · 파도');
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.burst(now, this.brown, 420, 0.5, 0.8, this.surface);
    this.burst(now + 0.04, this.white, 1800, 0.9, 0.3, this.surface);
  }

  private burst(t: number, buf: AudioBuffer, hz: number, len: number, vol: number, out: AudioNode, q = 0.8) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = hz;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + len * 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(f).connect(g).connect(out);
    src.start(t, rand(0, 1.5));
    src.stop(t + len + 0.05);
  }

  /** 후크 호흡: 짧고 깊게 들이쉬고, 목에 살짝 힘을 주며 멈춰요 */
  private hookBreath(t: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.white;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.4;
    f.frequency.setValueAtTime(900, t);
    f.frequency.linearRampToValueAtTime(1600, t + 0.45);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.3);
    g.gain.setValueAtTime(0.5, t + 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, rand(0, 1));
    src.stop(t + 0.6);
    // 목에 힘을 주는 짧은 '흡'
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = 130;
    og.gain.setValueAtTime(0.0001, t + 0.5);
    og.gain.exponentialRampToValueAtTime(0.12, t + 0.53);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    osc.connect(og).connect(this.master);
    osc.start(t + 0.5);
    osc.stop(t + 0.72);
  }

  // ── 재료 ───────────────────────────────────────────
  private gain(value: number, out?: AudioNode) {
    const g = this.ctx!.createGain();
    g.gain.value = value;
    if (out) g.connect(out);
    return g;
  }

  private loop(buf: AudioBuffer, through: AudioNode) {
    const src = this.ctx!.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(through);
    src.start(this.ctx!.currentTime, Math.random() * buf.duration);
    return through;
  }

  private noise(kind: 'white' | 'pink' | 'brown', seconds: number) {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w * 0.5;
      else if (kind === 'pink') {
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.12;
      } else {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      }
    }
    // 이어 붙이는 곳에서 '틱' 소리가 나지 않게 앞뒤를 살짝 줄여요
    const fade = Math.floor(ctx.sampleRate * 0.02);
    for (let i = 0; i < fade; i++) {
      d[i] *= i / fade;
      d[len - 1 - i] *= i / fade;
    }
    return buf;
  }

  /** 딱총새우가 내는 '탁' 한 번: 아주 짧은 잡음 */
  private makeClick() {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * 0.008);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.15));
    return buf;
  }
}
