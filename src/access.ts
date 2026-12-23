import { save } from './save';

/**
 * 30단계 편하게 하기 (접근성).
 * - 글자 크기: 메뉴·카드 글자를 한꺼번에 키워요 (body[data-text])
 * - 자막 크게: 물속에서 읽는 한 줄 안내·해솔 말·알림을 크고 진하게 (body[data-captions])
 * - 소리 자막: 고래 노래·귀 울림·꿀렁 같은 소리를 화면에 한 줄로 (소리를 끄면 저절로 켜져요)
 * - 대비 높이기: 반투명 판을 진하게, 흐린 글자를 진하게 (body[data-contrast])
 * - 움직임 줄이기: 화면 흔들림·너울·물방울·번쩍임을 약하게 (body[data-calm]).
 *   처음엔 기기의 "동작 줄이기" 설정을 따라가요
 */

export type TextSize = 'normal' | 'large' | 'xlarge';
export const TEXT_SIZES: { id: TextSize; name: string }[] = [
  { id: 'normal', name: '보통' },
  { id: 'large', name: '크게' },
  { id: 'xlarge', name: '아주 크게' },
];

/** 움직임 배율: 1이면 그대로, 움직임 줄이기면 작게 */
export const MOTION = { k: 1 };

const osCalm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** 움직임 줄이기가 켜져 있는지 (정하지 않았으면 기기 설정을 따라요) */
export const calmOn = () => save.calm ?? osCalm();

/** 소리 자막을 보일지: 켜 두었거나, 소리를 꺼 두었으면 저절로 */
export const soundCaptionsOn = () => !!save.soundCaptions || save.muted;

/** 저장된 설정을 화면에 반영해요 */
export function applyAccess() {
  const b = document.body;
  b.dataset.text = save.textSize ?? 'normal';
  b.dataset.captions = save.bigCaptions ? 'big' : '';
  b.dataset.contrast = save.contrast ? 'high' : '';
  const calm = calmOn();
  b.dataset.calm = calm ? 'on' : '';
  MOTION.k = calm ? 0.2 : 1;
}
