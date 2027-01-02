use super::access::OLD_LIST;
use super::dialogs::decode;
use super::*;
use tempfile::TempDir;

struct Home {
    dir: TempDir,
    access: Access,
}

impl Home {
    /// A home folder with two vaults, a folder next to them, and nothing picked.
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let h = Home { access: Access::new(&dir.path().join("config"), &dir.path().join("data")), dir };
        for f in ["A/grants/g/grant.md", "B/grants/g/grant.md", "A-private/x.md", "outside/secret.md", "data/other"] {
            h.put(f, f);
        }
        h
    }
    fn path(&self, p: &str) -> PathBuf {
        self.dir.path().join(p)
    }
    fn name(&self, p: &str) -> String {
        self.path(p).to_string_lossy().into_owned()
    }
    fn put(&self, p: &str, contents: &str) {
        make_parent(&self.path(p)).unwrap();
        fs::write(self.path(p), contents).unwrap();
    }
    fn read(&self, p: &str) -> String {
        fs::read_to_string(self.path(p)).unwrap()
    }
    /// What the folder dialog does, then what the app does with the folder.
    fn pick(&self, p: &str) -> String {
        self.access.state().picked_folders.push(self.path(p).canonicalize().unwrap());
        let root = self.name(p);
        self.access.open(&root).unwrap();
        self.access.keep_only(Some(&root)).unwrap();
        root
    }
    fn pick_file(&self, p: &str) -> u32 {
        let mut state = self.access.state();
        let id = state.id();
        state.picked_files.insert(id, self.path(p));
        id
    }
    fn restart(&mut self) {
        self.access = Access::new(&self.path("config"), &self.path("data"));
    }
    /// Write the list the way the old plugin did.
    fn old_list(&self, paths: &[String]) {
        let mut b = (paths.len() as u64).to_le_bytes().to_vec();
        for p in paths {
            b.extend((p.len() as u64).to_le_bytes());
            b.extend(p.as_bytes());
        }
        b.extend(0u64.to_le_bytes());
        fs::write(self.path("data").join(OLD_LIST), b).unwrap();
    }
}

#[test]
fn only_picked_folders_open() {
    let h = Home::new();
    assert!(h.access.open(&h.name("A")).unwrap_err().contains("Choose it again"));
    assert!(h.access.resolve(&h.name("A"), "grants/g/grant.md").is_err());
    let a = h.pick("A");
    assert_eq!(h.access.resolve(&a, "grants/g/grant.md").unwrap(), h.path("A").canonicalize().unwrap().join("grants/g/grant.md"));
    for other in ["outside", "A-private", "A/../outside", ""] {
        assert!(h.access.open(&h.name(other)).is_err(), "{other}");
        assert!(h.access.resolve(&h.name(other), "x.md").is_err(), "{other}");
    }
}

#[test]
fn paths_cannot_climb_out() {
    let h = Home::new();
    let a = h.pick("A");
    let outside = h.name("outside/secret.md");
    for bad in ["../outside/secret.md", "grants/../../outside/secret.md", "..", "../A-private/x.md", outside.as_str()] {
        assert!(h.access.resolve(&a, bad).is_err(), "{bad}");
        assert!(h.access.resolve_entry(&a, bad).is_err(), "{bad}");
    }
    // The vault itself can be listed, but not moved or deleted.
    assert!(h.access.resolve(&a, "").is_ok());
    assert!(h.access.resolve_entry(&a, "").is_err());
}

#[cfg(unix)]
#[test]
fn links_cannot_lead_out() {
    use std::os::unix::fs::symlink;
    let h = Home::new();
    let a = h.pick("A");
    symlink(h.path("outside"), h.path("A/folder")).unwrap();
    symlink(h.path("outside/secret.md"), h.path("A/file.md")).unwrap();
    symlink(h.path("outside/not-yet.md"), h.path("A/new.md")).unwrap();
    symlink("folder", h.path("A/twice")).unwrap();
    symlink("loop", h.path("A/loop")).unwrap();
    for bad in ["folder", "folder/secret.md", "folder/new/file.md", "file.md", "new.md", "twice/secret.md", "loop"] {
        assert!(h.access.resolve(&a, bad).unwrap_err().contains("outside your vault"), "{bad}");
    }
    assert!(h.access.resolve_entry(&a, "folder/secret.md").is_err());
    let id = h.pick_file("A-private/x.md");
    assert!(h.access.import(&a, id, "folder/secret.md").is_err());
    assert_eq!(h.read("outside/secret.md"), "outside/secret.md");
    // Listing shows a link but doesn't go through it.
    let names: Vec<String> = list(&h.path("A"), "").unwrap().into_iter().map(|e| e.path).collect();
    assert!(names.contains(&"folder".into()) && !names.iter().any(|n| n.starts_with("folder/")));
    // A link that stays in the vault works, and deleting it means the link, not what it points to.
    symlink("grants/g/grant.md", h.path("A/inside.md")).unwrap();
    assert!(h.access.resolve(&a, "inside.md").unwrap().ends_with("grants/g/grant.md"));
    assert!(h.access.resolve_entry(&a, "inside.md").unwrap().ends_with("inside.md"));
}

#[cfg(unix)]
#[test]
fn a_vault_reached_through_a_link_works() {
    let h = Home::new();
    std::os::unix::fs::symlink(h.path("A"), h.path("shortcut")).unwrap();
    let root = h.pick("shortcut");
    assert!(h.access.resolve(&root, "grants/g/grant.md").is_ok());
}

#[test]
fn switching_and_closing_end_access() {
    let mut h = Home::new();
    let a = h.pick("A");
    let waiting = h.pick_file("outside/secret.md");
    let b = h.pick("B");
    assert!(h.access.resolve(&b, "grants/g/grant.md").is_ok());
    assert!(h.access.resolve(&a, "grants/g/grant.md").is_err());
    assert!(h.access.open(&a).is_err());
    assert!(h.access.take_picked(waiting).is_err());

    h.restart();
    // Even if the web side still remembers the old one.
    let last = h.access.last(Some(&a)).unwrap().unwrap();
    assert_eq!(Path::new(&last).canonicalize().unwrap(), h.path("B").canonicalize().unwrap());
    assert!(h.access.open(&a).is_err());
    assert!(h.access.open(&last).is_ok());

    // And back again, without restarting.
    h.pick("A");
    assert!(h.access.resolve(&a, "grants/g/grant.md").is_ok());

    h.access.forget_all().unwrap();
    assert!(h.access.resolve(&a, "grants/g/grant.md").is_err());
    h.restart();
    assert_eq!(h.access.last(None).unwrap(), None);
    assert!(h.access.open(&a).is_err());
}

#[test]
fn a_failed_switch_keeps_the_open_vault() {
    let mut h = Home::new();
    let a = h.pick("A");
    h.access.state().picked_folders.push(h.path("B").canonicalize().unwrap());
    h.access.open(&h.name("B")).unwrap();
    h.access.keep_only(Some(&a)).unwrap();
    assert!(h.access.resolve(&a, "x.md").is_ok());
    assert!(h.access.resolve(&h.name("B"), "x.md").is_err());
    h.restart();
    assert!(h.access.open(&a).is_ok() && h.access.open(&h.name("B")).is_err());
}

#[test]
fn the_sample_vault_ends_access_but_keeps_your_vault_for_next_time() {
    let mut h = Home::new();
    let a = h.pick("A");
    h.access.keep_only(None).unwrap();
    assert!(h.access.resolve(&a, "x.md").is_err());
    h.restart();
    assert!(h.access.open(&a).is_ok());
}

#[test]
fn updating_keeps_only_the_vault_in_use() {
    let mut h = Home::new();
    h.old_list(&[h.name("A"), h.name("A/**"), h.name("B/**"), h.name("outside/secret.md")]);
    h.access.migrate(Some(&h.name("B"))).unwrap();
    assert!(!h.path("data").join(OLD_LIST).exists());
    assert!(h.path("data/other").exists());
    assert!(h.access.open(&h.name("B")).is_ok());
    assert!(h.access.open(&h.name("A")).is_err());
    h.restart();
    h.access.migrate(Some(&h.name("A"))).unwrap();
    assert!(h.access.open(&h.name("A")).is_err() && h.access.open(&h.name("B")).is_ok());
}

#[test]
fn updating_does_not_trust_a_folder_that_was_never_picked() {
    for last in [Some("outside"), None] {
        let h = Home::new();
        h.old_list(&[h.name("A/**"), h.name("outside/secret.md")]);
        h.access.migrate(last.map(|l| h.name(l)).as_deref()).unwrap();
        assert!(!h.path("data").join(OLD_LIST).exists());
        for p in ["A", "outside"] {
            assert!(h.access.open(&h.name(p)).is_err());
        }
    }
    // A damaged list isn't trusted either.
    let h = Home::new();
    fs::write(h.path("data").join(OLD_LIST), [255; 40]).unwrap();
    h.access.migrate(Some(&h.name("A"))).unwrap();
    assert!(h.access.open(&h.name("A")).is_err());
}

#[test]
fn updating_while_the_vault_drive_is_unplugged() {
    let h = Home::new();
    h.old_list(&[h.name("drive/Grants [[]2027[]]/**")]);
    let root = h.name("drive/Grants [2027]");
    h.access.migrate(Some(&root)).unwrap();
    assert!(h.access.open(&root).unwrap_err().contains("connect it"));
    assert!(!h.path("drive").exists());
    h.put("drive/Grants [2027]/clients/me.md", "");
    assert!(h.access.open(&root).is_ok());
}

#[test]
fn a_picked_file_works_once() {
    let h = Home::new();
    let a = h.pick("A");
    let id = h.pick_file("outside/secret.md");
    h.access.import(&a, id, "samples/me/copy.md").unwrap();
    assert_eq!(h.read("A/samples/me/copy.md"), "outside/secret.md");
    assert!(h.access.import(&a, id, "samples/me/again.md").is_err());
    assert!(h.access.take_picked(id).is_err());
    // Picking a file already in the vault, for its own place, doesn't empty it.
    let id = h.pick_file("A/grants/g/grant.md");
    h.access.import(&a, id, "grants/g/grant.md").unwrap();
    assert_eq!(h.read("A/grants/g/grant.md"), "A/grants/g/grant.md");
}

#[test]
fn lists_the_vault() {
    let h = Home::new();
    h.put("A/.manyapply/trash/old.md", "");
    h.put("A/samples/me/a.JPG", "");
    let all = list(&h.path("A"), "").unwrap();
    let find = |p: &str| all.iter().find(|e| e.path == p);
    assert!(find("grants/g/grant.md").unwrap().mtime > 0);
    assert!(find("grants/g").unwrap().is_dir);
    assert_eq!(find("samples/me/a.JPG").unwrap().mtime, 0);
    assert!(find(".manyapply").is_some() && find(".manyapply/trash").is_none());
    assert_eq!(list(&h.path("A/.manyapply/trash"), ".manyapply/trash").unwrap()[0].path, ".manyapply/trash/old.md");
    assert!(list(&h.path("A/nothing"), "nothing").unwrap().is_empty());
}

#[test]
fn only_documents_open() {
    assert!(openable(Path::new("a/Photo.JPG")) && openable(Path::new("a.pdf")));
    for bad in ["run.sh", "x.exe", "x.app", "x.pdf.command", "noext"] {
        assert!(!openable(Path::new(bad)), "{bad}");
    }
}

#[test]
fn text_loses_only_the_excel_mark() {
    assert_eq!(decode("\u{feff}Título,1".as_bytes()), "Título,1");
}

#[test]
fn a_moved_vault_is_the_one_that_opens() {
    let mut h = Home::new();
    fs::create_dir(h.path("drive")).unwrap();
    let old = h.pick("A");
    assert!(h.access.move_vault(&old).unwrap_err().contains("Choose where"));
    let new = h.access.plan_move(&old, &h.path("drive")).unwrap();
    assert_eq!(new, h.name("drive/A"));
    assert_eq!(h.access.move_vault(&old).unwrap(), Moved { to: new.clone(), left: 0 });
    assert_eq!(h.read("drive/A/grants/g/grant.md"), "A/grants/g/grant.md");
    assert!(!h.path("A").exists());

    // A late save, still under the old name, lands in the new place.
    let late = h.access.resolve(&old, "late.md").unwrap();
    assert_eq!(late, h.path("drive/A").canonicalize().unwrap().join("late.md"));
    h.access.open(&new).unwrap();
    h.access.keep_only(Some(&new)).unwrap();
    assert!(h.access.resolve(&old, "late.md").is_err());

    // The choice was for one move only, and the new place is the one remembered.
    assert!(h.access.move_vault(&new).is_err());
    h.restart();
    assert_eq!(h.access.last(None).unwrap().map(PathBuf::from), h.path("drive/A").canonicalize().ok().map(|p| dunce::simplified(&p).into()));
    h.access.open(&new).unwrap();
    assert!(h.access.open(&h.name("drive")).is_err());
}

#[test]
fn a_refused_move_changes_nothing() {
    let h = Home::new();
    let root = h.pick("A");
    assert!(h.access.plan_move(&h.name("B"), &h.path("outside")).is_err());
    assert!(h.access.plan_move(&root, &h.path("A/grants")).is_err());
    h.access.plan_move(&root, &h.path("outside")).unwrap();
    // Something turns up there before the move starts.
    h.put("outside/A/x.md", "mine");
    assert!(h.access.move_vault(&root).unwrap_err().contains("already something"));
    assert_eq!(h.read("outside/A/x.md"), "mine");
    assert_eq!(h.access.resolve(&root, "x").unwrap(), h.path("A").canonicalize().unwrap().join("x"));
}
