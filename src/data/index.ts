import fishData from './fish.json';
import rulesData from './rules.json';
import levelsData from './levels.json';
import seasData from './seas.json';
import timesData from './times.json';
import badgesData from './badges.json';
import weathersData from './weathers.json';
import type { SeasonId } from '../season';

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
  shape?: 'disc' | 'round' | 'box' | 'slim' | 'ray' | 'eel' | 'octopus' | 'urchin' | 'feather' | 'cuttle' | 'lobster' | 'shell' | 'otter' | 'jelly';
  /** 밤에는: sleep 바위 가까이에서 잠들어요 · hide 숨어서 안 보여요 · only 밤에만 나와요 */
  night?: 'sleep' | 'hide' | 'only';
  /** 밤에 다시 만났을 때 보여 주는 말 */
  nightNote?: string;
  /** 이마에 혹 (혹돔) */
  hump?: boolean;
  /** 꼬리 모양. 없으면 갈라진 꼬리 */
  tailShape?: 'fork' | 'round' | 'lunate' | 'fan' | 'whip' | 'none';
  /** 사는 바다. 없으면 열대 산호초 */
  seas?: SeaId[];
  /** 계절마다 마릿수 배율 (없으면 1, 0이면 그 계절엔 오지 않아요) */
  seasons?: Partial<Record<SeasonId, number>>;
  /** 처음 만났을 때 배우는 수칙 */
  rule?: string;
  look: FishLook;
  note: string;
}

/** 날씨. 고른 시간대의 빛·하늘·물빛에 곱하거나 섞어요 (seas.ts) */
export type WeatherId = 'clear' | 'cloudy' | 'rain' | 'rough';
export interface Weather {
  id: WeatherId;
  name: string;
  icon: string;
  tagline: string;
  /** 빛 세기, 물빛 밝기에 곱해요 */
  light: number;
  water: number;
  /** 하늘을 이 회색 쪽으로 섞어요 (밤엔 회색도 어두워요) */
  sky: { grey: string; mix: number };
  /** 해·달이 보이는 정도 */
  disc: number;
  shafts: number;
  caustics: number;
  visibility: number;
  sound: { wind: number; birds: number };
  /** 비 (0~1): 빗줄기, 수면 빗방울, 빗소리 */
  rain: number;
  /** 너울 (0~1): 수면이 출렁이는 정도. 1이면 해솔이 오늘은 들어가지 않기로 해요 */
  swell: number;
}
export const WEATHERS = weathersData as Weather[];

/** 이정표 배지. 얻는 조건은 src/badges.ts */
export interface Badge {
  id: string;
  icon: string;
  title: string;
  /** 어떻게 얻는지 */
  how: string;
}
export const BADGES: Badge[] = badgesData;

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

export type SeaId = 'tropical' | 'jeju';
export type CoralKind = 'branch' | 'table' | 'brain' | 'finger' | 'fan' | 'soft' | 'kelp' | 'urchin';

/** 고를 수 있는 바다 하나: 물빛, 바닥과 바위 색, 산호 섞는 비율과 색 */
export interface Sea {
  id: SeaId;
  name: string;
  icon: string;
  tagline: string;
  /** 레벨 카드에 보이는 바다 이름 */
  levelSea: string;
  /** 배경 소리: 딱총새우 세기, 파도 세기, 자갈 구르는 소리, 수면 위 바닷새, 블루홀에서 멀리 들리는 소리 */
  sound: { shrimp: number; waves: number; pebbles: number; bird: 'tern' | 'gull'; deep: 'whale' | 'dolphin' };
  /** 깊이 0·4·9·16·30m의 물빛 */
  water: string[];
  /** 1m당 빛을 먹는 정도 (빨강, 초록, 파랑) */
  absorb: [number, number, number];
  surface: { water: string; sky: string };
  light: { sky: string; ground: string };
  sand: string;
  rock: string;
  pillar: string;
  grass: string;
  coralMix: Partial<Record<CoralKind, number>>;
  coral: Partial<Record<CoralKind, string[]>>;
  /** 산호 자리를 이 바다의 생물로 바꿔요 (예: 가지 산호 자리에 감태) */
  remap?: Partial<Record<CoralKind, CoralKind>>;
  /** 해초 길이 배율 범위 */
  grassHeight: [number, number];
  /** 구멍 숭숭한 현무암 바위 */
  basalt?: boolean;
}

export const SEAS = seasData as Sea[];

export type TimeId = 'day' | 'sunset' | 'night';

/** 하루 중 언제 들어가는지: 해(달) 방향과 빛, 물빛, 하늘이 달라져요 */
export interface TimeOfDay {
  id: TimeId;
  name: string;
  icon: string;
  tagline: string;
  /** 배경 소리: 바람, 바닷새, 딱총새우(밤에 더 시끄러워요), 물고기 소리(해 질 녘과 밤) */
  sound: { wind: number; birds: number; shrimp: number; chorus: number };
  /** 해(밤엔 달)가 있는 방향 */
  sun: [number, number, number];
  sunColor: string;
  /** 해·하늘 빛 세기 배율 */
  light: number;
  /** 물빛 밝기 배율과, 얕은 곳에 섞을 색 */
  water: { bright: number; tint: string; mix: number };
  sky: { horizon: string; zenith: string; disc: string };
  /** 물속에서 올려다본 하늘(스넬의 창) 밝기 */
  surfaceSky: number;
  surfaceTint?: string;
  shafts: { color: string; strength: number; tilt: number };
  caustics: number;
  /** 보이는 거리 배율 */
  visibility: number;
  particles: string;
  /** 다이버 랜턴 */
  torch?: boolean;
  /** 움직이면 반짝이는 야광 플랑크톤 */
  glow?: boolean;
  stars?: boolean;
}
export const TIMES = timesData as TimeOfDay[];
export const FISH = fishData as FishSpecies[];
export const RULES = rulesData as Rule[];
export const LEVELS = levelsData as Level[];

export const ruleById = (id: string) => RULES.find((r) => r.id === id);
export const fishById = (id: string) => FISH.find((f) => f.id === id);

/** 이 물고기가 그 바다에 사는지 */
export const livesIn = (f: FishSpecies, sea: SeaId) => (f.seas ?? ['tropical']).includes(sea);
