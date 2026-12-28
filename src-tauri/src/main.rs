#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod mouse;
mod settings;

use mouse::Mouse;
use serde::Deserialize;
use settings::{Settings, Store};
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_autostart::ManagerExt;
use windows::Win32::{Foundation::HWND, UI::WindowsAndMessaging::*};

/// The first part is what Tauri sets by itself; the sheep may be heard without having been clicked.
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required";

#[derive(Deserialize)]
struct Corner {
    x: i32,
    y: i32,
}

/// Called for every picture: moves the sheep's window and tells what the mouse does.
/// When `held`, the corner is relative to the pointer, and the window follows that between the calls too.
#[tauri::command]
fn tick(window: WebviewWindow, corner: Option<Corner>, held: bool) -> Result<Mouse, String> {
    static CALLS: AtomicU32 = AtomicU32::new(0);
    let mouse = mouse::look();
    if let Some(Corner { x, y }) = corner {
        let handle = HWND(window.hwnd().map_err(|e| e.to_string())?.0);
        mouse::tow(held.then_some((handle.0 as isize, x, y)));
        let (x, y) = if held { (mouse.x + x, mouse.y + y) } else { (x, y) };
        // Now and then it gets back in front of others that also want to be on top.
        let front = CALLS.fetch_add(1, Relaxed) % 100 == 0;
        let flags = SWP_NOSIZE | SWP_NOACTIVATE | if front { SET_WINDOW_POS_FLAGS(0) } else { SWP_NOZORDER };
        unsafe { SetWindowPos(handle, Some(HWND_TOPMOST), x, y, 0, 0, flags) }.map_err(|e| e.to_string())?;
    }
    Ok(mouse)
}

#[tauri::command]
fn get_settings(store: State<Store>) -> Settings {
    store.get()
}

#[tauri::command]
fn set_settings(app: AppHandle, store: State<Store>, next: Settings) -> Result<(), String> {
    let kept = store.set(&app, next)?;
    mouse::want_keys(kept.allows("type"));
    app.emit("settings", kept).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_autostart(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn set_autostart(app: AppHandle, on: bool) -> Result<(), String> {
    let auto = app.autolaunch();
    if on { auto.enable() } else { auto.disable() }.map_err(|e| e.to_string())
}

/// Lets the sheep do something right away.
#[tauri::command]
fn perform(app: AppHandle, name: String) -> Result<(), String> {
    app.emit_to("overlay", "do", name).map_err(|e| e.to_string())
}

fn open_overlay(app: &AppHandle) -> tauri::Result<()> {
    let window = WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("overlay.html".into()))
        .title("Party Sheep Cursor")
        .inner_size(420.0, 320.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .additional_browser_args(BROWSER_ARGS)
        .build()?;
    // Clicks go through it to whatever lies below.
    window.set_ignore_cursor_events(true)?;
    let handle = HWND(window.hwnd()?.0);
    unsafe {
        let style = GetWindowLongPtrW(handle, GWL_EXSTYLE);
        // Not in the Alt+Tab list.
        SetWindowLongPtrW(handle, GWL_EXSTYLE, style | (WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0) as isize);
    }
    Ok(())
}

fn open_settings(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("settings") {
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    // Windows cannot be made from within a menu's or tray's own event.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let made = WebviewWindowBuilder::new(&app, "settings", WebviewUrl::App("settings.html".into()))
            .title("Party Sheep Cursor の設定")
            .inner_size(720.0, 640.0)
            .min_inner_size(560.0, 460.0)
            .center()
            .additional_browser_args(BROWSER_ARGS)
            .build();
        if let Err(error) = made {
            eprintln!("cannot open the settings: {error}");
        }
    });
}

fn make_tray(app: &AppHandle) -> tauri::Result<()> {
    let hide = MenuItemBuilder::with_id("hide", "シープくんを隠す").build(app)?;
    let menu = MenuBuilder::new(app)
        .text("twirl", "パーティー！")
        .text("call", "メェ〜と鳴く")
        .separator()
        .text("settings", "設定…")
        .item(&hide)
        .separator()
        .text("quit", "終了")
        .build()?;
    let mut tray = TrayIconBuilder::new().tooltip("Party Sheep Cursor").menu(&menu).show_menu_on_left_click(false);
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.on_menu_event(move |app, event| match event.id().as_ref() {
        "settings" => open_settings(app),
        "quit" => app.exit(0),
        "hide" => {
            let Some(window) = app.get_webview_window("overlay") else { return };
            let shown = window.is_visible().unwrap_or(true);
            let _ = if shown { window.hide() } else { window.show() };
            let _ = hide.set_text(if shown { "シープくんを出す" } else { "シープくんを隠す" });
        }
        name => {
            let _ = app.emit_to("overlay", "do", name);
        }
    })
    .on_tray_icon_event(|tray, event| {
        if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
            open_settings(tray.app_handle());
        }
    })
    .build(app)?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        // Starting it a second time opens the settings.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| open_settings(app)))
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .invoke_handler(tauri::generate_handler![tick, get_settings, set_settings, get_autostart, set_autostart, perform])
        .setup(|app| {
            let app = app.handle();
            let store = Store::load(app);
            mouse::want_keys(store.get().allows("type"));
            app.manage(store);
            mouse::watch();
            open_overlay(app)?;
            make_tray(app)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("cannot start")
        .run(|_, _| {});
}
