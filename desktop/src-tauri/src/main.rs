// Windows / macOS 的应用入口。
// 真正的逻辑在 lib.rs 的 run() 里，这里只做一行调用。

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    promptfloat_lib::run();
}
