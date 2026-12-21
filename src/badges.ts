import { BADGES, FISH, RULES, type Badge } from './data';
import { persist, save, today, type SaveData } from './save';
import { PLOTS, seaHealth } from './health';
import { RARE } from './sea/rare';

/** 켈프 숲에 사는 친구들 */
const KELP_FRIENDS = ['garibaldi', 'bollak', 'sheephead', 'giantoctopus', 'seaotter'];

/** 배지마다 얻는 조건 (저장된 기록만 보고 정해요) */
const WHEN: Record<string, (s: SaveData) => boolean> = {
  'first-dive': (s) => s.log.length > 0,
  'depth-5': (s) => s.log.some((e) => e.depth >= 5),
  // 바닥 판은 10m. 바닥에 닿으면 눈높이가 조금 위라 9.5m부터 쳐 줘요
  'depth-10': (s) => s.log.some((e) => e.mode === 'free' && e.depth >= 9.5),
  freefall: (s) => s.rules.includes('freefall'),
  'depth-20': (s) => s.log.some((e) => e.mode === 'free' && e.level === 2 && e.depth >= 19.5),
  'depth-30': (s) => s.log.some((e) => e.mode === 'free' && e.level === 3 && e.depth >= 29.5),
  'kelp-friends': (s) => KELP_FRIENDS.filter((id) => s.fish.includes(id)).length >= 3,
  'big-blue': (s) => ['manta', 'trevally', 'bangeo'].some((id) => s.fish.includes(id)),
  wreck: (s) => s.log.some((e) => e.wreck),
  'clean-sea': (s) => (s.cleaned ?? 0) >= 20,
  'turtle-free': (s) => s.log.some((e) => e.freed),
  humpback: (s) => !!s.rare?.humpback,
  'rare-all': (s) => RARE.every((d) => !!s.rare?.[d.id]),
  'coral-garden': (s) => (s.corals ?? []).length >= PLOTS,
  'reef-alive': (s) => seaHealth(s).level >= 3,
  'good-buddy': (s) => s.log.some((e) => !!e.buddy && e.buddy.watched >= 0.95 && e.buddy.met && (e.buddy.judge === 'ok' || e.buddy.judge === 'helped')),
  'photo-10': (s) => (s.photoOf ?? []).filter((k) => k !== 'buddy' && k !== 'wreck').length >= 10,
  'still-water': (s) => s.log.some((e) => e.mode === 'float' && e.sec >= 180 && (e.float?.calm ?? 0) >= 0.7),
  'clean-5': (s) => s.log.filter((e) => e.result === 'clean').length >= 5,
  'fun-first': (s) => s.log.some((e) => e.mode === 'fun'),
  'haenyeo-first': (s) => s.log.some((e) => e.mode === 'haenyeo'),
  'catch-10': (s) => Object.values(s.catch).reduce((t, n) => t + n, 0) >= 10,
  sunset: (s) => s.log.some((e) => e.time === 'sunset'),
  night: (s) => s.log.some((e) => e.time === 'night'),
  'two-seas': (s) => new Set(s.log.map((e) => e.sea)).size >= 2,
  'wise-call': (s) => s.rules.includes('read-the-sea'),
  'days-3': (s) => new Set(s.log.map((e) => new Date(e.at).toDateString())).size >= 3,
  'dex-half': (s) => s.fish.length >= Math.ceil(FISH.length / 2),
  'dex-all': (s) => s.fish.length >= FISH.length,
  'rules-all': (s) => s.rules.length >= RULES.length,
};

/** 새로 얻은 배지를 저장하고 돌려줘요 */
export function checkBadges(): Badge[] {
  const got = BADGES.filter((b) => !save.badges[b.id] && WHEN[b.id]?.(save));
  if (!got.length) return got;
  for (const b of got) save.badges[b.id] = today();
  persist();
  return got;
}

export type LevelN = 1 | 2 | 3;

/** 레벨이 열렸는지. Lv.2는 10m 바닥에, Lv.3은 20m 블루홀 플레이트에 닿으면 열려요 */
export function levelOpen(level: LevelN) {
  if (level === 1) return true;
  const need = level === 2 ? 'depth-10' : 'depth-20';
  return !!save.badges[need] || WHEN[need](save);
}

/** 지금 고른 레벨 (아직 안 열렸으면 열린 것 중 가장 높은 레벨) */
export function pickedLevel(): LevelN {
  for (let n = save.level ?? 1; n > 1; n--) if (levelOpen(n as LevelN)) return n as LevelN;
  return 1;
}
