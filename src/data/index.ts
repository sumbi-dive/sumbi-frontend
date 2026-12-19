import fishData from './fish.json';
import rulesData from './rules.json';
import levelsData from './levels.json';

export interface FishLook {
  body: string;
  belly: string;
  fin: string;
  tail?: string;
  stripes?: string;
  edge?: string;
  mark?: string;
  band?: string;
  spots?: string;
}

export interface FishSpecies {
  id: string;
  name: string;
  scientific: string;
  /** 사는 수심 범위 (m) */
  depth: [number, number];
  count: number;
  /** 1이 보통 크기 */
  size: number;
  /** 헤엄 속도 (m/s 기준 배율) */
  speed: number;
  /** 0이면 사람에게 다가오고, 1이면 금방 도망가요 */
  shyness: number;
  /** 줄을 기준으로 머무는 가로 위치 (px). 없으면 넓게 돌아다녀요 */
  home?: number;
  school?: boolean;
  tall?: boolean;
  spiny?: boolean;
  crawler?: boolean;
  /** 몸 윤곽. 없으면 보통 물고기 */
  shape?: 'disc' | 'round' | 'box' | 'slim' | 'ray' | 'eel';
  /** 꼬리 모양. 없으면 갈라진 꼬리 */
  tailShape?: 'fork' | 'round' | 'lunate' | 'fan' | 'whip' | 'none';
  /** 처음 만났을 때 배우는 수칙 */
  rule?: string;
  look: FishLook;
  note: string;
}

export interface Rule {
  id: string;
  title: string;
  body: string;
}

export interface Level {
  level: number;
  name: string;
  sea: string;
  maxDepth: number;
  guide: string;
  open: boolean;
  learn: string;
}

export const FISH = fishData as FishSpecies[];
export const RULES = rulesData as Rule[];
export const LEVELS = levelsData as Level[];

export const ruleById = (id: string) => RULES.find((r) => r.id === id);
export const fishById = (id: string) => FISH.find((f) => f.id === id);
