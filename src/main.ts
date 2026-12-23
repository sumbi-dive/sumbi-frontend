import * as THREE from 'three';
import { SoundEngine } from './audio/sound';
import { pickedLevel } from './badges';
import { DiveFlow, type DiveMode } from './dive/flow';
import { FISH } from './data';
import { dayKey, meetFish, persist, save } from './save';
import { coralStage } from './health';
import { Controls, isTouch } from './sea/controls';
import { DiverBody } from './sea/diver';
import { Buddy } from './sea/buddy';
import { Fishes } from './sea/fish';
import { Hands } from './sea/hands';
import { WRECK_OPENINGS, bedHeight, createReef } from './sea/reef';
import { createKelpForest } from './sea/kelp';
import { Litter } from './sea/litter';
import { updateCull } from './sea/cull';
import { Nursery } from './sea/nursery';
import { RareVisitors } from './sea/rare';
import { Hud } from './sea/hud';
import { BUBBLE_VENT, SEABED_DEPTH, SeaScene, WRECK } from './sea/scene';
import { Splash } from './sea/splash';
import { loadTuning } from './sea/tuning';
import { AutoResolution } from './sea/autoRes';
import { QUALITY, saverOn } from './quality';
import { sampleFrame } from './journey';
import { Gyro } from './sea/gyro';
import { MaskFrame } from './ui/mask';
import { openFeedback } from './ui/feedback';
import { loadHuman } from './sea/human';
import { funSummaryView, haenyeoSummaryView, summaryView } from './ui/menu';
import { Overlay, typing } from './ui/overlay';
import './style.css';
import { isStandalone, watchInstall } from './install';
import { askPersist } from './backup';
import { registerServiceWorker } from './update';

// 홈 화면에 추가: 브라우저가 주는 설치 신호를 먼저 받아 둬요
watchInstall();
// 홈 화면 앱으로 열었으면 기록을 오래 보관해 달라고 조용히 부탁해요 (설치한 앱은 대개 들어줘요)
if (isStandalone()) void askPersist();
// 인터넷 없이 열기와 새 버전 알림 (새 버전 띠는 메뉴가 떠 있을 때만 보여요)
registerServiceWorker({
  onReady: () => {
    if (save.offlineReady) return;
    save.offlineReady = true;
    persist();
    overlay.toast('숨비', '이제 인터넷 없이도 열려요', '바다를 이 기기에 받아 두었어요. 바닷가처럼 인터넷이 약한 곳에서도 들어올 수 있어요.');
  },
  onUpdate: (apply) => {
    const bar = document.createElement('div');
    bar.className = 'update-bar';
    bar.innerHTML = '<span>🌊 새 바다가 준비됐어요</span><button type="button">다시 열기</button>';
    bar.querySelector('button')!.addEventListener('click', () => {
      bar.querySelector('button')!.textContent = '여는 중…';
      apply();
    });
    document.body.appendChild(bar);
  },
});
import { Samchon, Tewak } from './sea/haenyeo';
import { ROUGH, SEA, SUIT, TIME, WATER_TEMP, WEATHER } from './seas';
import { addPhoto, grab, type PhotoSubject } from './photos';
import { applyAccess, soundCaptionsOn } from './access';
import { dayStats, drawTodayCard } from './todayCard';

// 글자 크기·자막·움직임 줄이기를 먼저 반영해요 (첫 화면부터)
applyAccess();

// 8단계: 화질 모드 · 로딩 · 폰 기울여 둘러보기 · 오른쪽 절반 핀킥 · 30fps 아끼기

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
// Lv.3 켈프 숲: 32m 골짜기에서 수면 가까이까지 자라요
world.scene.add(createKelpForest());
const reefMs = performance.now() - t0;

// 1인칭 손: 카메라에 붙여요
const hands = new Hands();
camera.add(hands.group);
world.scene.add(camera);

// 버디 해솔
const buddy = new Buddy();
world.scene.add(buddy.group);

let running = false;

const hud = new Hud(
  document.getElementById('hud')!,
  tuning,
  touch,
  {
    start: (mode) => startDive(mode),
    endFun: () => {
      // 메뉴는 처음 화면으로 돌려두고, 그 위에 오늘 만난 친구를 띄워요
      hud.showIntro(true);
      flow.endFun();
    },
    endHaenyeo: () => {
      hud.showIntro(true);
      flow.endHaenyeo();
    },
    endFloat: () => {
      hud.showIntro(true);
      flow.endFloat();
    },
    current: () => (flow.phase === 'intro' ? null : flow.mode),
    openCard: (day) => void openTodayCard(day),
  },
  () => {
    save.muted = !save.muted;
    persist();
    sound.setMuted(save.muted);
    hud.setMuted(save.muted);
  },
);
hud.setMuted(save.muted);

/** 바다로 가기. 처음이거나 모드를 바꾸면 새로 시작하고, 같은 모드면 이어서 해요 */
function startDive(mode: DiveMode) {
  sound.start();
  // 너울이 높은 날은 어떤 모드를 골라도 수면에서 바다만 바라봐요 (삼촌도 물질을 쉬어요)
  if (ROUGH) mode = 'free';
  // 멈췄다가 다른 레벨을 골랐으면 그 레벨 줄에서 새로 시작해요
  const levelChanged = mode === 'free' && flow.level !== pickedLevel();
  if (flow.phase === 'intro' || flow.mode !== mode || levelChanged) {
    flow.begin(mode);
    // 드문 손님은 바다에 새로 들어올 때마다 한 번까지 와요
    rare.reset();
    // 펀다이빙: 바닥에 쓰레기를 새로 흩고, 낚싯줄에 걸린 거북을 둬요
    if (mode === 'fun') {
      litter.reset();
      litterSpotted = false;
      turtleNoticed = false;
      nurseryNoticed = false;
      // 지난번에 심은 산호가 자랐으면 해솔이 알려줘요
      const grew = nursery.refresh();
      if (grew.length) {
        const top = Math.max(...grew.map((c) => coralStage(c)));
        for (const c of grew) c.seen = coralStage(c);
        persist();
        setTimeout(
          () =>
            overlay.toast(
              '해솔',
              top >= 3 ? '심은 산호가 다 자랐어요!' : '지난번에 심은 산호가 자랐어요',
              top >= 3 ? '작은 물고기들이 찾아와 둘레를 맴돌아요. 줄 남쪽 묘목장에 가 봐요.' : `산호 ${grew.length}그루가 조금 더 컸어요. 줄 남쪽 묘목장에 들러 봐요.`,
            ),
          3500,
        );
      }
    }
    if (mode === 'haenyeo') {
      tewak.show(body);
      samchon.start(body);
      samchonSaid.clear();
      samchonHeard = false;
      setTimeout(() => samchonSay('hello', '오늘 바당 좋다', '나 따라 물질해 봐. (제주에선 어른을 남녀 없이 삼촌이라고 불러요)'), 2500);
    } else {
      tewak.hide();
      samchon.stop();
    }
    save.lastMode = mode;
    persist();
  }
  if (touch) {
    // 아이폰은 이 누른 순간에만 기울이기 허락을 물을 수 있어요
    if (save.gyro) void gyro.enable();
    gyro.reset();
    running = true;
    hud.showIntro(false);
  } else {
    controls.requestLock();
  }
}
// 브라우저는 사용자가 처음 누를 때만 소리를 켜줘요
window.addEventListener('pointerdown', () => sound.start());
window.addEventListener('keydown', () => sound.start());

const overlay = new Overlay(
  document.getElementById('hud')!,
  {
    onGo: () => flow.go(),
    onEqualize: () => flow.equalize(),
    onWrist: (on) => (flow.wrist = on),
    onCamera: () => {},
    onShutter: () => shoot(),
    onProtocol: (id) => flow.protocolStep(id),
    onPick: () => pick(),
    onPause: (p) => (flow.paused = p),
  },
  touch,
);
// 소리 자막: 켜 두었거나 소리를 껐을 때 들리는 소리를 화면에 한 줄로
sound.onCaption = (key, text, hold) => overlay.soundCaption(key, soundCaptionsOn() ? text : null, hold);
const flow = new DiveFlow(body, sound, splash, overlay, buddy);
// 다이빙을 마치면 오늘 본 바다를 보여줘요
flow.onDiveEnd = (s) => {
  const v = summaryView(s);
  const box = summaryBox(v.html);
  overlay.sheet(v.kicker, v.title, box, '쉬러 가기', undefined, 'summary');
};
/** 요약 카드 내용 + 오늘의 카드 + 맨 아래 "의견 남기기" (막 끝냈을 때가 가장 잘 기억나요) */
function summaryBox(html: string) {
  const box = document.createElement('div');
  const hasDay = !!dayStats();
  box.innerHTML = `${html}${hasDay ? '<button type="button" class="card-open">📸 오늘의 카드 보기</button>' : ''}<button type="button" class="fb-open">의견 남기기 · 1분이면 돼요</button>`;
  box.querySelector('.fb-open')!.addEventListener('click', () => openFeedback());
  box.querySelector('.card-open')?.addEventListener('click', () => void openTodayCard());
  return box;
}
/**
 * 오늘의 카드: 그날 일지를 모아 그린 그림을 카드로 띄워요 (day를 주면 그날 카드).
 * 폰에서는 공유하기로 메신저·사진첩에 바로 보내고, 어디서나 그림 파일로 저장할 수 있어요
 */
async function openTodayCard(day?: string) {
  const made = await drawTodayCard(day);
  if (!made) return;
  const { blob, stats } = made;
  const url = URL.createObjectURL(blob);
  const date = new Date(`${stats.day}T12:00:00`);
  const isToday = stats.day === dayKey(new Date());
  const file = new File([blob], `숨비-${stats.day}.png`, { type: 'image/png' });
  const canShare = !!navigator.canShare?.({ files: [file] });
  const box = document.createElement('div');
  box.className = 'today-card';
  box.innerHTML = `<img alt="" />
    <div class="card-actions">
      ${canShare ? '<button type="button" data-act="share">📤 공유하기</button>' : ''}
      <button type="button" data-act="save">💾 그림으로 저장</button>
    </div>
    <p class="card-note" aria-live="polite"></p>`;
  const img = box.querySelector('img')!;
  img.src = url;
  img.alt = `${date.getMonth() + 1}월 ${date.getDate()}일 카드: ${stats.dives}번 들어가 가장 깊이 ${stats.maxDepth.toFixed(1)}m`;
  const note = box.querySelector<HTMLElement>('.card-note')!;
  box.querySelector('[data-act="share"]')?.addEventListener('click', async () => {
    try {
      await navigator.share({ files: [file], title: '숨비 · 오늘의 바다', text: `${date.getMonth() + 1}월 ${date.getDate()}일, 해솔과 다녀온 바다 🫧` });
      note.textContent = '보냈어요.';
    } catch (e) {
      // 공유 창을 닫은 건 괜찮아요
      if ((e as DOMException).name !== 'AbortError') note.textContent = '공유하지 못했어요. 그림으로 저장해 보세요.';
    }
  });
  box.querySelector('[data-act="save"]')!.addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    note.textContent = `${file.name}로 저장했어요.`;
  });
  const title = isToday ? '오늘 다녀온 바다' : `${date.getMonth() + 1}월 ${date.getDate()}일 다녀온 바다`;
  overlay.sheet('오늘의 카드', title, box, '닫기', () => URL.revokeObjectURL(url), 'card-sheet');
}
// 그냥 떠 있기를 마치면 짧게 돌아보고 첫 화면으로
flow.onFloatEnd = (s) => {
  running = false;
  const m = Math.floor(s.time / 60);
  const sec = Math.floor(s.time % 60);
  const calm = Math.round(s.calm * 100);
  overlay.modal(
    '그냥 떠 있기',
    `${m ? `${m}분 ` : ''}${sec}초 동안 떠 있었어요`,
    [
      `숨을 원에 맞춘 정도 ${calm}%. ${calm >= 70 ? '숨이 길고 고르게 이어졌어요.' : calm >= 40 ? '중간중간 숨이 편안하게 맞았어요.' : '다음엔 원을 보면서 더 천천히 내쉬어 봐요.'}`,
      '해솔: 다이빙하지 않는 날도 바다에 오면 좋아요. 또 같이 떠 있어요.',
    ],
    '처음으로',
    () => hud.showIntro(true),
  );
};
// 펀다이빙을 끝내면 오늘 만난 친구를 보여주고 첫 화면으로
flow.onFunEnd = (s) => {
  running = false;
  const v = funSummaryView(s);
  const box = summaryBox(v.html);
  overlay.sheet(v.kicker, v.title, box, '처음으로', () => hud.showIntro(true), 'summary');
};

// 물고기
const atNight = TIME.id === 'night';
const fishes = new Fishes(
  // 밤에는 낮에 만난 친구도 '밤에 만남'으로 다시 담을 수 있어요
  (id) => save.fish.includes(id) && (!atNight || save.night.includes(id)),
  (sp) => {
    if (!meetFish(sp.id, atNight)) {
      overlay.toast('밤에 다시 만났어요 🌙', sp.name, sp.nightNote ?? '도감에 밤에 만남 표시가 생겼어요.');
      return;
    }
    sound.chime();
    overlay.toast(`새 친구 · 도감 ${save.fish.length} / ${FISH.length}`, sp.name, sp.note);
    if (sp.rule) flow.teach(sp.rule);
  },
);
world.scene.add(fishes.group);

// 물질: 테왁과 망사리, 손 닿는 성게·소라 따기
const tewak = new Tewak();
world.scene.add(tewak.group);
// 해녀 삼촌: 옆에서 자기 물질을 해요. 올라오면 멀리서도 숨비소리가 들려요
const samchon = new Samchon();
world.scene.add(samchon.group);
let samchonHeard = false;
const samchonSaid = new Set<string>();
const samchonSay = (key: string, title: string, body: string) => {
  if (samchonSaid.has(key)) return;
  samchonSaid.add(key);
  overlay.toast('🧓 삼촌', title, body);
};
samchon.onSumbi = (d) => {
  // 멀수록 작게, 사람마다 높낮이가 달라요 (삼촌은 조금 낮고 길게)
  sound.sumbi(Math.min(0.8, 3 / Math.max(1, d)), 0.88);
  if (!samchonHeard && flow.phase !== 'intro') {
    samchonHeard = true;
    samchonSay('heard', '내 숨비소리 들려?', '서로 숨비소리를 들으며 살피는 거라. 물질은 절대 혼자 안 들어가.');
    flow.teach('no-solo');
  }
};
flow.onMulgil = (e) => {
  if (e === 'letgo') samchonSay('letgo', '잘했어', '작은 건 내년에 더 커서 만나. 바당(바다)도 숨을 쉬어야지.');
  else samchonSay('greed', '물숨 먹으면 안 된다!', '하나 더 따려다 숨을 넘겨. 숨 남았을 때 올라와.');
};
flow.onHaenyeoEnd = (s) => {
  running = false;
  samchon.stop();
  tewak.hide();
  const v = haenyeoSummaryView(s);
  const box = summaryBox(v.html);
  overlay.sheet(v.kicker, v.title, box, '처음으로', () => hud.showIntro(true), 'summary');
};
function pick() {
  if (flow.phase === 'fun') return care();
  if (flow.mode !== 'haenyeo' || flow.phase !== 'dive' || flow.paused) return;
  const t = fishes.harvestTarget(camera);
  if (!t) return;
  if (t.small) {
    fishes.release(t);
    flow.letGo(t.species.name);
    return;
  }
  fishes.take(t);
  tewak.add(t.species.id);
  flow.addCatch(t.species.id, t.species.name);
}

// ── 바다 지키기 (펀다이빙) ──────────────────────────────
const litter = new Litter();
world.scene.add(litter.group);
let litterSpotted = false;
let turtleNoticed = false;
let lastLoosen = 0;
// 산호 묘목장: 줄 남쪽 모래밭
const nursery = new Nursery();
world.scene.add(nursery.group);
let nurseryNoticed = false;
function care() {
  if (flow.paused) return;
  const t = litter.target(camera);
  if (!t) {
    const p = nursery.target(camera);
    if (p?.kind === 'empty' && flow.canPlant) {
      flow.plantCoral(p.plot);
      nursery.refresh();
      sound.pop();
    }
    return;
  }
  if (t.kind === 'turtle') {
    // 빨리 다가가면 거북이 놀라요: 거의 멈춰야 풀 수 있어요
    if (body.speed > 0.6) {
      flow.tooFast();
      return;
    }
    // 한 바퀴씩 천천히: 바로 이어서 누르면 기다려요
    const now = performance.now();
    if (now - lastLoosen < 900) return;
    lastLoosen = now;
    const done = litter.loosen();
    if (done) sound.chime();
    else sound.pop();
    flow.untangle(litter.turtleLeft);
    return;
  }
  if (t.home) {
    litter.leave(t);
    flow.leaveHome(t.name, t.home);
    return;
  }
  litter.take(t);
  sound.pop();
  flow.pickLitter(t.name);
}

// ── 드문 만남: 멀리서 노래하며 지나가는 혹등고래 ────────────
const rare = new RareVisitors();
world.scene.add(rare.group);
rare.onSound = (kind, v) => (kind === 'whale' ? sound.whaleSong(v) : sound.dolphinCall(v));
rare.onEvent = (e, def) => {
  if (e === 'song') flow.rareSong(def);
  else if (e === 'pass') flow.rarePass(def);
  else if (e === 'close') flow.rareClose(def);
  else if (e === 'met') flow.meetRare(def);
};

// ── 수중 카메라 ───────────────────────────────────────
let shotPending = false;
let lastShot = 0;
function shoot() {
  if (!overlay.cameraOn || flow.paused || performance.now() - lastShot < 600) return;
  lastShot = performance.now();
  shotPending = true;
}
const camDir = new THREE.Vector3();
const toThing = new THREE.Vector3();
/** 화면 가운데 있는 것: 물고기 → 해솔 → 난파선 → 바다 */
function photoSubject(): PhotoSubject {
  const fish = fishes.photoSubject(camera);
  if (fish) return { kind: 'fish', id: fish.id, name: fish.name };
  camera.getWorldDirection(camDir);
  const inView = (p: THREE.Vector3, maxD: number, deg: number) => {
    const v = toThing.copy(p).sub(camera.position);
    const d = v.length();
    return d < maxD && v.divideScalar(d).dot(camDir) > Math.cos(THREE.MathUtils.degToRad(deg));
  };
  if (buddy.group.visible && inView(buddy.position, 8, 20)) return { kind: 'buddy', name: '해솔' };
  const guest = rare.inView(camera);
  if (guest) return { kind: 'rare', id: guest.id, name: guest.name };
  if (body.depth > 3 && inView(new THREE.Vector3(WRECK.x, -SEABED_DEPTH + 1, WRECK.z), 16, 35)) return { kind: 'wreck', name: '난파선' };
  return { kind: 'sea', name: `${SEA.name} ${body.depth.toFixed(1)}m` };
}
/** 렌더 바로 뒤에 불러요: 그 순간의 그림을 잘라 사진첩에 넣어요 */
function takePhoto() {
  shotPending = false;
  const subject = photoSubject();
  const depth = body.depth;
  const blob = grab(renderer.domElement, overlay.viewfinderRect());
  overlay.flash();
  sound.shutter();
  void blob
    .then((b) => (b ? addPhoto({ at: Date.now(), blob: b, subject, sea: SEA.id, time: TIME.id, weather: WEATHER.id, depth: Math.round(depth * 10) / 10 }) : 0))
    .then((n) => n && flow.photo(subject, n))
    .catch(() => flow.photo(subject, 0));
}

window.addEventListener('keydown', (e) => {
  if (e.repeat || !running || overlay.paused || typing(e)) return;
  if (e.key === 'Enter') {
    if ((flow.phase === 'dive' && flow.mode === 'haenyeo') || flow.phase === 'fun') pick();
    else flow.go();
  }
  else if (e.code === 'KeyE') flow.equalize();
  else if (e.code === 'KeyQ' && (flow.phase === 'dive' || flow.phase === 'fun')) overlay.setWrist(true);
  // 카메라: C를 누르는 동안 들고, 떼면 찰칵
  else if (e.code === 'KeyC' && (flow.phase === 'dive' || flow.phase === 'fun')) overlay.setCamera(true);
  else if (['Digit1', 'Digit2', 'Digit3'].includes(e.code)) overlay.pressProtocolSlot(Number(e.code.slice(5)) - 1);
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyQ') overlay.setWrist(false);
  if (e.code === 'KeyC' && overlay.cameraOn) {
    shoot();
    // 찍은 화면을 그린 다음에 내려요
    setTimeout(() => overlay.setCamera(false), 120);
  }
});

// 폰 기울여 둘러보기
const gyro = new Gyro((dy, dp) => running && !overlay.paused && body.turn(dy, dp));
window.addEventListener('sumbi:setting', (e) => {
  const name = (e as CustomEvent<string>).detail;
  if (name === 'gyro') {
    if (save.gyro) void gyro.enable();
    else gyro.disable();
  }
  if (name === 'saver') autoRes.target = saverOn() ? 30 : 60;
});
// 터치에서 멈추기: 메뉴로 돌아가요
hud.pauseButton.addEventListener('click', () => {
  running = false;
  flow.hold(false);
  hud.showIntro(true, true);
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
  lastFov = -1; // 세로·가로가 바뀌면 시야각도 다시 맞춰요
});

const clock = new THREE.Clock();
let wasUnder = false;
/** 찬물에 처음 얼굴을 담갔는지 (페이지마다 한 번) */
let coldFelt = false;
let lastCross = -10;
let lastFov = -1;
autoRes.target = saverOn() ? 30 : 60;
// 다른 탭·앱으로 가면 소리도 쉬어요 (화면은 브라우저가 알아서 멈춰요)
document.addEventListener('visibilitychange', () => {
  sound.setSuspended(document.hidden);
  gyro.reset();
});
let lastDraw = 0;
renderer.setAnimationLoop((now: number) => {
  const active = running && !overlay.paused;
  // 배터리 아끼기면 1초에 30번, 메뉴·카드가 떠 있으면 1초에 10번만 그려요
  const fps = !active ? 10 : saverOn() ? 30 : 0;
  if (fps && now - lastDraw < 1000 / fps - 4) return;
  lastDraw = now;
  // 탭을 오래 비웠다 돌아와도 한 번에 튀지 않게
  const raw = clock.getDelta();
  const dt = Math.min(raw, 0.05);
  if (active && !document.hidden) autoRes.update(raw);
  if (active && !document.hidden) sampleFrame(raw);
  const time = clock.elapsedTime;
  if (active) {
    flow.update(dt);
    body.update(dt, tuning);
    buddy.update(dt, time, body);
    fishes.update(dt, time, body, camera);
    if (flow.phase !== 'intro') rare.update(dt, camera, world.isUnder);
  }
  hands.update(active ? dt : 0, flow.handsState());
  body.applyTo(camera, tuning, time);
  if (lastFov !== camera.fov) {
    lastFov = camera.fov;
    world.setViewport(window.innerHeight, camera.fov);
  }
  world.update(camera, time, tuning);

  // 물질: 손 닿는 것 알려주기, 테왁 움직이기
  if (flow.mode === 'haenyeo') {
    const t = flow.phase === 'dive' ? fishes.harvestTarget(camera) : null;
    flow.pickable = t ? { name: t.species.name, small: t.small } : null;
    overlay.setPick(!!t && running);
    tewak.update(dt, time, body, flow.phase === 'breathe' || flow.phase === 'sumbi');
    if (!flow.paused) samchon.update(dt, time, body);
  }

  // 바다 지키기: 손 닿는 쓰레기·거북 알려주기
  litter.show(flow.phase === 'fun');
  nursery.show(flow.phase === 'fun');
  if (flow.phase === 'fun') {
    if (active) {
      litter.update(dt, body.position);
      nursery.update(dt);
    }
    const t = litter.target(camera);
    const p = t ? null : nursery.target(camera);
    flow.care = t
      ? { name: t.name, home: t.home, turtle: t.kind === 'turtle', left: litter.turtleLeft }
      : p
        ? { name: '산호', home: null, turtle: false, plot: { kind: p.kind, stage: p.stage } }
        : null;
    const canPlant = p?.kind === 'empty' && flow.canPlant;
    overlay.setPick((!!t || canPlant) && running, canPlant ? '심기' : !t ? '줍기' : t.kind === 'turtle' ? '풀기' : t.home ? '두기' : '줍기');
    if (!nurseryNoticed && nursery.near(body.position)) {
      nurseryNoticed = true;
      flow.nearNursery();
    }
    if (!litterSpotted && !t && body.depth > 2) {
      const seen = litter.spotted(camera);
      if (seen) {
        litterSpotted = true;
        flow.spotLitter(seen);
      }
    }
    if (!turtleNoticed && litter.turtleTangled && litter.turtlePos.distanceTo(body.position) < 6) {
      turtleNoticed = true;
      flow.nearTurtle();
    }
  } else flow.care = null;

  // 난파선 둘레 (배 가운데서 7m 안, 5m보다 깊을 때)
  if (Math.hypot(body.position.x - WRECK.x, body.position.z - WRECK.z) < 7 && body.depth > 5) {
    flow.nearWreck(Math.min(...WRECK_OPENINGS.map((p) => p.distanceTo(body.position))));
  }

  // 눈이 수면을 지나는 순간
  const under = world.isUnder;
  if (under !== wasUnder && time - lastCross > 0.6) {
    lastCross = time;
    if (under) splash.enter();
    // 찬물에 처음 얼굴을 담그면 움찔해요
    if (under && SUIT.cold && !coldFelt) {
      coldFelt = true;
      body.jolt(WATER_TEMP <= 16 ? 0.7 : 0.45);
      overlay.talk('해솔', `물이 ${WATER_TEMP}도라 차갑죠? 숨이 훅 들어오면 길게 내쉬어요. 금방 익숙해져요.`);
    }
    // 밤 첫 입수: 강사가 밤 다이빙 수칙을 알려줘요
    if (under && atNight) flow.teach('night-buddy');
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
    aboveBed: camera.position.y + SEABED_DEPTH - bedHeight(camera.position.x, camera.position.z),
    speed: body.speed,
    strokes: body.strokes,
    underTime: body.underwaterTime,
    time,
    volume: tuning.volume,
    heartVolume: tuning.heartVolume,
    still: !body.kicking,
  });
  // 바라보는 물고기: 처음이면 고리가 차오르고, 이미 만난 친구면 이름을 보여줘요
  const focus = fishes.focus;
  const known = focus && save.fish.includes(focus.species.id);
  overlay.setFocus(Math.max(focus && !known ? focus.progress : 0, rare.progress));
  // 카메라를 들면 이름은 뷰파인더에 보여서, 아래 줄엔 '찰칵' 안내가 나와요
  const fishName = known && !overlay.cameraOn && !flow.saying && focus.progress > 0.4 ? `${focus.species.name} · ${focus.species.scientific}` : '';
  // 물질 중 손 닿는 게 있으면 이름보다 '따기' 안내가 먼저예요
  const cap = flow.pickable || flow.care ? flow.caption : fishName ? { text: fishName, tone: 'name' as const } : flow.caption;
  hud.update(body.depth, body.underwaterTime, body.speed, running ? cap : null);
  updateCull(camera.position);
  renderer.render(world.scene, camera);
  if (shotPending) takePhoto();
  if (overlay.cameraOn) {
    const f = fishes.photoSubject(camera);
    overlay.setViewfinder(f ? f.name : '');
  }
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
if (import.meta.env.DEV) Object.assign(window, { __sumbi: { body, tuning, sound, flow, buddy, fishes, hands, renderer, world, reefMs, autoRes, QUALITY, gyro, controls, samchon, tewak, litter, nursery, rare } });
