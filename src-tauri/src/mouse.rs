//! Watches the mouse, and counts how often keys for text are pressed; which ones is never kept or passed on.
//! Buttons, wheel and keys come as raw input to a window of our own that is never shown,
//! so nothing stands between the mouse and other programs.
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
    core::{w, Result},
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM},
        Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST},
        System::LibraryLoader::GetModuleHandleW,
        UI::{
            Input::{
                KeyboardAndMouse::{GetAsyncKeyState, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN},
                GetRawInputData, RegisterRawInputDevices, HRAWINPUT, RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER,
                RIDEV_INPUTSINK, RID_INPUT, RIM_TYPEKEYBOARD, RIM_TYPEMOUSE,
            },
            WindowsAndMessaging::*,
        },
    },
};

// Presses since the last look, by what they mean and not by where the button is.
static LEFT: AtomicU32 = AtomicU32::new(0);
static RIGHT: AtomicU32 = AtomicU32::new(0);
static MIDDLE: AtomicU32 = AtomicU32::new(0);
static DOWN: AtomicBool = AtomicBool::new(false);
static WHEEL: AtomicI32 = AtomicI32::new(0);
static KEYS: AtomicU32 = AtomicU32::new(0);
// Whether the user wants the sheep to type along. If not, keys are not looked at.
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
    /// In notches, towards the user is positive.
    wheel: f64,
    /// How many keys for text were pressed.
    keys: u32,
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

/// What the mouse is doing now and has done since the last call.
pub fn look() -> Mouse {
    let mut at = POINT::default();
    let mut screen = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
    let mut cursor = CURSORINFO { cbSize: size_of::<CURSORINFO>() as u32, ..Default::default() };
    let waiting = unsafe {
        let _ = GetCursorPos(&mut at);
        let _ = GetMonitorInfoW(MonitorFromPoint(at, MONITOR_DEFAULTTONEAREST), &mut screen);
        let known = GetCursorInfo(&mut cursor).is_ok();
        known && [IDC_WAIT, IDC_APPSTARTING].iter().any(|&id| LoadCursorW(None, id).is_ok_and(|c| c == cursor.hCursor))
    };
    let area = screen.rcMonitor;
    Mouse {
        x: at.x,
        y: at.y,
        left: LEFT.swap(0, Relaxed),
        right: RIGHT.swap(0, Relaxed),
        middle: MIDDLE.swap(0, Relaxed),
        down: DOWN.load(Relaxed),
        wheel: WHEEL.swap(0, Relaxed) as f64 / WHEEL_DELTA as f64,
        keys: KEYS.swap(0, Relaxed),
        waiting,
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
}
