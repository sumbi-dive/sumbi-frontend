import type { FishSpecies } from '../data';

/**
 * 도감에 쓰는 작은 물고기 그림 (SVG). 3D 물고기와 같은 색 데이터로 그려요.
 * 아직 못 만난 물고기는 회색 실루엣이에요.
 * 몸 윤곽(shape)과 꼬리(tailShape)를 3D와 같은 이름으로 골라요.
 */
export function fishIcon(sp: FishSpecies, known: boolean): string {
  const L = sp.look;
  const gray = '#c3ccd1';
  const c = (v: string | undefined, fallback: string) => (known ? (v ?? fallback) : gray);
  const id = `f-${sp.id}-${known ? 1 : 0}`;
  const svg = (inner: string) => `<svg viewBox="0 0 100 60" aria-hidden="true">${inner}</svg>`;
  const clip = (path: string, inner: string) =>
    known ? `<clipPath id="${id}"><path d="${path}"/></clipPath><g clip-path="url(#${id})">${inner}</g>` : '';
  const dots = (xs: number[], ys: number[], r: number, color: string) =>
    xs.flatMap((x, i) => ys.map((y, j) => `<circle cx="${x + (j % 2) * 3}" cy="${y + (i % 2) * 2}" r="${r}" fill="${color}"/>`)).join('');

  if (sp.shape === 'jelly') {
    // 해파리: 얕은 우산과 속의 네잎 무늬, 가는 촉수, 하늘거리는 입팔
    const tent = [28, 36, 44, 56, 64, 72].map((x) => `<path d="M${x} 30 q${x < 50 ? -3 : 3} 12 0 24" stroke="${c(L.belly, gray)}" stroke-width="1.2" fill="none" opacity="0.8"/>`).join('');
    const arms = [44, 50, 56].map((x, i) => `<path d="M${x} 30 q${i - 1 ? 6 : -6} 10 ${i - 1} 22" stroke="${c(L.body, gray)}" stroke-width="3" fill="none" stroke-linecap="round" opacity="0.9"/>`).join('');
    const clover = [36, 46, 56].map((x) => `<path d="M${x + 1} 22 a4 4 0 1 1 6 0" stroke="${L.fin}" stroke-width="2.2" fill="none"/>`).join('');
    return svg(`
      ${tent}${arms}
      <path d="M22 31 Q24 6 50 6 Q76 6 78 31 Q50 26 22 31 Z" fill="${c(L.body, gray)}" opacity="${known ? 0.85 : 1}"/>
      ${known ? clover : ''}`);
  }

  if (sp.shape === 'lobster') {
    // 닭새우: 옆에서 본 등딱지와 마디 꼬리, 앞으로 길게 뻗은 더듬이
    const legs = [44, 52, 60, 68].map((x) => `<path d="M${x} 40 l-3 9" stroke="${c(L.fin, gray)}" stroke-width="2.2" stroke-linecap="round"/>`).join('');
    const segs = [14, 23, 32].map((x, i) => `<ellipse cx="${x + 4}" cy="${36 + i * -0.5}" rx="6" ry="${6 - i * 0.3}" fill="${c(i % 2 ? L.body : L.mark, gray)}" opacity="${known && i % 2 === 0 ? 0.9 : 1}"/>`).join('');
    return svg(`
      ${legs}
      <path d="M4 40 l8 -8 l2 10 Z" fill="${c(L.body, gray)}"/>
      ${segs}
      <ellipse cx="58" cy="33" rx="22" ry="10" fill="${c(L.body, gray)}"/>
      <path d="M76 30 Q90 18 99 6 M76 32 Q92 26 99 22" stroke="${c(L.body, gray)}" stroke-width="2.6" fill="none" stroke-linecap="round"/>
      ${known ? `<circle cx="74" cy="29" r="2" fill="#16202a"/><path d="M48 26 l3 -5 M58 24 l3 -5" stroke="${L.mark}" stroke-width="2" stroke-linecap="round"/>` : ''}`);
  }

  if (sp.shape === 'shell') {
    // 소라: 둥근 몸, 뾰족한 꼭대기, 어깨의 뿔
    const horns = [26, 36, 64, 74].map((x, i) => `<path d="M${x} ${i % 3 ? 30 : 34} l${x < 50 ? -6 : 6} -6" stroke="${c(L.body, gray)}" stroke-width="3.2" stroke-linecap="round"/>`).join('');
    return svg(`
      ${horns}
      <path d="M50 6 L60 24 L40 24 Z" fill="${c(L.fin, gray)}"/>
      <ellipse cx="50" cy="38" rx="24" ry="16" fill="${c(L.body, gray)}"/>
      ${known ? `<path d="M30 34 Q50 26 70 34 M32 42 Q50 34 68 42" stroke="${L.fin}" stroke-width="2" fill="none"/><ellipse cx="56" cy="46" rx="8" ry="5" fill="${L.belly}"/>` : ''}`);
  }

  if (sp.shape === 'feather') {
    // 갯고사리: 위로 활짝 편 깃털 팔
    const arms = Array.from({ length: 9 }, (_, k) => {
      const a = Math.PI * (0.08 + (k / 8) * 0.84);
      const x = 50 - Math.cos(a) * 40;
      const y = 50 - Math.sin(a) * 42;
      const mx = 50 - Math.cos(a) * 18;
      const my = 46 - Math.sin(a) * 30;
      return `<path d="M50 50 Q${mx.toFixed(1)} ${my.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}" stroke="${c(k % 2 ? L.body : L.fin, gray)}" stroke-width="3.4" fill="none" stroke-linecap="round" stroke-dasharray="${known ? '2 1.2' : 'none'}"/>`;
    }).join('');
    return svg(`${arms}<ellipse cx="50" cy="51" rx="7" ry="4.5" fill="${c(L.belly, gray)}"/>`);
  }

  if (sp.shape === 'cuttle') {
    // 갑오징어: 길쭉한 몸과 둘레 지느러미, 앞으로 모은 다리
    const body = 'M14 30 C14 20 30 17 56 18 C66 18 72 22 72 30 C72 38 66 42 56 42 C30 43 14 40 14 30 Z';
    const stripes = known && L.stripes ? [24, 32, 40, 48, 56].map((x) => `<path d="M${x} 20 q3 5 0 10" stroke="${L.stripes}" stroke-width="2.2" fill="none"/>`).join('') : '';
    return svg(`
      <path d="M10 30 C10 14 34 11 60 13 C66 14 70 20 70 30 C70 40 66 46 60 47 C34 49 10 46 10 30 Z" fill="${c(L.fin, gray)}"/>
      <path d="${body}" fill="${c(L.body, gray)}"/>
      ${clip(body, stripes)}
      <path d="M72 26 Q86 24 96 26 M72 30 Q88 30 98 31 M72 34 Q86 36 96 36" stroke="${c(L.belly, gray)}" stroke-width="3.2" fill="none" stroke-linecap="round"/>
      ${known ? `<circle cx="66" cy="25" r="3.2" fill="${L.belly}"/><path d="M64.5 25 h3" stroke="#16202a" stroke-width="1.6"/>` : ''}`);
  }

  if (sp.id === 'spanishdancer') {
    // 스페니시댄서: 하얀 테두리가 물결치는 붉은 치마
    const skirt = 'M8 32 Q14 14 30 18 Q40 8 52 16 Q66 8 74 20 Q90 20 92 32 Q90 44 74 44 Q66 54 52 46 Q40 54 30 44 Q14 48 8 32 Z';
    return svg(`
      <path d="${skirt}" fill="${c(L.mark, gray)}"/>
      <path d="${skirt}" fill="${c(L.body, gray)}" transform="translate(50 31) scale(0.86) translate(-50 -31)"/>
      ${known ? `<path d="M76 26 l6 -6 M78 30 l7 -3" stroke="${L.mark}" stroke-width="2.4" stroke-linecap="round"/><circle cx="22" cy="31" r="4" fill="${L.belly}"/>` : ''}`);
  }

  if (sp.crawler) {
    // 갯민숭달팽이: 길쭉한 몸, 등에 주황 장식
    const frills = known
      ? [28, 40, 52, 64, 76].map((x) => `<circle cx="${x}" cy="31" r="4" fill="${L.fin}"/>`).join('')
      : '';
    return svg(`
      <path d="M12 44 C16 30 40 28 60 30 C78 31 90 36 92 44 Z" fill="${c(L.body, gray)}"/>
      <path d="M12 44 C30 40 70 40 92 44 Z" fill="${c(L.belly, gray)}"/>
      ${frills}
      <path d="M84 33 l6 -9 M88 35 l8 -7" stroke="${c(L.fin, gray)}" stroke-width="3" stroke-linecap="round"/>`);
  }

  if (sp.shape === 'ray') {
    // 가오리: 위에서 본 둥근 원반과 긴 꼬리
    const disc = 'M14 30 C14 12 30 8 44 8 C58 8 74 14 74 30 C74 46 58 52 44 52 C30 52 14 48 14 30 Z';
    return svg(`
      <path d="M72 30 Q86 32 98 40" stroke="${c(L.tail, gray)}" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="${disc}" fill="${c(L.body, gray)}"/>
      ${clip(disc, dots([24, 34, 44, 54, 64], [16, 26, 36, 46], 2.4, L.spots ?? '#3a9cff'))}
      ${known ? '<circle cx="24" cy="24" r="2.2" fill="#16202a"/><circle cx="24" cy="36" r="2.2" fill="#16202a"/>' : ''}`);
  }

  if (sp.shape === 'otter') {
    // 해달: 물 위에 배를 내놓고 누워서, 앞발을 가슴에 모아요
    return svg(`
      <path d="M2 44 Q25 40 50 44 T98 44" stroke="${known ? '#9fd3e6' : gray}" stroke-width="3" fill="none" stroke-linecap="round"/>
      <ellipse cx="46" cy="38" rx="30" ry="9" fill="${c(L.body, gray)}"/>
      <ellipse cx="46" cy="33" rx="22" ry="4" fill="${c(L.belly, gray)}"/>
      <path d="M16 36 q-8 -6 -12 -10 q4 -1 6 2 q1 -4 4 -3 Z" fill="${c(L.body, gray)}"/>
      <circle cx="80" cy="31" r="10" fill="${c(L.fin, gray)}"/>
      <ellipse cx="56" cy="29" rx="6" ry="4" fill="${c(L.body, gray)}"/>
      ${known ? `<circle cx="84" cy="26" r="1.6" fill="#16202a"/><circle cx="88" cy="30" r="2" fill="#16202a"/>` : ''}`);
  }

  if (sp.shape === 'octopus') {
    // 문어: 둥근 외투막과 바닥에 펼친 다리
    const arms = [-40, -22, -6, 8, 24, 40]
      .map((dx, k) => `<path d="M50 40 q${dx * 0.5} 8 ${dx} ${10 + (k % 2) * 4} q${dx * 0.2} 4 ${dx * 0.1 + 4} -2" stroke="${c(L.body, gray)}" stroke-width="5" fill="none" stroke-linecap="round"/>`)
      .join('');
    return svg(`
      ${arms}
      <ellipse cx="50" cy="24" rx="17" ry="18" fill="${c(L.body, gray)}"/>
      <ellipse cx="50" cy="40" rx="14" ry="6" fill="${c(L.body, gray)}"/>
      ${known ? `<circle cx="43" cy="36" r="3.4" fill="${L.belly}"/><circle cx="57" cy="36" r="3.4" fill="${L.belly}"/><rect x="41.5" y="35" width="3" height="1.6" fill="#16202a"/><rect x="55.5" y="35" width="3" height="1.6" fill="#16202a"/>` : ''}`);
  }

  if (sp.shape === 'urchin') {
    // 성게: 납작한 몸에 사방으로 뻗은 가시
    const spines = Array.from({ length: 22 }, (_, k) => {
      const a = Math.PI + (k / 21) * Math.PI;
      return `<path d="M50 42 l${(Math.cos(a) * 34).toFixed(1)} ${(Math.sin(a) * 26).toFixed(1)}" stroke="${c(L.fin, gray)}" stroke-width="2" stroke-linecap="round"/>`;
    }).join('');
    return svg(`${spines}<ellipse cx="50" cy="44" rx="18" ry="11" fill="${c(L.body, gray)}"/>`);
  }

  if (sp.shape === 'eel') {
    // 곰치: 물결치는 긴 몸
    const path = 'M88 28 C74 40 62 18 48 30 C34 42 22 18 8 32';
    return svg(`
      <path d="${path}" stroke="${c(L.body, gray)}" stroke-width="12" fill="none" stroke-linecap="round"/>
      ${known ? `<path d="${path}" stroke="${L.spots}" stroke-width="10" fill="none" stroke-linecap="round" stroke-dasharray="2 5" opacity="0.6"/>` : ''}
      <path d="M86 23 L97 25 L92 29 L97 33 L86 34 Z" fill="${c(L.body, gray)}"/>
      ${known ? '<circle cx="88" cy="26" r="1.8" fill="#16202a"/>' : ''}`);
  }

  // 몸 크기와 모양
  const shape = sp.shape;
  const tall = shape === 'disc' ? 1.75 : shape === 'round' ? 1.4 : shape === 'box' ? 1.3 : shape === 'slim' ? 0.55 : sp.tall ? 1.35 : 1;
  const ry = 15 * tall;
  const roundish = shape === 'round' || shape === 'box';
  const x0 = shape === 'slim' ? 8 : roundish ? 24 : 18;
  const x1 = shape === 'slim' ? 82 : roundish ? 74 : 78;
  const top = 30 - ry * (roundish ? 0.8 : 1);
  const bottom = 30 + ry * (roundish ? 0.8 : 1);
  const body =
    shape === 'box'
      ? `M${x0 + 4} ${top} L${x1 - 6} ${top} Q${x1} ${top} ${x1} 30 Q${x1} ${bottom} ${x1 - 6} ${bottom} L${x0 + 4} ${bottom} Q${x0 - 2} 30 ${x0 + 4} ${top} Z`
      : shape === 'round'
        ? `M${x0} 30 C${x0} ${30 - ry} ${x1} ${30 - ry} ${x1} 30 C${x1} ${30 + ry} ${x0} ${30 + ry} ${x0} 30 Z`
        : `M${x0} 30 C${x0 + 8} ${30 - ry * 1.3} ${x1 - 14} ${30 - ry * 1.3} ${x1} 30 C${x1 - 14} ${30 + ry * 1.3} ${x0 + 8} ${30 + ry * 1.3} ${x0} 30 Z`;
  const parts: string[] = [];
  if (sp.hump) parts.push(`<ellipse cx="${x0 + 10}" cy="${30 - ry * 0.75}" rx="9" ry="8" fill="${c(L.body, gray)}"/>`);
  const tailC = c(L.tail ?? L.fin, gray);
  const finC = c(L.fin, gray);
  const tx = x1 - 2;
  const th = Math.min(ry, 18);
  // 꼬리
  switch (sp.tailShape ?? 'fork') {
    case 'round':
      parts.push(`<path d="M${tx} 30 L${tx + 12} ${30 - th * 0.7} Q${tx + 20} 30 ${tx + 12} ${30 + th * 0.7} Z" fill="${tailC}"/>`);
      break;
    case 'fan':
      parts.push(`<path d="M${tx} 30 L${tx + 18} ${30 - th} Q${tx + 14} 30 ${tx + 18} ${30 + th} Z" fill="${tailC}"/>`);
      break;
    case 'lunate':
      parts.push(`<path d="M${tx} 30 L${tx + 18} ${30 - th * 1.1} Q${tx + 8} 30 ${tx + 18} ${30 + th * 1.1} Z" fill="${tailC}"/>`);
      break;
    default:
      parts.push(`<path d="M${tx} 30 L${tx + 16} ${30 - th * 0.9} L${tx + 12} 30 L${tx + 16} ${30 + th * 0.9} Z" fill="${tailC}"/>`);
  }
  // 등지느러미
  if (sp.id === 'moorishidol') {
    parts.push(`<path d="M34 ${30 - ry * 0.9} Q44 ${30 - ry * 1.5} 94 3 Q60 ${30 - ry * 1.1} 58 ${30 - ry * 0.7} Z" fill="${c(L.stripes, gray)}"/>`);
    parts.push(`<path d="M40 ${30 + ry * 0.8} Q52 ${30 + ry * 1.3} 66 ${30 + ry * 0.6} Z" fill="${c(L.band, gray)}"/>`);
  } else if (shape === 'disc') {
    parts.push(`<path d="M34 ${30 - ry * 0.8} Q62 ${30 - ry * 1.15} 76 ${30 - ry * 0.3} Z" fill="${finC}"/>`);
    parts.push(`<path d="M40 ${30 + ry * 0.8} Q64 ${30 + ry * 1.1} 76 ${30 + ry * 0.3} Z" fill="${finC}"/>`);
  } else if (shape === 'slim') {
    parts.push(`<path d="M38 ${30 - ry * 0.8} L44 ${30 - ry * 2} L48 ${30 - ry * 0.8} Z M60 ${30 - ry * 0.7} L64 ${30 - ry * 1.7} L68 ${30 - ry * 0.7} Z" fill="${finC}"/>`);
  } else if (!roundish) {
    parts.push(`<path d="M34 ${30 - ry * 0.85} Q50 ${30 - ry * 1.6} 66 ${30 - ry * 0.7} Z" fill="${finC}"/>`);
  }
  if (sp.id === 'porcupinefish') {
    // 몸 둘레 가시
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const cx = 49 + Math.cos(a) * 24;
      const cy = 30 + Math.sin(a) * ry * 0.72;
      parts.push(`<path d="M${cx.toFixed(1)} ${cy.toFixed(1)} l${(Math.cos(a) * 6).toFixed(1)} ${(Math.sin(a) * 6).toFixed(1)}" stroke="${c(L.stripes, gray)}" stroke-width="2" stroke-linecap="round"/>`);
    }
  }
  parts.push(`<path d="${body}" fill="${c(L.body, gray)}"/>`);

  if (known) {
    const g: string[] = [];
    // 배 쪽 밝은 색
    g.push(`<rect x="0" y="${30 + ry * 0.25}" width="100" height="40" fill="${L.belly}"/>`);
    switch (sp.id) {
      case 'clownfish':
        for (const x of [32, 52, 70]) {
          g.push(`<rect x="${x - 4}" y="0" width="8" height="60" fill="${L.edge}"/>`);
          g.push(`<rect x="${x - 2.5}" y="0" width="5" height="60" fill="${L.stripes}"/>`);
        }
        break;
      case 'moorishidol':
        g.push(`<rect x="28" y="0" width="14" height="60" fill="${L.band}"/><rect x="58" y="0" width="12" height="60" fill="${L.band}"/>`);
        g.push(`<rect x="70" y="0" width="12" height="60" fill="${L.stripes}"/><rect x="14" y="18" width="10" height="8" fill="${L.mark}"/>`);
        break;
      case 'angelfish':
        for (let k = -6; k < 12; k++) g.push(`<path d="M${30 + k * 5} 60 L${48 + k * 5} 0" stroke="${L.stripes}" stroke-width="2.2"/>`);
        g.push(`<rect x="0" y="0" width="24" height="60" fill="${L.edge}"/><rect x="24" y="0" width="7" height="60" fill="${L.band}"/>`);
        break;
      case 'goatfish':
        g.push(`<rect x="0" y="27.5" width="100" height="4" fill="${L.stripes}"/><circle cx="50" cy="29.5" r="2.4" fill="${L.mark}"/>`);
        break;
      case 'barracuda':
        g.push(`<rect x="0" y="0" width="100" height="24" fill="${L.fin}" opacity="0.5"/>`);
        for (let x = 22; x < 80; x += 7) g.push(`<path d="M${x} 22 L${x - 4} 31" stroke="${L.band}" stroke-width="2.5"/>`);
        break;
      case 'anthias':
        g.push(`<path d="M22 28 L36 38" stroke="${L.mark}" stroke-width="3"/>`);
        break;
      case 'jari':
        g.push(`<circle cx="62" cy="${30 - ry * 0.7}" r="3.2" fill="${L.mark}"/>`);
        break;
      case 'dolddom':
        for (const x of [24, 34, 44, 54, 64, 74]) g.push(`<rect x="${x - 3}" y="0" width="6" height="60" fill="${L.band}"/>`);
        break;
      case 'beomdom':
        for (let k = -4; k < 6; k++) g.push(`<path d="M0 ${18 + k * 7} L100 ${10 + k * 7}" stroke="${L.stripes}" stroke-width="2.4"/>`);
        break;
      case 'paranddom':
        g.push(`<rect x="40" y="${30 + ry * 0.2}" width="60" height="40" fill="${L.belly}"/>`);
        break;
      case 'yongchi':
        g.push(`<circle cx="34" cy="31" r="3" fill="${L.mark}"/><path d="M8 26 q6 -2 12 0 M8 31 q6 -2 12 0" stroke="${L.stripes}" stroke-width="1.6" fill="none"/>`);
        break;
      case 'jwichi':
        g.push(dots([30, 42, 54, 66], [14, 26, 38, 48], 3, L.spots ?? '#7a6a4c'));
        break;
      case 'boxfish':
        g.push(dots([32, 42, 52, 62, 70], [18, 26, 34, 42], 2, L.spots ?? '#1b1b1b'));
        break;
      case 'porcupinefish':
        g.push(dots([32, 42, 52, 62, 70], [16, 24, 32, 40], 2.4, L.spots ?? '#5a4630'));
        break;
      default:
        if (L.stripes) for (const x of [32, 52, 70]) g.push(`<rect x="${x - 2.5}" y="0" width="5" height="60" fill="${L.stripes}"/>`);
        if (L.band) g.push(`<rect x="25" y="0" width="6" height="60" fill="${L.band}"/>`);
        if (L.mark) g.push(`<ellipse cx="50" cy="${30 - ry * 0.2}" rx="14" ry="${ry * 0.35}" fill="${L.mark}"/>`);
    }
    parts.push(clip(body, g.join('')));
    // 눈
    const ex = shape === 'slim' ? 16 : roundish ? 32 : 27;
    parts.push(`<circle cx="${ex}" cy="27" r="${roundish ? 3.4 : 2.6}" fill="#16202a"/>`);
  }
  if (sp.spiny && known) {
    for (const x of [36, 44, 52, 60]) parts.push(`<path d="M${x} ${30 - ry} l-3 -10" stroke="${L.fin}" stroke-width="2" stroke-linecap="round"/>`);
  }
  if (sp.id === 'jwichi') {
    parts.unshift(`<path d="M30 ${30 - ry * 0.85} l-2 -14" stroke="${finC}" stroke-width="2.4" stroke-linecap="round"/>`);
  }
  if (sp.id === 'goatfish') {
    parts.push(`<path d="M10 33 q-2 6 -6 8 M12 34 q0 6 -3 9" stroke="${finC}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`);
  }
  return svg(parts.join(''));
}
