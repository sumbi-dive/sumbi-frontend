import { DEFAULT_TUNING, TUNING_FIELDS, saveTuning, type Tuning } from './tuning';

const mmss = (s: number) => {
  const v = Math.floor(s);
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
};

/** 화면 위 정보: 수심, 시작 안내, 숫자 맞추기 패널, 모바일 핀킥 버튼 */
export class Hud {
  readonly kickButton: HTMLElement;
  private depthEl: HTMLElement;
  private timeEl: HTMLElement;
  private speedEl: HTMLElement;
  private hintEl: HTMLElement;
  private intro: HTMLElement;
  private panel: HTMLElement;

  private soundToggle: HTMLElement;

  constructor(root: HTMLElement, private tuning: Tuning, touch: boolean, onStart: () => void, onSoundToggle: () => void) {
    root.innerHTML = `
      <div class="readout">
        <div class="depth"><b data-el="depth">0.0</b><span>m</span></div>
        <div class="meta"><span data-el="time">0:00</span><span data-el="speed">0.0 m/s</span></div>
      </div>
      <p class="hint" data-el="hint"></p>
      <div class="top-buttons">
        <button class="sound-toggle" data-el="soundToggle" aria-label="소리 켜기/끄기">소리 켜짐</button>
        <button class="tune-toggle" data-el="tuneToggle">숫자 맞추기${touch ? '' : ' <kbd>T</kbd>'}</button>
      </div>
      <button class="kick ${touch ? '' : 'hidden'}" data-el="kick">누르기</button>

      <div class="panel hidden" data-el="panel">
        <header><b>숫자 맞추기</b><button data-el="reset">처음 값으로</button></header>
        <div data-el="fields"></div>
        <section class="checks">
          <p>확인할 것</p>
          <label><input type="checkbox" /> 가만히 있으면 물고기가 다가오는 게 느껴진다</label>
          <label><input type="checkbox" /> 물고기마다 성격이 달라 보인다</label>
          <label><input type="checkbox" /> 물고기가 다 보여도 부드럽게 움직인다</label>
        </section>
      </div>

      <div class="intro" data-el="intro">
        <div class="card">
          <p class="kicker">숨비 · 5단계 물고기</p>
          <h1>가만히 있으면 다가와요</h1>
          <p class="lead">물고기는 쫓아가면 달아나요. 핀킥을 멈추고 <b>가만히</b> 있으면 하나둘 다가와요. 가까이에서 <b>화면 가운데</b>로 바라보면 도감에 담겨요.</p>
          <ul>
            ${
              touch
                ? '<li><b>둘러보기</b> 화면을 한 손가락으로 끌기</li><li><b>숨·핀킥</b> 오른쪽 아래 버튼을 누르고 있기</li>'
                : '<li><b>둘러보기</b> 마우스 움직이기</li><li><b>숨·핀킥</b> 스페이스를 누르고 있기</li><li><b>입수</b> Enter · <b>이퀄라이징</b> E · <b>손목 보기</b> Q · <b>멈추기</b> Esc</li>'
            }
            <li><b>브리드업</b> 원에 맞춰 천천히 숨 쉬기. 몰아쉬면 안 돼요</li>
            <li><b>내려가기</b> 조금 내려갈 때마다 이퀄라이징. 바닥 플레이트는 10m</li>
            <li><b>올라오기</b> 배가 꿀렁이면 돌아갈 때. 수면에선 후크 호흡 → 마스크 → OK</li>
          </ul>
          <button class="start" data-el="start">들어가기</button>
        </div>
      </div>
    `;
    const el = (name: string) => root.querySelector<HTMLElement>(`[data-el="${name}"]`)!;
    this.depthEl = el('depth');
    this.timeEl = el('time');
    this.speedEl = el('speed');
    this.hintEl = el('hint');
    this.intro = el('intro');
    this.panel = el('panel');
    this.kickButton = el('kick');

    el('start').addEventListener('click', () => onStart());
    el('tuneToggle').addEventListener('click', () => this.toggleTuning());
    this.soundToggle = el('soundToggle');
    this.soundToggle.addEventListener('click', () => onSoundToggle());
    el('reset').addEventListener('click', () => {
      Object.assign(this.tuning, DEFAULT_TUNING);
      saveTuning(this.tuning);
      this.renderFields(el('fields'));
    });
    this.renderFields(el('fields'));
  }

  private renderFields(box: HTMLElement) {
    box.innerHTML = TUNING_FIELDS.map(
      (f) => `
      <label class="field">
        <span>${f.label}<em data-val="${f.key}">${this.tuning[f.key]}</em></span>
        <input type="range" min="${f.min}" max="${f.max}" step="${f.step}" value="${this.tuning[f.key]}" data-key="${f.key}" />
      </label>`,
    ).join('');
    box.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((input) => {
      input.addEventListener('input', () => {
        const key = input.dataset.key as keyof Tuning;
        this.tuning[key] = Number(input.value);
        box.querySelector(`[data-val="${key}"]`)!.textContent = input.value;
        saveTuning(this.tuning);
      });
    });
  }

  /** 몇 초 동안 힌트 자리에 안내를 띄워요 */
  private noticeUntil = 0;
  private notice = '';
  setNotice(text: string, seconds = 6) {
    this.notice = text;
    this.noticeUntil = performance.now() + seconds * 1000;
  }

  setMuted(muted: boolean) {
    this.soundToggle.textContent = muted ? '소리 꺼짐' : '소리 켜짐';
    this.soundToggle.classList.toggle('off', muted);
  }

  toggleTuning() {
    this.panel.classList.toggle('hidden');
  }

  /** 시작 안내 카드 (PC에서 Esc로 멈췄을 때도 다시 보여줘요) */
  showIntro(visible: boolean, paused = false) {
    this.intro.classList.toggle('hidden', !visible);
    const btn = this.intro.querySelector('.start')!;
    btn.textContent = paused ? '이어서 하기' : '들어가기';
  }

  update(depth: number, underwaterTime: number, speed: number, hint: string) {
    this.depthEl.textContent = depth.toFixed(1);
    this.timeEl.textContent = mmss(underwaterTime);
    this.speedEl.textContent = `${speed.toFixed(1)} m/s`;
    const text = performance.now() < this.noticeUntil ? this.notice : hint;
    if (this.hintEl.textContent !== text) this.hintEl.textContent = text;
  }
}
