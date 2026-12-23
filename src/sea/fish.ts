import * as THREE from 'three';
import { SCHOOL_BOOST } from '../health';
import { VIEW } from './cull';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FISH, livesIn, type FishSpecies } from '../data';
import { SEA, SEASON, TIME } from '../seas';
import { seasonCount } from '../season';
import type { DiverBody } from './diver';
import { CHROMIS_HIDE, CORAL_SPOTS, PINNACLE, ROCKS, WRECK_OPENINGS, bedHeight, pushOut } from './reef';
import { BLUE_HOLE, KELP_VALLEY, PILLAR, SEABED_DEPTH, WRECK } from './scene';
import { waterize } from './water';
import { QUALITY } from '../quality';

/**
 * 5단계 물고기.
 *
 * 모양: 종마다 몸매(길쭉/납작/높은 몸), 색과 무늬, 지느러미를 코드로 만들어요.
 *       헤엄칠 때 꼬리 쪽으로 갈수록 크게 좌우로 휘어요 (셰이더에서 처리).
 *       같은 종은 한 번에 그려요 (InstancedMesh).
 *
 * 성격:
 * - 파랑자리돔: 산호 기둥 위를 떼 지어 다니다가, 놀라면 꼭대기 가지 산호 숲으로 숨어요
 * - 흰동가리: 말미잘을 떠나지 않아요
 * - 블루탱: 넓게 오가요
 * - 나비고기: 둘이 짝을 지어 바위 기둥 주변을 돌아요
 * - 비늘돔: 바닥 가까이에서 바위를 쪼아요
 * - 쏠배감펭: 거의 가만히 떠 있어요
 * - 갯민숭달팽이: 모래 위를 아주 천천히 기어가요
 * - 앤티아스: 바위 기둥 꼭대기를 떼 지어 다니다가, 놀라면 기둥 위로 숨어요
 * - 촉수: 무리 지어 모래 바닥을 수염으로 뒤지며 다녀요
 * - 꼬치고기: 멀리서 떼 지어 천천히 큰 원을 그려요
 * - 깃대돔: 둘이 짝을 지어 다녀요
 * - 황제엔젤피시·노랑거북복: 암초 근처를 천천히 오가요
 * - 가시복: 너무 가까이 가거나 놀라게 하면 공처럼 부풀어요
 * - 블루스팟 가오리: 모래 위에 쉬다가, 다가가면 날개 치듯 미끄러져 자리를 옮겨요
 * - 곰치: 바위 틈에서 머리만 내밀고 입을 뻐끔거려요. 가까이 가면 쏙 들어가요
 *
 * 사람과의 관계: 가만히 있으면(핀킥 없이) 몇 초 뒤부터 다가오고,
 * 겁이 많은 종일수록 늦게, 멀리서 멈춰요. 빠르게 핀킥하면 흩어져요.
 */

/** 크기 1인 물고기의 몸길이 (m). 실제보다 조금 크게 해서 잘 보이게 했어요 */
const BASE_LEN = 0.36;
const BED_Y = -SEABED_DEPTH;
/** 말미잘 자리: 바닥 플레이트에서 둘러보면 보이는 곳 */
export const ANEMONE_POS = new THREE.Vector3(-1.8, BED_Y + 0.32, 1.6);

type Kind = 'school' | 'forage' | 'cruise' | 'wander' | 'pair' | 'grazer' | 'hover' | 'anemone' | 'crawl' | 'ray' | 'moray' | 'octopus' | 'still' | 'walk' | 'drift';

const KIND: Record<string, Kind> = {
  chromis: 'school',
  bluetang: 'wander',
  butterflyfish: 'pair',
  parrotfish: 'grazer',
  lionfish: 'hover',
  clownfish: 'anemone',
  nudibranch: 'crawl',
  anthias: 'school',
  goatfish: 'forage',
  barracuda: 'cruise',
  moorishidol: 'pair',
  angelfish: 'wander',
  boxfish: 'wander',
  porcupinefish: 'wander',
  ray: 'ray',
  moray: 'moray',
  // 제주 바다
  jari: 'school',
  hokdom: 'wander',
  dolddom: 'wander',
  beomdom: 'school',
  paranddom: 'wander',
  yongchi: 'wander',
  jwichi: 'wander',
  octopus: 'octopus',
  urchin: 'still',
  // 밤에만 나오는 친구
  spanishdancer: 'ray',
  featherstar: 'still',
  cuttlefish: 'wander',
  lobster: 'walk',
  sora: 'still',
  // 블루홀의 큰 친구들: 깊은 곳을 크게 맴돌아요
  manta: 'cruise',
  trevally: 'cruise',
  bangeo: 'cruise',
  // 켈프 숲 (Lv.3): 가리발디는 자기 바위 둘레를, 볼락은 무리 지어 가만히, 해달은 수면에 누워 떠 있어요
  garibaldi: 'wander',
  bollak: 'school',
  sheephead: 'wander',
  giantoctopus: 'octopus',
  seaotter: 'hover',
  // 계절 친구 (32-2): 해파리는 물결 따라 떠다니고, 전갱이는 떼 지어 다녀요
  moonjelly: 'drift',
  jeongaengi: 'school',
};

/** 물질로 딸 수 있는 것 */
export const HARVEST = ['urchin', 'sora'];
/** 이보다 작으면 놓아줘야 해요 (몸 크기 배율) */
const SMALL = 0.8;

/** 사는 곳 하나: 가운데(x,z)와 반지름, 머무는 높이(없으면 종의 수심 범위), 놀라면 숨는 곳, 마릿수 비중 */
interface Spot {
  x: number;
  z: number;
  r: number;
  w: number;
  y?: [number, number];
  hide?: THREE.Vector3;
}

let bommieCache: { x: number; z: number; top: number; rx: number }[] | null = null;

/** 난파선 길이 방향으로 d만큼 간 곳 (뱃머리 +) */
const WX = (d: number) => WRECK.x + Math.cos(WRECK.yaw) * d;
const WZ = (d: number) => WRECK.z - Math.sin(WRECK.yaw) * d;

/** 줄에서 가까운 순서로 k번째 암초 덩이 (암초는 늘 같은 자리에 만들어져요) */
function bommie(k: number) {
  if (!bommieCache) {
    bommieCache = ROCKS.map((rock) => {
      rock.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(rock);
      return { x: rock.position.x, z: rock.position.z, top: b.max.y, rx: (b.max.x - b.min.x) / 2 };
    }).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  }
  return bommieCache[Math.min(k, bommieCache.length - 1)] ?? { x: 6, z: 6, top: BED_Y + 1.5, rx: 1.5 };
}

/** k번째 암초 덩이의 윗면 (문어·성게가 붙어 사는 곳) */
function onTop(k: number): Spot {
  const b = bommie(k);
  return { x: b.x, z: b.z, r: b.rx * 0.45, w: 1, y: [b.top, b.top] };
}

const spot = (x: number, z: number, r: number, w = 1, extra: Partial<Spot> = {}): Spot => ({ x, z, r, w, ...extra });

/** k번째 암초 덩이 둘레. 높이는 꼭대기 기준 lo~hi */
function onRock(k: number, lo: number, hi: number, w = 1, pad = 1): Spot {
  const b = bommie(k);
  return { x: b.x, z: b.z, r: b.rx + pad, w, y: [b.top + lo, b.top + hi], hide: new THREE.Vector3(b.x, b.top + 0.2, b.z) };
}

/**
 * 종마다 사는 곳 목록. 줄 근처 한 곳에만 몰려 있지 않고, 둘레의 암초 덩이에도 나눠 살아요.
 * 떼 짓는 종은 사는 곳마다 따로 한 무리씩이에요.
 */
function spotsOf(id: string): Spot[] {
  const P = PINNACLE;
  const Q = PILLAR;
  const V = KELP_VALLEY;
  switch (id) {
    case 'chromis': return [spot(P.x, P.z, 2.5, 2, { hide: CHROMIS_HIDE }), onRock(1, 0.6, 2.2), onRock(4, 0.6, 2.2)];
    case 'anthias': return [spot(Q.x, Q.z, 2.2, 2, { hide: new THREE.Vector3(Q.x, Q.top + 0.3, Q.z) }), onRock(0, 0.4, 1.6), onRock(3, 0.4, 1.6)];
    case 'goatfish': return [spot(2.2, 2.6, 3.5), spot(-2.6, -6.2, 2.6)];
    case 'barracuda': return [spot(1, 1, 7)];
    case 'bluetang': return [spot(0, 0, 8, 2), onRock(2, 0.3, 2.5, 1, 3)];
    case 'butterflyfish': return [spot(Q.x, Q.z, 3.2), onRock(3, 0.2, 1.4, 1, 1.5)];
    case 'parrotfish': return [spot(3, 3, 6, 2), onRock(0, -0.3, 1, 1, 2)];
    case 'moorishidol': return [spot(-2.5, 3.5, 4), onRock(4, 0.2, 1.6, 1, 2)];
    case 'angelfish': return [spot(P.x, P.z, 3), onRock(5, -0.2, 1.2, 1, 1.5)];
    case 'boxfish': return [spot(-1.5, -1.6, 2.5), onRock(1, -0.4, 0.6, 1, 1.2), onRock(6, -0.4, 0.6, 1, 1.2)];
    case 'porcupinefish': return [spot(1.8, 3.8, 2.5), onRock(2, -0.4, 0.8, 1, 1.5)];
    case 'ray': return [spot(-0.6, 3.0, 2.2), spot(4.6, -6.2, 2.5)];
    case 'lionfish': return [spot(1.6, -1.4, 0.5)];
    case 'clownfish': return [spot(ANEMONE_POS.x, ANEMONE_POS.z, 0.5)];
    case 'nudibranch': return [spot(0.7, 0.9, 0.3)];
    case 'moray': return [spot(0, 0, 0)];
    // 제주 바다: 자리돔은 기둥과 바위 덩이마다 큰 떼, 파랑돔은 바위 가까이, 문어·성게는 바위 위
    case 'jari': return [spot(P.x, P.z, 2.8, 2, { hide: CHROMIS_HIDE }), onRock(1, 0.8, 2.6), onRock(4, 0.8, 2.6), onRock(2, 0.8, 2.6)];
    case 'hokdom': return [spot(0, 0, 9)];
    case 'dolddom': return [spot(Q.x, Q.z, 3.5), onRock(0, 0, 1.5, 1, 2)];
    case 'beomdom': return [spot(P.x, P.z, 2.6), onRock(3, 0.3, 1.8, 1, 1.5)];
    case 'paranddom': return [onRock(0, 0, 1.2, 1, 1.2), onRock(1, 0, 1.2, 1, 1.2), spot(Q.x, Q.z, 2.6), onRock(5, 0, 1.2, 1, 1.2)];
    case 'yongchi': return [spot(0, 0, 6), onRock(2, -0.3, 1, 1, 2)];
    case 'jwichi': return [spot(P.x, P.z, 3), onRock(4, -0.2, 1.2, 1, 1.5)];
    case 'octopus': return [onTop(0), onTop(3)];
    case 'urchin': return [onTop(0), onTop(1), spot(1.5, -1.2, 1.6)];
    // 밤 친구: 스페니시댄서는 모래 위, 갯고사리는 암초 꼭대기, 닭새우는 바위 둘레 바닥
    case 'spanishdancer': return [spot(-0.8, 2.6, 2), spot(3.5, -4.5, 2.2)];
    case 'featherstar': return [onTop(1), onTop(2), onTop(4), onTop(0)];
    case 'cuttlefish': return [spot(P.x, P.z, 3), onRock(1, 0, 1.2, 1, 2)];
    case 'sora': return [onTop(2), onTop(4), onTop(1), onTop(3), spot(-2, 1.5, 2)];
    case 'lobster': return [onRock(0, 0, 0, 1, 1.2), onRock(2, 0, 0, 1, 1.2)];
    // 난파선: 그늘 무리는 짐칸 위와 고물 그늘에서 놀라면 해치 안쪽으로, 제비활치는 갑판 위를 맴돌아요
    case 'sweeper': return [spot(WX(1.5), WZ(1.5), 1.4, 2, { hide: WRECK_OPENINGS[1]?.clone() })];
    case 'hwangan': return [spot(WX(1.5), WZ(1.5), 1.5, 2, { hide: WRECK_OPENINGS[1]?.clone() }), spot(WX(-4), WZ(-4), 1.6)];
    case 'batfish': return [spot(WRECK.x, WRECK.z, 3.2, 1, { y: [-8.6, -6.8] })];
    case 'ssombaengi': return [spot(WX(-1.9), WZ(-1.9), 0.5, 1, { y: [-9.2, -9.1] }), spot(WX(-3.3), WZ(-3.3), 0.4, 1, { y: [-7.7, -7.65] })];
    // 블루홀 한가운데 깊은 물 (줄을 사이에 두고 크게 돌아요)
    case 'manta': return [spot(BLUE_HOLE.x, BLUE_HOLE.z, 4.5)];
    case 'trevally': return [spot(BLUE_HOLE.x + 1, BLUE_HOLE.z - 1, 3.5)];
    case 'bangeo': return [spot(BLUE_HOLE.x, BLUE_HOLE.z, 4)];
    // 켈프 골짜기: 숲 사이 여러 높이에 나눠 살고, 대왕문어는 30m 플레이트 옆 바닥, 해달은 켈프 지붕 위 수면
    case 'garibaldi': return [spot(V.x + 7.5, V.z + 1, 3, 1, { y: [-16, -10] }), spot(V.x - 6, V.z - 5, 3, 1, { y: [-17, -10.5] })];
    case 'bollak': return [spot(V.x + 2, V.z + 4, 2.5, 1, { y: [-24, -17] }), spot(V.x - 4, V.z - 1, 2.5, 1, { y: [-26, -19] })];
    case 'sheephead': return [spot(V.x, V.z, 5, 1, { y: [-29.5, -22] })];
    case 'giantoctopus': return [spot(V.x + 2.8, V.z - 2.2, 1.2)];
    case 'seaotter': return [spot(V.x - 2, V.z + 3, 3, 1, { y: [-0.06, -0.03] })];
    // 계절 친구: 해파리는 줄 둘레 얕은 물에 흩어져 떠다니고, 전갱이는 암초 위를 떼 지어 돌아요
    case 'moonjelly': return [spot(1.5, -1, 4.5, 2, { y: [-6, -1.5] }), spot(-4, 3, 4, 1, { y: [-5, -2] })];
    case 'jeongaengi': return [spot(P.x, P.z, 3.5, 2), onRock(2, 1, 3)];
    default: return [spot(0, 0, 6)];
  }
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// ── 모양 ─────────────────────────────────────────────

/** 몸 윤곽: 가로(w)·세로(h) 굵기, 꼬리·머리 쪽이 가늘어지는 정도, 네모난 정도 */
interface Form {
  w: number;
  h: number;
  tail: number;
  head: number;
  square: number;
}

function bodyShape(sp: FishSpecies): Form {
  const f = (w: number, h: number, tail = 0.62, head = 0.18, square = 0): Form => ({ w, h, tail, head, square });
  if (sp.crawler) return f(0.42, 0.2);
  // 만타: 몸길이보다 훨씬 넓은 삼각 날개
  if (sp.id === 'manta') return f(2.1, 0.09, 0.2, 0.1);
  switch (sp.shape) {
    case 'disc': return f(0.13, 0.86, 0.5, 0.3);
    case 'round': return f(0.5, 0.48, 0.45, 0.12);
    case 'box': return f(0.34, 0.36, 0.5, 0.1, 0.6);
    case 'slim': return f(0.12, 0.15, 0.55, 0.45);
    case 'ray': return f(1.1, 0.11, 0.25, 0.15);
    case 'eel': return f(0.095, 0.115, 0.5, 0.2);
  }
  if (sp.tall) return f(0.15, 0.78);
  if (sp.id === 'bluetang') return f(0.19, 0.56);
  if (sp.id === 'parrotfish') return f(0.26, 0.4);
  if (sp.spiny) return f(0.24, 0.34);
  return f(0.22, 0.42);
}

const col = (hex: string | undefined, fallback = '#888888') => new THREE.Color(hex ?? fallback);

/** 몸 표면의 색. x,y,z는 -1~1 (z: 머리 +1, 꼬리 -1 / y: 등 +1, 배 -1) */
function bodyColor(sp: FishSpecies, x: number, y: number, z: number, out: THREE.Color) {
  const L = sp.look;
  out.copy(col(L.body));
  // 배는 밝게
  if (y < 0) out.lerp(col(L.belly), clamp(-y * 1.6, 0, 1));
  const band = (center: number, half: number) => Math.abs(z - center) < half;
  switch (sp.id) {
    case 'clownfish': {
      // 흰 띠 세 줄, 가장자리는 검게
      for (const [c, hw] of [[0.42, 0.09], [0.02, 0.1], [-0.55, 0.07]] as const) {
        if (band(c, hw + 0.04)) out.copy(col(L.edge));
        if (band(c, hw)) out.copy(col(L.stripes));
      }
      break;
    }
    case 'butterflyfish': {
      // 눈을 가로지르는 검은 띠, 꼬리 쪽 등은 노랑
      if (band(0.55, 0.08) && y > -0.6) out.copy(col(L.band));
      if (z < -0.2 && y > 0.2) out.lerp(col(L.fin), 0.8);
      break;
    }
    case 'bluetang': {
      // 옆구리의 짙은 '팔레트' 무늬
      const upper = y > 0.05 && y < 0.55 && z > -0.6 && z < 0.55;
      const loop = z < -0.1 && z > -0.55 && y > -0.25 && y < 0.1;
      if ((upper || loop) && Math.abs(x) > 0.25) out.copy(col(L.mark));
      break;
    }
    case 'parrotfish': {
      // 머리 쪽 분홍 줄무늬와 비늘 점
      if (z > 0.45 && Math.abs(Math.sin(y * 9)) > 0.75) out.lerp(col(L.mark), 0.9);
      else if (Math.sin(z * 30) * Math.sin(y * 20) > 0.7) out.lerp(col(L.mark), 0.35);
      break;
    }
    case 'lionfish': {
      // 세로 줄무늬가 촘촘히
      if (Math.sin(z * 26 + y * 4) > 0.15) out.lerp(col(L.stripes), 0.85);
      break;
    }
    case 'nudibranch': {
      // 가장자리는 주황, 등엔 점
      if (y < -0.1 || Math.abs(x) > 0.85) out.copy(col(L.fin));
      else if (Math.sin(z * 18) * Math.sin(x * 14) > 0.6) out.copy(col(L.belly));
      break;
    }
    case 'anthias': {
      // 등은 분홍빛, 눈 밑에서 가슴까지 보라 줄 하나
      if (y > 0.3) out.lerp(col(L.fin), (y - 0.3) * 0.9);
      if (z > 0.15 && z < 0.7 && Math.abs(y + 0.1 + (z - 0.45) * 1.3) < 0.09) out.copy(col(L.mark));
      break;
    }
    case 'goatfish': {
      // 옆구리를 따라 노란 줄 하나, 그 위에 검은 점
      if (Math.abs(y - 0.05) < 0.13 && z < 0.55) out.copy(col(L.stripes));
      if (Math.abs(y - 0.05) < 0.16 && band(-0.05, 0.08) && Math.abs(x) > 0.3) out.copy(col(L.mark));
      break;
    }
    case 'barracuda': {
      // 등은 짙고, 비스듬한 줄무늬가 줄지어
      if (y > 0.45) out.lerp(col(L.fin), 0.55);
      else if (y > 0 && Math.sin(z * 24 - y * 5) > 0.45) out.lerp(col(L.band), 0.8);
      break;
    }
    case 'batfish': {
      // 은빛 바탕에 검은 세로 띠 셋: 눈, 아가미 뒤, 꼬리 앞
      if (band(0.52, 0.07) || band(0.12, 0.08) || band(-0.6, 0.05)) out.lerp(col(L.band), 0.85);
      break;
    }
    case 'sheephead': {
      // 머리와 꼬리는 까맣고 가운데는 빨갛고, 턱만 하얘요
      if (z > 0.38 || z < -0.35) out.copy(col(L.mark));
      if (z > 0.62 && y < -0.2) out.copy(col(L.belly));
      break;
    }
    case 'bollak': {
      // 얼룩덜룩한 갈색 무늬
      if (y > -0.2 && Math.sin(z * 14 + y * 6) * Math.sin(y * 11 - z * 3) > 0.35) out.lerp(col(L.mark), 0.6);
      break;
    }
    case 'sweeper': {
      // 머리 쪽은 금빛, 꼬리로 갈수록 분홍빛으로 비쳐요
      if (z > 0) out.lerp(col(L.mark), clamp(z * 1.6, 0, 0.9));
      break;
    }
    case 'hwangan': {
      // 구릿빛, 배 아래 뒷지느러미 쪽 끝은 까매요
      if (y < -0.55 && z < 0.1) out.lerp(col(L.edge), 0.8);
      if (y > 0.4) out.lerp(col(L.fin), 0.4);
      break;
    }
    case 'ssombaengi': {
      // 얼룩덜룩한 무늬와 흰 점
      const blot = Math.sin(z * 11 + Math.sin(y * 7) * 1.5) * Math.sin(y * 9 + z * 3);
      if (blot > 0.35) out.lerp(col(L.fin), 0.7);
      if (Math.sin(z * 37) * Math.sin(y * 31) > 0.82) out.copy(col(L.spots));
      break;
    }
    case 'moorishidol': {
      // 흰 바탕에 굵은 검은 띠 두 개, 그 사이와 꼬리 쪽은 노랑, 주둥이 위엔 주황
      if (z > 0.18 && z < 0.55) out.copy(col(L.band));
      else if (z > -0.5 && z < -0.12) out.copy(col(L.band));
      else if (z <= -0.5 || (z <= 0.18 && y > 0.15)) out.copy(col(L.stripes));
      if (z > 0.7 && y > 0) out.copy(col(L.mark));
      break;
    }
    case 'angelfish': {
      // 노란 줄무늬가 비스듬히 여러 줄, 눈엔 검은 가면, 얼굴은 하늘색
      if (Math.sin(y * 17 + z * z * 5 + z * 2) > 0.3 && z < 0.3) out.copy(col(L.stripes));
      if (band(0.42, 0.08) && y > -0.4) out.copy(col(L.band));
      if (band(0.24, 0.07)) out.copy(col(L.band));
      if (z > 0.52) out.copy(col(L.edge));
      if (y < -0.55 && z < 0.2) out.lerp(col(L.band), 0.6);
      break;
    }
    case 'boxfish': {
      // 노란 상자에 검은 점이 촘촘히
      const s = Math.sin(z * 28 + 0.4) * Math.sin(y * 26) * Math.sin(x * 9 + 1);
      if (Math.abs(s) > 0.6) out.copy(col(L.spots));
      break;
    }
    case 'porcupinefish': {
      // 모래색 몸에 갈색 점, 등엔 진한 얼룩
      if (y > 0.1 && Math.sin(z * 9 + 0.5) > 0.55) out.lerp(col(L.stripes), 0.7);
      if (Math.sin(z * 20 + 1) * Math.sin(y * 17) * Math.sin(x * 7) > 0.35) out.copy(col(L.spots));
      break;
    }
    case 'ray': {
      // 등 위에 파란 점이 흩어져 있어요
      if (y > 0 && Math.sin(x * 15 + z * 3) * Math.sin(z * 16 - x * 2) > 0.5) out.copy(col(L.spots));
      break;
    }
    case 'manta': {
      // 등의 어깨쯤에 하얀 무늬 (개체마다 달라서 사진으로 누군지 알아봐요)
      if (y > 0 && z > -0.05 && z < 0.3 && Math.abs(x) > 0.12 && Math.abs(x) < 0.4) out.lerp(col(L.mark), 0.65);
      break;
    }
    case 'moray': {
      // 얼룩덜룩한 표범 무늬
      if (Math.sin(z * 44 + x * 4) * Math.sin(y * 21 + z * 7) > 0.3) out.lerp(col(L.spots), 0.85);
      break;
    }
    case 'spanishdancer': {
      // 치마 가장자리가 하얗게
      if (Math.abs(x) > 0.38) out.lerp(col(L.mark), 0.75);
      break;
    }
    case 'jari': {
      // 등지느러미 뒤쪽 밑의 하얀 점
      if (z > -0.5 && z < -0.25 && y > 0.5) out.copy(col(L.mark));
      break;
    }
    case 'hokdom': {
      // 몸 가운데 흰 띠가 희미하게, 혹은 더 붉게
      if (Math.abs(y + 0.05) < 0.12 && z < 0.3 && z > -0.5) out.lerp(col(L.belly), 0.5);
      if (z > 0.35 && y > 0.3) out.lerp(col(L.fin), 0.4);
      break;
    }
    case 'dolddom': {
      // 굵은 검은 세로 줄 일곱
      if (Math.sin(z * 11 + 1.2) > 0.35 && z < 0.8) out.copy(col(L.band));
      break;
    }
    case 'beomdom': {
      // 비스듬한 검은 줄무늬
      if (Math.sin(y * 13 + z * 3) > 0.55) out.copy(col(L.stripes));
      break;
    }
    case 'paranddom': {
      // 배와 꼬리 쪽 아래는 노랑
      if (y < -0.25 && z < 0.2) out.copy(col(L.belly));
      break;
    }
    case 'yongchi': {
      // 가슴지느러미 뒤 검은 점, 머리엔 주황 물결 줄
      if (z > 0.02 && z < 0.2 && Math.abs(y) < 0.18 && Math.abs(x) > 0.3) out.copy(col(L.mark));
      if (z > 0.4 && Math.sin(y * 18 + z * 6) > 0.55) out.copy(col(L.stripes));
      break;
    }
    case 'jwichi': {
      // 갈색 얼룩
      if (Math.sin(z * 16 + 0.3) * Math.sin(y * 14 + 1) > 0.35) out.lerp(col(L.spots), 0.8);
      break;
    }
  }
  return out;
}

function paint(geo: THREE.BufferGeometry, color: THREE.Color) {
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(arr, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** 삼각형 목록으로 얇은 지느러미를 만들어요 */
function fin(points: number[][], color: THREE.Color) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  g.computeVertexNormals();
  return paint(g, color);
}

/** 한 점(base)에서 부채처럼 펼친 지느러미. from~to 각도(라디안, 0이 뒤쪽)로 펼쳐요 */
function fan(base: number[], radius: number, from: number, to: number, steps: number, color: THREE.Color, notch = 0) {
  const tris: number[][] = [];
  const at = (a: number, k: number) => [base[0], base[1] + Math.sin(a) * radius * k, base[2] - Math.cos(a) * radius * k];
  for (let i = 0; i < steps; i++) {
    const a0 = from + ((to - from) * i) / steps;
    const a1 = from + ((to - from) * (i + 1)) / steps;
    // 가운데가 살짝 파이게 (notch)
    const k0 = 1 - notch * Math.cos(a0 * 2) ** 8;
    const k1 = 1 - notch * Math.cos(a1 * 2) ** 8;
    tris.push(base, at(a0, k0), at(a1, k1));
  }
  return fin(tris, color);
}

/** 방향(dir)을 향한 작은 원뿔 (가시·수염) */
function spike(at: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, color: THREE.Color) {
  const g = new THREE.ConeGeometry(r, len, 4).translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
  g.translate(at.x, at.y, at.z);
  return paint(g.toNonIndexed(), color);
}

/** 합치기 전에 같은 속성만 남겨요 */
function mergeParts(parts: THREE.BufferGeometry[]) {
  return mergeGeometries(parts.map((g) => {
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    return g;
  }))!;
}

/** 원기둥 한 마디를 a에서 b로 */
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, color: THREE.Color) {
  const dir = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r1, r0, dir.length(), 6, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return paint(g.toNonIndexed(), color);
}

/** 문어: 둥근 외투막과 바닥에 펼친 다리 여덟. 색은 거의 흰색이고, 위장 색은 마리마다 따로 칠해요 */
function octopusGeometry(L: number) {
  const parts: THREE.BufferGeometry[] = [];
  const light = new THREE.Color(1, 1, 1);
  const pale = new THREE.Color(1.15, 1.1, 1.05);
  const mantle = new THREE.SphereGeometry(0.2 * L, 12, 10).scale(1, 0.85, 1.35).rotateX(-0.6).translate(0, 0.26 * L, -0.16 * L).toNonIndexed();
  // 얼룩무늬
  const mp = mantle.attributes.position;
  const mc = new Float32Array(mp.count * 3);
  for (let i = 0; i < mp.count; i++) {
    const v = 0.85 + 0.2 * Math.sin(mp.getX(i) * 60 / L) * Math.sin(mp.getZ(i) * 55 / L + mp.getY(i) * 40 / L);
    mc[i * 3] = mc[i * 3 + 1] = mc[i * 3 + 2] = v;
  }
  mantle.setAttribute('color', new THREE.BufferAttribute(mc, 3));
  parts.push(mantle);
  // 머리와 눈
  parts.push(paint(new THREE.SphereGeometry(0.12 * L, 10, 8).scale(1.2, 0.8, 1).translate(0, 0.12 * L, 0.04 * L).toNonIndexed(), light));
  for (const sx of [-1, 1]) {
    parts.push(paint(new THREE.SphereGeometry(0.035 * L, 8, 6).translate(sx * 0.1 * L, 0.18 * L, 0.06 * L).toNonIndexed(), pale));
    parts.push(paint(new THREE.SphereGeometry(0.018 * L, 6, 4).translate(sx * 0.125 * L, 0.185 * L, 0.07 * L).toNonIndexed(), new THREE.Color(0.08, 0.08, 0.08)));
  }
  // 다리 여덟: 바닥을 따라 뻗다가 끝이 말려 올라가요
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.2;
    const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const at = (t: number) =>
      new THREE.Vector3(0, 0.06 * L, 0.02 * L)
        .addScaledVector(dir, (0.06 + t * 0.55) * L)
        .addScaledVector(side, Math.sin(t * 4 + k) * 0.05 * L)
        .add(new THREE.Vector3(0, (Math.pow(t, 3) * 0.16 - Math.sin(t * Math.PI) * 0.04) * L, 0));
    for (let i = 0; i < 6; i++) {
      const t0 = i / 6;
      const t1 = (i + 1) / 6;
      parts.push(limb(at(t0), at(t1), (0.045 - t0 * 0.035) * L, (0.045 - t1 * 0.035) * L, i % 2 ? light : pale));
    }
  }
  return mergeParts(parts);
}

/** 성게: 납작한 몸에 긴 가시 */
function urchinFishGeometry(sp: FishSpecies, L: number) {
  const parts: THREE.BufferGeometry[] = [paint(new THREE.SphereGeometry(0.2 * L, 10, 8).scale(1, 0.62, 1).translate(0, 0.1 * L, 0).toNonIndexed(), col(sp.look.body))];
  const spineC = col(sp.look.fin);
  const n = 40;
  for (let i = 0; i < n; i++) {
    const y = 1 - (i + 0.5) / n;
    const rr = Math.sqrt(1 - y * y);
    const a = i * 2.39996;
    const d = new THREE.Vector3(Math.cos(a) * rr, y * 0.9 + 0.05, Math.sin(a) * rr).normalize();
    parts.push(spike(new THREE.Vector3(d.x * 0.19 * L, 0.1 * L + d.y * 0.12 * L, d.z * 0.19 * L), d, 0.42 * L, 0.014 * L, spineC));
  }
  return mergeParts(parts);
}

/** 갯고사리: 작은 컵에서 깃털 같은 팔 열 개가 위로 펼쳐져요 */
function featherGeometry(sp: FishSpecies, L: number) {
  const parts: THREE.BufferGeometry[] = [paint(new THREE.SphereGeometry(0.06 * L, 8, 6).translate(0, 0.05 * L, 0).toNonIndexed(), col(sp.look.belly))];
  const armA = col(sp.look.body);
  const armB = col(sp.look.fin);
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const at = (t: number) =>
      new THREE.Vector3(0, 0.06 * L, 0)
        .addScaledVector(dir, (0.04 + t * 0.42) * L)
        .add(new THREE.Vector3(0, (Math.sin(t * Math.PI * 0.75) * 0.32 - t * t * 0.08) * L, 0));
    const n = 6;
    for (let i = 0; i < n; i++) {
      const p0 = at(i / n);
      const p1 = at((i + 1) / n);
      const c = (i + k) % 2 ? armA : armB;
      parts.push(limb(p0, p1, 0.016 * L, 0.013 * L, c));
      // 깃털 가지
      for (const sx of [-1, 1]) {
        parts.push(spike(p1, side.clone().multiplyScalar(sx).add(new THREE.Vector3(0, 0.6, 0)).normalize(), 0.09 * L, 0.006 * L, armA));
      }
    }
  }
  return mergeParts(parts);
}

/** 갑오징어: 길쭉한 몸, 몸 둘레를 감싼 지느러미 치마, 앞으로 모은 다리 */
function cuttleGeometry(sp: FishSpecies, L: number) {
  const Lk = sp.look;
  const parts: THREE.BufferGeometry[] = [];
  const mantle = new THREE.SphereGeometry(1, 14, 10).scale(0.17 * L, 0.12 * L, 0.42 * L).translate(0, 0, -0.08 * L).toNonIndexed();
  const mp = mantle.attributes.position;
  const mc = new Float32Array(mp.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < mp.count; i++) {
    const x = mp.getX(i) / L;
    const y = mp.getY(i) / L;
    const z = mp.getZ(i) / L;
    c.set(y < -0.03 ? Lk.belly : Lk.body);
    // 등에 얼룩말 같은 물결무늬
    if (y > 0.02 && Lk.stripes && Math.sin(z * 34 + Math.abs(x) * 26) > 0.45) c.set(Lk.stripes);
    mc[i * 3] = c.r;
    mc[i * 3 + 1] = c.g;
    mc[i * 3 + 2] = c.b;
  }
  mantle.setAttribute('color', new THREE.BufferAttribute(mc, 3));
  parts.push(mantle);
  // 지느러미 치마: 몸보다 조금 넓고 얇은 원반
  parts.push(paint(new THREE.SphereGeometry(1, 16, 6).scale(0.27 * L, 0.012 * L, 0.42 * L).translate(0, -0.02 * L, -0.08 * L).toNonIndexed(), col(Lk.fin)));
  // 머리와 눈
  parts.push(paint(new THREE.SphereGeometry(1, 10, 8).scale(0.13 * L, 0.11 * L, 0.11 * L).translate(0, 0, 0.36 * L).toNonIndexed(), col(Lk.body)));
  for (const sx of [-1, 1]) {
    parts.push(paint(new THREE.SphereGeometry(0.04 * L, 8, 6).translate(sx * 0.11 * L, 0.04 * L, 0.37 * L).toNonIndexed(), col(Lk.belly)));
    parts.push(paint(new THREE.SphereGeometry(0.02 * L, 6, 4).translate(sx * 0.14 * L, 0.045 * L, 0.38 * L).toNonIndexed(), new THREE.Color(0.06, 0.06, 0.06)));
  }
  // 다리 여덟: 앞으로 모아 끝이 가늘어요
  const armC = col(Lk.belly).lerp(col(Lk.body), 0.4);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const base = new THREE.Vector3(Math.cos(a) * 0.05 * L, Math.sin(a) * 0.04 * L, 0.44 * L);
    const tip = new THREE.Vector3(Math.cos(a) * 0.03 * L, Math.sin(a) * 0.02 * L - 0.03 * L, 0.68 * L);
    parts.push(limb(base, tip, 0.022 * L, 0.006 * L, armC));
  }
  return mergeParts(parts);
}

/** 닭새우: 등딱지, 마디진 꼬리와 꼬리부채, 굵고 긴 더듬이, 걷는 다리 */
function lobsterGeometry(sp: FishSpecies, L: number) {
  const Lk = sp.look;
  const body = col(Lk.body);
  const band = col(Lk.mark);
  const legC = col(Lk.fin);
  const parts: THREE.BufferGeometry[] = [];
  const lift = 0.09 * L;
  // 등딱지 (가시 돋친 둥근 머리가슴)
  parts.push(paint(new THREE.SphereGeometry(1, 12, 8).scale(0.13 * L, 0.1 * L, 0.24 * L).translate(0, lift, 0.14 * L).toNonIndexed(), body));
  for (const sx of [-1, 1]) {
    parts.push(spike(new THREE.Vector3(sx * 0.05 * L, lift + 0.09 * L, 0.3 * L), new THREE.Vector3(sx * 0.3, 0.6, 1).normalize(), 0.07 * L, 0.012 * L, body));
    // 눈
    parts.push(paint(new THREE.SphereGeometry(0.022 * L, 6, 4).translate(sx * 0.06 * L, lift + 0.06 * L, 0.36 * L).toNonIndexed(), new THREE.Color(0.08, 0.08, 0.08)));
  }
  // 꼬리 마디: 하얀 띠가 있는 마디 다섯
  for (let i = 0; i < 5; i++) {
    const z = -0.08 * L - i * 0.075 * L;
    const r = 1 - i * 0.12;
    parts.push(paint(new THREE.SphereGeometry(1, 10, 6).scale(0.11 * L * r, 0.07 * L * r, 0.05 * L).translate(0, lift - i * 0.008 * L, z).toNonIndexed(), i % 2 ? body : body.clone().lerp(band, 0.35)));
  }
  // 꼬리부채
  parts.push(paint(new THREE.SphereGeometry(1, 10, 4).scale(0.13 * L, 0.012 * L, 0.07 * L).translate(0, lift - 0.04 * L, -0.48 * L).toNonIndexed(), body.clone().lerp(band, 0.2)));
  // 더듬이: 몸보다 길고 굵어요, 마디마다 띠
  for (const sx of [-1, 1]) {
    let p = new THREE.Vector3(sx * 0.05 * L, lift + 0.03 * L, 0.34 * L);
    const dir = new THREE.Vector3(sx * 0.35, 0.18, 1).normalize();
    for (let i = 0; i < 8; i++) {
      const q = p.clone().addScaledVector(dir, 0.13 * L);
      dir.x += sx * 0.05;
      dir.y -= 0.04;
      dir.normalize();
      parts.push(limb(p, q, (0.024 - i * 0.0025) * L, (0.022 - i * 0.0025) * L, i % 2 ? body : band));
      p = q;
    }
  }
  // 다리 다섯 쌍
  for (let k = 0; k < 5; k++) {
    for (const sx of [-1, 1]) {
      const z = 0.26 * L - k * 0.07 * L;
      const hip = new THREE.Vector3(sx * 0.09 * L, lift - 0.02 * L, z);
      const knee = new THREE.Vector3(sx * 0.2 * L, lift + 0.03 * L, z + 0.02 * L);
      const foot = new THREE.Vector3(sx * 0.25 * L, 0, z + 0.04 * L);
      parts.push(limb(hip, knee, 0.012 * L, 0.01 * L, legC), limb(knee, foot, 0.01 * L, 0.006 * L, legC));
    }
  }
  return mergeParts(parts);
}

/** 소라: 둥근 몸에 뾰족한 꼭대기, 어깨에 뿔이 두 줄로 돋아요 */
function shellGeometry(sp: FishSpecies, L: number) {
  const Lk = sp.look;
  const body = col(Lk.body);
  const parts: THREE.BufferGeometry[] = [];
  const whorl = new THREE.SphereGeometry(1, 12, 9).scale(0.2 * L, 0.16 * L, 0.2 * L).translate(0, 0.14 * L, 0).toNonIndexed();
  // 나선 줄무늬
  const wp = whorl.attributes.position;
  const wc = new Float32Array(wp.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < wp.count; i++) {
    const x = wp.getX(i) / L;
    const y = wp.getY(i) / L;
    const z = wp.getZ(i) / L;
    c.copy(body).lerp(col(Lk.fin), 0.5 + 0.5 * Math.sin(Math.atan2(z, x) * 2 + y * 40));
    wc[i * 3] = c.r;
    wc[i * 3 + 1] = c.g;
    wc[i * 3 + 2] = c.b;
  }
  whorl.setAttribute('color', new THREE.BufferAttribute(wc, 3));
  parts.push(whorl);
  parts.push(paint(new THREE.ConeGeometry(0.12 * L, 0.2 * L, 10).translate(0, 0.36 * L, 0).toNonIndexed(), col(Lk.fin)));
  // 입구 (아래쪽 옆, 밝은 색)
  parts.push(paint(new THREE.SphereGeometry(1, 8, 6).scale(0.09 * L, 0.06 * L, 0.03 * L).translate(0, 0.07 * L, 0.18 * L).toNonIndexed(), col(Lk.belly)));
  // 뿔
  for (const [h, n, len] of [[0.2, 9, 0.13], [0.1, 9, 0.09]] as const) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + h * 5;
      const dir = new THREE.Vector3(Math.cos(a), 0.35, Math.sin(a)).normalize();
      parts.push(spike(new THREE.Vector3(Math.cos(a) * 0.17 * L, h * L, Math.sin(a) * 0.17 * L), dir, len * L, 0.02 * L, body));
    }
  }
  return mergeParts(parts);
}

/**
 * 해달: 배를 하늘로 하고 누워 떠 있어요. 머리(+z)는 밝은 회갈색, 앞발은 가슴 위에 모으고,
 * 뒷발과 납작한 꼬리는 물 위로 살짝 들어요
 */
function otterGeometry(sp: FishSpecies, L: number) {
  const Lk = sp.look;
  const fur = col(Lk.body);
  const belly = col(Lk.belly);
  const face = col(Lk.fin);
  const dark = new THREE.Color(0.08, 0.07, 0.06);
  const parts: THREE.BufferGeometry[] = [];
  // 몸통: 위(배)는 조금 밝게
  const body = new THREE.SphereGeometry(1, 14, 10).scale(0.15 * L, 0.12 * L, 0.36 * L).toNonIndexed();
  const bp = body.attributes.position;
  const bc = new Float32Array(bp.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < bp.count; i++) {
    c.copy(fur).lerp(belly, clamp(bp.getY(i) / (0.12 * L), 0, 1));
    c.toArray(bc, i * 3);
  }
  body.setAttribute('color', new THREE.BufferAttribute(bc, 3));
  parts.push(body);
  // 머리: 살짝 들고 하늘을 봐요
  const head = new THREE.Vector3(0, 0.07 * L, 0.4 * L);
  parts.push(paint(new THREE.SphereGeometry(0.11 * L, 12, 9).scale(1, 0.9, 1.05).translate(head.x, head.y, head.z).toNonIndexed(), face));
  parts.push(paint(new THREE.SphereGeometry(0.05 * L, 8, 6).scale(1.3, 0.8, 1).translate(0, head.y + 0.04 * L, head.z + 0.08 * L).toNonIndexed(), face));
  parts.push(paint(new THREE.SphereGeometry(0.018 * L, 6, 4).translate(0, head.y + 0.07 * L, head.z + 0.11 * L).toNonIndexed(), dark));
  for (const sx of [-1, 1]) {
    // 눈과 작은 귀
    parts.push(paint(new THREE.SphereGeometry(0.014 * L, 6, 4).translate(sx * 0.045 * L, head.y + 0.08 * L, head.z + 0.05 * L).toNonIndexed(), dark));
    parts.push(paint(new THREE.SphereGeometry(0.02 * L, 6, 4).translate(sx * 0.085 * L, head.y + 0.03 * L, head.z - 0.04 * L).toNonIndexed(), fur));
    // 앞발: 가슴 위에 모아요
    parts.push(limb(new THREE.Vector3(sx * 0.11 * L, 0.04 * L, 0.24 * L), new THREE.Vector3(sx * 0.03 * L, 0.13 * L, 0.2 * L), 0.03 * L, 0.025 * L, fur));
    parts.push(paint(new THREE.SphereGeometry(0.03 * L, 6, 5).translate(sx * 0.03 * L, 0.14 * L, 0.2 * L).toNonIndexed(), fur));
    // 뒷발: 물갈퀴처럼 넓적하게 위로
    parts.push(limb(new THREE.Vector3(sx * 0.07 * L, 0, -0.3 * L), new THREE.Vector3(sx * 0.08 * L, 0.1 * L, -0.42 * L), 0.035 * L, 0.03 * L, fur));
    parts.push(paint(new THREE.SphereGeometry(0.05 * L, 6, 5).scale(0.9, 0.35, 1.4).translate(sx * 0.08 * L, 0.11 * L, -0.46 * L).toNonIndexed(), fur));
  }
  // 꼬리: 납작하고 짧게
  parts.push(paint(new THREE.SphereGeometry(1, 8, 6).scale(0.05 * L, 0.02 * L, 0.16 * L).translate(0, 0.02 * L, -0.5 * L).toNonIndexed(), fur));
  return mergeParts(parts);
}

/**
 * 보름달물해파리: 얕은 우산, 속에 비치는 분홍 네잎 무늬, 가장자리의 가는 촉수와 네 갈래 입팔.
 * 우산이 +y(위)를 봐요. 오므렸다 펴는 건 셰이더에서 (uJelly)
 */
function jellyGeometry(sp: FishSpecies, L: number) {
  const bell = col(sp.look.body);
  const inner = col(sp.look.belly);
  const pink = col(sp.look.fin);
  const R = 0.5 * L;
  const dome = new THREE.SphereGeometry(R, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.42, 1).toNonIndexed();
  const dp = dome.attributes.position;
  const dc = new Float32Array(dp.count * 3);
  const c = new THREE.Color();
  // 가장자리로 갈수록 투명한 흰빛
  for (let i = 0; i < dp.count; i++) c.copy(bell).lerp(inner, 1 - dp.getY(i) / (0.42 * R)).toArray(dc, i * 3);
  dome.setAttribute('color', new THREE.BufferAttribute(dc, 3));
  const parts: THREE.BufferGeometry[] = [dome];
  // 우산 속 네잎 무늬 (말굽 모양 넷)
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const g = new THREE.TorusGeometry(0.1 * L, 0.022 * L, 5, 12, Math.PI * 1.4)
      .rotateZ(a + Math.PI * 0.8)
      .rotateX(-Math.PI / 2)
      .translate(Math.cos(a) * 0.13 * L, 0.1 * L, -Math.sin(a) * 0.13 * L);
    parts.push(paint(g.toNonIndexed(), pink));
  }
  // 가장자리 가는 촉수
  const n = QUALITY.mode === 'light' ? 16 : 28;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const x = Math.cos(a) * R * 0.97;
    const z = Math.sin(a) * R * 0.97;
    parts.push(limb(new THREE.Vector3(x, 0, z), new THREE.Vector3(x * 0.98, -0.32 * L, z * 0.98), 0.005 * L, 0.003 * L, inner));
  }
  // 네 갈래 입팔: 가운데서 아래로 하늘하늘
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const p0 = new THREE.Vector3(0, -0.01 * L, 0);
    const p1 = out.clone().multiplyScalar(0.06 * L).setY(-0.22 * L);
    const p2 = out.clone().multiplyScalar(0.1 * L).setY(-0.48 * L);
    parts.push(limb(p0, p1, 0.035 * L, 0.025 * L, inner), limb(p1, p2, 0.025 * L, 0.008 * L, bell));
  }
  return mergeParts(parts);
}

function makeGeometry(sp: FishSpecies, L: number) {
  if (sp.shape === 'jelly') return jellyGeometry(sp, L);
  if (sp.shape === 'otter') return otterGeometry(sp, L);
  if (sp.shape === 'shell') return shellGeometry(sp, L);
  if (sp.shape === 'feather') return featherGeometry(sp, L);
  if (sp.shape === 'cuttle') return cuttleGeometry(sp, L);
  if (sp.shape === 'lobster') return lobsterGeometry(sp, L);
  if (sp.shape === 'octopus') return octopusGeometry(L);
  if (sp.shape === 'urchin') return urchinFishGeometry(sp, L);
  const form = bodyShape(sp);
  const { w, h } = form;
  const shape = sp.shape;
  const parts: THREE.BufferGeometry[] = [];

  // 몸통: 구를 늘이고 꼬리 쪽을 가늘게
  // 가벼움 화질에선 둘레·길이 칸을 줄여요 (줄무늬가 뭉개지지 않을 만큼만)
  const light = QUALITY.mode === 'light';
  const body = new THREE.SphereGeometry(0.5, shape === 'eel' ? (light ? 8 : 10) : light ? 11 : 16, light ? 22 : 32).rotateX(Math.PI / 2).toNonIndexed();
  const pos = body.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const sq = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 1 - form.square * 0.5);
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    const z = pos.getZ(i);
    bodyColor(sp, x / 0.5, y / 0.5, z / 0.5, c).toArray(colors, i * 3);
    const t = z < 0 ? 1 - Math.pow(-z / 0.5, 1.5) * form.tail : 1 - Math.pow(z / 0.5, 2) * form.head;
    if (form.square) {
      x = sq(x / 0.5) * 0.5;
      y = sq(y / 0.5) * 0.5;
    }
    // 혹돔: 이마가 불룩 솟아요
    if (sp.hump && y > 0 && z > 0.05) y += 0.24 * Math.pow(z / 0.5, 1.2) * (y / 0.5) * 0.5;
    if ((sp.crawler || shape === 'ray') && y < 0) y *= sp.crawler ? 0.25 : 0.45;
    x *= w * t;
    y *= h * t;
    pos.setXYZ(i, x * L, y * L, z * L);
  }
  body.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  body.computeVertexNormals();
  parts.push(body);

  const finC = col(sp.look.fin);
  const tailC = col(sp.look.tail ?? sp.look.fin);
  const top = (h / 2) * L;
  const tailShape = sp.tailShape ?? 'fork';

  if (sp.crawler) {
    // 더듬이 두 개와 등 뒤의 아가미 깃털
    for (const sx of [-1, 1]) {
      parts.push(paint(new THREE.ConeGeometry(0.03 * L, 0.18 * L, 6).translate(sx * 0.07 * L, top + 0.05 * L, 0.32 * L).toNonIndexed(), finC));
    }
    parts.push(paint(new THREE.ConeGeometry(0.06 * L, 0.14 * L, 7).translate(0, top + 0.03 * L, -0.3 * L).toNonIndexed(), finC));
  } else {
    // 꼬리지느러미
    const z0 = (shape === 'round' || shape === 'box' ? -0.42 : -0.46) * L;
    // 가늘고 긴 몸은 꼬리도 작게
    const th = (shape === 'slim' ? 0.17 : Math.max(0.28, Math.min(h, 0.6) * 0.7)) * L;
    switch (tailShape) {
      case 'fork':
        parts.push(fin([[0, 0, z0], [0, th, -0.8 * L], [0, 0, -0.68 * L], [0, 0, z0], [0, 0, -0.68 * L], [0, -th, -0.8 * L]], tailC));
        break;
      case 'lunate':
        // 초승달: 끝이 길고 가운데가 깊게 파여요
        parts.push(fin([[0, 0, z0], [0, th * 1.25, -0.86 * L], [0, 0, -0.6 * L], [0, 0, z0], [0, 0, -0.6 * L], [0, -th * 1.25, -0.86 * L]], tailC));
        break;
      case 'round':
        parts.push(fan([0, 0, z0], th * 1.05, -1.0, 1.0, 6, tailC));
        break;
      case 'fan':
        parts.push(fan([0, 0, z0], th * 1.35, -0.95, 0.95, 8, tailC, 0.12));
        break;
      case 'whip': {
        // 가오리: 가늘고 긴 꼬리, 끝 쪽에 파란 줄 두 개
        const tipZ = -1.55 * L;
        const r = 0.03 * L;
        parts.push(fin([[0, r, z0], [0, -r * 0.4, z0], [0, 0, tipZ], [-r, 0, z0], [r, 0, z0], [0, 0, tipZ]], tailC));
        parts.push(fin([[0, 0.07 * L, -0.75 * L], [0, 0.005 * L, -0.65 * L], [0, 0.005 * L, -1.15 * L]], tailC));
        break;
      }
      case 'none':
        break;
    }

    // 등지느러미와 뒷지느러미
    if (shape === 'eel') {
      // 머리 뒤부터 꼬리까지 이어진 낮은 지느러미
      const strip = (sy: number) => {
        const tris: number[][] = [];
        for (let k = 0; k < 10; k++) {
          const za = (0.3 - k * 0.08) * L;
          const zb = (0.3 - (k + 1) * 0.08) * L;
          const ya = sy * (top * (1 - Math.pow(Math.max(0, -za / L / 0.5), 1.5) * form.tail) * 0.9);
          const yb = sy * (top * (1 - Math.pow(Math.max(0, -zb / L / 0.5), 1.5) * form.tail) * 0.9);
          const hh = sy * 0.035 * L;
          tris.push([0, ya, za], [0, yb, zb], [0, yb + hh, zb], [0, ya, za], [0, yb + hh, zb], [0, ya + hh, za]);
        }
        return fin(tris, finC);
      };
      parts.push(strip(1), strip(-1));
    } else if (shape === 'disc') {
      if (sp.id === 'moorishidol') {
        // 깃발처럼 길게 늘어진 등지느러미
        parts.push(fin([[0, top * 0.85, 0.3 * L], [0, top * 0.85, -0.05 * L], [0, top + 0.95 * L, -0.65 * L]], col(sp.look.band)));
        parts.push(fin([[0, top * 0.8, -0.05 * L], [0, top * 0.6, -0.4 * L], [0, top + 0.95 * L, -0.65 * L]], col(sp.look.stripes)));
      } else {
        parts.push(fin([[0, top * 0.9, 0.25 * L], [0, top * 0.7, -0.42 * L], [0, top + 0.1 * L, -0.38 * L]], finC));
      }
      parts.push(fin([[0, -top * 0.9, 0.1 * L], [0, -top * 0.7, -0.42 * L], [0, -top - 0.14 * L, -0.36 * L]], sp.id === 'moorishidol' ? col(sp.look.band) : finC));
    } else if (shape === 'slim') {
      // 등지느러미가 둘로 나뉘어 있어요
      parts.push(fin([[0, top * 0.9, 0.08 * L], [0, top * 0.85, -0.08 * L], [0, top + 0.12 * L, -0.04 * L]], finC));
      parts.push(fin([[0, top * 0.8, -0.24 * L], [0, top * 0.7, -0.36 * L], [0, top + 0.09 * L, -0.33 * L]], finC));
      parts.push(fin([[0, -top * 0.8, -0.24 * L], [0, -top * 0.7, -0.36 * L], [0, -top - 0.08 * L, -0.33 * L]], finC));
    } else if (shape === 'round' || shape === 'box') {
      // 꼬리 가까이 작은 지느러미 한 쌍
      parts.push(fin([[0, top * 0.75, -0.18 * L], [0, top * 0.5, -0.38 * L], [0, top + 0.08 * L, -0.36 * L]], finC));
      parts.push(fin([[0, -top * 0.75, -0.18 * L], [0, -top * 0.5, -0.38 * L], [0, -top - 0.08 * L, -0.36 * L]], finC));
    } else if (shape !== 'ray') {
      const dorsal = sp.tall ? 0.16 : 0.12;
      parts.push(fin([[0, top * 0.9, 0.22 * L], [0, top * 0.85, -0.38 * L], [0, top + dorsal * L, -0.22 * L]], finC));
      parts.push(fin([[0, -top * 0.85, -0.05 * L], [0, -top * 0.8, -0.36 * L], [0, -top - 0.08 * L, -0.3 * L]], finC));
    }
    // 가슴지느러미
    if (shape !== 'ray' && shape !== 'eel') {
      const big = shape === 'round' || shape === 'box' ? 1.3 : 1;
      for (const sx of [-1, 1]) {
        const x = sx * (w / 2) * L * 0.9;
        parts.push(fin([[x, -0.02 * L, 0.18 * L], [x, -0.04 * L, 0.06 * L], [x + sx * 0.12 * big * L, -0.1 * L, 0.02 * L]], finC));
      }
    }
    if (sp.spiny) {
      // 쏠배감펭: 부채처럼 펼친 큰 가슴지느러미와 긴 등 가시
      const stripe = col(sp.look.stripes);
      for (const sx of [-1, 1]) {
        const x = sx * (w / 2) * L;
        for (let k = 0; k < 7; k++) {
          const a = -0.9 + k * 0.32;
          const tip = [x + sx * 0.55 * L, Math.sin(a) * 0.45 * L, -0.15 * L + Math.cos(a) * -0.25 * L];
          parts.push(fin([[x, 0, 0.12 * L], [x, 0.02 * L, 0.02 * L], tip], k % 2 ? finC : stripe));
        }
      }
      for (let k = 0; k < 9; k++) {
        const z = 0.25 * L - k * 0.075 * L;
        parts.push(fin([[0, top * 0.9, z + 0.02 * L], [0, top * 0.9, z - 0.02 * L], [0, top + (0.45 - k * 0.025) * L, z - 0.08 * L]], k % 2 ? finC : stripe));
      }
    }
    if (sp.id === 'porcupinefish') {
      // 온몸에 짧은 가시 (부풀면 더 잘 보여요)
      const n = 46;
      const spineC = col(sp.look.stripes);
      for (let k = 0; k < n; k++) {
        const yy = 1 - (2 * (k + 0.5)) / n;
        const rr = Math.sqrt(1 - yy * yy);
        const a = k * 2.39996;
        const d = new THREE.Vector3(Math.cos(a) * rr, yy, Math.sin(a) * rr);
        if (d.z > 0.75) continue;
        const t = d.z < 0 ? 1 - Math.pow(-d.z, 1.5) * form.tail : 1 - Math.pow(d.z, 2) * form.head;
        const at = new THREE.Vector3(d.x * (w / 2) * t, d.y * (h / 2) * t, d.z * 0.5).multiplyScalar(L);
        parts.push(spike(at, d.clone().setZ(d.z - 0.5), 0.1 * L, 0.012 * L, spineC));
      }
    }
    if (sp.id === 'jwichi') {
      // 머리 위의 가시 하나
      parts.push(spike(new THREE.Vector3(0, top * 0.92, 0.16 * L), new THREE.Vector3(0, 1, -0.25), 0.3 * L, 0.018 * L, col(sp.look.fin)));
    }
    if (sp.id === 'goatfish') {
      // 턱 밑 수염 두 가닥
      const barbel = col(sp.look.fin);
      for (const sx of [-1, 1]) parts.push(spike(new THREE.Vector3(sx * 0.012 * L, -0.045 * L, 0.42 * L), new THREE.Vector3(sx * 0.1, -0.5, 1), 0.16 * L, 0.008 * L, barbel));
    }
  }

  // 눈
  const eyeC = new THREE.Color(0x141414);
  for (const sx of [-1, 1]) {
    let r = (sp.crawler ? 0.025 : 0.045) * L;
    let at = new THREE.Vector3(sx * (w / 2) * L * 0.72, (sp.crawler ? 0.02 : 0.1) * L, 0.32 * L);
    if (shape === 'ray') {
      // 가오리 눈은 등 위에 볼록
      r = 0.035 * L;
      at = new THREE.Vector3(sx * 0.09 * L, top * 0.75, 0.22 * L);
    } else if (shape === 'eel') {
      r = 0.016 * L;
      at = new THREE.Vector3(sx * (w / 2) * L * 0.7, 0.015 * L, 0.4 * L);
    } else if (shape === 'slim') {
      r = 0.022 * L;
      at = new THREE.Vector3(sx * (w / 2) * L * 0.72, 0.02 * L, 0.36 * L);
    } else if (shape === 'round' || shape === 'box') {
      r = 0.06 * L;
      at = new THREE.Vector3(sx * (w / 2) * L * 0.6, 0.08 * L, 0.3 * L);
    } else if (shape === 'disc') {
      at.y = 0.12 * L;
    }
    parts.push(paint(new THREE.SphereGeometry(r, 8, 6).translate(at.x, at.y, at.z).toNonIndexed(), eyeC));
  }

  const geo = mergeGeometries(parts.map((g) => {
    // 합치려면 모두 같은 속성만 가져야 해요
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    return g;
  }))!;
  return geo;
}

// ── 한 종의 물고기들 ──────────────────────────────────

interface Agent {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  face: THREE.Vector3;
  target: THREE.Vector3;
  offset: THREE.Vector3;
  fleeDir: THREE.Vector3;
  /** 사는 곳 번호 (떼 짓는 종은 무리 번호이기도 해요) */
  spot: number;
  timer: number;
  flee: number;
  pause: number;
  phase: number;
  scale: number;
  /** 가시복이 부푼 정도 0~1, 부푼 채로 있을 시간 */
  puff: number;
  puffHold: number;
  /** 물질: 망사리에 담았는지, 작아서 놓아줬는지 */
  taken?: boolean;
  released?: boolean;
}

/** 떼 하나의 상태 */
interface School {
  center: THREE.Vector3;
  target: THREE.Vector3;
  /** 떼의 평균 헤엄 방향 (서로 방향을 맞춰요) */
  vel: THREE.Vector3;
  timer: number;
  /** 숨어 있는 시간 */
  hide: number;
}

const SCHOOLING: Kind[] = ['school', 'forage', 'cruise'];

class Species {
  readonly mesh: THREE.InstancedMesh;
  readonly agents: Agent[] = [];
  readonly kind: Kind;
  readonly len: number;
  private swim: THREE.InstancedBufferAttribute;
  private yMin: number;
  private yMax: number;
  private spots: Spot[];
  private schools: School[] = [];
  private schoolSize: number[] = [];
  private maxSpeed: number;
  /** 밤에 잠든 낮 물고기 */
  readonly asleep: boolean;
  private crawlAngle = Math.random() * 6;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();

  constructor(readonly sp: FishSpecies) {
    this.kind = KIND[sp.id] ?? 'wander';
    this.len = BASE_LEN * sp.size;
    this.yMin = -sp.depth[1];
    this.yMax = -sp.depth[0];
    this.spots = spotsOf(sp.id);
    this.maxSpeed = sp.speed * 0.35;
    const schooling = SCHOOLING.includes(this.kind);

    // 밤: 낮 물고기는 바위 가까이 낮게 내려와 거의 움직이지 않고 잠들어요
    this.asleep = TIME.id === 'night' && sp.night === 'sleep' && this.kind !== 'cruise';
    if (this.asleep) {
      for (const s of this.spots) {
        const [lo, hi] = s.y ?? [this.yMin, this.yMax];
        s.y = [lo, Math.min(hi, lo + 0.5)];
        s.r *= 0.5;
      }
      this.maxSpeed *= 0.22;
    }

    // 가벼움 화질에서는 마릿수를 줄여요. 짝 짓는 종은 짝수로
    // 바다가 살아나면 떼 지어 다니는 친구가 늘어요 (health.ts)
    let count = Math.max(1, Math.round(sp.count * QUALITY.fishScale * (sp.school ? SCHOOL_BOOST : 1)));
    if (this.kind === 'pair' && count > 1) count -= count % 2;

    const geo = makeGeometry(sp, this.len);
    this.swim = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2);
    this.swim.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSwim', this.swim);
    const mat = waterize(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), false, {
      key: 'fish',
      uniforms: {
        uFishLen: { value: this.len },
        uFlap: { value: sp.shape === 'ray' || sp.shape === 'cuttle' ? 1 : 0 },
        uWave: { value: sp.shape === 'eel' ? 10 : 5 },
        uJaw: { value: this.kind === 'moray' ? 1 : 0 },
        uArms: { value: sp.shape === 'octopus' || sp.shape === 'feather' ? 1 : 0 },
        uJelly: { value: sp.shape === 'jelly' ? 1 : 0 },
      },
      header: 'attribute vec2 aSwim;\nuniform float uFishLen;\nuniform float uFlap;\nuniform float uWave;\nuniform float uJaw;\nuniform float uArms;\nuniform float uJelly;',
      // 꼬리 쪽으로 갈수록 크게 좌우로 휘어요 (파도가 머리에서 꼬리로 지나가요)
      // 가오리는 대신 양 날개 끝이 위아래로 물결쳐요. 곰치는 아래턱을 벌렸다 닫아요
      vertex: `
        float tailK = clamp(0.3 - position.z / uFishLen, 0.0, 1.6);
        transformed.x += (1.0 - uFlap - uArms - uJelly) * sin(aSwim.x - position.z / uFishLen * uWave) * aSwim.y * uFishLen * tailK * tailK;
        float wingK = abs(position.x) / uFishLen;
        transformed.y += uFlap * sin(aSwim.x - wingK * 4.0 - position.z / uFishLen * 2.0) * aSwim.y * uFishLen * wingK * 2.0;
        float jaw = step(0.3 * uFishLen, position.z) * step(position.y, -0.002 * uFishLen);
        // 문어 다리: 끝으로 갈수록 크게 꿈틀거려요
        float reach = length(position.xz) / uFishLen;
        transformed.y += uArms * sin(aSwim.x * 1.7 + reach * 7.0 + atan(position.x, position.z) * 3.0) * aSwim.y * uFishLen * reach * step(0.15, reach);
        // 해파리: 우산을 오므렸다 펴고(오므릴 때 조금 길쭉), 촉수는 뒤늦게 하늘거려요
        float squeeze = max(0.0, sin(aSwim.x)) * aSwim.y;
        float rim = clamp(length(position.xz) / (0.5 * uFishLen), 0.0, 1.0);
        transformed.xz *= 1.0 - uJelly * squeeze * 0.22 * rim;
        transformed.y += uJelly * squeeze * 0.06 * uFishLen * step(0.0, position.y);
        float hang = clamp(-position.y / uFishLen, 0.0, 1.0);
        transformed.x += uJelly * sin(aSwim.x * 0.8 - hang * 6.0) * 0.06 * uFishLen * hang;
        transformed.z += uJelly * cos(aSwim.x * 0.7 - hang * 5.0) * 0.05 * uFishLen * hang;
        transformed.y -= uJaw * jaw * (0.5 + 0.5 * sin(aSwim.x * 1.3)) * 0.045 * uFishLen * (position.z / uFishLen - 0.3) * 6.0;
      `,
    });
    // 해파리는 비쳐 보여요
    if (sp.shape === 'jelly') {
      mat.transparent = true;
      mat.opacity = 0.62;
      mat.depthWrite = false;
    }
    this.mesh = new THREE.InstancedMesh(geo, mat, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    // 사는 곳마다 비중대로 나눠요 (짝은 같은 곳에)
    const totalW = this.spots.reduce((t, s) => t + s.w, 0);
    const units = this.kind === 'pair' ? Math.ceil(count / 2) : count;
    const spotFor = (unit: number) => {
      const f = ((unit + 0.5) / units) * totalW;
      let acc = 0;
      for (let k = 0; k < this.spots.length; k++) {
        acc += this.spots[k].w;
        if (f < acc) return k;
      }
      return this.spots.length - 1;
    };
    const perSpot = this.spots.map(() => 0);
    const tint = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const k = spotFor(this.kind === 'pair' ? Math.floor(i / 2) : i);
      const first = perSpot[k]++ === 0;
      // 같은 종이어도 크기와 빛깔이 조금씩 달라요 (떼는 덜, 혼자 다니는 종은 더)
      const vary = schooling ? 0.1 : 0.2;
      let scale = rand(1 - vary, 1 + vary);
      const light = rand(1 - vary * 0.7, 1 + vary * 0.7);
      tint.setRGB(light * rand(0.95, 1.05), light * rand(0.95, 1.05), light * rand(0.95, 1.05));
      // 성게·소라: 셋 중 하나쯤은 아직 작아요 (물질에서 놓아줘야 해요)
      if (HARVEST.includes(sp.id)) scale = Math.random() < 0.3 ? rand(0.55, 0.7) : rand(0.95, 1.2);
      if (sp.id === 'anthias' && first) {
        // 무리마다 수컷 한 마리: 더 크고 자줏빛이 짙어요
        scale = 1.3;
        tint.setRGB(1.1, 0.78, 1.18);
      }
      this.mesh.setColorAt(i, tint);
      const a: Agent = {
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        face: new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)).normalize(),
        target: new THREE.Vector3(),
        offset: new THREE.Vector3(rand(-1, 1), rand(-0.4, 0.4), rand(-1, 1)).multiplyScalar(this.kind === 'school' ? 0.8 : 0.5),
        fleeDir: new THREE.Vector3(),
        spot: k,
        timer: rand(0, 3),
        flee: 0,
        pause: 0,
        phase: rand(0, 10),
        scale,
        puff: 0,
        puffHold: 0,
      };
      this.randomPoint(a.spot, a.pos);
      a.target.copy(a.pos);
      this.agents.push(a);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;

    if (schooling) {
      this.schoolSize = perSpot;
      for (let k = 0; k < this.spots.length; k++) {
        const c = this.spotCenter(k);
        this.schools.push({ center: c.clone(), target: c.clone(), vel: new THREE.Vector3(), timer: rand(0, 4), hide: 0 });
        // 무리가 클수록 넓게 퍼져요
        const spread = Math.sqrt(Math.max(1, perSpot[k]) / 12);
        for (const a of this.agents) if (a.spot === k) a.offset.multiplyScalar(spread);
      }
      if (this.kind === 'forage') for (const a of this.agents) a.offset.y *= 0.15;
      if (this.kind === 'cruise') for (const a of this.agents) a.offset.multiplyScalar(1.6).setY(a.offset.y * 0.5);
      for (const a of this.agents) a.pos.copy(this.schools[a.spot].center).add(a.offset);
    }
    if (this.kind === 'ray') for (const a of this.agents) this.settle(a);
    if (this.kind === 'octopus' || this.kind === 'still' || this.kind === 'walk') {
      for (const a of this.agents) {
        a.pos.y = this.surfaceAt(a.pos.x, a.pos.z) + 0.02;
        a.target.copy(a.pos);
        a.face.set(rand(-1, 1), 0, rand(-1, 1)).normalize();
        a.pause = rand(10, 30);
      }
    }
    if (this.kind === 'crawl') this.crawl(this.agents[0], 0);
    if (this.kind === 'anemone') for (const a of this.agents) a.pos.copy(ANEMONE_POS).add(this.tmp.set(rand(-0.3, 0.3), 0.2, rand(-0.3, 0.3)));
  }

  private yRange(k: number): [number, number] {
    return this.spots[k].y ?? [this.yMin, this.yMax];
  }

  private spotCenter(k: number, out = new THREE.Vector3()) {
    const s = this.spots[k];
    const [lo, hi] = this.yRange(k);
    return out.set(s.x, (lo + hi) / 2, s.z);
  }

  private randomPoint(k: number, out = new THREE.Vector3()) {
    const s = this.spots[k];
    const [lo, hi] = this.yRange(k);
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * s.r;
    return out.set(s.x + Math.cos(a) * r, rand(lo, hi), s.z + Math.sin(a) * r);
  }

  /** 사는 곳 근처로만 다니게 */
  private leash(p: THREE.Vector3, k: number, extra = 3) {
    const s = this.spots[k];
    const [lo, hi] = this.yRange(k);
    const dx = p.x - s.x;
    const dz = p.z - s.z;
    const d = Math.hypot(dx, dz);
    const max = s.r + extra;
    if (d > max) {
      p.x = s.x + (dx / d) * max;
      p.z = s.z + (dz / d) * max;
    }
    p.y = clamp(p.y, lo - 0.6, hi + 0.6);
    return p;
  }

  update(dt: number, time: number, diver: DiverBody, eye: THREE.Vector3, curiosity: number, startled: boolean) {
    const under = eye.y < -0.2;
    const facing = diver.facing(new THREE.Vector3()).setY(0).normalize();
    const shy = this.sp.shyness;
    // 사람에게 다가오는 정도: 겁이 많을수록 늦게
    const want = this.asleep ? 0 : clamp((curiosity - (1.5 + shy * 6)) / 4, 0, 1);
    // 사는 곳마다, 사람이 가까이 있는지
    const approachAt = this.spots.map((s, k) => {
      const [lo, hi] = this.yRange(k);
      return under && want > 0 && eye.y > lo - 3 && eye.y < hi + 3 && Math.hypot(eye.x - s.x, eye.z - s.z) < s.r + 8;
    });
    // 눈앞, 겁 많은 종일수록 멀리
    const meet = this.tmp2.copy(eye).addScaledVector(facing, 0.7 + shy * 1.5);
    meet.y -= 0.15;
    const meetPoint = meet.clone();

    // 놀라면 흩어져요
    if (startled && under) {
      for (const a of this.agents) {
        const d = a.pos.distanceTo(eye);
        if (this.sp.id === 'porcupinefish' && d < 2.2) a.puffHold = 4;
        if (d < 1.6 + shy * 3 && !['crawl', 'hover', 'anemone', 'cruise', 'ray', 'moray', 'octopus', 'still', 'walk'].includes(this.kind)) {
          a.flee = this.kind === 'school' ? 0.8 : 1.4;
          a.fleeDir.copy(a.pos).sub(eye).normalize().add(new THREE.Vector3(rand(-0.4, 0.4), rand(-0.2, 0.3), rand(-0.4, 0.4))).normalize();
          const hideAt = this.spots[a.spot].hide;
          if (this.kind === 'school' && hideAt) {
            // 그 무리가 통째로 꼭대기 산호 숲으로 숨어요
            const g = this.schools[a.spot];
            g.hide = rand(5, 7);
            g.target.copy(hideAt);
          }
        }
      }
    }

    // 떼마다 중심이 천천히 돌아다녀요
    for (let k = 0; k < this.schools.length; k++) {
      const g = this.schools[k];
      const s = this.spots[k];
      const [lo, hi] = this.yRange(k);
      g.vel.set(0, 0, 0);
      if (this.kind === 'cruise') {
        // 꼬치고기: 사는 곳 둘레를 천천히 크게 맴돌아요
        this.crawlAngle += dt * (this.maxSpeed * 0.8) / s.r;
        const ang = this.crawlAngle;
        g.center.set(s.x + Math.cos(ang) * s.r, (lo + hi) / 2 + Math.sin(ang * 0.7) * 0.8, s.z + Math.sin(ang) * s.r);
        continue;
      }
      g.timer -= dt;
      g.hide = Math.max(0, g.hide - dt);
      if (g.hide > 0 && s.hide) g.target.copy(s.hide);
      else if (approachAt[k] && this.kind === 'school') this.leash(g.target.copy(meetPoint), k);
      else if (g.timer <= 0) {
        this.randomPoint(k, g.target);
        g.target.y = clamp(g.target.y, lo + 0.5, hi - 0.5);
        // 촉수는 모래 바로 위를 따라 다녀요
        if (this.kind === 'forage') g.target.y = BED_Y + bedHeight(g.target.x, g.target.z) + 0.28;
        g.timer = this.kind === 'forage' ? rand(6, 12) : rand(5, 10);
      }
      const to = this.tmp.copy(g.target).sub(g.center);
      const d = to.length();
      const pace = g.hide > 0 ? 2.5 : this.kind === 'forage' ? 0.45 : 0.7;
      if (d > 0.01) g.center.addScaledVector(to, Math.min(1, (this.maxSpeed * pace * dt) / d));
    }
    // 떼의 평균 방향
    if (this.schools.length) {
      for (const a of this.agents) this.schools[a.spot].vel.add(a.vel);
      for (let k = 0; k < this.schools.length; k++) this.schools[k].vel.multiplyScalar(1 / Math.max(1, this.schoolSize[k]));
    }
    const schooling = this.schools.length > 0;

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      let speed = this.maxSpeed;
      let accel = 1.5;
      a.timer -= dt;
      const approach = approachAt[a.spot];

      switch (this.kind) {
        case 'school':
        case 'forage':
        case 'cruise': {
          const g = this.schools[a.spot];
          // 숨을 때는 산호 사이로 바짝 모여요
          a.target.copy(g.center).addScaledVector(a.offset, g.hide > 0 ? 0.35 : 1);
          if (this.kind === 'cruise') a.target.addScaledVector(a.offset, Math.sin(time * 0.2 + i) * 0.3);
          speed *= g.hide > 0 ? 2.5 : 1.4;
          break;
        }
        case 'wander':
        case 'pair':
        case 'grazer': {
          const leader = this.kind === 'pair' && i % 2 === 1 ? this.agents[i - 1] : null;
          if (leader) {
            // 짝을 따라 옆에 붙어 다녀요
            const side = this.tmp.set(-leader.face.z, 0, leader.face.x).multiplyScalar(0.32);
            a.target.copy(leader.pos).add(side).addScaledVector(leader.face, -0.12);
            speed *= 1.6;
          } else if (approach) {
            this.leash(a.target.copy(meetPoint).add(a.offset), a.spot);
            if (this.kind === 'grazer') a.target.y = Math.min(a.target.y, this.yRange(a.spot)[1]);
            speed *= 0.6;
            a.pause = 0;
          } else if (a.pause > 0) {
            a.pause -= dt;
            speed = 0.02;
          } else if (a.timer <= 0 || a.pos.distanceTo(a.target) < 0.35) {
            if (this.kind === 'grazer' && a.timer > -100 && a.pos.distanceTo(a.target) < 0.35) {
              // 바위를 쪼아 먹어요
              a.pause = rand(2, 4);
              a.timer = -1000;
              break;
            }
            this.randomPoint(a.spot, a.target);
            if (this.kind === 'grazer') {
              // 가까운 산호를 골라 쪼러 가요
              const s = this.spots[a.spot];
              const spots = CORAL_SPOTS.filter((c) => Math.hypot(c.x - s.x, c.z - s.z) < s.r + 2);
              if (spots.length) a.target.copy(spots[Math.floor(Math.random() * spots.length)]);
              else a.target.y = rand(BED_Y + 0.5, BED_Y + 1.0);
            }
            a.timer = rand(4, 9);
          }
          break;
        }
        case 'hover': {
          // 거의 제자리에서 아주 천천히 떠다녀요
          // 해달은 수면에서 너울에 몸을 맡기고, 조금 더 넓게 떠다녀요
          const s = this.spots[a.spot];
          const [lo, hi] = this.yRange(a.spot);
          const far = this.sp.shape === 'otter' ? 1.6 : 0.4;
          a.target.set(s.x + Math.sin(time * 0.09 + i * 2.1) * far, (lo + hi) / 2 + Math.sin(time * 0.13) * 0.08, s.z + Math.cos(time * 0.07 + i * 2.1) * far);
          accel = 0.6;
          break;
        }
        case 'anemone': {
          const dDiver = a.pos.distanceTo(eye);
          if (dDiver < 1.2 && under) {
            // 가까이 오면 촉수 사이로 숨어요
            a.target.copy(ANEMONE_POS).add(this.tmp.set(a.offset.x * 0.2, 0.08, a.offset.z * 0.2));
            speed *= 2;
          } else if (approach && dDiver < 3.5) {
            // 궁금하면 사람 쪽으로 살짝 고개를 내밀어요
            a.target.copy(ANEMONE_POS).addScaledVector(this.tmp.copy(eye).sub(ANEMONE_POS).setY(0).normalize(), 0.45);
            a.target.y = ANEMONE_POS.y + 0.25 + a.offset.y * 0.2;
          } else if (a.timer <= 0) {
            a.target.copy(ANEMONE_POS).add(this.tmp.set(rand(-0.4, 0.4), rand(0.12, 0.38), rand(-0.4, 0.4)));
            a.timer = rand(1, 2.5);
          }
          break;
        }
        case 'crawl':
          this.crawl(a, dt);
          continue;
        case 'ray':
          this.glide(a, i, dt, eye, under);
          continue;
        case 'moray':
          this.peek(a, i, dt, eye, under);
          continue;
        case 'octopus':
          this.octo(a, i, dt, eye, under);
          continue;
        case 'still':
          // 성게: 가시만 아주 살짝, 갯고사리: 팔이 물결에 너울거려요
          a.phase += dt * 0.6;
          this.swim.setXY(i, a.phase, this.sp.shape === 'feather' ? 0.06 : 0);
          continue;
        case 'walk':
          this.walk(a, i, dt, eye, under);
          continue;
        case 'drift':
          this.drift(a, i, dt, time);
          continue;
      }
      if (this.sp.id === 'porcupinefish') {
        // 너무 가까이 오면 공처럼 부풀어요. 부풀면 거의 멈추고, 몇 초 뒤 천천히 줄어요
        if (under && a.pos.distanceTo(eye) < 0.9) a.puffHold = 4;
        a.puffHold = Math.max(0, a.puffHold - dt);
        const goal = a.puffHold > 0 ? 1 : 0;
        a.puff += (goal - a.puff) * Math.min(1, dt * (goal ? 5 : 0.5));
        if (a.puff > 0.2) speed *= 0.15;
      }

      // 목표 쪽으로 방향을 틀어요
      const desired = this.tmp.copy(a.target).sub(a.pos);
      const dist = desired.length();
      if (a.flee > 0) {
        a.flee -= dt;
        desired.copy(a.fleeDir).multiplyScalar(this.maxSpeed * 3.2);
        accel = 4;
      } else {
        desired.multiplyScalar(dist > 1e-4 ? (Math.min(1, dist / 0.6) * speed) / dist : 0);
      }
      a.vel.lerp(desired, Math.min(1, dt * accel));

      if (schooling) {
        // 떼: 옆 친구들과 헤엄 방향을 맞춰요
        a.vel.lerp(this.schools[a.spot].vel, Math.min(1, dt * 0.8));
        // 사람이 떼 안으로 들어오면 그 자리만 비켜 갈라졌다가, 지나가면 다시 모여요
        if (under) {
          const away = this.tmp.copy(a.pos).sub(eye);
          const d = away.length();
          const R = 0.7 + shy * 0.7 + this.len;
          if (d < R && d > 1e-4) a.vel.addScaledVector(away, (((R - d) / R) * this.maxSpeed * 5 * dt) / d);
        }
      }

      // 같은 종끼리 부딪히지 않게 (떼는 조금 더 넉넉히 간격을 둬요)
      const minD = this.len * (schooling ? 1.15 : 0.9);
      for (let j = 0; j < this.agents.length; j++) {
        if (j === i) continue;
        const b = this.agents[j];
        const dx = a.pos.x - b.pos.x;
        const dy = a.pos.y - b.pos.y;
        const dz = a.pos.z - b.pos.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < minD * minD && d2 > 1e-6) {
          const k = ((minD - Math.sqrt(d2)) / minD) * 0.8 * dt;
          a.vel.x += dx * k * 6;
          a.vel.y += dy * k * 6;
          a.vel.z += dz * k * 6;
        }
      }

      a.pos.addScaledVector(a.vel, dt);
      // 눈(카메라)에 바짝 붙어 화면을 가리지 않게
      if (under) {
        const away = this.tmp.copy(a.pos).sub(eye);
        const d = away.length();
        const minEye = 0.35 + this.len * 0.5;
        if (d < minEye && d > 1e-4) a.pos.copy(eye).addScaledVector(away, minEye / d);
      }
      this.avoidWorld(a.pos);

      // 몸 방향: 헤엄치는 쪽을 봐요
      const sp = a.vel.length();
      if (this.kind === 'grazer' && a.pause > 0) {
        a.face.lerp(this.tmp.set(a.face.x, -0.55, a.face.z), Math.min(1, dt * 2));
        a.pos.y += Math.sin(time * 9 + i) * 0.002;
      } else if (this.kind === 'hover' && approach && a.pos.distanceTo(eye) < 5) {
        a.face.lerp(this.tmp.copy(eye).sub(a.pos).normalize(), Math.min(1, dt * 0.5));
      } else if (sp > 0.02) {
        a.face.lerp(this.tmp.copy(a.vel).divideScalar(sp), Math.min(1, dt * 4));
      }
      // 촉수는 모래를 뒤지느라 고개를 살짝 숙여요
      if (this.kind === 'forage') a.face.y = Math.min(a.face.y, -0.15);
      a.face.y = this.sp.shape === 'otter' ? 0 : clamp(a.face.y, -0.6, 0.6);
      a.face.normalize();

      // 꼬리 흔들기: 빠를수록 빠르고 크게
      const effort = clamp(sp / Math.max(0.01, this.maxSpeed), 0, 2.5);
      const hover = this.kind === 'hover';
      a.phase += dt * (hover ? 2 : 3 + effort * 6);
      this.swim.setXY(i, a.phase, hover ? 0.03 : 0.05 + effort * 0.05);
    }

    // 그리기용 행렬
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      this.m.lookAt(a.face, new THREE.Vector3(), THREE.Object3D.DEFAULT_UP);
      this.q.setFromRotationMatrix(this.m);
      this.s.setScalar(a.scale * (1 + 0.55 * a.puff));
      this.m.compose(a.pos, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.swim.needsUpdate = true;
    if (this.kind === 'octopus' && this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /**
   * 해파리: 물결 따라 천천히 흘러가고, 우산을 오므릴 때마다 살짝 올라갔다 조금씩 가라앉아요.
   * 사람을 피하지 않아서, 비켜 가는 건 사람 몫이에요
   */
  private drift(a: Agent, i: number, dt: number, time: number) {
    const prev = a.phase;
    a.phase += dt * (1.4 + (i % 3) * 0.15);
    // 오므리는 순간(위상이 한 바퀴 돌 때)마다 위로 툭
    if (Math.floor(prev / (Math.PI * 2)) !== Math.floor(a.phase / (Math.PI * 2))) a.vel.y = 0.09;
    a.vel.y = Math.max(-0.035, a.vel.y - dt * 0.06);
    const s = this.spots[a.spot];
    const [lo, hi] = this.yRange(a.spot);
    // 물결: 사는 곳 안을 천천히 큰 원을 그리며 흘러요
    const fx = s.x + Math.sin(time * 0.035 + i * 2.3) * s.r * 0.8 + a.offset.x;
    const fz = s.z + Math.cos(time * 0.03 + i * 1.7) * s.r * 0.8 + a.offset.z;
    a.pos.x += (fx - a.pos.x) * Math.min(1, dt * 0.05);
    a.pos.z += (fz - a.pos.z) * Math.min(1, dt * 0.05);
    a.pos.y = clamp(a.pos.y + a.vel.y * dt, lo, hi);
    if (a.pos.y <= lo + 0.01) a.vel.y = Math.max(a.vel.y, 0.02);
    // 우산은 늘 위를 보고, 아주 천천히 돌아요
    a.face.set(Math.sin(time * 0.1 + i), 0, Math.cos(time * 0.1 + i));
    this.swim.setXY(i, a.phase, 1);
  }

  private ray?: THREE.Raycaster;

  /** 그 자리의 바위 위 또는 모래 높이 */
  private surfaceAt(x: number, z: number) {
    this.ray ??= new THREE.Raycaster();
    this.ray.set(new THREE.Vector3(x, -1, z), new THREE.Vector3(0, -1, 0));
    let y = BED_Y + bedHeight(x, z);
    for (const rock of ROCKS) {
      if (Math.hypot(rock.position.x - x, rock.position.z - z) > 3.5) continue;
      rock.updateMatrixWorld(true);
      const hit = this.ray.intersectObject(rock, false)[0];
      if (hit) y = Math.max(y, hit.point.y);
    }
    return y;
  }

  private camoReady = false;
  private camo = new THREE.Color();
  private alarm = new THREE.Color();
  private tint = new THREE.Color();

  /**
   * 문어: 바위 위에서 바위 색으로 숨어 있어요. 사람이 가까이 오거나 쉴 만큼 쉬면
   * 붉게 변하며 물을 뿜어 다른 바위로 쏜살같이 옮겨 가고, 천천히 다시 바위 색이 돼요.
   */
  private octo(a: Agent, i: number, dt: number, eye: THREE.Vector3, under: boolean) {
    if (!this.camoReady) {
      this.camoReady = true;
      this.camo.set(SEA.rock).multiplyScalar(1.9);
      const b = col(this.sp.look.body);
      // 물이 빨강을 먼저 먹어서, 놀란 빨강이 보이게 조금 세게
      this.alarm.setRGB(b.r * 3, b.g * 1.6, b.b * 1.2);
    }
    const to = this.tmp.copy(a.target).sub(a.pos).setY(0);
    const d = to.length();
    if (d < 0.05) {
      a.pause -= dt;
      const close = under && a.pos.distanceTo(eye) < 1.4 + this.sp.shyness;
      if (close || a.pause <= 0) {
        // 새 자리: 사람에게서 멀리
        let best = a.pos.clone();
        let bestD = -1;
        for (let k = 0; k < 6; k++) {
          const p = this.randomPoint(a.spot);
          const away = Math.hypot(p.x - eye.x, p.z - eye.z) + (Math.hypot(p.x - a.pos.x, p.z - a.pos.z) > 1 ? 1 : 0);
          if (away > bestD) {
            bestD = away;
            best = p;
          }
        }
        a.target.set(best.x, this.surfaceAt(best.x, best.z) + 0.02, best.z);
        a.flee = close ? 1 : 0.35;
      }
      a.flee = Math.max(0, a.flee - dt * 0.25);
      a.phase += dt * 0.8;
      this.swim.setXY(i, a.phase, 0.05);
    } else {
      // 물을 뿜어 외투막 쪽으로 쏜살같이
      const step = Math.min(d, this.maxSpeed * 2.4 * dt);
      a.pos.addScaledVector(to, step / d);
      a.face.lerp(this.tmp2.copy(to).divideScalar(-d), Math.min(1, dt * 6)).setY(0).normalize();
      const ground = this.surfaceAt(a.pos.x, a.pos.z);
      a.pos.y += (ground + (d > 0.4 ? 0.45 : 0.02) - a.pos.y) * Math.min(1, dt * 4);
      if (d - step < 0.05) {
        a.pos.copy(a.target);
        a.pause = rand(20, 40);
      }
      a.phase += dt * 6;
      this.swim.setXY(i, a.phase, 0.25);
    }
    this.mesh.setColorAt(i, this.tint.copy(this.camo).lerp(this.alarm, clamp(a.flee, 0, 1)));
  }

  private crawl(a: Agent, dt: number) {
    // 모래 위에서 작은 원을 그리며 기어가요
    const s = this.spots[a.spot];
    this.crawlAngle += dt * (this.maxSpeed / s.r);
    const ang = this.crawlAngle;
    const x = s.x + Math.cos(ang) * s.r;
    const z = s.z + Math.sin(ang) * s.r;
    a.pos.set(x, BED_Y + bedHeight(x, z) + 0.025, z);
    a.face.set(-Math.sin(ang), 0, Math.cos(ang));
    a.phase += dt * 1.5;
    this.swim.setXY(0, a.phase, 0.02);
  }

  /**
   * 닭새우: 바닥을 천천히 걸어 다니다 쉬어요.
   * 사람이 바짝 오면 꼬리를 접어 뒤로 휙 튀어 달아나요
   */
  private walk(a: Agent, i: number, dt: number, eye: THREE.Vector3, under: boolean) {
    const close = under && a.pos.distanceTo(eye) < 1.1 + this.sp.shyness;
    if (close && a.flee <= 0) {
      // 머리 반대쪽(뒤)으로 1.2m
      a.target.copy(a.pos).addScaledVector(this.tmp.copy(a.face).setY(0).normalize(), -1.2);
      this.leash(a.target, a.spot, 1);
      a.flee = 0.6;
    }
    const to = this.tmp.copy(a.target).sub(a.pos).setY(0);
    const d = to.length();
    if (a.flee > 0) {
      a.flee -= dt;
      if (d > 0.02) a.pos.addScaledVector(to, Math.min(1, (this.maxSpeed * 14 * dt) / d));
      a.pos.y = this.surfaceAt(a.pos.x, a.pos.z) + 0.12;
      this.swim.setXY(i, a.phase, 0);
      return;
    }
    if (d < 0.05) {
      a.pause -= dt;
      if (a.pause <= 0) {
        this.randomPoint(a.spot, a.target);
        a.pause = rand(3, 8);
      }
    } else {
      const step = Math.min(d, this.maxSpeed * dt);
      a.pos.addScaledVector(to, step / d);
      // 머리(더듬이) 쪽으로 걸어요
      a.face.lerp(this.tmp2.copy(to).divideScalar(d), Math.min(1, dt * 1.5)).setY(0).normalize();
    }
    pushOut(a.pos, 0.2);
    a.pos.y += (this.surfaceAt(a.pos.x, a.pos.z) + 0.02 - a.pos.y) * Math.min(1, dt * 6);
    a.phase += dt * 0.8;
    this.swim.setXY(i, a.phase, 0);
  }

  /** 가오리: 모래 위에 내려앉아요 */
  private settle(a: Agent) {
    a.pos.y = BED_Y + bedHeight(a.pos.x, a.pos.z) + 0.05;
    a.target.copy(a.pos);
    a.pause = rand(12, 25);
  }

  /** 가오리: 쉬다가, 사람이 가까이 오거나 쉴 만큼 쉬면 날개 치듯 미끄러져 자리를 옮겨요 */
  private glide(a: Agent, i: number, dt: number, eye: THREE.Vector3, under: boolean) {
    const resting = a.pos.distanceTo(a.target) < 0.05;
    if (resting) {
      a.pause -= dt;
      const close = under && a.pos.distanceTo(eye) < 1.6 + this.sp.shyness;
      if (close || a.pause <= 0) {
        // 사람 반대쪽(또는 아무 데나)으로 2~3m
        const away = close ? this.tmp.copy(a.pos).sub(eye).setY(0).normalize() : this.tmp.set(rand(-1, 1), 0, rand(-1, 1)).normalize();
        a.target.copy(a.pos).addScaledVector(away, rand(2, 3));
        this.leash(a.target, a.spot, 0);
        a.target.y = BED_Y + bedHeight(a.target.x, a.target.z) + 0.05;
        a.timer = 0;
      }
      a.phase += dt * 1.2;
      this.swim.setXY(i, a.phase, 0.015);
      return;
    }
    // 가는 동안 살짝 떠올랐다가 다시 내려앉아요
    const to = this.tmp.copy(a.target).sub(a.pos).setY(0);
    const d = to.length();
    const step = Math.min(d, this.maxSpeed * 1.2 * dt);
    if (d > 1e-4) {
      a.pos.addScaledVector(to, step / d);
      a.face.lerp(to.divideScalar(d), Math.min(1, dt * 2)).setY(0).normalize();
    }
    const bed = BED_Y + bedHeight(a.pos.x, a.pos.z);
    const lift = d > 0.4 ? 0.3 : 0.05 + d * 0.6;
    a.pos.y += (bed + lift - a.pos.y) * Math.min(1, dt * 2);
    pushOut(a.pos, 0.3);
    if (d < 0.05) this.settle(a);
    a.phase += dt * 4;
    this.swim.setXY(i, a.phase, 0.16);
  }

  private den: { at: THREE.Vector3; out: THREE.Vector3 } | null = null;

  /** 곰치가 사는 바위 틈: 줄에서 가장 가까운 암초 덩이의 줄 쪽 옆면 */
  private findDen() {
    const ray = new THREE.Raycaster();
    let best: { at: THREE.Vector3; out: THREE.Vector3; d: number } | null = null;
    for (const rock of ROCKS) {
      rock.updateMatrixWorld(true);
      const c = rock.position;
      const d = Math.hypot(c.x, c.z);
      if (d > 9 || (best && d > best.d)) continue;
      const toLine = new THREE.Vector3(-c.x, 0, -c.z).normalize();
      const y = BED_Y + bedHeight(c.x, c.z) + 0.4;
      ray.set(new THREE.Vector3(c.x, y, c.z).addScaledVector(toLine, 5), toLine.clone().negate());
      const hit = ray.intersectObject(rock, false)[0];
      if (!hit || !hit.face) continue;
      const n = hit.face.normal.clone().transformDirection(rock.matrixWorld).setY(0);
      const out = n.lengthSq() > 0.01 ? n.normalize().lerp(toLine, 0.4).normalize() : toLine;
      best = { at: hit.point.clone(), out, d };
    }
    return best ?? { at: new THREE.Vector3(3, BED_Y + 0.4, 3), out: new THREE.Vector3(-1, 0, -1).normalize(), d: 0 };
  }

  /** 곰치: 머리만 내밀고 입을 뻐끔거려요. 사람이 아주 가까이 오면 쏙 들어가요 */
  private peek(a: Agent, i: number, dt: number, eye: THREE.Vector3, under: boolean) {
    if (!this.den) this.den = this.findDen();
    const { at, out } = this.den;
    const close = under && at.distanceTo(eye) < 0.9;
    // 머리가 바깥으로 나온 길이 (몸길이 비율)
    const goal = close ? 0.08 : 0.3 + Math.sin(a.phase * 0.07) * 0.05;
    a.pause += (goal - a.pause) * Math.min(1, dt * (close ? 4 : 0.8));
    a.pos.copy(at).addScaledVector(out, (a.pause - 0.5) * this.len);
    // 고개를 천천히 두리번거려요
    const look = Math.sin(a.phase * 0.11) * 0.35;
    a.face.set(out.x * Math.cos(look) - out.z * Math.sin(look), 0.12, out.x * Math.sin(look) + out.z * Math.cos(look)).normalize();
    a.phase += dt * 2.2;
    this.swim.setXY(i, a.phase, 0.012);
  }

  /** 수면, 바닥, 암초를 뚫고 지나가지 않게 */
  private avoidWorld(p: THREE.Vector3) {
    // 해달만 수면에 떠 있어요
    p.y = clamp(p.y, BED_Y + bedHeight(p.x, p.z) + 0.15, this.sp.shape === 'otter' ? 0.02 : -0.4);
    pushOut(p, 0.12);
  }
}

// ── 말미잘 ───────────────────────────────────────────

function createAnemone() {
  const group = new THREE.Group();
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.38, 0), waterize(new THREE.MeshLambertMaterial({ color: 0x8f8577, flatShading: true }), true));
  rock.scale.y = 0.55;
  rock.position.set(ANEMONE_POS.x, BED_Y + 0.12, ANEMONE_POS.z);
  group.add(rock);

  const parts: THREE.BufferGeometry[] = [];
  const base = new THREE.Color(0xb05cc8);
  const tip = new THREE.Color(0xf2c6ff);
  for (let i = 0; i < 70; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * 0.24;
    const len = rand(0.16, 0.28);
    const g = new THREE.CylinderGeometry(0.008, 0.016, len, 4, 3).translate(0, len / 2, 0);
    g.rotateZ(Math.cos(a) * r * 2.2);
    g.rotateX(-Math.sin(a) * r * 2.2);
    g.translate(Math.cos(a) * r, 0, Math.sin(a) * r);
    const ng = g.toNonIndexed();
    const pos = ng.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let k = 0; k < pos.count; k++) c.copy(base).lerp(tip, clamp(pos.getY(k) / 0.28, 0, 1)).toArray(colors, k * 3);
    ng.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    ng.deleteAttribute('uv');
    parts.push(ng);
  }
  const geo = mergeGeometries(parts)!;
  const mat = waterize(new THREE.MeshLambertMaterial({ vertexColors: true }), false, {
    key: 'anemone',
    header: 'uniform float uTime;',
    vertex: `
      float k = max(0.0, position.y) * 3.5;
      transformed.x += sin(uTime * 1.3 + position.x * 9.0 + position.z * 5.0) * 0.05 * k;
      transformed.z += cos(uTime * 1.1 + position.x * 6.0) * 0.04 * k;
    `,
  });
  const tentacles = new THREE.Mesh(geo, mat);
  tentacles.position.copy(ANEMONE_POS).setY(ANEMONE_POS.y - 0.08);
  group.add(tentacles);
  return group;
}

// ── 바다의 물고기 전체 ─────────────────────────────────

export interface FishFocus {
  species: FishSpecies;
  /** 0~1: 1이 되면 만났어요 */
  progress: number;
}

export interface HarvestTarget {
  species: FishSpecies;
  index: number;
  small: boolean;
}

export class Fishes {
  readonly group = new THREE.Group();
  readonly species: Species[] = [];
  /** 가만히 있은 시간 (초) */
  calm = 0;
  focus: FishFocus | null = null;
  private lookT = 0;
  private lookId = '';
  private camDir = new THREE.Vector3();
  private tmp = new THREE.Vector3();

  constructor(private isMet: (id: string) => boolean, private onMeet: (sp: FishSpecies) => void) {
    // 고른 바다에 사는 물고기만 나와요
    for (const sp of FISH) {
      if (!livesIn(sp, SEA.id)) continue;
      // 밤에만 나오는 친구, 밤엔 숨는 친구
      const night = TIME.id === 'night';
      if (sp.night === 'only' && !night) continue;
      if (sp.night === 'hide' && night) continue;
      // 계절 친구: 철이 아니면 오지 않고, 제철엔 더 많이 와요
      const k = seasonCount(sp, SEASON);
      if (k <= 0) continue;
      const s = new Species(k === 1 ? sp : { ...sp, count: Math.max(1, Math.round(sp.count * k)) });
      this.species.push(s);
      this.group.add(s.mesh);
    }
    if (this.species.some((s) => s.kind === 'anemone')) this.group.add(createAnemone());
  }

  update(dt: number, time: number, diver: DiverBody, camera: THREE.Camera) {
    const eye = camera.position;
    const under = eye.y < -0.2;
    const startled = diver.kicking && diver.speed > 0.55;
    // 핀킥하지 않고 천천히 있으면 '가만히' 시간이 쌓여요
    if (!under || diver.kicking || diver.speed > 0.35) this.calm = Math.max(0, this.calm - dt * 4);
    else this.calm += dt;
    if (startled) this.calm = 0;

    for (const s of this.species) s.update(dt, time, diver, eye, this.calm, startled);
    // 29-1: 무리 전체가 안개 너머에 있으면 그 종은 안 그려요
    const far = VIEW.far + 2;
    for (const s of this.species) {
      let near = Infinity;
      for (const a of s.agents) {
        const d = a.pos.distanceToSquared(eye);
        if (d < near) near = d;
      }
      s.mesh.visible = Math.sqrt(near) - s.len < far;
    }
    this.updateFocus(dt, camera, under);
  }

  /**
   * 물질: 손 닿는 곳(1.5m)에서 화면 가운데 가까이 있는 성게·소라.
   * 작으면 small이 true예요
   */
  harvestTarget(camera: THREE.Camera): HarvestTarget | null {
    camera.getWorldDirection(this.camDir);
    let best: HarvestTarget | null = null;
    let bestDot = Math.cos(THREE.MathUtils.degToRad(20));
    for (const s of this.species) {
      if (!HARVEST.includes(s.sp.id)) continue;
      s.agents.forEach((a, i) => {
        if (a.taken || a.released) return;
        const v = this.tmp.copy(a.pos).sub(camera.position);
        v.y += 0.05 * a.scale;
        const d = v.length();
        if (d > 1.5 || d < 0.05) return;
        const dot = v.divideScalar(d).dot(this.camDir);
        if (dot > bestDot) {
          bestDot = dot;
          best = { species: s.sp, index: i, small: a.scale < SMALL };
        }
      });
    }
    return best;
  }

  /** 카메라: 화면 가운데(15도 안), maxD 안에서 가장 가운데 있는 친구 */
  photoSubject(camera: THREE.Camera, maxD = 6): FishSpecies | null {
    camera.getWorldDirection(this.camDir);
    let best: FishSpecies | null = null;
    let bestScore = 0;
    const minDot = Math.cos(THREE.MathUtils.degToRad(15));
    for (const s of this.species) {
      for (const a of s.agents) {
        if (a.taken) continue;
        const v = this.tmp.copy(a.pos).sub(camera.position);
        const d = v.length();
        if (d > maxD * Math.max(0.6, s.sp.size) || d < 0.05) continue;
        const dot = v.divideScalar(d).dot(this.camDir);
        if (dot < minDot) continue;
        // 가운데 가깝고, 가까울수록
        const score = dot - d * 0.01;
        if (score > bestScore) {
          bestScore = score;
          best = s.sp;
        }
      }
    }
    return best;
  }

  /** 망사리에 담아요 (바닥에서 사라져요) */
  take(t: HarvestTarget) {
    const a = this.find(t);
    if (!a) return;
    a.taken = true;
    a.scale = 0;
  }

  /** 작아서 놓아줬어요. 다시 따라고 하지 않아요 */
  release(t: HarvestTarget) {
    const a = this.find(t);
    if (a) a.released = true;
  }

  private find(t: HarvestTarget) {
    return this.species.find((s) => s.sp.id === t.species.id)?.agents[t.index];
  }

  /** 화면 가운데 가까이에서 1.5초 보면 만났어요 */
  private updateFocus(dt: number, camera: THREE.Camera, under: boolean) {
    camera.getWorldDirection(this.camDir);
    let best: Species | null = null;
    let bestDot = 0;
    if (under) {
      for (const s of this.species) {
        const crawler = !!s.sp.crawler || s.kind === 'octopus' || s.kind === 'still' || s.kind === 'walk';
        // 꼬치고기 떼는 멀리서도 알아볼 수 있어요
        // 바닥 친구는 가까이 가야 보여요 (대왕문어처럼 큰 친구는 조금 멀리서도)
        const maxD = crawler ? 1.7 * Math.max(1, s.sp.size / 1.5) : s.kind === 'cruise' ? 8 : 2.0 + s.sp.size * 1.4;
        const minDot = Math.cos(THREE.MathUtils.degToRad(crawler ? 16 : 13));
        for (const a of s.agents) {
          if (a.taken) continue;
          const v = this.tmp.copy(a.pos).sub(camera.position);
          const d = v.length();
          if (d > maxD || d < 0.05) continue;
          const dot = v.divideScalar(d).dot(this.camDir);
          if (dot > minDot && dot > bestDot) {
            bestDot = dot;
            best = s;
          }
        }
      }
    }
    if (best && best.sp.id === this.lookId) this.lookT = Math.min(1.6, this.lookT + dt);
    else if (best) {
      this.lookId = best.sp.id;
      this.lookT = dt;
    } else this.lookT = Math.max(0, this.lookT - dt * 2);

    const sp = best?.sp ?? FISH.find((f) => f.id === this.lookId);
    if (!sp || this.lookT <= 0) {
      this.focus = null;
      return;
    }
    const progress = clamp(this.lookT / 1.5, 0, 1);
    this.focus = { species: sp, progress };
    if (progress >= 1 && !this.isMet(sp.id)) this.onMeet(sp);
  }
}
