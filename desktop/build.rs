//! Copies the web build from the repo root into `dist/`, which Tauri embeds.
//!
//! There is no file list to maintain: starting at index.html, it takes every
//! repo file whose path is named by a file it already took. Promo pages and
//! the like stay out because the game never names them.

use std::{collections::BTreeSet, fs, path::Path};

/// Never bundled, even when named: the PWA parts mean nothing inside the exe,
/// and a service worker could keep serving an old build.
const SKIP: [&str; 3] = ["sw.js", "manifest.json", "decks.html"];
const SKIP_DIRS: [&str; 5] = [".git", ".github", "desktop", "promo", "itch"];
/// The game is broken without these, so a build that misses one must fail.
const REQUIRED: [&str; 5] = ["index.html", "thorn.wasm", "gl.js", "audio.js", "bridge.js"];

fn list(root: &Path, dir: &str, out: &mut Vec<String>) {
    for entry in fs::read_dir(root.join(dir)).unwrap() {
        let entry = entry.unwrap();
        let path = format!("{dir}{}", entry.file_name().to_string_lossy());
        if !entry.file_type().unwrap().is_dir() {
            out.push(path);
        } else if !SKIP_DIRS.contains(&path.as_str()) {
            list(root, &format!("{path}/"), out);
        }
    }
}

fn main() {
    let root = Path::new("..");
    let dist = Path::new("dist");
    let mut files = Vec::new();
    list(root, "", &mut files);
    files.retain(|f| !SKIP.contains(&f.as_str()));

    let mut taken = BTreeSet::from(["index.html".to_string()]);
    let mut queue = vec!["index.html".to_string()];
    while let Some(name) = queue.pop() {
        if ![".html", ".js", ".css"]
            .iter()
            .any(|ext| name.ends_with(ext))
        {
            continue;
        }
        let text = fs::read_to_string(root.join(&name)).unwrap();
        for file in &files {
            if text.contains(file.as_str()) && taken.insert(file.clone()) {
                queue.push(file.clone());
            }
        }
    }
    for name in REQUIRED {
        assert!(taken.contains(name), "{name} is missing from the web build");
    }

    let _ = fs::remove_dir_all(dist);
    for name in &taken {
        let to = dist.join(name);
        fs::create_dir_all(to.parent().unwrap()).unwrap();
        fs::copy(root.join(name), to).unwrap();
        println!("cargo:rerun-if-changed=../{name}");
    }

    tauri_build::build();
}
