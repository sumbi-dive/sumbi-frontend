// FBX → GLB (사용법: node tools/convert-human.mjs <Animated Human.fbx> public/models/human.glb)
// 동작은 빼고, 웻슈트 색을 꼭짓점 색으로 미리 칠해요.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
const P = new URL('../node_modules/three', import.meta.url).pathname;
globalThis.self = globalThis;
globalThis.FileReader = class {
  readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); this.onload?.({ target: this }); }); }
  readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = `data:${b.type};base64,` + Buffer.from(r).toString('base64'); this.onloadend?.(); this.onload?.({ target: this }); }); }
};
const THREE = await import(P + '/build/three.module.js');
const { FBXLoader } = await import(P + '/examples/jsm/loaders/FBXLoader.js');
const { GLTFExporter } = await import(P + '/examples/jsm/exporters/GLTFExporter.js');
const { mergeVertices } = await import(P + '/examples/jsm/utils/BufferGeometryUtils.js');
console.warn = () => {};
const [src, out] = process.argv.slice(2);
const buf = readFileSync(src);
const obj = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
obj.animations = [];
let mesh; obj.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
const g = mesh.geometry;
const bones = mesh.skeleton.bones.map((b) => b.name);
const uv = g.attributes.uv, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
const C = {
  skin: new THREE.Color('#e3b08f'),
  eyes: new THREE.Color('#1a1a1a'),
  hood: new THREE.Color('#1b2633'),
  suit: new THREE.Color('#1d3550'),
  stripe: new THREE.Color('#2ec4b6'),
};
const colors = new Float32Array(uv.count * 3);
const counts = {};
for (let i = 0; i < uv.count; i++) {
  // 이 꼭짓점을 가장 많이 움직이는 뼈
  let best = 0, bw = -1;
  for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
  const bone = bones[best] ?? '';
  const row = Math.floor((1 - uv.getY(i)) * 32); // 그림 위에서부터 몇 번째 줄
  let c;
  if (row <= 5) c = /Head|Neck|Hand/.test(bone) ? 'skin' : 'suit'; // 피부: 얼굴·손만 남기고 나머지는 웻슈트
  else if (row <= 10) c = 'eyes';
  else if (row <= 16) c = 'hood'; // 머리카락은 후드로
  else if (row <= 22) c = 'suit';
  else c = 'suit';
  counts[c] = (counts[c] ?? 0) + 1;
  C[c].toArray(colors, i * 3);
}
g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
g.deleteAttribute('uv');
// 파일 줄이기: 같은 꼭짓점은 하나로 합치고, 색과 뼈 무게는 0~255 정수로 저장해요
// 각진(평면) 음영이라 법선은 화면에서 계산해요 (flatShading). 법선을 빼면 꼭짓점을 훨씬 많이 합칠 수 있어요
g.deleteAttribute('normal');
const merged = mergeVertices(g, 1e-4);
const toU8 = (attr) => {
  const out = new Uint8Array(attr.count * attr.itemSize);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.min(1, Math.max(0, attr.array[i])) * 255);
  return new THREE.BufferAttribute(out, attr.itemSize, true);
};
merged.setAttribute('color', toU8(merged.attributes.color));
// 뼈 무게는 반올림하면 합이 1에서 조금 어긋나서, 가장 큰 값으로 맞춰요
const w = merged.attributes.skinWeight;
const wq = toU8(w);
for (let i = 0; i < w.count; i++) {
  let sum = 0, big = 0;
  for (let k = 0; k < 4; k++) { sum += wq.array[i * 4 + k]; if (wq.array[i * 4 + k] > wq.array[i * 4 + big]) big = k; }
  wq.array[i * 4 + big] += 255 - sum;
}
merged.setAttribute('skinWeight', wq);
const mi = merged.attributes.skinIndex;
merged.setAttribute('skinIndex', new THREE.BufferAttribute(Uint8Array.from(mi.array), 4));
console.log('vertices', g.attributes.position.count, '→', merged.attributes.position.count);
mesh.geometry = merged;
mesh.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, name: 'Diver' });
const exporter = new GLTFExporter();
const glb = await exporter.parseAsync(obj, { binary: true, animations: [] });
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.from(glb));
console.log('colors', counts, 'bytes', glb.byteLength);
