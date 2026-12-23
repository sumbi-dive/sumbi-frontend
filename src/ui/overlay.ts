/**
 * 다이빙 흐름에 쓰는 화면 요소 (DOM)
 * - 브리드업 원과 입수 버튼
 * - 물속 버튼 (이퀄라이징, 손목 보기)
 * - 수면 프로토콜 버튼 세 개
 * - 카드 알림 (게임을 멈추지 않음) / 카드 창 (누를 때까지 멈춤)
 * - 시야 효과: 산소 부족으로 좁아지는 시야, 블랙아웃 암전
 */

export interface OverlayHandlers {
  onGo(): void;
  onEqualize(): void;
  onWrist(on: boolean): void;
  /** 카메라를 들었다 내렸다 */
  onCamera(on: boolean): void;
  /** 찰칵 */
  onShutter(): void;
  onProtocol(id: string): void;
  /** 물질: 손 닿는 성게·소라 따기 */
  onPick(): void;
  onPause(paused: boolean): void;
}

export const PROTOCOL_STEPS = ['breathe', 'mask', 'ok'] as const;
export const PROTOCOL_LABEL: Record<string, string> = {
  breathe: '후크 호흡',
  mask: '마스크 벗기',
  ok: 'OK 사인',
};

/** 글 쓰는 칸에서 누른 키인지 (게임 키로 받지 않아요) */
export const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable);
};

const h = (html: string) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
};

export class Overlay {
  private el: Record<string, HTMLElement> = {};
  private openCount = 0;
  private wristOn = false;
  cameraOn = false;
  private touch: boolean;

  constructor(root: HTMLElement, private on: OverlayHandlers, touch: boolean) {
    this.touch = touch;
    root.insertAdjacentHTML(
      'beforeend',
      `
      <div class="tunnel" data-o="tunnel"></div>
      <div class="focus" data-o="focus"></div>
      <div class="blackout" data-o="blackout"></div>
      <div class="calm" data-o="calm"></div>
      <div class="viewfinder hidden" data-o="viewfinder" aria-hidden="true">
        <div class="vf-frame"><i></i><i></i><i></i><i></i><b class="vf-dot"></b></div>
        <p class="vf-name" data-o="vfName"></p>
      </div>
      <div class="flash" data-o="flash"></div>
      <div class="sound-cc" data-o="soundCc" role="status" aria-live="polite"></div>
      <button class="shutter hidden" data-o="shutter" aria-label="찍기"></button>

      <div class="breath hidden" data-o="breath">
        <div class="ring"><div class="circle" data-o="circle"><span data-o="breathLabel"></span></div></div>
        <p class="sub" data-o="breathSub"></p>
        <button class="go" data-o="go">입수${touch ? '' : ' <kbd>Enter</kbd>'}</button>
      </div>

      <div class="actions hidden" data-o="actions">
        <button class="act pick hidden" data-o="pick">따기${touch ? '' : ' <kbd>Enter</kbd>'}</button>
        <button class="act" data-o="eq">이퀄라이징${touch ? '' : ' <kbd>E</kbd>'}</button>
        <button class="act" data-o="wrist">손목 보기${touch ? '' : ' <kbd>Q</kbd>'}</button>
        <button class="act" data-o="camera">카메라${touch ? '' : ' <kbd>C</kbd>'}</button>
      </div>

      <div class="protocol hidden" data-o="protocol">
        <p class="kicker" data-o="pkick">수면 프로토콜 · 15초 안에 순서대로</p>
        <div class="ptimer"><b data-o="ptimer"></b></div>
        <div class="pbtns" data-o="pbtns"></div>
        <p class="psub" data-o="phint">후크 호흡 → 마스크 벗기 → OK 사인</p>
      </div>

      <div class="talk" data-o="talk" aria-live="polite"><p class="who" data-o="talkWho"></p><p class="say" data-o="talkSay"></p></div>
      <div class="toasts" data-o="toasts"></div>
    `,
    );
    root.querySelectorAll<HTMLElement>('[data-o]').forEach((e) => (this.el[e.dataset.o!] = e));

    this.el.go.addEventListener('click', () => on.onGo());
    this.el.pick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      on.onPick();
    });
    this.el.eq.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      on.onEqualize();
    });
    // 손목 보기: 누르고 있는 동안 (터치에서는 눌러서 켜고 끄기)
    const wrist = this.el.wrist;
    if (touch) {
      wrist.addEventListener('click', () => this.setWrist(!this.wristOn));
    } else {
      wrist.addEventListener('pointerdown', () => this.setWrist(true));
      wrist.addEventListener('pointerup', () => this.setWrist(false));
      wrist.addEventListener('pointerleave', () => this.setWrist(false));
    }
    // 카메라: 터치는 눌러서 들고 내리고, 셔터 버튼으로 찍어요. 마우스는 누르는 동안 들고, 떼면 찍어요
    const cam = this.el.camera;
    if (touch) {
      cam.addEventListener('click', () => this.setCamera(!this.cameraOn));
    } else {
      cam.addEventListener('pointerdown', () => this.setCamera(true));
      cam.addEventListener('pointerup', () => {
        if (!this.cameraOn) return;
        on.onShutter();
        // 찍은 화면을 그린 다음에 내려요
        setTimeout(() => this.setCamera(false), 120);
      });
      cam.addEventListener('pointerleave', () => this.setCamera(false));
    }
    this.el.shutter.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      on.onShutter();
    });
    this.el.pbtns.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-step]');
      if (b) on.onProtocol(b.dataset.step!);
    });
  }

  setWrist(on: boolean) {
    this.wristOn = on;
    this.el.wrist.classList.toggle('on', on);
    this.on.onWrist(on);
  }

  setCamera(on: boolean) {
    if (this.cameraOn === on) return;
    this.cameraOn = on;
    this.el.camera.classList.toggle('on', on);
    this.show('viewfinder', on);
    this.show('shutter', on && this.touch);
    document.body.classList.toggle('camera-on', on);
    if (!on) this.el.vfName.textContent = '';
    this.on.onCamera(on);
  }

  /** 뷰파인더 틀 (화면 좌표): 사진은 이 안만 담아요 */
  viewfinderRect() {
    return this.cameraOn ? this.el.viewfinder.querySelector('.vf-frame')!.getBoundingClientRect() : undefined;
  }

  /** 뷰파인더 가운데 들어온 친구 이름 */
  setViewfinder(name: string) {
    if (this.el.vfName.textContent !== name) this.el.vfName.textContent = name;
  }

  /** 찰칵: 화면이 잠깐 하얘져요 */
  flash() {
    const f = this.el.flash;
    f.classList.remove('go');
    void f.offsetWidth;
    f.classList.add('go');
  }

  private show(name: string, v: boolean) {
    this.el[name].classList.toggle('hidden', !v);
  }

  /** 물질·바다 지키기: 손 닿는 것이 있을 때만 버튼 (label: 따기, 줍기, 두기, 풀기) */
  setPick(on: boolean, label = '따기') {
    this.show('pick', on);
    if (on && this.el.pick.dataset.label !== label) {
      this.el.pick.dataset.label = label;
      this.el.pick.innerHTML = `${label}${this.touch ? '' : ' <kbd>Enter</kbd>'}`;
    }
  }

  setPhase(phase: 'intro' | 'breathe' | 'dive' | 'protocol' | 'blackout' | 'fun' | 'sumbi' | 'watch' | 'float') {
    document.body.dataset.phase = phase;
    if (phase !== 'breathe' && phase !== 'float') this.el.talk.classList.remove('on');
    this.show('breath', phase === 'breathe' || phase === 'float');
    // 펀다이빙엔 이퀄라이징이 없어서 손목 보기만 남겨요
    this.show('actions', phase === 'dive' || phase === 'fun');
    this.show('eq', phase === 'dive');
    this.show('protocol', phase === 'protocol');
    if (phase !== 'dive' && phase !== 'fun') this.show('pick', false);
    if (phase !== 'dive' && phase !== 'fun' && this.wristOn) this.setWrist(false);
    if (phase !== 'dive' && phase !== 'fun' && this.cameraOn) this.setCamera(false);
  }

  updateBreath(scale: number, inhale: boolean, sub: string, ready: boolean, noDive = false) {
    // 들어가지 않는 날은 입수 버튼을 숨겨요
    this.el.go.hidden = noDive;
    this.el.circle.style.transform = `scale(${scale.toFixed(3)})`;
    this.el.breathLabel.textContent = inhale ? '들이쉬고' : '내쉬어요';
    this.el.breathSub.textContent = sub;
    (this.el.go as HTMLButtonElement).disabled = !ready;
    this.el.go.classList.toggle('ready', ready);
  }

  setEarWarning(level: number) {
    this.el.eq.classList.toggle('pulse', level >= 0.6);
    this.el.eq.classList.toggle('pain', level >= 1);
  }

  /**
   * 버디 되기: 수면 프로토콜 패널을 빌려 내 판단 버튼을 보여줘요.
   * 누르면 onProtocol(id)로 가요 (1, 2, 3 키도 돼요)
   */
  showChoices(kicker: string, items: { id: string; label: string }[], hint: string) {
    this.el.pkick.textContent = kicker;
    this.el.pbtns.innerHTML = items.map((it, i) => `<button class="pbtn" data-step="${it.id}"><small>${i + 1}</small>${it.label}</button>`).join('');
    this.el.phint.textContent = hint;
    this.show('protocol', true);
  }

  updateChoices(done: string[], frac: number, hint?: string) {
    this.el.ptimer.style.width = `${Math.max(0, Math.min(1, frac)) * 100}%`;
    this.el.pbtns.querySelectorAll<HTMLElement>('.pbtn').forEach((b) => b.classList.toggle('done', done.includes(b.dataset.step!)));
    if (hint) this.el.phint.textContent = hint;
  }

  hideChoices() {
    this.show('protocol', false);
  }

  showProtocol(order: readonly string[]) {
    this.el.pkick.textContent = '수면 프로토콜 · 15초 안에 순서대로';
    this.el.pbtns.innerHTML = order
      .map((id, i) => `<button class="pbtn" data-step="${id}"><small>${i + 1}</small>${PROTOCOL_LABEL[id]}</button>`)
      .join('');
    this.el.phint.textContent = '후크 호흡 → 마스크 벗기 → OK 사인';
  }

  updateProtocol(done: string[], left: number, hint?: string) {
    this.el.ptimer.style.width = `${Math.max(0, left / 15) * 100}%`;
    this.el.pbtns.querySelectorAll<HTMLElement>('.pbtn').forEach((b) => b.classList.toggle('done', done.includes(b.dataset.step!)));
    if (hint) this.el.phint.textContent = hint;
  }

  /** 1, 2, 3 키로 누를 수 있게 */
  pressProtocolSlot(n: number) {
    const b = this.el.pbtns.querySelectorAll<HTMLElement>('.pbtn')[n];
    if (b) this.on.onProtocol(b.dataset.step!);
  }

  /** 산소가 모자라면 가장자리부터 시야가 좁아져요 (0~1) */
  setTunnel(level: number) {
    this.el.tunnel.style.opacity = level.toFixed(3);
    this.el.tunnel.style.setProperty('--r', `${(62 - level * 38).toFixed(1)}%`);
    const app = document.getElementById('app')!;
    app.style.filter = level > 0.01 ? `saturate(${(1 - level * 0.8).toFixed(2)}) brightness(${(1 - level * 0.25).toFixed(2)})` : '';
  }

  /** 물고기를 바라보는 동안 화면 가운데 고리가 차올라요 (0이면 숨김) */
  setFocus(p: number) {
    const f = this.el.focus;
    f.style.setProperty('--p', p.toFixed(3));
    f.classList.toggle('on', p > 0.08 && p < 1);
  }

  /** 횡격막 수축: 시야 가장자리가 순간 어두워져요 */
  pulse() {
    this.el.tunnel.classList.remove('pulse');
    void this.el.tunnel.offsetWidth;
    this.el.tunnel.classList.add('pulse');
  }

  setBlackout(level: number, ms = 1200) {
    const b = this.el.blackout;
    b.style.transition = `opacity ${ms}ms ease`;
    b.style.opacity = String(level);
  }

  toast(kicker: string, title: string, body = '', tone: 'rule' | 'soft' | 'badge' = 'soft') {
    const e = h(`<div class="toast ${tone}"><p class="kicker"></p><p class="ttl"></p>${body ? '<p class="body"></p>' : ''}</div>`);
    e.querySelector('.kicker')!.textContent = kicker;
    e.querySelector('.ttl')!.textContent = title;
    if (body) e.querySelector('.body')!.textContent = body;
    const box = this.el.toasts;
    box.appendChild(e);
    while (box.children.length > 3) box.firstElementChild!.remove();
    const life = 4000 + body.length * 45;
    setTimeout(() => e.classList.add('out'), life);
    setTimeout(() => e.remove(), life + 600);
  }

  /**
   * 소리 자막: [고래 노래] 같은 한 줄. 같은 소리는 한 줄을 다시 써요 (깜박이지 않게).
   * hold면 null이 올 때까지, 아니면 3.5초 떠 있어요
   */
  private ccTimers = new Map<string, number>();
  soundCaption(key: string, text: string | null, hold = false) {
    const box = this.el.soundCc;
    let row = box.querySelector<HTMLElement>(`[data-cc="${key}"]`);
    clearTimeout(this.ccTimers.get(key));
    if (!text) {
      row?.classList.add('out');
      if (row) this.ccTimers.set(key, window.setTimeout(() => row!.remove(), 400));
      return;
    }
    if (!row) {
      row = document.createElement('p');
      row.dataset.cc = key;
      box.appendChild(row);
      while (box.children.length > 3) box.firstElementChild!.remove();
    }
    row.classList.remove('out');
    row.classList.toggle('hold', hold);
    row.textContent = text;
    if (!hold) this.ccTimers.set(key, window.setTimeout(() => this.soundCaption(key, null), 3500));
  }

  /** 그냥 떠 있기: 숨이 맞을수록 가장자리가 부드럽게 어두워지고 화면이 차분해져요 (0~1) */
  setCalm(v: number) {
    this.el.calm.style.opacity = (v * 0.85).toFixed(3);
  }

  /** 말풍선: 쉬는 동안 해솔이 하는 이야기 (글 길이만큼 떠 있다가 사라져요) */
  private talkTimer = 0;
  talk(who: string, text: string) {
    const el = this.el.talk;
    this.el.talkWho.textContent = who;
    this.el.talkSay.textContent = text;
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
    clearTimeout(this.talkTimer);
    this.talkTimer = window.setTimeout(() => el.classList.remove('on'), 5000 + text.length * 70);
  }

  modal(kicker: string, title: string, bodies: string[], button: string, onClose?: () => void) {
    const box = document.createElement('div');
    for (const b of bodies) {
      const p = document.createElement('p');
      p.className = 'lead';
      p.textContent = b;
      box.appendChild(p);
    }
    this.sheet(kicker, title, box, button, onClose);
  }

  /** 게임을 멈추고 카드를 띄워요. Enter나 버튼으로 닫아요 */
  sheet(kicker: string, title: string, content: HTMLElement, button: string, onClose?: () => void, tone = '') {
    const e = h(`<div class="overlay-card"><div class="card ${tone}"><p class="kicker"></p><h2></h2><div class="bodies"></div><button class="start"></button></div></div>`);
    e.querySelector('.kicker')!.textContent = kicker;
    e.querySelector('h2')!.textContent = title;
    e.querySelector('.bodies')!.appendChild(content);
    // 내용 안에도 버튼이 있을 수 있어서 (의견 남기기), 카드 맨 아래 버튼을 콕 집어요
    const btn = e.querySelector<HTMLButtonElement>('.card > button.start')!;
    btn.textContent = button;
    document.getElementById('hud')!.appendChild(e);
    if (this.openCount++ === 0) this.on.onPause(true);
    const close = () => {
      e.remove();
      window.removeEventListener('keydown', onKey, { capture: true });
      if (--this.openCount === 0) this.on.onPause(false);
      onClose?.();
    };
    const onKey = (k: KeyboardEvent) => {
      if (typing(k)) return;
      if (k.key === 'Enter') {
        k.preventDefault();
        k.stopImmediatePropagation();
        close();
      }
    };
    btn.addEventListener('click', close);
    // 카드가 떠 있는 동안 Enter로 닫을 수 있어요 (입수 Enter와 겹치지 않게 먼저 받아요)
    window.addEventListener('keydown', onKey, { capture: true });
  }

  get paused() {
    return this.openCount > 0;
  }
}
