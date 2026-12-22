#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use std::process::Command;
use tauri::{AppHandle, Manager};

#[tauri::command]
fn gis_runtime_health(app: AppHandle) -> Result<String, String> {
    let resource_dir = app.path().resource_dir().map_err(|error| error.to_string())?;
    let executable_dir = std::env::current_exe()
        .ok()
        .and_then(|path| path.parent().map(PathBuf::from));

    let mut roots = vec![
        resource_dir.join("gis-runtime"),
        resource_dir.join("resources").join("gis-runtime"),
    ];
    if let Some(dir) = executable_dir {
        roots.push(dir.join("gis-runtime"));
    }

    let candidate = roots.into_iter().find_map(|root| {
        let python = root.join("python.exe");
        let worker = root.join("worker.py");
        if python.is_file() && worker.is_file() {
            Some((root, python, worker))
        } else {
            None
        }
    });

    let Some((_root, python, worker)) = candidate else {
        return Ok(r#"{"available":false,"error":"The packaged PyQGIS runtime has not been installed."}"#.to_string());
    };

    let output = Command::new(python)
        .arg(worker)
        .arg("--health-check")
        .output()
        .map_err(|error| format!("Could not start the local PyQGIS worker: {error}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if stdout.is_empty() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("The PyQGIS worker returned no health report: {stderr}"));
    }
    Ok(stdout)
}


#[tauri::command]
fn save_offline_grant(grant: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let entry = keyring::Entry::new("com.rayanaqua.desktop", "offline-grant")
            .map_err(|error| error.to_string())?;
        entry.set_password(&grant).map_err(|error| error.to_string())?;
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = grant;
        Err("Secure offline grants are currently supported only on Windows.".to_string())
    }
}

#[tauri::command]
fn read_offline_grant() -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        let entry = keyring::Entry::new("com.rayanaqua.desktop", "offline-grant")
            .map_err(|error| error.to_string())?;
        return match entry.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        };
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Secure offline grants are currently supported only on Windows.".to_string())
    }
}

#[tauri::command]
fn clear_offline_grant() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let entry = keyring::Entry::new("com.rayanaqua.desktop", "offline-grant")
            .map_err(|error| error.to_string())?;
        return match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        };
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Secure offline grants are currently supported only on Windows.".to_string())
    }
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![gis_runtime_health, save_offline_grant, read_offline_grant, clear_offline_grant])
        .run(tauri::generate_context!())
        .expect("RayanAqua desktop runtime failed to start");
}
