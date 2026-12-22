import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { waterize } from './water';

/**
 * 29-1단계 작은 조각 합치기.
 *
 * 돌·말뚝·캔 뚜껑처럼 따로 움직이지 않는 작은 조각이 하나하나 따로 그려지면 폰에서 무거워요.
 * 같은 덩어리 안의 불투명한 단색 조각을 색을 꼭짓점에 담아 하나로 합쳐요.
 * 스스로 밝히는 빛(emissive)은 색에 비례하던 그대로 셰이더에서 다시 더해 줘요
 */

const mats = new Map<string, THREE.MeshLambertMaterial>();
function bakedMaterial(glow: number, side: THREE.Side, caustics: boolean) {
  const key = `${glow.toFixed(2)}|${side}|${caustics}`;
  let m = mats.get(key);
  if (!m) {
    m = waterize(new THREE.MeshLambertMaterial({ vertexColors: true, side }), caustics, {
      key: `baked${Math.round(glow * 100)}`,
      fragment: glow > 0 ? `totalEmissiveRadiance += diffuseColor.rgb * ${glow.toFixed(3)};` : '',
    });
    mats.set(key, m);
  }
  return m;
}

/** 이 조각을 합쳐도 되는지: 불투명 단색 램버트, 그림 없음 */
function bakeable(o: THREE.Object3D): o is THREE.Mesh {
  if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || o instanceof THREE.SkinnedMesh) return false;
  const m = o.material;
  if (!(m instanceof THREE.MeshLambertMaterial)) return false;
  return !m.transparent && !m.map && !m.alphaMap && !m.vertexColors && o.visible;
}

/**
 * root 아래 조각을 합쳐요. keep에 든 것(따로 움직이거나 보였다 숨는 것)과 그 아래는 건드리지 않아요.
 * 합친 조각은 root에 하나로 붙어요 (root 기준 위치)
 */
export function bakeStatic(root: THREE.Object3D, keep: THREE.Object3D[] = [], caustics = true) {
  const keepSet = new Set(keep);
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert();
  const found: THREE.Mesh[] = [];
  const walk = (o: THREE.Object3D) => {
    if (keepSet.has(o)) return;
    if (o !== root && bakeable(o)) found.push(o);
    for (const c of o.children) walk(c);
  };
  walk(root);
  if (found.length < 2) return;

  const groups = new Map<string, { glow: number; side: THREE.Side; geos: THREE.BufferGeometry[] }>();
  const local = new THREE.Matrix4();
  for (const mesh of found) {
    const mat = mesh.material as THREE.MeshLambertMaterial;
    // 이 게임의 조각은 emissive가 색의 몇 배로만 정해져 있어요 (0.2, 0.22 등)
    const c = mat.color;
    const glow = c.r + c.g + c.b > 0.01 ? Math.round(((mat.emissive.r + mat.emissive.g + mat.emissive.b) / (c.r + c.g + c.b)) * 100) / 100 : 0;
    const key = `${glow}|${mat.side}`;
    if (!groups.has(key)) groups.set(key, { glow, side: mat.side, geos: [] });
    let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    local.multiplyMatrices(inv, mesh.matrixWorld);
    g.applyMatrix4(local);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    groups.get(key)!.geos.push(g);
  }
  for (const mesh of found) mesh.parent?.remove(mesh);
  for (const { glow, side, geos } of groups.values()) {
    const merged = mergeGeometries(geos);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const m = new THREE.Mesh(merged, bakedMaterial(glow, side, caustics));
    m.name = 'baked';
    root.add(m);
  }
}
