// 로그인 없이 이 브라우저에만 저장해요. 온라인 기능을 붙일 때 Supabase로 옮겨요.
const KEY = 'sumbi.save.v1';

/** 다이빙 일지 한 장 (모드를 마칠 때마다 하나) */
export interface LogEntry {
  /** 마친 때 (ms) */
  at: number;
  mode: 'free' | 'fun' | 'haenyeo' | 'buddy' | 'float';
  /** 그냥 떠 있기: 숨을 원에 맞춘 정도 (0~1) */
  float?: { calm: number };
  /** 버디 되기: 해솔을 눈으로 따라간 비율과 마중 */
  buddy?: { watched: number; met: boolean; judge?: string; samba?: boolean };
  sea: 'tropical' | 'jeju';
  time: 'day' | 'sunset' | 'night';
  /** 난파선 둘레를 다녀왔는지 */
  wreck?: boolean;
  /** 켈프 숲(골짜기 안)에 들어가 봤는지 */
  kelp?: boolean;
  /** 펀다이빙: 주운 쓰레기 수, 낚싯줄에 걸린 거북을 풀어 줬는지 */
  litter?: number;
  freed?: boolean;
  /** 펀다이빙: 심은 산호 조각 수 */
  corals?: number;
  /** 드문 만남: 이번에 만난 드문 친구 (humpback) */
  rare?: string[];
  /** 이번에 사진 찍은 것 (물고기 id, buddy, wreck) */
  photos?: string[];
  /** 날씨 (예전 일지엔 없어요) */
  weather?: 'clear' | 'cloudy' | 'rain' | 'rough';
  /** 가장 깊이 간 곳 (m) */
  depth: number;
  /** 걸린 시간 (초). 프리다이빙은 숨 참은 시간 */
  sec: number;
  /** 처음 만난 친구, 처음 배운 수칙 */
  fish: string[];
  rules: string[];
  /** 프리다이빙 레벨 */
  level?: 1 | 2 | 3;
  /** 프리다이빙: 어떻게 올라왔는지 */
  result?: 'clean' | 'late' | 'blackout';
  /** 물질: 들어간 횟수와 망사리 */
  dives?: number;
  net?: Record<string, number>;
}
/** 일지는 최근 것만 이만큼 남겨요 (저장 공간) */
export const LOG_MAX = 300;

export interface SaveData {
  fish: string[];
  /** 물고기를 처음 만난 날 (예: 2026-12-20) */
  met: Record<string, string>;
  rules: string[];
  dives: number;
  maxDepth: number;
  safetySeen: boolean;
  /** 화면 아래 "지금 할 일" 자막 (Lv.1) */
  guide: boolean;
  /** 화질: auto면 기기를 보고 골라요 */
  quality: 'auto' | 'high' | 'light';
  /** 폰을 기울여 둘러보기 (터치 기기) */
  gyro: boolean;
  /** 30fps로 배터리 아끼기. null이면 가벼움 화질일 때 켜요 */
  saver: boolean | null;
  /** 마지막으로 고른 모드 (free: 프리다이빙 Lv.1, fun: 펀다이빙) */
  lastMode: 'free' | 'fun' | 'haenyeo' | 'buddy' | 'float';
  /** 물질 안내를 본 적 있는지 */
  haenyeoSeen: boolean;
  /** 물질로 지금까지 딴 것 (종 id → 개수) */
  catch: Record<string, number>;
  /** 물질한 날 수 */
  mulgilDays: number;
  /** 펀다이빙 안내를 본 적 있는지 */
  funSeen: boolean;
  /** 펀다이빙으로 논 시간 (초) */
  funTime: number;
  /** 고른 바다 */
  sea: 'tropical' | 'jeju';
  /** 밤에 만난 친구 */
  night: string[];
  /** 고른 시간대 */
  time: 'day' | 'sunset' | 'night';
  muted: boolean;
  minutes: number;
  /** 다이빙 일지 (오래된 것부터) */
  log: LogEntry[];
  /** 얻은 배지 (id → 얻은 날) */
  badges: Record<string, string>;
  /** 고른 프리다이빙 레벨 */
  level: 1 | 2 | 3;
  /** 고른 날씨 */
  weather: 'clear' | 'cloudy' | 'rain' | 'rough';
  /** 이 기기에서 마지막으로 기록을 내보낸 때 (ms) */
  lastBackup?: number;
  /** 인터넷 없이 열리게 받아 두었다고 알렸는지 */
  offlineReady?: boolean;
  /** 홈 화면에 추가 안내를 "다음에"로 접었는지 */
  installHidden?: boolean;
  /** 해솔에게 최근에 들은 이야기 (다시 하지 않게) */
  heard?: string[];
  /** 사진 찍은 친구 (물고기 id, buddy, wreck) */
  photoOf?: string[];
  /** 지금까지 찍은 사진 수 */
  shots?: number;
  /** 바다 지키기: 지금까지 주운 쓰레기 수 */
  cleaned?: number;
  /** 심은 산호 (자리, 심은 때, 마지막으로 본 자란 정도) */
  corals?: { plot: number; at: number; seen?: number }[];
  /** 마지막으로 알려 준 바다 건강 단계 */
  healthSeen?: number;
  /** 드문 친구를 처음 만난 날 (id → 날짜) */
  rare?: Record<string, string>;
  /** 드문 손님이 오지 않고 지나간 횟수 (쌓일수록 다음엔 더 잘 와요) */
  rarePity?: number;
  /** 글자 크기 (메뉴·카드) */
  textSize?: 'normal' | 'large' | 'xlarge';
  /** 물속 자막을 크고 진하게 */
  bigCaptions?: boolean;
  /** 소리 자막 (소리를 껐을 땐 이 값과 상관없이 보여요) */
  soundCaptions?: boolean;
  /** 대비 높이기 */
  contrast?: boolean;
  /** 움직임 줄이기. 없으면 기기의 동작 줄이기 설정을 따라요 */
  calm?: boolean;
  /** 프리다이빙 중 가장 오래 숨 참은 시간 (초) */
  maxHold?: number;
  /** 오늘의 목표 (날짜, 고른 목표, 해낸 목표) */
  goals?: { day: string; ids: string[]; done: string[] };
}

export const EMPTY_SAVE: SaveData = {
  fish: [],
  met: {},
  rules: [],
  dives: 0,
  maxDepth: 0,
  safetySeen: false,
  guide: true,
  quality: 'auto',
  gyro: true,
  saver: null,
  lastMode: 'free',
  funSeen: false,
  haenyeoSeen: false,
  catch: {},
  mulgilDays: 0,
  funTime: 0,
  sea: 'tropical',
  time: 'day',
  night: [],
  muted: false,
  minutes: 5,
  log: [],
  badges: {},
  level: 1,
  weather: 'clear',
};

function load(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...EMPTY_SAVE, ...JSON.parse(raw) } : { ...EMPTY_SAVE };
  } catch {
    return { ...EMPTY_SAVE };
  }
}

export const save: SaveData = load();

/** 기록을 통째로 바꾸고 다시 열어요 (불러오기) */
export function replaceSave(next: SaveData) {
  localStorage.setItem(KEY, JSON.stringify(next));
  location.reload();
}

export function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // 시크릿 모드처럼 저장이 막힌 곳에서는 그냥 넘어가요.
  }
}

/** 처음이면 true를 돌려주고 저장해요 */
export function learnRule(id: string): boolean {
  if (save.rules.includes(id)) return false;
  save.rules.push(id);
  persist();
  return true;
}

/** 처음 만났으면 true. 밤에 만났으면 '밤에 만남'도 함께 남겨요 */
export function meetFish(id: string, atNight = false): boolean {
  const first = !save.fish.includes(id);
  if (first) {
    save.fish.push(id);
    save.met[id] = today();
  }
  if (atNight && !save.night.includes(id)) save.night.push(id);
  persist();
  return first;
}

export function today() {
  return dayKey(new Date());
}

/** 날짜 이름 (예: 2026-12-20) */
export function dayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 다이빙 한 번이 끝나면 기록해요. 최고 수심을 새로 넘었으면 true */
export function recordDive(maxDepth: number): boolean {
  const best = maxDepth > save.maxDepth + 0.05;
  save.dives++;
  save.maxDepth = Math.max(save.maxDepth, maxDepth);
  persist();
  return best;
}

/** 일지에 한 장 남겨요. 아주 짧게(5초 미만) 들어갔다 나온 건 남기지 않아요 (뭔가 해낸 건 남겨요) */
export function addLog(e: Omit<LogEntry, 'at' | 'sea' | 'time' | 'weather'>) {
  if (e.sec < 5 && !e.fish.length && !e.rules.length && !e.litter && !e.freed && !e.corals && !e.rare?.length) return;
  save.log.push({ at: Date.now(), sea: save.sea, time: save.time, weather: save.weather, ...e, depth: Math.round(e.depth * 10) / 10, sec: Math.round(e.sec) });
  if (save.log.length > LOG_MAX) save.log.splice(0, save.log.length - LOG_MAX);
  persist();
}
