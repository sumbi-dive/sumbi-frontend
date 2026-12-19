/**
 * 직접 해보며 맞출 숫자들 (1단계: 움직임, 2단계: 물빛, 3단계: 소리).
 * 화면의 "숫자 맞추기" 패널(T 키)에서 바꿀 수 있고, 이 브라우저에 저장돼요.
 */
export interface Tuning {
  /** 핀킥으로 밀어주는 힘 (m/s²) */
  kick: number;
  /** 물의 저항. 클수록 빨리 멈추고 최고 속도가 낮아요 */
  drag: number;
  /** 수면 근처에서 떠오르는 힘 (m/s²). 깊어질수록 줄어들어요 */
  buoyancy: number;
  /** 이 수심에서 부력이 0이 돼요 (m) */
  neutralDepth: number;
  /** 마우스로 둘러보는 빠르기 */
  lookSpeed: number;
  /** 핀킥할 때 시야가 오르내리는 정도 (0이면 흔들림 없음) */
  bob: number;
  /** 시야각 (도) */
  fov: number;
  /** 물속에서 보이는 거리 (m) */
  visibility: number;
  /** 깊이에 따라 색이 빠지는 정도 (1이 기본) */
  absorb: number;
  /** 바닥에 일렁이는 빛 그물 세기 */
  caustics: number;
  /** 빛줄기 세기 */
  rays: number;
  /** 전체 소리 크기 */
  volume: number;
  /** 심장 소리 크기 */
  heartVolume: number;
}

export const DEFAULT_TUNING: Tuning = {
  kick: 1.6,
  drag: 1.4,
  buoyancy: 0.35,
  neutralDepth: 11,
  lookSpeed: 1,
  bob: 0.35,
  fov: 70,
  visibility: 28,
  absorb: 1,
  caustics: 1,
  rays: 1,
  volume: 0.8,
  heartVolume: 1,
};

export interface TuningField {
  key: keyof Tuning;
  label: string;
  min: number;
  max: number;
  step: number;
}

export const TUNING_FIELDS: TuningField[] = [
  { key: 'kick', label: '핀킥 힘', min: 0.4, max: 4, step: 0.1 },
  { key: 'drag', label: '물 저항', min: 0.4, max: 4, step: 0.1 },
  { key: 'buoyancy', label: '떠오르는 힘', min: 0, max: 1.2, step: 0.05 },
  { key: 'neutralDepth', label: '부력 0 수심', min: 3, max: 20, step: 0.5 },
  { key: 'lookSpeed', label: '둘러보기 빠르기', min: 0.3, max: 2.5, step: 0.1 },
  { key: 'bob', label: '시야 흔들림', min: 0, max: 1, step: 0.05 },
  { key: 'fov', label: '시야각', min: 50, max: 100, step: 1 },
  { key: 'visibility', label: '물속 시야 거리 (m)', min: 8, max: 60, step: 1 },
  { key: 'absorb', label: '깊이별 색 빠짐', min: 0, max: 2.5, step: 0.05 },
  { key: 'caustics', label: '바닥 빛 그물', min: 0, max: 2.5, step: 0.05 },
  { key: 'rays', label: '빛줄기', min: 0, max: 3, step: 0.05 },
  { key: 'volume', label: '전체 소리', min: 0, max: 1.5, step: 0.05 },
  { key: 'heartVolume', label: '심장 소리', min: 0, max: 2, step: 0.05 },
];

const KEY = 'sumbi.tuning.v1';

export function loadTuning(): Tuning {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT_TUNING, ...JSON.parse(raw) } : { ...DEFAULT_TUNING };
  } catch {
    return { ...DEFAULT_TUNING };
  }
}

export function saveTuning(t: Tuning) {
  try {
    localStorage.setItem(KEY, JSON.stringify(t));
  } catch {
    // 저장이 막힌 곳에서는 넘어가요.
  }
}
