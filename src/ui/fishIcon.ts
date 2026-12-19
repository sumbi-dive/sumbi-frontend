import type { FishSpecies } from '../data';

/**
 * 도감에 쓰는 작은 물고기 그림 (SVG). 3D 물고기와 같은 색 데이터로 그려요.
 * 아직 못 만난 물고기는 회색 실루엣이에요.
 */
export function fishIcon(sp: FishSpecies, known: boolean): string {
  const L = sp.look;
  const gray = '#c3ccd1';
  const c = (v: string | undefined, fallback: string) => (known ? (v ?? fallback) : gray);
  const id = `f-${sp.id}-${known ? 1 : 0}`;

  if (sp.crawler) {
    // 갯민숭달팽이: 길쭉한 몸, 등에 주황 장식
    const frills = known
      ? [28, 40, 52, 64, 76].map((x) => `<circle cx="${x}" cy="31" r="4" fill="${L.fin}"/>`).join('')
      : '';
    return `<svg viewBox="0 0 100 60" aria-hidden="true">
      <path d="M12 44 C16 30 40 28 60 30 C78 31 90 36 92 44 Z" fill="${c(L.body, gray)}"/>
      <path d="M12 44 C30 40 70 40 92 44 Z" fill="${c(L.belly, gray)}"/>
      ${frills}
      <path d="M84 33 l6 -9 M88 35 l8 -7" stroke="${c(L.fin, gray)}" stroke-width="3" stroke-linecap="round"/>
    </svg>`;
  }

  const tall = sp.tall ? 1.35 : 1;
  const ry = 15 * tall;
  const body = `M18 30 C26 ${30 - ry * 1.3} 64 ${30 - ry * 1.3} 78 30 C64 ${30 + ry * 1.3} 26 ${30 + ry * 1.3} 18 30 Z`;
  const parts: string[] = [];
  // 꼬리와 지느러미
  parts.push(`<path d="M76 30 L94 ${30 - ry * 0.9} L90 30 L94 ${30 + ry * 0.9} Z" fill="${c(L.tail ?? L.fin, gray)}"/>`);
  parts.push(`<path d="M34 ${30 - ry * 0.85} Q50 ${30 - ry * 1.6} 66 ${30 - ry * 0.7} Z" fill="${c(L.fin, gray)}"/>`);
  parts.push(`<path d="${body}" fill="${c(L.body, gray)}"/>`);
  if (known) {
    // 배 쪽 밝은 색
    parts.push(`<clipPath id="${id}"><path d="${body}"/></clipPath>`);
    parts.push(`<g clip-path="url(#${id})">`);
    parts.push(`<rect x="0" y="${30 + ry * 0.25}" width="100" height="40" fill="${L.belly}"/>`);
    if (L.stripes) {
      for (const x of [32, 52, 70]) {
        if (L.edge) parts.push(`<rect x="${x - 4}" y="0" width="8" height="60" fill="${L.edge}"/>`);
        parts.push(`<rect x="${x - 2.5}" y="0" width="5" height="60" fill="${L.stripes}"/>`);
      }
    }
    if (L.band) parts.push(`<rect x="25" y="0" width="6" height="60" fill="${L.band}"/>`);
    if (L.mark) parts.push(`<ellipse cx="50" cy="${30 - ry * 0.2}" rx="14" ry="${ry * 0.35}" fill="${L.mark}"/>`);
    parts.push('</g>');
    // 눈
    parts.push(`<circle cx="27" cy="27" r="2.6" fill="#16202a"/>`);
  }
  if (sp.spiny && known) {
    for (const x of [36, 44, 52, 60]) parts.push(`<path d="M${x} ${30 - ry} l-3 -10" stroke="${L.fin}" stroke-width="2" stroke-linecap="round"/>`);
  }
  return `<svg viewBox="0 0 100 60" aria-hidden="true">${parts.join('')}</svg>`;
}
