import * as THREE from 'three';

/**
 * 29-1단계 멀리 있는 것 안 그리기.
 *
 * 물속에선 안개(물빛) 너머가 하나도 안 보여요. 그래서 안개 끝보다 먼 덩어리는 아예 그리지 않아요.
 * 화면 밖에 있는 덩어리는 three.js가 알아서 빼요 (덩어리마다 경계 구가 있어야 해요)
 */

/** 지금 보이는 가장 먼 거리 (물속에선 안개 끝, 물 밖에선 아주 멀리). scene.ts가 매 프레임 정해요 */
export const VIEW = { far: 1e5 };

interface Entry {
  obj: THREE.Object3D;
  center: THREE.Vector3;
  radius: number;
  /** 다른 이유로 숨겨 둔 건지 (예: 펀다이빙에서만 보이는 것) */
  wanted: () => boolean;
}
const entries: Entry[] = [];

/**
 * 거리로 숨길 덩어리를 올려 둬요. 움직이지 않는 것만 (위치·경계는 올릴 때 한 번 재요).
 * wanted가 false면 거리와 상관없이 숨겨요
 */
export function cullByDistance(obj: THREE.Object3D, wanted: () => boolean = () => true) {
  obj.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) return;
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  entries.push({ obj, center: sphere.center, radius: sphere.radius, wanted });
}

/** 매 프레임: 안개 끝보다 먼 덩어리를 숨겨요 */
export function updateCull(eye: THREE.Vector3) {
  const far = VIEW.far + 1.5;
  for (const e of entries) e.obj.visible = e.wanted() && e.center.distanceTo(eye) - e.radius < far;
}
