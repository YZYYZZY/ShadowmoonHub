const KEY = "shadowmoon.recent.v1";
const MAX = 8;

export interface RecentItem {
  id: string;
  at: number;
}

export function readRecent(): RecentItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as RecentItem[];
    return Array.isArray(list) ? list.filter((r) => r && typeof r.id === "string" && typeof r.at === "number") : [];
  } catch {
    return [];
  }
}

export function pushRecent(id: string): RecentItem[] {
  const list = readRecent().filter((r) => r.id !== id);
  list.unshift({ id, at: Date.now() });
  const next = list.slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* 存储不可用时静默降级，不阻断启动 */
  }
  return next;
}

export function clearRecent(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 忽略 */
  }
}

export function ago(ts: number): string {  const s = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}
