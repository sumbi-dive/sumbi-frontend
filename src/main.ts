import * as THREE from 'three';
import { SoundEngine } from './audio/sound';
import { persist, save } from './save';
import { Controls, isTouch } from './sea/controls';
import { DiverBody } from './sea/diver';
import { Hud } from './sea/hud';
import { BUBBLE_VENT, LINE_POS, PLATE_DEPTH, SEABED_DEPTH, SeaScene } from './sea/scene';
import { Splash } from './sea/splash';
import { loadTuning } from './sea/tuning';
import './style.css';

// 3단계 소리: 1인칭으로 줄을 따라 내려가며 빛과 색, 소리로 바다를 느껴요

const tuning = loadTuning();
const touch = isTouch();

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.getElementById('app')!.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(tuning.fov, window.innerWidth / window.innerHeight, 0.05, 200);
const world = new SeaScene();
const body = new DiverBody();
const splash = new Splash(renderer.domElement);
const sound = new SoundEngine(BUBBLE_VENT);
sound.setMuted(save.muted);
world.setViewport(window.innerHeight, tuning.fov);

let running = false;

const hud = new Hud(
  document.getElementById('hud')!,
  tuning,
  touch,
  () => {
    sound.start();
    if (touch) {
      running = true;
      hud.showIntro(false);
    } else {
      controls.requestLock();
    }
  },
  () => {
    save.muted = !save.muted;
    persist();
    sound.setMuted(save.muted);
    hud.setMuted(save.muted);
  },
);
hud.setMuted(save.muted);
// 브라우저는 사용자가 처음 누를 때만 소리를 켜줘요
window.addEventListener('pointerdown', () => sound.start());
window.addEventListener('keydown', () => sound.start());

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
  world.setViewport(window.innerHeight, tuning.fov);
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
let wasUnder = false;
let lastCross = -10;
let lastFov = tuning.fov;
renderer.setAnimationLoop(() => {
  // 탭을 오래 비웠다 돌아와도 한 번에 튀지 않게
  const dt = Math.min(clock.getDelta(), 0.05);
  const time = clock.elapsedTime;
  if (running) body.update(dt, tuning);
  body.applyTo(camera, tuning, time);
  if (lastFov !== tuning.fov) {
    lastFov = tuning.fov;
    world.setViewport(window.innerHeight, tuning.fov);
  }
  world.update(camera, time, tuning);

  // 눈이 수면을 지나는 순간
  const under = world.isUnder;
  if (under !== wasUnder && time - lastCross > 0.6) {
    lastCross = time;
    if (under) splash.enter();
    else splash.exit();
  }
  if (under !== wasUnder) splash.setUnder(under);
  wasUnder = under;

  sound.update({
    camera,
    depth: -camera.position.y,
    under,
    aboveBed: camera.position.y + SEABED_DEPTH,
    speed: body.speed,
    strokes: body.strokes,
    underTime: body.underwaterTime,
    time,
    volume: tuning.volume,
    heartVolume: tuning.heartVolume,
  });
  hud.update(body.depth, body.underwaterTime, body.speed, running ? hintFor() : '');
  renderer.render(world.scene, camera);
});

// 개발 중에만: 콘솔에서 위치를 바로 옮겨 확인할 수 있게 (예: __sumbi.body.position.y = -5)
if (import.meta.env.DEV) Object.assign(window, { __sumbi: { body, tuning, sound } });
