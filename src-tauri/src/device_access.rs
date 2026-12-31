use serde::{Deserialize, Serialize};
#[cfg(target_os = "windows")]
use keyring::Entry;
#[cfg(target_os = "windows")]
use std::{process::{Command, Stdio}, thread, time::Duration};

const SERVICE: &str = "com.rayanaqua.desktop";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCredentials { pub user_id: String, pub device_id: String, pub device_secret: String }

#[derive(Debug, Clone, Serialize, Deserialize)]
struct DeviceServiceConfig { url: String, anon_key: String }

#[cfg(target_os = "windows")]
fn entry(name: &str) -> Result<Entry, String> { Entry::new(SERVICE, name).map_err(|e| e.to_string()) }

fn validate(value: &DeviceCredentials) -> Result<(), String> {
    let valid_uuid = |value: &str| value.len() == 36 && value.chars().all(|c| c.is_ascii_hexdigit() || c == '-');
    if !valid_uuid(&value.user_id) || !valid_uuid(&value.device_id) || value.device_secret.len() < 32 || value.device_secret.len() > 256 {
        return Err("The device credential record is invalid.".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn save_device_credentials(credentials: DeviceCredentials) -> Result<(), String> {
    validate(&credentials)?;
    #[cfg(target_os = "windows")] { let value = serde_json::to_string(&credentials).map_err(|e| e.to_string())?; return entry("device-credentials")?.set_password(&value).map_err(|e| e.to_string()); }
    #[cfg(not(target_os = "windows"))] { let _ = credentials; Err("Secure device storage is supported only on Windows.".into()) }
}

#[tauri::command]
pub fn read_device_credentials() -> Result<Option<DeviceCredentials>, String> {
    #[cfg(target_os = "windows")] {
        return match entry("device-credentials")?.get_password() {
            Ok(value) => { let item: DeviceCredentials = serde_json::from_str(&value).map_err(|_| "Saved device credentials are corrupt.".to_string())?; validate(&item)?; Ok(Some(item)) },
            Err(keyring::Error::NoEntry) => Ok(None), Err(e) => Err(e.to_string()),
        };
    }
    #[cfg(not(target_os = "windows"))] { Err("Secure device storage is supported only on Windows.".into()) }
}

#[tauri::command]
pub fn clear_device_credentials() -> Result<(), String> {
    #[cfg(target_os = "windows")] { return match entry("device-credentials")?.delete_credential() { Ok(()) | Err(keyring::Error::NoEntry) => Ok(()), Err(e) => Err(e.to_string()) }; }
    #[cfg(not(target_os = "windows"))] { Err("Secure device storage is supported only on Windows.".into()) }
}

#[tauri::command]
pub fn mark_device_revoked(reason: String) -> Result<(), String> {
    let safe: String = reason.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').take(80).collect();
    let value = if safe.is_empty() { "access_revoked".to_string() } else { safe };
    #[cfg(target_os = "windows")] { return entry("device-revocation")?.set_password(&value).map_err(|e| e.to_string()); }
    #[cfg(not(target_os = "windows"))] { let _ = value; Err("Secure device storage is supported only on Windows.".into()) }
}

#[tauri::command]
pub fn clear_device_revocation() -> Result<(), String> {
    #[cfg(target_os = "windows")] {
        return match entry("device-revocation")?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        };
    }
    #[cfg(not(target_os = "windows"))] { Err("Secure device storage is supported only on Windows.".into()) }
}

#[tauri::command]
pub fn read_device_revocation() -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")] { return match entry("device-revocation")?.get_password() { Ok(v) => Ok(Some(v)), Err(keyring::Error::NoEntry) => Ok(None), Err(e) => Err(e.to_string()) }; }
    #[cfg(not(target_os = "windows"))] { Err("Secure device storage is supported only on Windows.".into()) }
}

#[tauri::command]
pub fn start_device_monitor(service_url: String, anon_key: String) -> Result<(), String> {
    if !service_url.starts_with("https://") || service_url.len() > 512 || anon_key.is_empty() || anon_key.len() > 4096 {
        return Err("The device monitoring service configuration is invalid.".into());
    }
    #[cfg(target_os = "windows")] {
        let config = DeviceServiceConfig { url: service_url.trim_end_matches('/').to_string(), anon_key };
        let encoded = serde_json::to_string(&config).map_err(|e| e.to_string())?;
        entry("device-service-config")?.set_password(&encoded).map_err(|e| e.to_string())?;
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let task_command = format!("\"{}\" --device-agent", exe.display());
        let scheduled = Command::new("schtasks").args(["/Create", "/SC", "ONLOGON", "/TN", "RayanAqua Device Access Monitor", "/TR", &task_command, "/F", "/RL", "LIMITED"])
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status()
            .map_err(|e| format!("Could not register the Windows device monitor: {e}"))?;
        if !scheduled.success() { return Err("Windows did not register the RayanAqua background access monitor.".into()); }
        let started = Command::new("schtasks").args(["/Run", "/TN", "RayanAqua Device Access Monitor"])
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status()
            .map_err(|e| format!("Could not start the Windows device monitor: {e}"))?;
        if !started.success() { return Err("Windows could not start the RayanAqua background access monitor.".into()); }
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))] { let _ = (service_url, anon_key); Err("The background device monitor is supported only on Windows.".into()) }
}

#[cfg(target_os = "windows")]
pub fn run_device_agent() -> Result<(), String> {
    let client = reqwest::blocking::Client::builder().timeout(Duration::from_secs(12)).build().map_err(|e| e.to_string())?;
    // Allow the invitation acceptance request to activate a pending project membership
    // before the first background check evaluates the account's project access.
    thread::sleep(Duration::from_secs(30));
    loop {
        let config_text = entry("device-service-config")?.get_password().map_err(|e| format!("Device service settings are unavailable: {e}"))?;
        let config: DeviceServiceConfig = serde_json::from_str(&config_text).map_err(|_| "Device service settings are corrupt.".to_string())?;
        let credentials = match entry("device-credentials")?.get_password() {
            Ok(value) => serde_json::from_str::<DeviceCredentials>(&value).map_err(|_| "Device credentials are corrupt.".to_string())?,
            Err(keyring::Error::NoEntry) => { thread::sleep(Duration::from_secs(60)); continue; },
            Err(e) => return Err(e.to_string()),
        };
        let endpoint = format!("{}/functions/v1/desktop-device-control", config.url);
        let result = client.post(endpoint).header("apikey", &config.anon_key)
            .json(&serde_json::json!({"action":"check","deviceId":credentials.device_id,"deviceSecret":credentials.device_secret}))
            .send();
        if let Ok(response) = result {
            if response.status().is_success() {
                if let Ok(body) = response.json::<serde_json::Value>() {
                    if body.get("revoked").and_then(|v| v.as_bool()) == Some(true)
                        || body.get("allowed").and_then(|v| v.as_bool()) == Some(false) {
                        let reason = body.get("reason").and_then(|v| v.as_str()).unwrap_or("access_revoked");
                        let safe: String = reason.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').take(80).collect();
                        let marker = if safe.is_empty() { "access_revoked" } else { &safe };
                        let _ = entry("device-revocation")?.set_password(marker);
                        return Ok(());
                    }
                }
            }
        }
        thread::sleep(Duration::from_secs(90));
    }
}

#[cfg(not(target_os = "windows"))]
pub fn run_device_agent() -> Result<(), String> { Err("The background device monitor is supported only on Windows.".into()) }

#[cfg(all(test, target_os = "windows"))]
mod device_access_tests {
    use super::{clear_device_credentials, clear_device_revocation, mark_device_revoked, read_device_credentials, read_device_revocation, save_device_credentials, DeviceCredentials};

    #[test]
    fn device_credentials_round_trip_in_windows_credential_manager() {
        let credentials = DeviceCredentials {
            user_id: "11111111-1111-4111-8111-111111111111".to_string(),
            device_id: "22222222-2222-4222-8222-222222222222".to_string(),
            device_secret: "synthetic-device-secret-for-windows-ci-only-0123456789".to_string(),
        };
        save_device_credentials(credentials.clone()).expect("device credentials should be stored securely");
        assert_eq!(read_device_credentials().expect("device credentials should be readable"), Some(credentials));
        clear_device_credentials().expect("device credentials should be removable");
        assert_eq!(read_device_credentials().expect("cleared credentials should be readable"), None);
    }

    #[test]
    fn revocation_marker_round_trip_in_windows_credential_manager() {
        mark_device_revoked("all_project_memberships_disabled".to_string()).expect("revocation marker should be saved");
        assert_eq!(read_device_revocation().expect("revocation marker should be readable"), Some("all_project_memberships_disabled".to_string()));
        clear_device_revocation().expect("revocation marker should be removable");
        assert_eq!(read_device_revocation().expect("cleared marker should be readable"), None);
    }
}
