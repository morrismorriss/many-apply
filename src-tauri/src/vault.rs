//! All file access. The web side can only reach the vault that's open, by paths relative to it, and files the user
//! picks in a dialog opened from here. It never supplies a path outside the vault itself.
//!
//! Each command names the vault it means (`root`), so a late save from one vault can't land in another. Several
//! folders can be open at once; today that only happens while switching vaults.

use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::sync::{mpsc, Mutex, MutexGuard};
use std::time::{Duration, UNIX_EPOCH};

use notify::{RecursiveMode, Watcher};
use percent_encoding::percent_decode_str;
use serde::{Deserialize, Serialize};
use tauri::ipc::{Channel, InvokeBody, Request, Response};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder};

type Res<T> = Result<T, String>;

/// Where versions up to 0.10.3 remembered every folder and file ever picked (tauri-plugin-persisted-scope).
const OLD_LIST: &str = ".persisted-scope";
/// Folders never walked when listing the vault, unless asked for by name.
const SKIP_DIRS: &[&str] = &[".git", ".manyapply/trash", ".manyapply/imports", "node_modules"];

fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// The folders saved for the next launch: the open vault. A list, so a shared workspace can be added later.
#[derive(Default, Serialize, Deserialize)]
struct Saved {
    folders: Vec<PathBuf>,
}

struct OpenFolder {
    /// The path as the web side knows it.
    name: String,
    /// The same folder with every link resolved.
    real: PathBuf,
}

#[derive(Default)]
struct Inner {
    /// Folders picked since launch, which may be opened.
    picked_folders: Vec<PathBuf>,
    open: Vec<OpenFolder>,
    /// Files picked to import. Each is used once, then forgotten.
    picked_files: HashMap<u32, PathBuf>,
    watchers: HashMap<u32, (String, notify::RecommendedWatcher)>,
    last_id: u32,
}

impl Inner {
    fn id(&mut self) -> u32 {
        self.last_id += 1;
        self.last_id
    }
    fn close_all_but(&mut self, root: Option<&str>) {
        self.open.retain(|o| Some(o.name.as_str()) == root);
        self.watchers.retain(|_, (name, _)| Some(name.as_str()) == root);
        self.picked_files.clear();
    }
}

pub struct Access {
    saved_file: PathBuf,
    old_list: PathBuf,
    state: Mutex<Inner>,
}

impl Access {
    pub fn new(config_dir: &Path, data_dir: &Path) -> Self {
        Access {
            saved_file: config_dir.join("folders.json"),
            old_list: data_dir.join(OLD_LIST),
            state: Mutex::default(),
        }
    }

    fn state(&self) -> MutexGuard<'_, Inner> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn saved(&self) -> Vec<PathBuf> {
        let read = fs::read(&self.saved_file).ok();
        read.and_then(|b| serde_json::from_slice::<Saved>(&b).ok()).unwrap_or_default().folders
    }

    fn save(&self, folders: Vec<PathBuf>) -> Res<()> {
        if let Some(d) = self.saved_file.parent() {
            fs::create_dir_all(d).map_err(text)?;
        }
        let json = serde_json::to_string_pretty(&Saved { folders }).map_err(text)?;
        fs::write(&self.saved_file, json).map_err(text)
    }

    /// First launch after updating: keep the vault in use if the old list shows it was picked, and drop the rest.
    fn migrate(&self, last: Option<&str>) -> Res<()> {
        let _only_one = self.state();
        if !self.old_list.exists() {
            return Ok(());
        }
        if !self.saved_file.exists() {
            let was_picked = |p: &&str| {
                let given = Path::new(p);
                let real = given.canonicalize().ok();
                old_folders(&fs::read(&self.old_list).unwrap_or_default())
                    .iter()
                    .any(|f| same_folder(f, given) || real.as_deref().is_some_and(|r| same_folder(f, r)))
            };
            self.save(last.filter(was_picked).map(PathBuf::from).into_iter().collect())?;
        }
        fs::remove_file(&self.old_list).map_err(text)
    }

    fn last(&self, last: Option<&str>) -> Res<Option<String>> {
        self.migrate(last)?;
        Ok(self.saved().first().map(|p| dunce::simplified(p).to_string_lossy().into_owned()))
    }

    fn open(&self, root: &str) -> Res<()> {
        let real = Path::new(root).canonicalize().map_err(|e| match e.kind() {
            io::ErrorKind::NotFound => {
                format!("{root} isn't there. If it's on another drive, connect it and open Many Apply again.")
            }
            _ => text(e),
        })?;
        if !real.is_dir() {
            return Err(format!("{root} isn't a folder."));
        }
        let mut state = self.state();
        let approved = state.picked_folders.contains(&real)
            || self.saved().iter().any(|s| s.canonicalize().is_ok_and(|s| s == real));
        if !approved {
            return Err(format!(
                "To protect your other files, Many Apply now only remembers the vault you're using, and it couldn't \
                 confirm that {root} is yours. Choose it again. Nothing in it has changed."
            ));
        }
        state.open.retain(|o| o.name != root);
        state.open.push(OpenFolder { name: root.into(), real });
        Ok(())
    }

    /// End access to every folder but this one, and remember it for the next launch. None only ends access.
    fn keep_only(&self, root: Option<&str>) -> Res<()> {
        let mut state = self.state();
        state.close_all_but(root);
        state.picked_folders.clear();
        match state.open.first() {
            Some(o) => self.save(vec![o.real.clone()]),
            None => Ok(()),
        }
    }

    fn forget_all(&self) -> Res<()> {
        let mut state = self.state();
        state.close_all_but(None);
        state.picked_folders.clear();
        self.save(vec![])
    }

    fn root(&self, root: &str) -> Res<PathBuf> {
        let state = self.state();
        let found = state.open.iter().find(|o| o.name == root);
        found.map(|o| o.real.clone()).ok_or_else(|| "That vault isn't open any more".into())
    }

    /// Where a vault path really is on disk. Refuses "..", absolute paths and links that lead out of the vault.
    fn resolve(&self, root: &str, rel: &str) -> Res<PathBuf> {
        resolve(&self.root(root)?, rel)
    }

    /// Like `resolve`, but a link at the very end stays a link, so moving or deleting it doesn't touch its target.
    fn resolve_entry(&self, root: &str, rel: &str) -> Res<PathBuf> {
        let rel_path = Path::new(rel);
        let (Some(name), Some(parent)) = (rel_path.file_name(), rel_path.parent()) else {
            return Err(format!("Path not allowed: {rel}"));
        };
        check_parts(rel_path)?;
        Ok(resolve(&self.root(root)?, &parent.to_string_lossy())?.join(name))
    }

    fn take_picked(&self, id: u32) -> Res<PathBuf> {
        self.state().picked_files.remove(&id).ok_or_else(|| "Choose the file again".into())
    }

    fn import(&self, root: &str, id: u32, to: &str) -> Res<()> {
        let from = self.take_picked(id)?;
        let dest = self.resolve(root, to)?;
        make_parent(&dest)?;
        // Copying a file onto itself would empty it.
        if dest.exists() && from.canonicalize().ok() == dest.canonicalize().ok() {
            return Ok(());
        }
        fs::copy(from, dest).map(|_| ()).map_err(text)
    }
}

fn check_parts(rel: &Path) -> Res<()> {
    match rel.components().all(|c| matches!(c, Component::Normal(_))) {
        true => Ok(()),
        false => Err(format!("Path not allowed: {}", rel.display())),
    }
}

/// `root` must already have its links resolved.
fn resolve(root: &Path, rel: &str) -> Res<PathBuf> {
    check_parts(Path::new(rel))?;
    let outside = || format!("{rel} is a link to somewhere outside your vault, so Many Apply won't use it");
    let mut at = root.to_path_buf();
    for part in Path::new(rel).components() {
        at.push(part);
        match fs::symlink_metadata(&at) {
            // A link whose target is missing can't be checked, so it's refused too.
            Ok(m) if m.file_type().is_symlink() => {
                at = at.canonicalize().map_err(|_| outside())?;
                if !at.starts_with(root) {
                    return Err(outside());
                }
            }
            Ok(_) => {}
            // Nothing here yet, so there are no links further down either.
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => return Err(text(e)),
        }
    }
    Ok(at)
}

fn make_parent(p: &Path) -> Res<()> {
    p.parent().map_or(Ok(()), |d| fs::create_dir_all(d).map_err(text))
}

/// The folders in the old list that were picked as vaults, which it saved as "<folder>/**".
/// The file is a count, then that many strings, each with its length first (bincode).
fn old_folders(bytes: &[u8]) -> Vec<String> {
    fn number(b: &mut &[u8]) -> Option<usize> {
        let (n, rest) = b.split_first_chunk::<8>()?;
        *b = rest;
        usize::try_from(u64::from_le_bytes(*n)).ok()
    }
    let mut b = bytes;
    let mut out = vec![];
    for _ in 0..number(&mut b).unwrap_or(0) {
        let Some((s, rest)) = number(&mut b).and_then(|n| Some((b.get(..n)?, b.get(n..)?))) else { break };
        b = rest;
        if let Some(folder) = String::from_utf8_lossy(s).strip_suffix("**") {
            // Characters with a special meaning in patterns were saved in brackets.
            let plain = folder.replace("[[]", "[").replace("[]]", "]").replace("[?]", "?").replace("[*]", "*");
            out.push(plain);
        }
    }
    out
}

fn same_folder(a: &str, b: &Path) -> bool {
    let plain = |p: &Path| dunce::simplified(p).components().collect::<PathBuf>();
    plain(Path::new(a)) == plain(b)
}

// ---- Commands. `async` keeps file work off the main thread.

/// The vault to open at launch, if one is remembered. `last` is the one the web side remembers, which only matters the
/// first time after updating.
#[tauri::command(async)]
pub fn vault_last(access: State<'_, Access>, last: Option<String>) -> Res<Option<String>> {
    access.last(last.as_deref())
}

#[tauri::command(async)]
pub fn vault_open(access: State<'_, Access>, root: String) -> Res<()> {
    access.open(&root)
}

#[tauri::command(async)]
pub fn vault_keep_only(access: State<'_, Access>, root: Option<String>) -> Res<()> {
    access.keep_only(root.as_deref())
}

#[tauri::command(async)]
pub fn vault_forget(access: State<'_, Access>) -> Res<()> {
    access.forget_all()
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
    fs::read(access.resolve(&root, &path)?).map(Response::new).map_err(text)
}

#[tauri::command(async)]
pub fn vault_exists(access: State<'_, Access>, root: String, path: String) -> Res<bool> {
    Ok(access.resolve(&root, &path)?.exists())
}

#[tauri::command(async)]
pub fn vault_mkdir(access: State<'_, Access>, root: String, path: String) -> Res<()> {
    fs::create_dir_all(access.resolve(&root, &path)?).map_err(text)
}

#[tauri::command(async)]
pub fn vault_rename(access: State<'_, Access>, root: String, from: String, to: String) -> Res<()> {
    let (from, to) = (access.resolve_entry(&root, &from)?, access.resolve_entry(&root, &to)?);
    make_parent(&to)?;
    fs::rename(from, to).map_err(text)
}

#[tauri::command(async)]
pub fn vault_remove(access: State<'_, Access>, root: String, path: String) -> Res<()> {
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

// ---- Dialogs

fn dialog(window: &tauri::WebviewWindow) -> FileDialogBuilder<tauri::Wry> {
    window.dialog().file().set_parent(window)
}

fn with_types(d: FileDialogBuilder<tauri::Wry>, extensions: &[String]) -> FileDialogBuilder<tauri::Wry> {
    d.add_filter("Files", &extensions.iter().map(String::as_str).collect::<Vec<_>>())
}

/// Choose a vault folder. It can then be opened with `vault_open`.
#[tauri::command(async)]
pub fn vault_pick(window: tauri::WebviewWindow, access: State<'_, Access>) -> Res<Option<String>> {
    let d = dialog(&window).set_title("Choose your Many Apply vault folder").set_can_create_directories(true);
    let Some(picked) = d.blocking_pick_folder() else { return Ok(None) };
    let p = picked.into_path().map_err(text)?;
    access.state().picked_folders.push(p.canonicalize().map_err(text)?);
    Ok(Some(dunce::simplified(&p).to_string_lossy().into_owned()))
}

fn file_name(p: &Path) -> String {
    p.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

#[derive(Serialize)]
pub struct PickedText {
    name: String,
    text: String,
}

/// Choose a text file to import, and read it this once.
#[tauri::command(async)]
pub fn pick_text(window: tauri::WebviewWindow, extensions: Vec<String>) -> Res<Option<PickedText>> {
    let Some(picked) = with_types(dialog(&window), &extensions).blocking_pick_file() else { return Ok(None) };
    let p = picked.into_path().map_err(text)?;
    Ok(Some(PickedText { name: file_name(&p), text: decode(&fs::read(&p).map_err(text)?) }))
}

/// Text without the invisible mark Excel puts at the start of a CSV.
fn decode(bytes: &[u8]) -> String {
    let s = String::from_utf8_lossy(bytes);
    s.strip_prefix('\u{feff}').unwrap_or(&s).to_string()
}

#[derive(Serialize)]
pub struct PickedFile {
    id: u32,
    name: String,
}

/// Choose files to add to the vault. Each can be copied in once, by its id.
#[tauri::command(async)]
pub fn pick_files(
    window: tauri::WebviewWindow,
    access: State<'_, Access>,
    title: String,
    extensions: Vec<String>,
    multiple: bool,
) -> Res<Vec<PickedFile>> {
    let d = with_types(dialog(&window).set_title(title), &extensions);
    let picked = if multiple { d.blocking_pick_files() } else { d.blocking_pick_file().map(|f| vec![f]) };
    let mut state = access.state();
    let mut out = vec![];
    for f in picked.unwrap_or_default() {
        let p = f.into_path().map_err(text)?;
        let id = state.id();
        out.push(PickedFile { id, name: file_name(&p) });
        state.picked_files.insert(id, p);
    }
    Ok(out)
}

/// Copy a picked file into the vault, without loading it into memory.
#[tauri::command(async)]
pub fn vault_import(access: State<'_, Access>, root: String, id: u32, to: String) -> Res<()> {
    access.import(&root, id, &to)
}

/// Read a picked file, for the sample vault, which isn't on disk.
#[tauri::command(async)]
pub fn read_picked(access: State<'_, Access>, id: u32) -> Res<Response> {
    fs::read(access.take_picked(id)?).map(Response::new).map_err(text)
}

/// Ask where to save an export, and write it. The contents are the request body; `name` is a header.
/// Returns where it went, or None if cancelled.
#[tauri::command(async)]
pub fn export_file(window: tauri::WebviewWindow, request: Request<'_>) -> Res<Option<String>> {
    let name = header(&request, "name")?;
    let bytes = body(&request)?;
    let ext = Path::new(&name).extension().and_then(|e| e.to_str()).unwrap_or("txt").to_string();
    let d = dialog(&window).set_file_name(&name).add_filter(ext.to_uppercase(), &[&ext]);
    let Some(picked) = d.blocking_save_file() else { return Ok(None) };
    let p = picked.into_path().map_err(text)?;
    fs::write(&p, bytes).map_err(text)?;
    Ok(Some(p.to_string_lossy().into_owned()))
}

#[cfg(test)]
#[path = "vault_tests.rs"]
mod tests;
