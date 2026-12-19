import * as THREE from 'three';
import { BubbleColumn, LightShafts, Particles, SUN_DIR, createSky, createSurfaceBottom, createSurfaceTop } from './atmosphere';
import type { Tuning } from './tuning';
import { BASE_ABSORB, waterColorAt, waterUniforms, waterize } from './water';

/** 바닥 줄 끝(플레이트)과 모래 바닥 수심 (m) */
export const PLATE_DEPTH = 10;
export const SEABED_DEPTH = 10.6;
/** 다이빙 줄은 원점에 있어요 */
export const LINE_POS = new THREE.Vector2(0, 0);
/** 이만큼 넘어서는 못 가요 (m) */
export const WORLD_RADIUS = 40;
/** 공기방울 줄기가 올라오는 곳: 줄 옆 바위 기둥 꼭대기 */
export const BUBBLE_VENT = new THREE.Vector3(-4.5, -SEABED_DEPTH + 3.2, -3);

const lambert = (color: number, caustics = false, flat = false) =>
  waterize(new THREE.MeshLambertMaterial({ color, flatShading: flat }), caustics);

/**
 * 2단계 바다: 산호나 물고기 없이 빛과 색만으로 바다처럼.
 * 하늘, 수면(위/아래), 깊이별 물빛과 색 흡수, 빛줄기, 커스틱, 부유물
 */
export class SeaScene {
  readonly scene = new THREE.Scene();
  private fog = new THREE.Fog(0x3ea9c2, 0.5, 28);
  private sky: THREE.Mesh;
  private surfaceTop: ReturnType<typeof createSurfaceTop>;
  private surfaceBottom: ReturnType<typeof createSurfaceBottom>;
  private shafts = new LightShafts();
  private particles = new Particles();
  private bubbles = new BubbleColumn(BUBBLE_VENT);
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private waterColor = new THREE.Color();
  private under = false;

  constructor() {
    const s = this.scene;
    s.background = new THREE.Color(0x3ea9c2);
    // 안개는 늘 켜두고 거리만 바꿔요. 껐다 켜면 셰이더를 다시 만들어 끊겨요
    s.fog = this.fog;

    this.hemi = new THREE.HemisphereLight(0xd6f3ff, 0x3b6f80, 1.5);
    s.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff4e0, 1.8);
    this.sun.position.copy(SUN_DIR).multiplyScalar(30);
    s.add(this.sun);

    this.sky = createSky();
    s.add(this.sky);

    const size = WORLD_RADIUS * 6;
    this.surfaceTop = createSurfaceTop(size);
    this.surfaceBottom = createSurfaceBottom(size);
    s.add(this.surfaceTop.mesh, this.surfaceBottom.mesh);

    // 모래 바닥
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(size, size, 1, 1), lambert(0xe2d3ad, true));
    bed.rotation.x = -Math.PI / 2;
    bed.position.y = -SEABED_DEPTH;
    s.add(bed);

    this.buildLine();
    this.buildRocks();
    this.buildSwatches();

    s.add(this.shafts.group);
    s.add(this.particles.points);
    s.add(this.bubbles.points);
  }

  private buildLine() {
    const s = this.scene;
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, PLATE_DEPTH + 0.3, 6), lambert(0xf7f4ea));
    rope.position.set(LINE_POS.x, -(PLATE_DEPTH - 0.3) / 2, LINE_POS.y);
    s.add(rope);

    // 2m마다 표시
    const markMat = lambert(0x2b2b2b);
    for (let d = 2; d < PLATE_DEPTH; d += 2) {
      const mark = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 10), markMat);
      mark.position.set(LINE_POS.x, -d, LINE_POS.y);
      s.add(mark);
    }

    // 바닥 플레이트 (노랑)
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.04, 20), lambert(0xffd23f));
    plate.position.set(LINE_POS.x, -PLATE_DEPTH, LINE_POS.y);
    s.add(plate);
    const weight = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), markMat);
    weight.position.set(LINE_POS.x, -PLATE_DEPTH - 0.3, LINE_POS.y);
    s.add(weight);

    // 수면 부이 (주황)
    const buoy = new THREE.Mesh(new THREE.SphereGeometry(0.35, 24, 16), lambert(0xff6a2b));
    buoy.position.set(LINE_POS.x, 0.05, LINE_POS.y);
    buoy.scale.y = 0.6;
    s.add(buoy);
  }

  private buildRocks() {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const rockMat = lambert(0x8f8577, true, true);
    for (let i = 0; i < 46; i++) {
      const angle = rnd() * Math.PI * 2;
      const dist = 2.5 + rnd() * 28;
      const size = 0.4 + rnd() * 1.8;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), rockMat);
      rock.position.set(Math.cos(angle) * dist, -SEABED_DEPTH + size * 0.4, Math.sin(angle) * dist);
      rock.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      rock.scale.y = 0.5 + rnd() * 0.6;
      this.scene.add(rock);
    }
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 2.4, 3.2, 7), rockMat);
    pillar.position.set(-4.5, -SEABED_DEPTH + 1.6, -3);
    this.scene.add(pillar);
  }

  /**
   * 색 확인용 상자: 줄 옆 1m, 5m, 9.6m에 빨강·주황·노랑·초록·파랑을 똑같이 달아요.
   * 깊어질수록 빨강부터 빠지는 걸 눈으로 비교할 수 있어요 (물고기와 산호가 생기면 지워요)
   */
  private buildSwatches() {
    const colors = [0xe53935, 0xfb8c00, 0xfdd835, 0x43a047, 0x1e88e5];
    const mats = colors.map((c) => lambert(c));
    const geo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    for (const depth of [1, 5, 9.6]) {
      colors.forEach((_, i) => {
        const box = new THREE.Mesh(geo, mats[i]);
        box.position.set(LINE_POS.x + 0.3 + i * 0.18, -depth, LINE_POS.y);
        this.scene.add(box);
      });
    }
    // 바닥의 빨간 상자들 (멀리서 보면 거의 검게 보여요)
    const redMat = lambert(0xd84343, false, true);
    for (const [x, z, s] of [[3, -2, 0.6], [-2.5, 3.5, 0.45], [6, 4, 0.8]] as const) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), redMat);
      box.position.set(x, -SEABED_DEPTH + s / 2, z);
      box.rotation.y = x;
      this.scene.add(box);
    }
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
    waterUniforms.uAbsorb.value.copy(BASE_ABSORB).multiplyScalar(t.absorb);
    waterUniforms.uCaustic.value = t.caustics;

    waterColorAt(Math.max(0, depth), this.waterColor);
    const bg = this.scene.background as THREE.Color;
    if (under) {
      bg.copy(this.waterColor);
      this.fog.color.copy(this.waterColor);
      this.fog.near = 0.5;
      this.fog.far = t.visibility;
    } else {
      // 물 밖에서는 안개를 아주 멀리 보내 사실상 꺼요
      this.fog.near = 1e4;
      this.fog.far = 1e5;
    }

    // 깊어질수록 주변 빛도 줄어요
    const dim = Math.exp(-Math.max(0, depth) * 0.06);
    this.hemi.intensity = 1.5 * (under ? 0.75 + 0.25 * dim : 1);
    this.sun.intensity = 1.8 * (under ? dim : 1);

    this.sky.visible = !under;
    this.sky.position.copy(camera.position);
    this.surfaceTop.mesh.visible = !under;
    this.surfaceTop.uniforms.uTime.value = time;
    this.surfaceBottom.mesh.visible = under;
    this.surfaceBottom.uniforms.uTime.value = time;
    this.surfaceBottom.uniforms.uFog.value.copy(this.waterColor);
    this.surfaceBottom.uniforms.uFogFar.value = t.visibility;
    this.surfaceBottom.uniforms.uDeep.value.copy(waterColorAt(Math.max(0, depth) + 6)).multiplyScalar(0.9);

    this.shafts.group.visible = under;
    this.shafts.uniforms.uStrength.value = t.rays;
    this.shafts.update(camera, time);
    this.particles.update(camera, time);
    this.bubbles.update(time);
  }

  setViewport(heightPx: number, fovDeg: number) {
    // 부유물 크기가 화면 크기와 시야각에 맞게 보이도록
    const scale = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
    this.particles.uniforms.uScale.value = scale;
    this.bubbles.uniforms.uScale.value = scale;
  }
}
