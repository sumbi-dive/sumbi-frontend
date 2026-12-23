import { FISH } from '../data';
import { todayGoals } from '../goals';
import { monthGain } from '../progress';
import { persist, save, today } from '../save';
import { SEA, SEASON, SEASON_TEXT, SUIT, TIME, WATER_TEMP, WEATHER } from '../seas';
import { eulReul, seasonKey } from '../season';

/**
 * 쉬는 시간에 해솔이 들려주는 이야기.
 * 방금 다이빙(깊이·올라온 모습·새 친구·사진), 오늘의 바다, 배운 수칙, 오늘의 목표를 보고
 * 지금 어울리는 말을 골라요. 최근에 들은 말은 한동안 다시 하지 않아요
 */
export interface TalkContext {
  depth: number;
  time: number;
  best: boolean;
  /** 숨 참기 기록을 넘었는지, 지난 기록보다 몇 초 더인지 */
  holdBest?: boolean;
  holdGain?: number;
  result: 'clean' | 'late' | 'blackout';
  /** 이번에 처음 만난 친구 */
  fish: string[];
  /** 이번에 찍은 것 */
  photos: string[];
  /** 오늘 몇 번째 다이빙인지 */
  today: number;
}

interface Line {
  id: string;
  text: string;
  /** 클수록 먼저 (같으면 섞어요) */
  weight: number;
}

/** 최근에 들은 말 (이만큼 기억해요) */
const HEARD_MAX = 40;

/** 배운 수칙을 해솔 말투로 다시 짚어요 */
const RULE_TIPS: Record<string, string> = {
  'equalize-early': '이퀄라이징은 귀가 아프기 전에 해요. 조금 내려갈 때마다 한 번씩.',
  contractions: '배가 꿀렁이는 건 몸이 보내는 신호예요. 참지 말고 돌아서요.',
  'last-meters': '올라올 때 마지막 몇 미터가 가장 조심할 곳이에요. 나는 늘 거기서 기다려요.',
  'no-hyperventilation': '숨을 몰아쉬면 오히려 위험해요. 길게 내쉬는 게 더 좋아요.',
  'dive-reflex': '얼굴이 물에 닿으면 심장이 천천히 뛰어요. 몸이 바다에 맞추는 거예요.',
  'no-chase': '물고기는 쫓으면 멀어지고, 가만히 있으면 다가와요.',
  'off-bottom': '바닥에 닿지 않게 살짝 떠 있으면 산호도 우리도 편해요.',
  freefall: '프리폴 땐 아무것도 안 해도 돼요. 바다가 데려가 줘요.',
  'camera-breath': '사진은 다음에도 찍을 수 있어요. 숨은 지금만 쉴 수 있고요.',
  rest: '물속에 있던 시간의 두 배는 쉬어요. 서두를 이유가 없어요.',
  'read-the-sea': '바다는 매일 달라요. 들어가지 않는 것도 좋은 결정이에요.',
};

/** 오늘의 바다 (시간·날씨·바다마다) */
function seaLines(): Line[] {
  const out: Line[] = [];
  // 계절이 바뀌고 처음: 수온과 슈트, 이 계절 바다 이야기 (계절마다 한 번)
  out.push({
    id: `season-${seasonKey(SEASON)}`,
    text: `${SEASON.name} 바다예요. 물은 ${WATER_TEMP}도, 그래서 ${SUIT.name}${eulReul(SUIT.name)} 입었어요.${SUIT.gloves ? ' 손이 시려서 장갑도 꼈어요.' : ''} ${SEASON_TEXT.hello}`,
    weight: 6,
  });
  // 계절 이야기는 계절이 뚜렷한 제주에서만
  if (SEA.id === 'jeju') SEASON.lines.forEach((text, i) => out.push({ id: `season-${SEASON.id}${i}`, text, weight: 1 }));
  // 계절 친구 이야기 (제주)
  const friends: Record<string, string> = {
    spring: '봄엔 자리돔 떼가 부쩍 늘어요. 제주 사람들은 이맘때 자리물회를 먹어요.',
    summer: '여름엔 보름달물해파리가 떠다녀요. 보이면 손을 몸에 붙이고 천천히 비켜 가요.',
    autumn: '가을엔 전갱이 떼가 찾아와요. 은빛이 한꺼번에 번쩍이면 그쪽을 봐요.',
    winter: '겨울엔 깊은 블루홀에 방어 떼가 몰려와요. 자리돔은 바위 틈에서 겨울을 나요.',
  };
  if (SEA.id === 'jeju') out.push({ id: `season-friend-${seasonKey(SEASON)}`, text: friends[SEASON.id], weight: 4 });
  if (TIME.id === 'sunset') out.push({ id: 'sea-sunset', text: '해가 수평선에 닿으면 물빛이 금색이 돼요. 이 시간 바다를 제일 좋아해요.', weight: 2 });
  if (TIME.id === 'night') out.push({ id: 'sea-night', text: '밤바다는 소리가 더 크게 들려요. 귀 기울이면 딱딱 새우 소리가 나요.', weight: 2 });
  if (TIME.id === 'day') out.push({ id: 'sea-day', text: '물 밑에서 올려다보면 햇빛이 커튼처럼 내려와요. 다음엔 한번 올려다봐요.', weight: 1 });
  if (WEATHER.id === 'rain') out.push({ id: 'sea-rain', text: '비 오는 날은 물속이 더 조용해요. 빗소리가 수면에만 머물러서요.', weight: 2 });
  if (WEATHER.id === 'cloudy') out.push({ id: 'sea-cloudy', text: '흐린 날은 눈이 덜 부셔서 물빛이 더 깊어 보여요.', weight: 1 });
  if (SEA.id === 'jeju')
    out.push(
      { id: 'sea-jeju', text: '제주 해녀 삼촌들은 숨 한 번에 1분 넘게 물질해요. 그래도 욕심내지 않는 게 먼저래요.', weight: 1 },
      { id: 'sea-jeju2', text: '제주 바다는 돌이 많아서 물고기 숨을 곳도 많아요.', weight: 1 },
    );
  else
    out.push(
      { id: 'sea-tropical', text: '산호는 아주 천천히 자라요. 한 해에 손가락 한 마디쯤이요.', weight: 1 },
      { id: 'sea-tropical2', text: '산호초 소리 들려요? 비늘돔이 산호를 갉아 먹는 소리예요.', weight: 1 },
    );
  return out;
}

/** 그냥 떠 있기: 하늘을 보며 해솔이 가끔 하는 말 (섞어서 차례로) */
export function floatTalk(): string[] {
  const lines = [
    '아무것도 하지 않아도 괜찮아요. 바다가 받쳐 주고 있어요.',
    '숨을 내쉴 때마다 어깨가 조금씩 내려가요.',
    '귀가 물에 잠기면 바다 소리만 남아요. 그 소리를 들어 봐요.',
    '물이 몸을 들어 올렸다 내려놓는 게 느껴져요? 그게 바다의 숨이에요.',
  ];
  if (TIME.id === 'day') lines.push('구름 하나 골라 봐요. 저건 꼭 가오리 같아요.', '눈을 감아도 햇빛이 눈꺼풀에 따뜻하게 닿아요.');
  if (TIME.id === 'sunset') lines.push('하늘이 바다랑 같은 색이 됐어요.', '해가 지는 동안 숨도 같이 느려져요.');
  if (TIME.id === 'night') lines.push('별이 이렇게 많은 줄 몰랐죠? 바다 위라 더 잘 보여요.', '밝은 별 하나를 보면서 숨을 길게 내쉬어 봐요.');
  if (WEATHER.id === 'rain') lines.push('빗방울이 얼굴에 톡톡 떨어지죠. 그것도 바다의 인사예요.');
  if (WEATHER.id === 'cloudy') lines.push('흐린 하늘은 눈이 편해요. 오래 올려다봐도 괜찮아요.');
  if (SEA.id === 'jeju') lines.push(SEASON.lines[0]);
  return lines
    .map((l) => ({ l, r: Math.random() }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.l);
}

/** 첫마디 할 말들을 모아 고르고, 들은 걸로 남겨요. 많아야 두 마디 */
export function restTalk(c: TalkContext): string[] {
  const heard = save.heard ?? [];
  const lines: Line[] = [];

  // 방금 다이빙
  if (c.result === 'blackout') lines.push({ id: '', text: '괜찮아요, 내가 옆에 있었어요. 오늘은 길게 쉬고, 다음엔 조금 덜 내려가요.', weight: 10 });
  else if (c.result === 'late') lines.push({ id: '', text: '올라오면 숨부터요. 후크 호흡 한 번이면 몸이 금방 알아들어요.', weight: 8 });
  else if (c.best) lines.push({ id: '', text: `오늘 가장 깊이 갔어요, ${c.depth.toFixed(1)}m! 그런데 숫자보다 편했는지가 더 중요해요.`, weight: 9 });
  else if (c.holdBest)
    lines.push({ id: '', text: `숨을 지난 기록보다 ${Math.round(c.holdGain ?? 0)}초 더 참았어요. 애써 버틴 게 아니라 편하게 늘어난 숨이라 더 좋아요.`, weight: 9 });
  else if (c.time >= 40) lines.push({ id: 'dive-long', text: '꽤 오래 있었어요. 그만큼 천천히, 푹 쉬어요.', weight: 3 });
  else
    lines.push(
      { id: 'dive-calm', text: '물속에서 편안해 보였어요. 그 느낌을 기억해 둬요.', weight: 2 },
      { id: 'dive-calm2', text: '내려가는 모습이 아까보다 부드러웠어요. 힘을 뺄수록 바다가 받아 줘요.', weight: 2 },
      { id: 'dive-calm3', text: '수면에서 내려다보니 줄 따라 천천히 가는 게 보였어요. 좋은 속도예요.', weight: 2 },
      { id: 'dive-calm4', text: '올라올 때 위를 보며 차분했어요. 그게 제일 어려운 거예요.', weight: 2 },
    );

  // 새 친구
  const sp = c.fish.map((id) => FISH.find((f) => f.id === id)).find(Boolean);
  if (sp) lines.push({ id: '', text: `아까 ${sp.name} 봤죠? ${sp.note.split(/(?<=[.!?요])\s/)[0]}`, weight: 7 });

  // 사진
  // 한 달 동안 늘어난 만큼 (늘었을 때만, 달마다 한 번)
  if (c.result === 'clean') {
    const g = monthGain(save.log);
    if (g.depth >= 0.5)
      lines.push({ id: `month-depth-${today().slice(0, 7)}`, text: `이번 달엔 지난달보다 ${g.depth.toFixed(1)}m 더 내려갔어요. 조금씩, 그게 제일 빨라요.`, weight: 5 });
    else if (g.hold >= 5)
      lines.push({ id: `month-hold-${today().slice(0, 7)}`, text: `이번 달엔 지난달보다 숨을 ${Math.round(g.hold)}초 더 참았어요. 몸이 바다에 익숙해지고 있어요.`, weight: 5 });
  }
  if (c.photos.includes('buddy')) lines.push({ id: '', text: '아까 나 찍었죠? 다음엔 같이 찍어요.', weight: 6 });
  else if (c.photos.length) lines.push({ id: '', text: '사진 잘 나왔어요? 사진첩에서 다시 보면 또 다르게 보여요.', weight: 4 });

  // 오늘의 목표 하나 남았을 때
  const goals = todayGoals();
  const left = goals.filter((g) => !save.goals?.done.includes(g.id));
  if (goals.length && left.length === 1) lines.push({ id: `goal-${left[0].id}`, text: `오늘 목표 하나 남았어요. ${left[0].title}. 서두르지 말고요.`, weight: 3 });

  // 배운 수칙 하나
  for (const id of save.rules) if (RULE_TIPS[id]) lines.push({ id: `rule-${id}`, text: RULE_TIPS[id], weight: 1.5 });

  // 오늘의 바다
  lines.push(...seaLines());
  // 하루에 한 번만 (오늘 날짜를 붙여 들은 걸로 남겨요)
  if (c.today >= 4) lines.push({ id: `many-${today()}`, text: `오늘 벌써 ${c.today}번째예요. 몸이 조금이라도 무거우면 오늘은 여기까지 해도 좋아요.`, weight: 5 });

  // 최근에 들은 말은 빼고, 무게 순 (같으면 섞어요)
  const pool = lines
    .filter((l) => !l.id || !heard.includes(l.id))
    .map((l) => ({ l, r: l.weight + Math.random() * 0.9 }))
    .sort((a, b) => b.r - a.r)
    .map((x) => x.l);
  const picked = pool.slice(0, 2);
  // 다 들은 말뿐이면, 가장 오래전에 들은 말부터 다시 해요
  if (picked.length < 2) {
    const old = lines.filter((l) => l.id && heard.includes(l.id) && !picked.includes(l)).sort((a, b) => heard.indexOf(a.id) - heard.indexOf(b.id));
    picked.push(...old.slice(0, 2 - picked.length));
  }
  const ids = picked.map((l) => l.id).filter(Boolean);
  if (ids.length) {
    save.heard = [...heard.filter((h) => !ids.includes(h)), ...ids].slice(-HEARD_MAX);
    persist();
  }
  return picked.map((l) => l.text);
}
