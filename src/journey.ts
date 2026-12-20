import { QUALITY, saverOn } from './quality';
import { SEA, TIME, WEATHER } from './seas';
import { save } from './save';

/**
 * 이번 접속에서 어디까지 해봤는지 (의견에 자동으로 붙여요).
 * 이름·연락처 같은 개인 정보는 없고, 게임 안에서 일어난 일만 세요.
 */
export const STEPS = ['첫 화면', '브리드업', '입수', '바닥 도착', '수면 도착', '프로토콜 완료'] as const;

export const journey = {
  /** 프리다이빙에서 가장 멀리 간 단계 (STEPS의 번호) */
  furthest: 0,
  dives: 0,
  pains: 0,
  blackouts: 0,
  /** 몰아쉬기로 브리드업이 처음부터 다시 시작된 횟수 */
  hyper: 0,
  /** 수면 프로토콜을 15초 넘겨 마친 횟수 */
  lateProtocol: 0,
  funDives: 0,
  startedAt: performance.now(),
  /** 최근 프레임 간격으로 잰 fps */
  fps: 0,
};

export function reach(step: number) {
  journey.furthest = Math.max(journey.furthest, step);
}

/** fps는 화면이 보일 때 매 프레임 불러요 (튀는 값은 빼고 부드럽게) */
export function sampleFrame(dt: number) {
  if (dt <= 0 || dt > 0.25) return;
  const f = 1 / dt;
  journey.fps = journey.fps ? journey.fps + (f - journey.fps) * 0.05 : f;
}

function deviceKind() {
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const ua = navigator.userAgent;
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : '기타';
  return `${coarse ? '터치' : '마우스'} · ${os}`;
}

/** 의견에 붙일 한 묶음의 글 */
export function playInfo() {
  const min = Math.round((performance.now() - journey.startedAt) / 60000);
  return [
    `이번 접속: ${min}분 · 프리다이빙 ${journey.dives}번 · 펀다이빙 ${journey.funDives}번`,
    `가장 멀리 간 단계: ${STEPS[journey.furthest]}`,
    `귀 통증 ${journey.pains} · 블랙아웃 ${journey.blackouts} · 몰아쉬기 ${journey.hyper} · 프로토콜 늦음 ${journey.lateProtocol}`,
    `누적: 다이빙 ${save.dives}번 · 최고 ${save.maxDepth.toFixed(1)}m · 도감 ${save.fish.length} · 수칙 ${save.rules.length} · 펀다이빙 ${Math.round(save.funTime / 60)}분`,
    `기기: ${deviceKind()} · 화면 ${window.innerWidth}×${window.innerHeight} · 화질 ${QUALITY.mode}${saverOn() ? ' (30fps)' : ''} · 약 ${Math.round(journey.fps)}fps`,
    `설정: 바다 ${SEA.name} · 시간 ${TIME.name} · 날씨 ${WEATHER.name} · 안내 자막 ${save.guide ? '켬' : '끔'}${window.matchMedia('(pointer: coarse)').matches ? ` · 기울이기 ${save.gyro ? '켬' : '끔'}` : ''}`,
  ].join('\n');
}
