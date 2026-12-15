import ko from './locales/ko.json';

// 지금은 한국어만 있어요. 영어를 넣을 때는 locales/en.json을 만들고 여기서 고르면 돼요.
const strings: Record<string, string> = ko;

export function t(key: string, vars: Record<string, string | number> = {}): string {
  const text = strings[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? ''));
}
