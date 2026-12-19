import * as THREE from 'three';

/** 바닥 줄 끝(플레이트)과 모래 바닥 수심 (m) */
export const PLATE_DEPTH = 10;
export const SEABED_DEPTH = 10.6;
/** 다이빙 줄은 원점에 있어요 */
export const LINE_POS = new THREE.Vector2(0, 0);
/** 이만큼 넘어서는 못 가요 (m) */
export const WORLD_RADIUS = 40;

// 1단계는 일부러 회색과 단색만 써요. 색과 빛은 2단계에서 입혀요
const SKY = new THREE.Color(0xd9dde0);
const WATER = new THREE.Color(0x6f7d86);
const WATER_DEEP = new THREE.Color(0x4a555c);

/** 회색 상자 장면: 수면, 바닥, 줄, 바위, 떠다니는 점 */
export class GrayScene {
  readonly scene = new THREE.Scene();
  private fog = new THREE.Fog(WATER, 1, 26);
  private surfaceTop: THREE.Mesh;
  private surfaceBottom: THREE.Mesh;
  private motes: THREE.Points;

  constructor() {
    const s = this.scene;
    s.background = SKY.clone();

    s.add(new THREE.HemisphereLight(0xffffff, 0x555555, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(5, 20, 8);
    s.add(sun);

    // 수면: 위에서 보는 면과 아래에서 보는 면을 따로 둬요
    const surfGeo = new THREE.PlaneGeometry(WORLD_RADIUS * 4, WORLD_RADIUS * 4);
    this.surfaceTop = new THREE.Mesh(
      surfGeo,
      new THREE.MeshLambertMaterial({ color: 0x8e99a0, transparent: true, opacity: 0.94 }),
    );
    this.surfaceTop.rotation.x = -Math.PI / 2;
    s.add(this.surfaceTop);

    this.surfaceBottom = new THREE.Mesh(
      surfGeo,
      new THREE.MeshBasicMaterial({ color: 0xb8c0c5, side: THREE.BackSide, fog: false }),
    );
    this.surfaceBottom.rotation.x = -Math.PI / 2;
    this.surfaceBottom.position.y = -0.01;
    s.add(this.surfaceBottom);

    // 모래 바닥과 격자 (움직임이 눈에 잘 보이게)
    const bed = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_RADIUS * 4, WORLD_RADIUS * 4),
      new THREE.MeshLambertMaterial({ color: 0x9a9a94 }),
    );
    bed.rotation.x = -Math.PI / 2;
    bed.position.y = -SEABED_DEPTH;
    s.add(bed);
    const grid = new THREE.GridHelper(WORLD_RADIUS * 2, 40, 0x7d7d78, 0x868680);
    grid.position.y = -SEABED_DEPTH + 0.01;
    s.add(grid);

    this.buildLine();
    this.buildRocks();

    // 떠다니는 점: 내가 움직이는지 멈췄는지 알려줘요
    const count = 900;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 50;
      pos[i * 3 + 1] = -Math.random() * SEABED_DEPTH;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 50;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.motes = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xdedede, size: 0.035, transparent: true, opacity: 0.8 }));
    s.add(this.motes);
  }

  private buildLine() {
    const s = this.scene;
    const ropeMat = new THREE.MeshLambertMaterial({ color: 0xf2f2f2 });
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, PLATE_DEPTH + 0.3, 6), ropeMat);
    rope.position.set(LINE_POS.x, -(PLATE_DEPTH - 0.3) / 2, LINE_POS.y);
    s.add(rope);

    // 2m마다 표시 (깊이 감각용)
    const markMat = new THREE.MeshLambertMaterial({ color: 0x3a3a3a });
    for (let d = 2; d < PLATE_DEPTH; d += 2) {
      const mark = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 10), markMat);
      mark.position.set(LINE_POS.x, -d, LINE_POS.y);
      s.add(mark);
    }

    // 바닥 플레이트
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.04, 20), new THREE.MeshLambertMaterial({ color: 0x555555 }));
    plate.position.set(LINE_POS.x, -PLATE_DEPTH, LINE_POS.y);
    s.add(plate);
    // 플레이트 아래 추
    const weight = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), markMat);
    weight.position.set(LINE_POS.x, -PLATE_DEPTH - 0.3, LINE_POS.y);
    s.add(weight);

    // 수면 부이
    const buoy = new THREE.Mesh(new THREE.SphereGeometry(0.35, 20, 14), new THREE.MeshLambertMaterial({ color: 0x777777 }));
    buoy.position.set(LINE_POS.x, 0.05, LINE_POS.y);
    buoy.scale.y = 0.6;
    s.add(buoy);
  }

  private buildRocks() {
    // 위치를 고정해서 매번 같은 바다가 나오게 해요
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const rockMat = new THREE.MeshLambertMaterial({ color: 0x83837e, flatShading: true });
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
    // 줄 옆의 큰 바위 기둥: 8m까지 솟아 있어 중간 깊이의 기준점이 돼요
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 2.4, 3.2, 7), rockMat);
    pillar.position.set(-4.5, -SEABED_DEPTH + 1.6, -3);
    this.scene.add(pillar);
  }

  /** 물속인지 물 밖인지에 따라 하늘·안개를 바꿔요 */
  update(depth: number, time: number) {
    const s = this.scene;
    const under = depth > 0.02;
    if (under) {
      const c = WATER.clone().lerp(WATER_DEEP, Math.min(1, depth / 12));
      (s.background as THREE.Color).copy(c);
      this.fog.color.copy(c);
      s.fog = this.fog;
    } else {
      (s.background as THREE.Color).copy(SKY);
      s.fog = null;
    }
    this.surfaceTop.visible = !under;
    this.surfaceBottom.visible = under;
    this.motes.rotation.y = time * 0.004;
  }
}
