/**
 * 파일 없이 Web Audio로 만드는 바다 소리.
 * - 파도/물속 소리: 갈색 잡음에 저역 필터. 깊어질수록 필터를 낮춰 먹먹하게
 * - 심장 소리: 물속에서만, 잠수 반사로 깊을수록 느려져요
 */
export class SeaAudio {
  private ctx?: AudioContext;
  private master?: GainNode;
  private filter?: BiquadFilterNode;
  private waveGain?: GainNode;
  private nextBeat = 0;
  private muted = false;
  heartOn = false;
  bpm = 68;

  /** 브라우저 정책상 사용자가 처음 누를 때 시작해야 해요 */
  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;

    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;

    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 1800;

    this.waveGain = ctx.createGain();
    this.waveGain.gain.value = 0.5;

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;

    noise.connect(this.filter).connect(this.waveGain).connect(this.master).connect(ctx.destination);
    noise.start();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ctx.currentTime, 0.2);
  }

  /** 수심과 시간에 맞춰 소리를 바꿔요 */
  update(depth: number, time: number) {
    const ctx = this.ctx;
    if (!ctx || !this.filter || !this.waveGain || !this.master) return;
    const now = ctx.currentTime;

    if (depth <= 0.2) {
      // 수면: 밀려왔다 빠지는 파도
      const swell = 0.35 + 0.25 * (0.5 + 0.5 * Math.sin(time * 0.6));
      this.filter.frequency.setTargetAtTime(1400 + swell * 900, now, 0.3);
      this.waveGain.gain.setTargetAtTime(swell, now, 0.3);
    } else {
      // 물속: 깊을수록 낮고 고요하게
      this.filter.frequency.setTargetAtTime(Math.max(180, 520 - depth * 28), now, 0.4);
      this.waveGain.gain.setTargetAtTime(0.55, now, 0.4);
    }

    if (this.heartOn && now >= this.nextBeat) {
      this.beat(now);
      this.nextBeat = now + 60 / this.bpm;
    }
  }

  private beat(at: number) {
    const ctx = this.ctx!;
    for (const [offset, vol] of [[0, 0.5], [0.16, 0.32]] as const) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(62, at + offset);
      osc.frequency.exponentialRampToValueAtTime(38, at + offset + 0.14);
      g.gain.setValueAtTime(0.0001, at + offset);
      g.gain.exponentialRampToValueAtTime(vol, at + offset + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + offset + 0.18);
      osc.connect(g).connect(this.master!);
      osc.start(at + offset);
      osc.stop(at + offset + 0.2);
    }
  }

  /** 새 물고기나 수칙을 만났을 때 작은 종소리 */
  chime() {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    [880, 1320].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      g.gain.setValueAtTime(0.0001, now + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.12, now + i * 0.09 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 1.2);
      osc.connect(g).connect(this.master!);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 1.3);
    });
  }
}
