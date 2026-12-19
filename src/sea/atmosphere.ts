import * as THREE from 'three';
import { SEA } from '../seas';

/** 해가 있는 방향 (위쪽, 살짝 비스듬히) */
export const SUN_DIR = new THREE.Vector3(0.35, 1, 0.25).normalize();

// 셰이더 끝에 붙이는 공통 줄: 톤 매핑과 색 공간을 다른 재질과 맞춰요
const OUTPUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

const WORLD_VERT = /* glsl */ `
  varying vec3 vW;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

// 수면 물결: 여러 방향의 사인파를 겹쳐요. 기울기로 빛의 일렁임을 만들어요
const RIPPLE_GLSL = /* glsl */ `
  vec2 rippleSlope(vec2 p, float t) {
    vec2 g = vec2(0.0);
    g += vec2(1.3, 0.0) * cos(p.x * 1.3 + t * 1.1) * 0.5;
    g += vec2(0.0, 1.7) * cos(p.y * 1.7 - t * 0.9) * 0.4;
    g += vec2(2.3, 2.3) * cos((p.x + p.y) * 2.3 + t * 1.6) * 0.15;
    g += vec2(-3.1, 2.7) * cos(-p.x * 3.1 + p.y * 2.7 + t * 2.1) * 0.08;
    return g;
  }
`;

/** 물 밖 하늘: 지평선은 옅고 위로 갈수록 파래요. 해도 하나 */
export function createSky(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uHorizon: { value: new THREE.Color(0xe4f3f8) },
      uZenith: { value: new THREE.Color(0x4fa8dc) },
      uSun: { value: SUN_DIR },
    },
    vertexShader: WORLD_VERT,
    fragmentShader: /* glsl */ `
      uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uSun;
      varying vec3 vW;
      void main() {
        vec3 d = normalize(vW - cameraPosition);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uZenith, pow(h, 0.55));
        float s = max(dot(d, uSun), 0.0);
        col += vec3(1.0, 0.95, 0.85) * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.25);
        gl_FragColor = vec4(col, 1.0);
        ${OUTPUT}
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(160, 32, 16), mat);
  sky.renderOrder = -10;
  return sky;
}

/** 물 밖에서 내려다본 수면: 비스듬히 볼수록 하늘이 비치고, 내려다볼수록 물속이 비쳐요 */
export function createSurfaceTop(size: number) {
  const uniforms = {
    uTime: { value: 0 },
    uWater: { value: new THREE.Color(SEA.surface.water) },
    uSkyHorizon: { value: new THREE.Color(0xd6eef6) },
    uSkyZenith: { value: new THREE.Color(0x4fa8dc) },
    uSun: { value: SUN_DIR },
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader: WORLD_VERT,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uWater; uniform vec3 uSkyHorizon; uniform vec3 uSkyZenith; uniform vec3 uSun;
      varying vec3 vW;
      ${RIPPLE_GLSL}
      void main() {
        vec2 g = rippleSlope(vW.xz, uTime) * 0.08;
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 v = normalize(vW - cameraPosition);
        float cosT = max(dot(-v, n), 0.0);
        float fres = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
        vec3 r = reflect(v, n);
        vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(clamp(r.y, 0.0, 1.0), 0.55));
        float spec = pow(max(dot(r, uSun), 0.0), 300.0) * 4.0;
        vec3 col = mix(uWater, sky, fres) + spec;
        // 멀어질수록 하늘빛에 녹아들어요
        float dist = distance(vW, cameraPosition);
        col = mix(col, uSkyHorizon, smoothstep(30.0, 140.0, dist));
        float alpha = mix(0.5, 0.97, fres);
        gl_FragColor = vec4(col, alpha);
        ${OUTPUT}
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 2;
  return { mesh, uniforms };
}

/**
 * 물속에서 올려다본 수면.
 * 머리 위 원(스넬의 창, 약 97도) 안으로만 하늘이 보이고, 그 바깥은 물속이 거울처럼 비쳐 어두워요.
 */
export function createSurfaceBottom(size: number) {
  const uniforms = {
    uTime: { value: 0 },
    uSky: { value: new THREE.Color(SEA.surface.sky) },
    uDeep: { value: new THREE.Color(0x1d7a9c) },
    uFog: { value: new THREE.Color(SEA.water[0]) },
    uFogFar: { value: 28 },
    uSun: { value: SUN_DIR },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms,
    vertexShader: WORLD_VERT,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uSky; uniform vec3 uDeep; uniform vec3 uFog; uniform float uFogFar; uniform vec3 uSun;
      varying vec3 vW;
      ${RIPPLE_GLSL}
      void main() {
        vec3 v = normalize(vW - cameraPosition);
        vec2 g = rippleSlope(vW.xz, uTime);
        float wobble = (g.x + g.y) * 0.05;
        // 스넬의 창: 수직에서 48.6도 안쪽
        float win = smoothstep(0.62, 0.70, v.y + wobble);
        float shimmer = 0.8 + 0.35 * sin(vW.x * 3.1 + g.x * 2.0 + uTime) * sin(vW.z * 2.7 + g.y * 2.0 - uTime * 0.8);
        vec3 sky = uSky * shimmer;
        // 해가 있는 쪽은 눈부시게
        vec3 sunUnder = normalize(vec3(uSun.x * 0.75, 1.0, uSun.z * 0.75));
        sky += vec3(1.0, 0.97, 0.9) * pow(max(dot(v, sunUnder), 0.0), 60.0 + wobble * 40.0) * 2.5;
        vec3 col = mix(uDeep * (0.8 + 0.2 * shimmer), sky, win);
        float dist = distance(vW, cameraPosition);
        col = mix(col, uFog, clamp(dist / uFogFar, 0.0, 1.0) * (1.0 - win * 0.7));
        gl_FragColor = vec4(col, 1.0);
        ${OUTPUT}
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -0.005;
  return { mesh, uniforms };
}

/** 빛줄기: 수면에서 비스듬히 내려오는 햇살. 늘 나를 향해 돌아서 판처럼 안 보여요 */
export class LightShafts {
  readonly group = new THREE.Group();
  private shafts: { mesh: THREE.Mesh; phase: number }[] = [];
  readonly uniforms = {
    uTime: { value: 0 },
    uStrength: { value: 1 },
    uColor: { value: new THREE.Color(0xd8f6ff) },
  };

  constructor(count = 16, radius = 22) {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { ...this.uniforms, uPhase: { value: 0 } },
      vertexShader: WORLD_VERT,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uStrength; uniform vec3 uColor; uniform float uPhase;
        varying vec2 vUv; varying vec3 vW;
        void main() {
          float down = 1.0 - vUv.y;
          float fall = pow(1.0 - down, 1.6);
          float side = sin(3.14159 * vUv.x);
          side *= side;
          float flicker = 0.55 + 0.45 * sin(uTime * 0.7 + uPhase) * sin(uTime * 0.43 + uPhase * 1.7);
          float dist = distance(vW, cameraPosition);
          float near = smoothstep(0.6, 3.0, dist);
          float far = 1.0 - smoothstep(18.0, 30.0, dist);
          float a = fall * side * flicker * near * far * 0.2 * uStrength;
          gl_FragColor = vec4(uColor * a, a);
          ${OUTPUT}
        }
      `,
    });
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < count; i++) {
      const w = 0.8 + rnd() * 1.8;
      const h = 9 + rnd() * 8;
      const geo = new THREE.PlaneGeometry(w, h);
      geo.translate(0, -h / 2, 0);
      const m = mat.clone();
      m.uniforms = { ...this.uniforms, uPhase: { value: rnd() * 10 } };
      const mesh = new THREE.Mesh(geo, m);
      const a = rnd() * Math.PI * 2;
      const r = 1.5 + rnd() * radius;
      mesh.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      // 해 쪽으로 살짝 기울어요
      mesh.rotation.z = 0.18;
      mesh.renderOrder = 3;
      this.group.add(mesh);
      this.shafts.push({ mesh, phase: rnd() * 10 });
    }
  }

  update(camera: THREE.Camera, time: number) {
    this.uniforms.uTime.value = time;
    for (const s of this.shafts) {
      const p = s.mesh.position;
      // 세로축만 돌려서 나를 보게 해요
      s.mesh.rotation.y = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);
      s.mesh.position.x += Math.sin(time * 0.15 + s.phase) * 0.002;
    }
  }
}

/** 떠다니는 부유물: 카메라 주변 상자 안에서 끝없이 감싸 돌아요 */
export class Particles {
  readonly points: THREE.Points;
  readonly uniforms = {
    uTime: { value: 0 },
    uCam: { value: new THREE.Vector3() },
    uBox: { value: 14 },
    uScale: { value: 400 },
    uColor: { value: new THREE.Color(0xe8f8ff) },
  };

  constructor(count = 1400) {
    const pos = new Float32Array(count * 3);
    const size = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = Math.random();
      pos[i * 3 + 1] = Math.random();
      pos[i * 3 + 2] = Math.random();
      size[i] = 0.012 + Math.pow(Math.random(), 3) * 0.05;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        uniform float uTime; uniform vec3 uCam; uniform float uBox; uniform float uScale;
        attribute float aSize;
        varying float vAlpha;
        void main() {
          vec3 p = position * uBox;
          p.y += uTime * 0.04;
          p.x += sin(uTime * 0.21 + position.z * 31.0) * 0.25;
          p.z += cos(uTime * 0.17 + position.x * 23.0) * 0.25;
          vec3 rel = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5;
          vec3 wp = uCam + rel;
          float underwater = smoothstep(0.0, 0.3, -wp.y);
          float edge = 1.0 - smoothstep(uBox * 0.3, uBox * 0.5, length(rel));
          vec4 mv = viewMatrix * vec4(wp, 1.0);
          float dist = -mv.z;
          vAlpha = underwater * edge * smoothstep(0.15, 0.6, dist);
          gl_PointSize = aSize * uScale / max(dist, 0.1);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.05, d) * vAlpha * 0.55;
          gl_FragColor = vec4(uColor, a);
          ${OUTPUT}
        }
      `,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
  }

  update(camera: THREE.Camera, time: number) {
    this.uniforms.uTime.value = time;
    this.uniforms.uCam.value.copy(camera.position);
  }
}

/** 바닥 한 곳에서 끊임없이 올라오는 공기방울 줄기. 소리도 이 자리에서 나요 */
export class BubbleColumn {
  readonly points: THREE.Points;
  readonly uniforms = {
    uTime: { value: 0 },
    uScale: { value: 400 },
    uHeight: { value: 8 },
  };

  constructor(origin: THREE.Vector3, count = 160) {
    const seed = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      seed[i * 3] = Math.random(); // 출발 시각
      seed[i * 3 + 1] = Math.random(); // 흔들림
      seed[i * 3 + 2] = 0.02 + Math.pow(Math.random(), 2) * 0.06; // 크기
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    this.uniforms.uHeight.value = -origin.y;
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        uniform float uTime; uniform float uScale; uniform float uHeight;
        attribute vec3 aSeed;
        varying float vAlpha;
        void main() {
          // 위로 갈수록 빨라지고, 좌우로 흔들려요
          float speed = 0.6 + aSeed.z * 8.0;
          float life = uHeight / speed;
          float t = mod(uTime + aSeed.x * life, life);
          float y = t * speed;
          vec3 p = vec3(
            sin(t * 3.0 + aSeed.y * 20.0) * (0.04 + y * 0.025),
            y,
            cos(t * 2.6 + aSeed.y * 13.0) * (0.04 + y * 0.025)
          );
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float dist = -mv.z;
          vAlpha = smoothstep(0.0, 0.3, t) * (1.0 - smoothstep(uHeight - 0.4, uHeight, y));
          gl_PointSize = aSeed.z * (1.0 + y * 0.06) * uScale / max(dist, 0.1);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          // 테두리가 밝고 가운데가 비치는 공기방울
          float ring = smoothstep(0.5, 0.38, d) * (0.35 + 0.65 * smoothstep(0.25, 0.45, d));
          float glint = smoothstep(0.12, 0.0, length(c - vec2(-0.14, -0.14)));
          float a = (ring + glint) * vAlpha * 0.8;
          gl_FragColor = vec4(vec3(0.92, 0.98, 1.0), a);
          ${OUTPUT}
        }
      `,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.position.copy(origin);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  update(time: number) {
    this.uniforms.uTime.value = time;
  }
}
