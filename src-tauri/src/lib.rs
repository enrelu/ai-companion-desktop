mod win32;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicIsize, AtomicU32, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager, PhysicalPosition,
};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_store::StoreExt;

static LAST_ACTIVE_HWND: AtomicIsize = AtomicIsize::new(0);
static LAST_CLIPBOARD_SEQ: AtomicU32 = AtomicU32::new(0);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ShortcutAction {
    OpenHud,
    OpenHub,
    QuickPaste(usize), // 1..=4
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutsConfig {
    pub open_hud: String,
    pub open_hud_alt: String,
    pub open_hub: String,
    pub quick_paste_1: String,
    pub quick_paste_2: String,
    pub quick_paste_3: String,
    pub quick_paste_4: String,
}

impl Default for ShortcutsConfig {
    fn default() -> Self {
        Self {
            open_hud: "Alt+T".to_string(),
            open_hud_alt: "Alt+V".to_string(),
            open_hub: "Alt+Shift+V".to_string(),
            quick_paste_1: "Alt+1".to_string(),
            quick_paste_2: "Alt+2".to_string(),
            quick_paste_3: "Alt+3".to_string(),
            quick_paste_4: "Alt+4".to_string(),
        }
    }
}

struct TrayHandles {
    open_hud: MenuItem<tauri::Wry>,
    open_hub: MenuItem<tauri::Wry>,
    presentation_toggle: MenuItem<tauri::Wry>,
}

struct AppState {
    shortcuts_map: Mutex<HashMap<Shortcut, ShortcutAction>>,
    suppressed_clipboard: Mutex<Option<(String, Instant)>>,
    tray_handles: Mutex<Option<TrayHandles>>,
}

impl AppState {
    fn new() -> Self {
        Self {
            shortcuts_map: Mutex::new(HashMap::new()),
            suppressed_clipboard: Mutex::new(None),
            tray_handles: Mutex::new(None),
        }
    }
}

fn suppress_clipboard_text(app: &tauri::AppHandle, text: &str) {
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        return;
    }
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut guard) = state.suppressed_clipboard.lock() {
            *guard = Some((trimmed, Instant::now()));
        }
    }
}

fn is_clipboard_suppressed(app: &tauri::AppHandle, trimmed_text: &str) -> bool {
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut guard) = state.suppressed_clipboard.lock() {
            if let Some((suppressed_text, ts)) = guard.as_ref() {
                if ts.elapsed() < Duration::from_secs(3) && suppressed_text == trimmed_text {
                    *guard = None;
                    return true;
                }
                if ts.elapsed() >= Duration::from_secs(3) {
                    *guard = None;
                }
            }
        }
    }
    false
}

fn is_presentation_mode(app: &tauri::AppHandle) -> bool {
    if let Ok(store) = app.store("settings.json") {
        if let Some(val) = store.get("presentationMode") {
            return val.as_bool().unwrap_or(false);
        }
    }
    false
}

fn parse_key_code(token: &str) -> Option<Code> {
    match token.to_ascii_lowercase().as_str() {
        "a" => Some(Code::KeyA),
        "b" => Some(Code::KeyB),
        "c" => Some(Code::KeyC),
        "d" => Some(Code::KeyD),
        "e" => Some(Code::KeyE),
        "f" => Some(Code::KeyF),
        "g" => Some(Code::KeyG),
        "h" => Some(Code::KeyH),
        "i" => Some(Code::KeyI),
        "j" => Some(Code::KeyJ),
        "k" => Some(Code::KeyK),
        "l" => Some(Code::KeyL),
        "m" => Some(Code::KeyM),
        "n" => Some(Code::KeyN),
        "o" => Some(Code::KeyO),
        "p" => Some(Code::KeyP),
        "q" => Some(Code::KeyQ),
        "r" => Some(Code::KeyR),
        "s" => Some(Code::KeyS),
        "t" => Some(Code::KeyT),
        "u" => Some(Code::KeyU),
        "v" => Some(Code::KeyV),
        "w" => Some(Code::KeyW),
        "x" => Some(Code::KeyX),
        "y" => Some(Code::KeyY),
        "z" => Some(Code::KeyZ),
        "0" => Some(Code::Digit0),
        "1" => Some(Code::Digit1),
        "2" => Some(Code::Digit2),
        "3" => Some(Code::Digit3),
        "4" => Some(Code::Digit4),
        "5" => Some(Code::Digit5),
        "6" => Some(Code::Digit6),
        "7" => Some(Code::Digit7),
        "8" => Some(Code::Digit8),
        "9" => Some(Code::Digit9),
        "f1" => Some(Code::F1),
        "f2" => Some(Code::F2),
        "f3" => Some(Code::F3),
        "f4" => Some(Code::F4),
        "f5" => Some(Code::F5),
        "f6" => Some(Code::F6),
        "f7" => Some(Code::F7),
        "f8" => Some(Code::F8),
        "f9" => Some(Code::F9),
        "f10" => Some(Code::F10),
        "f11" => Some(Code::F11),
        "f12" => Some(Code::F12),
        "space" | " " => Some(Code::Space),
        "enter" | "return" => Some(Code::Enter),
        "tab" => Some(Code::Tab),
        "backspace" => Some(Code::Backspace),
        "delete" | "del" => Some(Code::Delete),
        "insert" | "ins" => Some(Code::Insert),
        "home" => Some(Code::Home),
        "end" => Some(Code::End),
        "pageup" => Some(Code::PageUp),
        "pagedown" => Some(Code::PageDown),
        "up" | "arrowup" => Some(Code::ArrowUp),
        "down" | "arrowdown" => Some(Code::ArrowDown),
        "left" | "arrowleft" => Some(Code::ArrowLeft),
        "right" | "arrowright" => Some(Code::ArrowRight),
        "minus" | "-" => Some(Code::Minus),
        "equal" | "=" => Some(Code::Equal),
        "bracketleft" | "[" => Some(Code::BracketLeft),
        "bracketright" | "]" => Some(Code::BracketRight),
        "semicolon" | ";" => Some(Code::Semicolon),
        "quote" | "'" => Some(Code::Quote),
        "comma" | "," => Some(Code::Comma),
        "period" | "." => Some(Code::Period),
        "slash" | "/" => Some(Code::Slash),
        "backslash" | "\\" => Some(Code::Backslash),
        "backquote" | "`" => Some(Code::Backquote),
        "numpad0" => Some(Code::Numpad0),
        "numpad1" => Some(Code::Numpad1),
        "numpad2" => Some(Code::Numpad2),
        "numpad3" => Some(Code::Numpad3),
        "numpad4" => Some(Code::Numpad4),
        "numpad5" => Some(Code::Numpad5),
        "numpad6" => Some(Code::Numpad6),
        "numpad7" => Some(Code::Numpad7),
        "numpad8" => Some(Code::Numpad8),
        "numpad9" => Some(Code::Numpad9),
        _ => None,
    }
}

fn parse_shortcut(raw: &str) -> Result<Shortcut, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Atajo vacío".to_string());
    }

    let parts: Vec<&str> = trimmed.split('+').map(|s| s.trim()).filter(|s| !s.is_empty()).collect();
    if parts.len() < 2 {
        return Err(format!(
            "El atajo '{}' debe incluir al menos un modificador (Ctrl, Alt, Shift o Win) y una tecla.",
            raw
        ));
    }

    let mut mods = Modifiers::empty();
    let mut key_code: Option<Code> = None;

    for part in parts {
        match part.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => mods |= Modifiers::CONTROL,
            "alt" => mods |= Modifiers::ALT,
            "shift" => mods |= Modifiers::SHIFT,
            "win" | "super" | "meta" | "cmd" => mods |= Modifiers::SUPER,
            _ => {
                if key_code.is_some() {
                    return Err(format!("El atajo '{}' tiene más de una tecla principal.", raw));
                }
                key_code = parse_key_code(part);
                if key_code.is_none() {
                    return Err(format!("Tecla no reconocida en '{}': '{}'", raw, part));
                }
            }
        }
    }

    if mods.is_empty() {
        return Err(format!("El atajo '{}' necesita un modificador (Ctrl, Alt, Shift).", raw));
    }

    let code = key_code.ok_or_else(|| format!("Falta la tecla principal en '{}'.", raw))?;
    Ok(Shortcut::new(Some(mods), code))
}

fn build_shortcut_entries(cfg: &ShortcutsConfig) -> Result<Vec<(Shortcut, ShortcutAction, String)>, String> {
    let candidates = [
        (&cfg.open_hud, ShortcutAction::OpenHud, true),
        (&cfg.open_hud_alt, ShortcutAction::OpenHud, false),
        (&cfg.open_hub, ShortcutAction::OpenHub, true),
        (&cfg.quick_paste_1, ShortcutAction::QuickPaste(1), false),
        (&cfg.quick_paste_2, ShortcutAction::QuickPaste(2), false),
        (&cfg.quick_paste_3, ShortcutAction::QuickPaste(3), false),
        (&cfg.quick_paste_4, ShortcutAction::QuickPaste(4), false),
    ];

    let mut result = Vec::new();
    let mut seen: HashMap<Shortcut, String> = HashMap::new();

    for (raw, action, required) in candidates {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            if required {
                return Err("Los atajos principales de HUD y Hub no pueden quedar vacíos.".to_string());
            }
            continue;
        }
        let shortcut = parse_shortcut(trimmed)?;
        if let Some(prev) = seen.get(&shortcut) {
            return Err(format!("Atajo duplicado: '{}' coincide con '{}'.", trimmed, prev));
        }
        seen.insert(shortcut, trimmed.to_string());
        result.push((shortcut, action, trimmed.to_string()));
    }

    Ok(result)
}

fn apply_shortcuts_config(app: &tauri::AppHandle, cfg: &ShortcutsConfig) -> Result<(), String> {
    let entries = build_shortcut_entries(cfg)?;
    let global_shortcut = app.global_shortcut();

    let prev_entries: Vec<(Shortcut, ShortcutAction)> = app
        .try_state::<AppState>()
        .and_then(|s| s.shortcuts_map.lock().ok().map(|m| m.iter().map(|(k, v)| (*k, *v)).collect()))
        .unwrap_or_default();

    let _ = global_shortcut.unregister_all();

    let mut new_map = HashMap::new();
    for (shortcut, action, label) in entries {
        if let Err(err) = global_shortcut.register(shortcut) {
            // Rollback a los atajos anteriores que funcionaban
            let _ = global_shortcut.unregister_all();
            for (old_s, _) in &prev_entries {
                let _ = global_shortcut.register(*old_s);
            }
            return Err(format!(
                "Windows o otra aplicación ya está usando '{}': {}",
                label, err
            ));
        }
        new_map.insert(shortcut, action);
    }

    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut guard) = state.shortcuts_map.lock() {
            *guard = new_map;
        }
    }

    refresh_tray_labels(app, cfg);
    Ok(())
}

fn load_shortcuts_from_store(app: &tauri::AppHandle) -> ShortcutsConfig {
    if let Ok(store) = app.store("settings.json") {
        if let Some(val) = store.get("shortcuts") {
            if let Ok(cfg) = serde_json::from_value::<ShortcutsConfig>(val) {
                return cfg;
            }
        }
    }
    ShortcutsConfig::default()
}

fn refresh_tray_labels(app: &tauri::AppHandle, cfg: &ShortcutsConfig) {
    let pres = is_presentation_mode(app);
    let hud_hint = if cfg.open_hud_alt.trim().is_empty() {
        cfg.open_hud.clone()
    } else {
        format!("{} / {}", cfg.open_hud, cfg.open_hud_alt)
    };
    let hub_hint = cfg.open_hub.clone();

    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(guard) = state.tray_handles.lock() {
            if let Some(handles) = guard.as_ref() {
                let _ = handles.open_hud.set_text(format!("Asistente Flotante ({})", hud_hint));
                let _ = handles.open_hub.set_text(format!("Historial y Ajustes ({})", hub_hint));
                let _ = handles.presentation_toggle.set_text(if pres {
                    "Modo Presentación: ACTIVO (Reanudar)"
                } else {
                    "Modo Presentación (Pausar ventanas)"
                });
            }
        }
    }
}

// Comando: Actualizar atajos globales dinámicamente desde Ajustes
#[tauri::command]
fn update_shortcuts(app: tauri::AppHandle, shortcuts: ShortcutsConfig) -> Result<(), String> {
    apply_shortcuts_config(&app, &shortcuts)?;
    if let Ok(store) = app.store("settings.json") {
        store.set("shortcuts", serde_json::to_value(&shortcuts).map_err(|e| e.to_string())?);
        let _ = store.save();
    }
    let _ = app.emit("shortcuts-changed", &shortcuts);
    Ok(())
}

// Comando: Refrescar etiqueta de modo presentación en Tray
#[tauri::command]
fn sync_tray_state(app: tauri::AppHandle) {
    let cfg = load_shortcuts_from_store(&app);
    refresh_tray_labels(&app, &cfg);
}

// Comando: Ocultar ventana flotante (HUD)
#[tauri::command]
fn hide_hud(app: tauri::AppHandle) {
    if let Some(hud) = app.get_webview_window("hud") {
        let _ = hud.hide();
    }
}

// Comando: Ocultar ventana principal (Hub)
#[tauri::command]
fn hide_hub(app: tauri::AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.hide();
    }
}

// Comando: Copiar texto al portapapeles
#[tauri::command]
fn copy_to_clipboard(
    app: tauri::AppHandle,
    text: String,
    suppress_history: Option<bool>,
) -> Result<(), String> {
    if suppress_history.unwrap_or(false) {
        suppress_clipboard_text(&app, &text);
    }
    app.clipboard().write_text(text).map_err(|e| e.to_string())
}

// Comando: Auto-reemplazar texto en la aplicación activa desde el HUD
#[tauri::command]
fn replace_text_in_active_app(app: tauri::AppHandle, text: String) -> Result<(), String> {
    if let Some(hud) = app.get_webview_window("hud") {
        let _ = hud.hide();
    }

    suppress_clipboard_text(&app, &text);
    app.clipboard()
        .write_text(text)
        .map_err(|e| e.to_string())?;

    let target_hwnd = LAST_ACTIVE_HWND.load(Ordering::SeqCst);
    if target_hwnd != 0 {
        win32::restore_active_window(target_hwnd);
    }

    thread::spawn(move || {
        thread::sleep(Duration::from_millis(60));
        win32::trigger_ctrl_v();
    });

    Ok(())
}

// Comando: Pegar un elemento del Hub directamente en la ventana anterior
#[tauri::command]
fn paste_from_hub(app: tauri::AppHandle, text: String) -> Result<(), String> {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.hide();
    }

    suppress_clipboard_text(&app, &text);
    app.clipboard()
        .write_text(text)
        .map_err(|e| e.to_string())?;

    let target_hwnd = LAST_ACTIVE_HWND.load(Ordering::SeqCst);
    if target_hwnd != 0 {
        win32::restore_active_window(target_hwnd);
    }

    thread::spawn(move || {
        thread::sleep(Duration::from_millis(75));
        win32::trigger_ctrl_v();
    });

    Ok(())
}

// Comando: Enviar un texto desde el Historial al HUD flotante de IA
#[tauri::command]
fn open_hud_with_text(app: tauri::AppHandle, text: String) -> Result<(), String> {
    if let Some(hud_window) = app.get_webview_window("hud") {
        let (mouse_x, mouse_y) = win32::get_mouse_position();
        let scale_factor = hud_window.scale_factor().unwrap_or(1.0);
        let (win_w, win_h) = if let Ok(size) = hud_window.outer_size() {
            if size.width > 0 && size.height > 0 {
                (size.width as i32, size.height as i32)
            } else {
                ((590.0 * scale_factor) as i32, (380.0 * scale_factor) as i32)
            }
        } else {
            ((590.0 * scale_factor) as i32, (380.0 * scale_factor) as i32)
        };

        let (target_x, target_y) = win32::calculate_hud_position(mouse_x, mouse_y, win_w, win_h);
        let _ = hud_window.set_position(PhysicalPosition::new(target_x, target_y));
        let _ = hud_window.unminimize();
        let _ = hud_window.show();
        let _ = hud_window.set_focus();

        let _ = hud_window.emit(
            "trigger-hud",
            serde_json::json!({
                "text": text
            }),
        );
    }
    Ok(())
}

// Comando: Obtener coordenadas del ratón
#[tauri::command]
fn get_cursor_pos() -> (i32, i32) {
    win32::get_mouse_position()
}

// Pegado rápido con Alt+1..4 (por defecto: 4 últimos del historial; opcionalmente: favoritos)
fn quick_paste_slot(app: &tauri::AppHandle, slot: usize) {
    let app_handle = app.clone();
    thread::spawn(move || {
        let Ok(store) = app_handle.store("settings.json") else {
            return;
        };

        let mode = store
            .get("quickPasteMode")
            .and_then(|v| v.as_str().map(|s| s.to_string()))
            .unwrap_or_else(|| "recent".to_string());

        let Some(history_val) = store.get("history") else {
            return;
        };
        let Some(arr) = history_val.as_array() else {
            return;
        };

        let target_text: Option<String> = if mode == "favorites" {
            arr.iter()
                .filter(|item| item.get("pinned").and_then(|p| p.as_bool()).unwrap_or(false))
                .nth(slot.saturating_sub(1))
                .and_then(|item| item.get("text").and_then(|t| t.as_str()).map(|s| s.to_string()))
        } else {
            arr.get(slot.saturating_sub(1))
                .and_then(|item| item.get("text").and_then(|t| t.as_str()).map(|s| s.to_string()))
        };

        let Some(text_to_paste) = target_text else {
            return;
        };

        if text_to_paste.trim().is_empty() {
            return;
        }

        let active_hwnd = win32::get_active_window();
        suppress_clipboard_text(&app_handle, &text_to_paste);
        let _ = app_handle.clipboard().write_text(text_to_paste);
        thread::sleep(Duration::from_millis(35));

        if active_hwnd != 0 {
            win32::restore_active_window(active_hwnd);
        }
        thread::sleep(Duration::from_millis(30));
        win32::trigger_ctrl_v();
    });
}

// Rutina para mostrar la ventana HUD en la posición del ratón con el texto seleccionado
fn trigger_hud_flow(app: &tauri::AppHandle) {
    let app_handle = app.clone();

    thread::spawn(move || {
        let active_hwnd = win32::get_active_window();
        LAST_ACTIVE_HWND.store(active_hwnd, Ordering::SeqCst);

        let initial_seq = win32::get_clipboard_sequence();
        win32::trigger_ctrl_c();

        let mut new_copy_detected = false;
        for _ in 0..12 {
            thread::sleep(Duration::from_millis(20));
            if win32::get_clipboard_sequence() != initial_seq {
                new_copy_detected = true;
                break;
            }
        }

        let captured_text = if new_copy_detected {
            app_handle.clipboard().read_text().unwrap_or_default()
        } else {
            String::new()
        };

        let (mouse_x, mouse_y) = win32::get_mouse_position();

        if let Some(hud_window) = app_handle.get_webview_window("hud") {
            let scale_factor = hud_window.scale_factor().unwrap_or(1.0);
            let (win_w, win_h) = if let Ok(size) = hud_window.outer_size() {
                if size.width > 0 && size.height > 0 {
                    (size.width as i32, size.height as i32)
                } else {
                    ((590.0 * scale_factor) as i32, (380.0 * scale_factor) as i32)
                }
            } else {
                ((590.0 * scale_factor) as i32, (380.0 * scale_factor) as i32)
            };

            let (target_x, target_y) =
                win32::calculate_hud_position(mouse_x, mouse_y, win_w, win_h);

            let _ = hud_window.set_position(PhysicalPosition::new(target_x, target_y));
            let _ = hud_window.unminimize();
            let _ = hud_window.show();
            let _ = hud_window.set_focus();

            let _ = hud_window.emit(
                "trigger-hud",
                serde_json::json!({
                    "text": captured_text
                }),
            );
        }
    });
}

// Rutina para alternar la visibilidad de la ventana principal (Hub)
fn toggle_hub_window(app: &tauri::AppHandle) {
    if let Some(main_window) = app.get_webview_window("main") {
        if main_window.is_visible().unwrap_or(false) && !main_window.is_minimized().unwrap_or(false)
        {
            let _ = main_window.hide();
        } else {
            let active_hwnd = win32::get_active_window();
            if active_hwnd != 0 {
                LAST_ACTIVE_HWND.store(active_hwnd, Ordering::SeqCst);
            }
            let _ = main_window.unminimize();
            let _ = main_window.show();
            let _ = main_window.set_focus();
            let _ = main_window.emit("hub-shown", ());
        }
    } else {
        let active_hwnd = win32::get_active_window();
        if active_hwnd != 0 {
            LAST_ACTIVE_HWND.store(active_hwnd, Ordering::SeqCst);
        }
        let _ = tauri::WebviewWindowBuilder::new(
            app,
            "main",
            tauri::WebviewUrl::App("index.html".into()),
        )
        .title("AI Companion - Hub")
        .inner_size(700.0, 640.0)
        .center()
        .build();
    }
}

fn toggle_presentation_from_tray(app: &tauri::AppHandle) {
    let next = !is_presentation_mode(app);
    if let Ok(store) = app.store("settings.json") {
        store.set("presentationMode", serde_json::json!(next));
        let _ = store.save();
    }
    let cfg = load_shortcuts_from_store(app);
    refresh_tray_labels(app, &cfg);
    let _ = app.emit("presentation-mode-changed", serde_json::json!({ "enabled": next }));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::new())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        let action = app
                            .try_state::<AppState>()
                            .and_then(|s| s.shortcuts_map.lock().ok().and_then(|m| m.get(shortcut).copied()));

                        let Some(action) = action else {
                            return;
                        };

                        if is_presentation_mode(app) {
                            return;
                        }

                        match action {
                            ShortcutAction::OpenHud => {
                                trigger_hud_flow(app);
                            }
                            ShortcutAction::OpenHub => {
                                toggle_hub_window(app);
                            }
                            ShortcutAction::QuickPaste(slot) => {
                                quick_paste_slot(app, slot);
                            }
                        }
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            hide_hud,
            hide_hub,
            copy_to_clipboard,
            replace_text_in_active_app,
            paste_from_hub,
            open_hud_with_text,
            get_cursor_pos,
            update_shortcuts,
            sync_tray_state
        ])
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                let _ = window.hide();
                api.prevent_close();
            }
            tauri::WindowEvent::Focused(false) => {
                if window.label() == "hud" {
                    let _ = window.hide();
                }
            }
            _ => {}
        })
        .setup(move |app| {
            let shortcuts_cfg = load_shortcuts_from_store(app.handle());

            // 1. Configurar System Tray
            let open_hud_i = MenuItem::with_id(
                app,
                "open_hud",
                "Asistente Flotante",
                true,
                None::<&str>,
            )?;
            let open_hub_i = MenuItem::with_id(
                app,
                "open_hub",
                "Historial y Ajustes",
                true,
                None::<&str>,
            )?;
            let presentation_i = MenuItem::with_id(
                app,
                "toggle_presentation",
                "Modo Presentación (Pausar ventanas)",
                true,
                None::<&str>,
            )?;
            let quit_i = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;

            let menu = Menu::with_items(app, &[&open_hud_i, &open_hub_i, &presentation_i, &quit_i])?;

            if let Some(state) = app.try_state::<AppState>() {
                if let Ok(mut guard) = state.tray_handles.lock() {
                    *guard = Some(TrayHandles {
                        open_hud: open_hud_i.clone(),
                        open_hub: open_hub_i.clone(),
                        presentation_toggle: presentation_i.clone(),
                    });
                }
            }

            let mut tray_builder = TrayIconBuilder::new();
            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open_hud" => {
                        trigger_hud_flow(app);
                    }
                    "open_hub" => {
                        toggle_hub_window(app);
                    }
                    "toggle_presentation" => {
                        toggle_presentation_from_tray(app);
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;

            // 2. Registrar atajos globales desde configuración (fallback a defaults si falla alguno)
            if apply_shortcuts_config(app.handle(), &shortcuts_cfg).is_err() {
                let _ = apply_shortcuts_config(app.handle(), &ShortcutsConfig::default());
            }

            // 3. Monitor ligero en segundo plano usando GetClipboardSequenceNumber
            let app_for_clip = app.handle().clone();
            LAST_CLIPBOARD_SEQ.store(win32::get_clipboard_sequence(), Ordering::SeqCst);

            thread::spawn(move || {
                let mut last_text = String::new();
                loop {
                    thread::sleep(Duration::from_millis(350));

                    let seq = win32::get_clipboard_sequence();
                    let prev_seq = LAST_CLIPBOARD_SEQ.load(Ordering::SeqCst);
                    if seq == prev_seq {
                        continue;
                    }
                    LAST_CLIPBOARD_SEQ.store(seq, Ordering::SeqCst);

                    if is_presentation_mode(&app_for_clip) {
                        continue;
                    }

                    if let Ok(current) = app_for_clip.clipboard().read_text() {
                        let trimmed = current.trim().to_string();
                        if !trimmed.is_empty() && trimmed.len() <= 50_000 {
                            if is_clipboard_suppressed(&app_for_clip, &trimmed) {
                                last_text = trimmed;
                                continue;
                            }
                            if trimmed != last_text {
                                last_text = trimmed.clone();
                                let _ = app_for_clip.emit(
                                    "clipboard-changed",
                                    serde_json::json!({
                                        "text": trimmed
                                    }),
                                );
                            }
                        }
                    }
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
