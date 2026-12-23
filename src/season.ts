import type { FishSpecies, SeaId } from './data';

/**
 * 계절. 실제 날짜를 따라가요 (3~5월 봄, 6~8월 여름, 9~11월 가을, 12~2월 겨울).
 * 물빛·시야·햇빛 높이·수온이 달라지고, 수온에 맞춰 슈트를 입어요.
 * 열대 바다는 계절 차이가 작아서 물빛 변화도 조금만 입혀요 (seas.ts)
 */
export type SeasonId = 'spring' | 'summer' | 'autumn' | 'winter';

export interface Season {
  id: SeasonId;
  name: string;
  icon: string;
  /** 바다마다 물 온도 (°C) */
  temp: Record<SeaId, number>;
  /** 이 계절 바다를 한 줄로 */
  tagline: string;
  /** 물빛을 이 색 쪽으로 섞어요 (봄엔 플랑크톤으로 푸릇, 겨울엔 차고 파랗게) */
  tint: string;
  mix: number;
  /** 시야, 빛 세기에 곱해요 */
  visibility: number;
  light: number;
  /** 해 높이에 곱해요. 겨울엔 해가 낮아 빛줄기가 비스듬해요 */
  sunHeight: number;
  /** 계절이 바뀌고 처음 들어간 날 해솔이 하는 말 (수온·슈트 말 뒤에 붙여요) */
  hello: string;
  /** 열대 바다에선 계절 차이가 작아서 따로 하는 말 */
  tropical: { tagline: string; hello: string };
  /** 쉬는 시간, 수면에 떠 있을 때 가끔 하는 말 */
  lines: string[];
}

export const SEASONS: Season[] = [
  {
    id: 'spring',
    name: '봄',
    icon: '🌸',
    temp: { tropical: 28, jeju: 16 },
    tagline: '플랑크톤이 많아 물빛이 푸릇해요',
    tint: '#6fae7c',
    mix: 0.24,
    visibility: 0.84,
    light: 1,
    sunHeight: 0.9,
    tropical: { tagline: '열대도 봄엔 물빛이 조금 푸릇해요', hello: '열대 바다도 봄엔 플랑크톤이 조금 늘어요. 그래서 물고기들이 바빠요.' },
    hello: '봄 바다는 플랑크톤이 많아서 물빛이 조금 푸릇해요. 그걸 먹으러 작은 물고기가 몰려와요.',
    lines: ['물빛이 연두색 같죠? 봄엔 바다도 새싹이 나요.', '물속에 반짝이는 점들, 다 아주 작은 생물이에요.'],
  },
  {
    id: 'summer',
    name: '여름',
    icon: '🌻',
    temp: { tropical: 29, jeju: 25 },
    tagline: '물이 따뜻해 오래 떠 있어도 좋아요',
    tint: '#ffffff',
    mix: 0,
    visibility: 0.95,
    light: 1.05,
    sunHeight: 1,
    tropical: { tagline: '일 년 중 물이 가장 따뜻해요', hello: '열대 여름은 물이 가장 따뜻해요. 산호는 더위를 많이 타서, 우리가 건드리지 않는 게 큰 도움이에요.' },
    hello: '여름 바다는 따뜻해서 몸이 금방 풀려요. 햇빛이 세니까 수면에선 자주 쉬어요.',
    lines: ['물이 따뜻하니까 힘이 저절로 빠지죠?', '여름 햇빛은 물속까지 똑바로 내려와요.'],
  },
  {
    id: 'autumn',
    name: '가을',
    icon: '🍂',
    temp: { tropical: 28, jeju: 22 },
    tagline: '물이 맑아지고 아직 따뜻해요',
    tint: '#3f86b0',
    mix: 0.06,
    visibility: 1.08,
    light: 0.97,
    sunHeight: 0.85,
    tropical: { tagline: '여전히 따뜻하고 물이 맑아요', hello: '열대는 가을에도 따뜻해요. 물이 맑아서 멀리 있는 산호도 잘 보여요.' },
    hello: '가을엔 물이 맑아지는데 아직 따뜻해요. 다이버들이 제일 좋아하는 계절이에요.',
    lines: ['물이 맑아서 바닥이 가깝게 보여요. 그래도 거리는 그대로예요.', '여름 동안 자란 물고기들이 제일 통통한 때예요.'],
  },
  {
    id: 'winter',
    name: '겨울',
    icon: '❄️',
    temp: { tropical: 26, jeju: 14 },
    tagline: '물은 차갑지만 가장 멀리까지 보여요',
    tint: '#4a78b8',
    mix: 0.12,
    visibility: 1.12,
    light: 0.88,
    sunHeight: 0.7,
    tropical: { tagline: '겨울에도 따뜻하고, 바람이 맑아요', hello: '열대 바다는 겨울에도 따뜻해요. 물이 2~3도 내려갈 뿐이라 3mm 슈트면 충분해요.' },
    hello: '겨울 바다는 차갑지만 일 년 중 가장 멀리까지 보여요. 찬물에선 숨이 조금 짧아지니까 욕심내지 말아요.',
    lines: ['해가 낮아서 빛줄기가 비스듬하게 들어와요.', '차가운 물에선 몸이 열을 아끼느라 숨도 아껴요. 천천히 가요.'],
  },
];

/** 달로 계절 정하기 */
export function seasonOf(date = new Date()): Season {
  const m = date.getMonth() + 1;
  const id: SeasonId = m >= 3 && m <= 5 ? 'spring' : m >= 6 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter';
  return SEASONS.find((s) => s.id === id)!;
}

/** 계절 하나를 가리키는 이름 (예: 2026-winter). 1·2월 겨울은 지난해 겨울로 쳐요 */
export function seasonKey(season: Season, date = new Date()) {
  const y = date.getFullYear() - (season.id === 'winter' && date.getMonth() < 2 ? 1 : 0);
  return `${y}-${season.id}`;
}

/** 시험해 볼 때는 주소에 ?season=winter 처럼 붙여요 */
function pick(): Season {
  const q = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('season');
  return SEASONS.find((s) => s.id === q) ?? seasonOf();
}

/** 오늘의 계절 */
export const SEASON: Season = pick();

/** 수온에 맞는 슈트 */
export interface Suit {
  name: string;
  /** 손이 시려서 장갑을 껴요 */
  gloves: boolean;
  /** 처음 얼굴을 담글 때 차가워서 움찔해요 */
  cold: boolean;
}
export function suitFor(temp: number): Suit {
  if (temp >= 26) return { name: '3mm 슈트', gloves: false, cold: false };
  if (temp >= 21) return { name: '5mm 슈트', gloves: false, cold: false };
  if (temp >= 17) return { name: '5mm 슈트와 후드 조끼', gloves: false, cold: true };
  return { name: '7mm 슈트', gloves: true, cold: true };
}

/** 받침에 맞는 을/를 */
export const eulReul = (word: string) => {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 ? '을' : '를';
};

/** 그날 그 바다의 수온 */
export const tempOf = (season: Season, sea: SeaId) => season.temp[sea];

/** 이 계절에 이 친구가 몇 배나 오는지 (0이면 안 와요) */
export const seasonCount = (f: FishSpecies, season: Season) => f.seasons?.[season.id] ?? 1;

/**
 * 도감에 적는 만나는 철. 계절 차이가 없으면 null
 * 예: "🌻 여름·🍂 가을에만 와요" / "❄️ 겨울에 많아요 · 🌻 여름엔 드물어요"
 */
export function seasonHint(f: FishSpecies): string | null {
  if (!f.seasons) return null;
  const k = (s: Season) => f.seasons?.[s.id] ?? 1;
  const name = (list: Season[]) => list.map((s) => `${s.icon} ${s.name}`).join('·');
  const here = SEASONS.filter((s) => k(s) > 0);
  if (here.length < SEASONS.length) {
    const main = here.filter((s) => k(s) >= 1);
    const few = here.filter((s) => k(s) < 1);
    if (main.length && few.length) return `${name(main)}에 와요 · ${name(few)}엔 가끔`;
    return `${name(here)}에만 와요`;
  }
  const many = SEASONS.filter((s) => k(s) > 1);
  const few = SEASONS.filter((s) => k(s) < 1);
  return [many.length ? `${name(many)}에 많아요` : '', few.length ? `${name(few)}엔 드물어요` : ''].filter(Boolean).join(' · ') || null;
}
