// Rust 核心逻辑都放在 lib.rs，main.rs 只负责调用。
// 这样做的好处：以后想写自动化测试，可以直接测试 lib.rs 里的函数。

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Listener, Manager, WindowEvent,
};
use tauri_plugin_global_shortcut::{ShortcutState};

/// 默认全局快捷键：Ctrl/Cmd + Shift + P
///
/// 字符串写法很讲究：必须用完整的 `CommandOrControl`。
/// 这是 Tauri 的「加速键」语法，Windows/Linux 映射成 Ctrl，macOS 映射成 Command。
/// 写成 `CmdOrCtrl` 这种缩写插件不认，解析时会直接报错。
pub const HOTKEY: &str = "CommandOrControl+Shift+P";

/// 显示并聚焦主窗口；如果当前已可见，则隐藏它（一键呼出 / 收起）
pub fn toggle_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        if win.is_visible().unwrap_or(false) {
            let _ = win.hide();
        } else {
            let _ = win.show();
            let _ = win.set_focus();
        }
    }
}

fn show_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // ---------- 插件 ----------
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                // with_shortcut 接受「字符串加速键」，返回的是 Result：
                // 万一字符串写错（键名不存在等），这里会立刻报错告诉你原因。
                .with_shortcut(HOTKEY)
                .expect("快捷键字符串非法")
                .with_handler(|app, _shortcut, event| {
                    // 只在"按下"那一瞬间触发，避免松开时又切换一次
                    if event.state() == ShortcutState::Pressed {
                        toggle_window(app);
                    }
                })
                .build(),
        )
        // ---------- 初始化：系统托盘 ----------
        .setup(|app| {
            // 前端点「退出 PromptFloat」会发一个 pf:quit 事件过来。
            // 为什么要绕这一步？因为窗口点 × 现在只隐藏（不退出程序），
            // 真正的退出必须由这里显式调用 exit。
            {
                // 注意：listen 的回调只收到一个 Event 参数，
                // 想调用 app.exit 得先把 AppHandle 克隆一份进来。
                let handle = app.handle().clone();
                let handle_for_exit = handle.clone();
                handle.listen("pf:quit", move |_event| handle_for_exit.exit(0));
            }

            let show_i = MenuItem::with_id(app, "show", "显示窗口", true, None::<&str>)?;
            let settings_i = MenuItem::with_id(app, "settings", "设置", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &settings_i, &quit_i])?;

            let _tray = TrayIconBuilder::with_id("main-tray")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("PromptFloat · Ctrl/Cmd+Shift+P")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().0.as_str() {
                    "show" => show_window(app),
                    "settings" => {
                        show_window(app);
                        // 通知前端打开设置面板
                        let _ = app.emit("open-settings", ());
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    // 左键单击托盘图标 = 呼出 / 收起
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        toggle_window(tray.app_handle());
                    }
                })
                .build(app)?;

            Ok(())
        })
        // ---------- 窗口事件 ----------
        // 说明：失焦自动隐藏在「前端」实现（desktop/src/App.jsx 的 onFocusChanged）。
        // 为什么不放这里？因为放在 Rust 端是无条件隐藏，
        // 用户一点「设置」面板，窗口就跟着消失了，面板根本没法用。
        // 前端那份实现知道"设置面板开着就先别隐藏"，所以更合适。
        //
        // 这里只处理一件事：关掉窗口（点 ×）时不要退出整个程序，
        // 而是隐藏到托盘，这样快捷键还能再呼出来。
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("PromptFloat 启动失败");
}
