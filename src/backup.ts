import { EMPTY_SAVE, LOG_MAX, dayKey, type LogEntry, type SaveData } from './save';

/**
 * 기록 옮기기: 일지·도감·배지·수칙을 파일 하나로 내보내고, 다른 기기나 브라우저에서 불러와요.
 * 로그인 없이 이 기기에만 저장해서, 브라우저를 바꾸거나 홈 화면 앱으로 옮길 때 이걸로 가져가요.
 * (사진은 크기가 커서 따로 담아요. 25-2)
 */
export interface BackupFile {
  app: 'sumbi';
  kind: 'save';
  version: 1;
  /** 내보낸 때 (ms) */
  at: number;
  save: SaveData;
}

/** 기기마다 다른 설정은 불러와도 지금 기기 것을 그대로 둬요 */
const DEVICE_KEYS = ['quality', 'gyro', 'saver', 'muted', 'installHidden', 'offlineReady'] as const;

/** 내보낼 파일 내용과 이름 (예: 숨비-기록-2026-12-21.json) */
export function exportBackup(s: SaveData) {
  const data: BackupFile = { app: 'sumbi', kind: 'save', version: 1, at: Date.now(), save: s };
  return { name: `숨비-기록-${dayKey(new Date())}.json`, text: JSON.stringify(data) };
}

/** 파일을 읽어 숨비 기록인지 확인해요 */
export function parseBackup(text: string): { ok: true; file: BackupFile } | { ok: false; why: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, why: '읽을 수 없는 파일이에요. 숨비에서 내보낸 .json 파일을 골라 주세요.' };
  }
  const f = raw as Partial<BackupFile>;
  if (!f || f.app !== 'sumbi' || f.kind !== 'save' || typeof f.save !== 'object' || !f.save)
    return { ok: false, why: '숨비 기록 파일이 아니에요. 숨비에서 내보낸 파일을 골라 주세요.' };
  if ((f.version ?? 1) > 1) return { ok: false, why: '더 새로운 숨비에서 만든 파일이에요. 이 기기의 숨비를 새로 열어 업데이트한 뒤 불러와 주세요.' };
  const s = f.save as Partial<SaveData>;
  // 모양이 맞는지 가볍게 확인 (배열·객체가 아니면 잘못된 파일)
  const arrays = ['fish', 'rules', 'log', 'night'] as const;
  for (const k of arrays) if (s[k] !== undefined && !Array.isArray(s[k])) return { ok: false, why: '파일 내용이 망가졌어요.' };
  if (s.log?.some((e) => typeof e?.at !== 'number')) return { ok: false, why: '파일 안 일지가 망가졌어요.' };
  return { ok: true, file: { app: 'sumbi', kind: 'save', version: 1, at: typeof f.at === 'number' ? f.at : 0, save: { ...EMPTY_SAVE, ...s } } };
}

/** 한눈에 보는 기록 */
export function summarize(s: SaveData) {
  const last = s.log.length ? Math.max(...s.log.map((e) => e.at)) : 0;
  return {
    dives: s.dives,
    log: s.log.length,
    fish: s.fish.length,
    rules: s.rules.length,
    badges: Object.keys(s.badges).length,
    maxDepth: s.maxDepth,
    last,
  };
}

const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
/** 날짜 기록은 더 이른 날을 남겨요 (처음 만난 날, 배지 얻은 날) */
function earliest(a: Record<string, string>, b: Record<string, string>) {
  const out = { ...b, ...a };
  for (const [k, v] of Object.entries(b)) if (a[k] && v < a[k]) out[k] = v;
  return out;
}

/**
 * 합치기: 두 기록에서 더 많이 한 쪽을 남겨요.
 * 친구·수칙·배지는 모두 모으고, 일지는 같은 장(같은 때·같은 모드)을 하나로, 숫자는 큰 쪽.
 * 바다·시간·날씨 같은 지금 고른 것과 기기 설정은 지금 기기 것을 둬요
 */
export function mergeSaves(cur: SaveData, inc: SaveData): SaveData {
  const seen = new Set<string>();
  const log: LogEntry[] = [];
  for (const e of [...cur.log, ...inc.log].sort((a, b) => a.at - b.at)) {
    const k = `${e.at}-${e.mode}`;
    if (seen.has(k)) continue;
    seen.add(k);
    log.push(e);
  }
  const catchAll: Record<string, number> = { ...inc.catch };
  for (const [k, n] of Object.entries(cur.catch)) catchAll[k] = Math.max(n, catchAll[k] ?? 0);
  return {
    ...cur,
    fish: union(cur.fish, inc.fish),
    met: earliest(cur.met, inc.met),
    night: union(cur.night, inc.night),
    rules: union(cur.rules, inc.rules),
    badges: earliest(cur.badges, inc.badges),
    log: log.slice(-LOG_MAX),
    dives: Math.max(cur.dives, inc.dives),
    maxDepth: Math.max(cur.maxDepth, inc.maxDepth),
    catch: catchAll,
    mulgilDays: Math.max(cur.mulgilDays, inc.mulgilDays),
    funTime: Math.max(cur.funTime, inc.funTime),
    shots: Math.max(cur.shots ?? 0, inc.shots ?? 0),
    photoOf: union(cur.photoOf ?? [], inc.photoOf ?? []),
    safetySeen: cur.safetySeen || inc.safetySeen,
    funSeen: cur.funSeen || inc.funSeen,
    haenyeoSeen: cur.haenyeoSeen || inc.haenyeoSeen,
  };
}

/** 바꾸기: 불러온 기록을 그대로 쓰되, 기기 설정은 지금 기기 것을 둬요 */
export function replaceWith(cur: SaveData, inc: SaveData): SaveData {
  const out: SaveData = { ...inc };
  for (const k of DEVICE_KEYS) (out as unknown as Record<string, unknown>)[k] = cur[k];
  return out;
}
