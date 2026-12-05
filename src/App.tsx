import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { APPS, type AppEntry, type AppStatus } from "./lib/registry";
import { ago, clearRecent, pushRecent, readRecent, type RecentItem } from "./lib/recent";
import HistoryView from "./HistoryView";
import BusView from "./BusView";
import UsageView from "./UsageView";
import TodayCard from "./TodayCard";
import { CovenantGate } from "../../../packages/covenant/Covenant";
import "../../../packages/covenant/covenant.css";
import { PreferenceControls, PreferencePanel, useI18n } from "./lib/i18n";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/* ---------------- 图标 ---------------- */
function Icon({ id, size = 12 }: { id: string; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  switch (id) {
    case "zip":
      return (
        <svg {...common}>
          <rect x="3" y="8" width="18" height="13" rx="1" />
          <path d="M12 3v5M12 11v2M12 16v2" />
        </svg>
      );
    case "drop":
      return (
        <svg {...common}>
          <path d="M12 3v10" />
          <path d="m8 9.5 4 4 4-4" />
          <path d="M4 15v3.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V15" />
        </svg>
      );
    case "player":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
          <path d="M7 4.5v15l13-7.5Z" />
        </svg>
      );
    case "photo":
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="16" rx="1" />
          <circle cx="8.5" cy="9" r="1.6" />
          <path d="m3.5 17.5 5-4.8 3.6 3.1 3.4-3.4 5 5.1" />
        </svg>
      );
    case "store":
      return (
        <svg {...common}>
          <path d="M4.5 8h15l-1 11.5a1.5 1.5 0 0 1-1.5 1.4H7a1.5 1.5 0 0 1-1.5-1.4Z" />
          <path d="M8.5 8V6a3.5 3.5 0 0 1 7 0v2" />
        </svg>
      );
    case "hub":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="7" height="7" />
          <rect x="14" y="3" width="7" height="7" />
          <rect x="3" y="14" width="7" height="7" />
          <rect x="14" y="14" width="7" height="7" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <rect x="4" y="4" width="16" height="16" rx="1" />
        </svg>
      );
  }
}

const SearchIcon = ({ size = 11 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4.5 4.5" />
  </svg>
);

const GearIcon = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2.2" />
    <circle cx="7" cy="17" r="2.2" />
  </svg>
);

const MinIcon = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth={1.2}>
    <path d="M2 5h6" strokeLinecap="square" />
  </svg>
);

const MaxIcon = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth={1.2}>
    <rect x="2" y="2" width="6" height="6" />
  </svg>
);

const RestoreIcon = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth={1.2}>
    <rect x="1.5" y="3.5" width="5" height="5" />
    <path d="M3.5 3.5v-2h5v5h-2" />
  </svg>
);

const CloseIcon = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth={1.2}>
    <path d="m2 2 6 6M8 2l-6 6" />
  </svg>
);

/* ---------------- 状态点 ---------------- */
function statusClass(s: AppStatus) {
  if (s === "error") return "sq bad";
  if (s === "installed" || s === "running") return "sq gold";
  return "sq gray";
}

/* ---------------- 主组件 ---------------- */
export default function App() {
  const { t, td, locale } = useI18n();
  const [query, setQuery] = useState("");
  const [searchFocus, setSearchFocus] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(APPS[0]?.id ?? "");
  const [recent, setRecent] = useState<RecentItem[]>(() => readRecent());
  const [toast, setToast] = useState<{ msg: string; bad?: boolean } | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [closeToTray, setCloseToTray] = useState(true);
  const [startMinimized, setStartMinimized] = useState(false);
  const [view, setView] = useState<"apps" | "history" | "usage" | "bus">("apps");

  const inputRef = useRef<HTMLInputElement>(null);
  const tileRefs = useRef(new Map<string, HTMLDivElement>());
  const toastTimer = useRef<number | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return APPS;
    return APPS.filter((a) =>
      [a.name, a.shortName, a.tagline, t(a.tagline), a.category].some((v) => v.toLowerCase().includes(q))
    );
  }, [query, t]);

  const selected = useMemo(
    () => filtered.find((a) => a.id === selectedId) ?? filtered[0] ?? null,
    [filtered, selectedId]
  );

  const showToast = useCallback((msg: string, bad = false) => {
    setToast({ msg: td(msg), bad });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3600);
  }, [td]);

  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, []);

  /* 选中即记录“最近” */
  const select = useCallback((app: AppEntry) => {
    setSelectedId(app.id);
    setRecent(pushRecent(app.id));
  }, []);

  /* 首次聚焦搜索框 */
  useEffect(() => {
    inputRef.current?.focus();
    if (isTauri) {
      void import("@tauri-apps/api/core").then(({ invoke }) => invoke("app_ready"));
    }
  }, []);

  /* 选中项滚动到可视区域 */
  useEffect(() => {
    const el = selectedId ? tileRefs.current.get(selectedId) : null;
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const launch = useCallback(
    async (app: AppEntry) => {
      if (app.status === "planned") {
        showToast(t("{name} 尚未安装：Store 接入后可安装", { name: app.name }));
        return;
      }
      if (!isTauri) {
        showToast(t("预览模式：桌面外壳未运行，无法启动应用"));
        return;
      }
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("launch_app", { path: app.entry, name: app.name });
        showToast(t("已启动 {name}", { name: app.name }));
      } catch (err) {
        const msg = String(err);
        if (msg.includes("未找到")) showToast(t("{name} 尚未安装", { name: app.name }));
        else showToast(t("启动失败：{msg}", { msg }), true);
      }
    },
    [showToast, t]
  );

  /* 键盘 */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement;

      if (e.key === "Escape" && settingsOpen) {
        setSettingsOpen(false);
        return;
      }
      if (view === "apps" && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        return;
      }
      if (e.key === "Escape" && typing) {
        setQuery("");
        (e.target as HTMLInputElement).blur();
        return;
      }
      if (typing || settingsOpen) return;
      if (view !== "apps") return;

      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        move(1);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        move(-1);
      } else if (e.key === "Enter" && selected) {
        e.preventDefault();
        void launch(selected);
      }
    };

    const move = (dir: number) => {
      if (filtered.length === 0) return;
      const idx = Math.max(0, filtered.findIndex((a) => a.id === selected?.id));
      const next = filtered[(idx + dir + filtered.length) % filtered.length];
      setSelectedId(next.id);
      setRecent(pushRecent(next.id));
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filtered, selected, launch, settingsOpen, view]);

  /* 窗口控制：全部走 Rust 命令，失败必须可见 */
  const winAction = async (action: "minimize" | "maximize" | "close") => {
    if (!isTauri) {
      showToast(t("预览模式：窗口控制仅在桌面外壳可用"));
      return;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      if (action === "minimize") await invoke("win_minimize");
      else if (action === "close") await invoke("win_close");
      else setIsMaximized(await invoke<boolean>("win_toggle_maximize"));
    } catch (err) {
      showToast(t("窗口操作失败：{msg}", { msg: String(err) }), true);
    }
  };

  /* 设置面板 */
  const openSettings = async () => {
    setSettingsOpen(true);
    if (!isTauri) {
      setAutostart(false);
      return;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      setAutostart(await invoke<boolean>("autostart_get"));
      const settings = await invoke<{ close_to_tray: boolean; start_minimized: boolean }>("get_settings");
      setCloseToTray(settings.close_to_tray);
      setStartMinimized(settings.start_minimized);
    } catch {
      setAutostart(null);
    }
  };

  const toggleAutostart = async () => {
    if (!isTauri) {
      showToast(t("预览模式：开机启动仅在桌面外壳可用"));
      return;
    }
    if (autostart === null || autostartBusy) return;
    setAutostartBusy(true);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const next = await invoke<boolean>("autostart_set", { enabled: !autostart });
      setAutostart(next);
      showToast(next ? t("已开启开机启动") : t("已关闭开机启动"));
    } catch (err) {
      showToast(t("设置失败：{msg}", { msg: String(err) }), true);
    } finally {
      setAutostartBusy(false);
    }
  };

  /* Store：真实启动同目录下的 store.exe */
  const openStore = async () => {
    if (!isTauri) {
      showToast(t("预览模式：Store 仅在桌面外壳可用"));
      return;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("launch_app", { path: "store.exe", name: "Shadowmoon Store" });
    } catch {
      showToast(t("Shadowmoon Store 尚未安装（阶段 2 交付）"));
    }
  };

  const clearRecentList = () => {
    clearRecent();
    setRecent([]);
    showToast(t("已清空最近使用"));
  };

  const toggleCloseToTray = async () => {
    if (!isTauri) {
      showToast(t("预览模式：仅桌面外壳可用"));
      return;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const next = !closeToTray;
      await invoke("set_close_to_tray", { enabled: next });
      setCloseToTray(next);
      showToast(next ? t("关闭时将隐藏到托盘") : t("关闭时将直接退出"));
    } catch (err) {
      showToast(t("设置失败：{msg}", { msg: String(err) }), true);
    }
  };

  const toggleStartMinimized = async () => {
    if (!isTauri) {
      showToast(t("预览模式：仅桌面外壳可用"));
      return;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const next = !startMinimized;
      await invoke("set_start_minimized", { enabled: next });
      setStartMinimized(next);
      showToast(next ? t("下次启动直接进入托盘") : t("下次启动显示窗口"));
    } catch (err) {
      showToast(t("设置失败：{msg}", { msg: String(err) }), true);
    }
  };

  const recentApps = recent
    .map((r) => ({ item: r, app: APPS.find((a) => a.id === r.id) }))
    .filter((x): x is { item: RecentItem; app: AppEntry } => Boolean(x.app))
    .slice(0, 5);

  return (
    <div className="app">
      <header
        className="topbar"
        onDoubleClick={(e) => {
          const el = e.target as HTMLElement;
          if (el.closest("[data-tauri-drag-region]")) void winAction("maximize");
        }}
      >
        <div className="brand" data-tauri-drag-region>
          <i />
          SHADOWMOON <small>HUB</small>
        </div>

        <nav className="views">
          {([
            ["apps", t("应用")],
            ["history", t("历史")],
            ["usage", t("使用时间")],
            ["bus", t("协作")],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              className={`view-btn${view === id ? " on" : ""}`}
              onClick={() => setView(id)}
            >
              {label}
            </button>
          ))}
        </nav>

        {view === "apps" && (
          <label className={`search${searchFocus ? " focus" : ""}`}>
            <SearchIcon />
            <input
              ref={inputRef}
              value={query}
              placeholder={t("搜索应用或命令")}
              spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setSearchFocus(true)}
              onBlur={() => setSearchFocus(false)}
            />
            <span className="kbd">Ctrl K</span>
          </label>
        )}

        <div className="spacer" data-tauri-drag-region />

        <PreferenceControls />
        <button className="icon-btn" onClick={() => void openStore()}>
          Store
        </button>
        <button className="icon-btn" aria-label={t("设置")} onClick={() => void openSettings()}>
          <GearIcon />
        </button>

        <div className="win-controls">
          <button className="wc" aria-label={t("最小化")} onClick={() => void winAction("minimize")}>
            <MinIcon />
          </button>
          <button
            className="wc"
            aria-label={isMaximized ? t("还原") : t("最大化")}
            onClick={() => void winAction("maximize")}
          >
            {isMaximized ? <RestoreIcon /> : <MaxIcon />}
          </button>
          <button className="wc close" aria-label={t("关闭")} onClick={() => void winAction("close")}>
            <CloseIcon />
          </button>
        </div>
      </header>

      <div className={`main${view !== "apps" ? " wide" : ""}`}>
        {view === "history" ? (
          <HistoryView onToast={showToast} />
        ) : view === "bus" ? (
          <BusView />
        ) : view === "usage" ? (
          <UsageView onToast={showToast} />
        ) : (
          <>
        <div className="content">
          <div className="label-row">
            <p className="label">{t("最近")}</p>
            {recentApps.length > 0 && (
              <button className="link-btn" onClick={clearRecentList}>{t("清除")}</button>
            )}
          </div>
          {recentApps.length > 0 ? (
            <div className="recent">
              {recentApps.map(({ item, app }) => (
                <button
                  key={app.id}
                  className="chip"
                  onClick={() => {
                    select(app);
                    void launch(app);
                  }}
                >
                  <span className="ic"><Icon id={app.id} size={10} /></span>
                  {app.name}
                  <span className="when">{ago(item.at)}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="recent-empty">{t("还没有使用记录 · 启动过的应用会出现在这里")}</div>
          )}

          <p className="label">{t("全部应用 · {n}", { n: filtered.length })}</p>

          <div className="grid" role="listbox" aria-label={t("应用列表")}>
            {filtered.map((app) => (
              <div
                key={app.id}
                role="option"
                aria-selected={selected?.id === app.id}
                tabIndex={selected?.id === app.id ? 0 : -1}
                ref={(el) => {
                  if (el) tileRefs.current.set(app.id, el);
                  else tileRefs.current.delete(app.id);
                }}
                className={`tile${selected?.id === app.id ? " selected" : ""}`}
                onClick={() => select(app)}
                onDoubleClick={() => void launch(app)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void launch(app);
                }}
              >
                <span className="st">
                  <span className={statusClass(app.status)} />
                </span>
                <div className="head">
                  <span className="ico"><Icon id={app.id} /></span>
                  <div>
                    <div className="nm">{app.name}</div>
                    <div className="sb">{t(app.tagline)}</div>
                  </div>
                </div>
                <div className="foot">
                  <span style={app.status === "error" ? { color: "var(--sm-danger)" } : undefined}>
                    {app.status === "planned" ? t("待接入") : app.status === "error" ? t("异常") : t("本地")}
                  </span>
                  <span>{app.version}</span>
                </div>
              </div>
            ))}
          </div>

          {filtered.length === 0 && (
            <div className="empty">{t("没有匹配的应用 · 按 Esc 清空")}</div>
          )}

          <div className="hints">
            <span><span className="kbd">Ctrl K</span> {t("搜索")}</span>
            <span><span className="kbd">↑ ↓</span> {t("选择")}</span>
            <span><span className="kbd">Enter</span> {t("启动")}</span>
            <span><span className="kbd">Esc</span> {t("清空")}</span>
          </div>
        </div>

        <aside className="side">
          <TodayCard />
          <div className="side-body">
          {selected ? (
            <>
              <div className="bigico"><Icon id={selected.id} size={16} /></div>
              <h3>{selected.name}</h3>
              <div className="meta">
                {selected.version} · {selected.category}
              </div>

              <button className="open" onClick={() => void launch(selected)}>
                {selected.status === "planned" ? t("尚未安装") : t("打开")}
              </button>

              <div className="kv"><span>{t("状态")}</span><b>{selected.status === "planned" ? t("待接入") : t("已安装")}</b></div>
              <div className="kv"><span>{t("入口")}</span><b>{selected.entry}</b></div>
              <div className="kv"><span>{t("能力")}</span><b>{selected.capabilities.slice(0, 3).join(" · ")}</b></div>
              <div className="note">{t("{tagline}。双击卡片或按 Enter 启动。", { tagline: t(selected.tagline) })}</div>
            </>
          ) : (
            <div className="empty">{t("选择左侧应用查看详情")}</div>
          )}
          </div>
        </aside>
          </>
        )}
      </div>

      <CovenantGate locale={locale === "en" ? "en" : "zh"} />

      <footer className="statusbar">
        <span className="sq gold" />
        <span>LOCAL</span>
        <span>·</span>
        <span>NO CLOUD</span>
        <span>·</span>
        <span>{APPS.length} APPS</span>
        <span className="right">v0.1.0</span>
      </footer>

      {settingsOpen && (
        <>
          <div className="drawer-mask" onClick={() => setSettingsOpen(false)} />
          <aside className="drawer" role="dialog" aria-label={t("设置")}>
            <div className="drawer-head">
              <span>{t("设置")}</span>
              <button className="drawer-close" aria-label={t("关闭设置")} onClick={() => setSettingsOpen(false)}>×</button>
            </div>
            <div className="drawer-body">
              <div className="set-section">
                <p className="label">{t("快捷键")}</p>
                <div className="set-row"><span className="kbd">Ctrl K</span><span className="grow">{t("搜索应用")}</span></div>
                <div className="set-row"><span className="kbd">↑ ↓</span><span className="grow">{t("切换选中")}</span></div>
                <div className="set-row"><span className="kbd">Enter</span><span className="grow">{t("启动应用")}</span></div>
                <div className="set-row"><span className="kbd">Esc</span><span className="grow">{t("清空 / 关闭")}</span></div>
              </div>

              <div className="set-section">
                <p className="label">{t("外观")}</p>
                <PreferencePanel />
              </div>

              <div className="set-section">
                <p className="label">{t("启动与常驻")}</p>
                <div className="set-row">
                  <div className="grow">
                    <div className="t">{t("开机启动")}</div>
                    <div className="d">{t("登录 Windows 后自动打开 Hub")}</div>
                  </div>
                  <button
                    className={`switch${autostart ? " on" : ""}`}
                    role="switch"
                    aria-checked={!!autostart}
                    aria-label={t("开机启动")}
                    disabled={autostartBusy || autostart === null}
                    onClick={() => void toggleAutostart()}
                  >
                    <i />
                  </button>
                </div>
                <div className="set-row">
                  <div className="grow">
                    <div className="t">{t("记住窗口位置")}</div>
                    <div className="d">{t("下次打开恢复上次大小与位置")}</div>
                  </div>
                  <span className="state-on">{t("已开启")}</span>
                </div>
                <div className="set-row">
                  <div className="grow">
                    <div className="t">{t("关闭时最小化到托盘")}</div>
                    <div className="d">{t("点 × 后继续在后台统计使用时间")}</div>
                  </div>
                  <button
                    className={`switch${closeToTray ? " on" : ""}`}
                    role="switch"
                    aria-checked={closeToTray}
                    aria-label={t("关闭时最小化到托盘")}
                    onClick={() => void toggleCloseToTray()}
                  >
                    <i />
                  </button>
                </div>
                <div className="set-row">
                  <div className="grow">
                    <div className="t">{t("启动时最小化到托盘")}</div>
                    <div className="d">{t("配合开机启动，登录后直接进托盘")}</div>
                  </div>
                  <button
                    className={`switch${startMinimized ? " on" : ""}`}
                    role="switch"
                    aria-checked={startMinimized}
                    aria-label={t("启动时最小化到托盘")}
                    onClick={() => void toggleStartMinimized()}
                  >
                    <i />
                  </button>
                </div>
              </div>

              <div className="set-section">
                <p className="label">{t("数据")}</p>
                <div className="set-row">
                  <div className="grow">
                    <div className="t">{t("最近使用")}</div>
                    <div className="d">{t("最多 8 条，只存在本机")}</div>
                  </div>
                  <button className="link-btn" onClick={clearRecentList}>{t("清空")}</button>
                </div>
              </div>

              <div className="set-section">
                <p className="label">{t("关于")}</p>
                <div className="set-row"><span className="grow">Shadowmoon Hub</span><span className="mono">v0.1.0</span></div>
                <div className="set-row"><span className="grow">{t("运行方式")}</span><span className="mono">LOCAL · NO CLOUD</span></div>
              </div>
            </div>
          </aside>
        </>
      )}

      {toast && (
        <div className="toast-wrap">
          <div className={`toast${toast.bad ? " bad" : ""}`}>
            <b>{toast.bad ? t("失败") : t("提示")}</b>
            <span>{toast.msg}</span>
            <button aria-label={t("关闭提示")} onClick={() => setToast(null)}>×</button>
          </div>
        </div>
      )}
    </div>
  );
}
