/**
 * 수중 카메라 사진첩: 사진(그림 파일)은 크기가 커서 localStorage 대신 브라우저의 IndexedDB에 둬요.
 * 저장 공간을 아끼려고 640×480 JPEG로 줄이고, 가장 최근 PHOTO_MAX장만 남겨요
 */
export interface PhotoSubject {
  kind: 'fish' | 'buddy' | 'wreck' | 'sea' | 'rare';
  /** 물고기 id, 드문 친구 id (humpback) */
  id?: string;
  name: string;
}

export interface Photo {
  id: number;
  at: number;
  blob: Blob;
  subject: PhotoSubject;
  sea: string;
  time: string;
  weather: string;
  depth: number;
}

export const PHOTO_MAX = 60;
export const PHOTO_W = 640;
export const PHOTO_H = 480;

const DB = 'sumbi-photos';
const STORE = 'photos';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

/** 같은 사진인지 알아보는 열쇠 (찍은 때와 찍은 것) */
export const photoKey = (p: Pick<Photo, 'at' | 'subject'>) => `${p.at}-${p.subject.name}`;

/** 넘치면 찍은 때가 오래된 것부터 지워요 (불러온 옛 사진이 뒤에 들어와도 맞게). 남은 장수를 돌려줘요 */
async function trim(store: IDBObjectStore): Promise<number> {
  const all = (await done(store.getAll())) as Photo[];
  all.sort((a, b) => a.at - b.at);
  const over = all.slice(0, Math.max(0, all.length - PHOTO_MAX));
  for (const p of over) await done(store.delete(p.id));
  return all.length - over.length;
}

/** 새 사진을 넣고, 넘치면 오래된 것부터 지워요. 지금 장수를 돌려줘요 */
export async function addPhoto(p: Omit<Photo, 'id'>): Promise<number> {
  const db = await open();
  const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
  await done(store.add(p));
  const n = await trim(store);
  db.close();
  return n;
}

/** 다른 기기에서 가져온 사진을 더해요 (이미 있는 사진은 건너뛰어요). 새로 더한 장수를 돌려줘요 */
export async function importPhotos(list: Omit<Photo, 'id'>[]): Promise<number> {
  const db = await open();
  const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
  const have = new Set(((await done(store.getAll())) as Photo[]).map(photoKey));
  let added = 0;
  for (const p of list) {
    if (have.has(photoKey(p))) continue;
    have.add(photoKey(p));
    await done(store.add(p));
    added++;
  }
  await trim(store);
  db.close();
  return added;
}

/** 사진 모두 (새로 찍은 것부터) */
export async function listPhotos(): Promise<Photo[]> {
  const db = await open();
  const all = (await done(db.transaction(STORE).objectStore(STORE).getAll())) as Photo[];
  db.close();
  return all.sort((a, b) => b.at - a.at);
}

export async function deletePhoto(id: number) {
  const db = await open();
  await done(db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id));
  db.close();
}

/**
 * 지금 그린 화면에서 뷰파인더 틀 안(frame, 화면 좌표)을 잘라 JPEG로.
 * 틀이 없으면 가운데를 4:3으로. 렌더 바로 뒤, 같은 순간에 불러야 그림이 남아 있어요
 */
export function grab(canvas: HTMLCanvasElement, frame?: DOMRect): Promise<Blob | null> {
  const out = document.createElement('canvas');
  out.width = PHOTO_W;
  out.height = PHOTO_H;
  const cw = canvas.width;
  const ch = canvas.height;
  let x: number, y: number, w: number, h: number;
  const box = canvas.getBoundingClientRect();
  if (frame && frame.width > 0 && box.width > 0) {
    const k = cw / box.width;
    x = (frame.left - box.left) * k;
    y = (frame.top - box.top) * k;
    w = frame.width * k;
    h = frame.height * k;
  } else {
    w = Math.min(cw, (ch * PHOTO_W) / PHOTO_H);
    h = (w * PHOTO_H) / PHOTO_W;
    x = (cw - w) / 2;
    y = (ch - h) / 2;
  }
  out.getContext('2d')!.drawImage(canvas, x, y, w, h, 0, 0, PHOTO_W, PHOTO_H);
  return new Promise((res) => out.toBlob((b) => res(b), 'image/jpeg', 0.78));
}
