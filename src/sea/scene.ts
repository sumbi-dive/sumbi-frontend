import * as THREE from 'three';
import { QUALITY } from '../quality';
import { SEA, TIME, WEATHER } from '../seas';
import { Rain } from './rain';
import { BubbleColumn, LightShafts, Particles, SUN_DIR, createSky, createSurfaceBottom, createSurfaceTop } from './atmosphere';
import type { Tuning } from './tuning';
import { liveClarity } from '../health';
import { VIEW } from './cull';
import { BASE_ABSORB, waterColorAt, waterUniforms, waterize } from './water';

/** 바닥 줄 끝(플레이트)과 모래 바닥 수심 (m) */
export const PLATE_DEPTH = 10;
export const SEABED_DEPTH = 10.6;
/** 다이빙 줄은 원점에 있어요 */
export const LINE_POS = new THREE.Vector2(0, 0);
/**
 * 블루홀: 산호초 동쪽 끝에 움푹 꺼진 깊은 구멍. 둘레(outer)에서 안쪽(inner)까지 비탈로 떨어져 바닥이 depth(m)예요.
 * Lv.2 줄이 한가운데에 내려가요
 */
export const BLUE_HOLE = { x: 25, z: -4, inner: 6, outer: 9.5, depth: 22 };
/**
 * 켈프 골짜기: 산호초 서쪽의 넓고 깊은 골짜기. 바닥이 depth(m)이고, 큰 켈프가 수면 가까이까지 자라 숲을 이뤄요.
 * Lv.3 줄이 한가운데에 내려가요 (kelp.ts)
 */
export const KELP_VALLEY = { x: -20, z: -12, inner: 8, outer: 12.5, depth: 32 };
/**
 * 난파선: 줄에서 18m쯤 떨어진 모래밭. 길이 10m 배가 0.6m 묻혀 옆으로 0.2 라디안 기울었어요.
 * yaw는 뱃머리가 보는 방향, depth는 뱃전에서 용골까지
 */
export const WRECK = { x: -14, z: 12, yaw: 0.5, list: 0.2, len: 10, beam: 3.2, depth: 2.0, sink: 0.6 };

/** 산호 묘목장: 줄 남쪽 모래밭. 산호 나무에 조각을 길러 둘레 빈자리에 옮겨 심어요 (nursery.ts) */
export const NURSERY = { x: -2.5, z: 6.5 };
/** 레벨마다 다이빙 줄: 위치와 끝 플레이트 수심 */
export interface DiveLine {
  level: 1 | 2 | 3;
  pos: THREE.Vector2;
  plate: number;
}
export const LINES: DiveLine[] = [
  { level: 1, pos: LINE_POS, plate: 10 },
  { level: 2, pos: new THREE.Vector2(BLUE_HOLE.x, BLUE_HOLE.z), plate: 20 },
  { level: 3, pos: new THREE.Vector2(KELP_VALLEY.x, KELP_VALLEY.z), plate: 30 },
];
/** 이만큼 넘어서는 못 가요 (m) */
export const WORLD_RADIUS = 40;
/** 공기방울 줄기가 올라오는 곳: 줄 옆 바위 기둥 꼭대기 */
export const BUBBLE_VENT = new THREE.Vector3(-4.5, -SEABED_DEPTH + 3.2, -3);
/** 줄 옆 바위 기둥 (물고기가 피해 다녀요) */
export const PILLAR = { x: -4.5, z: -3, top: -SEABED_DEPTH + 3.2, rTop: 1.2, rBottom: 2.4 };

const lambert = (color: THREE.ColorRepresentation, caustics = false, flat = false) =>
  waterize(new THREE.MeshLambertMaterial({ color, flatShading: flat }), caustics);

/**
 * 바다 무대: 하늘, 수면(위/아래), 깊이별 물빛과 색 흡수, 빛줄기, 커스틱, 부유물, 줄과 바위.
 * 물고기와 말미잘은 fish.ts에 있어요
 */
export class SeaScene {
  readonly scene = new THREE.Scene();
  private fog = new THREE.Fog(waterColorAt(0), 0.5, 28);
  private sky: THREE.Mesh;
  private surfaceTop: ReturnType<typeof createSurfaceTop>;
  private surfaceBottom: ReturnType<typeof createSurfaceBottom>;
  private shafts = new LightShafts();
  private particles = new Particles(QUALITY.particles);
  private bubbles = new BubbleColumn(BUBBLE_VENT);
  /** 밤: 내 주변에만 촘촘한 야광 플랑크톤 */
  private plankton?: Particles;
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private waterColor = new THREE.Color();
  private under = false;
  /** 밤에 켜는 다이버 랜턴 */
  private torch?: THREE.SpotLight;
  private lastCam = new THREE.Vector3();
  private lastTime = 0;
  private glow = 0;
  /** 비 오는 날 내 둘레의 빗줄기 */
  private rain?: Rain;
  private lastUpdate = 0;

  constructor() {
    const s = this.scene;
    s.background = waterColorAt(0);
    // 안개는 늘 켜두고 거리만 바꿔요. 껐다 켜면 셰이더를 다시 만들어 끊겨요
    s.fog = this.fog;

    this.hemi = new THREE.HemisphereLight(SEA.light.sky, SEA.light.ground, 1.5);
    s.add(this.hemi);
    this.sun = new THREE.DirectionalLight(TIME.sunColor, 1.8);
    this.sun.position.copy(SUN_DIR).multiplyScalar(30);
    s.add(this.sun);

    if (TIME.torch) {
      // 머리에 단 랜턴: 보는 쪽을 비춰요
      this.torch = new THREE.SpotLight(0xfff1dc, 4.5, 13, 0.42, 0.6, 0.8);
      s.add(this.torch, this.torch.target);
    }

    this.sky = createSky();
    s.add(this.sky);

    const size = WORLD_RADIUS * 6;
    this.surfaceTop = createSurfaceTop(size);
    this.surfaceBottom = createSurfaceBottom(size);
    s.add(this.surfaceTop.mesh, this.surfaceBottom.mesh);

    // 모래 바닥: 가운데는 비워 둬요 (블루홀이 파여 있어서). 가까운 바닥은 reef.ts가 덮어요
    const bed = new THREE.Mesh(new THREE.RingGeometry(44, size * 0.72, 48, 1), lambert(SEA.sand, true));
    bed.rotation.x = -Math.PI / 2;
    // 가까운 바닥은 reef.ts의 물결 모래가 덮어요. 이건 멀리 보이는 바닥이에요
    bed.position.y = -SEABED_DEPTH - 0.2;
    s.add(bed);

    for (const line of LINES) this.buildLine(line);
    this.buildRocks();

    s.add(this.shafts.group);
    s.add(this.particles.points);
    s.add(this.bubbles.points);

    if (WEATHER.rain > 0) {
      this.rain = new Rain(WEATHER.rain);
      s.add(this.rain.group);
    }

    if (TIME.glow) {
      this.plankton = new Particles(QUALITY.particles);
      this.plankton.uniforms.uBox.value = 6;
      this.plankton.uniforms.uSparkOnly.value = 1;
      s.add(this.plankton.points);
    }
  }

  private buildLine(line: DiveLine) {
    const s = this.scene;
    const { pos, plate: depth } = line;
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, depth + 0.3, 6), lambert(0xf7f4ea));
    rope.position.set(pos.x, -(depth - 0.3) / 2, pos.y);
    s.add(rope);

    // 2m마다 표시. 10m 표시는 크고 주황이라 깊은 줄에서도 알아봐요
    const markMat = lambert(0x2b2b2b);
    const tenMat = lambert(0xff6a2b);
    for (let d = 2; d < depth; d += 2) {
      const ten = d % 10 === 0;
      const mark = new THREE.Mesh(new THREE.CylinderGeometry(ten ? 0.07 : 0.04, ten ? 0.07 : 0.04, ten ? 0.2 : 0.12, 10), ten ? tenMat : markMat);
      mark.position.set(pos.x, -d, pos.y);
      s.add(mark);
    }

    // 끝 플레이트 (노랑)
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.04, 20), lambert(0xffd23f));
    plate.position.set(pos.x, -depth, pos.y);
    s.add(plate);
    const weight = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), markMat);
    weight.position.set(pos.x, -depth - 0.3, pos.y);
    s.add(weight);

    // 수면 부이 (주황). Lv.2 부이는 흰 줄무늬, Lv.3 부이는 초록 줄무늬가 있어요
    const buoy = new THREE.Mesh(new THREE.SphereGeometry(0.35, 24, 16), lambert(0xff6a2b));
    buoy.position.set(pos.x, 0.05, pos.y);
    buoy.scale.y = 0.6;
    s.add(buoy);
    if (line.level >= 2) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.045, 8, 24), lambert(line.level === 3 ? 0x3fae5a : 0xffffff));
      band.rotation.x = Math.PI / 2;
      band.position.set(pos.x, 0.07, pos.y);
      s.add(band);
    }
  }

  /** 공기방울이 올라오는 바위 기둥. 나머지 암초와 산호는 reef.ts에 있어요 */
  private buildRocks() {
    const rockMat = lambert(SEA.pillar, true, true);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(PILLAR.rTop, PILLAR.rBottom, 3.2, 7), rockMat);
    pillar.position.set(PILLAR.x, -SEABED_DEPTH + 1.6, PILLAR.z);
    this.scene.add(pillar);
  }

  get isUnder() {
    return this.under;
  }

  /** 수심, 시간, 숫자 맞추기 값에 맞춰 물빛을 바꿔요 */
  update(camera: THREE.PerspectiveCamera, time: number, t: Tuning) {
    const depth = -camera.position.y;
    const under = depth > 0;
    this.under = under;

    waterUniforms.uTime.value = time;
    // 바다가 살아나면 물이 조금 더 맑아요 (health.ts)
    waterUniforms.uAbsorb.value.copy(BASE_ABSORB).multiplyScalar(t.absorb * liveClarity.absorb);
    waterColorAt(Math.max(0, depth), this.waterColor);
    const bg = this.scene.background as THREE.Color;
    if (under) {
      bg.copy(this.waterColor);
      this.fog.color.copy(this.waterColor);
      this.fog.near = 0.5;
      this.fog.far = t.visibility * TIME.visibility * liveClarity.visibility;
      VIEW.far = this.fog.far;
    } else {
      // 물 밖에서는 안개를 아주 멀리 보내 사실상 꺼요
      this.fog.near = 1e4;
      this.fog.far = 1e5;
      VIEW.far = 1e5;
    }

    // 깊어질수록 주변 빛도 줄어요. 켈프 숲 안은 잎이 해를 가려 더 어둑해요
    const kd = Math.hypot(camera.position.x - KELP_VALLEY.x, camera.position.z - KELP_VALLEY.z);
    const canopy = under ? THREE.MathUtils.clamp((KELP_VALLEY.outer + 2 - kd) / 5, 0, 1) * THREE.MathUtils.clamp(depth / 4, 0, 1) : 0;
    const dim = Math.exp(-Math.max(0, depth) * 0.06) * (1 - 0.4 * canopy);
    this.hemi.intensity = 1.5 * TIME.light * (under ? 0.75 + 0.25 * dim : 1);
    this.sun.intensity = 1.8 * TIME.light * (under ? dim : 1);
    waterUniforms.uCaustic.value = t.caustics * TIME.caustics;

    if (this.torch) {
      // 물 밖에선 꺼 둬요
      this.torch.visible = under;
      this.torch.position.copy(camera.position);
      camera.getWorldDirection(this.torch.target.position).multiplyScalar(4).add(camera.position);
      this.torch.target.updateMatrixWorld();
    }
    if (TIME.glow) {
      // 빨리 움직일수록 플랑크톤이 더 반짝여요
      const dt = Math.max(1e-3, time - this.lastTime);
      const speed = this.lastCam.distanceTo(camera.position) / dt;
      this.lastCam.copy(camera.position);
      this.lastTime = time;
      const want = under ? THREE.MathUtils.clamp((speed - 0.15) / 0.8, 0, 1) : 0;
      this.glow += (want - this.glow) * (want > this.glow ? 0.12 : 0.012);
      this.plankton!.uniforms.uGlow.value = this.glow;
      this.plankton!.update(camera, time);
    }

    this.sky.visible = !under;
    this.sky.position.copy(camera.position);
    this.surfaceTop.mesh.visible = !under;
    this.surfaceTop.uniforms.uTime.value = time;
    this.surfaceBottom.mesh.visible = under;
    this.surfaceBottom.uniforms.uTime.value = time;
    this.surfaceBottom.uniforms.uFog.value.copy(this.waterColor);
    this.surfaceBottom.uniforms.uFogFar.value = t.visibility * TIME.visibility;
    this.surfaceBottom.uniforms.uDeep.value.copy(waterColorAt(Math.max(0, depth) + 6)).multiplyScalar(0.9);

    this.shafts.group.visible = under;
    // 켈프 사이로 새어 드는 빛줄기는 가늘어요
    this.shafts.uniforms.uStrength.value = t.rays * TIME.shafts.strength * (1 - 0.45 * canopy);
    this.shafts.update(camera, time);
    this.particles.update(camera, time);
    this.bubbles.update(time);
    if (this.rain) this.rain.update(Math.min(0.1, Math.max(0, time - this.lastUpdate)), camera);
    this.lastUpdate = time;
  }

  setViewport(heightPx: number, fovDeg: number) {
    // 부유물 크기가 화면 크기와 시야각에 맞게 보이도록
    const scale = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
    this.particles.uniforms.uScale.value = scale;
    this.bubbles.uniforms.uScale.value = scale;
    if (this.plankton) this.plankton.uniforms.uScale.value = scale;
  }
}
