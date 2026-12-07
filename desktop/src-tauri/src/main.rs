// Thin shell: loads the hosted app (via the bundled start/offline page). No business logic, no IPC exposed to
// web content; the only injected script auto-submits the Cloudflare sign-in PIN (user request 2026-12-07). Window controls (on-top, opacity, show/hide) live only in the tray menu and global hotkeys.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{fs, path::PathBuf, sync::Mutex};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WebviewWindow, WebviewWindowBuilder, Wry,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_window_state::StateFlags;

const WINDOW: &str = "overlay";
const START_URL: &str = "http://tauri.localhost/index.html"; // bundled start/offline page (Windows custom protocol)
const PIN_AUTOSUBMIT: &str = include_str!("pin-autosubmit.js"); // only acts on *.cloudflareaccess.com
const OPACITY_STEPS: [u8; 4] = [100, 85, 70, 55];
const HOTKEYS: [(Code, &str); 3] = [(Code::KeyT, "toggle"), (Code::KeyP, "top"), (Code::KeyO, "opacity")];

#[derive(Clone, Copy, Debug, PartialEq)]
struct Prefs {
    on_top: bool,
    opacity: u8,
}

impl Default for Prefs {
    fn default() -> Self {
        Prefs { on_top: true, opacity: 100 }
    }
}

fn next_opacity(current: u8) -> u8 {
    let i = OPACITY_STEPS.iter().position(|&o| o == current).unwrap_or(OPACITY_STEPS.len() - 1);
    OPACITY_STEPS[(i + 1) % OPACITY_STEPS.len()]
}

/// `on_top=1\nopacity=85`; anything unreadable falls back to the defaults.
fn parse_prefs(s: &str) -> Prefs {
    let mut p = Prefs::default();
    for line in s.lines() {
        match line.trim().split_once('=') {
            Some(("on_top", v)) => p.on_top = v != "0",
            Some(("opacity", v)) => {
                if let Ok(o) = v.parse::<u8>() {
                    if OPACITY_STEPS.contains(&o) {
                        p.opacity = o;
                    }
                }
            }
            _ => {}
        }
    }
    p
}

fn format_prefs(p: Prefs) -> String {
    format!("on_top={}\nopacity={}\n", p.on_top as u8, p.opacity)
}

fn opacity_label(o: u8) -> String {
    format!("Opacity {o}%   (Ctrl+Alt+O)")
}

struct Shell {
    prefs: Mutex<Prefs>,
    prefs_path: PathBuf,
    top_item: CheckMenuItem<Wry>,
    opacity_item: MenuItem<Wry>,
}

#[cfg(windows)]
fn set_opacity(win: &WebviewWindow, percent: u8) {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetLayeredWindowAttributes, SetWindowLongPtrW, GWL_EXSTYLE, LWA_ALPHA, WS_EX_LAYERED,
    };
    let Ok(hwnd) = win.hwnd() else { return };
    let h = hwnd.0 as HWND;
    // SAFETY: h is this process's live top-level window handle, obtained from Tauri on the main thread.
    unsafe {
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
        if percent >= 100 {
            // Fully opaque: drop the layered style entirely (WebView2 renders exactly as without opacity support).
            SetWindowLongPtrW(h, GWL_EXSTYLE, ex & !(WS_EX_LAYERED as isize));
        } else {
            SetWindowLongPtrW(h, GWL_EXSTYLE, ex | WS_EX_LAYERED as isize);
            SetLayeredWindowAttributes(h, 0, (percent as u32 * 255 / 100) as u8, LWA_ALPHA);
        }
    }
}

#[cfg(not(windows))]
fn set_opacity(_: &WebviewWindow, _: u8) {}

fn apply(win: &WebviewWindow, p: Prefs) {
    let _ = win.set_always_on_top(p.on_top);
    set_opacity(win, p.opacity);
}

/// One entry point for tray clicks and hotkeys.
fn act(app: &AppHandle, action: &str) {
    let Some(win) = app.get_webview_window(WINDOW) else { return };
    match action {
        "toggle" => {
            if win.is_visible().unwrap_or(true) {
                let _ = win.hide();
            } else {
                let _ = win.show();
                let _ = win.set_focus();
            }
        }
        "reload" => {
            if let Ok(url) = START_URL.parse() {
                let _ = win.navigate(url);
            }
        }
        "quit" => app.exit(0),
        "top" | "opacity" => {
            let shell = app.state::<Shell>();
            let mut p = shell.prefs.lock().unwrap();
            if action == "top" {
                p.on_top = !p.on_top;
            } else {
                p.opacity = next_opacity(p.opacity);
            }
            apply(&win, *p);
            let _ = shell.top_item.set_checked(p.on_top);
            let _ = shell.opacity_item.set_text(opacity_label(p.opacity));
            let _ = fs::write(&shell.prefs_path, format_prefs(*p));
        }
        _ => {}
    }
}

fn main() {
    tauri::Builder::default()
        // Must be first: a second launch just brings the existing overlay forward.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window(WINDOW) {
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::POSITION | StateFlags::SIZE)
                .build(),
        )
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if let Some((_, action)) =
                        HOTKEYS.iter().find(|(code, _)| shortcut.matches(Modifiers::CONTROL | Modifiers::ALT, *code))
                    {
                        act(app, action);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            fs::create_dir_all(&dir)?;
            let prefs_path = dir.join("prefs.txt");
            let prefs = fs::read_to_string(&prefs_path).map(|s| parse_prefs(&s)).unwrap_or_default();

            let toggle = MenuItem::with_id(app, "toggle", "Show / hide   (Ctrl+Alt+T)", true, None::<&str>)?;
            let top = CheckMenuItem::with_id(app, "top", "Always on top   (Ctrl+Alt+P)", true, prefs.on_top, None::<&str>)?;
            let opacity = MenuItem::with_id(app, "opacity", opacity_label(prefs.opacity), true, None::<&str>)?;
            let reload = MenuItem::with_id(app, "reload", "Reload", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit TradeGate", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let menu = Menu::with_items(app, &[&toggle, &top, &opacity, &sep, &reload, &quit])?;

            let mut tray = TrayIconBuilder::with_id("main")
                .tooltip("TradeGate")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| act(app, e.id.as_ref()))
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        act(tray.app_handle(), "toggle");
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            // Window is built here (config has create=false) so the sign-in PIN helper can be attached.
            WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?
                .initialization_script(PIN_AUTOSUBMIT)
                .build()?;

            app.manage(Shell { prefs: Mutex::new(prefs), prefs_path, top_item: top, opacity_item: opacity });
            if let Some(win) = app.get_webview_window(WINDOW) {
                apply(&win, prefs);
            }
            // A hotkey taken by another program must not stop the app; the tray still does everything.
            for (code, _) in HOTKEYS {
                let _ = app.global_shortcut().register(Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), code));
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running TradeGate");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opacity_cycles_100_85_70_55_then_back() {
        assert_eq!(next_opacity(100), 85);
        assert_eq!(next_opacity(85), 70);
        assert_eq!(next_opacity(70), 55);
        assert_eq!(next_opacity(55), 100);
    }

    #[test]
    fn unknown_opacity_restarts_the_cycle_at_100() {
        assert_eq!(next_opacity(42), 100);
    }

    #[test]
    fn prefs_round_trip() {
        let p = Prefs { on_top: false, opacity: 70 };
        assert_eq!(parse_prefs(&format_prefs(p)), p);
    }

    #[test]
    fn corrupt_or_empty_prefs_fall_back_to_defaults() {
        assert_eq!(parse_prefs(""), Prefs::default());
        assert_eq!(parse_prefs("garbage\nopacity=7\non_top"), Prefs::default());
        assert_eq!(parse_prefs("opacity=300"), Prefs::default());
    }
}
