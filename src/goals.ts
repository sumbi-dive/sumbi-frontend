import { FISH, SEAS } from './data';
import { levelOpen } from './badges';
import { PLOTS } from './health';
import { dayKey, persist, save, today, type LogEntry, type SaveData } from './save';

/**
 * 오늘의 작은 목표: 날마다 셋이 바뀌어요.
 * 해 볼 게 많아져서, 바다·시간·모드를 하나씩 자연스럽게 안내해요.
 * 오늘 남긴 일지만 보고 해냈는지 정해요 (일지에 남는 다이빙을 마쳐야 해요)
 */
export interface Goal {
  id: string;
  icon: string;
  title: string;
  /** 어떻게 하면 되는지 한 줄 */
  how: string;
  /** 같은 갈래는 하루에 하나만 골라요 */
  kind: 'depth' | 'sea' | 'mode' | 'skill' | 'meet' | 'photo' | 'care';
  /** 오늘 목표로 낼 수 있는지 (열린 모드, 남은 친구) */
  can?: (s: SaveData) => boolean;
  /** 오늘 일지로 해냈는지 */
  done: (t: LogEntry[]) => boolean;
}

const free = (t: LogEntry[]) => t.filter((e) => e.mode === 'free');

export const GOALS: Goal[] = [
  { id: 'depth-5', icon: '🌊', title: '5m 넘게 내려가 보기', how: '프리다이빙에서 이퀄라이징하며 천천히', kind: 'depth', done: (t) => free(t).some((e) => e.depth >= 5) },
  {
    id: 'plate',
    icon: '🏁',
    title: '10m 바닥 플레이트에 닿기',
    how: '프리다이빙 Lv.1, 몸에 힘을 빼고',
    kind: 'depth',
    can: (s) => s.maxDepth >= 4,
    done: (t) => free(t).some((e) => e.depth >= 9.5),
  },
  {
    id: 'blue-15',
    icon: '🕳️',
    title: '블루홀에서 15m 넘게 가 보기',
    how: '프리다이빙 Lv.2, 프리폴에 몸을 맡기고',
    kind: 'depth',
    can: () => levelOpen(2),
    done: (t) => free(t).some((e) => e.level === 2 && e.depth >= 15),
  },
  {
    id: 'kelp-25',
    icon: '🌿',
    title: '켈프 숲에서 25m 넘게 가 보기',
    how: '프리다이빙 Lv.3, 16~24m에서 마우스필을 잊지 말고',
    kind: 'depth',
    can: () => levelOpen(3),
    done: (t) => free(t).some((e) => e.level === 3 && e.depth >= 25),
  },
  {
    id: 'kelp-fun',
    icon: '🦦',
    title: '켈프 숲 구경 가기',
    how: '펀다이빙으로 서쪽 깊은 골짜기까지 · 수면의 해달도 찾아봐요',
    kind: 'mode',
    can: (s) => s.maxDepth >= 4,
    done: (t) => t.some((e) => e.mode === 'fun' && e.kelp),
  },
  {
    id: 'clean-2',
    icon: '😮‍💨',
    title: '깨끗하게 두 번 올라오기',
    how: '배가 꿀렁이면 돌아서고, 수면에서 후크 호흡 → 마스크 → OK',
    kind: 'skill',
    done: (t) => t.filter((e) => e.result === 'clean').length >= 2,
  },
  { id: 'sunset', icon: '🌇', title: '노을 바다에 들어가 보기', how: '오늘의 바다에서 시간을 노을로', kind: 'sea', done: (t) => t.some((e) => e.time === 'sunset') },
  { id: 'night', icon: '🌙', title: '밤바다에 들어가 보기', how: '오늘의 바다에서 시간을 밤으로 · 밤에만 나오는 친구가 있어요', kind: 'sea', done: (t) => t.some((e) => e.time === 'night') },
  { id: 'jeju', icon: '🪨', title: '제주 바다에 들어가 보기', how: '오늘의 바다에서 바다를 제주로', kind: 'sea', done: (t) => t.some((e) => e.sea === 'jeju') },
  { id: 'rain', icon: '🌧️', title: '비 오는 날 들어가 보기', how: '오늘의 바다에서 날씨를 비로 · 물속은 조용해요', kind: 'sea', done: (t) => t.some((e) => e.weather === 'rain') },
  { id: 'wreck', icon: '🚢', title: '난파선 둘레 다녀오기', how: '펀다이빙으로 난파선 쪽까지 · 안으로는 들어가지 않아요', kind: 'mode', done: (t) => t.some((e) => e.wreck) },
  {
    id: 'litter-3',
    icon: '🧤',
    title: '바다 쓰레기 세 개 줍기',
    how: '펀다이빙에서 바닥을 살펴요 · 누가 사는 병과 캔은 그대로',
    kind: 'care',
    done: (t) => t.some((e) => e.mode === 'fun' && (e.litter ?? 0) >= 3),
  },
  {
    id: 'plant-coral',
    icon: '🪸',
    title: '산호 한 조각 심기',
    how: '펀다이빙으로 줄 남쪽 묘목장 · 나무에서 기른 조각을 빈자리에',
    kind: 'care',
    can: (s) => (s.corals ?? []).length < PLOTS,
    done: (t) => t.some((e) => (e.corals ?? 0) > 0),
  },
  {
    id: 'turtle-free',
    icon: '🐢',
    title: '낚싯줄에 걸린 거북 풀어 주기',
    how: '펀다이빙에서 산호초 둘레 모래밭 · 핀킥을 멈추고 천천히',
    kind: 'care',
    done: (t) => t.some((e) => e.freed),
  },
  { id: 'float-2', icon: '☁️', title: '그냥 떠 있기 2분', how: '수면에 누워 느린 원에 맞춰 숨 쉬기', kind: 'mode', done: (t) => t.some((e) => e.mode === 'float' && e.sec >= 120) },
  { id: 'fun-3', icon: '🐠', title: '펀다이빙 3분 놀기', how: '규칙 없이 천천히 구경하며', kind: 'mode', done: (t) => t.some((e) => e.mode === 'fun' && e.sec >= 180) },
  {
    id: 'haenyeo-5',
    icon: '🧺',
    title: '물질로 다섯 개 따기',
    how: '제주 바다에서 물질 · 작은 것은 두고 와요',
    kind: 'mode',
    done: (t) => t.some((e) => e.mode === 'haenyeo' && Object.values(e.net ?? {}).reduce((a, n) => a + n, 0) >= 5),
  },
  {
    id: 'buddy-ok',
    icon: '🤝',
    title: '버디 되기로 OK 사인까지 지켜보기',
    how: '해솔이 올라와 OK 사인을 한 뒤에 "괜찮아요"',
    kind: 'skill',
    can: (s) => s.dives > 0,
    done: (t) => t.some((e) => e.buddy?.judge === 'ok' || e.buddy?.judge === 'helped'),
  },
  {
    id: 'buddy-meet',
    icon: '🫱',
    title: '1/3 지점에서 해솔 마중하기',
    how: '버디 되기에서 해솔이 올라올 때 내려가요',
    kind: 'skill',
    can: (s) => s.dives > 0,
    done: (t) => t.some((e) => e.buddy?.met),
  },
  {
    id: 'new-friend',
    icon: '✨',
    title: '새 친구 한 마리 만나기',
    how: '아직 도감에 없는 친구를 찾아요',
    kind: 'meet',
    can: (s) => s.fish.length < FISH.length,
    done: (t) => t.some((e) => e.fish.length > 0),
  },
  {
    id: 'photo-buddy',
    icon: '📷',
    title: '해솔 사진 찍어 오기',
    how: '카메라를 꺼내 해솔을 가운데에 두고 찰칵',
    kind: 'photo',
    done: (t) => t.some((e) => e.photos?.includes('buddy')),
  },
  {
    id: 'photo-three',
    icon: '🖼️',
    title: '서로 다른 친구 세 종 찍어 오기',
    how: '쫓아가지 말고, 다가와 줄 때 찍어요',
    kind: 'photo',
    done: (t) => new Set(t.flatMap((e) => e.photos ?? []).filter((k) => k !== 'buddy' && k !== 'wreck')).size >= 3,
  },
  // 'photo-friend'는 날마다 친구 하나를 골라 'photo-friend:블루탱 id'로 바뀌어요 (만난 친구 중에서)
  {
    id: 'photo-friend',
    icon: '📸',
    title: '오늘의 친구 찍어 오기',
    how: '',
    kind: 'photo',
    can: (s) => s.fish.some((id) => FISH.find((f) => f.id === id && f.night !== 'only')),
    done: () => false,
  },
];

/** 'photo-friend:id' 같은 목표도 찾아요 */
function goalById(id: string): Goal | undefined {
  const [base, fishId] = id.split(':');
  const g = GOALS.find((x) => x.id === base);
  if (!g || base !== 'photo-friend') return g;
  const sp = FISH.find((f) => f.id === fishId);
  if (!sp) return undefined;
  const sea = (sp.seas ?? ['tropical']).map((s) => SEAS.find((x) => x.id === s)?.name).filter(Boolean).join('·');
  return {
    ...g,
    id,
    title: `${sp.name} 사진 찍어 오기`,
    how: `${sea} 바다 ${sp.depth[0]}–${sp.depth[1]}m쯤에 살아요`,
    done: (t) => t.some((e) => e.photos?.includes(sp.id)),
  };
}

/** 날짜로 정해지는 난수 (같은 날엔 늘 같은 목표) */
function seeded(key: string) {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** 오늘의 목표 셋 (처음 볼 때 정해서 저장해요) */
export function todayGoals(): Goal[] {
  const day = today();
  if (save.goals?.day !== day) {
    const rnd = seeded(day);
    const pool = GOALS.filter((g) => g.can?.(save) ?? true)
      .map((g) => ({ g, r: rnd() }))
      .sort((a, b) => a.r - b.r)
      .map((x) => x.g);
    const ids: string[] = [];
    const kinds = new Set<string>();
    for (const g of pool) {
      if (ids.length >= 3) break;
      if (kinds.has(g.kind)) continue;
      if (g.id === 'photo-friend') {
        const met = save.fish.filter((id) => FISH.find((f) => f.id === id && f.night !== 'only'));
        ids.push(`photo-friend:${met[Math.floor(rnd() * met.length)]}`);
      } else ids.push(g.id);
      kinds.add(g.kind);
    }
    save.goals = { day, ids, done: [] };
    persist();
  }
  return save.goals.ids.map(goalById).filter((g): g is Goal => !!g);
}

/** 오늘 남긴 일지 */
function todayLog() {
  const day = today();
  return save.log.filter((e) => dayKey(new Date(e.at)) === day);
}

/** 일지를 남길 때마다: 새로 해낸 목표를 저장하고 돌려줘요 */
export function checkGoals(): Goal[] {
  const goals = todayGoals();
  const t = todayLog();
  const got = goals.filter((g) => !save.goals!.done.includes(g.id) && g.done(t));
  if (!got.length) return got;
  save.goals!.done.push(...got.map((g) => g.id));
  persist();
  return got;
}
