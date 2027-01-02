//! File dialogs. What the user picks in one is the only way to reach anything outside the open vault.

use std::fs;
use std::path::Path;

use serde::Serialize;
use tauri::ipc::{Request, Response};
use tauri::State;
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder};

use super::access::{text, Access};
use super::{body, header, Res};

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

/// Choose a folder to move the vault into. Returns where the vault will be; `vault_move` then moves it there.
#[tauri::command(async)]
pub fn vault_pick_move(window: tauri::WebviewWindow, access: State<'_, Access>, root: String) -> Res<Option<String>> {
    let d = dialog(&window).set_title("Choose where to move your vault").set_can_create_directories(true);
    let Some(picked) = d.blocking_pick_folder() else { return Ok(None) };
    access.plan_move(&root, &picked.into_path().map_err(text)?).map(Some)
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
pub(super) fn decode(bytes: &[u8]) -> String {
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
    let _still = access.hold_still();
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
