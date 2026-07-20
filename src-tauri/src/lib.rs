use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, State, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineReminder {
    pub id: String,
    pub timeline_id: String,
    pub event_id: String,
    pub crop_name: String,
    pub action: String,
    pub target_time: i64,
    pub lead_minutes: i32,
    pub remind_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemindersFile {
    version: u32,
    exported_at: String,
    reminders: Vec<TimelineReminder>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopInfo {
    is_desktop: bool,
    platform: String,
    version: String,
    is_packaged: bool,
}

struct AppState {
    reminders: Mutex<Vec<TimelineReminder>>,
    schedule_token: AtomicU64,
    quitting: AtomicBool,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn reminders_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("reminders.json"))
}

fn load_reminders_from_disk(app: &AppHandle) -> Vec<TimelineReminder> {
    let Ok(path) = reminders_path(app) else {
        return Vec::new();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    if let Ok(file) = serde_json::from_str::<RemindersFile>(&raw) {
        return file.reminders;
    }
    serde_json::from_str::<Vec<TimelineReminder>>(&raw).unwrap_or_default()
}

fn save_reminders_to_disk(app: &AppHandle, reminders: &[TimelineReminder]) -> Result<(), String> {
    let path = reminders_path(app)?;
    let payload = RemindersFile {
        version: 1,
        exported_at: iso_now(),
        reminders: reminders.to_vec(),
    };
    let text = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
    fs::write(path, text).map_err(|e| e.to_string())
}

fn iso_now() -> String {
    let ms = now_ms().max(0) as u64;
    let secs = ms / 1000;
    let millis = ms % 1000;
    // Format UTC timestamp without extra deps: YYYY-MM-DDTHH:MM:SS.mmmZ
    let days = secs / 86_400;
    let day_secs = secs % 86_400;
    let hours = day_secs / 3600;
    let minutes = (day_secs % 3600) / 60;
    let seconds = day_secs % 60;

    // Civil date from Unix days (Howard Hinnant algorithm)
    let z = days as i64 + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };

    format!(
        "{y:04}-{m:02}-{d:02}T{hours:02}:{minutes:02}:{seconds:02}.{millis:03}Z"
    )
}

fn format_title(reminder: &TimelineReminder) -> String {
    format!(
        "当前{}作物需要{}",
        reminder.crop_name, reminder.action
    )
}

fn sort_reminders(mut list: Vec<TimelineReminder>) -> Vec<TimelineReminder> {
    list.sort_by_key(|item| item.remind_at);
    list
}

fn prune_active(list: Vec<TimelineReminder>) -> Vec<TimelineReminder> {
    let now = now_ms();
    list.into_iter()
        .filter(|item| item.target_time > now)
        .collect()
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn fire_reminder(app: &AppHandle, state: &AppState, reminder: TimelineReminder) {
    let title = format_title(&reminder);
    let _ = app
        .notification()
        .builder()
        .title(&title)
        .body("提醒时间到了 · Windows 客户端")
        .show();

    let _ = app.emit("reminders:fired", &reminder);
    let _ = app.emit("reminders:focus", &reminder);

    if let Ok(mut list) = state.reminders.lock() {
        list.retain(|item| item.id != reminder.id);
        let snapshot = list.clone();
        drop(list);
        let _ = save_reminders_to_disk(app, &snapshot);
    }

    reschedule(app, state);
}

fn reschedule(app: &AppHandle, state: &AppState) {
    let token = state.schedule_token.fetch_add(1, Ordering::SeqCst) + 1;
    let next = {
        let Ok(list) = state.reminders.lock() else {
            return;
        };
        sort_reminders(list.clone())
            .into_iter()
            .find(|item| item.remind_at > now_ms())
    };

    let Some(next) = next else {
        return;
    };

    let delay_ms = (next.remind_at - now_ms()).max(0) as u64;
    // Avoid absurdly long sleeps overflowing; re-check later if needed.
    let delay_ms = delay_ms.min(2_147_000_000);
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(delay_ms)).await;
        let Some(state) = app_handle.try_state::<AppState>() else {
            return;
        };
        if state.schedule_token.load(Ordering::SeqCst) != token {
            return;
        }
        let still = {
            let Ok(list) = state.reminders.lock() else {
                return;
            };
            list.iter().find(|item| item.id == next.id).cloned()
        };
        if let Some(reminder) = still {
            if reminder.remind_at <= now_ms() + 1_000 {
                fire_reminder(&app_handle, state.inner(), reminder);
            } else {
                reschedule(&app_handle, state.inner());
            }
        }
    });
}

#[tauri::command]
fn get_info(app: AppHandle) -> DesktopInfo {
    DesktopInfo {
        is_desktop: true,
        platform: std::env::consts::OS.to_string(),
        version: app.package_info().version.to_string(),
        is_packaged: app.path_resolver_packaged(),
    }
}

// Helper: packaged detection without private API
trait PackagedExt {
    fn path_resolver_packaged(&self) -> bool;
}
impl PackagedExt for AppHandle {
    fn path_resolver_packaged(&self) -> bool {
        // tauri::AppHandle has env().is_bundled? Use cfg / resource dir heuristic
        self.path()
            .resource_dir()
            .map(|p| p.exists())
            .unwrap_or(false)
            && !cfg!(debug_assertions)
    }
}

#[tauri::command]
fn get_reminders(state: State<'_, AppState>) -> Vec<TimelineReminder> {
    state.reminders.lock().map(|list| list.clone()).unwrap_or_default()
}

#[tauri::command]
fn sync_reminders(
    app: AppHandle,
    state: State<'_, AppState>,
    reminders: Vec<TimelineReminder>,
) -> Result<serde_json::Value, String> {
    let active = prune_active(reminders);
    {
        let mut list = state.reminders.lock().map_err(|e| e.to_string())?;
        *list = active.clone();
    }
    save_reminders_to_disk(&app, &active)?;
    reschedule(&app, state.inner());
    Ok(serde_json::json!({ "ok": true, "count": active.len() }))
}

#[tauri::command]
fn export_reminders_json(app: AppHandle, state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let reminders = state
        .reminders
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let path = app
        .dialog()
        .file()
        .set_file_name(&format!("farm-reminders-{}.json", now_ms()))
        .add_filter("JSON", &["json"])
        .blocking_save_file();

    let Some(file_path) = path else {
        return Ok(serde_json::json!({ "ok": false, "canceled": true }));
    };
    let path_buf: PathBuf = file_path.into_path().map_err(|e| e.to_string())?;
    let payload = RemindersFile {
        version: 1,
        exported_at: iso_now(),
        reminders: reminders.clone(),
    };
    let text = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
    fs::write(&path_buf, text).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "ok": true,
        "path": path_buf.to_string_lossy(),
        "count": reminders.len()
    }))
}

#[tauri::command]
fn import_reminders_json(app: AppHandle, state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let path = app
        .dialog()
        .file()
        .add_filter("JSON", &["json"])
        .blocking_pick_file();
    let Some(file_path) = path else {
        return Ok(serde_json::json!({ "ok": false, "canceled": true }));
    };
    let path_buf: PathBuf = file_path.into_path().map_err(|e| e.to_string())?;
    let raw = fs::read_to_string(&path_buf).map_err(|e| e.to_string())?;
    let reminders = if let Ok(file) = serde_json::from_str::<RemindersFile>(&raw) {
        file.reminders
    } else {
        serde_json::from_str::<Vec<TimelineReminder>>(&raw).map_err(|e| e.to_string())?
    };
    let active = prune_active(reminders);
    {
        let mut list = state.reminders.lock().map_err(|e| e.to_string())?;
        *list = active.clone();
    }
    save_reminders_to_disk(&app, &active)?;
    reschedule(&app, state.inner());
    let _ = app.emit("reminders:imported", &active);
    Ok(serde_json::json!({ "ok": true, "count": active.len() }))
}

#[tauri::command]
fn get_autostart(app: AppHandle) -> Result<serde_json::Value, String> {
    let enabled = app
        .autolaunch()
        .is_enabled()
        .map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "openAtLogin": enabled }))
}

#[tauri::command(rename_all = "camelCase")]
fn set_autostart(app: AppHandle, open_at_login: bool) -> Result<serde_json::Value, String> {
    let launcher = app.autolaunch();
    if open_at_login {
        launcher.enable().map_err(|e| e.to_string())?;
    } else {
        launcher.disable().map_err(|e| e.to_string())?;
    }
    Ok(serde_json::json!({ "openAtLogin": open_at_login }))
}

#[tauri::command]
fn show_window(app: AppHandle) -> serde_json::Value {
    show_main_window(&app);
    serde_json::json!({ "ok": true })
}

#[tauri::command]
fn minimize_to_tray(app: AppHandle) -> serde_json::Value {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    serde_json::json!({ "ok": true })
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            show_main_window(app);
        }))
        .manage(AppState {
            reminders: Mutex::new(Vec::new()),
            schedule_token: AtomicU64::new(0),
            quitting: AtomicBool::new(false),
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let _ = handle.notification().request_permission();
            let loaded = load_reminders_from_disk(&handle);
            if let Ok(mut list) = handle.state::<AppState>().reminders.lock() {
                *list = prune_active(loaded);
            }
            reschedule(&handle, handle.state::<AppState>().inner());

            let show_i = MenuItem::with_id(app, "show", "打开主窗口", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;

            let _tray = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("种植计算工具 · Windows 客户端")
                .icon(
                    app.default_window_icon()
                        .cloned()
                        .ok_or_else(|| "missing app icon".to_string())?,
                )
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "quit" => {
                        if let Some(state) = app.try_state::<AppState>() {
                            state.quitting.store(true, Ordering::SeqCst);
                        }
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                })
                .build(app)?;

            if let Some(window) = app.get_webview_window("main") {
                let app_handle = app.handle().clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        let quitting = app_handle
                            .try_state::<AppState>()
                            .map(|s| s.quitting.load(Ordering::SeqCst))
                            .unwrap_or(false);
                        if !quitting {
                            api.prevent_close();
                            if let Some(win) = app_handle.get_webview_window("main") {
                                let _ = win.hide();
                            }
                        }
                    }
                });
            }

            // Hide on --hidden (autostart)
            if std::env::args().any(|a| a == "--hidden") {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_info,
            get_reminders,
            sync_reminders,
            export_reminders_json,
            import_reminders_json,
            get_autostart,
            set_autostart,
            show_window,
            minimize_to_tray
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
