//! Watches the mouse, and counts how often keys for text are pressed; which ones is never kept or passed on.
//! Buttons, wheel and keys come as raw input to a window of our own that is never shown,
//! so nothing stands between the mouse and other programs.
use crate::{caret, caret::Caret};
use serde::Serialize;
use std::{
    ffi::c_void,
    mem::size_of,
    sync::{
        atomic::{AtomicBool, AtomicI32, AtomicU32, Ordering::Relaxed},
        Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use windows::{
    core::{w, Result, PCWSTR},
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
        Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, ScreenToClient, MONITORINFO, MONITOR_DEFAULTTONEAREST},
        System::{LibraryLoader::GetModuleHandleW, SystemInformation::GetTickCount},
        UI::{
            HiDpi::GetDpiForWindow,
            Input::{
                KeyboardAndMouse::{GetAsyncKeyState, GetLastInputInfo, LASTINPUTINFO, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN},
                GetRawInputData, RegisterRawInputDevices, HRAWINPUT, RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER,
                RIDEV_INPUTSINK, RID_INPUT, RIM_TYPEKEYBOARD, RIM_TYPEMOUSE,
            },
            Shell::{SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN},
            WindowsAndMessaging::*,
        },
    },
};

// Presses since the last look, by what they mean and not by where the button is.
static LEFT: AtomicU32 = AtomicU32::new(0);
static RIGHT: AtomicU32 = AtomicU32::new(0);
static MIDDLE: AtomicU32 = AtomicU32::new(0);
static DOWN: AtomicBool = AtomicBool::new(false);
// Whether the pointer was the one for text, or on the text of a console, when the left button went down.
static TEXT: AtomicBool = AtomicBool::new(false);
static WHEEL: AtomicI32 = AtomicI32::new(0);
static KEYS: AtomicU32 = AtomicU32::new(0);
// Whether the user wants the sheep to type along or to keep off the text. If not, keys are not looked at.
static KEYS_WANTED: AtomicBool = AtomicBool::new(false);
// The key that is held, to leave out its repeats. 0 is none.
static HELD: AtomicU32 = AtomicU32::new(0);
// The window that goes along with the pointer during a drag, and where its corner is from there.
static TOWED: Mutex<Option<(isize, i32, i32)>> = Mutex::new(None);
static TOWED_AT: Mutex<Option<Instant>> = Mutex::new(None);
// Some mice report thousands of times per second, which is more than any screen shows.
const TOW_EVERY: Duration = Duration::from_millis(3);

#[derive(Serialize)]
pub struct Area {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

#[derive(Serialize)]
pub struct Mouse {
    pub x: i32,
    pub y: i32,
    left: u32,
    right: u32,
    middle: u32,
    down: bool,
    /// The left button went down on text, so that a drag selects it.
    text: bool,
    /// In notches, towards the user is positive.
    wheel: f64,
    /// How many keys for text were pressed.
    keys: u32,
    /// Where they write to, while keys are pressed and if the program tells.
    caret: Option<Caret>,
    /// Seconds since the user last did anything, with any device.
    away: f64,
    /// A film, a game or a presentation has the whole screen.
    fullscreen: bool,
    /// The system shows its waiting pointer.
    waiting: bool,
    /// The screen that the pointer is on.
    area: Area,
}

pub fn watch() {
    thread::spawn(|| {
        if let Err(error) = unsafe { listen() } {
            eprintln!("cannot watch the mouse: {error}");
        }
    });
}

unsafe fn listen() -> Result<()> {
    let module = GetModuleHandleW(None)?;
    let class = WNDCLASSW {
        lpfnWndProc: Some(receive),
        hInstance: module.into(),
        lpszClassName: w!("PartySheepMouse"),
        ..Default::default()
    };
    RegisterClassW(&class);
    let window = CreateWindowExW(
        WINDOW_EX_STYLE(0),
        class.lpszClassName,
        w!(""),
        WINDOW_STYLE(0),
        0,
        0,
        0,
        0,
        Some(HWND_MESSAGE),
        None,
        Some(module.into()),
        None,
    )?;
    // Usage page 1, usages 2 and 6: any mouse and any keyboard.
    let device = |usage| RAWINPUTDEVICE { usUsagePage: 1, usUsage: usage, dwFlags: RIDEV_INPUTSINK, hwndTarget: window };
    RegisterRawInputDevices(&[device(2), device(6)], size_of::<RAWINPUTDEVICE>() as u32)?;
    let mut message = MSG::default();
    while GetMessageW(&mut message, None, 0, 0).0 > 0 {
        DispatchMessageW(&message);
    }
    Ok(())
}

unsafe extern "system" fn receive(window: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    if message == WM_INPUT {
        let mut input = RAWINPUT::default();
        let mut size = size_of::<RAWINPUT>() as u32;
        let read = GetRawInputData(
            HRAWINPUT(l.0 as *mut c_void),
            RID_INPUT,
            Some(&mut input as *mut _ as *mut c_void),
            &mut size,
            size_of::<RAWINPUTHEADER>() as u32,
        );
        if read != u32::MAX && read > 0 && input.header.dwType == RIM_TYPEMOUSE.0 {
            let buttons = input.data.mouse.Anonymous.Anonymous;
            note(buttons.usButtonFlags as u32, buttons.usButtonData as i16);
            pull();
        } else if read != u32::MAX && read > 0 && input.header.dwType == RIM_TYPEKEYBOARD.0 && KEYS_WANTED.load(Relaxed) {
            let keyboard = input.data.keyboard;
            note_key(keyboard.VKey as u32, keyboard.Flags as u32 & RI_KEY_BREAK != 0);
        }
    }
    DefWindowProcW(window, message, w, l)
}

fn note(flags: u32, data: i16) {
    let swapped = unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0;
    let (first, second) = ((flags & RI_MOUSE_LEFT_BUTTON_DOWN, flags & RI_MOUSE_LEFT_BUTTON_UP), (flags & RI_MOUSE_RIGHT_BUTTON_DOWN, flags & RI_MOUSE_RIGHT_BUTTON_UP));
    let (left, right) = if swapped { (second, first) } else { (first, second) };
    if left.0 != 0 {
        TEXT.store(pointer_is(&[IDC_IBEAM]) || on_console(), Relaxed);
        LEFT.fetch_add(1, Relaxed);
        DOWN.store(true, Relaxed);
    }
    if left.1 != 0 {
        DOWN.store(false, Relaxed);
    }
    if right.0 != 0 {
        RIGHT.fetch_add(1, Relaxed);
    }
    if flags & RI_MOUSE_MIDDLE_BUTTON_DOWN != 0 {
        MIDDLE.fetch_add(1, Relaxed);
    }
    if flags & RI_MOUSE_WHEEL != 0 {
        WHEEL.fetch_sub(data as i32, Relaxed);
    }
}

pub fn want_keys(wanted: bool) {
    KEYS_WANTED.store(wanted, Relaxed);
    HELD.store(0, Relaxed);
    KEYS.store(0, Relaxed);
}

/// Letters, digits, signs, space, backspace and enter.
fn writes(key: u32) -> bool {
    matches!(key, 0x08 | 0x0D | 0x20 | 0x30..=0x39 | 0x41..=0x5A | 0x60..=0x6F | 0xBA..=0xC0 | 0xDB..=0xDF | 0xE2)
}

fn note_key(key: u32, released: bool) {
    if released {
        let _ = HELD.compare_exchange(key, 0, Relaxed, Relaxed);
        return;
    }
    if !writes(key) || HELD.swap(key, Relaxed) == key {
        return;
    }
    // Shortcuts are not writing.
    let shortcut = [VK_CONTROL, VK_MENU, VK_LWIN, VK_RWIN].iter().any(|k| unsafe { GetAsyncKeyState(k.0 as i32) } < 0);
    if !shortcut {
        KEYS.fetch_add(1, Relaxed);
    }
}

/// Sets which window goes along with the pointer while the left button is held.
pub fn tow(window: Option<(isize, i32, i32)>) {
    *TOWED.lock().unwrap() = window;
}

/// Moves that window right when the mouse moves, without waiting for the next picture.
fn pull() {
    let Some((window, x, y)) = *TOWED.lock().unwrap() else { return };
    if !DOWN.load(Relaxed) {
        return;
    }
    let mut last = TOWED_AT.lock().unwrap();
    if last.is_some_and(|t| t.elapsed() < TOW_EVERY) {
        return;
    }
    *last = Some(Instant::now());
    let mut at = POINT::default();
    unsafe {
        if GetCursorPos(&mut at).is_ok() {
            let flags = SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER | SWP_ASYNCWINDOWPOS;
            let _ = SetWindowPos(HWND(window as *mut c_void), None, at.x + x, at.y + y, 0, 0, flags);
        }
    }
}

/// The system only tells when the last input was, not what.
fn away() -> f64 {
    let mut last = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    unsafe {
        if !GetLastInputInfo(&mut last).as_bool() {
            return 0.0;
        }
        GetTickCount().wrapping_sub(last.dwTime) as f64 / 1000.0
    }
}

/// Asks the system once a second at most.
fn fullscreen() -> bool {
    static KNOWN: Mutex<Option<(Instant, bool)>> = Mutex::new(None);
    let mut known = KNOWN.lock().unwrap();
    if let Some((at, full)) = *known {
        if at.elapsed() < Duration::from_secs(1) {
            return full;
        }
    }
    let state = unsafe { SHQueryUserNotificationState() };
    let full = state.is_ok_and(|s| [QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN, QUNS_PRESENTATION_MODE].contains(&s));
    *known = Some((Instant::now(), full));
    full
}

/// Whether the system's pointer has one of these shapes. Some programs draw their own, which are none of them.
fn pointer_is(shapes: &[PCWSTR]) -> bool {
    let mut cursor = CURSORINFO { cbSize: size_of::<CURSORINFO>() as u32, ..Default::default() };
    unsafe { GetCursorInfo(&mut cursor).is_ok() && shapes.iter().any(|&id| LoadCursorW(None, id).is_ok_and(|c| c == cursor.hCursor)) }
}

/// Whether the pointer is on the text of a console. Those select text too, but keep the arrow for a pointer.
fn on_console() -> bool {
    let mut at = POINT::default();
    unsafe { GetCursorPos(&mut at).is_ok() && console_text_at(at) }
}

fn console_text_at(mut at: POINT) -> bool {
    unsafe {
        let window = GetAncestor(WindowFromPoint(at), GA_ROOT);
        let mut name = [0; 64];
        let length = GetClassNameW(window, &mut name) as usize;
        let mut inside = RECT::default();
        if GetClientRect(window, &mut inside).is_err() || !ScreenToClient(window, &mut at).as_bool() {
            return false;
        }
        is_console_text(&String::from_utf16_lossy(&name[..length]), at, inside, GetDpiForWindow(window) as i32)
    }
}

/// `inside` is the window without its frame, and `at` is relative to that.
fn is_console_text(class: &str, at: POINT, inside: RECT, dpi: i32) -> bool {
    // Windows Terminal draws its tabs and scroll bar by itself, so they are not part of the frame.
    let (tabs, bar) = match class {
        "ConsoleWindowClass" => (0, 0),
        "CASCADIA_HOSTING_WINDOW_CLASS" => (40 * dpi / 96, 16 * dpi / 96),
        _ => return false,
    };
    at.x >= 0 && at.x < inside.right - bar && at.y >= tabs && at.y < inside.bottom
}

/// What the mouse is doing now and has done since the last call.
pub fn look() -> Mouse {
    let mut at = POINT::default();
    let mut screen = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
    unsafe {
        let _ = GetCursorPos(&mut at);
        let _ = GetMonitorInfoW(MonitorFromPoint(at, MONITOR_DEFAULTTONEAREST), &mut screen);
    }
    let area = screen.rcMonitor;
    let keys = KEYS.swap(0, Relaxed);
    if keys > 0 {
        caret::typed();
    }
    Mouse {
        x: at.x,
        y: at.y,
        left: LEFT.swap(0, Relaxed),
        right: RIGHT.swap(0, Relaxed),
        middle: MIDDLE.swap(0, Relaxed),
        down: DOWN.load(Relaxed),
        text: TEXT.load(Relaxed),
        wheel: WHEEL.swap(0, Relaxed) as f64 / WHEEL_DELTA as f64,
        keys,
        caret: caret::place(),
        away: away(),
        fullscreen: fullscreen(),
        waiting: pointer_is(&[IDC_WAIT, IDC_APPSTARTING]),
        area: Area { left: area.left, top: area.top, right: area.right, bottom: area.bottom },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_presses_of_text_keys_once() {
        want_keys(true);
        // A, held down, then B before A is let go, then an arrow and Shift.
        for (key, released) in [(0x41, false), (0x41, false), (0x42, false), (0x41, true), (0x42, true), (0x25, false), (0x10, false), (0x41, false)] {
            note_key(key, released);
        }
        assert_eq!(KEYS.swap(0, Relaxed), 3);
    }

    #[test]
    fn knows_the_text_of_a_console_from_what_is_around_it() {
        let inside = RECT { left: 0, top: 0, right: 1000, bottom: 600 };
        let text = |class, x, y, dpi| is_console_text(class, POINT { x, y }, inside, dpi);
        let (old, new) = ("ConsoleWindowClass", "CASCADIA_HOSTING_WINDOW_CLASS");
        assert!(text(old, 5, 5, 96) && text(old, 995, 300, 96));
        // Its title and its scroll bar.
        assert!(!text(old, 5, -10, 96) && !text(old, 1005, 300, 96));
        assert!(text(new, 5, 45, 96) && !text(new, 5, 35, 96) && !text(new, 990, 300, 96));
        assert!(!text(new, 5, 45, 144) && text(new, 5, 65, 144));
        assert!(!text("Notepad", 500, 300, 96));
    }

    /// Looks at the consoles that are open and not covered: cargo test -- --ignored --nocapture consoles
    #[test]
    #[ignore]
    fn finds_the_text_of_open_consoles() {
        use windows::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
        unsafe {
            let _ = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            for class in [w!("ConsoleWindowClass"), w!("CASCADIA_HOSTING_WINDOW_CLASS")] {
                let mut last = None;
                while let Ok(window) = FindWindowExW(None, last, class, None) {
                    last = Some(window);
                    let mut frame = RECT::default();
                    if !IsWindowVisible(window).as_bool() || GetWindowRect(window, &mut frame).is_err() {
                        continue;
                    }
                    let [x, y] = [(frame.left + frame.right) / 2, (frame.top + frame.bottom) / 2];
                    for (what, x, y) in [("top", x, frame.top + 15), ("text", x, y), ("bar", frame.right - 16, y)] {
                        let at = POINT { x, y };
                        let covered = GetAncestor(WindowFromPoint(at), GA_ROOT) != window;
                        println!("{} {what}: text {}, covered {covered}", class.to_string().unwrap(), console_text_at(at));
                    }
                }
            }
        }
    }
}
