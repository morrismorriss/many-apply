//! Moving the vault's folder somewhere else on the computer. Many Apply and Many Produce share this file: change both.
//!
//! On the same drive the folder is renamed. To another drive, everything is copied, every file is compared with its
//! original, and only then are the originals removed. Nothing is ever overwritten, and if anything goes wrong the
//! vault stays where it was.

use std::fs::{self, File, OpenOptions};
use std::io::{self, BufReader, Read};
use std::path::{Path, PathBuf};
use std::time::Duration;

type Res<T> = Result<T, String>;

fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// Where the vault goes when the user picks a folder to move it to: inside that folder, under its own name. An empty
/// folder that already has that name is used as it is. Both paths must have their links resolved.
pub fn destination(vault: &Path, picked: &Path) -> Res<PathBuf> {
    let name = vault.file_name().ok_or("Your vault is a whole drive, so it can't be moved. Move what's in it instead.")?;
    if picked.starts_with(vault) {
        return Err("That folder is inside your vault. Choose one outside it.".into());
    }
    let to = if picked.file_name() == Some(name) && is_empty(picked) { picked.to_path_buf() } else { picked.join(name) };
    check_free(vault, &to)?;
    Ok(to)
}

/// Nothing may be at `to` yet, except an empty folder.
fn check_free(vault: &Path, to: &Path) -> Res<()> {
    if to.canonicalize().is_ok_and(|p| p == vault) {
        return Err("Your vault is already in that folder.".into());
    }
    match fs::symlink_metadata(to) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(text(e)),
        Ok(m) if m.is_dir() && is_empty(to) => Ok(()),
        Ok(_) => Err(format!(
            "There's already something called “{}” in that folder. Choose another folder, or rename that one first.",
            to.file_name().unwrap_or_default().to_string_lossy()
        )),
    }
}

fn is_empty(dir: &Path) -> bool {
    fs::read_dir(dir).is_ok_and(|mut d| d.next().is_none())
}

/// Move the vault to `to`, which comes from `destination`. `save` remembers the new place, and is called once the whole
/// vault is there. Returns how many files were left behind because they changed while the vault was being moved.
pub fn relocate(vault: &Path, to: &Path, save: impl FnOnce() -> Res<()>) -> Res<usize> {
    check_free(vault, to)?;
    if rename(vault, to).is_ok() {
        return match save() {
            Ok(()) => Ok(0),
            Err(why) => {
                rename(to, vault).map_err(|e| format!("{why}. Your vault is now in {}: {e}", to.display()))?;
                Err(why)
            }
        };
    }
    copy_then_remove(vault, to, save)
}

/// Rename a folder onto a place that's free. Windows can refuse for a moment after the folder was last used.
fn rename(from: &Path, to: &Path) -> io::Result<()> {
    // Windows won't rename onto an empty folder. This never removes one with something in it.
    let was_empty_folder = fs::remove_dir(to).is_ok();
    let mut tries = 0;
    let result = loop {
        match fs::rename(from, to) {
            Err(e) if tries < 5 && !other_drive(&e) => {
                tries += 1;
                std::thread::sleep(Duration::from_millis(100));
            }
            done => break done,
        }
    };
    if result.is_err() && was_empty_folder {
        let _ = fs::create_dir(to);
    }
    result
}

fn other_drive(e: &io::Error) -> bool {
    e.raw_os_error() == Some(if cfg!(windows) { 17 } else { 18 })
}

fn copy_then_remove(vault: &Path, to: &Path, save: impl FnOnce() -> Res<()>) -> Res<usize> {
    let parent = to.parent().ok_or("That folder can't be used.")?;
    let name = to.file_name().unwrap_or_default().to_string_lossy();
    // Copied under another name first, so a half-finished copy never looks like the vault.
    let copy = parent.join(format!(".moving-{}-{name}", std::process::id()));
    fs::create_dir(&copy).map_err(|e| format!("Couldn't write in that folder: {e}"))?;
    let copied = copy_all(vault, &copy).and_then(|all| {
        rename(&copy, to).map_err(text)?;
        Ok(all)
    });
    let all = match copied {
        Ok(all) => all,
        Err(why) => {
            let _ = fs::remove_dir_all(&copy);
            return Err(why);
        }
    };
    if let Err(why) = save() {
        // `to` was free before, so all that's in it is the copy.
        let _ = fs::remove_dir_all(to);
        return Err(why);
    }
    Ok(remove_originals(vault, to, &all))
}

/// Everything in a folder, by path from it. A folder comes before what's in it.
struct Contents {
    dirs: Vec<PathBuf>,
    files: Vec<PathBuf>,
}

fn contents(root: &Path) -> Res<Contents> {
    let mut all = Contents { dirs: vec![], files: vec![] };
    let mut todo = vec![PathBuf::new()];
    while let Some(dir) = todo.pop() {
        for e in fs::read_dir(root.join(&dir)).map_err(|e| format!("Couldn't read {}: {e}", root.join(&dir).display()))? {
            let e = e.map_err(text)?;
            let (path, kind) = (dir.join(e.file_name()), e.file_type().map_err(text)?);
            if kind.is_dir() {
                all.dirs.push(path.clone());
                todo.push(path);
            } else if kind.is_file() {
                all.files.push(path);
            } else {
                return Err(format!(
                    "“{}” is a link, and links can't be moved to another drive. Take it out of the vault first.",
                    path.display()
                ));
            }
        }
    }
    all.files.sort();
    Ok(all)
}

/// Copy everything, then check that the copy has every file, and that each one is the same.
fn copy_all(from: &Path, to: &Path) -> Res<Contents> {
    let all = contents(from)?;
    for d in &all.dirs {
        fs::create_dir(to.join(d)).map_err(|e| format!("Couldn't copy {}: {e}", d.display()))?;
    }
    for f in &all.files {
        copy_file(&from.join(f), &to.join(f)).map_err(|e| format!("Couldn't copy {}: {e}", f.display()))?;
    }
    let now = contents(from)?;
    if now.files != all.files {
        return Err("Files in the vault were added or removed while it was being copied. Try again.".into());
    }
    for f in &all.files {
        if !same(&from.join(f), &to.join(f)) {
            return Err(format!("{} changed while it was being copied, or didn't copy correctly. Try again.", f.display()));
        }
    }
    Ok(all)
}

fn copy_file(from: &Path, to: &Path) -> io::Result<()> {
    fs::copy(from, to)?;
    // A file marked read-only can't be opened for writing. It's compared with the original like the rest.
    if let Ok(file) = OpenOptions::new().write(true).open(to) {
        if let Ok(modified) = fs::metadata(from).and_then(|m| m.modified()) {
            let _ = file.set_modified(modified);
        }
        // Make sure it's really on the other drive before the original goes. Not every kind of drive can say.
        match file.sync_all() {
            Err(e) if !matches!(e.kind(), io::ErrorKind::Unsupported | io::ErrorKind::InvalidInput) => return Err(e),
            _ => {}
        }
    }
    Ok(())
}

/// Do two files hold the same bytes? No, if either can't be read.
fn same(a: &Path, b: &Path) -> bool {
    let compare = || -> io::Result<bool> {
        let (a, b) = (File::open(a)?, File::open(b)?);
        if a.metadata()?.len() != b.metadata()?.len() {
            return Ok(false);
        }
        let (mut a, mut b) = (BufReader::new(a), BufReader::new(b));
        let (mut x, mut y) = (vec![0; 64 * 1024], vec![0; 64 * 1024]);
        loop {
            let n = a.read(&mut x)?;
            if n == 0 {
                return Ok(b.read(&mut y)? == 0);
            }
            b.read_exact(&mut y[..n])?;
            if x[..n] != y[..n] {
                return Ok(false);
            }
        }
    };
    compare().unwrap_or(false)
}

/// Remove the originals, each only if it's still the same as its copy. Anything changed or added since stays.
/// Returns how many files stayed.
fn remove_originals(vault: &Path, to: &Path, all: &Contents) -> usize {
    for f in &all.files {
        if same(&vault.join(f), &to.join(f)) {
            let _ = fs::remove_file(vault.join(f));
        }
    }
    // Only empty folders can be removed this way. The ones inside go first.
    for d in all.dirs.iter().rev() {
        let _ = fs::remove_dir(vault.join(d));
    }
    if fs::remove_dir(vault).is_ok() || !vault.exists() {
        return 0;
    }
    contents(vault).map_or(1, |left| left.files.len())
}

#[cfg(test)]
#[path = "relocate_tests.rs"]
mod tests;
