import type { Caption } from '../dive/flow';
import { save } from '../save';
import { Menu, type MenuHandlers } from '../ui/menu';
import { DEFAULT_TUNING, TUNING_FIELDS, saveTuning, type Tuning } from './tuning';

const mmss = (s: number) => {
  const v = Math.floor(s);
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
};

/** 숫자 맞추기 패널은 개발할 때와 주소에 ?tune을 붙였을 때만 (공개 주소에서는 숨겨요) */
const TUNE_ALLOWED = import.meta.env.DEV || new URLSearchParams(location.search).has('tune');

/** 화면 위 정보: 수심, 첫 화면 메뉴, 숫자 맞추기 패널, 모바일 핀킥 버튼 */
export class Hud {
  readonly kickButton: HTMLElement;
  /** 터치에서 메뉴로 돌아가는 버튼 */
  readonly pauseButton: HTMLElement;
  private depthEl: HTMLElement;
  private timeEl: HTMLElement;
  private speedEl: HTMLElement;
  private hintEl: HTMLElement;
  private hintKey: HTMLElement;
  private hintText: HTMLElement;
  private lastHint = '';
  private menu: Menu;
  private panel: HTMLElement;

  private soundToggle: HTMLElement;

  constructor(root: HTMLElement, private tuning: Tuning, private touch: boolean, menu: MenuHandlers, onSoundToggle: () => void) {
    root.innerHTML = `
      <div class="readout">
        <div class="depth"><b data-el="depth">0.0</b><span>m</span></div>
        <div class="meta"><span data-el="time">0:00</span><span data-el="speed">0.0 m/s</span></div>
      </div>
      <p class="hint" data-el="hint"><kbd class="key" data-el="hintKey"></kbd><span data-el="hintText"></span></p>
      <div class="top-buttons">
        <button class="sound-toggle" data-el="soundToggle" aria-label="소리 켜기/끄기">소리 켜짐</button>
        <button class="tune-toggle ${TUNE_ALLOWED ? '' : 'hidden'}" data-el="tuneToggle">숫자<span class="long"> 맞추기</span>${touch ? '' : ' <kbd>T</kbd>'}</button>
        <button class="pause-btn ${touch ? '' : 'hidden'}" data-el="pause" aria-label="멈추기">Ⅱ</button>
      </div>
      <button class="kick ${touch ? '' : 'hidden'}" data-el="kick">누르기<small>오른쪽 아무 데나</small></button>

      <div class="panel hidden" data-el="panel">
        <header><b>숫자 맞추기</b><button data-el="reset">처음 값으로</button></header>
        <div data-el="fields"></div>
        <section class="checks">
          <p>확인할 것</p>
          <label><input type="checkbox" /> 마스크 테두리가 시야를 너무 가리지 않는다</label>
          <label><input type="checkbox" /> 아래 자막만 보고 다이빙 한 번을 해낼 수 있다</label>
          <label><input type="checkbox" /> 처음 해보는 사람에게 설명 없이 시켜봤다</label>
        </section>
      </div>

    `;
    const el = (name: string) => root.querySelector<HTMLElement>(`[data-el="${name}"]`)!;
    this.depthEl = el('depth');
    this.timeEl = el('time');
    this.speedEl = el('speed');
    this.hintEl = el('hint');
    this.hintKey = el('hintKey');
    this.hintText = el('hintText');
    this.panel = el('panel');
    this.kickButton = el('kick');
    this.pauseButton = el('pause');

    this.menu = new Menu(root, touch, menu);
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
    if (!TUNE_ALLOWED) return;
    this.panel.classList.toggle('hidden');
  }

  /** 첫 화면 메뉴 (PC에서 Esc로 멈췄을 때도 다시 보여줘요) */
  showIntro(visible: boolean, paused = false) {
    this.menu.show(visible, paused);
  }

  update(depth: number, underwaterTime: number, speed: number, caption: Caption | null) {
    this.depthEl.textContent = depth.toFixed(1);
    this.timeEl.textContent = mmss(underwaterTime);
    this.speedEl.textContent = `${speed.toFixed(1)} m/s`;
    let c = caption;
    // 안내 자막을 끄면 위험 신호와 물고기 이름만 보여요
    if (c && !save.guide && (c.tone === 'do' || c.tone === undefined || c.tone === 'say')) c = null;
    if (performance.now() < this.noticeUntil) c = { text: this.notice };
    const key = c?.key ? this.keyName(c.key) : '';
    const sig = `${c?.text ?? ''}|${key}|${c?.tone ?? ''}`;
    if (sig === this.lastHint) return;
    this.lastHint = sig;
    this.hintText.textContent = c?.text ?? '';
    this.hintKey.textContent = key;
    this.hintKey.classList.toggle('hidden', !key);
    this.hintEl.dataset.tone = c?.tone ?? 'do';
    this.hintEl.classList.toggle('empty', !c);
  }

  private keyName(k: NonNullable<Caption['key']>) {
    if (this.touch) return { hold: '누르기', go: '입수', eq: '이퀄라이징', pick: '따기', care: '손 뻗기' }[k];
    return { hold: 'Space', go: 'Enter', eq: 'E', pick: 'Enter', care: 'Enter' }[k];
  }

}
