import * as THREE from 'three';
import { QUALITY } from '../quality';
import { SEA, TIME } from '../seas';

/**
 * 물이 빛을 먹는 정도 (1m당). 빨강이 가장 빨리, 파랑이 가장 늦게 사라져요.
 * 실제 맑은 바다의 흡수 계수를 조금 부드럽게 한 값이에요.
 */
export const BASE_ABSORB = new THREE.Vector3(...SEA.absorb);

/** 모든 물속 재질이 함께 쓰는 값 */
export const waterUniforms = {
  uAbsorb: { value: BASE_ABSORB.clone() },
  uTime: { value: 0 },
  uCaustic: { value: 1 },
  /** 밤 랜턴: 빛이 수면에서가 아니라 내 눈 쪽에서 와요 (0~1) */
  uTorch: { value: TIME.torch ? 1 : 0 },
};

/**
 * 바닥에 일렁이는 빛 그물.
 * 움직이는 점들로 칸을 나누고(보로노이), 칸과 칸의 경계를 밝게 그려 그물처럼 만들어요
 */
export const CAUSTIC_GLSL = /* glsl */ `
vec2 cHash(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
float causticCells(vec2 p, float t) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float f1 = 8.0;
  float f2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 h = cHash(i + g);
      vec2 o = 0.5 + 0.4 * sin(t * 0.9 + 6.2831 * h);
      float d = length(g + o - f);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
    }
  }
  return 1.0 - smoothstep(0.0, 0.12, f2 - f1);
}
float caustic(vec2 p, float t) {
  // 살짝 휘게 해서 격자 느낌을 없애요
  p += 0.25 * vec2(sin(p.y * 0.7 + t * 0.5), cos(p.x * 0.6 - t * 0.4));
  float a = causticCells(p * 1.1, t);
  float b = causticCells(p * 1.1 + vec2(0.37, 0.21), t * 1.07);
  return pow(a * 0.6 + b * 0.4, 1.6);
}
`;

/**
 * 일반 재질에 물 효과를 입혀요.
 * - 빛이 수면에서 물체까지, 물체에서 눈까지 지나온 물의 길이만큼 색이 빠져요 (빨강부터)
 * - caustics가 켜져 있으면 위를 향한 면에 빛 그물이 일렁여요
 */
/**
 * 꼭짓점을 직접 움직이고 싶을 때 (물고기 꼬리 흔들기, 말미잘 촉수 흔들기)
 * vertex 코드는 transformed(물체 기준 위치)를 바꾸면 돼요
 */
export interface ShaderExtra {
  key: string;
  uniforms?: Record<string, { value: unknown }>;
  header?: string;
  vertex?: string;
  /** 조각 셰이더: 빛 계산 직전(emissive 자리)에 들어가요 */
  fragment?: string;
}

export function waterize<T extends THREE.Material>(material: T, causticsWanted = false, extra?: ShaderExtra): T {
  // 가벼움 모드에서는 빛 그물 계산을 아예 빼요 (화면 점마다 하는 계산이라 폰에서 무거워요)
  const caustics = causticsWanted && QUALITY.caustics;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, waterUniforms, extra?.uniforms ?? {});
    let vs = shader.vertexShader;
    if (extra?.vertex) vs = vs.replace('#include <begin_vertex>', `#include <begin_vertex>\n${extra.vertex}`);
    shader.vertexShader =
      'varying vec3 vWPos;\nvarying vec3 vWNormal;\n' +
      (extra?.header ?? '') +
      '\n' +
      vs.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vec4 wp = vec4(transformed, 1.0);
          vec3 wn = objectNormal;
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
            wn = mat3(instanceMatrix) * wn;
          #endif
          vWPos = (modelMatrix * wp).xyz;
          vWNormal = normalize(mat3(modelMatrix) * wn);
        }`,
      );
    shader.fragmentShader =
      `uniform vec3 uAbsorb;\nuniform float uTime;\nuniform float uCaustic;\nuniform float uTorch;\nvarying vec3 vWPos;\nvarying vec3 vWNormal;\n${CAUSTIC_GLSL}\n` +
      shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${extra?.fragment ?? ''}`).replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        {
          float fd = max(0.0, -vWPos.y);
          ${
            caustics
              ? `float c = caustic(vWPos.xz, uTime) * uCaustic * max(0.0, vWNormal.y) * exp(-fd * 0.07) * step(0.001, fd);
                 gl_FragColor.rgb += gl_FragColor.rgb * c * 1.4;`
              : ''
          }
          // 물 밖 눈으로 물속을 볼 때는 물에 잠긴 구간만 계산해요
          float camAbove = max(0.0, cameraPosition.y);
          float dist = distance(vWPos, cameraPosition);
          float viewPath = dist * (fd / max(fd + camAbove, 1e-3));
          // 랜턴 빛은 내 눈에서 물체까지 왔다가 돌아와요
          float lightPath = mix(fd, dist, uTorch);
          gl_FragColor.rgb *= exp(-uAbsorb * (lightPath + viewPath));
        }`,
      );
  };
  material.customProgramCacheKey = () => (caustics ? 'sumbi-water-caustic' : 'sumbi-water') + (extra ? `-${extra.key}` : '');
  return material;
}

type Stop = [depth: number, color: THREE.Color];

// 물 자체의 색 (안개와 배경). 수면은 밝은 청록, 깊어질수록 짙어요. 색은 바다마다 달라요 (seas.json)
const STOP_DEPTHS = [0, 4, 9, 16, 30];
// 시간대에 따라 어둡게, 얕은 곳엔 노을빛·달빛을 조금 섞어요
const TINT = new THREE.Color(TIME.water.tint);
const WATER_STOPS: Stop[] = SEA.water.map((c, i) => [
  STOP_DEPTHS[i],
  new THREE.Color(c).lerp(TINT, TIME.water.mix * (1 - i / (SEA.water.length - 1))).multiplyScalar(TIME.water.bright),
]);

export function waterColorAt(depth: number, out = new THREE.Color()): THREE.Color {
  if (depth <= WATER_STOPS[0][0]) return out.copy(WATER_STOPS[0][1]);
  for (let i = 1; i < WATER_STOPS.length; i++) {
    const [d1, c1] = WATER_STOPS[i];
    const [d0, c0] = WATER_STOPS[i - 1];
    if (depth <= d1) return out.copy(c0).lerp(c1, (depth - d0) / (d1 - d0));
  }
  return out.copy(WATER_STOPS[WATER_STOPS.length - 1][1]);
}
