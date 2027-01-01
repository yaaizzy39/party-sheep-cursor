#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod caret;
mod characters;
mod mouse;
mod party;
mod settings;
mod timers;

use mouse::Mouse;
use serde::Deserialize;
use settings::{Settings, Store};
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};
use tauri::{
    menu::{MenuBuilder, MenuItem, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use timers::{Timer, Timers};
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
/// `line` is there if others walk behind it.
#[tauri::command]
fn tick(window: WebviewWindow, corner: Option<Corner>, held: bool, line: Option<party::Line>) -> Result<Mouse, String> {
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
        // A last picture may still come after hiding.
        if let Some(line) = line.filter(|_| unsafe { IsWindowVisible(handle) }.as_bool()) {
            party::place(window.app_handle(), &line, front)?;
        }
    }
    Ok(mouse)
}

#[tauri::command]
fn get_settings(store: State<Store>) -> Settings {
    store.get()
}

#[tauri::command]
fn set_settings(app: AppHandle, store: State<Store>, mut next: Settings) -> Result<(), String> {
    // That one has to be free to be taken, see set_hotkey.
    next.hotkey = store.get().hotkey;
    let kept = store.set(&app, next)?;
    mouse::want_keys(kept.wants_keys());
    party::gather(&app);
    app.emit("settings", kept).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_characters(app: AppHandle) -> Result<Vec<String>, String> {
    characters::all(&app)
}

#[tauri::command]
fn add_character(app: AppHandle, id: String, text: String) -> Result<(), String> {
    characters::add(&app, &id, &text)?;
    app.emit("characters", ()).map_err(|e| e.to_string())
}

#[tauri::command]
fn remove_character(app: AppHandle, id: String) -> Result<(), String> {
    characters::delete(&app, &id)?;
    app.emit("characters", ()).map_err(|e| e.to_string())
}

/// Whether the shortcut is ours. Another program may have taken it first.
#[tauri::command]
fn hotkey_works(app: AppHandle, store: State<Store>) -> bool {
    let hotkey = store.get().hotkey;
    hotkey.is_empty() || app.global_shortcut().is_registered(hotkey.as_str())
}

/// Changes the shortcut, or keeps the old one if the new one cannot be had. Empty is none.
#[tauri::command]
fn set_hotkey(app: AppHandle, store: State<Store>, hotkey: String) -> Result<(), String> {
    let mut next = store.get();
    let keys = app.global_shortcut();
    if !hotkey.is_empty() && !keys.is_registered(hotkey.as_str()) {
        keys.register(hotkey.as_str()).map_err(|e| e.to_string())?;
    }
    if next.hotkey != hotkey && !next.hotkey.is_empty() && keys.is_registered(next.hotkey.as_str()) {
        keys.unregister(next.hotkey.as_str()).map_err(|e| e.to_string())?;
    }
    next.hotkey = hotkey;
    store.set(&app, next).map(|_| ())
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

#[tauri::command]
fn get_timers(timers: State<Timers>) -> Vec<Timer> {
    timers.get()
}

/// Adds a timer or changes the one with its id.
#[tauri::command]
fn put_timer(app: AppHandle, timers: State<Timers>, timer: Timer) -> Result<(), String> {
    timers.put(&app, timer)
}

#[tauri::command]
fn remove_timer(app: AppHandle, timers: State<Timers>, id: u64) -> Result<(), String> {
    timers.remove(&app, id)
}

/// The sheep is there and can tell the user something. Before that, a timer would go unheard.
#[tauri::command]
fn watch_timers(app: AppHandle) {
    timers::watch(app, |app, timer| {
        // Hidden or not, this is what the user has asked for.
        show_sheep(app, true);
        let _ = app.emit_to("overlay", "timer", timer);
    });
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
    see_through(&window)
}

/// Makes a window that is only there to be looked at.
fn see_through(window: &WebviewWindow) -> tauri::Result<()> {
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

/// Opens the settings page, on one of its tabs if that matters.
fn open_settings(app: &AppHandle, tab: Option<&'static str>) {
    if let Some(window) = app.get_webview_window("settings") {
        let _ = window.unminimize();
        let _ = window.set_focus();
        if let Some(tab) = tab {
            let _ = app.emit_to("settings", "tab", tab);
        }
        return;
    }
    // Windows cannot be made from within a menu's or tray's own event.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let made = WebviewWindowBuilder::new(&app, "settings", WebviewUrl::App(format!("settings.html#open-{}", tab.unwrap_or("sheep")).into()))
            .title("Party Sheep Cursor の設定")
            .inner_size(720.0, 640.0)
            .min_inner_size(560.0, 460.0)
            .center()
            // Files are dropped on the page itself, which reads them.
            .disable_drag_drop_handler()
            .additional_browser_args(BROWSER_ARGS)
            .build();
        if let Err(error) = made {
            eprintln!("cannot open the settings: {error}");
        }
    });
}

/// The menu entry that shows or hides the sheep.
struct HideItem(MenuItem<Wry>);

fn toggle_sheep(app: &AppHandle) {
    let Some(window) = app.get_webview_window("overlay") else { return };
    show_sheep(app, !window.is_visible().unwrap_or(true));
}

/// Leaves only the usual pointer, or brings the sheep back.
fn show_sheep(app: &AppHandle, shown: bool) {
    let Some(window) = app.get_webview_window("overlay") else { return };
    if window.is_visible().is_ok_and(|now| now == shown) {
        return;
    }
    if shown {
        // What was clicked and typed in the meantime is no longer of interest.
        mouse::look();
        let _ = window.show();
    } else {
        mouse::tow(None);
        let _ = window.hide();
        party::hide(app);
    }
    let _ = app.emit_to("overlay", "shown", shown);
    let _ = app.state::<HideItem>().0.set_text(if shown { "シープくんを隠す" } else { "シープくんを出す" });
}

fn make_tray(app: &AppHandle) -> tauri::Result<()> {
    let hide = MenuItemBuilder::with_id("hide", "シープくんを隠す").build(app)?;
    let menu = MenuBuilder::new(app)
        .text("twirl", "パーティー！")
        .text("call", "メェ〜と鳴く")
        .separator()
        .text("timer", "タイマー…")
        .text("settings", "設定…")
        .item(&hide)
        .separator()
        .text("quit", "終了")
        .build()?;
    app.manage(HideItem(hide));
    TrayIconBuilder::new()
    .icon(tauri::include_image!("icons/tray.png"))
    .tooltip("Party Sheep Cursor")
    .menu(&menu)
    .show_menu_on_left_click(false)
    .on_menu_event(|app, event| match event.id().as_ref() {
        "settings" => open_settings(app, Some("sheep")),
        "timer" => open_settings(app, Some("timers")),
        "quit" => app.exit(0),
        "hide" => toggle_sheep(app),
        name => {
            let _ = app.emit_to("overlay", "do", name);
        }
    })
    .on_tray_icon_event(|tray, event| {
        if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
            open_settings(tray.app_handle(), None);
        }
    })
    .build(app)?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        // Starting it a second time opens the settings.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| open_settings(app, None)))
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_sheep(app);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![tick, get_settings, set_settings, get_characters, add_character, remove_character, hotkey_works, set_hotkey, get_autostart, set_autostart, perform, get_timers, put_timer, remove_timer, watch_timers])
        .setup(|app| {
            let app = app.handle();
            let store = Store::load(app);
            mouse::want_keys(store.get().wants_keys());
            let hotkey = store.get().hotkey;
            app.manage(store);
            app.manage(Timers::load(app));
            mouse::watch();
            caret::watch();
            open_overlay(app)?;
            party::gather(app);
            make_tray(app)?;
            if !hotkey.is_empty() {
                if let Err(error) = app.global_shortcut().register(hotkey.as_str()) {
                    eprintln!("cannot have the shortcut {hotkey}: {error}");
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("cannot start")
        .run(|_, _| {});
}
