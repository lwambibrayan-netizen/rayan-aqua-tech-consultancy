#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::Engine;
use std::net::TcpListener;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};

struct GisWorkerProcess {
    child: Child,
    port: u16,
    api_key: String,
}

#[derive(Default)]
struct AppState {
    gis_worker: Mutex<Option<GisWorkerProcess>>,
}

impl Drop for AppState {
    fn drop(&mut self) {
        if let Ok(worker) = self.gis_worker.get_mut() {
            if let Some(mut process) = worker.take() {
                let _ = process.child.kill();
                let _ = process.child.wait();
            }
        }
    }
}

fn gis_runtime_root(app: &AppHandle) -> Result<PathBuf, String> {
    let resource_dir = app.path().resource_dir().map_err(|error| error.to_string())?;
    let executable_dir = std::env::current_exe()
        .ok()
        .and_then(|path| path.parent().map(PathBuf::from));
    let mut candidates = vec![
        resource_dir.join("gis-runtime"),
        resource_dir.join("resources").join("gis-runtime"),
    ];
    if let Some(dir) = executable_dir {
        candidates.push(dir.join("gis-runtime"));
    }
    candidates
        .into_iter()
        .find(|root| root.join("python.exe").is_file() && root.join("app.py").is_file())
        .ok_or_else(|| "The packaged local PyQGIS runtime is not installed with this desktop build.".to_string())
}

async fn ensure_gis_worker(app: &AppHandle, state: &AppState) -> Result<(u16, String), String> {
    let mut guard = state.gis_worker.lock().map_err(|_| "The local GIS worker state is unavailable.".to_string())?;
    if let Some(worker) = guard.as_mut() {
        if worker.child.try_wait().map_err(|error| error.to_string())?.is_none() {
            let result = (worker.port, worker.api_key.clone());
            drop(guard);
            return Ok(result);
        }
        *guard = None;
    }

    let root = gis_runtime_root(app)?;
    let python = root.join("python.exe");
    let server = root.join("app.py");
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|error| format!("Could not reserve a local GIS port: {error}"))?;
    let port = listener.local_addr().map_err(|error| error.to_string())?.port();
    drop(listener);
    let api_key = uuid::Uuid::new_v4().to_string();
    let qgis_prefix = root.join("Library").join("apps").join("qgis");
    let gdal_data = root.join("Library").join("share").join("gdal");
    let proj_data = root.join("Library").join("share").join("proj");
    let qt_plugins = root.join("Library").join("plugins");

    let mut path_entries = vec![
        root.clone(),
        root.join("Scripts"),
        root.join("Library").join("bin"),
        root.join("Library").join("apps").join("qgis").join("bin"),
    ];
    if let Some(existing) = std::env::var_os("PATH") {
        path_entries.extend(std::env::split_paths(&existing));
    }
    let joined_path = std::env::join_paths(path_entries).map_err(|error| error.to_string())?;

    let child = Command::new(&python)
        .arg(&server)
        .current_dir(&root)
        .env("PORT", port.to_string())
        .env("PYQGIS_API_KEY", &api_key)
        .env("RAYANAQUA_LOCAL_WORKER", "1")
        .env("QGIS_PREFIX_PATH", qgis_prefix)
        .env("GDAL_DATA", gdal_data)
        .env("PROJ_LIB", proj_data)
        .env("QT_PLUGIN_PATH", qt_plugins)
        .env("QT_QPA_PLATFORM", "offscreen")
        .env("PATH", joined_path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| format!("Could not start the packaged PyQGIS runtime: {error}"))?;

    *guard = Some(GisWorkerProcess { child, port, api_key: api_key.clone() });
    drop(guard);

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(1))
        .build()
        .map_err(|error| error.to_string())?;
    let health_url = format!("http://127.0.0.1:{port}/health");
    for _ in 0..60 {
        let alive = {
            let mut guard = state.gis_worker.lock().map_err(|_| "The local GIS worker state is unavailable.".to_string())?;
            if let Some(worker) = guard.as_mut() {
                worker.child.try_wait().map_err(|error| error.to_string())?.is_none()
            } else {
                false
            }
        };
        if !alive {
            return Err("The local PyQGIS worker stopped during startup. Check the bundled QGIS runtime.".to_string());
        }
        if let Ok(response) = client.get(&health_url)
            .header("Authorization", format!("Bearer {api_key}"))
            .send()
            .await
        {
            if response.status().is_success() {
                return Ok((port, api_key));
            }
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    Err("The local PyQGIS worker did not become ready within 30 seconds.".to_string())
}

#[tauri::command]
async fn gis_runtime_health(app: AppHandle, state: State<'_, AppState>) -> Result<String, String> {
    let (port, api_key) = ensure_gis_worker(&app, state.inner()).await?;
    let response = reqwest::Client::new()
        .get(format!("http://127.0.0.1:{port}/health"))
        .header("Authorization", format!("Bearer {api_key}"))
        .send()
        .await
        .map_err(|error| format!("Could not query the local PyQGIS worker: {error}"))?;
    let status = response.status();
    let body = response.text().await.map_err(|error| error.to_string())?;
    if !status.is_success() {
        return Err(format!("Local PyQGIS health check returned HTTP {status}: {body}"));
    }
    Ok(body)
}

#[tauri::command]
async fn gis_runtime_request(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    method: String,
    body: String,
) -> Result<String, String> {
    let route = path.split('?').next().unwrap_or("");
    let method = method.to_uppercase();
    let allowed_post = matches!(route,
        "/gis/import" | "/gis/export" | "/crs/transform" |
        "/terrain/status" | "/terrain/grid" | "/terrain/least-cost" |
        "/terrain/profile" | "/terrain/compare" | "/terrain/contours" |
        "/terrain/slope" | "/terrain/analyze"
    );
    let allowed_get = route == "/terrain/outputs" || route.starts_with("/terrain/outputs/");
    if !((method == "POST" && allowed_post) || (method == "GET" && allowed_get)) {
        return Err("The requested local GIS operation is not allowed.".to_string());
    }
    let (port, api_key) = ensure_gis_worker(&app, state.inner()).await?;
    let client = reqwest::Client::new();
    let url = format!("http://127.0.0.1:{port}{path}");
    let mut request = if method == "GET" { client.get(url) } else {
        client.post(url).header("Content-Type", "application/json").body(body)
    };
    let response = request
        .header("Authorization", format!("Bearer {api_key}"))
        .send()
        .await
        .map_err(|error| format!("Could not reach the local PyQGIS worker: {error}"))?;
    let status = response.status();
    let payload = response.text().await.map_err(|error| error.to_string())?;
    if !status.is_success() {
        return Err(payload);
    }
    Ok(payload)
}

#[tauri::command]
async fn gis_runtime_download(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<String, String> {
    let route = path.split('?').next().unwrap_or("");
    if !route.starts_with("/terrain/outputs/") {
        return Err("The requested local GIS download is not allowed.".to_string());
    }
    let (port, api_key) = ensure_gis_worker(&app, state.inner()).await?;
    let response = reqwest::Client::new()
        .get(format!("http://127.0.0.1:{port}{path}"))
        .header("Authorization", format!("Bearer {api_key}"))
        .send()
        .await
        .map_err(|error| format!("Could not reach the local PyQGIS worker: {error}"))?;
    let status = response.status();
    if !status.is_success() {
        return Err(response.text().await.unwrap_or_else(|_| format!("Local GIS download failed with HTTP {status}.")));
    }
    let mime_type = response.headers().get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok()).unwrap_or("application/octet-stream").to_string();
    let disposition = response.headers().get(reqwest::header::CONTENT_DISPOSITION)
        .and_then(|value| value.to_str().ok()).unwrap_or("");
    let filename = disposition.split("filename=").nth(1)
        .map(|value| value.trim().trim_matches('"').to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "rayanaqua-terrain-output".to_string());
    let bytes = response.bytes().await.map_err(|error| error.to_string())?;
    let payload = serde_json::json!({
        "filename": filename,
        "mimeType": mime_type,
        "fileBase64": base64::engine::general_purpose::STANDARD.encode(bytes),
    });
    Ok(payload.to_string())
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
        Err("Secure offline sessions are currently supported only on Windows.".to_string())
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
        Err("Secure offline sessions are currently supported only on Windows.".to_string())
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
        Err("Secure offline sessions are currently supported only on Windows.".to_string())
    }
}

fn main() {
    tauri::Builder::default()
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            gis_runtime_health,
            gis_runtime_request,
            gis_runtime_download,
            save_offline_grant,
            read_offline_grant,
            clear_offline_grant
        ])
        .run(tauri::generate_context!())
        .expect("RayanAqua desktop runtime failed to start");
}
