//! All file access. The web side can only reach the vault that's open, by paths relative to it, and files the user
//! picks in a dialog opened from here. It never supplies a path outside the vault itself.
//!
//! Each command names the vault it means (`root`), so a late save from one vault can't land in another. Several
//! folders can be open at once; today that only happens while switching vaults.

mod access;
pub mod dialogs;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::{Duration, UNIX_EPOCH};

use notify::{RecursiveMode, Watcher};
use percent_encoding::percent_decode_str;
use serde::Serialize;
use tauri::ipc::{Channel, InvokeBody, Request, Response};
use tauri::{AppHandle, State};

pub use access::{Access, Moved};
use access::{make_parent, text};

type Res<T> = Result<T, String>;

/// Folders never walked when listing the vault, unless asked for by name.
const SKIP_DIRS: &[&str] = &[".git", ".manyapply/trash", ".manyapply/imports", "node_modules"];

// ---- Commands. `async` keeps file work off the main thread.

/// The vault to open at launch, if one is remembered. `last` is the one the web side remembers, which only matters the
/// first time after updating.
#[tauri::command(async)]
pub fn vault_last(access: State<'_, Access>, last: Option<String>) -> Res<Option<String>> {
    access.last(last.as_deref())
}

#[tauri::command(async)]
pub fn vault_open(access: State<'_, Access>, root: String) -> Res<()> {
    let _still = access.hold_still();
    access.open(&root)
}

#[tauri::command(async)]
pub fn vault_keep_only(access: State<'_, Access>, root: Option<String>) -> Res<()> {
    let _still = access.hold_still();
    access.keep_only(root.as_deref())
}

#[tauri::command(async)]
pub fn vault_forget(access: State<'_, Access>) -> Res<()> {
    let _still = access.hold_still();
    access.forget_all()
}

/// Move the vault to the folder picked with `vault_pick_move`.
#[tauri::command(async)]
pub fn vault_move(access: State<'_, Access>, root: String) -> Res<Moved> {
    access.move_vault(&root)
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    path: String,
    is_dir: bool,
    mtime: u64,
}

/// Everything under a folder. Links are listed but not followed.
#[tauri::command(async)]
pub fn vault_list(access: State<'_, Access>, root: String, dir: String) -> Res<Vec<Entry>> {
    let _still = access.hold_still();
    list(&access.resolve(&root, &dir)?, &dir)
}

fn list(at: &Path, dir: &str) -> Res<Vec<Entry>> {
    let mut out = vec![];
    let mut todo = vec![(at.to_path_buf(), dir.to_string())];
    while let Some((at, rel)) = todo.pop() {
        // A folder that isn't there, or can't be read, is listed as empty.
        for e in fs::read_dir(at).into_iter().flatten().flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let path = if rel.is_empty() { name } else { format!("{rel}/{name}") };
            let Ok(kind) = e.file_type() else { continue };
            if kind.is_dir() {
                if SKIP_DIRS.contains(&path.as_str()) && !dir.starts_with(&path) {
                    continue;
                }
                todo.push((e.path(), path.clone()));
            }
            // Only text files need a modified time (it drives "no edits in N days").
            let lower = path.to_lowercase();
            let dated = kind.is_file() && (lower.ends_with(".md") || lower.ends_with(".csv"));
            let modified = dated.then(|| e.metadata().ok()?.modified().ok()?.duration_since(UNIX_EPOCH).ok()).flatten();
            out.push(Entry { path, is_dir: kind.is_dir(), mtime: modified.map_or(0, |d| d.as_millis() as u64) });
        }
    }
    Ok(out)
}

#[tauri::command(async)]
pub fn vault_read(access: State<'_, Access>, root: String, path: String) -> Res<Response> {
    let _still = access.hold_still();
    fs::read(access.resolve(&root, &path)?).map(Response::new).map_err(text)
}

#[tauri::command(async)]
pub fn vault_exists(access: State<'_, Access>, root: String, path: String) -> Res<bool> {
    let _still = access.hold_still();
    Ok(access.resolve(&root, &path)?.exists())
}

#[tauri::command(async)]
pub fn vault_mkdir(access: State<'_, Access>, root: String, path: String) -> Res<()> {
    let _still = access.hold_still();
    fs::create_dir_all(access.resolve(&root, &path)?).map_err(text)
}

#[tauri::command(async)]
pub fn vault_rename(access: State<'_, Access>, root: String, from: String, to: String) -> Res<()> {
    let _still = access.hold_still();
    let (from, to) = (access.resolve_entry(&root, &from)?, access.resolve_entry(&root, &to)?);
    make_parent(&to)?;
    fs::rename(from, to).map_err(text)
}

#[tauri::command(async)]
pub fn vault_remove(access: State<'_, Access>, root: String, path: String) -> Res<()> {
    let _still = access.hold_still();
    let p = access.resolve_entry(&root, &path)?;
    let is_dir = fs::symlink_metadata(&p).map_err(text)?.is_dir();
    if is_dir { fs::remove_dir_all(p) } else { fs::remove_file(p) }.map_err(text)
}

fn header(request: &Request<'_>, name: &str) -> Res<String> {
    let value = request.headers().get(name).ok_or_else(|| format!("Missing {name}"))?;
    Ok(percent_decode_str(value.to_str().map_err(text)?).decode_utf8().map_err(text)?.into_owned())
}

fn body<'a>(request: &'a Request<'_>) -> Res<std::borrow::Cow<'a, [u8]>> {
    match request.body() {
        InvokeBody::Raw(b) => Ok(b.into()),
        // What Tauri sends when its faster route isn't available.
        InvokeBody::Json(v) => serde_json::from_value::<Vec<u8>>(v.clone()).map(Into::into).map_err(text),
    }
}

/// The contents are the request body; `root` and `path` are headers, percent-encoded.
#[tauri::command(async)]
pub fn vault_write(access: State<'_, Access>, request: Request<'_>) -> Res<()> {
    let _still = access.hold_still();
    let p = access.resolve(&header(&request, "root")?, &header(&request, "path")?)?;
    let bytes = body(&request)?;
    make_parent(&p)?;
    fs::write(p, bytes).map_err(text)
}

/// File types a work sample or document can be. Anything else (apps, scripts, installers) is refused, so a file
/// dropped into the vault by someone else can't be launched from inside Many Apply.
const OPENABLE: &[&str] = &[
    "jpg", "jpeg", "png", "gif", "webp", "avif", "heic", "tif", "tiff", "bmp", "svg",
    "mp4", "mov", "m4v", "webm", "mkv", "avi",
    "mp3", "wav", "m4a", "aac", "flac", "ogg", "oga", "aif", "aiff",
    "pdf", "doc", "docx", "pages", "txt", "rtf", "odt", "key", "ppt", "pptx",
    "xls", "xlsx", "csv", "numbers",
];

fn openable(p: &Path) -> bool {
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase();
    OPENABLE.contains(&ext.as_str())
}

/// Open a vault file in the computer's default app.
#[tauri::command(async)]
pub fn open_file(app: AppHandle, access: State<'_, Access>, root: String, path: String) -> Res<()> {
    use tauri_plugin_opener::OpenerExt;
    let _still = access.hold_still();
    // The real file, so a link named .pdf can't launch something else.
    let p = access.resolve(&root, &path)?;
    if !openable(&p) {
        return Err("Only images, video, audio and documents can be opened".into());
    }
    if !p.exists() {
        return Err("That file isn't in your vault".into());
    }
    app.opener().open_path(dunce::simplified(&p).to_string_lossy(), None::<&str>).map_err(text)
}

/// Tell the web side about changes in the vault, by vault path, a batch at a time. Returns an id for `vault_unwatch`.
#[tauri::command(async)]
pub fn vault_watch(access: State<'_, Access>, root: String, on_change: Channel<Vec<String>>) -> Res<u32> {
    let _still = access.hold_still();
    let real = access.root(&root)?;
    let (send, changes) = mpsc::channel::<PathBuf>();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        // Reading a file isn't a change.
        let Ok(event) = event else { return };
        if !matches!(event.kind, notify::EventKind::Access(_)) {
            for p in event.paths {
                let _ = send.send(p);
            }
        }
    })
    .map_err(text)?;
    watcher.watch(&real, RecursiveMode::Recursive).map_err(text)?;
    std::thread::spawn(move || {
        // Ends when the watcher is dropped, which closes `changes`.
        while let Ok(first) = changes.recv() {
            std::thread::sleep(Duration::from_millis(400));
            let mut batch: Vec<String> = std::iter::once(first)
                .chain(changes.try_iter())
                .filter_map(|p| Some(p.strip_prefix(&real).ok()?.to_string_lossy().replace('\\', "/")))
                .collect();
            batch.sort();
            batch.dedup();
            if !batch.is_empty() {
                let _ = on_change.send(batch);
            }
        }
    });
    let mut state = access.state();
    let id = state.id();
    state.watchers.insert(id, (root, watcher));
    Ok(id)
}

#[tauri::command(async)]
pub fn vault_unwatch(access: State<'_, Access>, id: u32) {
    let watcher = access.state().watchers.remove(&id);
    drop(watcher);
}

#[cfg(test)]
#[path = "vault_tests.rs"]
mod tests;
