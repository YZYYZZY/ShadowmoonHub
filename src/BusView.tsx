import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useI18n } from "./lib/i18n";

interface Peer {
  id: string;
  name: string;
  caps: string[];
  seen: number;
}

interface BusEvent {
  id: number;
  topic: string;
  from: string;
  ts: number;
  data: unknown;
}

interface Snapshot {
  isHost: boolean;
  port: number | null;
  peers: Peer[];
  events: BusEvent[];
}

const CAP_ZH: Record<string, string> = {
  launcher: "启动台",
  usage: "使用时长",
  bus: "总线宿主",
  transfer: "文件传输",
  stream: "串流",
  extract: "解压",
  translate: "翻译",
  download: "下载",
  probe: "节点探测",
  media: "媒体",
  todo: "待办",
};

export default function BusView() {
  const { t, td } = useI18n();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const data = await invoke<Snapshot>("bus_snapshot");
        if (alive) {
          setSnap(data);
          setError("");
        }
      } catch (e) {
        if (alive) setError(td(String(e)));
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 2000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [td]);

  const clock = (ms: number) => {
    if (!ms) return "—";
    const d = new Date(ms);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };

  const online = (p: Peer) => Date.now() - p.seen < 20_000;

  return (
    <div className="bus-view">
      <div className="bus-head">
        <div className="bus-stat">
          <span className="label">{t("总线")}</span>
          <b className="mono">
            {snap?.isHost ? t("本机宿主") : snap?.port ? t("已连接") : t("未启动")}
          </b>
        </div>
        <div className="bus-stat">
          <span className="label">{t("端口")}</span>
          <b className="mono">{snap?.port ?? "—"}</b>
        </div>
        <div className="bus-stat">
          <span className="label">{t("在线应用")}</span>
          <b className="mono">{snap?.peers.filter(online).length ?? 0}</b>
        </div>
        <div className="spacer" />
        {error && <span className="bus-err mono">{error}</span>}
      </div>

      <div className="bus-cols">
        <section className="bus-panel">
          <div className="bus-panel-head">
            <span className="label">{t("在线应用")}</span>
            <span className="mono n">{snap?.peers.length ?? 0}</span>
          </div>
          <div className="bus-list">
            {(snap?.peers ?? []).length === 0 && (
              <div className="bus-empty">{t("还没有应用连上来")}</div>
            )}
            {(snap?.peers ?? []).map((p) => (
              <div key={p.id} className="bus-peer">
                <span className={`dot${online(p) ? " on" : ""}`} />
                <span className="peer-name">{p.name}</span>
                <span className="peer-id mono">{p.id}</span>
                <span className="peer-caps">
                  {p.caps.map((c) => (
                    <i key={c} className="cap">{CAP_ZH[c] ? t(CAP_ZH[c]) : c}</i>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="bus-panel">
          <div className="bus-panel-head">
            <span className="label">{t("最近事件")}</span>
            <span className="mono n">{snap?.events.length ?? 0}</span>
          </div>
          <div className="bus-list">
            {(snap?.events ?? []).length === 0 && (
              <div className="bus-empty">{t("暂无事件")}</div>
            )}
            {[...(snap?.events ?? [])].reverse().map((e) => (
              <div key={`${e.id}-${e.ts}`} className="bus-event">
                <span className="ev-time mono">{clock(e.ts)}</span>
                <span className="ev-from mono">{e.from}</span>
                <span className="ev-arrow">→</span>
                <span className="ev-topic mono">{e.topic}</span>
                <span className="ev-data mono" title={JSON.stringify(e.data)}>
                  {JSON.stringify(e.data)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
