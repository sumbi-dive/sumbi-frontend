// 로그인 없이 이 브라우저에만 저장해요. 온라인 기능을 붙일 때 Supabase로 옮겨요.
const KEY = 'sumbi.save.v1';

export interface SaveData {
  fish: string[];
  rules: string[];
  dives: number;
  maxDepth: number;
  safetySeen: boolean;
  muted: boolean;
  minutes: number;
}

const empty: SaveData = {
  fish: [],
  rules: [],
  dives: 0,
  maxDepth: 0,
  safetySeen: false,
  muted: false,
  minutes: 5,
};

function load(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...empty, ...JSON.parse(raw) } : { ...empty };
  } catch {
    return { ...empty };
  }
}

export const save: SaveData = load();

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

export function meetFish(id: string): boolean {
  if (save.fish.includes(id)) return false;
  save.fish.push(id);
  persist();
  return true;
}
