import { SEAS, type Sea } from './data';
import { save } from './save';

/**
 * 지금 고른 바다. 산호초는 처음에 한 번 만들어 두는 거라,
 * 바다를 바꾸면 화질처럼 페이지를 다시 불러요.
 */
export const SEA: Sea = SEAS.find((s) => s.id === save.sea) ?? SEAS[0];
