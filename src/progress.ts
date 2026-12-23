import { FISH, SEAS } from './data';
import { dayKey, type LogEntry } from './save';

/**
 * 나의 숨 기록: 일지를 주·달로 묶어 얼마나 깊이, 얼마나 오래 숨을 참았는지 모아요.
 * 일지는 최근 300장만 남아서, 아주 오래된 기록은 빠질 수 있어요
 */
export type Range = 'week' | 'month';

export interface Bucket {
  /** 그래프 아래 글자 (예: 12/21, 12월) */
  label: string;
  /** 풀어 쓴 기간 (예: 12월 21일~27일) */
  long: string;
  from: number;
  to: number;
  /** 프리다이빙 가장 깊이 (m), 가장 오래 숨 참기 (초). 없으면 0 */
  depth: number;
  hold: number;
  /** 모든 다이빙 물속 시간 합 (분) */
  minutes: number;
  /** 들어간 날, 일지 수 */
  days: number;
  dives: number;
}

const DAY = 86400000;

/** 그 날이 든 주의 월요일 0시 */
function monday(d: Date) {
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return m;
}

/** 최근 n주(월요일부터) 또는 n달. 오래된 것부터 */
export function buckets(log: LogEntry[], range: Range, now = new Date(), n = range === 'week' ? 8 : 6): Bucket[] {
  const out: Bucket[] = [];
  for (let k = n - 1; k >= 0; k--) {
    let from: Date;
    let to: Date;
    let label: string;
    let long: string;
    if (range === 'week') {
      from = monday(now);
      from.setDate(from.getDate() - k * 7);
      to = new Date(from.getTime());
      to.setDate(to.getDate() + 7);
      const last = new Date(to.getTime() - DAY);
      label = `${from.getMonth() + 1}/${from.getDate()}`;
      long = `${from.getMonth() + 1}월 ${from.getDate()}일~${last.getMonth() !== from.getMonth() ? `${last.getMonth() + 1}월 ` : ''}${last.getDate()}일`;
    } else {
      from = new Date(now.getFullYear(), now.getMonth() - k, 1);
      to = new Date(now.getFullYear(), now.getMonth() - k + 1, 1);
      label = `${from.getMonth() + 1}월`;
      long = `${from.getFullYear()}년 ${from.getMonth() + 1}월`;
    }
    const list = log.filter((e) => e.at >= from.getTime() && e.at < to.getTime());
    const free = list.filter((e) => e.mode === 'free');
    out.push({
      label,
      long,
      from: from.getTime(),
      to: to.getTime(),
      depth: free.reduce((m, e) => Math.max(m, e.depth), 0),
      hold: free.reduce((m, e) => Math.max(m, e.sec), 0),
      minutes: Math.round(list.reduce((t, e) => t + e.sec, 0) / 60),
      days: new Set(list.map((e) => dayKey(new Date(e.at)))).size,
      dives: list.length,
    });
  }
  return out;
}

/** 가장 길게 이어서 바다에 온 날 수 */
export function longestStreak(log: LogEntry[]) {
  const days = [...new Set(log.map((e) => dayKey(new Date(e.at))))].sort();
  let best = 0;
  let run = 0;
  let prev = 0;
  for (const k of days) {
    const t = new Date(`${k}T12:00:00`).getTime();
    run = prev && Math.round((t - prev) / DAY) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  return best;
}

export interface Best {
  id: string;
  icon: string;
  title: string;
  value: string;
  /** 언제, 어디서 (없으면 빈칸) */
  note: string;
}

const when = (e: LogEntry) => {
  const d = new Date(e.at);
  const sea = SEAS.find((s) => s.id === e.sea);
  return `${d.getMonth() + 1}월 ${d.getDate()}일${sea ? ` · ${sea.name}` : ''}`;
};
export const minSec = (sec: number) => `${Math.floor(sec / 60)}분 ${String(Math.round(sec % 60)).padStart(2, '0')}초`;

/** 나의 최고 기록. 아직 없는 건 빼요 */
export function bests(log: LogEntry[]): Best[] {
  const out: Best[] = [];
  const top = (list: LogEntry[], f: (e: LogEntry) => number) => list.reduce<LogEntry | null>((b, e) => (!b || f(e) > f(b) ? e : b), null);
  const free = log.filter((e) => e.mode === 'free');
  const deep = top(free, (e) => e.depth);
  if (deep) out.push({ id: 'depth', icon: '🫧', title: '가장 깊이', value: `${deep.depth.toFixed(1)}m`, note: when(deep) });
  const hold = top(free, (e) => e.sec);
  if (hold) out.push({ id: 'hold', icon: '⏱️', title: '가장 오래 숨 참기', value: minSec(hold.sec), note: when(hold) });
  const clean = free.filter((e) => (e.result ?? 'clean') === 'clean').length;
  if (free.length) out.push({ id: 'clean', icon: '🌿', title: '깔끔하게 올라온 다이빙', value: `${clean}번`, note: `프리다이빙 ${free.length}번 중` });
  const fun = top(log.filter((e) => e.mode === 'fun'), (e) => e.sec);
  if (fun) out.push({ id: 'fun', icon: '🐠', title: '가장 오래 구경한 펀다이빙', value: minSec(fun.sec), note: when(fun) });
  // 하루에 가장 많이 들어간 날
  const perDay = new Map<string, LogEntry[]>();
  for (const e of log) {
    const k = dayKey(new Date(e.at));
    perDay.set(k, [...(perDay.get(k) ?? []), e]);
  }
  const busy = [...perDay.values()].reduce<LogEntry[] | null>((b, l) => (!b || l.length > b.length ? l : b), null);
  if (busy && busy.length > 1) out.push({ id: 'busy', icon: '📒', title: '하루에 가장 많이', value: `${busy.length}장`, note: when(busy[0]) });
  const streak = longestStreak(log);
  if (streak > 1) out.push({ id: 'streak', icon: '🌊', title: '가장 길게 이어서', value: `${streak}일`, note: '바다에 온 날' });
  // 한 번에 가장 많은 새 친구
  const friends = top(log, (e) => e.fish.length);
  if (friends && friends.fish.length > 1) {
    const names = friends.fish.map((id) => FISH.find((f) => f.id === id)?.name).filter(Boolean).slice(0, 2).join(', ');
    out.push({ id: 'friends', icon: '🐟', title: '한 번에 만난 새 친구', value: `${friends.fish.length}종`, note: `${when(friends)}${names ? ` · ${names}` : ''}` });
  }
  return out;
}

/**
 * 기록을 넘은 다이빙 (일지의 at → 넘은 것).
 * 그 전의 모든 프리다이빙을 넘어야 기록이에요. 첫 프리다이빙은 빼고,
 * 깔끔하게 올라왔을 때만 표시해요 (무리해서 넘은 기록은 축하하지 않아요)
 */
export function recordMarks(log: LogEntry[]) {
  const marks = new Map<number, { depth?: boolean; hold?: boolean }>();
  let depth = 0;
  let hold = 0;
  for (const e of log) {
    if (e.mode !== 'free') continue;
    if ((e.result ?? 'clean') === 'clean') {
      const m: { depth?: boolean; hold?: boolean } = {};
      if (depth && e.depth > depth + 0.05) m.depth = true;
      if (hold && e.sec > hold + 1) m.hold = true;
      if (m.depth || m.hold) marks.set(e.at, m);
    }
    depth = Math.max(depth, e.depth);
    hold = Math.max(hold, e.sec);
  }
  return marks;
}

/** 프리다이빙 중 가장 오래 숨 참은 시간 (초) */
export const bestHold = (log: LogEntry[]) => log.reduce((m, e) => (e.mode === 'free' ? Math.max(m, e.sec) : m), 0);

/** 이번 달과 지난달의 가장 깊이·숨 참기 차이. 둘 다 프리다이빙을 했을 때만 */
export function monthGain(log: LogEntry[], now = new Date()) {
  const [prev, cur] = buckets(log, 'month', now, 2);
  return {
    depth: prev.depth && cur.depth ? cur.depth - prev.depth : 0,
    hold: prev.hold && cur.hold ? cur.hold - prev.hold : 0,
    month: cur.label,
  };
}
