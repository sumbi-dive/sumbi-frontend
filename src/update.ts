/**
 * 서비스 워커 등록과 새 버전 알림 (배포본에서만. 개발 중엔 고친 게 바로 보여야 해서 쓰지 않아요)
 * - 처음 받아 두면: onReady (이제 인터넷 없이도 열려요)
 * - 새 버전을 다 받아 두면: onUpdate(apply). apply를 부르면 새 버전으로 바꾸고 다시 열어요
 *   (다이빙 중에 갑자기 바뀌지 않게, 사람이 누를 때만 바꿔요)
 */
export function registerServiceWorker(on: { onReady(): void; onUpdate(apply: () => void): void }) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  let applying = false;
  const start = async () => {
    let reg: ServiceWorkerRegistration;
    try {
      reg = await navigator.serviceWorker.register('/sw.js');
    } catch {
      return;
    }
    const waiting = (w: ServiceWorker) =>
      on.onUpdate(() => {
        applying = true;
        w.postMessage('skip-waiting');
      });
    // 이미 받아 두고 기다리던 새 버전
    if (reg.waiting && navigator.serviceWorker.controller) waiting(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state !== 'installed') return;
        // 예전 버전이 페이지를 맡고 있으면 새 버전, 아니면 처음 받아 둔 거예요
        if (navigator.serviceWorker.controller) waiting(w);
        else on.onReady();
      });
    });
    // "다시 열기"를 눌러 새 버전이 맡으면 다시 열어요 (처음 받아 둘 때는 그대로 둬요)
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (applying) location.reload();
    });
    // 앱을 오래 켜 두었다가 다시 보면 새 버전이 있는지 확인해요
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  };
  if (document.readyState === 'complete') void start();
  else window.addEventListener('load', () => void start());
}
