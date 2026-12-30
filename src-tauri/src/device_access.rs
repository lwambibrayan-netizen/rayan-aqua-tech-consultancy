use serde::{Deserialize, Serialize};
#[cfg(target_os = "windows")]
use keyring::Entry;

const SERVICE: &str = "com.rayanaqua.desktop";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCredentials {
    pub device_id: String,
    pub device_secret: String,
}

#[cfg(target_os = "windows")]
fn entry(name: &str) -> Result<Entry, String> {
    Entry::new(SERVICE, name).map_err(|error| error.to_string())
}

fn validate(value: &DeviceCredentials) -> Result<(), String> {
    let uuid = value.device_id.len() == 36
        && value.device_id.chars().all(|c| c.is_ascii_hexdigit() || c == '-');
    if !uuid || value.device_secret.len() < 32 || value.device_secret.len() > 256 {
        return Err("The device credential record is invalid.".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn save_device_credentials(credentials: DeviceCredentials) -> Result<(), String> {
    validate(&credentials)?;
    #[cfg(target_os = "windows")]
    {
        let encoded = serde_json::to_string(&credentials).map_err(|error| error.to_string())?;
        return entry("device-credentials")?.set_password(&encoded).map_err(|error| error.to_string());
    }
    #[cfg(not(target_os = "windows"))]
    { let _ = credentials; Err("Secure device storage is supported only on Windows.".to_string()) }
}

#[tauri::command]
pub fn read_device_credentials() -> Result<Option<DeviceCredentials>, String> {
    #[cfg(target_os = "windows")]
    {
        return match entry("device-credentials")?.get_password() {
            Ok(value) => {
                let credentials: DeviceCredentials = serde_json::from_str(&value)
                    .map_err(|_| "The saved device credentials are corrupt.".to_string())?;
                validate(&credentials)?;
                Ok(Some(credentials))
            }
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        };
    }
    #[cfg(not(target_os = "windows"))]
    { Err("Secure device storage is supported only on Windows.".to_string()) }
}

#[tauri::command]
pub fn clear_device_credentials() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        return match entry("device-credentials")?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        };
    }
    #[cfg(not(target_os = "windows"))]
    { Err("Secure device storage is supported only on Windows.".to_string()) }
}

#[tauri::command]
pub fn mark_device_revoked(reason: String) -> Result<(), String> {
    let safe_reason: String = reason.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').take(80).collect();
    let value = if safe_reason.is_empty() { "access_revoked".to_string() } else { safe_reason };
    #[cfg(target_os = "windows")]
    { return entry("device-revocation")?.set_password(&value).map_err(|error| error.to_string()); }
    #[cfg(not(target_os = "windows"))]
    { let _ = value; Err("Secure device storage is supported only on Windows.".to_string()) }
}

#[tauri::command]
pub fn read_device_revocation() -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        return match entry("device-revocation")?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        };
    }
    #[cfg(not(target_os = "windows"))]
    { Err("Secure device storage is supported only on Windows.".to_string()) }
}
