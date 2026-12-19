import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FISH, type FishSpecies } from '../data';
import type { DiverBody } from './diver';
import { CHROMIS_HIDE, CORAL_SPOTS, PINNACLE, bedHeight, pushOut } from './reef';
import { PILLAR, SEABED_DEPTH } from './scene';
import { waterize } from './water';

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
 *
 * 사람과의 관계: 가만히 있으면(핀킥 없이) 몇 초 뒤부터 다가오고,
 * 겁이 많은 종일수록 늦게, 멀리서 멈춰요. 빠르게 핀킥하면 흩어져요.
 */

/** 크기 1인 물고기의 몸길이 (m). 실제보다 조금 크게 해서 잘 보이게 했어요 */
const BASE_LEN = 0.36;
const BED_Y = -SEABED_DEPTH;
/** 말미잘 자리: 바닥 플레이트에서 둘러보면 보이는 곳 */
export const ANEMONE_POS = new THREE.Vector3(-1.8, BED_Y + 0.32, 1.6);

type Kind = 'school' | 'wander' | 'pair' | 'grazer' | 'hover' | 'anemone' | 'crawl';

const KIND: Record<string, Kind> = {
  chromis: 'school',
  bluetang: 'wander',
  butterflyfish: 'pair',
  parrotfish: 'grazer',
  lionfish: 'hover',
  clownfish: 'anemone',
  nudibranch: 'crawl',
};

/** 사는 곳: 가운데, 반지름 */
const HABITAT: Record<string, [x: number, z: number, r: number]> = {
  chromis: [PINNACLE.x, PINNACLE.z, 2.5],
  bluetang: [0, 0, 8],
  butterflyfish: [PILLAR.x, PILLAR.z, 3.2],
  parrotfish: [3, 3, 6],
  lionfish: [1.6, -1.4, 0.5],
  clownfish: [ANEMONE_POS.x, ANEMONE_POS.z, 0.5],
  nudibranch: [0.7, 0.9, 0.3],
};

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// ── 모양 ─────────────────────────────────────────────

function bodyShape(sp: FishSpecies): { w: number; h: number } {
  if (sp.crawler) return { w: 0.42, h: 0.2 };
  if (sp.tall) return { w: 0.15, h: 0.78 };
  if (sp.id === 'bluetang') return { w: 0.19, h: 0.56 };
  if (sp.id === 'parrotfish') return { w: 0.26, h: 0.4 };
  if (sp.spiny) return { w: 0.24, h: 0.34 };
  return { w: 0.22, h: 0.42 };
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

function makeGeometry(sp: FishSpecies, L: number) {
  const { w, h } = bodyShape(sp);
  const parts: THREE.BufferGeometry[] = [];

  // 몸통: 구를 길게 늘이고 꼬리 쪽을 가늘게
  const body = new THREE.SphereGeometry(0.5, 16, 32).rotateX(Math.PI / 2).toNonIndexed();
  const pos = body.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    const z = pos.getZ(i);
    bodyColor(sp, x / 0.5, y / 0.5, z / 0.5, c).toArray(colors, i * 3);
    const t = z < 0 ? 1 - Math.pow(-z / 0.5, 1.5) * 0.62 : 1 - Math.pow(z / 0.5, 2) * 0.18;
    if (sp.crawler && y < 0) y *= 0.25;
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

  if (sp.crawler) {
    // 더듬이 두 개와 등 뒤의 아가미 깃털
    for (const sx of [-1, 1]) {
      parts.push(paint(new THREE.ConeGeometry(0.03 * L, 0.18 * L, 6).translate(sx * 0.07 * L, top + 0.05 * L, 0.32 * L).toNonIndexed(), finC));
    }
    parts.push(paint(new THREE.ConeGeometry(0.06 * L, 0.14 * L, 7).translate(0, top + 0.03 * L, -0.3 * L).toNonIndexed(), finC));
  } else {
    // 꼬리지느러미 (가운데가 파인 모양)
    const z0 = -0.46 * L;
    const z1 = -0.8 * L;
    const th = Math.max(0.28, h * 0.7) * L;
    parts.push(
      fin(
        [
          [0, 0, z0], [0, th, z1], [0, 0, -0.68 * L],
          [0, 0, z0], [0, 0, -0.68 * L], [0, -th, z1],
        ],
        tailC,
      ),
    );
    // 등지느러미와 뒷지느러미
    const dorsal = sp.tall ? 0.16 : 0.12;
    parts.push(fin([[0, top * 0.9, 0.22 * L], [0, top * 0.85, -0.38 * L], [0, top + dorsal * L, -0.22 * L]], finC));
    parts.push(fin([[0, -top * 0.85, -0.05 * L], [0, -top * 0.8, -0.36 * L], [0, -top - 0.08 * L, -0.3 * L]], finC));
    // 가슴지느러미
    for (const sx of [-1, 1]) {
      const x = sx * (w / 2) * L * 0.9;
      parts.push(fin([[x, -0.02 * L, 0.18 * L], [x, -0.04 * L, 0.06 * L], [x + sx * 0.12 * L, -0.1 * L, 0.02 * L]], finC));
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
  }

  // 눈
  const eyeC = new THREE.Color(0x141414);
  for (const sx of [-1, 1]) {
    const r = (sp.crawler ? 0.025 : 0.045) * L;
    parts.push(paint(new THREE.SphereGeometry(r, 8, 6).translate(sx * (w / 2) * L * 0.72, (sp.crawler ? 0.02 : 0.1) * L, 0.32 * L).toNonIndexed(), eyeC));
  }

  const geo = mergeGeometries(parts.map((g) => {
    // 합치려면 모두 같은 속성만 가져야 해요
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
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
  timer: number;
  flee: number;
  pause: number;
  phase: number;
  scale: number;
}

class Species {
  readonly mesh: THREE.InstancedMesh;
  readonly agents: Agent[] = [];
  readonly kind: Kind;
  readonly len: number;
  private swim: THREE.InstancedBufferAttribute;
  private yMin: number;
  private yMax: number;
  private home: THREE.Vector3;
  private radius: number;
  private maxSpeed: number;
  private school = new THREE.Vector3();
  private schoolTarget = new THREE.Vector3();
  private schoolTimer = 0;
  /** 산호 숲에 숨어 있는 시간 */
  private hide = 0;
  private crawlAngle = Math.random() * 6;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private tmp = new THREE.Vector3();

  constructor(readonly sp: FishSpecies) {
    this.kind = KIND[sp.id] ?? 'wander';
    this.len = BASE_LEN * sp.size;
    this.yMin = -sp.depth[1];
    this.yMax = -sp.depth[0];
    const [hx, hz, r] = HABITAT[sp.id] ?? [0, 0, 6];
    this.home = new THREE.Vector3(hx, (this.yMin + this.yMax) / 2, hz);
    this.radius = r;
    this.maxSpeed = sp.speed * 0.35;

    const geo = makeGeometry(sp, this.len);
    this.swim = new THREE.InstancedBufferAttribute(new Float32Array(sp.count * 2), 2);
    this.swim.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSwim', this.swim);
    const mat = waterize(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), false, {
      key: 'fish',
      uniforms: { uFishLen: { value: this.len } },
      header: 'attribute vec2 aSwim;\nuniform float uFishLen;',
      // 꼬리 쪽으로 갈수록 크게 좌우로 휘어요 (파도가 머리에서 꼬리로 지나가요)
      vertex: `
        float tailK = clamp(0.3 - position.z / uFishLen, 0.0, 1.6);
        transformed.x += sin(aSwim.x - position.z / uFishLen * 5.0) * aSwim.y * uFishLen * tailK * tailK;
      `,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, sp.count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < sp.count; i++) {
      const a: Agent = {
        pos: this.randomPoint(),
        vel: new THREE.Vector3(),
        face: new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)).normalize(),
        target: new THREE.Vector3(),
        offset: new THREE.Vector3(rand(-1, 1), rand(-0.4, 0.4), rand(-1, 1)).multiplyScalar(this.kind === 'school' ? 0.8 : 0.5),
        fleeDir: new THREE.Vector3(),
        timer: rand(0, 3),
        flee: 0,
        pause: 0,
        phase: rand(0, 10),
        scale: rand(0.88, 1.12),
      };
      a.target.copy(a.pos);
      this.agents.push(a);
    }
    this.school.copy(this.home);
    this.schoolTarget.copy(this.home);
    if (this.kind === 'school') for (const a of this.agents) a.pos.copy(this.home).add(a.offset);
    if (this.kind === 'crawl') this.crawl(this.agents[0], 0);
    if (this.kind === 'anemone') for (const a of this.agents) a.pos.copy(ANEMONE_POS).add(this.tmp.set(rand(-0.3, 0.3), 0.2, rand(-0.3, 0.3)));
  }

  private randomPoint(out = new THREE.Vector3()) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * this.radius;
    return out.set(this.home.x + Math.cos(a) * r, rand(this.yMin, this.yMax), this.home.z + Math.sin(a) * r);
  }

  /** 사는 곳 근처로만 다니게 */
  private leash(p: THREE.Vector3, extra = 3) {
    const dx = p.x - this.home.x;
    const dz = p.z - this.home.z;
    const d = Math.hypot(dx, dz);
    const max = this.radius + extra;
    if (d > max) {
      p.x = this.home.x + (dx / d) * max;
      p.z = this.home.z + (dz / d) * max;
    }
    p.y = clamp(p.y, this.yMin - 0.6, this.yMax + 0.6);
    return p;
  }

  update(dt: number, time: number, diver: DiverBody, eye: THREE.Vector3, curiosity: number, startled: boolean) {
    const under = eye.y < -0.2;
    const facing = diver.facing(new THREE.Vector3()).setY(0).normalize();
    const shy = this.sp.shyness;
    // 사람에게 다가오는 정도: 겁이 많을수록 늦게
    const want = clamp((curiosity - (1.5 + shy * 6)) / 4, 0, 1);
    const near = under && eye.y > this.yMin - 3 && eye.y < this.yMax + 3 && Math.hypot(eye.x - this.home.x, eye.z - this.home.z) < this.radius + 8;
    const approach = near && want > 0;
    // 눈앞, 겁 많은 종일수록 멀리
    const meet = this.tmp.copy(eye).addScaledVector(facing, 0.7 + shy * 1.5);
    meet.y -= 0.15;
    const meetPoint = this.leash(meet.clone());

    // 놀라면 흩어져요
    if (startled && under) {
      for (const a of this.agents) {
        const d = a.pos.distanceTo(eye);
        if (d < 1.6 + shy * 3 && this.kind !== 'crawl' && this.kind !== 'hover' && this.kind !== 'anemone') {
          a.flee = this.kind === 'school' ? 0.8 : 1.4;
          a.fleeDir.copy(a.pos).sub(eye).normalize().add(new THREE.Vector3(rand(-0.4, 0.4), rand(-0.2, 0.3), rand(-0.4, 0.4))).normalize();
          if (this.kind === 'school') {
            // 떼 전체가 산호 기둥 꼭대기의 가지 산호 숲으로 숨어요
            this.hide = rand(5, 7);
            this.schoolTarget.copy(CHROMIS_HIDE);
          }
        }
      }
    }

    // 떼의 중심이 천천히 돌아다녀요
    if (this.kind === 'school') {
      this.schoolTimer -= dt;
      this.hide = Math.max(0, this.hide - dt);
      if (this.hide > 0) this.schoolTarget.copy(CHROMIS_HIDE);
      else if (approach) this.schoolTarget.copy(meetPoint);
      else if (this.schoolTimer <= 0) {
        this.randomPoint(this.schoolTarget);
        this.schoolTarget.y = clamp(this.schoolTarget.y, this.yMin + 0.5, this.yMax - 0.5);
        this.schoolTimer = rand(5, 10);
      }
      const to = this.schoolTarget.clone().sub(this.school);
      const d = to.length();
      const pace = this.hide > 0 ? 2.5 : 0.7;
      if (d > 0.01) this.school.addScaledVector(to, Math.min(1, (this.maxSpeed * pace * dt) / d));
    }

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      let speed = this.maxSpeed;
      let accel = 1.5;
      a.timer -= dt;

      switch (this.kind) {
        case 'school':
          // 숨을 때는 산호 사이로 바짝 모여요
          a.target.copy(this.school).addScaledVector(a.offset, this.hide > 0 ? 0.35 : 1);
          speed *= this.hide > 0 ? 2.5 : 1.4;
          break;
        case 'wander':
        case 'pair':
        case 'grazer': {
          const leader = this.kind === 'pair' && i > 0 ? this.agents[0] : null;
          if (leader) {
            // 짝을 따라 옆에 붙어 다녀요
            const side = this.tmp.set(-leader.face.z, 0, leader.face.x).multiplyScalar(0.32);
            a.target.copy(leader.pos).add(side).addScaledVector(leader.face, -0.12);
            speed *= 1.6;
          } else if (approach) {
            a.target.copy(meetPoint).add(a.offset);
            if (this.kind === 'grazer') a.target.y = Math.min(a.target.y, this.yMax);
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
            this.randomPoint(a.target);
            if (this.kind === 'grazer') {
              // 가까운 산호를 골라 쪼러 가요
              const spots = CORAL_SPOTS.filter((c) => Math.hypot(c.x - this.home.x, c.z - this.home.z) < this.radius + 2);
              if (spots.length) a.target.copy(spots[Math.floor(Math.random() * spots.length)]);
              else a.target.y = rand(BED_Y + 0.5, BED_Y + 1.0);
            }
            a.timer = rand(4, 9);
          }
          break;
        }
        case 'hover': {
          // 거의 제자리에서 아주 천천히 떠다녀요
          a.target.set(
            this.home.x + Math.sin(time * 0.09 + i) * 0.4,
            -9.55 + Math.sin(time * 0.13) * 0.08,
            this.home.z + Math.cos(time * 0.07 + i) * 0.4,
          );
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

      // 같은 종끼리 부딪히지 않게
      for (let j = 0; j < this.agents.length; j++) {
        if (j === i) continue;
        const b = this.agents[j];
        const dx = a.pos.x - b.pos.x;
        const dy = a.pos.y - b.pos.y;
        const dz = a.pos.z - b.pos.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        const minD = this.len * 0.9;
        if (d2 < minD * minD && d2 > 1e-6) {
          const k = ((minD - Math.sqrt(d2)) / minD) * 0.8 * dt;
          a.vel.x += dx * k * 6;
          a.vel.y += dy * k * 6;
          a.vel.z += dz * k * 6;
        }
      }

      a.pos.addScaledVector(a.vel, dt);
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
      a.face.y = clamp(a.face.y, -0.6, 0.6);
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
      this.s.setScalar(a.scale);
      this.m.compose(a.pos, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.swim.needsUpdate = true;
  }

  private crawl(a: Agent, dt: number) {
    // 모래 위에서 작은 원을 그리며 기어가요
    this.crawlAngle += dt * (this.maxSpeed / this.radius);
    const ang = this.crawlAngle;
    const x = this.home.x + Math.cos(ang) * this.radius;
    const z = this.home.z + Math.sin(ang) * this.radius;
    a.pos.set(x, BED_Y + bedHeight(x, z) + 0.025, z);
    a.face.set(-Math.sin(ang), 0, Math.cos(ang));
    a.phase += dt * 1.5;
    this.swim.setXY(0, a.phase, 0.02);
  }

  /** 수면, 바닥, 암초를 뚫고 지나가지 않게 */
  private avoidWorld(p: THREE.Vector3) {
    p.y = clamp(p.y, BED_Y + bedHeight(p.x, p.z) + 0.15, -0.4);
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
    for (const sp of FISH) {
      const s = new Species(sp);
      this.species.push(s);
      this.group.add(s.mesh);
    }
    this.group.add(createAnemone());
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
    this.updateFocus(dt, camera, under);
  }

  /** 화면 가운데 가까이에서 1.5초 보면 만났어요 */
  private updateFocus(dt: number, camera: THREE.Camera, under: boolean) {
    camera.getWorldDirection(this.camDir);
    let best: Species | null = null;
    let bestDot = 0;
    if (under) {
      for (const s of this.species) {
        const crawler = !!s.sp.crawler;
        const maxD = crawler ? 1.7 : 2.0 + s.sp.size * 1.4;
        const minDot = Math.cos(THREE.MathUtils.degToRad(crawler ? 16 : 13));
        for (const a of s.agents) {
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
