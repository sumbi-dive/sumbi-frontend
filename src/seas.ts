import * as THREE from 'three';
import { SEAS, TIMES, WEATHERS, type Sea, type TimeOfDay, type Weather } from './data';
import { save } from './save';
import { SEASON, suitFor, tempOf, type Season } from './season';

/**
 * 지금 고른 바다. 산호초는 처음에 한 번 만들어 두는 거라,
 * 바다를 바꾸면 화질처럼 페이지를 다시 불러요.
 */
const BASE_SEA: Sea = SEAS.find((s) => s.id === save.sea) ?? SEAS[0];

/** 계절을 얼마나 세게 입힐지. 열대는 일 년 내내 비슷해요 */
const SEASON_K = BASE_SEA.id === 'tropical' ? 0.35 : 1;

/** 바다에 계절 물빛을 입혀요 (봄엔 푸릇, 겨울엔 차고 파랗게) */
function withSeasonSea(sea: Sea, s: Season): Sea {
  if (!s.mix) return sea;
  const tint = new THREE.Color(s.tint);
  const k = s.mix * SEASON_K;
  const mixTo = (c: string, f = 1) => `#${new THREE.Color(c).lerp(tint, k * f).getHexString()}`;
  return {
    ...sea,
    // 얕은 물빛에 더, 깊은 곳엔 덜
    water: sea.water.map((c, i) => mixTo(c, 1 - (0.6 * i) / (sea.water.length - 1))),
    surface: { ...sea.surface, water: mixTo(sea.surface.water, 0.6) },
  };
}

export const SEA: Sea = withSeasonSea(BASE_SEA, SEASON);

/** 오늘의 계절과 이 바다의 수온·슈트 */
export { SEASON };
export const WATER_TEMP = tempOf(SEASON, BASE_SEA.id);
export const SUIT = suitFor(WATER_TEMP);
/** 이 바다의 계절 한 줄과 해솔 인사 (열대는 따로) */
export const SEASON_TEXT = BASE_SEA.id === 'tropical' ? SEASON.tropical : { tagline: SEASON.tagline, hello: SEASON.hello };

/** 지금 고른 날씨. 바다처럼 바꾸면 다시 불러요 */
export const WEATHER: Weather = WEATHERS.find((w) => w.id === save.weather) ?? WEATHERS[0];

/** 너울이 높아 다이빙하지 않는 날인지 */
export const ROUGH = WEATHER.swell >= 0.9;

/**
 * 너울: 수면이 천천히 오르내리는 높이 (m). 느린 큰 물결 두 개를 겹쳐요.
 * 수면 위 카메라, 수면 셰이더, 파도 소리가 모두 이 값을 따라 함께 출렁여요
 */
export function heave(t: number) {
  return WEATHER.swell * 0.28 * (0.65 * Math.sin(t * 0.85) + 0.35 * Math.sin(t * 0.47 + 1.3));
}

/** 고른 시간대 (날씨를 입히기 전) */
const BASE_TIME: TimeOfDay = TIMES.find((t) => t.id === save.time) ?? TIMES[0];

/**
 * 시간대에 날씨를 입혀요. 화면과 소리는 모두 TIME만 읽어서, 여기서 한 번 바꾸면 다 따라와요.
 * 흐리면 하늘이 회색으로 덮이고 해가 가려져 빛줄기와 커스틱이 약해져요. 비가 오면 더 어둡고 시야도 줄어요
 */
function withWeather(t: TimeOfDay, w: Weather): TimeOfDay {
  if (w.id === 'clear') return t;
  const hex = (c: THREE.Color) => `#${c.getHexString()}`;
  // 밤에는 구름도 어두워요
  const grey = new THREE.Color(w.sky.grey).multiplyScalar(Math.max(0.12, t.light));
  const mixTo = (c: string, k = 1) => hex(new THREE.Color(c).lerp(grey, w.sky.mix * k));
  return {
    ...t,
    light: t.light * w.light,
    water: { ...t.water, bright: t.water.bright * w.water },
    sky: { horizon: mixTo(t.sky.horizon), zenith: mixTo(t.sky.zenith), disc: hex(new THREE.Color(t.sky.disc).multiplyScalar(w.disc)) },
    surfaceSky: t.surfaceSky * (0.5 + 0.5 * w.water),
    surfaceTint: t.surfaceTint ? mixTo(t.surfaceTint) : undefined,
    shafts: { ...t.shafts, strength: t.shafts.strength * w.shafts },
    caustics: t.caustics * w.caustics,
    visibility: t.visibility * w.visibility,
    // 구름에 별이 가려져요
    stars: t.stars && w.id !== 'rain' && w.sky.mix < 0.5,
    sound: { ...t.sound, wind: t.sound.wind * w.sound.wind, birds: t.sound.birds * w.sound.birds },
  };
}

/** 지금 고른 시간대 (날씨까지 입힌 값). 바다처럼 바꾸면 다시 불러요 */
/** 계절: 시야·빛 세기·해 높이 (열대는 조금만) */
function withSeason(t: TimeOfDay, s: Season): TimeOfDay {
  const f = (v: number) => 1 + (v - 1) * SEASON_K;
  const [x, y, z] = t.sun;
  return {
    ...t,
    sun: [x, y * f(s.sunHeight), z],
    light: t.light * f(s.light),
    visibility: t.visibility * f(s.visibility),
    // 해가 낮으면 빛줄기도 비스듬해요
    shafts: { ...t.shafts, tilt: t.shafts.tilt + (1 - f(s.sunHeight)) * 0.5 },
  };
}

export const TIME: TimeOfDay = withSeason(withWeather(BASE_TIME, WEATHER), SEASON);
