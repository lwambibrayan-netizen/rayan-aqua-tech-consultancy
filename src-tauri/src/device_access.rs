use keyring::Entry;
use serde::{Deserialize, Serialize};

const SERVICE: &str = "com.rayanaqua.desktop";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCredentials {
    pub device_id: String,
    pub device_secret: String,
}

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
    let encoded = serde_json::to_string(&credentials).map_err(|error| error.to_string())?;
    entry("device-credentials")?.set_password(&encoded).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn read_device_credentials() -> Result<Option<DeviceCredentials>, String> {
    match entry("device-credentials")?.get_password() {
        Ok(value) => {
            let credentials: DeviceCredentials = serde_json::from_str(&value)
                .map_err(|_| "The saved device credentials are corrupt.".to_string())?;
            validate(&credentials)?;
            Ok(Some(credentials))
        }
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn clear_device_credentials() -> Result<(), String> {
    match entry("device-credentials")?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn mark_device_revoked(reason: String) -> Result<(), String> {
    let safe_reason: String = reason.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').take(80).collect();
    let value = if safe_reason.is_empty() { "access_revoked".to_string() } else { safe_reason };
    entry("device-revocation")?.set_password(&value).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn read_device_revocation() -> Result<Option<String>, String> {
    match entry("device-revocation")?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}
