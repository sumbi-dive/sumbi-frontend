import { save } from './save';

/**
 * 화질 모드
 * - high: PC. 지금까지의 화면 그대로
 * - light: 폰. 해상도·산호 수·모래 촘촘함을 줄이고 바닥 빛 그물을 꺼요
 *
 * 산호초는 처음에 한 번 만들어 두는 거라, 모드를 바꾸면 페이지를 다시 불러요.
 */
export type QualityMode = 'high' | 'light';
export type QualityChoice = 'auto' | QualityMode;

export interface Quality {
  mode: QualityMode;
  /** 화면 해상도 배율의 최대값과 최소값 (자동 조절은 이 사이에서) */
  maxPixelRatio: number;
  minPixelRatio: number;
  antialias: boolean;
  /** 모래 바닥 칸 수 (한 변) */
  sandSegments: number;
  /** 바위·모래 위 산호를 얼마나 남길지 (0~1). 산호 기둥 꼭대기 숲은 늘 그대로 */
  coralDensity: number;
  /** 산호 모양의 둥근 정도 (0이면 각지게) */
  coralDetail: 0 | 1;
  grassPerPatch: number;
  pebbles: number;
  particles: number;
  /** 바닥에 일렁이는 빛 그물 */
  caustics: boolean;
  /** 물고기 마릿수 배율 (종마다 최소 한 마리는 남겨요) */
  fishScale: number;
}

const PRESETS: Record<QualityMode, Omit<Quality, 'mode'>> = {
  high: {
    maxPixelRatio: 2,
    minPixelRatio: 1,
    antialias: true,
    sandSegments: 230,
    coralDensity: 1,
    coralDetail: 1,
    grassPerPatch: 140,
    pebbles: 160,
    particles: 1400,
    caustics: true,
    fishScale: 1,
  },
  light: {
    maxPixelRatio: 1.5,
    minPixelRatio: 0.75,
    antialias: false,
    sandSegments: 110,
    coralDensity: 0.55,
    coralDetail: 0,
    grassPerPatch: 70,
    pebbles: 80,
    particles: 700,
    caustics: false,
    fishScale: 0.5,
  },
};

/** 기기를 보고 고르기: 터치 화면이거나 메모리·코어가 적으면 가볍게 */
export function detectMode(): QualityMode {
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const cores = navigator.hardwareConcurrency;
  if (coarse) return 'light';
  if ((mem !== undefined && mem <= 4) || (cores !== undefined && cores <= 4)) return 'light';
  return 'high';
}

/** 30fps로 아끼기가 켜져 있는지 */
export const saverOn = () => save.saver ?? QUALITY.mode === 'light';

const mode: QualityMode = save.quality === 'auto' ? detectMode() : save.quality;
export const QUALITY: Quality = { mode, ...PRESETS[mode] };
