import { FEEDBACK_FORM } from '../feedback.config';
import { playInfo } from '../journey';

/**
 * 의견 남기기 창.
 * 구글 폼 주소가 있으면 게임을 떠나지 않고 바로 보내고, 없으면 내용을 복사해요.
 * 질문은 짧게 넷, 플레이 기록은 자동으로 붙여요 (보내기 전에 펼쳐 볼 수 있어요).
 */
const AGAIN = ['예', '글쎄요', '아니요'] as const;
const DEVICES = ['PC', '폰', '태블릿'] as const;

const canSend = () => Boolean(FEEDBACK_FORM.action && FEEDBACK_FORM.fields.again);

export function openFeedback() {
  if (document.querySelector('.overlay-card.feedback')) return;
  const info = playInfo();
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const guessDevice = !coarse ? 'PC' : Math.min(window.innerWidth, window.innerHeight) >= 700 ? '태블릿' : '폰';
  const chips = (name: string, list: readonly string[], picked = '') =>
    list.map((v) => `<label><input type="radio" name="${name}" value="${v}" ${v === picked ? 'checked' : ''} /><b>${v}</b></label>`).join('');

  const el = document.createElement('div');
  el.className = 'overlay-card feedback';
  el.innerHTML = `
    <form class="card fb">
      <p class="kicker">의견 남기기</p>
      <h2>어땠어요?</h2>
      <p class="q">한 번 더 하고 싶어요?</p>
      <div class="chips-row">${chips('again', AGAIN)}</div>
      <p class="q">어디서 막히거나 헷갈렸어요?</p>
      <textarea name="stuck" rows="3" placeholder="예: 브리드업에서 언제 눌러야 할지 몰랐어요"></textarea>
      <p class="q">가장 좋았던 순간은?</p>
      <textarea name="best" rows="2" placeholder="예: 물고기가 마스크 앞까지 왔을 때"></textarea>
      <p class="q">어떤 기기로 했어요?</p>
      <div class="chips-row">${chips('device', DEVICES, guessDevice)}</div>
      <details class="info"><summary>같이 보내는 플레이 기록</summary><pre></pre></details>
      <p class="fb-msg" aria-live="polite"></p>
      <div class="fb-btns">
        <button type="button" class="fb-close">닫기</button>
        <button type="submit" class="start">${canSend() ? '보내기' : '복사하기'}</button>
      </div>
      ${canSend() ? '' : '<p class="fb-note">복사한 뒤 카톡이나 메시지로 붙여 보내 주세요.</p>'}
    </form>`;
  el.querySelector('pre')!.textContent = info;
  document.getElementById('hud')!.appendChild(el);

  const form = el.querySelector('form')!;
  const msg = el.querySelector<HTMLElement>('.fb-msg')!;
  const close = () => el.remove();
  el.querySelector('.fb-close')!.addEventListener('click', close);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const answers = {
      again: String(data.get('again') ?? ''),
      stuck: String(data.get('stuck') ?? '').trim(),
      best: String(data.get('best') ?? '').trim(),
      device: String(data.get('device') ?? ''),
      info,
    };
    if (!answers.again && !answers.stuck && !answers.best) {
      msg.textContent = '한 가지만이라도 답해 주세요.';
      return;
    }
    const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
    submit.disabled = true;

    if (canSend()) {
      const body = new URLSearchParams();
      for (const [key, entry] of Object.entries(FEEDBACK_FORM.fields)) {
        if (entry) body.append(entry, answers[key as keyof typeof answers]);
      }
      try {
        // 구글 폼은 다른 사이트에서 보낸 답의 결과를 알려주지 않아요 (no-cors). 보내지기만 하면 돼요
        await fetch(FEEDBACK_FORM.action, { method: 'POST', mode: 'no-cors', body });
        msg.textContent = '고마워요! 잘 받았어요.';
        setTimeout(close, 1400);
        return;
      } catch {
        msg.textContent = '보내지 못했어요. 대신 복사해 둘게요.';
      }
    }

    const text = [
      '[숨비 의견]',
      `한 번 더: ${answers.again || '-'}`,
      `막힌 곳: ${answers.stuck || '-'}`,
      `좋았던 순간: ${answers.best || '-'}`,
      `기기: ${answers.device || '-'}`,
      '',
      info,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      msg.textContent = '복사했어요. 카톡이나 메시지로 붙여 보내 주세요.';
    } catch {
      // 복사가 막힌 브라우저: 글을 보여주고 직접 복사하게
      el.querySelector('pre')!.textContent = text;
      el.querySelector('details')!.open = true;
      msg.textContent = '자동 복사가 막혀 있어요. 아래 글을 길게 눌러 복사해 주세요.';
    }
    submit.disabled = false;
  });
}
