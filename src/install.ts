/**
 * 홈 화면에 추가 (앱처럼 설치하기).
 * - 안드로이드·데스크톱 크롬: 브라우저가 beforeinstallprompt를 주면 그걸 아껴 두었다가 버튼으로 띄워요
 * - 아이폰·아이패드: 띄울 수 있는 창이 없어서, 공유 버튼 → "홈 화면에 추가" 방법을 알려줘요
 * - 이미 홈 화면에서 열었으면 아무것도 안 보여요
 */
interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPrompt | null = null;
let installed = false;

/** 홈 화면 아이콘으로 열었는지 */
export function isStandalone() {
  return (
    matchMedia('(display-mode: fullscreen)').matches ||
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function isIOS() {
  const ua = navigator.userAgent;
  // 아이패드는 데스크톱 사파리처럼 보여서 터치로 알아봐요
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/** 지금 보여줄 안내: prompt(버튼 하나로 설치) · ios(방법 안내) · none */
export function installState(): 'prompt' | 'ios' | 'none' {
  if (installed || isStandalone()) return 'none';
  if (deferred) return 'prompt';
  if (isIOS()) return 'ios';
  return 'none';
}

/** 브라우저의 설치 창을 띄워요. 설치하면 true */
export async function promptInstall(): Promise<boolean> {
  const p = deferred;
  if (!p) return false;
  deferred = null;
  await p.prompt();
  const { outcome } = await p.userChoice;
  return outcome === 'accepted';
}

/** 시작할 때 한 번: 브라우저가 주는 설치 신호를 받아 둬요. 바뀌면 메뉴가 다시 그려지게 알려요 */
export function watchInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPrompt;
    window.dispatchEvent(new CustomEvent('sumbi:install'));
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
    window.dispatchEvent(new CustomEvent('sumbi:install', { detail: 'installed' }));
  });
}
