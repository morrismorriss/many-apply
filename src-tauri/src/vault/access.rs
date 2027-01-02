//! Which folders and files the app may touch. Every path from the web side goes through `Access`.

use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, MutexGuard, RwLock, RwLockReadGuard};

use serde::{Deserialize, Serialize};

use super::Res;
use crate::relocate;

/// Where versions up to 0.10.3 remembered every folder and file ever picked (tauri-plugin-persisted-scope).
pub(super) const OLD_LIST: &str = ".persisted-scope";

pub(super) fn text(e: impl std::fmt::Display) -> String {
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

/// Where the user chose to move the vault.
struct MoveTo {
    root: String,
    real: PathBuf,
    /// The same place, as the web side will know it.
    name: String,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Moved {
    pub(super) to: String,
    /// Files still in the old folder, because they changed during the move.
    pub(super) left: usize,
}

#[derive(Default)]
pub(super) struct Inner {
    /// Folders picked since launch, which may be opened.
    pub(super) picked_folders: Vec<PathBuf>,
    open: Vec<OpenFolder>,
    /// Files picked to import. Each is used once, then forgotten.
    pub(super) picked_files: HashMap<u32, PathBuf>,
    pub(super) watchers: HashMap<u32, (String, notify::RecommendedWatcher)>,
    move_to: Option<MoveTo>,
    last_id: u32,
}

impl Inner {
    pub(super) fn id(&mut self) -> u32 {
        self.last_id += 1;
        self.last_id
    }
    pub(super) fn close_all_but(&mut self, root: Option<&str>) {
        self.open.retain(|o| Some(o.name.as_str()) == root);
        self.watchers.retain(|_, (name, _)| Some(name.as_str()) == root);
        self.picked_files.clear();
        self.move_to = None;
    }
}

pub struct Access {
    saved_file: PathBuf,
    old_list: PathBuf,
    pub(super) state: Mutex<Inner>,
    /// Held for writing while the vault moves.
    moving: RwLock<()>,
}

impl Access {
    pub fn new(config_dir: &Path, data_dir: &Path) -> Self {
        Access {
            saved_file: config_dir.join("folders.json"),
            old_list: data_dir.join(OLD_LIST),
            state: Mutex::default(),
            moving: RwLock::default(),
        }
    }

    pub(super) fn state(&self) -> MutexGuard<'_, Inner> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Keep the vault where it is until the returned guard is dropped. Every command holds one while it works, so
    /// it waits while the vault is moving, and then works in the new place.
    pub(super) fn hold_still(&self) -> RwLockReadGuard<'_, ()> {
        self.moving.read().unwrap_or_else(|e| e.into_inner())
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
    pub(super) fn migrate(&self, last: Option<&str>) -> Res<()> {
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

    pub(super) fn last(&self, last: Option<&str>) -> Res<Option<String>> {
        self.migrate(last)?;
        Ok(self.saved().first().map(|p| dunce::simplified(p).to_string_lossy().into_owned()))
    }

    pub(super) fn open(&self, root: &str) -> Res<()> {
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
    pub(super) fn keep_only(&self, root: Option<&str>) -> Res<()> {
        let mut state = self.state();
        state.close_all_but(root);
        state.picked_folders.clear();
        match state.open.first() {
            Some(o) => self.save(vec![o.real.clone()]),
            None => Ok(()),
        }
    }

    pub(super) fn forget_all(&self) -> Res<()> {
        let mut state = self.state();
        state.close_all_but(None);
        state.picked_folders.clear();
        self.save(vec![])
    }

    /// Remember the folder the user picked to move the vault into. Returns where the vault will be.
    pub(super) fn plan_move(&self, root: &str, picked: &Path) -> Res<String> {
        let real = relocate::destination(&self.root(root)?, &picked.canonicalize().map_err(text)?)?;
        let shown = dunce::simplified(picked);
        let name = match real.file_name() {
            // The picked folder itself, if it was empty and already had the vault's name.
            _ if picked.canonicalize().is_ok_and(|p| p == real) => shown.to_path_buf(),
            Some(vault) => shown.join(vault),
            None => real.clone(),
        };
        let name = name.to_string_lossy().into_owned();
        self.state().move_to = Some(MoveTo { root: root.into(), real, name: name.clone() });
        Ok(name)
    }

    /// Move the vault to the place from `plan_move`, and remember it there. Until the app opens it under its new
    /// name, the old name leads to the new place, so a late save isn't lost.
    pub(super) fn move_vault(&self, root: &str) -> Res<Moved> {
        let _nothing_else = self.moving.write().unwrap_or_else(|e| e.into_inner());
        let from = self.root(root)?;
        let to = {
            let mut state = self.state();
            // Windows won't rename a folder that's being watched.
            state.watchers.retain(|_, (name, _)| name != root);
            state.move_to.take().filter(|m| m.root == root).ok_or("Choose where to move your vault again.")?
        };
        let left = relocate::relocate(&from, &to.real, || self.save(vec![to.real.clone()]))?;
        for o in self.state().open.iter_mut().filter(|o| o.name == root) {
            o.real.clone_from(&to.real);
        }
        Ok(Moved { to: to.name, left })
    }

    pub(super) fn root(&self, root: &str) -> Res<PathBuf> {
        let state = self.state();
        let found = state.open.iter().find(|o| o.name == root);
        found.map(|o| o.real.clone()).ok_or_else(|| "That vault isn't open any more".into())
    }

    /// Where a vault path really is on disk. Refuses "..", absolute paths and links that lead out of the vault.
    pub(super) fn resolve(&self, root: &str, rel: &str) -> Res<PathBuf> {
        resolve(&self.root(root)?, rel)
    }

    /// Like `resolve`, but a link at the very end stays a link, so moving or deleting it doesn't touch its target.
    pub(super) fn resolve_entry(&self, root: &str, rel: &str) -> Res<PathBuf> {
        let rel_path = Path::new(rel);
        let (Some(name), Some(parent)) = (rel_path.file_name(), rel_path.parent()) else {
            return Err(format!("Path not allowed: {rel}"));
        };
        check_parts(rel_path)?;
        Ok(resolve(&self.root(root)?, &parent.to_string_lossy())?.join(name))
    }

    pub(super) fn take_picked(&self, id: u32) -> Res<PathBuf> {
        self.state().picked_files.remove(&id).ok_or_else(|| "Choose the file again".into())
    }

    pub(super) fn import(&self, root: &str, id: u32, to: &str) -> Res<()> {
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

pub(super) fn make_parent(p: &Path) -> Res<()> {
    p.parent().map_or(Ok(()), |d| fs::create_dir_all(d).map_err(text))
}

/// The folders in the old list that were picked as vaults, which it saved as "<folder>/**".
/// The file is a count, then that many strings, each with its length first (bincode).
fn old_folders(bytes: &[u8]) -> Vec<String> {
    pub(super) fn number(b: &mut &[u8]) -> Option<usize> {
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
