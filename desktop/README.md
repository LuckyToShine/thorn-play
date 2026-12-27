# THORN for Windows

One portable `THORN.exe`. The game is inside it. No install, no network.

- **Get it:** repo page, Actions, *Build Windows app*, latest run, `THORN-Windows`.
- **Needs:** Windows 10 or 11 with the WebView2 runtime. Windows 11 has it.
- **Saves:** `%LOCALAPPDATA%\je.qd.thorn`. They survive a new exe. They are separate from the browser's.
- **First start:** the exe is not signed, so Windows may warn about it.

## Build

Rust is the only tool needed on Windows (MSVC toolchain):

    cd desktop
    cargo build --release

The result is `target/release/THORN.exe`. `build.rs` copies the web build from
the repo root, so nothing is duplicated here.

Do not change `identifier` in `tauri.conf.json`: it names the save folder.
