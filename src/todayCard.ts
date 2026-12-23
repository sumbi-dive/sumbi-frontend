import { seasonOf, tempOf } from './season';
import { SEAS, TIMES, WEATHERS, fishById } from './data';
import { RARE } from './sea/rare';
import { listPhotos, type Photo } from './photos';
import { dayKey, save, type LogEntry } from './save';
import { fishIcon } from './ui/fishIcon';

/**
 * 31단계 오늘의 카드: 그날 다녀온 바다를 세로 그림 한 장으로 (1080×1350, 인스타 세로 비율).
 * 그날 일지를 모아서 그려요: 다이빙 횟수, 가장 깊이 간 곳, 물속 시간, 처음 만난 친구, 드문 친구, 바다 지키기.
 * 그날 찍은 사진이 있으면 가장 마지막 사진을 가운데에 넣어요
 */

export const CARD_W = 1080;
export const CARD_H = 1350;
const FONT = `-apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Pretendard', 'Noto Sans KR', sans-serif`;

export interface DayStats {
  day: string;
  entries: LogEntry[];
  dives: number;
  maxDepth: number;
  /** 물속에 있었던 시간 합 (초) */
  sec: number;
  fish: string[];
  rare: string[];
  litter: number;
  corals: number;
  freed: boolean;
  /** 마지막으로 들어간 바다·시간·날씨 */
  sea: LogEntry['sea'];
  time: LogEntry['time'];
  weather: NonNullable<LogEntry['weather']>;
}

/** 그날 일지를 모아요. 그날 일지가 없으면 null */
export function dayStats(day = dayKey(new Date())): DayStats | null {
  const entries = save.log.filter((e) => dayKey(new Date(e.at)) === day);
  if (!entries.length) return null;
  const last = entries[entries.length - 1];
  const uniq = (xs: string[]) => [...new Set(xs)];
  return {
    day,
    entries,
    dives: entries.length,
    maxDepth: Math.max(...entries.map((e) => e.depth)),
    sec: entries.reduce((a, e) => a + (e.mode === 'float' ? 0 : e.sec), 0),
    fish: uniq(entries.flatMap((e) => e.fish)),
    rare: uniq(entries.flatMap((e) => e.rare ?? [])),
    litter: entries.reduce((a, e) => a + (e.litter ?? 0), 0),
    corals: entries.reduce((a, e) => a + (e.corals ?? 0), 0),
    freed: entries.some((e) => e.freed),
    sea: last.sea,
    time: last.time,
    weather: last.weather ?? 'clear',
  };
}

/** 그날 찍은 마지막 사진 (없으면 null) */
async function dayPhoto(day: string): Promise<Photo | null> {
  try {
    const all = await listPhotos();
    const mine = all.filter((p) => dayKey(new Date(p.at)) === day).sort((a, b) => b.at - a.at);
    return mine[0] ?? null;
  } catch {
    return null;
  }
}

/** 바다·시간대에 맞는 배경 색 (위 → 아래) */
function palette(s: DayStats): [string, string, string] {
  if (s.time === 'night') return ['#0b1a33', '#0d2a45', '#061321'];
  if (s.time === 'sunset') return s.sea === 'jeju' ? ['#f2a47a', '#3d6e8f', '#13324a'] : ['#f7b883', '#3f9bb5', '#0f4a66'];
  return s.sea === 'jeju' ? ['#8fc6d8', '#2f7795', '#123a52'] : ['#a6e4ee', '#2aa3bf', '#0b5675'];
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = src;
  });
}

/** 도감 물고기 그림(SVG)을 그림으로 */
function fishImage(id: string): Promise<HTMLImageElement> | null {
  const sp = fishById(id);
  if (!sp) return null;
  const svg = fishIcon(sp, true).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120" ');
  return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

/** 한 줄에 다 안 들어가면 끝을 줄여요 */
function fit(g: CanvasRenderingContext2D, text: string, max: number) {
  if (g.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && g.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

const fmtTime = (sec: number) => (sec >= 60 ? `${Math.floor(sec / 60)}분 ${Math.round(sec % 60)}초` : `${Math.round(sec)}초`);

/** 오늘의 카드를 그려요 (PNG). 그날 일지가 없으면 null */
export async function drawTodayCard(day?: string): Promise<{ blob: Blob; stats: DayStats } | null> {
  const s = dayStats(day);
  if (!s) return null;
  const c = document.createElement('canvas');
  c.width = CARD_W;
  c.height = CARD_H;
  const g = c.getContext('2d')!;
  const [top, mid, bottom] = palette(s);
  const bg = g.createLinearGradient(0, 0, 0, CARD_H);
  bg.addColorStop(0, top);
  bg.addColorStop(0.45, mid);
  bg.addColorStop(1, bottom);
  g.fillStyle = bg;
  g.fillRect(0, 0, CARD_W, CARD_H);
  // 물속 빛줄기
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 5; i++) {
    const x = 160 + i * 190;
    const grd = g.createLinearGradient(x, 0, x + 120, 900);
    grd.addColorStop(0, 'rgba(255,255,255,0.10)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 70, 0);
    g.lineTo(x + 220, 900);
    g.lineTo(x + 90, 900);
    g.fill();
  }
  g.restore();

  const sea = SEAS.find((x) => x.id === s.sea)!;
  const time = TIMES.find((x) => x.id === s.time)!;
  const weather = WEATHERS.find((x) => x.id === s.weather)!;
  const date = new Date(`${s.day}T12:00:00`);
  const dayName = '일월화수목금토'[date.getDay()];
  const pad = 72;

  // 머리: 숨비 · 날짜 · 오늘의 바다
  g.fillStyle = '#fff';
  g.textBaseline = 'alphabetic';
  g.font = `800 34px ${FONT}`;
  g.globalAlpha = 0.85;
  g.fillText('숨비 · 오늘의 바다', pad, 104);
  g.globalAlpha = 1;
  g.font = `800 76px ${FONT}`;
  g.fillText(`${date.getMonth() + 1}월 ${date.getDate()}일 ${dayName}요일`, pad, 192);
  g.font = `600 36px ${FONT}`;
  g.globalAlpha = 0.92;
  const season = seasonOf(date);
  const where = `${season.icon} ${season.name} ${tempOf(season, sea.id)}°C  ·  ${sea.icon} ${sea.name}  ·  ${time.icon} ${time.name}  ·  ${weather.icon} ${weather.name}`;
  // 길면 글자를 줄여 한 줄에 맞춰요
  for (let size = 36; size > 26 && g.measureText(where).width > CARD_W - pad * 2; size -= 2) g.font = `600 ${size - 2}px ${FONT}`;
  g.fillText(where, pad, 250);
  g.globalAlpha = 1;

  // 가운데: 그날 사진 (없으면 바다 그림)
  const px = pad;
  const py = 290;
  const pw = CARD_W - pad * 2;
  // 아래에 숫자 셋과 세 줄이 들어갈 만큼만 (사진은 가운데를 잘라 채워요)
  const ph = 600;
  g.save();
  roundRect(g, px, py, pw, ph, 36);
  g.clip();
  const photo = await dayPhoto(s.day);
  let caption = '';
  if (photo) {
    const url = URL.createObjectURL(photo.blob);
    try {
      const img = await loadImage(url);
      // 가운데를 잘라 칸을 꽉 채워요 (사진은 4:3, 칸은 더 넓어요)
      const scale = Math.max(pw / img.width, ph / img.height);
      const sw = pw / scale;
      const sh = ph / scale;
      g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, px, py, pw, ph);
      caption = `📷 ${photo.subject.name} · ${photo.depth.toFixed(1)}m`;
    } finally {
      URL.revokeObjectURL(url);
    }
  } else {
    const deep = g.createLinearGradient(0, py, 0, py + ph);
    deep.addColorStop(0, 'rgba(255,255,255,0.22)');
    deep.addColorStop(1, 'rgba(0,20,35,0.35)');
    g.fillStyle = deep;
    g.fillRect(px, py, pw, ph);
    // 그날 만난 친구들이 헤엄쳐요 (없으면 도감 첫 친구 대신 큰 물방울)
    const ids = [...s.fish].slice(0, 5);
    const imgs = (await Promise.all(ids.map((id) => fishImage(id)).filter(Boolean))) as HTMLImageElement[];
    imgs.forEach((img, i) => {
      const w = 300 - i * 30;
      const x = px + 80 + ((i * 260) % (pw - 300));
      const y = py + 70 + ((i * 150) % (ph - 220));
      g.drawImage(img, x, y, w, w * 0.6);
    });
    g.fillStyle = 'rgba(255,255,255,0.35)';
    for (let i = 0; i < 26; i++) {
      const r = 4 + ((i * 37) % 14);
      g.beginPath();
      // 늘 같은 자리지만 한 줄로 늘어서지 않게 흩어요
      const hx = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      const hy = Math.abs(Math.sin(i * 78.233) * 12543.123) % 1;
      g.arc(px + hx * pw, py + hy * ph, r, 0, Math.PI * 2);
      g.fill();
    }
    if (!imgs.length) {
      g.font = `200px ${FONT}`;
      g.textAlign = 'center';
      g.fillStyle = '#fff';
      g.fillText(sea.icon, px + pw / 2, py + ph / 2 + 70);
      g.textAlign = 'left';
    }
  }
  g.restore();
  if (caption) {
    g.font = `600 30px ${FONT}`;
    const tw = g.measureText(caption).width;
    g.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(g, px + 24, py + ph - 76, tw + 40, 52, 26);
    g.fill();
    g.fillStyle = '#fff';
    g.fillText(caption, px + 44, py + ph - 39);
  }

  // 숫자 셋
  const sy = py + ph + 32;
  const boxes: [string, string][] = [
    [`${s.dives}번`, '들어갔어요'],
    [`${s.maxDepth.toFixed(1)}m`, '가장 깊이'],
    [fmtTime(s.sec), '물속에서'],
  ];
  const bw = (pw - 2 * 20) / 3;
  boxes.forEach(([v, label], i) => {
    const bx = px + i * (bw + 20);
    g.fillStyle = 'rgba(255,255,255,0.16)';
    roundRect(g, bx, sy, bw, 140, 28);
    g.fill();
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.font = `800 ${v.length > 6 ? 46 : 56}px ${FONT}`;
    g.fillText(v, bx + bw / 2, sy + 72);
    g.font = `500 28px ${FONT}`;
    g.globalAlpha = 0.85;
    g.fillText(label, bx + bw / 2, sy + 114);
    g.globalAlpha = 1;
    g.textAlign = 'left';
  });

  // 오늘 만난 친구 · 드문 친구 · 바다 지키기 (있는 것만 한 줄씩)
  let ly = sy + 140 + 72;
  const line = (text: string) => {
    if (ly > CARD_H - 96) return;
    g.font = `600 36px ${FONT}`;
    g.fillStyle = '#fff';
    g.fillText(fit(g, text, pw), px, ly);
    ly += 56;
  };
  const rareNames = s.rare.map((id) => RARE.find((r) => r.id === id)).filter(Boolean).map((r) => `${r!.icon} ${r!.name}`);
  if (rareNames.length) line(`✨ 드문 친구  ${rareNames.join(' · ')}`);
  const fishNames = s.fish.map((id) => fishById(id)?.name).filter(Boolean) as string[];
  if (fishNames.length) line(`🐠 처음 만난 친구  ${fishNames.join(' · ')}`);
  const care = [s.litter ? `쓰레기 ${s.litter}개 주움` : '', s.corals ? `산호 ${s.corals}조각 심음` : '', s.freed ? '거북을 풀어 줌' : ''].filter(Boolean);
  if (care.length) line(`🪸 바다 지키기  ${care.join(' · ')}`);
  if (!rareNames.length && !fishNames.length && !care.length) line('🫧 천천히 숨 쉬고 다녀왔어요');

  // 발: 도감 수와 해솔
  g.font = `500 28px ${FONT}`;
  g.globalAlpha = 0.8;
  g.fillStyle = '#fff';
  g.fillText(`도감 ${save.fish.length}종 · 해솔과 함께`, px, CARD_H - 44);
  g.textAlign = 'right';
  g.fillText('sumbi 🫧', CARD_W - pad, CARD_H - 44);
  g.textAlign = 'left';
  g.globalAlpha = 1;

  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
  return blob ? { blob, stats: s } : null;
}
