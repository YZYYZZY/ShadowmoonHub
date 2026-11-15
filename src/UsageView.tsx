import { useEffect, useState } from "react";
import { useI18n } from "./lib/i18n";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface UsageApp {
  name: string;
  secs: number;
}

interface UsageDay {
  date: string;
  total: number;
  apps: UsageApp[];
}

type Translator = (zh: string, vars?: Record<string, string | number>) => string;

function fmtDuration(secs: number, t: Translator): string {
  if (!secs) return t("0 分钟");
  const h = Math.floor(secs / 3600);
  const m = Math.round((secs % 3600) / 60);
  if (h > 0) return t("{h} 小时 {m} 分", { h, m });
  return t("{m} 分钟", { m: Math.max(1, m) });
}

function prettyName(exe: string): string {
  return exe
    .replace(/\.exe$/i, "")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function UsageView({
  onToast,
}: {
  onToast: (msg: string, bad?: boolean) => void;
}) {
  const [today, setToday] = useState<UsageDay | null>(null);
  const [week, setWeek] = useState<UsageDay[]>([]);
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
      const [t, w] = await Promise.all([
        invoke<UsageDay>("usage_today"),
        invoke<UsageDay[]>("usage_week"),
      ]);
      setToday(t);
      setWeek(w);
    } catch (err) {
      onToast(t("读取使用时间失败：{msg}", { msg: String(err) }), true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const maxApp = Math.max(1, ...(today?.apps.map((a) => a.secs) ?? [1]));
  const maxDay = Math.max(1, ...week.map((d) => d.total));

  return (
    <div className="content usage">
      <div className="usage-head">
        <div>
          <div className="label">{t("今天 · 屏幕使用时间")}</div>
          <div className="usage-total">
            {loading ? "…" : today ? fmtDuration(today.total, t) : t("0 分钟")}
          </div>
          <div className="usage-note">
            {t("每 5 秒采样一次前台窗口 · 离开超过 90 秒不计时 · 仅统计 Hub 运行期间")}
          </div>
        </div>
        <button className="link-btn" onClick={() => void load()}>{t("刷新")}</button>
      </div>

      <div className="usage-grid">
        <section className="usage-panel">
          <div className="label">{t("应用排行")}</div>
          {today && today.apps.length > 0 ? (
            <div className="usage-apps">
              {today.apps.slice(0, 10).map((app) => (
                <div key={app.name} className="usage-app">
                  <span className="usage-app-name">{prettyName(app.name)}</span>
                  <span className="usage-bar">
                    <i style={{ width: `${Math.max(2, (app.secs / maxApp) * 100)}%` }} />
                  </span>
                  <span className="usage-app-time">{fmtDuration(app.secs, t)}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty">{t("今天还没有记录 · 让 Hub 在后台运行即可开始统计")}</div>
          )}
        </section>

        <section className="usage-panel">
          <div className="label">{t("最近 7 天")}</div>
          <div className="usage-week">
            {week.map((day) => {
              const height = Math.max(2, (day.total / maxDay) * 100);
              const label = new Date(day.date + "T00:00:00").toLocaleDateString(tag, {
                weekday: "short",
              });
              return (
                <div key={day.date} className="usage-day" title={`${day.date} · ${fmtDuration(day.total, t)}`}>
                  <span className="usage-day-bar">
                    <i style={{ height: `${height}%` }} />
                  </span>
                  <span className="usage-day-label">{label}</span>
                </div>
              );
            })}
          </div>
          <div className="usage-note" style={{ marginTop: 10 }}>
            {t("条形高度按当天总时长归一化")}
          </div>
        </section>
      </div>
    </div>
  );
}
