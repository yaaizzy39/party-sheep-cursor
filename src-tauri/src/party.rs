//! The sheep that walk behind the first one. Each has a small window of its own, like the first,
//! so that those that stand still do not tremble while others move.
use crate::{settings::Store, BROWSER_ARGS};
use serde::Deserialize;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use windows::Win32::{
    Foundation::{HWND, RECT},
    UI::WindowsAndMessaging::*,
};

pub const MOST: usize = 3;
/// Where in the window the feet are, as in ui/party.js.
const FEET: (f64, f64) = (0.5, 0.82);

/// Where everyone is, as ui/line.js works it out.
#[derive(Deserialize)]
pub struct Line {
    /// Where the feet of those behind are, on the screen.
    places: Vec<(f64, f64)>,
    /// Who is over whom, the nearest first. 0 is the one that leads.
    order: Vec<usize>,
}

fn label(n: usize) -> String {
    format!("party-{n}")
}
fn window(app: &AppHandle, n: usize) -> Option<WebviewWindow> {
    app.get_webview_window(&if n == 0 { "overlay".into() } else { label(n) })
}
fn handle(window: &WebviewWindow) -> Result<HWND, String> {
    Ok(HWND(window.hwnd().map_err(|e| e.to_string())?.0))
}

/// Opens and closes windows until there are as many as the settings say.
pub fn gather(app: &AppHandle) {
    // Windows cannot be made from within an event or a command.
    let app = app.clone();
    std::thread::spawn(move || {
        static ONE_BY_ONE: Mutex<()> = Mutex::new(());
        let _guard = ONE_BY_ONE.lock().unwrap();
        let count = app.state::<Store>().get().party.len();
        for n in 1..=MOST {
            match window(&app, n) {
                Some(window) if n > count => drop(window.destroy()),
                None if n <= count => {
                    if let Err(error) = open(&app, n) {
                        eprintln!("cannot open a window for the party: {error}");
                    }
                }
                _ => {}
            }
        }
    });
}

/// It stays hidden until `place` has put it somewhere.
fn open(app: &AppHandle, n: usize) -> tauri::Result<()> {
    let window = WebviewWindowBuilder::new(app, label(n), WebviewUrl::App(format!("party.html#{n}").into()))
        .title("Party Sheep Cursor")
        .inner_size(300.0, 300.0)
        .visible(false)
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
    crate::see_through(&window)
}

pub fn hide(app: &AppHandle) {
    for window in (1..=MOST).filter_map(|n| window(app, n)) {
        let _ = window.hide();
    }
}

/// Puts everyone where they are now. `again` also brings all of them back in front of other programs.
pub fn place(app: &AppHandle, line: &Line, again: bool) -> Result<(), String> {
    static ORDER: Mutex<Vec<usize>> = Mutex::new(Vec::new());
    let mut appeared = false;
    for (i, &(x, y)) in line.places.iter().take(MOST).enumerate() {
        // It may still be on its way.
        let Some(window) = window(app, i + 1) else { continue };
        let at = handle(&window)?;
        let mut now = RECT::default();
        unsafe { GetWindowRect(at, &mut now) }.map_err(|e| e.to_string())?;
        let left = (x - f64::from(now.right - now.left) * FEET.0).round() as i32;
        let top = (y - f64::from(now.bottom - now.top) * FEET.1).round() as i32;
        if (left, top) != (now.left, now.top) {
            unsafe { SetWindowPos(at, None, left, top, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER) }.map_err(|e| e.to_string())?;
        }
        if !unsafe { IsWindowVisible(at) }.as_bool() {
            window.show().map_err(|e| e.to_string())?;
            appeared = true;
        }
    }
    let mut order = ORDER.lock().unwrap();
    if again || appeared || *order != line.order {
        let mut above = HWND_TOPMOST;
        for window in line.order.iter().filter_map(|&n| window(app, n)) {
            let at = handle(&window)?;
            unsafe { SetWindowPos(at, Some(above), 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE) }.map_err(|e| e.to_string())?;
            above = at;
        }
        order.clone_from(&line.order);
    }
    Ok(())
}
