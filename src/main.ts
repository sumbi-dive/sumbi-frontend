import * as THREE from 'three';
import { Controls, isTouch } from './graybox/controls';
import { DiverBody } from './graybox/diver';
import { Hud } from './graybox/hud';
import { GrayScene, LINE_POS, PLATE_DEPTH } from './graybox/scene';
import { loadTuning } from './graybox/tuning';
import './style.css';

// 1단계 회색 상자: 1인칭으로 줄을 따라 내려가는 느낌만 확인해요

const tuning = loadTuning();
const touch = isTouch();

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.getElementById('app')!.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(tuning.fov, window.innerWidth / window.innerHeight, 0.05, 200);
const world = new GrayScene();
const body = new DiverBody();

let running = false;

const hud = new Hud(document.getElementById('hud')!, tuning, touch, () => {
  if (touch) {
    running = true;
    hud.showIntro(false);
  } else {
    controls.requestLock();
  }
});

const controls = new Controls(renderer.domElement, hud.kickButton, {
  look: (dx, dy) => running && body.look(dx, dy, tuning),
  kick: (on) => (body.kicking = running && on),
  lockChange: (locked) => {
    running = locked;
    hud.showIntro(!locked, true);
  },
  dragMode: () => hud.setNotice('이 브라우저는 마우스 잠금을 막아서, 화면을 누른 채 끌어서 둘러보고 스페이스로 핀킥해요'),
  toggleTuning: () => hud.toggleTuning(),
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function hintFor(): string {
  const d = body.depth;
  if (d < 0.05) return '아래를 보고 핀킥하면 물속으로 들어가요';
  if (d >= PLATE_DEPTH - 0.2) {
    const nearLine = Math.hypot(body.position.x - LINE_POS.x, body.position.z - LINE_POS.y) < 1.5;
    return nearLine ? '바닥 플레이트예요. 위를 보고 핀킥해서 올라가요' : '바닥이에요. 줄은 이 근처에 있어요. 둘러보고 위를 보며 올라가요';
  }
  if (!body.kicking && body.velocity.y > 0.05 && d < 6) return '얕은 곳에서는 몸이 저절로 떠올라요';
  return '';
}

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  // 탭을 오래 비웠다 돌아와도 한 번에 튀지 않게
  const dt = Math.min(clock.getDelta(), 0.05);
  const time = clock.elapsedTime;
  if (running) body.update(dt, tuning);
  world.update(body.depth, time);
  body.applyTo(camera, tuning, time);
  hud.update(body.depth, body.underwaterTime, body.speed, running ? hintFor() : '');
  renderer.render(world.scene, camera);
});
