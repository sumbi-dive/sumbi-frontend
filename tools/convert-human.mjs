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
mesh.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, name: 'Diver' });
const exporter = new GLTFExporter();
const glb = await exporter.parseAsync(obj, { binary: true, animations: [] });
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.from(glb));
console.log('colors', counts, 'bytes', glb.byteLength);
