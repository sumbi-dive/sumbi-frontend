import { todayGoals } from '../goals';
import { TEXT_SIZES, applyAccess, calmOn, type TextSize } from '../access';
import { HEALTH_NAMES, PLOTS, seaHealth } from '../health';
import { RARE } from '../sea/rare';
import { askPersist, bytes, decodePhotos, exportBackup, mergeSaves, parseBackup, replaceWith, storageInfo, summarize, type BackupFile } from '../backup';
import { installState, promptInstall } from '../install';
import { PHOTO_MAX, deletePhoto, importPhotos, listPhotos, photoKey, type Photo } from '../photos';
import { BADGES, FISH, LEVELS, RULES, SEAS, TIMES, WEATHERS, fishById, livesIn, ruleById, type SeaId, type TimeId, type WeatherId } from '../data';
import type { DiveMode, DiveSummary, FunSummary, HaenyeoSummary } from '../dive/flow';
import { t } from '../i18n';
import { QUALITY, saverOn } from '../quality';
import { dayKey, persist, replaceSave, save, type LogEntry, type SaveData } from '../save';
import { seasonCount, seasonHint, SEASONS } from '../season';
import { bests, buckets, minSec, recordMarks, type Bucket, type Range } from '../progress';
import { SEA, SEASON, SEASON_TEXT, SUIT, TIME, WATER_TEMP, WEATHER } from '../seas';
import { levelOpen, pickedLevel, type LevelN } from '../badges';
import { openFeedback } from './feedback';
import { fishIcon } from './fishIcon';

/**
 * 첫 화면과 메뉴: 제목 · 안전 안내 · 도감 · 수칙 노트.
 * Esc로 멈췄을 때도 같은 화면이 떠요 (버튼만 "이어서 하기").
 */
type Screen = 'home' | 'safety' | 'dex' | 'rules' | 'log' | 'album' | 'backup';

export interface MenuHandlers {
  /** 바다로 가기 (모드를 골라서). 멈췄다가 같은 모드면 이어서 해요 */
  start(mode: DiveMode): void;
  /** 펀다이빙 끝내기 */
  endFun(): void;
  endHaenyeo(): void;
  endFloat(): void;
  /** 지금 하고 있는 모드 (아직 시작 전이면 null) */
  current(): DiveMode | null;
  /** 그날의 카드 띄우기 (날짜 예: 2026-12-23) */
  openCard(day: string): void;
}

/** 지금 고른 레벨 (열리지 않았으면 Lv.1) */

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
  /** 안전 안내를 보는 동안 고른 모드를 기억해요 */
  private pendingMode: DiveMode = 'free';
  /** 도감에서 보고 있는 바다 탭 */
  private dexSea: SeaId = SEA.id;
  /** 나의 숨 기록: 주별·달별 */
  private range: Range = 'week';
  /** 사진첩: 보고 있는 바다 ('all'이면 모두), 불러온 사진, 크게 보는 사진 */
  private albumSea: SeaId | 'all' = 'all';
  private photos: Photo[] = [];
  private urls = new Map<number, string>();
  private viewing: number | null = null;
  /** 기록 옮기기: 고른 파일 (불러오기 전에 보여줘요), 잘못된 파일이면 까닭 */
  private incoming: BackupFile | null = null;
  private backupNote = '';
  private backupWarn = false;
  /** 기록 옮기기 화면을 열 때 읽어 둬요: 이 기기 사진, 쓰는 공간, 오래 보관 여부 */
  private backupInfo: { photos: Photo[]; usage: number | null; persisted: boolean | null } | null = null;
  private withPhotos = true;
  private backupBusy = false;
  /** 첫 화면 "오늘" 상자를 펼쳐 두었는지 (다시 그려도 그대로) */
  private todayOpen = false;
  private accessOpen = false;

  constructor(
    root: HTMLElement,
    private touch: boolean,
    private on: MenuHandlers,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'intro';
    root.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-go]');
      if (btn) this.go(btn.dataset.go!, btn.dataset.id);
      else this.showTip(e.target as HTMLElement);
    });
    // 그래프 막대에 손가락이나 마우스를 올리면 그 기간 숫자를 보여 줘요
    this.el.addEventListener('pointerover', (e) => this.showTip(e.target as HTMLElement));
    // toggle은 거품처럼 올라오지 않아서 잡기 단계에서 들어요
    this.el.addEventListener(
      'toggle',
      (e) => {
        const d = e.target as HTMLDetailsElement;
        if (d.matches?.('[data-today]')) this.todayOpen = d.open;
        if (d.matches?.('[data-access]')) this.accessOpen = d.open;
      },
      true,
    );
    this.el.addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement;
      if (input.dataset.set === 'guide') {
        save.guide = input.checked;
        persist();
      }
      // 편하게 하기: 바로 반영하고 메뉴도 새 글자 크기로 다시 그려요
      const accessKeys = ['captions', 'calm', 'soundcc', 'contrast'];
      if (accessKeys.includes(input.dataset.set ?? '') || input.name === 'textsize') {
        if (input.dataset.set === 'captions') save.bigCaptions = input.checked;
        if (input.dataset.set === 'soundcc') save.soundCaptions = input.checked;
        if (input.dataset.set === 'contrast') save.contrast = input.checked;
        if (input.dataset.set === 'calm') save.calm = input.checked;
        if (input.name === 'textsize') save.textSize = input.value as TextSize;
        persist();
        applyAccess();
        this.render();
        return;
      }
      if (input.dataset.set === 'gyro' || input.dataset.set === 'saver') {
        save[input.dataset.set] = input.checked;
        persist();
        // 기울이기는 아이폰에서 누른 순간에 허락을 받아야 해서, 바로 알려요
        window.dispatchEvent(new CustomEvent('sumbi:setting', { detail: input.dataset.set }));
      }
      if (input.dataset.set === 'with-photos') {
        this.withPhotos = input.checked;
        return;
      }
      if (input.dataset.file === 'backup' && input.files?.[0]) {
        void input.files[0].text().then((text) => {
          const r = parseBackup(text);
          this.incoming = r.ok ? r.file : null;
          this.backupNote = r.ok ? '' : r.why;
          this.backupWarn = !r.ok;
          this.render();
        });
        return;
      }
      if (input.name === 'quality') {
        // 산호초를 처음에 한 번 만들어 두는 거라, 바꾸면 다시 불러요
        save.quality = input.value as typeof save.quality;
        persist();
        location.reload();
      }
    });
    document.body.classList.add('menu-open');
    // 브라우저가 설치 신호를 늦게 주면, 첫 화면에 설치 버튼이 생기게 다시 그려요
    window.addEventListener('sumbi:install', () => {
      if (this.screen === 'home' && !this.el.classList.contains('hidden')) this.render();
    });
    this.render();
  }

  show(visible: boolean, paused = false) {
    this.el.classList.toggle('hidden', !visible);
    // 메뉴가 떠 있는 동안 물속 버튼·자막이 메뉴 위로 비치지 않게
    document.body.classList.toggle('menu-open', visible);
    if (!visible) return;
    this.paused = paused;
    this.screen = 'home';
    this.render();
  }

  private go(action: string, id?: string) {
    if (action === 'start') {
      this.pendingMode = (id as DiveMode) ?? 'free';
      // 처음 한 번은 안전 안내부터
      if (!save.safetySeen) {
        this.screen = 'safety';
        this.render();
        return;
      }
      this.on.start(this.pendingMode);
      return;
    }
    if (action === 'safety-ok') {
      save.safetySeen = true;
      persist();
      this.screen = 'home';
      this.render();
      this.on.start(this.pendingMode);
      return;
    }
    if (action === 'sea') {
      // 바다(산호초)는 처음에 한 번 만들어 두는 거라, 바꾸면 다시 불러요
      if (id && id !== save.sea) {
        save.sea = id as SeaId;
        persist();
        location.reload();
      }
      return;
    }
    if (action === 'card' && id) {
      this.on.openCard(id);
      return;
    }
    if (action === 'level') {
      const n = Number(id) as LevelN;
      if ([1, 2, 3].includes(n) && levelOpen(n) && n !== save.level) {
        save.level = n;
        persist();
        this.render();
      }
      return;
    }
    if (action === 'weather') {
      if (id && id !== save.weather) {
        save.weather = id as WeatherId;
        persist();
        location.reload();
      }
      return;
    }
    if (action === 'time') {
      if (id && id !== save.time) {
        save.time = id as TimeId;
        persist();
        location.reload();
      }
      return;
    }
    if (action === 'range') {
      this.range = id === 'month' ? 'month' : 'week';
      this.render();
      return;
    }
    if (action === 'dex-sea') {
      this.dexSea = (id as SeaId) ?? SEA.id;
      this.picked = null;
      this.render();
      return;
    }
    if (action === 'backup-export') {
      void this.exportNow();
      return;
    }
    if (action === 'backup-persist') {
      void askPersist().then(async (ok) => {
        this.backupNote = ok ? '이제 브라우저가 공간이 모자라도 숨비 기록을 비우지 않아요.' : '브라우저가 아직 들어주지 않았어요. 홈 화면에 추가하거나 자주 들어오면 들어줄 때가 많아요. 그동안은 가끔 내보내 두세요.';
        this.backupWarn = !ok;
        await this.loadBackupInfo();
      });
      return;
    }
    if (action === 'backup-merge' || action === 'backup-replace') {
      void this.importNow(action === 'backup-merge');
      return;
    }
    if (action === 'backup-cancel') {
      this.incoming = null;
      this.backupNote = '';
      this.render();
      return;
    }
    if (action === 'install') {
      void promptInstall().then(() => this.render());
      return;
    }
    if (action === 'install-later') {
      save.installHidden = true;
      persist();
      this.render();
      return;
    }
    if (action === 'feedback') {
      openFeedback();
      return;
    }
    if (action === 'end-haenyeo') {
      this.on.endHaenyeo();
      return;
    }
    if (action === 'end-float') {
      this.on.endFloat();
      return;
    }
    if (action === 'end-fun') {
      this.on.endFun();
      return;
    }
    if (action === 'album-sea') {
      this.albumSea = (id as SeaId | 'all') ?? 'all';
      this.drawAlbum();
      return;
    }
    if (action === 'photo') {
      this.viewing = Number(id);
      this.drawAlbum();
      return;
    }
    if (action === 'photo-close') {
      this.viewing = null;
      this.drawAlbum();
      return;
    }
    if (action === 'photo-save') {
      this.savePhoto(Number(id));
      return;
    }
    if (action === 'photo-del') {
      void this.removePhoto(Number(id));
      return;
    }
    if (action === 'fish') {
      this.picked = this.picked === id ? null : (id ?? null);
      this.render();
      return;
    }
    this.screen = action as Screen;
    this.picked = null;
    this.incoming = null;
    this.backupNote = '';
    this.backupInfo = null;
    this.render();
    this.el.scrollTop = 0;
    if (this.screen === 'backup') void this.loadBackupInfo();
  }

  private render() {
    const view = { home: () => this.home(), safety: () => this.safety(), dex: () => this.dex(), rules: () => this.rules(), log: () => this.logbook(), album: () => this.album(), backup: () => this.backup() }[
      this.screen
    ];
    this.el.innerHTML = `<div class="card menu ${this.screen}">${view()}</div>`;
    if (this.screen === 'album') void this.loadAlbum();
    else this.freeUrls();
  }

  // ── 기록 옮기기 ─────────────────────────────────────
  private backup() {
    const note = this.backupNote ? `<p class="backup-note ${this.backupWarn ? 'warn' : ''}">${esc(this.backupNote)}</p>` : '';
    const inc = this.incoming;
    const info = this.backupInfo;
    const photos = info?.photos ?? [];
    const photoBytes = photos.reduce((n, p) => n + p.blob.size, 0);
    // 사진을 글자로 바꾸면 4/3배쯤 커져요
    const photoPick = photos.length
      ? `<label class="backup-check"><input type="checkbox" data-set="with-photos" ${this.withPhotos ? 'checked' : ''} /> 사진도 함께 담기 <em>${photos.length}장 · 약 ${bytes(photoBytes * 1.34)}</em></label>`
      : '';
    const last = save.lastBackup ? `마지막으로 내보낸 날: ${new Date(save.lastBackup).getMonth() + 1}월 ${new Date(save.lastBackup).getDate()}일` : '아직 내보낸 적이 없어요';
    const body = inc
      ? this.backupPreview(inc)
      : `<div class="backup-actions">
          ${photoPick}
          <button class="start" data-go="backup-export" ${this.backupBusy ? 'disabled' : ''}>${this.backupBusy ? '담는 중…' : '기록 내보내기'}</button>
          <p class="backup-last">${last}</p>
          <label class="start soft backup-pick">기록 불러오기<input type="file" accept=".json,application/json" data-file="backup" hidden /></label>
        </div>`;
    return `${this.back('💾 기록 옮기기', '')}
      <p class="lead small">숨비는 로그인 없이 이 브라우저에만 기록을 남겨요. 다른 기기나 브라우저로 옮길 때, 홈 화면에 추가한 앱으로 옮길 때, 혹시 모를 때를 위해 파일로 남겨 두세요.</p>
      ${inc ? '' : this.backupTable(save, null)}
      ${note}${body}
      ${inc ? '' : this.storageBox()}
      <p class="fun-note">일지·도감·배지·수칙·물질 기록이 담기고, 원하면 사진도 담겨요. 불러온 사진은 이 기기 사진에 더해져요 (같은 사진은 하나로, 최근 ${PHOTO_MAX}장까지). 화질·소리 같은 이 기기 설정은 불러와도 그대로예요.</p>`;
  }

  /** 오래 보관과 쓰는 공간 */
  private storageBox() {
    const info = this.backupInfo;
    if (!info) return '';
    const usage = info.usage != null ? `숨비가 이 기기에서 쓰는 공간: 약 ${bytes(info.usage)}` : '';
    const state =
      info.persisted === true
        ? `<p class="backup-keep on">🔒 오래 보관 중 <em>브라우저가 공간이 모자라도 비우지 않아요</em></p>`
        : info.persisted === false
          ? `<div class="backup-keep"><p>오래 보관 꺼짐 <em>브라우저가 공간이 모자라면 오래 안 연 곳의 기록부터 비울 수 있어요</em></p><button class="mode-switch" data-go="backup-persist">오래 보관 부탁하기</button></div>`
          : '';
    return state || usage ? `<div class="backup-storage">${state}${usage ? `<p class="backup-usage">${usage}</p>` : ''}</div>` : '';
  }

  private async loadBackupInfo() {
    let photos: Photo[] = [];
    try {
      photos = await listPhotos();
    } catch {
      // 사진 저장이 막힌 곳(시크릿 모드 등)
    }
    const st = await storageInfo();
    this.backupInfo = { photos, ...st };
    if (this.screen === 'backup') this.render();
  }

  private async exportNow() {
    const photos = this.withPhotos ? (this.backupInfo?.photos ?? []) : [];
    this.backupBusy = true;
    this.render();
    try {
      const { name, text } = await exportBackup(save, photos);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      save.lastBackup = Date.now();
      persist();
      this.backupNote = `${name} 파일로 내보냈어요 (${bytes(text.length)}). 옮길 기기로 보내 두세요.`;
      this.backupWarn = false;
      // 내보내는 사람은 기록을 아끼는 사람이라, 이때 오래 보관도 부탁해 봐요
      void askPersist().then(() => this.loadBackupInfo());
    } catch {
      this.backupNote = '내보내지 못했어요. 저장 공간이 넉넉한지 확인하고 다시 해 주세요.';
      this.backupWarn = true;
    }
    this.backupBusy = false;
    this.render();
  }

  private async importNow(merge: boolean) {
    const inc = this.incoming;
    if (!inc || this.backupBusy) return;
    if (!merge && !confirm('지금 이 기기의 기록을 지우고, 파일의 기록으로 바꿀까요? 되돌릴 수 없어요. (사진은 지우지 않고 더해요)')) return;
    this.backupBusy = true;
    this.render();
    try {
      if (inc.photos?.length) await importPhotos(decodePhotos(inc.photos));
    } catch {
      // 사진을 못 넣어도 기록은 옮겨요
    }
    replaceSave(merge ? mergeSaves(save, inc.save) : replaceWith(save, inc.save));
  }

  /** 지금 기록 (파일을 골랐으면 나란히) */
  private backupTable(cur: SaveData, inc: SaveData | null) {
    const a = summarize(cur);
    const b = inc ? summarize(inc) : null;
    const date = (t: number) => (t ? `${new Date(t).getMonth() + 1}월 ${new Date(t).getDate()}일` : '-');
    const rows: [string, string | number, string | number | undefined][] = [
      ['다이빙', a.dives, b?.dives],
      ['일지', `${a.log}장`, b ? `${b.log}장` : undefined],
      ['도감', a.fish, b?.fish],
      ['수칙', a.rules, b?.rules],
      ['배지', a.badges, b?.badges],
      ['최고 수심', `${a.maxDepth.toFixed(1)}m`, b ? `${b.maxDepth.toFixed(1)}m` : undefined],
      ['마지막 일지', date(a.last), b ? date(b.last) : undefined],
    ];
    return `<table class="backup-table">
      <thead><tr><th></th><th>이 기기</th>${b ? '<th>파일</th>' : ''}</tr></thead>
      <tbody>${rows.map(([k, x, y]) => `<tr><th>${k}</th><td>${x}</td>${b ? `<td>${y}</td>` : ''}</tr>`).join('')}</tbody>
    </table>`;
  }

  /** 파일을 골랐을 때: 무엇이 바뀌는지 먼저 보여주고 합치기·바꾸기 */
  private backupPreview(inc: BackupFile) {
    const merged = summarize(mergeSaves(save, inc.save));
    const when = inc.at ? `${new Date(inc.at).getMonth() + 1}월 ${new Date(inc.at).getDate()}일에 내보낸 파일` : '숨비 기록 파일';
    const have = new Set((this.backupInfo?.photos ?? []).map(photoKey));
    const fresh = (inc.photos ?? []).filter((p) => !have.has(photoKey(p))).length;
    const photoLine = inc.photos?.length
      ? `<p class="backup-last">📷 사진 ${inc.photos.length}장 담김 · 이 기기에 없는 사진 ${fresh}장을 더해요</p>`
      : `<p class="backup-last">사진 없이 내보낸 파일이에요. 이 기기 사진은 그대로예요</p>`;
    return `<p class="sec-title">${esc(when)}</p>
      ${this.backupTable(save, inc.save)}
      ${photoLine}
      <div class="backup-choice">
        <button class="start" data-go="backup-merge" ${this.backupBusy ? 'disabled' : ''}><b>합치기 (추천)</b><span>둘 다 남겨요 → 일지 ${merged.log}장 · 도감 ${merged.fish} · 배지 ${merged.badges}</span></button>
        <button class="start soft" data-go="backup-replace"><b>파일로 바꾸기</b><span>이 기기 기록을 지우고 파일 것만 남겨요</span></button>
        <button class="mode-switch" data-go="backup-cancel">그만두기</button>
      </div>`;
  }

  // ── 사진첩 ──────────────────────────────────────────
  private album() {
    this.viewing = null;
    const kinds = save.photoOf?.length ?? 0;
    return `${this.back('📷 사진첩', `찍은 친구 ${kinds}`)}<div data-album><p class="none">사진을 불러오고 있어요…</p></div>`;
  }

  private async loadAlbum() {
    try {
      this.photos = await listPhotos();
    } catch {
      this.photos = [];
    }
    if (this.screen === 'album') this.drawAlbum();
  }

  private freeUrls() {
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
  }

  private url(p: Photo) {
    let u = this.urls.get(p.id);
    if (!u) {
      u = URL.createObjectURL(p.blob);
      this.urls.set(p.id, u);
    }
    return u;
  }

  /** 사진첩 안쪽만 다시 그려요 (사진을 다시 불러오지 않게) */
  private drawAlbum() {
    const box = this.el.querySelector<HTMLElement>('[data-album]');
    if (!box) return;
    const all = this.photos;
    if (!all.length) {
      box.innerHTML = `<p class="none">아직 사진이 없어요. 물속에서 카메라${this.touch ? '' : '(C)'}를 꺼내 친구를 찍어 봐요. 쫓아가지 말고, 다가와 줄 때 찍어요.</p>`;
      return;
    }
    const tabs = [{ id: 'all', icon: '📷', name: '모두' }, ...SEAS]
      .map((s) => {
        const n = s.id === 'all' ? all.length : all.filter((p) => p.sea === s.id).length;
        return `<button class="${this.albumSea === s.id ? 'on' : ''}" data-go="album-sea" data-id="${s.id}">${s.icon} ${esc(s.name)} <em>${n}</em></button>`;
      })
      .join('');
    const list = this.albumSea === 'all' ? all : all.filter((p) => p.sea === this.albumSea);
    // 날짜별로 묶어요 (새것부터)
    const days = new Map<string, Photo[]>();
    for (const p of list) {
      const k = dayKey(new Date(p.at));
      days.set(k, [...(days.get(k) ?? []), p]);
    }
    const groups = [...days.entries()]
      .map(([, ps]) => {
        const d = new Date(ps[0].at);
        const seas = [...new Set(ps.map((p) => SEAS.find((s) => s.id === p.sea)?.icon ?? ''))].join('');
        const cells = ps
          .map((p) => `<button class="photo-cell" data-go="photo" data-id="${p.id}"><img src="${this.url(p)}" alt="${esc(p.subject.name)}" loading="lazy" /><span>${esc(p.subject.name)}</span></button>`)
          .join('');
        return `<p class="sec-title">${d.getMonth() + 1}월 ${d.getDate()}일 <em>${seas} ${ps.length}장</em></p><div class="photo-grid">${cells}</div>`;
      })
      .join('');
    const note = `<p class="fun-note">사진은 이 브라우저에만 저장돼요. 최근 ${PHOTO_MAX}장까지 남고, 넘치면 오래된 것부터 지워져요. 아끼는 사진은 이미지로 저장해 두세요.</p>`;
    box.innerHTML = `<div class="dex-tabs album-tabs">${tabs}</div>${groups || '<p class="none">이 바다에서 찍은 사진이 없어요.</p>'}${note}${this.viewer()}`;
  }

  /** 크게 보기 */
  private viewer() {
    const p = this.photos.find((x) => x.id === this.viewing);
    if (!p) return '';
    const d = new Date(p.at);
    const h = d.getHours();
    const sea = SEAS.find((s) => s.id === p.sea);
    const tod = TIMES.find((x) => x.id === p.time);
    const w = WEATHERS.find((x) => x.id === p.weather);
    const when = `${d.getMonth() + 1}월 ${d.getDate()}일 ${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
    const sp = p.subject.kind === 'fish' && p.subject.id ? fishById(p.subject.id) : null;
    return `<div class="photo-view" role="dialog" aria-label="${esc(p.subject.name)} 사진">
      <img src="${this.url(p)}" alt="${esc(p.subject.name)}" />
      <p class="ttl">${esc(p.subject.name)}${sp ? ` <i>${esc(sp.scientific)}</i>` : ''}</p>
      <p class="meta">${when} · ${sea?.icon ?? ''} ${esc(sea?.name ?? '')} · ${tod?.icon ?? ''} ${esc(tod?.name ?? '')} · ${w?.icon ?? ''} ${esc(w?.name ?? '')} · ${p.depth.toFixed(1)}m</p>
      <div class="photo-actions">
        <button data-go="photo-save" data-id="${p.id}">이미지로 저장</button>
        <button class="danger" data-go="photo-del" data-id="${p.id}">지우기</button>
        <button data-go="photo-close">닫기</button>
      </div>
    </div>`;
  }

  /** 이미지 파일로 내려받기 (예: 숨비-2026-12-20-블루탱.jpg) */
  private savePhoto(id: number) {
    const p = this.photos.find((x) => x.id === id);
    if (!p) return;
    const a = document.createElement('a');
    a.href = this.url(p);
    a.download = `숨비-${dayKey(new Date(p.at))}-${p.subject.name.replace(/[\\/:*?"<>| ]+/g, '-')}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  private async removePhoto(id: number) {
    const p = this.photos.find((x) => x.id === id);
    if (!p || !confirm(`${p.subject.name} 사진을 지울까요? 지우면 되돌릴 수 없어요.`)) return;
    await deletePhoto(id);
    const u = this.urls.get(id);
    if (u) URL.revokeObjectURL(u);
    this.urls.delete(id);
    this.photos = this.photos.filter((x) => x.id !== id);
    this.viewing = null;
    this.drawAlbum();
  }

  private home() {
    const lv = LEVELS[pickedLevel() - 1];
    // 처음 온 사람: 고를 것 없이 바로 첫 다이빙. 바다·시간·날씨와 설정은 접어 둬요
    // (예전 저장엔 일지가 없어서 도감·수칙·펀다이빙 시간도 함께 봐요)
    const first = !this.paused && !save.dives && !save.log.length && !save.fish.length && !save.rules.length && !save.funTime;
    const controls = this.touch
      ? '<li><b>둘러보기</b> 폰을 기울이거나 화면을 한 손가락으로 끌기</li><li><b>숨·핀킥</b> 화면 오른쪽 절반 아무 데나 누르고 있기</li><li><b>멈추기</b> 오른쪽 위 Ⅱ</li>'
      : '<li><b>둘러보기</b> 마우스 움직이기</li><li><b>숨·핀킥</b> 스페이스를 누르고 있기</li><li><b>입수</b> Enter · <b>이퀄라이징</b> E · <b>손목 보기</b> Q · <b>멈추기</b> Esc</li>';
    const stats = save.dives
      ? `<div class="stats">
          <div><b>${save.dives}</b><span>다이빙</span></div>
          <div><b>${save.maxDepth.toFixed(1)}<small>m</small></b><span>최고 수심</span></div>
          <div><b>${Object.keys(save.badges).length}<small>/${BADGES.length}</small></b><span>배지</span></div>
        </div>`
      : '';
    return `
      <p class="kicker">Lv.${lv.level} ${esc(lv.name)} · ${esc(lv.level === 1 ? SEA.levelSea : lv.sea)} · 최대 ${lv.maxDepth}m</p>
      <h1 class="title">${t('app.name')}</h1>
      ${
        first
          ? `<p class="lead">${t('app.tagline')}. 버디 <b>해솔</b>과 함께 천천히 숨 쉬고, ${esc(SEA.name)} 바닥까지 다녀와요.</p>`
          : this.paused
            ? ''
            : `<p class="lead short">${t('app.tagline')}. 오늘도 해솔과 천천히.</p>`
      }
      ${stats}
      ${first ? this.firstStart() : this.startButtons()}
      ${WEATHER.id === 'rough' ? '<p class="fun-note">🌊 너울 날이에요. 어떤 다이빙을 골라도 오늘은 수면에서 바다만 바라봐요.</p>' : ''}
      <details class="pick">
        <summary>오늘의 바다 <em>${SEASON.icon} ${SEASON.name} ${WATER_TEMP}°C · ${SEA.icon} ${esc(SEA.name)} · ${TIME.icon} ${esc(TIME.name)} · ${WEATHER.icon} ${esc(WEATHER.name)}</em></summary>
        ${this.seaCards()}
      </details>
      ${first ? '' : this.todayBox()}
      ${first ? '' : this.menuGrid()}
      ${first ? '' : this.installRow()}
      <details class="how" ${first ? 'open' : ''}>
        <summary>조작과 다이빙 순서</summary>
        <ul>
          ${controls}
          <li><b>브리드업</b> 원에 맞춰 천천히 숨 쉬기. 몰아쉬면 안 돼요</li>
          <li><b>내려가기</b> 조금 내려갈 때마다 이퀄라이징. 바닥 플레이트는 10m</li>
          <li><b>올라오기</b> 배가 꿀렁이면 돌아갈 때. 수면에선 후크 호흡 → 마스크 → OK</li>
        </ul>
      </details>
      ${this.accessBox()}
      <details class="pick">
      <summary>설정 <em>안내 자막 · 배터리 · 화질 · 기록 옮기기</em></summary>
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
      <button class="backup-link" data-go="backup">💾 기록 옮기기 <em>다른 기기·브라우저로 내보내고 불러오기</em></button>
      </details>
      <button class="fb-link" data-go="feedback">의견 남기기</button>`;
  }

  /** 어느 바다로 갈지 */
  private seaCards() {
    const cards = SEAS.map(
      (s) =>
        `<button class="sea-card ${s.id === SEA.id ? 'on' : ''}" data-go="sea" data-id="${s.id}" aria-pressed="${s.id === SEA.id}">
          <i aria-hidden="true">${s.icon}</i><b>${esc(s.name)}</b><span>${esc(s.tagline)}</span>
        </button>`,
    ).join('');
    const times = TIMES.map(
      (t) =>
        `<button class="time-card ${t.id === TIME.id ? 'on' : ''}" data-go="time" data-id="${t.id}" aria-pressed="${t.id === TIME.id}" title="${esc(t.tagline)}">
          <i aria-hidden="true">${t.icon}</i><b>${esc(t.name)}</b>
        </button>`,
    ).join('');
    const weathers = WEATHERS.map(
      (w) =>
        `<button class="time-card ${w.id === WEATHER.id ? 'on' : ''}" data-go="weather" data-id="${w.id}" aria-pressed="${w.id === WEATHER.id}" title="${esc(w.tagline)}">
          <i aria-hidden="true">${w.icon}</i><b>${esc(w.name)}</b>
        </button>`,
    ).join('');
    return `<p class="season-note"><b>${SEASON.icon} 지금은 ${SEASON.name} 바다</b> ${esc(SEASON_TEXT.tagline)}<br /><span>물 ${WATER_TEMP}°C · ${esc(SUIT.name)}${SUIT.gloves ? '와 장갑' : ''} · 계절은 오늘 날짜를 따라가요</span></p>
      <p class="pick-label">어느 바다로 갈까요?</p><div class="seas">${cards}</div>
      <p class="pick-label">언제 들어갈까요? <span class="pick-hint">${esc(TIME.tagline)}</span></p><div class="times">${times}</div>
      <p class="pick-label">날씨는요? <span class="pick-hint">${esc(WEATHER.tagline)}</span></p><div class="times four">${weathers}</div>
      ${this.paused ? '<p class="fun-note">다른 바다나 시간, 날씨를 고르면 처음부터 다시 시작해요.</p>' : ''}`;
  }

  /** 시작 버튼: 처음엔 두 모드 중에 고르고, 멈췄을 때는 이어서 하기와 모드 바꾸기 */
  private startButtons() {
    // 처음 그릴 때는 아직 다이빙 흐름이 없어서, 멈췄을 때만 물어봐요
    const cur = this.paused ? this.on.current() : null;
    if (cur) {
      const other: DiveMode = cur === 'free' ? 'fun' : 'free';
      return `
        <button class="start" data-go="start" data-id="${cur}">이어서 하기</button>
        ${cur === 'fun' ? '<button class="start soft" data-go="end-fun">펀다이빙 끝내기 · 오늘 만난 친구</button>' : ''}
        ${cur === 'haenyeo' ? '<button class="start soft" data-go="end-haenyeo">물질 마치기 · 오늘 망사리</button>' : ''}
        ${cur === 'float' ? '<button class="start soft" data-go="end-float">그만 떠 있기</button>' : ''}
        <button class="mode-switch" data-go="start" data-id="${other}">${other === 'fun' ? '펀다이빙으로 바꾸기' : '프리다이빙으로 바꾸기'}</button>`;
    }
    const lv = LEVELS[pickedLevel() - 1];
    const card = (mode: DiveMode, title: string, sub: string) =>
      `<button class="mode-card ${save.lastMode === mode ? 'last' : ''}" data-go="start" data-id="${mode}"><b>${title}</b><span>${sub}</span></button>`;
    const levels = ([1, 2, 3] as const)
      .map((n) => {
        const l = LEVELS[n - 1];
        const open = levelOpen(n);
        const on = pickedLevel() === n;
        return `<button class="level-chip ${on ? 'on' : ''}" data-go="level" data-id="${n}" ${open ? '' : 'disabled'} aria-pressed="${on}" title="${esc(l.name)}">
          ${open ? '' : '<i aria-hidden="true">🔒</i>'}Lv.${n} ${esc(l.name)}
        </button>`;
      })
      .join('');
    // 고른 레벨에서 배우는 것, 그리고 다음 레벨이 열리는 조건 한 줄
    const nextLocked = ([2, 3] as const).find((n) => !levelOpen(n));
    const unlock = nextLocked === 2 ? '10m 바닥에 닿으면 Lv.2가 열려요' : nextLocked === 3 ? '20m 블루홀 플레이트에 닿으면 Lv.3이 열려요' : '';
    return `
      <div class="levels-row">
        <div class="level-chips" role="group" aria-label="프리다이빙 레벨">${levels}</div>
        <p class="level-note">${lv.maxDepth}m · ${esc(lv.learn)}${unlock ? `<br /><span>🔒 ${unlock}</span>` : ''}</p>
      </div>
      <div class="modes">
        ${card('free', `프리다이빙 Lv.${lv.level}`, lv.level === 1 ? `숨 고르고 줄 따라 ${lv.maxDepth}m 바닥까지` : lv.level === 2 ? `블루홀 줄 따라 ${lv.maxDepth}m까지 · 프리폴` : `켈프 숲 줄 따라 ${lv.maxDepth}m까지 · 긴 프리폴`)}
        ${card('fun', '펀다이빙', '규칙 없이 자유롭게 헤엄치며 구경')}
        ${SEA.id === 'jeju' ? this.haenyeoCard() : ''}
        ${this.buddyCard()}
        <button class="mode-card ${save.lastMode === 'float' ? 'last' : ''}" data-go="start" data-id="float"><b>☁️ 그냥 떠 있기</b><span>수면에 누워 느린 원에 맞춰 숨만 쉬어요</span></button>
      </div>
      <p class="fun-note">펀다이빙은 게임 속 상상 바다예요. 실제 바다에선 이퀄라이징·버디·숨 관리가 꼭 필요해요.</p>`;
  }

  /** 홈 화면에 추가: 안드로이드는 버튼 하나, 아이폰은 방법 안내 ("다음에"를 누르면 다시 안 보여요) */
  private installRow() {
    const st = installState();
    if (st === 'none' || save.installHidden) return '';
    const later = '<button class="install-later" data-go="install-later">다음에</button>';
    if (st === 'prompt')
      return `<div class="install"><button class="install-go" data-go="install"><b>📲 홈 화면에 추가</b><span>아이콘 하나로 바로, 앱처럼 전체 화면으로 열려요</span></button>${later}</div>`;
    return `<details class="install ios">
        <summary><b>📲 홈 화면에 추가</b><span>아이콘 하나로 바로, 앱처럼 전체 화면으로 열려요</span></summary>
        <ol>
          <li>사파리 아래(아이패드는 위)의 <b>공유 버튼</b> <i aria-hidden="true">⬆︎</i>을 눌러요</li>
          <li>목록을 내려서 <b>홈 화면에 추가</b>를 골라요</li>
          <li>오른쪽 위 <b>추가</b>를 누르면 홈 화면에 숨비 아이콘이 생겨요</li>
        </ol>
        ${later}
      </details>`;
  }

  /** 편하게 하기: 글자 크기, 자막 크게, 움직임 줄이기 */
  private accessBox() {
    const size = save.textSize ?? 'normal';
    const sizes = TEXT_SIZES.map(
      (z) => `<label><input type="radio" name="textsize" value="${z.id}" ${size === z.id ? 'checked' : ''} /><b>${z.name}</b></label>`,
    ).join('');
    const calm = calmOn();
    const sizeName = TEXT_SIZES.find((z) => z.id === size)!.name;
    const what = [
      size === 'normal' ? '' : `글자 ${sizeName}`,
      save.bigCaptions ? '자막 크게' : '',
      save.soundCaptions ? '소리 자막' : '',
      save.contrast ? '대비 높임' : '',
      calm ? '움직임 줄임' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return `<details class="pick access" ${this.accessOpen ? 'open' : ''} data-access>
      <summary>👀 편하게 하기 <em>${what || '글자 크기 · 자막 · 소리 자막 · 대비 · 움직임'}</em></summary>
      <div class="quality textsize"><span>글자 크기</span>${sizes}</div>
      <label class="switch"><input type="checkbox" data-set="captions" ${save.bigCaptions ? 'checked' : ''} /><span></span>자막 크게<em>물속 안내 한 줄, 해솔의 말, 알림을 크고 진하게</em></label>
      <label class="switch"><input type="checkbox" data-set="soundcc" ${save.soundCaptions ? 'checked' : ''} /><span></span>소리 자막<em>고래 노래, 귀 울림, 배 꿀렁임 같은 소리를 화면에 한 줄로 · 소리를 끄면 저절로 켜져요</em></label>
      <label class="switch"><input type="checkbox" data-set="contrast" ${save.contrast ? 'checked' : ''} /><span></span>대비 높이기<em>반투명한 판과 흐린 글자를 진하게</em></label>
      <label class="switch"><input type="checkbox" data-set="calm" ${calm ? 'checked' : ''} /><span></span>움직임 줄이기<em>화면 출렁임·너울·물방울·번쩍임을 약하게${save.calm === undefined ? ' · 지금은 기기 설정을 따라요' : ''}</em></label>
    </details>`;
  }

  /** 도감·수칙·일지·사진첩 한 줄 (처음 온 사람은 아직 담긴 게 없어서 숨겨요) */
  private menuGrid() {
    return `<nav class="menu-grid" aria-label="기록">
        <button data-go="dex"><i aria-hidden="true">🐠</i><b>${t('menu.dex')}</b><em>${save.fish.length}/${FISH.length}</em></button>
        <button data-go="rules"><i aria-hidden="true">📘</i><b>${t('menu.rules')}</b><em>${save.rules.length}/${RULES.length}</em></button>
        <button data-go="log"><i aria-hidden="true">📓</i><b>${t('menu.log')}</b><em>${save.log.length}장</em></button>
        <button data-go="album"><i aria-hidden="true">📷</i><b>사진첩</b><em>${save.photoOf?.length ? `${save.photoOf.length}종` : '아직'}</em></button>
      </nav>`;
  }

  /**
   * 오늘: 목표와 우리 산호초를 한 상자에. 접혀 있을 땐 한 줄씩만 (다음 목표, 산호초 단계)
   */
  private todayBox() {
    const goals = todayGoals();
    const done = save.goals?.done ?? [];
    const n = goals.filter((g) => done.includes(g.id)).length;
    const next = goals.find((g) => !done.includes(g.id));
    const goalLine = goals.length
      ? `<span class="today-line"><b>오늘의 목표 ${n}/${goals.length}</b>${next ? ` · ${next.icon} ${esc(next.title)}` : ' · 다 해냈어요 🎉'}</span>`
      : '';
    let reefLine = '';
    if (save.funSeen) {
      const h = seaHealth();
      const pct = h.next ? Math.round((100 * (h.points - h.from)) / (h.next - h.from)) : 100;
      reefLine = `<span class="today-line"><b>🪸 우리 산호초 ${h.level}/3</b> · ${esc(HEALTH_NAMES[h.level])}<i class="reef-bar mini" role="img" aria-label="다음 단계까지 ${pct}%"><i style="width:${pct}%"></i></i></span>`;
    }
    if (!goalLine && !reefLine) return '';
    return `<details class="today ${goals.length && n === goals.length ? 'all' : ''}" ${this.todayOpen ? 'open' : ''} data-today>
        <summary>${goalLine}${reefLine}</summary>
        ${this.goalsBox()}
        ${this.reefBox()}
      </details>`;
  }

  /** 오늘의 작은 목표 셋 */
  private goalsBox() {
    const goals = todayGoals();
    if (!goals.length) return '';
    const done = save.goals?.done ?? [];
    const n = goals.filter((g) => done.includes(g.id)).length;
    const rows = goals
      .map((g) => {
        const ok = done.includes(g.id);
        return `<li class="${ok ? 'done' : ''}"><i aria-hidden="true">${ok ? '✓' : g.icon}</i><div><b>${esc(g.title)}</b><span>${esc(g.how)}</span></div></li>`;
      })
      .join('');
    return `<section class="goals ${n === goals.length ? 'all' : ''}" aria-label="오늘의 목표">
        <p class="goals-head">오늘의 목표 <em>${n === goals.length ? '다 해냈어요 🎉' : `${n}/${goals.length}`}</em></p>
        <ul>${rows}</ul>
      </section>`;
  }

  /** 우리 산호초: 쓰레기를 줍고 산호를 기른 만큼 바다가 살아나요 (펀다이빙을 해 본 뒤부터) */
  private reefBox() {
    if (!save.funSeen) return '';
    const h = seaHealth();
    const pct = h.next ? Math.round((100 * (h.points - h.from)) / (h.next - h.from)) : 100;
    const what = h.points
      ? `주운 쓰레기 ${h.cleaned}개 · 심은 산호 ${h.planted}/${PLOTS}${h.grown ? ` (다 자람 ${h.grown})` : ''}`
      : '펀다이빙에서 쓰레기를 줍고, 줄 남쪽 묘목장에서 산호를 심어 봐요';
    return `<section class="reef-health" aria-label="우리 산호초">
        <p class="goals-head">🪸 우리 산호초 · ${esc(HEALTH_NAMES[h.level])} <em>${h.level}/3단계</em></p>
        <div class="reef-bar" role="img" aria-label="다음 단계까지 ${pct}%"><i style="width:${pct}%"></i></div>
        <p class="reef-what">${esc(what)}</p>
      </section>`;
  }

  /** 버디 되기: 프리다이빙을 한 번 해 보면 열려요 */
  private buddyCard() {
    // 아직 잠겼으면 카드 대신 아무것도 (프리다이빙을 한 번 하면 나타나요)
    if (!save.dives) return '';
    return `<button class="mode-card ${save.lastMode === 'buddy' ? 'last' : ''}" data-go="start" data-id="buddy"><b>🤝 버디 되기</b><span>해솔이 내려가고, 나는 수면에서 지켜봐요</span></button>`;
  }

  /** 처음 온 사람의 시작: 큰 버튼 하나와, 구경만 하는 길 하나 */
  private firstStart() {
    return `
      <button class="start" data-go="start" data-id="free">첫 다이빙 시작하기</button>
      <p class="first-steps">해솔과 수면에서 숨 고르기 → 줄 따라 내려가기 → 올라와서 숨 회복. 화면 아래 한 줄 안내를 따라가면 돼요.</p>
      <button class="mode-switch" data-go="start" data-id="fun">펀다이빙으로 구경만 하기</button>`;
  }

  /** 제주 바다에서만: 해녀처럼 물질하기. 밤엔 물질하지 않아요 */
  private haenyeoCard() {
    if (TIME.id === 'night') {
      return `<button class="mode-card" disabled><b>🤿 물질</b><span>해녀는 밤엔 쉬어요 · 낮이나 노을에</span></button>`;
    }
    return `<button class="mode-card ${save.lastMode === 'haenyeo' ? 'last' : ''}" data-go="start" data-id="haenyeo"><b>🤿 물질</b><span>해녀처럼 성게·소라를 따고, 올라와 숨비소리</span></button>`;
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
    const tabs = SEAS.map((s) => {
      const list = FISH.filter((f) => livesIn(f, s.id));
      const met = list.filter((f) => save.fish.includes(f.id)).length;
      return `<button class="${s.id === this.dexSea ? 'on' : ''}" data-go="dex-sea" data-id="${s.id}">${s.icon} ${esc(s.name)} <em>${met}/${list.length}</em></button>`;
    }).join('');
    const cells = FISH.filter((f) => livesIn(f, this.dexSea)).map((sp) => {
      const known = save.fish.includes(sp.id);
      const on = this.picked === sp.id ? ' on' : '';
      const moon = save.night.includes(sp.id) ? '<em class="moon" title="밤에 만남">🌙</em>' : sp.night === 'only' && !known ? '<em class="moon hint" title="밤에만 나와요">🌙</em>' : '';
      // 지금 철이 아닌 계절 친구: 오는 계절 표시
      const comes = seasonCount(sp, SEASON) <= 0 ? SEASONS.filter((x) => seasonCount(sp, x) >= 1) : [];
      const season = comes.length ? `<em class="season-mark" title="${comes.map((x) => x.name).join('·')}에 와요">${comes[0].icon}</em>` : '';
      return `<button class="fish-cell${known ? '' : ' unknown'}${on}" data-go="fish" data-id="${sp.id}">
        ${moon}${season}${fishIcon(sp, known)}<span>${known ? esc(sp.name) : '?'}</span>
      </button>`;
    }).join('');
    // 드문 친구: 운이 좋으면 지나가는 큰 손님들
    const rareList = RARE.filter((d) => d.seas.includes(this.dexSea));
    const rareMet = RARE.filter((d) => save.rare?.[d.id]).length;
    const rareCells = rareList
      .map((d) => {
        const known = !!save.rare?.[d.id];
        const on = this.picked === `rare:${d.id}` ? ' on' : '';
        return `<button class="fish-cell rare-cell${known ? '' : ' unknown'}${on}" data-go="fish" data-id="rare:${d.id}">
          <i class="rare-icon" aria-hidden="true">${d.icon}</i><span>${known ? esc(d.name) : '?'}</span>
        </button>`;
      })
      .join('');
    const rarePick = this.picked?.startsWith('rare:') ? RARE.find((d) => `rare:${d.id}` === this.picked) : null;
    const sp = this.picked ? fishById(this.picked) : null;
    // 만나는 철 (계절 친구만)
    const hint = sp ? seasonHint(sp) : null;
    const seasonLine = sp && hint ? `<p class="season-line">📅 ${esc(hint)}${seasonCount(sp, SEASON) <= 0 ? ` · 지금(${SEASON.name})은 철이 아니에요` : ''}</p>` : '';
    let detail = `<p class="dex-tip">물고기를 눌러 보세요. 물속에서 가만히 바라보면 도감에 담겨요.</p>`;
    if (rarePick && save.rare?.[rarePick.id]) {
      const rule = ruleById(rarePick.rule);
      detail = `<div class="dex-detail">
        <p class="ttl">${rarePick.icon} ${esc(rarePick.name)} <i>${esc(rarePick.scientific)}</i></p>
        <p class="meta">${esc(rarePick.where)} · 처음 만난 날 ${save.rare[rarePick.id]}</p>
        <p>${esc(rarePick.note)}</p>
        ${rule ? `<p class="rule-link">함께 배운 수칙 · ${esc(rule.title)}</p>` : ''}
      </div>`;
    } else if (rarePick) {
      detail = `<div class="dex-detail"><p class="ttl">아직 못 만난 드문 친구</p><p>${esc(rarePick.where)}. 물속에 오래 머물면 가끔 찾아와요. 바다가 건강할수록 더 자주 와요.</p></div>`;
    }
    else if (sp && save.fish.includes(sp.id)) {
      const rule = sp.rule ? ruleById(sp.rule) : null;
      detail = `<div class="dex-detail">
        <p class="ttl">${esc(sp.name)} <i>${esc(sp.scientific)}</i></p>
        <p class="meta">수심 ${sp.depth[0]}–${sp.depth[1]}m · 처음 만난 날 ${save.met[sp.id] ?? '-'}</p>
        <p>${esc(sp.note)}</p>
        ${seasonLine}
        ${save.night.includes(sp.id) && sp.nightNote ? `<p class="night-note">🌙 ${esc(sp.nightNote)}</p>` : save.night.includes(sp.id) ? '<p class="night-note">🌙 밤에도 만났어요.</p>' : ''}
        ${rule ? `<p class="rule-link">함께 배운 수칙 · ${esc(rule.title)}</p>` : ''}
      </div>`;
    } else if (sp && !rarePick) {
      detail = `<div class="dex-detail"><p class="ttl">아직 못 만난 친구</p><p>수심 ${sp.depth[0]}–${sp.depth[1]}m 어딘가에 살아요.${sp.night === 'only' ? ' 밤에만 나와요.' : sp.night === 'hide' ? ' 낮에 만나요.' : ''}</p>${seasonLine}</div>`;
    }
    return `${this.back(t('menu.dex'), `${save.fish.length} / ${FISH.length}`)}
      <div class="dex-tabs">${tabs}</div>
      <div class="fish-grid">${cells}</div>
      <p class="dex-sec">✨ 드문 친구 <em>${rareMet}/${RARE.length}</em></p>
      <div class="fish-grid">${rareCells}</div>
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

  /** 다이빙 일지: 최근 것이 위로 */
  /** 그래프 막대의 data-tip을 그래프 아래 한 줄에 */
  private showTip(target: HTMLElement) {
    const bar = target.closest?.<SVGElement>('[data-tip]');
    if (!bar) return;
    const box = bar.closest('.progress-chart');
    const tip = box?.querySelector<HTMLElement>('.chart-tip');
    if (!tip) return;
    tip.textContent = bar.dataset.tip ?? '';
    box!.querySelectorAll('.bar-hit.on').forEach((x) => x.classList.remove('on'));
    bar.classList.add('on');
  }

  private logbook() {
    const log = save.log;
    const marks = recordMarks(log);
    const body = log.length
      ? `<ol class="log-list">${log
          .map((e, i) => [e, i + 1] as const)
          .reverse()
          .map(([e, n]) => logCard(e, n, marks.get(e.at)))
          .join('')}</ol>`
      : '<p class="none">아직 일지가 비어 있어요. 프리다이빙 한 번, 펀다이빙이나 물질을 마치면 한 장씩 남아요.</p>';
    return `${this.back(t('menu.log'), `${log.length}장`)}${weekView()}${progressView(this.range)}${cardDays()}${badgeShelf()}${depthGraph()}<p class="sec-title">일지</p>${body}`;
  }
}

/** 지난 기간보다 늘었는지 한 줄로 (처음이거나 같으면 빈칸) */
function delta(cur: number, prev: number, unit: (v: number) => string, word: string) {
  if (!cur) return '';
  if (!prev) return `<em class="up">처음</em>`;
  const d = cur - prev;
  if (Math.abs(d) < 0.05) return `<em>${word}${word.endsWith('주') ? '와' : '과'} 같아요</em>`;
  return d > 0 ? `<em class="up" title="${word}보다 ${unit(d)} 더">▲ ${unit(d)}</em>` : `<em title="${word}보다 ${unit(-d)} 덜">▽ ${unit(-d)}</em>`;
}

/**
 * 막대 그래프 하나 (한 가지 값, 한 축).
 * down이면 위 수면에서 아래로 내려가는 막대(깊이), 아니면 바닥에서 올라가는 막대
 */
function barChart(list: Bucket[], value: (b: Bucket) => number, opt: { title: string; unit: (v: number) => string; step: number; min: number; down?: boolean; color: string; aria: string }) {
  const W = 300;
  const H = 132;
  const pad = { l: 30, r: 6, t: opt.down ? 16 : 14, b: opt.down ? 18 : 18 };
  const vals = list.map(value);
  const max = Math.max(opt.min, ...vals);
  const top = Math.ceil(max / opt.step) * opt.step;
  const pw = W - pad.l - pad.r;
  const ph = H - pad.t - pad.b;
  const slot = pw / list.length;
  const bw = Math.min(22, slot * 0.56);
  const scale = (v: number) => (v / top) * ph;
  const best = Math.max(...vals);
  const bestAt = vals.lastIndexOf(best);
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1e-6; v += opt.step) ticks.push(v);
  // 눈금: 깊이는 위가 0, 숨 참기는 아래가 0
  const ty = (v: number) => (opt.down ? pad.t + scale(v) : pad.t + ph - scale(v));
  const grid = ticks
    .map((v) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${ty(v).toFixed(1)}" y2="${ty(v).toFixed(1)}" class="${v === 0 ? 'base' : 'grid'}"/><text x="${pad.l - 4}" y="${(ty(v) + 3).toFixed(1)}" text-anchor="end">${opt.unit(v)}</text>`)
    .join('');
  const bars = list
    .map((b, i) => {
      const v = vals[i];
      const cx = pad.l + slot * (i + 0.5);
      const h = scale(v);
      const r = Math.min(4, h / 2, bw / 2);
      const x0 = cx - bw / 2;
      // 데이터 끝만 둥글게 (기준선 쪽은 각지게)
      const path = !v
        ? ''
        : opt.down
          ? `M${x0} ${pad.t} h${bw} v${(h - r).toFixed(1)} q0 ${r} ${-r} ${r} h${-(bw - 2 * r)} q${-r} 0 ${-r} ${-r} Z`
          : `M${x0} ${pad.t + ph} h${bw} v${-(h - r).toFixed(1)} q0 ${-r} ${-r} ${-r} h${-(bw - 2 * r)} q${-r} 0 ${-r} ${r} Z`;
      const tip = `${b.long} · ${v ? `${opt.title} ${opt.unit(v)}` : '프리다이빙 없음'} · 들어간 날 ${b.days}일 · 물속 ${b.minutes}분`;
      // 가장 높은 막대와 마지막 막대에만 숫자를 적어요
      const label = v && (i === bestAt || i === list.length - 1) ? `<text class="val" x="${cx.toFixed(1)}" y="${(opt.down ? pad.t + h + 11 : pad.t + ph - h - 4).toFixed(1)}" text-anchor="middle">${opt.unit(v)}</text>` : '';
      return `<g class="bar-hit" data-tip="${esc(tip)}" tabindex="0" role="img" aria-label="${esc(tip)}">
        <rect x="${(pad.l + slot * i).toFixed(1)}" y="${pad.t - 6}" width="${slot.toFixed(1)}" height="${ph + 12}" fill="transparent"/>
        ${path ? `<path d="${path}" fill="${opt.color}"/>` : `<circle cx="${cx.toFixed(1)}" cy="${(opt.down ? pad.t + 3 : pad.t + ph - 3).toFixed(1)}" r="1.6" class="empty"/>`}
        ${label}
        <text class="x" x="${cx.toFixed(1)}" y="${opt.down ? H - 4 : H - 4}" text-anchor="middle">${b.label}</text>
      </g>`;
    })
    .join('');
  return `<figure class="progress-chart">
      <figcaption>${opt.title}</figcaption>
      <svg viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(opt.aria)}">${grid}${bars}</svg>
      <p class="chart-tip" aria-live="polite">막대를 누르면 그 기간 기록을 보여 줘요</p>
    </figure>`;
}

/** 나의 숨 기록: 주별·달별 그래프, 이번 기간 숫자, 최고 기록 */
function progressView(range: Range) {
  if (!save.log.length) return '';
  const list = buckets(save.log, range);
  const cur = list[list.length - 1];
  const prev = list[list.length - 2];
  const word = range === 'week' ? '지난주' : '지난달';
  const m = (v: number) => `${v.toFixed(1)}m`;
  const s = (v: number) => (v >= 60 ? minSec(v) : `${Math.round(v)}초`);
  /** 그래프 눈금과 막대 숫자: 1:30처럼 */
  const clock = (v: number) => `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, '0')}`;
  const tabs = (['week', 'month'] as const)
    .map((r) => `<button class="${r === range ? 'on' : ''}" data-go="range" data-id="${r}" aria-pressed="${r === range}">${r === 'week' ? '주별' : '달별'}</button>`)
    .join('');
  const anyFree = list.some((b) => b.depth > 0);
  const charts = anyFree
    ? `${barChart(list, (b) => b.depth, { title: '가장 깊이 간 곳', unit: (v) => `${+v.toFixed(1)}m`, step: 5, min: 5, down: true, color: '#1a7fa3', aria: `${range === 'week' ? '최근 8주' : '최근 6달'} 프리다이빙 가장 깊이 간 곳` })}
       ${barChart(list, (b) => b.hold, { title: '가장 오래 숨 참기', unit: clock, step: 30, min: 30, color: '#3a9d7a', aria: `${range === 'week' ? '최근 8주' : '최근 6달'} 프리다이빙 가장 오래 숨 참기` })}`
    : '<p class="week-note">프리다이빙을 하면 깊이와 숨 참기 그래프가 생겨요.</p>';
  const table = `<details class="progress-table"><summary>표로 보기</summary><table>
      <thead><tr><th>기간</th><th>가장 깊이</th><th>숨 참기</th><th>들어간 날</th><th>물속</th></tr></thead>
      <tbody>${[...list].reverse().map((b) => `<tr><td>${b.long}</td><td>${b.depth ? m(b.depth) : '–'}</td><td>${b.hold ? s(b.hold) : '–'}</td><td>${b.days}일</td><td>${b.minutes}분</td></tr>`).join('')}</tbody>
    </table></details>`;
  const best = bests(save.log);
  const raised = recordMarks(save.log).size;
  const bestList = best.length
    ? `<ul class="best-list">${best.map((b) => `<li><i aria-hidden="true">${b.icon}</i><span>${esc(b.title)}<em>${esc(b.note)}</em></span><b>${esc(b.value)}</b></li>`).join('')}</ul>`
    : '';
  return `<p class="sec-title">나의 숨 기록 <em>${range === 'week' ? '최근 8주' : '최근 6달'}</em></p>
    <section class="progress">
      <div class="range-tabs" role="group" aria-label="기간">${tabs}</div>
      <p class="tiles-when">${range === 'week' ? '이번 주' : '이번 달'} <em>▲▽ ${word}${range === 'week' ? '와' : '과'} 견주어</em></p>
      <div class="progress-tiles">
        <div><b>${cur.depth ? m(cur.depth) : '–'}</b><span>가장 깊이</span>${delta(cur.depth, prev.depth, m, word)}</div>
        <div><b>${cur.hold ? s(cur.hold) : '–'}</b><span>숨 참기</span>${delta(cur.hold, prev.hold, s, word)}</div>
        <div><b>${cur.minutes}<small>분</small></b><span>물속 시간</span>${delta(cur.minutes, prev.minutes, (v) => `${Math.round(v)}분`, word)}</div>
      </div>
      ${charts}
      ${table}
    </section>
    ${best.length ? `<p class="sec-title">나의 최고 기록 <em>일지 ${save.log.length}장에서${raised ? ` · 기록을 ${raised}번 넘었어요` : ''}</em></p>${bestList}` : ''}`;
}

/** 지난 카드: 들어간 날마다 그날의 카드 (최근 것부터 12일) */
function cardDays() {
  const days = [...new Set(save.log.map((e) => dayKey(new Date(e.at))))].reverse().slice(0, 12);
  if (!days.length) return '';
  const names = '일월화수목금토';
  const now = dayKey(new Date());
  const chips = days
    .map((key) => {
      const d = new Date(`${key}T12:00:00`);
      const list = save.log.filter((e) => dayKey(new Date(e.at)) === key);
      const deep = Math.max(...list.map((e) => e.depth));
      const rare = list.some((e) => e.rare?.length);
      return `<button class="card-day" data-go="card" data-id="${key}">
        <b>${key === now ? '오늘' : `${d.getMonth() + 1}/${d.getDate()} ${names[d.getDay()]}`}${rare ? ' ✨' : ''}</b>
        <span>${list.length}장 · ${deep.toFixed(1)}m</span>
      </button>`;
    })
    .join('');
  return `<p class="sec-title">오늘의 카드 <em>날짜를 누르면 그날 카드</em></p><div class="card-days">${chips}</div>`;
}

/** 이번 주 바다: 최근 7일 중 들어간 날, 이어서 들어간 날, 새 친구, 가장 깊이 간 곳 */
function weekView() {
  if (!save.log.length) return '';
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i);
    return { d, key: dayKey(d) };
  });
  const from = days[0].d.getTime();
  const week = save.log.filter((e) => e.at >= from);
  const dived = new Set(save.log.map((e) => dayKey(new Date(e.at))));
  // 이어서 들어간 날: 오늘부터 (오늘 아직이면 어제부터) 거꾸로 세요
  let streak = 0;
  const todayIn = dived.has(dayKey(now));
  for (let i = todayIn ? 0 : 1; ; i++) {
    if (!dived.has(dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)))) break;
    streak++;
  }
  const streakNote =
    streak >= 2
      ? todayIn
        ? `🌊 ${streak}일째 이어서 바다에 왔어요`
        : `🌊 어제까지 ${streak}일 이어서 왔어요 · 오늘도 오면 ${streak + 1}일`
      : todayIn
        ? '🌊 오늘도 바다에 왔어요'
        : '🌙 쉬어 가는 날도 바다는 기다려요';
  const names = ['일', '월', '화', '수', '목', '금', '토'];
  const strip = days
    .map(({ d, key }) => {
      const n = week.filter((e) => dayKey(new Date(e.at)) === key).length;
      const isToday = key === dayKey(now);
      return `<li class="${n ? 'in' : ''} ${isToday ? 'today' : ''}" title="${d.getMonth() + 1}월 ${d.getDate()}일 · ${n ? `${n}장` : '쉼'}"><span>${isToday ? '오늘' : names[d.getDay()]}</span><i>${n ? '●' : ''}</i></li>`;
    })
    .join('');
  const daysIn = days.filter(({ key }) => dived.has(key)).length;
  const friends = [...new Set(week.flatMap((e) => e.fish))];
  const deepest = week.reduce((m, e) => Math.max(m, e.depth), 0);
  const minutes = Math.round(week.reduce((t, e) => t + e.sec, 0) / 60);
  const friendNames = friends
    .map((id) => FISH.find((f) => f.id === id)?.name)
    .filter(Boolean)
    .slice(0, 4)
    .join(', ');
  return `<p class="sec-title">이번 주 바다 <em>최근 7일</em></p>
    <section class="week">
      <ol class="week-strip">${strip}</ol>
      <p class="week-streak">${streakNote}</p>
      <div class="log-stats">
        <div><b>${daysIn}<small>/7</small></b><span>들어간 날</span></div>
        <div><b>${week.length}</b><span>일지</span></div>
        <div><b>${deepest.toFixed(1)}<small>m</small></b><span>가장 깊이</span></div>
        <div><b>${friends.length}</b><span>새 친구</span></div>
      </div>
      ${
        week.length
          ? `<p class="week-note">${minutes ? `바다에 ${minutes}분 머물렀어요.` : ''}${friends.length ? ` 새로 만난 친구: ${esc(friendNames)}${friends.length > 4 ? ` 외 ${friends.length - 4}` : ''}` : ''}</p>`
          : '<p class="week-note">이번 주엔 아직 들어가지 않았어요.</p>'
      }
    </section>`;
}

/** 배지 모음: 얻은 건 색으로, 아직인 건 흐리게 (누르면 얻는 법) */
function badgeShelf() {
  const n = BADGES.filter((b) => save.badges[b.id]).length;
  const items = BADGES.map((b) => {
    const at = save.badges[b.id];
    const tip = at ? `${b.title} · ${at.slice(5).replace('-', '월 ')}일에 얻었어요` : `${b.title} · ${b.how}`;
    return `<li class="badge ${at ? 'got' : 'locked'}" title="${esc(tip)}"><span class="ic">${b.icon}</span><b>${esc(b.title)}</b><em>${esc(b.how)}</em></li>`;
  }).join('');
  return `<p class="sec-title">배지 <em>${n} / ${BADGES.length}</em></p><ul class="badges">${items}</ul>`;
}

/** 프리다이빙 깊이 그래프: 아래로 갈수록 깊어요 (최근 20번) */
function depthGraph() {
  const dives = save.log.filter((e) => e.mode === 'free').slice(-20);
  if (dives.length < 2) return '';
  const W = 300;
  const H = 120;
  const pad = { l: 28, r: 10, t: 12, b: 14 };
  const max = Math.max(10, ...dives.map((e) => e.depth));
  const x = (i: number) => pad.l + (i / (dives.length - 1)) * (W - pad.l - pad.r);
  const y = (d: number) => pad.t + (d / max) * (H - pad.t - pad.b);
  const pts = dives.map((e, i) => `${x(i).toFixed(1)},${y(e.depth).toFixed(1)}`);
  const best = Math.max(...dives.map((e) => e.depth));
  const ticks = [0, 5, 10, 15, 20].filter((d) => d <= max + 0.01);
  const color = { clean: '#2ec4b6', late: '#f4a300', blackout: '#e05a47' };
  return `
    <p class="sec-title">프리다이빙 깊이 <em>최근 ${dives.length}번 · 최고 ${best.toFixed(1)}m</em></p>
    <svg class="depth-graph" viewBox="0 0 ${W} ${H}" role="img" aria-label="최근 프리다이빙 깊이 그래프">
      <rect x="${pad.l}" y="${pad.t}" width="${W - pad.l - pad.r}" height="${H - pad.t - pad.b}" rx="6" fill="url(#sea)"/>
      <defs><linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d8f3f5"/><stop offset="1" stop-color="#8fd0da"/></linearGradient></defs>
      ${ticks.map((d) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(d)}" y2="${y(d)}" stroke="#ffffff" stroke-dasharray="${d === 10 || d === 20 ? '4 3' : '0'}" stroke-width="${d === 10 || d === 20 ? 1.2 : 0.8}"/><text x="${pad.l - 4}" y="${y(d) + 3.5}" text-anchor="end">${d}m</text>`).join('')}
      <polyline points="${pts.join(' ')}" fill="none" stroke="#1b4d5c" stroke-width="1.6" stroke-linejoin="round"/>
      ${dives.map((e, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(e.depth).toFixed(1)}" r="3.4" fill="${color[e.result ?? 'clean']}" stroke="#fff" stroke-width="1.2"><title>${e.depth.toFixed(1)}m · ${mmss(e.sec)}</title></circle>`).join('')}
    </svg>
    <p class="graph-key"><i style="background:${color.clean}"></i>깔끔하게 <i style="background:${color.late}"></i>호흡 늦음 <i style="background:${color.blackout}"></i>구조됨</p>`;
}

const MODE_NAME: Record<LogEntry['mode'], string> = { free: '프리다이빙', fun: '펀다이빙', haenyeo: '물질', buddy: '버디 되기', float: '그냥 떠 있기' };
const MODE_ICON: Record<LogEntry['mode'], string> = { free: '🫧', fun: '🐠', haenyeo: '🤿', buddy: '🤝', float: '☁️' };
const RESULT_NOTE = { clean: '잘 다녀왔어요', late: '수면 호흡이 조금 늦었어요', blackout: '해솔이 구해 줬어요' };

/** 일지 한 장 */
function logCard(e: LogEntry, no: number, mark?: { depth?: boolean; hold?: boolean }) {
  const d = new Date(e.at);
  const h = d.getHours();
  const when = `${d.getMonth() + 1}월 ${d.getDate()}일 ${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
  const sea = SEAS.find((s) => s.id === e.sea);
  const tod = TIMES.find((x) => x.id === e.time);
  const wx = WEATHERS.find((x) => x.id === e.weather);
  const chips = (ids: string[]) =>
    ids
      .map((id) => fishById(id))
      .filter((sp) => !!sp)
      .map((sp) => `<span class="chip">${fishIcon(sp!, true)}${esc(sp!.name)}</span>`)
      .join('');
  const net = Object.entries(e.net ?? {}).filter(([, n]) => n > 0);
  const lines: string[] = [];
  if (e.result) lines.push(`<p class="log-note ${e.result}">${RESULT_NOTE[e.result]}</p>`);
  if (net.length) lines.push(`<p class="sec">망사리</p><div class="chips">${net.map(([id, n]) => `<span class="chip">${fishById(id) ? fishIcon(fishById(id)!, true) : ''}${esc(fishById(id)?.name ?? id)} <b>${n}</b></span>`).join('')}</div>`);
  if (e.fish.length) lines.push(`<p class="sec">처음 만난 친구</p><div class="chips">${chips(e.fish)}</div>`);
  if (e.rules.length)
    lines.push(`<p class="sec">배운 수칙</p><ul class="log-rules">${e.rules.map((id) => `<li>${esc(ruleById(id)?.title ?? id)}</li>`).join('')}</ul>`);
  return `
    <li class="log-card ${e.mode}">
      <header>
        <span class="log-no">#${no}</span>
        <b>${MODE_ICON[e.mode]} ${MODE_NAME[e.mode]}${e.mode === 'free' && (e.level ?? 1) >= 2 ? ` Lv.${e.level}` : ''}</b>
        <time>${when}</time>
      </header>
      ${mark ? `<p class="log-record">🏅 ${[mark.depth ? '가장 깊이' : '', mark.hold ? '숨 참기' : ''].filter(Boolean).join(' · ')} 새 기록</p>` : ''}
      <p class="log-where">${sea ? `${sea.icon} ${esc(sea.name)}` : ''}${tod ? ` · ${tod.icon} ${esc(tod.name)}` : ''}${wx && wx.id !== 'clear' ? ` · ${wx.icon} ${esc(wx.name)}` : ''}${e.wreck ? ' · 🚢 난파선' : ''}${e.kelp ? ' · 🌿 켈프 숲' : ''}${e.litter ? ` · 🧤 쓰레기 ${e.litter}개` : ''}${e.freed ? ' · 🐢 거북 구조' : ''}${(e.rare ?? []).map((id) => RARE.find((d) => d.id === id)).filter(Boolean).map((d) => ` · ${d!.icon} ${esc(d!.name)}`).join('')}</p>
      <div class="log-stats">
        ${
          e.mode === 'float'
            ? `<div><b>${Math.round((e.float?.calm ?? 0) * 100)}<small>%</small></b><span>숨 맞춘 정도</span></div>`
            : `<div${mark?.depth ? ' class="rec"' : ''}><b>${e.depth.toFixed(1)}<small>m</small></b><span>가장 깊이</span></div>`
        }
        <div${mark?.hold ? ' class="rec"' : ''}><b>${mmss(e.sec)}</b><span>${{ free: '숨 참은 시간', fun: '논 시간', haenyeo: '물질한 시간', buddy: '해솔이 다녀온 시간', float: '떠 있은 시간' }[e.mode]}</span></div>
        ${e.mode === 'haenyeo' ? `<div><b>${e.dives ?? 0}</b><span>들어간 횟수</span></div>` : ''}
      </div>
      ${lines.join('')}
    </li>`;
}

/** 물질을 마치고 보여주는 "오늘 망사리" */
export function haenyeoSummaryView(s: HaenyeoSummary) {
  const items = Object.entries(s.net).filter(([, n]) => n > 0);
  const total = items.reduce((t, [, n]) => t + n, 0);
  const chips = items.length
    ? `<div class="chips">${items
        .map(([id, n]) => {
          const sp = fishById(id)!;
          return `<span class="chip">${fishIcon(sp, true)}${esc(sp.name)} <b>${n}</b></span>`;
        })
        .join('')}</div>`
    : '<p class="none">오늘은 빈 망사리예요. 바위 꼭대기를 가까이에서 바라보면 성게와 소라가 보여요.</p>';
  const all = Object.entries(save.catch)
    .map(([id, n]) => `${esc(fishById(id)?.name ?? id)} ${n}`)
    .join(' · ');
  const fish = s.fish.length
    ? `<p class="sec">새 친구</p><div class="chips">${s.fish
        .map((id) => fishById(id)!)
        .map((sp) => `<span class="chip">${fishIcon(sp, true)}${esc(sp.name)}</span>`)
        .join('')}</div>`
    : '';
  return {
    kicker: '물질 · 오늘 망사리',
    title: total ? `망사리에 ${total}개를 담았어요` : '바다에 잘 다녀왔어요',
    html: `
      <div class="stats">
        <div><b>${mmss(s.time)}</b><span>물질한 시간</span></div>
        <div><b>${s.dives}</b><span>들어간 횟수</span></div>
        <div><b>${save.mulgilDays}</b><span>물질한 날</span></div>
      </div>
      <p class="sec">오늘 망사리</p>${chips}
      ${fish}
      <p class="samchon">🧓 삼촌 · "오늘 고생했어. 바당(바다)이 내어 준 만큼만 가져가는 거라."</p>
      ${all ? `<p class="none">지금까지 딴 것: ${all}</p>` : ''}
      <p class="none">제주 해녀들은 나이 든 해녀를 위해 얕고 따기 쉬운 바다를 남겨 둬요. '할망바당'이라고 불러요.</p>`,
  };
}

/** 펀다이빙을 끝내고 보여주는 "오늘 만난 친구" */
export function funSummaryView(s: FunSummary) {
  const fish = s.fish.length
    ? `<div class="chips">${s.fish
        .map((id) => fishById(id)!)
        .map((sp) => `<span class="chip">${fishIcon(sp, true)}${esc(sp.name)}</span>`)
        .join('')}</div>`
    : '<p class="none">새 친구는 없었어요. 가만히 떠 있으면 물고기가 먼저 다가와요.</p>';
  return {
    kicker: '펀다이빙 · 오늘 만난 친구',
    title: s.fish.length
      ? `새 친구 ${s.fish.length}마리를 만났어요`
      : s.freed
        ? '거북을 풀어 줬어요'
        : s.litter
          ? `바다 쓰레기 ${s.litter}개를 가져 나왔어요`
          : '즐겁게 놀았어요',
    html: `
      <div class="stats">
        <div><b>${mmss(s.time)}</b><span>논 시간</span></div>
        <div><b>${save.fish.length}<small>/${FISH.length}</small></b><span>도감</span></div>
        ${s.litter || s.freed ? `<div><b>${s.litter}<small>개</small></b><span>주운 쓰레기</span></div>` : ''}
      </div>
      ${s.freed ? '<p class="care-note">🐢 낚싯줄에 걸린 거북을 풀어 줬어요</p>' : ''}
      <p class="sec">새 친구</p>${fish}`,
  };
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
  // 새 기록은 깔끔하게 올라왔을 때만 축하해요 (무리해서 넘은 기록은 축하하지 않아요)
  const depthBest = s.best && s.result === 'clean';
  const recLines = [
    depthBest ? `🫧 가장 깊이 <b>${s.maxDepth.toFixed(1)}m</b>` : '',
    s.holdBest ? `⏱️ 숨 참기 <b>${mmss(s.prevHold)} → ${mmss(s.diveTime)}</b> (+${Math.round(s.diveTime - s.prevHold)}초)` : '',
  ].filter(Boolean);
  const records = recLines.length
    ? `<div class="record-note"><p class="ttl">🏅 나의 새 기록</p>${recLines.map((l) => `<p>${l}</p>`).join('')}<p class="sub">애써 버틴 게 아니라 편하게 닿은 기록이에요. 일지의 나의 숨 기록에 남았어요.</p></div>`
    : s.best && s.result !== 'clean'
      ? '<p class="record-note soft">가장 깊이 갔지만, 올라오는 숨이 힘들었어요. 기록은 편하게 올라온 날 다시 세요.</p>'
      : '';
  return {
    kicker: `오늘 본 바다 · ${s.number}번째 다이빙`,
    title,
    html: `
      <div class="stats">
        <div><b>${s.maxDepth.toFixed(1)}<small>m</small></b><span>최대 수심${depthBest ? ' <em class="best">새 기록</em>' : ''}</span></div>
        <div><b>${mmss(s.diveTime)}</b><span>잠수 시간${s.holdBest ? ' <em class="best">새 기록</em>' : ''}</span></div>
        <div><b>${save.fish.length}<small>/${FISH.length}</small></b><span>도감</span></div>
      </div>
      ${records}
      <p class="sec">새 친구</p>${fish}
      <p class="sec">새로 배운 수칙</p>${rules}
      ${s.number === 3 && save.guide ? '<p class="tip">이제 조금 익숙해졌다면, 첫 화면(Esc)에서 안내 자막을 끌 수 있어요.</p>' : ''}`,
  };
}
