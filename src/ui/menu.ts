import { FISH, LEVELS, RULES, fishById, ruleById } from '../data';
import type { DiveSummary } from '../dive/flow';
import { t } from '../i18n';
import { QUALITY, saverOn } from '../quality';
import { persist, save } from '../save';
import { fishIcon } from './fishIcon';

/**
 * 첫 화면과 메뉴: 제목 · 안전 안내 · 도감 · 수칙 노트.
 * Esc로 멈췄을 때도 같은 화면이 떠요 (버튼만 "이어서 하기").
 */
type Screen = 'home' | 'safety' | 'dex' | 'rules';

const mmss = (s: number) => {
  const v = Math.floor(s);
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class Menu {
  readonly el: HTMLElement;
  private paused = false;
  private screen: Screen = 'home';
  private picked: string | null = null;

  constructor(
    root: HTMLElement,
    private touch: boolean,
    private onStart: () => void,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'intro';
    root.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-go]');
      if (btn) this.go(btn.dataset.go!, btn.dataset.id);
    });
    this.el.addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement;
      if (input.dataset.set === 'guide') {
        save.guide = input.checked;
        persist();
      }
      if (input.dataset.set === 'gyro' || input.dataset.set === 'saver') {
        save[input.dataset.set] = input.checked;
        persist();
        // 기울이기는 아이폰에서 누른 순간에 허락을 받아야 해서, 바로 알려요
        window.dispatchEvent(new CustomEvent('sumbi:setting', { detail: input.dataset.set }));
      }
      if (input.name === 'quality') {
        // 산호초를 처음에 한 번 만들어 두는 거라, 바꾸면 다시 불러요
        save.quality = input.value as typeof save.quality;
        persist();
        location.reload();
      }
    });
    this.render();
  }

  show(visible: boolean, paused = false) {
    this.el.classList.toggle('hidden', !visible);
    if (!visible) return;
    this.paused = paused;
    this.screen = 'home';
    this.render();
  }

  private go(action: string, id?: string) {
    if (action === 'start') {
      // 처음 한 번은 안전 안내부터
      if (!save.safetySeen) {
        this.screen = 'safety';
        this.render();
        return;
      }
      this.onStart();
      return;
    }
    if (action === 'safety-ok') {
      save.safetySeen = true;
      persist();
      this.screen = 'home';
      this.render();
      this.onStart();
      return;
    }
    if (action === 'fish') {
      this.picked = this.picked === id ? null : (id ?? null);
      this.render();
      return;
    }
    this.screen = action as Screen;
    this.picked = null;
    this.render();
    this.el.scrollTop = 0;
  }

  private render() {
    const view = { home: () => this.home(), safety: () => this.safety(), dex: () => this.dex(), rules: () => this.rules() }[this.screen];
    this.el.innerHTML = `<div class="card menu ${this.screen}">${view()}</div>`;
  }

  private home() {
    const lv = LEVELS[0];
    const controls = this.touch
      ? '<li><b>둘러보기</b> 폰을 기울이거나 화면을 한 손가락으로 끌기</li><li><b>숨·핀킥</b> 화면 오른쪽 절반 아무 데나 누르고 있기</li><li><b>멈추기</b> 오른쪽 위 Ⅱ</li>'
      : '<li><b>둘러보기</b> 마우스 움직이기</li><li><b>숨·핀킥</b> 스페이스를 누르고 있기</li><li><b>입수</b> Enter · <b>이퀄라이징</b> E · <b>손목 보기</b> Q · <b>멈추기</b> Esc</li>';
    const stats = save.dives
      ? `<div class="stats">
          <div><b>${save.dives}</b><span>다이빙</span></div>
          <div><b>${save.maxDepth.toFixed(1)}<small>m</small></b><span>최고 수심</span></div>
          <div><b>${save.fish.length}<small>/${FISH.length}</small></b><span>도감</span></div>
          <div><b>${save.rules.length}<small>/${RULES.length}</small></b><span>수칙</span></div>
        </div>`
      : '';
    return `
      <p class="kicker">Lv.${lv.level} ${esc(lv.name)} · ${esc(lv.sea)} · 최대 ${lv.maxDepth}m</p>
      <h1 class="title">${t('app.name')}</h1>
      <p class="lead">${t('app.tagline')}. 버디 <b>해솔</b>과 함께 천천히 숨 쉬고, 산호초 바닥까지 다녀와요.</p>
      ${stats}
      <button class="start" data-go="start">${this.paused ? '이어서 하기' : t('title.start')}</button>
      <div class="menu-row">
        <button data-go="dex">${t('menu.dex')} <em>${save.fish.length}/${FISH.length}</em></button>
        <button data-go="rules">${t('menu.rules')} <em>${save.rules.length}/${RULES.length}</em></button>
      </div>
      <label class="switch"><input type="checkbox" data-set="guide" ${save.guide ? 'checked' : ''} /><span></span>안내 자막<em>화면 아래 "지금 할 일" 한 줄 · 위험 신호는 꺼도 보여요</em></label>
      ${
        this.touch
          ? `<label class="switch"><input type="checkbox" data-set="gyro" ${save.gyro ? 'checked' : ''} /><span></span>기울여 둘러보기<em>폰을 돌리면 시선도 돌아요 · 아이폰은 처음에 허락을 물어봐요</em></label>`
          : ''
      }
      <label class="switch"><input type="checkbox" data-set="saver" ${saverOn() ? 'checked' : ''} /><span></span>배터리 아끼기<em>1초에 30번만 그려요 · 가벼움 화질에선 처음부터 켜져 있어요</em></label>
      <div class="quality">
        <span>화질</span>
        ${(['auto', 'high', 'light'] as const)
          .map(
            (q) =>
              `<label><input type="radio" name="quality" value="${q}" ${save.quality === q ? 'checked' : ''} /><b>${{ auto: '자동', high: '높음', light: '가벼움' }[q]}</b></label>`,
          )
          .join('')}
        <em>지금 ${QUALITY.mode === 'high' ? '높음' : '가벼움'}${this.paused ? ' · 바꾸면 처음부터 다시 시작해요' : ''}</em>
      </div>
      <details class="how" ${save.dives ? '' : 'open'}>
        <summary>조작과 다이빙 순서</summary>
        <ul>
          ${controls}
          <li><b>브리드업</b> 원에 맞춰 천천히 숨 쉬기. 몰아쉬면 안 돼요</li>
          <li><b>내려가기</b> 조금 내려갈 때마다 이퀄라이징. 바닥 플레이트는 10m</li>
          <li><b>올라오기</b> 배가 꿀렁이면 돌아갈 때. 수면에선 후크 호흡 → 마스크 → OK</li>
        </ul>
      </details>`;
  }

  private safety() {
    return `
      <p class="kicker">${t('app.name')}</p>
      <h2>${t('safety.title')}</h2>
      <p class="lead">${t('safety.body1')}</p>
      <p class="lead">${t('safety.body2')}</p>
      <button class="start" data-go="safety-ok">${t('safety.ok')}</button>`;
  }

  private back(title: string, count: string) {
    return `<header class="sub"><button class="back" data-go="home" aria-label="뒤로">←</button><h2>${title}</h2><em>${count}</em></header>`;
  }

  private dex() {
    const cells = FISH.map((sp) => {
      const known = save.fish.includes(sp.id);
      const on = this.picked === sp.id ? ' on' : '';
      return `<button class="fish-cell${known ? '' : ' unknown'}${on}" data-go="fish" data-id="${sp.id}">
        ${fishIcon(sp, known)}<span>${known ? esc(sp.name) : '?'}</span>
      </button>`;
    }).join('');
    const sp = this.picked ? fishById(this.picked) : null;
    let detail = `<p class="dex-tip">물고기를 눌러 보세요. 물속에서 가만히 바라보면 도감에 담겨요.</p>`;
    if (sp && save.fish.includes(sp.id)) {
      const rule = sp.rule ? ruleById(sp.rule) : null;
      detail = `<div class="dex-detail">
        <p class="ttl">${esc(sp.name)} <i>${esc(sp.scientific)}</i></p>
        <p class="meta">수심 ${sp.depth[0]}–${sp.depth[1]}m · 처음 만난 날 ${save.met[sp.id] ?? '-'}</p>
        <p>${esc(sp.note)}</p>
        ${rule ? `<p class="rule-link">함께 배운 수칙 · ${esc(rule.title)}</p>` : ''}
      </div>`;
    } else if (sp) {
      detail = `<div class="dex-detail"><p class="ttl">아직 못 만난 친구</p><p>수심 ${sp.depth[0]}–${sp.depth[1]}m 어딘가에 살아요.</p></div>`;
    }
    return `${this.back(t('menu.dex'), `${save.fish.length} / ${FISH.length}`)}
      <div class="fish-grid">${cells}</div>
      ${detail}`;
  }

  private rules() {
    const items = RULES.map((r, i) => {
      const known = save.rules.includes(r.id);
      return known
        ? `<li><span class="no">${i + 1}</span><div><p class="ttl">${esc(r.title)}</p><p>${esc(r.body)}</p></div></li>`
        : `<li class="locked"><span class="no">${i + 1}</span><div><p class="ttl">아직 배우지 않은 수칙</p><p>다이빙하다 보면 강사가 알려줘요.</p></div></li>`;
    }).join('');
    return `${this.back(t('menu.rules'), `${save.rules.length} / ${RULES.length}`)}<ol class="rule-list">${items}</ol>`;
  }
}

/** 다이빙을 마치고 보여주는 "오늘 본 바다" 카드 내용 */
export function summaryView(s: DiveSummary) {
  const title = {
    clean: '잘 다녀왔어요',
    late: '잘 다녀왔어요. 다음엔 바로 숨부터',
    blackout: '해솔 덕분에 무사히 돌아왔어요',
  }[s.result];
  const fish = s.fish.length
    ? `<div class="chips">${s.fish
        .map((id) => fishById(id)!)
        .map((sp) => `<span class="chip">${fishIcon(sp, true)}${esc(sp.name)}</span>`)
        .join('')}</div>`
    : '<p class="none">새 친구는 없었어요. 핀킥을 멈추고 가만히 있으면 다가와요.</p>';
  const rules = s.rules.length
    ? `<ul class="new-rules">${s.rules.map((id) => `<li>${esc(ruleById(id)?.title ?? id)}</li>`).join('')}</ul>`
    : '<p class="none">새로 배운 수칙은 없어요.</p>';
  return {
    kicker: `오늘 본 바다 · ${s.number}번째 다이빙`,
    title,
    html: `
      <div class="stats">
        <div><b>${s.maxDepth.toFixed(1)}<small>m</small></b><span>최대 수심${s.best ? ' <em class="best">새 기록</em>' : ''}</span></div>
        <div><b>${mmss(s.diveTime)}</b><span>잠수 시간</span></div>
        <div><b>${save.fish.length}<small>/${FISH.length}</small></b><span>도감</span></div>
      </div>
      <p class="sec">새 친구</p>${fish}
      <p class="sec">새로 배운 수칙</p>${rules}
      ${s.number === 3 && save.guide ? '<p class="tip">이제 조금 익숙해졌다면, 첫 화면(Esc)에서 안내 자막을 끌 수 있어요.</p>' : ''}`,
  };
}
