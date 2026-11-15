import { useEffect, useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { useI18n } from "./lib/i18n";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface HistoryItem {
  kind: "file" | "folder" | "app" | string;
  name: string;
  path: string;
  at: number;
  source: string;
}

const KIND_LABEL: Record<string, string> = {
  file: "文件",
  folder: "文件夹",
  app: "应用",
};

export default function HistoryView({
  onToast,
}: {
  onToast: (msg: string, bad?: boolean) => void;
}) {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [filter, setFilter] = useState<"all" | "file" | "folder" | "app">("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const { t, tag } = useI18n();

  const load = async () => {
    if (!isTauri) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      setItems(await invoke<HistoryItem[]>("history_list"));
    } catch (err) {
      onToast(t("读取历史失败：{msg}", { msg: String(err) }), true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== "all" && item.kind !== filter) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || item.path.toLowerCase().includes(q);
    });
  }, [items, filter, query]);

  const groups = useMemo(() => {
    const map = new Map<string, HistoryItem[]>();
    for (const item of filtered) {
      const key = item.at
        ? new Date(item.at * 1000).toLocaleDateString(tag, {
            month: "long",
            day: "numeric",
            weekday: "short",
          })
        : t("更早");
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return Array.from(map.entries());
  }, [filtered, t, tag]);

  const openItem = async (item: HistoryItem) => {    if (!isTauri) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_path", { path: item.path });
    } catch (err) {
      onToast(t("打开失败：{msg}", { msg: String(err) }), true);
    }
  };

  const pick = async (kind: "file" | "folder") => {
    if (!isTauri) return;
    try {
      const selected = await open({ multiple: false, directory: kind === "folder" });
      if (typeof selected !== "string") return;
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_and_record", { kind, path: selected });
      await load();
    } catch (err) {
      onToast(t("打开失败：{msg}", { msg: String(err) }), true);
    }
  };

  const counts = {
    all: items.length,
    file: items.filter((i) => i.kind === "file").length,
    folder: items.filter((i) => i.kind === "folder").length,
    app: items.filter((i) => i.kind === "app").length,
  };

  return (
    <div className="content">
      <div className="hist-top">
        <div className="hist-tabs">
          {([
            ["all", t("全部 {n}", { n: counts.all })],
            ["file", t("文件 {n}", { n: counts.file })],
            ["folder", t("文件夹 {n}", { n: counts.folder })],
            ["app", t("应用 {n}", { n: counts.app })],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              className={`hist-tab${filter === id ? " on" : ""}`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          className="hist-search"
          value={query}
          placeholder={t("搜索名称或路径")}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="hist-btn" onClick={() => void pick("file")}>{t("打开文件")}</button>
        <button className="hist-btn" onClick={() => void pick("folder")}>{t("打开文件夹")}</button>
        <button className="link-btn" onClick={() => void load()}>{t("刷新")}</button>
      </div>

      {loading && <div className="empty">{t("读取中…")}</div>}

      {!loading && groups.length === 0 && (
        <div className="empty">{t("还没有历史记录 · 打开过的文件、文件夹与启动过的应用会出现在这里")}</div>
      )}

      {groups.map(([date, list]) => (
        <section key={date} className="hist-group">
          <div className="hist-date">{date}</div>
          {list.map((item) => (
            <button
              key={`${item.path}-${item.at}`}
              className="hist-row"
              onClick={() => void openItem(item)}
              title={`${item.path}\n${t("来源：{source}", { source: item.source })}`}
            >
              <span className={`hist-kind ${item.kind}`}>
                {t(KIND_LABEL[item.kind] ?? "其他")}
              </span>
              <span className="hist-name">{item.name}</span>
              <span className="hist-path">{item.path}</span>
              <span className="hist-source">{item.source}</span>
              <span className="hist-time">
                {item.at
                  ? new Date(item.at * 1000).toLocaleTimeString(tag, {
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "—"}
              </span>
            </button>
          ))}
        </section>
      ))}
    </div>
  );
}
