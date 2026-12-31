//! Workaround for blank or flickering windows on Linux with NVIDIA's own driver.
//! See https://v2.tauri.app/develop/debug/linux-graphics/

use std::path::Path;

/// Exists only while NVIDIA's own kernel driver is loaded (the open-source nouveau driver isn't affected).
const NVIDIA_DRIVER: &str = "/proc/driver/nvidia/version";

const WORKAROUNDS: [(&str, &str); 2] = [
    // Blank windows. Turns off WebKit's faster drawing path, so it's only worth it where that path breaks.
    ("WEBKIT_DISABLE_DMABUF_RENDERER", "1"),
    // Crashes on Wayland ("Error 71"). Doesn't slow drawing.
    ("__NV_DISABLE_EXPLICIT_SYNC", "1"),
];

/// Call before anything else in the app: WebKit reads these as it starts, and changing the environment
/// is only safe while there are no other threads.
pub fn apply() {
    let nvidia = Path::new(NVIDIA_DRIVER).exists();
    for (name, value) in to_set(nvidia, |name| std::env::var_os(name).is_some()) {
        std::env::set_var(name, value);
    }
}

/// The variables to set. One the user has set themselves, to anything at all, is left alone.
fn to_set(nvidia: bool, is_set: impl Fn(&str) -> bool) -> Vec<(&'static str, &'static str)> {
    WORKAROUNDS
        .into_iter()
        .filter(|(name, _)| nvidia && !is_set(name))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sets_both_when_not_set() {
        assert_eq!(
            to_set(true, |_| false),
            [("WEBKIT_DISABLE_DMABUF_RENDERER", "1"), ("__NV_DISABLE_EXPLICIT_SYNC", "1")]
        );
    }

    #[test]
    fn leaves_what_the_user_set() {
        assert_eq!(
            to_set(true, |name| name == "WEBKIT_DISABLE_DMABUF_RENDERER"),
            [("__NV_DISABLE_EXPLICIT_SYNC", "1")]
        );
        assert!(to_set(true, |_| true).is_empty());
    }

    #[test]
    fn does_nothing_without_the_nvidia_driver() {
        assert!(to_set(false, |_| false).is_empty());
    }
}
