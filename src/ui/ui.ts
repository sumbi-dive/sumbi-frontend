import { FISH, LEVELS, RULES } from '../data';
import { t } from '../i18n';
import { save } from '../save';

export type Screen = 'title' | 'surface' | 'dive' | 'protocol' | 'rescue' | 'summary';

export interface UIHandlers {
  onStart(minutes: number): void;
  onGo(): void;
  onEqualize(): void;
  onUp(): void;
  onProtocol(id: string): void;
  onMute(): void;
  onHome(): void;
  onAgain(): void;
  /** 패널이나 카드가 열리고 닫힐 때 (열려 있으면 게임을 잠깐 멈춰요) */
  onPause(paused: boolean): void;
}

export interface SummaryStats {
  seconds: number;
  dives: number;
  maxDepth: number;
  met: string[];
}

const h = (html: string): HTMLElement => {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  return tpl.content.firstElementChild as HTMLElement;
};

const mmss = (s: number) => {
  const v = Math.max(0, Math.ceil(s));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
};

export class UI {
  private els: Record<string, HTMLElement> = {};
  private openCount = 0;

  constructor(private root: HTMLElement, private on: UIHandlers) {
    root.innerHTML = `
      <div class="topbar hidden" data-el="top">
        <div class="brand"><span class="logo">${t('app.name')}</span><span class="badge">Lv.1 · ${LEVELS[0].sea}</span></div>
        <div class="top-right">
          <span class="clock" data-el="clock"></span>
          <button class="chip" data-act="dex">${t('menu.dex')}</button>
          <button class="chip" data-act="rules">${t('menu.rules')}</button>
          <button class="chip icon" data-act="mute" data-el="mute" aria-label="${t('sound.on')}">♪</button>
        </div>
      </div>

      <div class="hud hidden" data-el="hud">
        <div class="depth"><span data-el="depth">0.0</span><small>m</small></div>
        <div class="dtime" data-el="dtime">0:00</div>
        <div class="bar"><label>${t('dive.breath')}</label><i><b data-el="o2"></b></i></div>
        <div class="bar ear"><label>${t('dive.ear')}</label><i><b data-el="ear"></b></i></div>
      </div>

      <div class="breath hidden" data-el="breath">
        <div class="ring"><div class="circle" data-el="circle"><span data-el="breathLabel"></span></div></div>
        <p class="sub" data-el="breathSub"></p>
        <button class="go" data-act="go" data-el="go">${t('dive.go')}</button>
      </div>

      <div class="actions hidden" data-el="actions">
        <button class="act eq" data-act="eq" data-el="eqBtn">${t('dive.equalize')}<small>E</small></button>
        <button class="act up" data-act="up" data-el="upBtn">${t('dive.up')}<small>↑</small></button>
      </div>

      <div class="protocol hidden" data-el="protocol">
        <p class="kicker">${t('protocol.title')}</p>
        <div class="ptimer"><b data-el="ptimer"></b></div>
        <div class="pbtns" data-el="pbtns"></div>
        <p class="sub" data-el="phint">${t('protocol.hint')}</p>
      </div>

      <p class="hint" data-el="hint"></p>
      <div class="toasts" data-el="toasts"></div>
    `;
    root.querySelectorAll<HTMLElement>('[data-el]').forEach((el) => (this.els[el.dataset.el!] = el));
    root.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!btn || (btn as HTMLButtonElement).disabled) return;
      const act = btn.dataset.act!;
      if (act === 'dex') this.openDex();
      else if (act === 'rules') this.openRules();
      else if (act === 'mute') this.on.onMute();
      else if (act === 'go') this.on.onGo();
      else if (act === 'eq') this.on.onEqualize();
      else if (act === 'up') this.on.onUp();
      else if (act.startsWith('p:')) this.on.onProtocol(act.slice(2));
    });
  }

  private show(name: string, visible: boolean) {
    this.els[name].classList.toggle('hidden', !visible);
  }

  setScreen(s: Screen) {
    this.show('top', s !== 'title' && s !== 'summary');
    this.show('hud', s === 'dive' || s === 'rescue');
    this.show('breath', s === 'surface');
    this.show('actions', s === 'dive');
    this.show('protocol', s === 'protocol');
    if (s !== 'dive' && s !== 'surface') this.setHint('');
  }

  setMuted(m: boolean) {
    this.els.mute.textContent = m ? '♪̸' : '♪';
    this.els.mute.classList.toggle('off', m);
    this.els.mute.setAttribute('aria-label', m ? t('sound.off') : t('sound.on'));
  }

  setClock(left: number) {
    this.els.clock.textContent = mmss(left);
  }

  setHint(text: string) {
    if (this.els.hint.textContent !== text) this.els.hint.textContent = text;
  }

  updateHud(depth: number, seconds: number, o2: number, ear: number) {
    this.els.depth.textContent = Math.max(0, depth).toFixed(1);
    this.els.dtime.textContent = mmss(seconds);
    this.els.o2.style.width = `${Math.max(0, o2) * 100}%`;
    this.els.o2.classList.toggle('low', o2 < 0.42);
    this.els.ear.style.width = `${Math.min(1, ear) * 100}%`;
    this.els.ear.classList.toggle('warn', ear >= 0.6 && ear < 1);
    this.els.ear.classList.toggle('pain', ear >= 1);
    this.els.eqBtn.classList.toggle('pulse', ear >= 0.6);
  }

  setUpEmphasis(on: boolean) {
    this.els.upBtn.classList.toggle('pulse', on);
  }

  setUpVisible(on: boolean) {
    this.els.upBtn.classList.toggle('gone', !on);
  }

  updateBreath(scale: number, inhale: boolean, sub: string, ready: boolean) {
    this.els.circle.style.transform = `scale(${scale.toFixed(3)})`;
    this.els.breathLabel.textContent = inhale ? t('breathe.in') : t('breathe.out');
    this.els.breathSub.textContent = sub;
    (this.els.go as HTMLButtonElement).disabled = !ready;
    this.els.go.classList.toggle('ready', ready);
  }

  showProtocol(order: string[]) {
    this.els.pbtns.innerHTML = order
      .map((id, i) => `<button class="pbtn" data-act="p:${id}" data-step="${id}"><small>${i + 1}</small>${t(`protocol.${id}`)}</button>`)
      .join('');
    this.els.phint.textContent = t('protocol.hint');
  }

  updateProtocol(done: string[], left: number, hint?: string) {
    this.els.ptimer.style.width = `${Math.max(0, left / 15) * 100}%`;
    this.els.pbtns.querySelectorAll<HTMLButtonElement>('.pbtn').forEach((b) => {
      b.classList.toggle('done', done.includes(b.dataset.step!));
    });
    if (hint) this.els.phint.textContent = hint;
  }

  /** 게임을 멈추지 않는 작은 카드 */
  toast(kicker: string, title: string, body = '', tone: 'fish' | 'rule' | 'soft' = 'soft') {
    const el = h(`<div class="toast ${tone}"><p class="kicker"></p><p class="ttl"></p>${body ? '<p class="body"></p>' : ''}</div>`);
    el.querySelector('.kicker')!.textContent = kicker;
    el.querySelector('.ttl')!.textContent = title;
    if (body) el.querySelector('.body')!.textContent = body;
    const box = this.els.toasts;
    box.appendChild(el);
    while (box.children.length > 3) box.firstElementChild!.remove();
    const life = 3800 + body.length * 45;
    setTimeout(() => el.classList.add('out'), life);
    setTimeout(() => el.remove(), life + 600);
  }

  /** 누르기 전까지 게임을 멈추는 카드 */
  modal(kicker: string, title: string, body: string[], button: string, onClose?: () => void) {
    const el = h(`<div class="overlay"><div class="card"><p class="kicker"></p><h2></h2><div class="bodies"></div><button class="primary"></button></div></div>`);
    el.querySelector('.kicker')!.textContent = kicker;
    el.querySelector('h2')!.textContent = title;
    const bodies = el.querySelector('.bodies')!;
    for (const b of body) {
      const p = document.createElement('p');
      p.textContent = b;
      bodies.appendChild(p);
    }
    const btn = el.querySelector('button')!;
    btn.textContent = button;
    this.openOverlay(el, () => onClose?.());
    btn.addEventListener('click', () => this.closeOverlay(el));
    setTimeout(() => btn.focus(), 50);
  }

  private closers = new Map<HTMLElement, () => void>();

  private openOverlay(el: HTMLElement, onClose: () => void) {
    this.root.appendChild(el);
    this.closers.set(el, onClose);
    if (this.openCount++ === 0) this.on.onPause(true);
  }

  private closeOverlay(el: HTMLElement) {
    if (!this.closers.has(el)) return;
    const fn = this.closers.get(el)!;
    this.closers.delete(el);
    el.remove();
    if (--this.openCount === 0) this.on.onPause(false);
    fn();
  }

  get paused() {
    return this.openCount > 0;
  }

  private sheet(title: string, sub: string, content: string) {
    const el = h(`<div class="overlay"><div class="sheet"><header><div><h2></h2><p class="sub"></p></div><button class="chip" data-close>${t('menu.close')}</button></header><div class="list">${content}</div></div></div>`);
    el.querySelector('h2')!.textContent = title;
    el.querySelector('.sub')!.textContent = sub;
    this.openOverlay(el, () => {});
    el.addEventListener('click', (e) => {
      if (e.target === el || (e.target as HTMLElement).closest('[data-close]')) this.closeOverlay(el);
    });
  }

  openDex() {
    const items = FISH.map((f) => {
      const met = save.fish.includes(f.id);
      return met
        ? `<article class="entry met"><span class="dot" style="background:${f.look.body}"></span><div><h3>${f.name} <em>${f.scientific}</em></h3><p>${f.note}</p><small>${f.depth[0]}–${f.depth[1]}m</small></div></article>`
        : `<article class="entry"><span class="dot"></span><div><h3>?</h3><p>${t('dex.empty')}</p></div></article>`;
    }).join('');
    this.sheet(t('menu.dex'), t('dex.count', { n: save.fish.length, m: FISH.length }), items);
  }

  openRules() {
    const items = RULES.map((r) =>
      save.rules.includes(r.id)
        ? `<article class="entry met"><span class="dot rule"></span><div><h3>${r.title}</h3><p>${r.body}</p></div></article>`
        : `<article class="entry"><span class="dot"></span><div><h3>?</h3><p>${t('rules.empty')}</p></div></article>`,
    ).join('');
    this.sheet(t('menu.rules'), t('dex.count', { n: save.rules.length, m: RULES.length }), items);
  }

  showTitle() {
    const minutes = [3, 5, 10];
    const levels = LEVELS.map(
      (l) => `<div class="lv ${l.open ? 'open' : ''}"><b>Lv.${l.level}</b><span>${l.sea}</span><small>${l.open ? `~${l.maxDepth}m · ${l.learn}` : t('title.locked')}</small></div>`,
    ).join('');
    const el = h(`
      <div class="overlay title">
        <div class="hero">
          <h1>${t('app.name')}</h1>
          <p class="tag">${t('app.tagline')}</p>
          <div class="levels">${levels}</div>
          <p class="label">${t('title.length')}</p>
          <div class="seg">${minutes.map((m) => `<button data-min="${m}" class="${m === save.minutes ? 'on' : ''}">${t('title.minutes', { n: m })}</button>`).join('')}</div>
          <button class="primary big" data-start>${t('title.start')}</button>
          <div class="row"><button class="chip" data-dex>${t('menu.dex')} ${save.fish.length}/${FISH.length}</button><button class="chip" data-rules>${t('menu.rules')} ${save.rules.length}/${RULES.length}</button></div>
        </div>
      </div>`);
    let chosen = save.minutes;
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const minBtn = target.closest<HTMLElement>('[data-min]');
      if (minBtn) {
        chosen = Number(minBtn.dataset.min);
        el.querySelectorAll('[data-min]').forEach((b) => b.classList.toggle('on', b === minBtn));
      } else if (target.closest('[data-start]')) {
        el.remove();
        this.on.onStart(chosen);
      } else if (target.closest('[data-dex]')) this.openDex();
      else if (target.closest('[data-rules]')) this.openRules();
    });
    this.root.appendChild(el);
  }

  showSafety(onOk: () => void) {
    this.modal(t('safety.title'), t('app.name'), [t('safety.body1'), t('safety.body2')], t('safety.ok'), onOk);
  }

  showSummary(s: SummaryStats) {
    const met = s.met.map((id) => FISH.find((f) => f.id === id)!).filter(Boolean);
    const el = h(`
      <div class="overlay title">
        <div class="hero summary">
          <p class="kicker">${t('summary.title')}</p>
          <div class="stats">
            <div><b>${mmss(s.seconds)}</b><small>${t('summary.time')}</small></div>
            <div><b>${s.dives}</b><small>${t('summary.dives')}</small></div>
            <div><b>${s.maxDepth.toFixed(1)}m</b><small>${t('summary.depth')}</small></div>
          </div>
          <p class="label">${t('summary.met')}</p>
          <div class="met-list">${met.length ? met.map((f) => `<span><i style="background:${f.look.body}"></i>${f.name}</span>`).join('') : `<p class="sub">${t('summary.none')}</p>`}</div>
          <button class="primary big" data-again>${t('summary.again')}</button>
          <button class="chip" data-home>${t('summary.home')}</button>
        </div>
      </div>`);
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('[data-again]')) {
        el.remove();
        this.on.onAgain();
      } else if (target.closest('[data-home]')) {
        el.remove();
        this.on.onHome();
      }
    });
    this.root.appendChild(el);
  }
}
