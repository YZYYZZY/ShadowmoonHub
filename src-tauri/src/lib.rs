use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, State, Window};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_window_state::StateFlags;
use winreg::enums::HKEY_CURRENT_USER;
use winreg::RegKey;

use winapi::shared::minwindef::DWORD;
use winapi::um::handleapi::CloseHandle;
use winapi::um::processthreadsapi::OpenProcess;
use winapi::um::shellapi::ShellExecuteW;
use winapi::um::sysinfoapi::GetTickCount;
use winapi::um::winbase::QueryFullProcessImageNameW;
use winapi::um::winnt::PROCESS_QUERY_LIMITED_INFORMATION;
use winapi::um::winuser::{
    GetForegroundWindow, GetLastInputInfo, GetWindowThreadProcessId, LASTINPUTINFO,
};

/* ================= 通用 ================= */

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn data_dir() -> PathBuf {
    std::env::var("APPDATA")
        .map(|p| PathBuf::from(p).join("com.shadowmoon.hub"))
        .unwrap_or_else(|_| PathBuf::from("."))
}

fn usage_path() -> PathBuf {
    data_dir().join("usage.json")
}

fn launches_path() -> PathBuf {
    data_dir().join("launches.jsonl")
}

/* ================= 使用时间 ================= */

#[derive(Serialize, Deserialize, Default, Clone)]
struct DayUsage {
    total: u64,
    apps: BTreeMap<String, u64>,
}

#[derive(Serialize, Deserialize, Default, Clone)]
struct UsageStore {
    days: BTreeMap<String, DayUsage>,
}

#[derive(Clone)]
struct UsageState(Arc<Mutex<UsageStore>>);

#[derive(Serialize)]
struct UsageApp {
    name: String,
    secs: u64,
}

#[derive(Serialize)]
struct UsageDay {
    date: String,
    total: u64,
    apps: Vec<UsageApp>,
}

fn load_usage() -> UsageStore {
    fs::read_to_string(usage_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_usage(store: &UsageStore) {
    let _ = fs::create_dir_all(data_dir());
    if let Ok(text) = serde_json::to_string(store) {
        let _ = fs::write(usage_path(), text);
    }
}

fn idle_seconds() -> u64 {
    unsafe {
        let mut info = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        if GetLastInputInfo(&mut info) == 0 {
            return 0;
        }
        let now = GetTickCount();
        (now.wrapping_sub(info.dwTime) / 1000) as u64
    }
}

fn foreground_exe() -> Option<String> {
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }

        let mut pid: DWORD = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 {
            return None;
        }

        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }

        let mut buf = [0u16; 1024];
        let mut len = buf.len() as DWORD;
        let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len);
        CloseHandle(handle);

        if ok == 0 || len == 0 {
            return None;
        }
        Some(String::from_utf16_lossy(&buf[..len as usize]))
    }
}

fn track_loop(store: Arc<Mutex<UsageStore>>) {
    loop {
        std::thread::sleep(Duration::from_secs(5));

        // 用户离开超过 90 秒不计时
        if idle_seconds() > 90 {
            continue;
        }

        let Some(exe) = foreground_exe() else { continue };
        let key = Path::new(&exe)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(&exe)
            .to_lowercase();

        let date = chrono::Local::now().format("%Y-%m-%d").to_string();
        if let Ok(mut guard) = store.lock() {
            let day = guard.days.entry(date).or_default();
            *day.apps.entry(key).or_insert(0) += 5;
            day.total += 5;
            save_usage(&guard);
        }
    }
}

fn dto_for(date: &str, day: &DayUsage) -> UsageDay {
    let mut apps: Vec<UsageApp> = day
        .apps
        .iter()
        .map(|(name, secs)| UsageApp {
            name: name.clone(),
            secs: *secs,
        })
        .collect();
    apps.sort_by(|a, b| b.secs.cmp(&a.secs));
    apps.truncate(30);

    UsageDay {
        date: date.to_string(),
        total: day.total,
        apps,
    }
}

#[tauri::command]
fn usage_today(state: State<'_, UsageState>) -> UsageDay {
    let date = chrono::Local::now().format("%Y-%m-%d").to_string();
    let guard = state.0.lock().unwrap();
    let day = guard.days.get(&date).cloned().unwrap_or_default();
    dto_for(&date, &day)
}

#[tauri::command]
fn usage_week(state: State<'_, UsageState>) -> Vec<UsageDay> {
    let guard = state.0.lock().unwrap();
    let today = chrono::Local::now().date_naive();
    let mut out = Vec::new();

    for offset in (0..7).rev() {
        let date = (today - chrono::Duration::days(offset))
            .format("%Y-%m-%d")
            .to_string();
        let day = guard.days.get(&date).cloned().unwrap_or_default();
        out.push(UsageDay {
            date,
            total: day.total,
            apps: Vec::new(),
        });
    }
    out
}

/* ================= 打开历史 ================= */

#[derive(Serialize, Deserialize, Clone)]
struct LaunchRecord {
    #[serde(default = "default_kind")]
    kind: String,
    name: String,
    path: String,
    at: u64,
}

fn default_kind() -> String {
    "app".to_string()
}

#[derive(Serialize, Clone)]
struct HistoryItem {
    kind: String,
    name: String,
    path: String,
    at: u64,
    source: String,
}

fn scan_recent() -> Vec<HistoryItem> {
    let Ok(appdata) = std::env::var("APPDATA") else {
        return Vec::new();
    };
    let dir = Path::new(&appdata).join(r"Microsoft\Windows\Recent");
    let Ok(rd) = fs::read_dir(dir) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for entry in rd.flatten() {
        let path = entry.path();
        if !path
            .extension()
            .map(|e| e.eq_ignore_ascii_case("lnk"))
            .unwrap_or(false)
        {
            continue;
        }

        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        if stem.starts_with('~') || stem.eq_ignore_ascii_case("desktop") {
            continue;
        }

        let at = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);

        let kind = if stem.contains('.') { "file" } else { "folder" };
        out.push(HistoryItem {
            kind: kind.into(),
            name: stem.to_string(),
            path: path.display().to_string(),
            at,
            source: "Windows 最近使用".into(),
        });
    }
    out
}

fn scan_typed_paths() -> Vec<HistoryItem> {
    let Ok(key) = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\TypedPaths")
    else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for (name, _) in key.enum_values().flatten() {
        if let Ok(value) = key.get_value::<String, _>(&name) {
            if value.trim().is_empty() {
                continue;
            }
            let label = Path::new(&value)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(&value)
                .to_string();
            out.push(HistoryItem {
                kind: "folder".into(),
                name: label,
                path: value,
                at: 0,
                source: "文件夹历史".into(),
            });
        }
    }
    out
}

fn scan_launches() -> Vec<HistoryItem> {
    let Ok(text) = fs::read_to_string(launches_path()) else {
        return Vec::new();
    };

    text.lines()
        .filter_map(|line| serde_json::from_str::<LaunchRecord>(line).ok())
        .map(|r| HistoryItem {
            kind: r.kind,
            name: r.name,
            path: r.path,
            at: r.at,
            source: "Hub 记录".into(),
        })
        .collect()
}

#[tauri::command]
fn history_list() -> Vec<HistoryItem> {
    let mut items = Vec::new();
    items.extend(scan_recent());
    items.extend(scan_typed_paths());
    items.extend(scan_launches());

    let mut dedup: BTreeMap<String, HistoryItem> = BTreeMap::new();
    for item in items {
        let replace = match dedup.get(&item.path) {
            Some(existing) => item.at >= existing.at,
            None => true,
        };
        if replace {
            dedup.insert(item.path.clone(), item);
        }
    }

    let mut list: Vec<HistoryItem> = dedup.into_values().collect();
    list.sort_by(|a, b| b.at.cmp(&a.at));
    list.truncate(300);
    list
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    let op: Vec<u16> = "open\0".encode_utf16().collect();
    let file: Vec<u16> = format!("{}\0", path).encode_utf16().collect();

    let ret = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            op.as_ptr(),
            file.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            1,
        )
    };

    if ret as isize <= 32 {
        Err(format!("无法打开 {}", path))
    } else {
        Ok(())
    }
}

fn record_launch(kind: &str, name: &str, path: &str) {
    let _ = fs::create_dir_all(data_dir());
    if let Ok(line) = serde_json::to_string(&LaunchRecord {
        kind: kind.to_string(),
        name: name.to_string(),
        path: path.to_string(),
        at: now_secs(),
    }) {
        if let Ok(mut file) = OpenOptions::new()
            .create(true)
            .append(true)
            .open(launches_path())
        {
            let _ = writeln!(file, "{}", line);
        }
    }
}

#[tauri::command]
fn open_and_record(kind: String, path: String) -> Result<(), String> {
    let name = Path::new(&path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&path)
        .to_string();
    open_path(path.clone())?;
    record_launch(&kind, &name, &path);
    Ok(())
}

/* ================= 应用启动 ================= */

#[tauri::command]
fn launch_app(window: Window, path: String, name: String) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let base = exe.parent().unwrap_or_else(|| Path::new("."));

    let target: PathBuf = if Path::new(&path).is_absolute() {
        PathBuf::from(&path)
    } else {
        base.join(&path)
    };

    if target == exe {
        let _ = window.set_focus();
        return Ok(());
    }

    if !target.exists() {
        return Err(format!("未找到 {}", target.display()));
    }

    Command::new(&target)
        .current_dir(target.parent().unwrap_or(base))
        .spawn()
        .map_err(|e| format!("{}: {}", target.display(), e))?;

    record_launch("app", &name, &target.display().to_string());
    Ok(())
}

/* ---------------- 窗口控制 ---------------- */
#[tauri::command]
fn win_minimize(window: Window) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn win_toggle_maximize(window: Window) -> Result<bool, String> {
    let maximized = window.is_maximized().map_err(|e| e.to_string())?;
    if maximized {
        window.unmaximize().map_err(|e| e.to_string())?;
        Ok(false)
    } else {
        window.maximize().map_err(|e| e.to_string())?;
        Ok(true)
    }
}

#[tauri::command]
fn win_close(window: Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
fn win_start_drag(window: Window) -> Result<(), String> {
    window.start_dragging().map_err(|e| e.to_string())
}

/* ---------------- 开机启动 ---------------- */
#[tauri::command]
fn autostart_get(app: tauri::AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn autostart_set(app: tauri::AppHandle, enabled: bool) -> Result<bool, String> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable().map_err(|e| e.to_string())?;
    } else {
        manager.disable().map_err(|e| e.to_string())?;
    }
    manager.is_enabled().map_err(|e| e.to_string())
}

/* ================= 托盘常驻 ================= */

#[derive(Debug, Serialize, Deserialize, Clone)]
struct Settings {
    close_to_tray: bool,
    start_minimized: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            close_to_tray: true,
            start_minimized: false,
        }
    }
}

fn settings_path() -> PathBuf {
    data_dir().join("settings.json")
}

fn load_settings() -> Settings {
    fs::read_to_string(settings_path())
        .ok()
        .and_then(|s| serde_json::from_str(s.trim_start_matches('\u{feff}')).ok())
        .unwrap_or_default()
}

fn save_settings(settings: &Settings) {
    let _ = fs::create_dir_all(data_dir());
    if let Ok(text) = serde_json::to_string_pretty(settings) {
        let _ = fs::write(settings_path(), text);
    }
}

/// 协作总线桥：宿主在就自己当宿主，不在就连过去当客户端。
/// 总线不可用时所有调用都返回空/None，应用照常单机运行。
struct BusBridge {
    is_host: bool,
    port: Option<u16>,
    client: shadowmoon_bus::Client,
    /// 只有宿主进程持有；留着是为了让宿主生命周期与进程一致
    _host: Option<shadowmoon_bus::Host>,
}

#[tauri::command]
fn bus_snapshot(state: State<'_, BusBridge>) -> serde_json::Value {
    serde_json::json!({
        "isHost": state.is_host,
        "port": state.port,
        "peers": state.client.peers(),
        "events": shadowmoon_bus::recent_from_log(30),
    })
}

#[tauri::command]
fn bus_publish(state: State<'_, BusBridge>, topic: String, data: serde_json::Value) -> Option<u64> {
    state.client.publish(&topic, data)
}

/// 向某应用发命令并等待回执。返回 `(ok, data)`；超时/无宿主返回 None。
#[tauri::command]
fn bus_send(
    state: State<'_, BusBridge>,
    to: String,
    cmd: String,
    args: serde_json::Value,
) -> Option<serde_json::Value> {
    let client = state.client.clone();
    let Some((request_id, _)) = client.send(&to, &cmd, args) else {
        return None;
    };
    client
        .await_reply(request_id, 5000)
        .map(|(ok, data)| serde_json::json!({ "ok": ok, "data": data }))
}

struct SettingsState {
    close_to_tray: AtomicBool,
    start_minimized: AtomicBool,
}

#[tauri::command]
fn get_settings(state: State<'_, SettingsState>) -> Settings {
    Settings {
        close_to_tray: state.close_to_tray.load(Ordering::Relaxed),
        start_minimized: state.start_minimized.load(Ordering::Relaxed),
    }
}

#[tauri::command]
fn set_close_to_tray(state: State<'_, SettingsState>, enabled: bool) {
    state.close_to_tray.store(enabled, Ordering::Relaxed);
    save_settings(&Settings {
        close_to_tray: enabled,
        start_minimized: state.start_minimized.load(Ordering::Relaxed),
    });
}

#[tauri::command]
fn set_start_minimized(state: State<'_, SettingsState>, enabled: bool) {
    state.start_minimized.store(enabled, Ordering::Relaxed);
    save_settings(&Settings {
        close_to_tray: state.close_to_tray.load(Ordering::Relaxed),
        start_minimized: enabled,
    });
}

#[tauri::command]
fn app_ready(app: tauri::AppHandle, state: State<'_, SettingsState>) {
    let minimized = state.start_minimized.load(Ordering::Relaxed);

    if minimized {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.hide();

            // 少数情况下窗口状态恢复会再次显示窗口，延迟再隐藏一次
            let w = window.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(1500));
                let _ = w.hide();
            });
        }
    } else {
        show_main(&app);
    }
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn launch_store() {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let target = dir.join("store.exe");
            if target.exists() {
                let _ = Command::new(&target).current_dir(dir).spawn();
            }
        }
    }
}

fn tray_labels(locale: &str) -> (&'static str, &'static str, &'static str) {
    if locale == "en" {
        ("Open Hub", "Open Store", "Quit")
    } else {
        ("打开 Hub", "打开 Store", "退出")
    }
}

fn tray_menu(app: &tauri::AppHandle, locale: &str) -> tauri::Result<Menu<tauri::Wry>> {
    let (open_text, store_text, quit_text) = tray_labels(locale);
    let open = MenuItem::with_id(app, "open", open_text, true, None::<&str>)?;
    let store = MenuItem::with_id(app, "store", store_text, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", quit_text, true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;

    let menu = Menu::new(app)?;
    menu.append(&open)?;
    menu.append(&store)?;
    menu.append(&sep)?;
    menu.append(&quit)?;
    Ok(menu)
}

fn build_tray(app: &tauri::AppHandle, locale: &str) -> tauri::Result<TrayIcon> {
    let menu = tray_menu(app, locale)?;

    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Shadowmoon Hub")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "store" => launch_store(),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)
}

/* ================= 共享偏好：主题 / 语言 ================= */

/// Hub 与 Store 共用同一份偏好文件，切换一次两个应用同时生效。
/// 路径：%LOCALAPPDATA%/Shadowmoon/prefs.json
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(default)]
struct Prefs {
    theme: String,
    locale: String,
}

impl Default for Prefs {
    fn default() -> Self {
        Self {
            theme: "dark".into(),
            locale: "zh".into(),
        }
    }
}

fn prefs_path() -> PathBuf {
    let base = std::env::var("LOCALAPPDATA").unwrap_or_else(|_| ".".into());
    PathBuf::from(base).join("Shadowmoon").join("prefs.json")
}

fn load_prefs() -> Option<Prefs> {
    let text = fs::read_to_string(prefs_path()).ok()?;
    serde_json::from_str::<Prefs>(text.trim_start_matches('\u{feff}')).ok()
}

struct TrayStateInner {
    tray: Option<TrayIcon>,
    locale: String,
}

struct TrayState(Mutex<TrayStateInner>);

/// 托盘菜单跟随语言；prefs_get 也会调用，保证 Store 改语言后 Hub 托盘同步。
fn sync_tray_locale(app: &tauri::AppHandle, locale: &str) {
    let state = app.state::<TrayState>();
    let Ok(mut guard) = state.0.lock() else {
        return;
    };
    if guard.locale == locale {
        return;
    }
    guard.locale = locale.to_string();
    let Some(tray) = guard.tray.as_ref() else {
        return;
    };
    if let Ok(menu) = tray_menu(app, locale) {
        let _ = tray.set_menu(Some(menu));
    }
}

#[tauri::command]
fn prefs_get(app: tauri::AppHandle) -> Option<Prefs> {
    let prefs = load_prefs();
    if let Some(ref p) = prefs {
        sync_tray_locale(&app, &p.locale);
    }
    prefs
}

#[tauri::command]
fn prefs_set(app: tauri::AppHandle, prefs: Prefs) -> Result<(), String> {
    let normalized = Prefs {
        theme: match prefs.theme.as_str() {
            "light" | "system" => prefs.theme.clone(),
            _ => "dark".into(),
        },
        locale: if prefs.locale == "en" { "en".into() } else { "zh".into() },
    };
    let path = prefs_path();
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(&normalized).map_err(|e| e.to_string())?;
    fs::write(path, text).map_err(|e| e.to_string())?;
    sync_tray_locale(&app, &normalized.locale);
    Ok(())
}

/* ---------------- 年度整活契约 ---------------- */
// 状态存在 %LOCALAPPDATA%\Shadowmoon\covenant.json，15 个应用共用一份。
// 记在应用目录里会导致「Todo 里答应了，Zip 又问一遍」。
//
// covenant crate 零依赖，这里用一个 view 结构补上 serde 序列化。

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CovenantView {
    launches: u32,
    answered: bool,
    accepted: bool,
    never_ask: bool,
    should_ask: bool,
    first_seen: String,
}

impl From<shadowmoon_covenant::Covenant> for CovenantView {
    fn from(c: shadowmoon_covenant::Covenant) -> Self {
        Self {
            launches: c.launches,
            answered: c.answered,
            accepted: c.accepted,
            never_ask: c.never_ask,
            should_ask: c.should_ask(),
            first_seen: c.first_seen,
        }
    }
}

#[tauri::command]
fn covenant_launch() -> CovenantView {
    shadowmoon_covenant::bump_launch().into()
}

#[tauri::command]
fn covenant_answer(accepted: bool, never: bool) -> CovenantView {
    shadowmoon_covenant::answer(accepted, never).into()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app);
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED,
                )
                .build(),
        )        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .setup(|app| {
            let settings = load_settings();
            app.manage(SettingsState {
                close_to_tray: AtomicBool::new(settings.close_to_tray),
                start_minimized: AtomicBool::new(settings.start_minimized),
            });
            let store = Arc::new(Mutex::new(load_usage()));
            app.manage(UsageState(store.clone()));
            std::thread::spawn(move || track_loop(store));
            // 协作总线：先抢宿主，抢不到就当客户端；都不行也不影响启动
            let client = shadowmoon_bus::Client::new("hub", "Hub", &["launcher", "usage", "bus"]);
            let host = shadowmoon_bus::Host::start("hub", "Hub").ok();
            let is_host = host.is_some();
            let port = host
                .as_ref()
                .map(|h| h.port())
                .or_else(shadowmoon_bus::host_port);
            app.manage(BusBridge { is_host, port, client: client.clone(), _host: host });
            std::thread::spawn(move || {
                let _ = client.hello();
                let _ = client.publish("hub.ready", serde_json::json!({ "v": 1 }));
                let mut since = 0u64;
                loop {
                    // 命令监听：长轮询拿新事件，识别发给 hub 的命令并应答
                    let (events, next) = client.poll_with(since, 10_000);
                    since = next.max(since);
                    for ev in events {
                        if ev.topic == "cmd.hub" {
                            if let (Some(cmd), Some(reply_to), Some(request)) = (
                                ev.data.get("cmd").and_then(|v| v.as_str()),
                                ev.data.get("replyTo").and_then(|v| v.as_str()),
                                ev.data.get("requestId").and_then(|v| v.as_u64()),
                            ) {
                                match cmd {
                                    "ping" => {
                                        let _ = client.reply(
                                            reply_to,
                                            request,
                                            true,
                                            serde_json::json!({ "pong": true, "v": 1 }),
                                        );
                                    }
                                    _ => {
                                        let _ = client.reply(reply_to, request, false,
                                            serde_json::json!({ "error": "unknown command" }));
                                    }
                                }
                            }
                        }
                    }
                    // 心跳保活
                    if !client.hello() {
                        break;
                    }
                }
            });
            let locale = load_prefs().map(|p| p.locale).unwrap_or_else(|| "zh".into());
            let tray = build_tray(app.handle(), &locale)?;
            app.manage(TrayState(Mutex::new(TrayStateInner {
                tray: Some(tray),
                locale,
            })));
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let state = app.state::<SettingsState>();
                if state.close_to_tray.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    app.exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            launch_app,
            history_list,
            open_path,
            open_and_record,
            usage_today,
            usage_week,
            win_minimize,
            win_toggle_maximize,
            win_close,
            win_start_drag,
            autostart_get,
            autostart_set,
            get_settings,
            set_close_to_tray,
            set_start_minimized,
            app_ready,
            prefs_get,
            prefs_set,
            bus_snapshot,
            bus_publish,
            bus_send,
            covenant_launch,
            covenant_answer
        ])
        .run(tauri::generate_context!())
        .expect("error while running Shadowmoon Hub");
}
