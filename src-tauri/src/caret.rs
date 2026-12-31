//! Finds where on the screen the user is writing. Only the place is asked for, never the text.
//! Other programs answer that, perhaps slowly, so it happens on a thread of its own and only while keys are pressed.
use serde::Serialize;
use std::{
    ffi::c_void,
    mem::size_of,
    ptr::null_mut,
    slice,
    sync::{Mutex, OnceLock},
    thread::{self, Thread},
    time::{Duration, Instant},
};
use windows::{
    core::{Interface, Result},
    Win32::{
        Foundation::{HWND, RECT},
        System::{
            Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED},
            Ole::SafeArrayDestroy,
            Variant::VARIANT,
        },
        UI::{Accessibility::*, WindowsAndMessaging::*},
    },
};

const EVERY: Duration = Duration::from_millis(100);
/// So long after the last key it stops looking.
const LAST: Duration = Duration::from_millis(1600);

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Caret {
    x: i32,
    top: i32,
    bottom: i32,
}

static PLACE: Mutex<Option<Caret>> = Mutex::new(None);
static TYPED: Mutex<Option<Instant>> = Mutex::new(None);
static WATCHER: OnceLock<Thread> = OnceLock::new();

pub fn watch() {
    let watcher = thread::spawn(|| {
        let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let automation = unsafe { CoCreateInstance::<_, IUIAutomation>(&CUIAutomation, None, CLSCTX_INPROC_SERVER) }.ok();
        loop {
            let typing = TYPED.lock().unwrap().is_some_and(|at| at.elapsed() < LAST);
            if typing {
                let found = unsafe { find(automation.as_ref()) };
                *PLACE.lock().unwrap() = found;
                thread::sleep(EVERY);
            } else {
                *PLACE.lock().unwrap() = None;
                thread::park();
            }
        }
    });
    let _ = WATCHER.set(watcher.thread().clone());
}

/// Keys were pressed, so that the place is of interest for a while.
pub fn typed() {
    *TYPED.lock().unwrap() = Some(Instant::now());
    if let Some(watcher) = WATCHER.get() {
        watcher.unpark();
    }
}

pub fn place() -> Option<Caret> {
    *PLACE.lock().unwrap()
}

unsafe fn find(automation: Option<&IUIAutomation>) -> Option<Caret> {
    let mut info = GUITHREADINFO { cbSize: size_of::<GUITHREADINFO>() as u32, ..Default::default() };
    GetGUIThreadInfo(0, &mut info).ok()?;
    let window = [info.hwndCaret, info.hwndFocus, GetForegroundWindow()].into_iter().find(|w| !w.is_invalid())?;
    if let Some(caret) = system_caret(window) {
        return Some(caret);
    }
    // Asked this way, Chromium and what is built on it would take us for a screen reader and change how they work.
    let mut name = [0; 64];
    let length = GetClassNameW(window, &mut name) as usize;
    if String::from_utf16_lossy(&name[..length]).starts_with("Chrome_") {
        return None;
    }
    text_caret(automation?).ok().flatten()
}

/// The caret of the system, or what a program passes off as that. Browsers do.
unsafe fn system_caret(window: HWND) -> Option<Caret> {
    let mut object: *mut c_void = null_mut();
    AccessibleObjectFromWindow(window, OBJID_CARET.0 as u32, &IAccessible::IID, &mut object).ok()?;
    if object.is_null() {
        return None;
    }
    let object = IAccessible::from_raw(object);
    let (mut x, mut y, mut wide, mut tall) = (0, 0, 0, 0);
    // 0 is the object itself.
    object.accLocation(&mut x, &mut y, &mut wide, &mut tall, &VARIANT::from(0i32)).ok()?;
    (tall > 0).then_some(Caret { x, top: y, bottom: y + tall })
}

/// For programs that draw a caret of their own, such as the Notepad of Windows 11.
unsafe fn text_caret(automation: &IUIAutomation) -> Result<Option<Caret>> {
    let focus = automation.GetFocusedElement()?;
    let range = match focus.GetCurrentPatternAs::<IUIAutomationTextPattern2>(UIA_TextPattern2Id) {
        Ok(text) => text.GetCaretRange(&mut Default::default())?,
        Err(_) => {
            let chosen = focus.GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId)?.GetSelection()?;
            if chosen.Length()? < 1 {
                return Ok(None);
            }
            chosen.GetElement(0)?
        }
    };
    // The caret is between two letters and has no size, so the one before it is what counts.
    let before = range.Clone()?;
    before.MoveEndpointByRange(TextPatternRangeEndpoint_End, &range, TextPatternRangeEndpoint_Start)?;
    before.MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, -1)?;
    let after = range.Clone()?;
    after.ExpandToEnclosingUnit(TextUnit_Character)?;
    let at = |x, r: RECT| Caret { x, top: r.top, bottom: r.bottom };
    Ok(match last_box(automation, &before)? {
        Some(r) => Some(at(r.right, r)),
        None => last_box(automation, &after)?.map(|r| at(r.left, r)),
    })
}

unsafe fn last_box(automation: &IUIAutomation, range: &IUIAutomationTextRange) -> Result<Option<RECT>> {
    let array = range.GetBoundingRectangles()?;
    if array.is_null() {
        return Ok(None);
    }
    let mut boxes: *mut RECT = null_mut();
    let count = automation.SafeArrayToRectNativeArray(array, &mut boxes);
    let _ = SafeArrayDestroy(array);
    let count = count?;
    if boxes.is_null() {
        return Ok(None);
    }
    let last = slice::from_raw_parts(boxes, count.max(0) as usize).iter().rev().find(|r| r.bottom > r.top).copied();
    CoTaskMemFree(Some(boxes as *const c_void));
    Ok(last)
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};

    /// Tells where the caret of the program in front is: cargo test -- --ignored --nocapture caret
    #[test]
    #[ignore]
    fn shows_the_caret_in_front() {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let automation = CoCreateInstance::<_, IUIAutomation>(&CUIAutomation, None, CLSCTX_INPROC_SERVER).unwrap();
            // As the app itself is, or else the places would be scaled.
            let _ = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            let window = GetForegroundWindow();
            let mut frame = RECT::default();
            let _ = GetWindowRect(window, &mut frame);
            let start = Instant::now();
            let found = find(Some(&automation));
            println!("found {found:?} in {:?}, window {frame:?}", start.elapsed());
            println!("system {:?}, text {:?}", system_caret(window), text_caret(&automation));
        }
    }
}
