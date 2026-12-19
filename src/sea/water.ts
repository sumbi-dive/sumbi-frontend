import * as THREE from 'three';
import { QUALITY } from '../quality';

/**
 * 물이 빛을 먹는 정도 (1m당). 빨강이 가장 빨리, 파랑이 가장 늦게 사라져요.
 * 실제 맑은 바다의 흡수 계수를 조금 부드럽게 한 값이에요.
 */
export const BASE_ABSORB = new THREE.Vector3(0.22, 0.045, 0.02);

/** 모든 물속 재질이 함께 쓰는 값 */
export const waterUniforms = {
  uAbsorb: { value: BASE_ABSORB.clone() },
  uTime: { value: 0 },
  uCaustic: { value: 1 },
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
      `uniform vec3 uAbsorb;\nuniform float uTime;\nuniform float uCaustic;\nvarying vec3 vWPos;\nvarying vec3 vWNormal;\n${CAUSTIC_GLSL}\n` +
      shader.fragmentShader.replace(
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
          gl_FragColor.rgb *= exp(-uAbsorb * (fd + viewPath));
        }`,
      );
  };
  material.customProgramCacheKey = () => (caustics ? 'sumbi-water-caustic' : 'sumbi-water') + (extra ? `-${extra.key}` : '');
  return material;
}

type Stop = [depth: number, color: THREE.Color];
const stops = (list: [number, number][]): Stop[] => list.map(([d, c]) => [d, new THREE.Color(c)]);

// 물 자체의 색 (안개와 배경). 수면은 밝은 청록, 깊어질수록 짙은 파랑
const WATER_STOPS = stops([
  [0, 0x3ea9c2],
  [4, 0x2789ad],
  [9, 0x176a92],
  [16, 0x0d4a70],
  [30, 0x062a45],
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
