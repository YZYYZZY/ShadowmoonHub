import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  BACKEND_EN,
  COMMON_EN,
  getPrefs,
  localeTag,
  setLocale,
  setTheme,
  subscribe,
  translate,
  translateDynamic,
  type Dict,
  type ThemeMode,
  type Vars,
} from "../../../../packages/i18n/prefs";

/** Hub 专属文案：key 为中文原文，value 为英文。 */
const HUB_EN: Dict = {
  // 视图与顶栏
  "历史": "History",
  "使用时间": "Usage",
  "搜索应用或命令": "Search apps or commands",
  "关闭设置": "Close settings",

  // 应用区
  "最近": "Recent",
  "天气不可用": "Weather unavailable",
  "离线": "Offline",
  "清除": "Clear",
  "还没有使用记录 · 启动过的应用会出现在这里": "No recent activity · apps you launch show up here",
  "全部应用 · {n}": "All apps · {n}",
  "应用列表": "App list",
  "没有匹配的应用 · 按 Esc 清空": "No matching apps · press Esc to clear",
  "尚未安装": "Not installed yet",
  "{tagline}。双击卡片或按 Enter 启动。": "{tagline} Double-click a tile or press Enter to launch.",
  "选择左侧应用查看详情": "Select an app to see details",
  "{name} 尚未安装：Store 接入后可安装": "{name} is not installed · you will be able to install it from Store",
  "{name} 尚未安装": "{name} is not installed",
  "已启动 {name}": "Launched {name}",
  "Shadowmoon Store 尚未安装（阶段 2 交付）": "Shadowmoon Store is not installed yet (phase 2)",

  // 设置抽屉
  "快捷键": "Shortcuts",
  "搜索应用": "Search apps",
  "切换选中": "Move selection",
  "启动应用": "Launch app",
  "清空 / 关闭": "Clear / close",
  "启动与常驻": "Startup & tray",
  "开机启动": "Launch at login",
  "登录 Windows 后自动打开 Hub": "Open Hub automatically after signing in to Windows",
  "记住窗口位置": "Remember window position",
  "下次打开恢复上次大小与位置": "Restore the last size and position",
  "已开启": "On",
  "关闭时最小化到托盘": "Minimize to tray on close",
  "点 × 后继续在后台统计使用时间": "Keep tracking usage in the background after closing",
  "启动时最小化到托盘": "Start minimized to tray",
  "配合开机启动，登录后直接进托盘": "With autostart, go straight to the tray after sign-in",
  "数据": "Data",
  "最近使用": "Recent apps",
  "最多 8 条，只存在本机": "Up to 8 entries, stored locally only",
  "关于": "About",
  "运行方式": "Mode",
  "已开启开机启动": "Autostart enabled",
  "已关闭开机启动": "Autostart disabled",
  "关闭时将隐藏到托盘": "Closing now hides to the tray",
  "关闭时将直接退出": "Closing now quits the app",
  "下次启动直接进入托盘": "Next launch goes straight to the tray",
  "下次启动显示窗口": "Next launch shows the window",

  // 历史视图
  "更早": "Earlier",
  "全部 {n}": "All {n}",
  "文件 {n}": "Files {n}",
  "文件夹 {n}": "Folders {n}",
  "应用 {n}": "Apps {n}",
  "搜索名称或路径": "Search name or path",
  "打开文件": "Open file",
  "打开文件夹": "Open folder",
  "其他": "Other",
  "还没有历史记录 · 打开过的文件、文件夹与启动过的应用会出现在这里":
    "No history yet · files, folders and apps you open show up here",
  "来源：{source}": "Source: {source}",

  // 使用时间
  "0 分钟": "0 min",
  "{h} 小时 {m} 分": "{h}h {m}m",
  "{m} 分钟": "{m} min",
  "今天 · 屏幕使用时间": "Today · screen time",
  "每 5 秒采样一次前台窗口 · 离开超过 90 秒不计时 · 仅统计 Hub 运行期间":
    "Samples the foreground window every 5s · idle over 90s is excluded · only while Hub is running",
  "应用排行": "Top apps",
  "今天还没有记录 · 让 Hub 在后台运行即可开始统计": "Nothing recorded today · leave Hub running to start tracking",
  "最近 7 天": "Last 7 days",
  "条形高度按当天总时长归一化": "Bar height is normalized to the day's total",
};

const EN: Dict = { ...COMMON_EN, ...HUB_EN };

export function useI18n() {
  const prefs = useSyncExternalStore(subscribe, getPrefs, getPrefs);
  const t = useCallback((zh: string, vars?: Vars) => translate(zh, vars, prefs.locale, EN), [prefs.locale]);
  const td = useCallback((text: string) => translateDynamic(text, prefs.locale, BACKEND_EN), [prefs.locale]);
  return { ...prefs, t, td, tag: localeTag(prefs.locale) };
}

/* ---------------- 偏好控件 ---------------- */

const NEXT_THEME: Record<ThemeMode, ThemeMode> = {
  dark: "light",
  light: "system",
  system: "dark",
};

function MoonIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function SystemIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <rect x="3" y="4" width="18" height="13" rx="1" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

function SlidersIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </svg>
  );
}

/** 外观 / 语言分段选择器，可内联（设置抽屉）或作为浮层。 */
export function PreferencePanel({ variant = "inline" }: { variant?: "inline" | "popover" }) {
  const { theme, locale, t } = useI18n();
  const themes: ThemeMode[] = ["dark", "light", "system"];
  return (
    <div className={variant === "popover" ? "pref-pop" : "pref-inline"}>
      <div className="pref-section">
        <span className="grow">{t("外观")}</span>
        <div className="pref-seg">
          {themes.map((m) => (
            <button key={m} className={theme === m ? "on" : ""} onClick={() => setTheme(m)}>
              {m === "dark" ? t("黑夜") : m === "light" ? t("白昼") : t("跟随系统")}
            </button>
          ))}
        </div>
      </div>
      <div className="pref-section">
        <span className="grow">{t("语言")}</span>
        <div className="pref-seg">
          <button className={locale === "zh" ? "on" : ""} onClick={() => setLocale("zh")}>中文</button>
          <button className={locale === "en" ? "on" : ""} onClick={() => setLocale("en")}>English</button>
        </div>
      </div>
    </div>
  );
}

/** 顶栏紧凑入口：主题循环切换、语言切换、展开完整选择器。 */
export function PreferenceControls() {
  const { theme, locale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const label =
    theme === "dark" ? t("外观：黑夜") : theme === "light" ? t("外观：白昼") : t("外观：跟随系统");

  return (
    <div className="pref-group" ref={ref}>
      <button className="pref-btn" title={label} aria-label={label} onClick={() => setTheme(NEXT_THEME[theme])}>
        {theme === "dark" ? <MoonIcon /> : theme === "light" ? <SunIcon /> : <SystemIcon />}
      </button>
      <button
        className="pref-btn mono"
        title={t("切换语言")}
        aria-label={t("切换语言")}
        onClick={() => setLocale(locale === "zh" ? "en" : "zh")}
      >
        {locale === "zh" ? "中" : "EN"}
      </button>
      <button
        className="pref-btn"
        title={t("外观")}
        aria-label={t("外观")}
        onClick={() => setOpen((v) => !v)}
      >
        <SlidersIcon />
      </button>
      {open && <PreferencePanel variant="popover" />}
    </div>
  );
}
