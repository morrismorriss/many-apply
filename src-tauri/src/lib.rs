//! Many Apply desktop shell.
//!
//! The app is local-first. Rust does what the web front end can't, or shouldn't, do on its own:
//! - reading and writing files, only in the open vault and files the user picks (vault.rs),
//! - storing the Todoist token in the OS keychain (never in the vault),
//! - opening links in the default browser,
//! - a tiny HTTP listener on 127.0.0.1 so the browser extension can hand over grants.

mod bridge;
#[cfg(target_os = "linux")]
mod linux_graphics;
mod relocate;
mod vault;

use tauri::Manager;

const KEYCHAIN_SERVICE: &str = "app.manyapply.desktop";

fn entry(key: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYCHAIN_SERVICE, key).map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_get(key: String) -> Result<Option<String>, String> {
    match entry(&key)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn secret_set(key: String, value: String) -> Result<(), String> {
    entry(&key)?.set_password(&value).map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_delete(key: String) -> Result<(), String> {
    match entry(&key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn open_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:")) {
        return Err("Only web and mailto links can be opened".into());
    }
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// Read an RSS or Atom feed for the Opportunity feeds panel. GET only, no cookies, capped in size,
/// so the web side can read any feed the user adds without being able to send anything else.
#[tauri::command]
async fn fetch_feed(url: String) -> Result<String, String> {
    use tauri_plugin_http::reqwest;
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Feed links start with https://".into());
    }
    const MAX: usize = 5 * 1024 * 1024;
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .user_agent("ManyApply/0.8 (RSS reader)")
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .get(&url)
        .header("Accept", "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5")
        .send()
        .await
        .map_err(|e| format!("Couldn't reach the feed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("The feed answered {}", resp.status()));
    }
    if resp.content_length().is_some_and(|n| n as usize > MAX) {
        return Err("That feed is too big (over 5 MB)".into());
    }
    // Read in pieces and stop at the cap, so a feed that doesn't say its size can't fill memory.
    let mut resp = resp;
    let mut bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
        if bytes.len() + chunk.len() > MAX {
            return Err("That feed is too big (over 5 MB)".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // First, before Tauri starts any threads.
    #[cfg(target_os = "linux")]
    linux_graphics::apply();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .manage(bridge::BridgeState::default())
        .setup(|app| {
            let paths = app.path();
            app.manage(vault::Access::new(&paths.app_config_dir()?, &paths.app_data_dir()?));
            let handle = app.handle().clone();
            let state = app.state::<bridge::BridgeState>().inner().clone();
            bridge::start(handle, state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            secret_get,
            secret_set,
            secret_delete,
            open_url,
            fetch_feed,
            bridge::bridge_set_code,
            bridge::bridge_set_clients,
            bridge::bridge_status,
            vault::vault_last,
            vault::dialogs::vault_pick,
            vault::dialogs::vault_pick_move,
            vault::vault_move,
            vault::vault_open,
            vault::vault_keep_only,
            vault::vault_forget,
            vault::vault_list,
            vault::vault_read,
            vault::vault_exists,
            vault::vault_mkdir,
            vault::vault_rename,
            vault::vault_remove,
            vault::vault_write,
            vault::vault_watch,
            vault::vault_unwatch,
            vault::dialogs::vault_import,
            vault::open_file,
            vault::dialogs::pick_text,
            vault::dialogs::pick_files,
            vault::dialogs::read_picked,
            vault::dialogs::export_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running Many Apply");
}
