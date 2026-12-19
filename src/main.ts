import * as THREE from 'three';
import { SoundEngine } from './audio/sound';
import { DiveFlow } from './dive/flow';
import { FISH } from './data';
import { meetFish, persist, save } from './save';
import { Controls, isTouch } from './sea/controls';
import { DiverBody } from './sea/diver';
import { Buddy } from './sea/buddy';
import { Fishes } from './sea/fish';
import { Hands } from './sea/hands';
import { createReef } from './sea/reef';
import { Hud } from './sea/hud';
import { BUBBLE_VENT, SEABED_DEPTH, SeaScene } from './sea/scene';
import { Splash } from './sea/splash';
import { loadTuning } from './sea/tuning';
import { AutoResolution } from './sea/autoRes';
import { QUALITY } from './quality';
import { MaskFrame } from './ui/mask';
import { loadHuman } from './sea/human';
import { summaryView } from './ui/menu';
import { Overlay } from './ui/overlay';
import './style.css';

// 7-1단계: 첫 화면 메뉴 · 안전 안내 · 도감 · 수칙 노트 · 다이빙마다 "오늘 본 바다" 요약

const tuning = loadTuning();
const touch = isTouch();

const renderer = new THREE.WebGLRenderer({ antialias: QUALITY.antialias, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.setSize(window.innerWidth, window.innerHeight);
document.getElementById('app')!.appendChild(renderer.domElement);
const autoRes = new AutoResolution(renderer, QUALITY.maxPixelRatio, QUALITY.minPixelRatio);

const camera = new THREE.PerspectiveCamera(tuning.fov, window.innerWidth / window.innerHeight, 0.05, 200);
const world = new SeaScene();
const body = new DiverBody();
const splash = new Splash(renderer.domElement);
const mask = new MaskFrame(document.getElementById('mask')!);
const sound = new SoundEngine(BUBBLE_VENT);
sound.setMuted(save.muted);
world.setViewport(window.innerHeight, tuning.fov);

// 산호초 (물고기보다 먼저 만들어야 물고기가 피해 다닐 수 있어요)
const t0 = performance.now();
world.scene.add(createReef());
const reefMs = performance.now() - t0;

// 1인칭 손: 카메라에 붙여요
const hands = new Hands();
camera.add(hands.group);
world.scene.add(camera);

// 버디 해솔
const buddy = new Buddy();
world.scene.add(buddy.group);

let running = false;
let started = false;

const hud = new Hud(
  document.getElementById('hud')!,
  tuning,
  touch,
  () => {
    sound.start();
    if (!started) {
      started = true;
      flow.begin();
    }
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

const overlay = new Overlay(
  document.getElementById('hud')!,
  {
    onGo: () => flow.go(),
    onEqualize: () => flow.equalize(),
    onWrist: (on) => (flow.wrist = on),
    onProtocol: (id) => flow.protocolStep(id),
    onPause: (p) => (flow.paused = p),
  },
  touch,
);
const flow = new DiveFlow(body, sound, splash, overlay, buddy);
// 다이빙을 마치면 오늘 본 바다를 보여줘요
flow.onDiveEnd = (s) => {
  const v = summaryView(s);
  const box = document.createElement('div');
  box.innerHTML = v.html;
  overlay.sheet(v.kicker, v.title, box, '쉬러 가기', undefined, 'summary');
};

// 물고기
const fishes = new Fishes(
  (id) => save.fish.includes(id),
  (sp) => {
    if (!meetFish(sp.id)) return;
    sound.chime();
    overlay.toast(`새 친구 · 도감 ${save.fish.length} / ${FISH.length}`, sp.name, sp.note);
    if (sp.rule) flow.teach(sp.rule);
  },
);
world.scene.add(fishes.group);

window.addEventListener('keydown', (e) => {
  if (e.repeat || !running || overlay.paused) return;
  if (e.key === 'Enter') flow.go();
  else if (e.code === 'KeyE') flow.equalize();
  else if (e.code === 'KeyQ' && flow.phase === 'dive') overlay.setWrist(true);
  else if (['Digit1', 'Digit2', 'Digit3'].includes(e.code)) overlay.pressProtocolSlot(Number(e.code.slice(5)) - 1);
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyQ') overlay.setWrist(false);
});

const controls = new Controls(renderer.domElement, hud.kickButton, {
  look: (dx, dy) => running && body.look(dx, dy, tuning),
  kick: (on) => flow.hold(running && on),
  lockChange: (locked) => {
    running = locked;
    hud.showIntro(!locked, true);
  },
  dragMode: () => hud.setNotice('이 브라우저는 마우스 잠금을 막아서, 화면을 누른 채 끌어서 둘러보고 스페이스로 숨·핀킥해요'),
  toggleTuning: () => hud.toggleTuning(),
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  world.setViewport(window.innerHeight, tuning.fov);
});

const clock = new THREE.Clock();
let wasUnder = false;
let lastCross = -10;
let lastFov = tuning.fov;
renderer.setAnimationLoop(() => {
  // 탭을 오래 비웠다 돌아와도 한 번에 튀지 않게
  const raw = clock.getDelta();
  const dt = Math.min(raw, 0.05);
  if (running && !document.hidden) autoRes.update(raw);
  const time = clock.elapsedTime;
  const active = running && !overlay.paused;
  if (active) {
    flow.update(dt);
    body.update(dt, tuning);
    buddy.update(dt, time, body);
    fishes.update(dt, time, body, camera);
  }
  hands.update(active ? dt : 0, flow.handsState());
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
  // 마스크와 유리 물방울
  mask.set(flow.maskOn);
  splash.setWet(!under && flow.maskOn);
  splash.update(dt);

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
  // 바라보는 물고기: 처음이면 고리가 차오르고, 이미 만난 친구면 이름을 보여줘요
  const focus = fishes.focus;
  const known = focus && save.fish.includes(focus.species.id);
  overlay.setFocus(focus && !known ? focus.progress : 0);
  const fishName = known && focus.progress > 0.4 ? `${focus.species.name} · ${focus.species.scientific}` : '';
  hud.update(body.depth, body.underwaterTime, body.speed, running ? (fishName ? { text: fishName, tone: 'name' } : flow.caption) : null);
  renderer.render(world.scene, camera);
  firstFrame();
});

// 첫 화면을 그리고 사람 모델까지 받으면 로딩 화면을 걷어요 (모델이 늦으면 8초 뒤엔 그냥 열어요)
let firstFrame: () => void;
const drawn = new Promise<void>((r) => (firstFrame = r));
Promise.race([Promise.all([drawn, loadHuman()]), new Promise((r) => setTimeout(r, 8000))]).then(() => {
  const el = document.getElementById('loading');
  el?.classList.add('done');
  setTimeout(() => el?.remove(), 700);
});

// 개발 중에만: 콘솔에서 위치를 바로 옮겨 확인할 수 있게 (예: __sumbi.body.position.y = -5)
if (import.meta.env.DEV) Object.assign(window, { __sumbi: { body, tuning, sound, flow, buddy, fishes, hands, renderer, world, reefMs, autoRes, QUALITY } });
