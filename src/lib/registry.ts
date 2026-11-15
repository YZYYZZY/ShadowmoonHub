import raw from "../../../../registry/apps.json";

export type AppStatus = "installed" | "planned" | "running" | "error";

export interface AppEntry {
  id: string;
  name: string;
  shortName: string;
  tagline: string;
  category: string;
  version: string;
  channel: string;
  entry: string;
  size: number;
  updatedAt: string;
  status: AppStatus;
  capabilities: string[];
}

const data = raw as { apps: AppEntry[] };

export const APPS: AppEntry[] = data.apps;

export const byId = (id: string) => APPS.find((a) => a.id === id);

export const statusLabel: Record<AppStatus, string> = {
  installed: "已安装",
  planned: "待接入",
  running: "运行中",
  error: "异常",
};
