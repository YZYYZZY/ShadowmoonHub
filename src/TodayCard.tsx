import { useEffect, useMemo, useState } from "react";
import { useI18n } from "./lib/i18n";

interface Weather {
  temp: number;
  code: number;
  city: string;
}

/* ---------------- 天气 ---------------- */

/** WMO 天气码 → 分组 + 文案，与 Island 保持同一套映射 */
function weatherGroup(code: number): { kind: Kind; text: string } {
  if (code === 0) return { kind: "sun", text: "晴" };
  if (code <= 2) return { kind: "partly", text: "多云" };
  if (code === 3) return { kind: "cloud", text: "阴" };
  if (code === 45 || code === 48) return { kind: "fog", text: "雾" };
  if (code >= 51 && code <= 57) return { kind: "rain", text: "毛毛雨" };
  if (code >= 61 && code <= 67) return { kind: "rain", text: "雨" };
  if (code >= 71 && code <= 77) return { kind: "snow", text: "雪" };
  if (code >= 80 && code <= 82) return { kind: "rain", text: "阵雨" };
  if (code === 85 || code === 86) return { kind: "snow", text: "阵雪" };
  if (code >= 95) return { kind: "storm", text: "雷雨" };
  return { kind: "cloud", text: "—" };
}

type Kind = "sun" | "partly" | "cloud" | "fog" | "rain" | "snow" | "storm";

/**
 * 天气图标用 SVG 而不是 emoji。
 * 原因很实际：Windows 的彩色 emoji 在我们这套近黑配色里非常刺眼，
 * 而且不同系统字形差异大。线条图标才能融进界面。
 */
function WeatherIcon({ kind, size = 13 }: { kind: Kind; size?: number }) {
  const p = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  if (kind === "sun") {
    return (
      <svg {...p}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.6 5.6l1.5 1.5M16.9 16.9l1.5 1.5M5.6 18.4l1.5-1.5M16.9 7.1l1.5-1.5" />
      </svg>
    );
  }
  if (kind === "partly") {
    return (
      <svg {...p}>
        <circle cx="8" cy="8" r="3" />
        <path d="M8 2.4v1.6M3.1 8h1.6M4.8 4.8l1.1 1.1" />
        <path d="M9.5 19.5h8.2a2.8 2.8 0 0 0 .2-5.6 4 4 0 0 0-7.7-.9 3.3 3.3 0 0 0-.7 6.5Z" />
      </svg>
    );
  }
  if (kind === "fog") {
    return (
      <svg {...p}>
        <path d="M4 9h13M6.5 13h13M4 17h11" />
      </svg>
    );
  }
  if (kind === "rain") {
    return (
      <svg {...p}>
        <path d="M7.5 15.5h9a2.9 2.9 0 0 0 .2-5.8 4.1 4.1 0 0 0-7.9-.9 3.4 3.4 0 0 0-1.3 6.7Z" />
        <path d="M8.6 18.2 7.4 20.5M12.4 18.2l-1.2 2.3M16.2 18.2l-1.2 2.3" />
      </svg>
    );
  }
  if (kind === "snow") {
    return (
      <svg {...p}>
        <path d="M7.5 14h9a2.9 2.9 0 0 0 .2-5.8 4.1 4.1 0 0 0-7.9-.9 3.4 3.4 0 0 0-1.3 6.7Z" />
        <path d="M8.5 18.2v2M11 19.2v2M13.5 18.2v2M16 19.2v2" />
      </svg>
    );
  }
  if (kind === "storm") {
    return (
      <svg {...p}>
        <path d="M7.5 14h9a2.9 2.9 0 0 0 .2-5.8 4.1 4.1 0 0 0-7.9-.9 3.4 3.4 0 0 0-1.3 6.7Z" />
        <path d="M13 16.4 10.4 20h2.6l-.8 2.4" />
      </svg>
    );
  }
  // cloud
  return (
    <svg {...p}>
      <path d="M7.5 17h9a3.2 3.2 0 0 0 .2-6.4 4.2 4.2 0 0 0-8-.9A3.6 3.6 0 0 0 7.5 17Z" />
    </svg>
  );
}

/** 带超时的 fetch：外部接口不能无限挂着 */
function fetchJson(url: string, ms = 6000): Promise<any> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { signal: ctrl.signal })
    .then((r) => r.json())
    .catch(() => null)
    .finally(() => window.clearTimeout(timer));
}

/** 天气走前端 fetch：Open-Meteo 免 key，定位失败退回北京 */
async function fetchWeather(): Promise<Weather | null> {
  let lat = 39.9042;
  let lon = 116.4074;
  let city = "北京";

  const ip = await fetchJson("https://ipapi.co/json/", 4000);
  if (typeof ip?.latitude === "number" && typeof ip?.longitude === "number") {
    lat = ip.latitude;
    lon = ip.longitude;
    city = ip.city ?? "本地";
  }

  const w = await fetchJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&timezone=auto`
  );
  if (!w?.current) return null;
  return {
    temp: Math.round(w.current.temperature_2m),
    code: Number(w.current.weather_code ?? 0),
    city,
  };
}

/* ---------------- 每日一言 ----------------
 * 本地库而不是接口：这类文案每天只看一次，没必要为它引入网络依赖和失败态。
 * 用「年内第几天 % 条数」取，同一天内刷新不会变。
 */

const QUOTES: { zh: string; en: string; from: string }[] = [
  { zh: "知之为知之，不知为不知，是知也。", en: "To know what you know, and what you do not — that is knowledge.", from: "论语" },
  { zh: "路漫漫其修远兮，吾将上下而求索。", en: "The road ahead is long; I shall search high and low.", from: "屈原" },
  { zh: "不积跬步，无以至千里。", en: "No thousand-mile journey without single steps.", from: "荀子" },
  { zh: "工欲善其事，必先利其器。", en: "To do good work, first sharpen your tools.", from: "论语" },
  { zh: "千里之行，始于足下。", en: "A journey of a thousand miles begins beneath your feet.", from: "老子" },
  { zh: "山重水复疑无路，柳暗花明又一村。", en: "When the path seems lost, a new village appears beyond the willows.", from: "陆游" },
  { zh: "纸上得来终觉浅，绝知此事要躬行。", en: "What comes from books is shallow; to know it truly, act on it.", from: "陆游" },
  { zh: "业精于勤，荒于嬉。", en: "Mastery comes from diligence, ruin from idleness.", from: "韩愈" },
  { zh: "天行健，君子以自强不息。", en: "As heaven moves with vigour, so the noble strive without rest.", from: "周易" },
  { zh: "学而不思则罔，思而不学则殆。", en: "Study without thought is blind; thought without study is perilous.", from: "论语" },
  { zh: "会当凌绝顶，一览众山小。", en: "Climb to the summit, and all peaks fall below.", from: "杜甫" },
  { zh: "长风破浪会有时，直挂云帆济沧海。", en: "One day the wind will rise; then set sail for the open sea.", from: "李白" },
  { zh: "欲穷千里目，更上一层楼。", en: "To see a thousand miles, climb one more floor.", from: "王之涣" },
  { zh: "沉舟侧畔千帆过，病树前头万木春。", en: "Past the sunken boat, a thousand sails go by.", from: "刘禹锡" },
  { zh: "问渠那得清如许，为有源头活水来。", en: "Why so clear? Because fresh water flows from the source.", from: "朱熹" },
  { zh: "非淡泊无以明志，非宁静无以致远。", en: "Without calm, no far goal; without stillness, no clear purpose.", from: "诸葛亮" },
  { zh: "博观而约取，厚积而薄发。", en: "Read widely, take sparingly; gather deep, release gently.", from: "苏轼" },
  { zh: "看似寻常最奇崛，成如容易却艰辛。", en: "What looks ordinary is the most remarkable; what seems easy was hard won.", from: "王安石" },
  { zh: "宝剑锋从磨砺出，梅花香自苦寒来。", en: "The blade is sharpened by the whetstone; the plum blooms out of the cold.", from: "警世贤文" },
  { zh: "莫愁前路无知己，天下谁人不识君。", en: "Do not fear the road ahead has no friends — the world knows your name.", from: "高适" },
  { zh: "先天下之忧而忧，后天下之乐而乐。", en: "Worry before the world worries; rejoice after it rejoices.", from: "范仲淹" },
  { zh: "落红不是无情物，化作春泥更护花。", en: "Fallen petals are not heartless; they become the soil that feeds the flowers.", from: "龚自珍" },
  { zh: "人生自古谁无死，留取丹心照汗青。", en: "All men die; let a loyal heart shine in the records.", from: "文天祥" },
  { zh: "少年易老学难成，一寸光阴不可轻。", en: "Youth fades fast, learning comes slow; not one inch of time is light.", from: "朱熹" },
  { zh: "读书破万卷，下笔如有神。", en: "Read ten thousand books, and the brush moves like a spirit.", from: "杜甫" },
  { zh: "苟日新，日日新，又日新。", en: "Renew yourself daily; and again, renew.", from: "礼记" },
  { zh: "海内存知己，天涯若比邻。", en: "A friend at heart makes the far edge of the world next door.", from: "王勃" },
  { zh: "君子坦荡荡，小人长戚戚。", en: "The noble are open and at ease; the small are forever anxious.", from: "论语" },
  { zh: "穷则独善其身，达则兼济天下。", en: "In hardship, refine yourself; in success, lift the world.", from: "孟子" },
  { zh: "位卑未敢忘忧国。", en: "Though my post is low, I cannot forget the country.", from: "陆游" },
];

function dayIndexOf(date: Date): number {
  const start = new Date(date.getFullYear(), 0, 0);
  const days = Math.floor((date.getTime() - start.getTime()) / 86_400_000);
  return ((days % QUOTES.length) + QUOTES.length) % QUOTES.length;
}

const WEEK: [string, string][] = [
  ["周日", "Sun"],
  ["周一", "Mon"],
  ["周二", "Tue"],
  ["周三", "Wed"],
  ["周四", "Thu"],
  ["周五", "Fri"],
  ["周六", "Sat"],
];

export default function TodayCard() {
  const { t, locale } = useI18n();
  const [weather, setWeather] = useState<Weather | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetchWeather().then((w) => {
      if (!alive) return;
      if (w) setWeather(w);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const now = useMemo(() => new Date(), []);
  const quote = QUOTES[dayIndexOf(now)];
  const week = WEEK[now.getDay()];
  const weekText = locale === "en" ? week[1] : week[0];
  const wg = weather ? weatherGroup(weather.code) : null;

  return (
    <div
      className="today"
      role="group"
      aria-label={`今日 ${now.getMonth() + 1}月${now.getDate()}日 ${weekText}${weather ? ` ${weather.city} ${weather.temp}度` : ""}`}
    >
      <div className="today-row">
        <div className="today-date">
          <span className="d">{now.getDate()}</span>
          <div className="m">
            <span>{now.getMonth() + 1}月 · {weekText}</span>
            <span className="mono y">{now.getFullYear()}</span>
          </div>
        </div>

        <div className="today-weather" title={wg ? `${wg.text} · ${weather?.city}` : t("天气不可用")}>
          <span className="ico">{wg ? <WeatherIcon kind={wg.kind} /> : failed ? "·" : "…"}</span>
          <span className="temp mono">{weather ? `${weather.temp}°` : "--"}</span>
          <span className="city">{weather?.city ?? (failed ? t("离线") : "")}</span>
        </div>
      </div>

      <p className="today-quote">{locale === "en" ? quote.en : quote.zh}</p>
      <div className="today-from">— {quote.from}</div>
    </div>
  );
}
