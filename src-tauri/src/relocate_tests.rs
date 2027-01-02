use super::*;
use std::time::SystemTime;

/// A temporary folder, with a vault in `old/Vault` and somewhere to move it in `new`.
struct Home(PathBuf);

impl Home {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("many-relocate-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("new")).unwrap();
        let h = Home(dir.canonicalize().unwrap());
        for f in ["a.md", "deep/er/b.csv", ".app/trash/c.md"] {
            h.put(&format!("old/Vault/{f}"), f);
        }
        fs::create_dir(h.at("old/Vault/empty")).unwrap();
        h
    }
    fn at(&self, p: &str) -> PathBuf {
        self.0.join(p)
    }
    fn put(&self, p: &str, contents: &str) {
        fs::create_dir_all(self.at(p).parent().unwrap()).unwrap();
        fs::write(self.at(p), contents).unwrap();
    }
    fn read(&self, p: &str) -> String {
        fs::read_to_string(self.at(p)).unwrap()
    }
    fn names(&self, p: &str) -> Vec<String> {
        let mut all: Vec<String> =
            fs::read_dir(self.at(p)).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        all.sort();
        all
    }
    fn whole_vault_in(&self, p: &str) {
        for f in ["a.md", "deep/er/b.csv", ".app/trash/c.md"] {
            assert_eq!(self.read(&format!("{p}/{f}")), f);
        }
        assert!(self.at(p).join("empty").is_dir());
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// The two ways a vault moves: renamed on the same drive, copied to another.
type Way = fn(&Path, &Path, Box<dyn FnOnce() -> Res<()>>) -> Res<usize>;
const WAYS: [(&str, Way); 2] = [("rename", |v, t, s| relocate(v, t, s)), ("copy", |v, t, s| copy_then_remove(v, t, s))];

#[test]
fn goes_inside_the_picked_folder() {
    let h = Home::new("destination");
    let vault = h.at("old/Vault");
    assert_eq!(destination(&vault, &h.at("new")).unwrap(), h.at("new/Vault"));
    for inside in ["old/Vault", "old/Vault/deep"] {
        assert!(destination(&vault, &h.at(inside)).unwrap_err().contains("inside your vault"));
    }
    assert!(destination(&vault, &h.at("old")).unwrap_err().contains("already in that folder"));
    assert!(destination(Path::new("/"), &h.at("new")).unwrap_err().contains("whole drive"));
    // An empty folder with the vault's name is used as it is, or filled.
    fs::create_dir(h.at("new/Vault")).unwrap();
    assert_eq!(destination(&vault, &h.at("new/Vault")).unwrap(), h.at("new/Vault"));
    assert_eq!(destination(&vault, &h.at("new")).unwrap(), h.at("new/Vault"));
    // One with something in it isn't.
    h.put("new/Vault/mine.md", "mine");
    assert!(destination(&vault, &h.at("new")).unwrap_err().contains("already something called “Vault”"));
    assert!(relocate(&vault, &h.at("new/Vault"), || Ok(())).is_err());
    assert_eq!(h.read("new/Vault/mine.md"), "mine");
    h.whole_vault_in("old/Vault");
}

#[test]
fn moves_everything() {
    for (name, way) in WAYS {
        for empty_folder_there in [false, true] {
            let h = Home::new(&format!("moves-{name}-{empty_folder_there}"));
            let old = SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
            OpenOptions::new().write(true).open(h.at("old/Vault/a.md")).unwrap().set_modified(old).unwrap();
            if empty_folder_there {
                fs::create_dir(h.at("new/Vault")).unwrap();
            }
            assert_eq!(way(&h.at("old/Vault"), &h.at("new/Vault"), Box::new(|| Ok(()))).unwrap(), 0);
            h.whole_vault_in("new/Vault");
            assert_eq!(fs::metadata(h.at("new/Vault/a.md")).unwrap().modified().unwrap(), old);
            assert!(h.names("old").is_empty(), "{name}");
            assert_eq!(h.names("new"), ["Vault"]);
        }
    }
}

#[test]
fn stays_put_if_the_new_place_cant_be_remembered() {
    for (name, way) in WAYS {
        let h = Home::new(&format!("save-{name}"));
        let why = way(&h.at("old/Vault"), &h.at("new/Vault"), Box::new(|| Err("disk full".into()))).unwrap_err();
        assert_eq!(why, "disk full");
        h.whole_vault_in("old/Vault");
        assert!(h.names("new").is_empty(), "{name}");
    }
}

#[test]
fn keeps_what_changed_after_the_copy() {
    let h = Home::new("changed");
    let (edited, added) = (h.at("old/Vault/deep/er/b.csv"), h.at("old/Vault/late.md"));
    let left = copy_then_remove(&h.at("old/Vault"), &h.at("new/Vault"), || {
        fs::write(edited, "newer").unwrap();
        fs::write(added, "late").unwrap();
        Ok(())
    });
    assert_eq!(left.unwrap(), 2);
    assert_eq!(h.names("old/Vault"), ["deep", "late.md"]);
    assert_eq!(h.read("old/Vault/deep/er/b.csv"), "newer");
    h.whole_vault_in("new/Vault");
}

#[test]
fn notices_a_bad_copy() {
    let h = Home::new("bad");
    for (f, contents) in [("x", "1234"), ("same", "1234"), ("other", "1235"), ("short", "123")] {
        h.put(f, contents);
    }
    assert!(same(&h.at("x"), &h.at("same")));
    for bad in ["other", "short", "missing"] {
        assert!(!same(&h.at("x"), &h.at(bad)), "{bad}");
    }
}

#[cfg(unix)]
#[test]
fn links_arent_copied() {
    let h = Home::new("links");
    std::os::unix::fs::symlink(h.at("new"), h.at("old/Vault/deep/link")).unwrap();
    let why = copy_then_remove(&h.at("old/Vault"), &h.at("new/Vault"), || Ok(())).unwrap_err();
    assert!(why.contains("deep/link"), "{why}");
    assert!(h.names("new").is_empty());
    h.whole_vault_in("old/Vault");
}
