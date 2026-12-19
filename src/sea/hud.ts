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

  constructor(root: HTMLElement, private tuning: Tuning, touch: boolean, onStart: () => void) {
    root.innerHTML = `
      <div class="readout">
        <div class="depth"><b data-el="depth">0.0</b><span>m</span></div>
        <div class="meta"><span data-el="time">0:00</span><span data-el="speed">0.0 m/s</span></div>
      </div>
      <p class="hint" data-el="hint"></p>
      <button class="tune-toggle" data-el="tuneToggle">숫자 맞추기${touch ? '' : ' <kbd>T</kbd>'}</button>
      <button class="kick ${touch ? '' : 'hidden'}" data-el="kick">핀킥</button>

      <div class="panel hidden" data-el="panel">
        <header><b>숫자 맞추기</b><button data-el="reset">처음 값으로</button></header>
        <div data-el="fields"></div>
        <section class="checks">
          <p>확인할 것</p>
          <label><input type="checkbox" /> 회색 상자가 바다로 보인다</label>
          <label><input type="checkbox" /> 입수하는 순간 숨이 살짝 멈춘다</label>
          <label><input type="checkbox" /> 5m와 10m의 색 차이가 느껴진다 (줄 옆 색 상자)</label>
        </section>
      </div>

      <div class="intro" data-el="intro">
        <div class="card">
          <p class="kicker">숨비 · 2단계 물 분위기</p>
          <h1>빛과 색으로 바다 느끼기</h1>
          <p class="lead">산호도 물고기도 아직 없어요. 깊어질수록 물빛과 색이 어떻게 바뀌는지 봐요. 헤드폰은 아직 필요 없어요.</p>
          <ul>
            ${
              touch
                ? '<li><b>둘러보기</b> 화면을 한 손가락으로 끌기</li><li><b>핀킥</b> 오른쪽 아래 버튼을 누르고 있기</li>'
                : '<li><b>둘러보기</b> 마우스 움직이기</li><li><b>핀킥</b> 왼쪽 버튼이나 스페이스를 누르고 있기</li><li><b>멈추기</b> Esc</li>'
            }
            <li><b>내려가기</b> 아래를 보고 핀킥. 줄을 따라 10m 바닥 플레이트까지</li>
            <li><b>색 비교</b> 줄 옆 1m · 5m · 9.6m에 같은 색 상자가 달려 있어요</li>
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
