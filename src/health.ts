import { persist, save, type SaveData } from './save';

/**
 * 27-2단계 바다 건강: 쓰레기를 줍고 산호를 심어 기르면 산호초가 조금씩 살아나요.
 *
 * 점수 = 주운 쓰레기 1점 + 심은 산호 2점 + 다 자란 산호 4점 더
 * 단계 0~3. 단계가 오르면 물이 더 멀리 보이고(바로), 떼 지어 다니는 친구가 늘어요(다음에 바다에 들어올 때)
 */

/** 산호 심을 자리 수 */
export const PLOTS = 6;
/** 한 번 들어가서 심을 수 있는 조각 수 (자리 잡을 시간을 줘요) */
export const PLANT_PER_DIVE = 2;
/** 다 자라는 데 필요한 다이빙 수 */
export const GROWN = 3;

export type Coral = NonNullable<SaveData['corals']>[number];

/** 심은 뒤 일지에 남은 다이빙 수만큼 자라요 (심은 그 다이빙도 하나로 쳐요) */
export function coralStage(c: Coral, s: SaveData = save) {
  return Math.min(GROWN, s.log.filter((e) => e.at > c.at).length);
}

const STEPS = [0, 10, 30, 60];
export const HEALTH_NAMES = ['지쳐 있어요', '조금씩 맑아져요', '살아나고 있어요', '되살아났어요'];

export function seaHealth(s: SaveData = save) {
  const corals = s.corals ?? [];
  const grown = corals.filter((c) => coralStage(c, s) >= GROWN).length;
  const points = (s.cleaned ?? 0) + corals.length * 2 + grown * 4;
  let level = 0;
  for (let i = STEPS.length - 1; i > 0; i--) {
    if (points >= STEPS[i]) {
      level = i;
      break;
    }
  }
  const next = STEPS[level + 1] ?? null;
  return { level, points, from: STEPS[level], next, planted: corals.length, grown, cleaned: s.cleaned ?? 0 };
}

/** 바다가 맑은 정도 (물속에서 보이는 거리, 물빛 흡수에 곱해요) */
export function clarity(level = seaHealth().level) {
  return { visibility: 1 + 0.1 * level, absorb: 1 - 0.07 * level };
}

/** 지금 물빛에 쓰는 맑기 (단계가 바뀌면 refreshClarity로 다시 정해요) */
export const liveClarity = clarity();
export function refreshClarity() {
  Object.assign(liveClarity, clarity());
}

/** 떼 지어 다니는 친구가 늘어나는 비율 (바다에 들어올 때 한 번 정해요) */
export const SCHOOL_BOOST = 1 + 0.2 * seaHealth().level;

/** 단계가 올랐으면 저장하고 새 단계를 돌려줘요 */
export function healthRose(): number | null {
  const { level } = seaHealth();
  const was = save.healthSeen ?? 0;
  if (level <= was) return null;
  save.healthSeen = level;
  persist();
  return level;
}
