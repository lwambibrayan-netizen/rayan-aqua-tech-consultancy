#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::Engine;
use ed25519_dalek::{Signature, VerifyingKey};
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::net::TcpListener;
use std::path::Path;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};

#[derive(serde::Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UpdateChunk {
    url: String,
    sha256: String,
    size: u64,
}

struct GisWorkerProcess {
    child: Child,
    port: u16,
    api_key: String,
}

#[derive(Default)]
struct AppState {
    gis_worker: Mutex<Option<GisWorkerProcess>>,
}

fn verify_signed_manifest_payload_with_key(
    payload_b64: &str,
    signature_b64: &str,
    public_key_b64: &str,
) -> Result<(Vec<u8>, serde_json::Value), String> {
    let public_key_bytes = base64::engine::general_purpose::STANDARD
        .decode(public_key_b64.trim())
        .map_err(|_| "The embedded desktop update public key is invalid.".to_string())?;
    let public_key_array: [u8; 32] = public_key_bytes.as_slice().try_into()
        .map_err(|_| "The embedded desktop update public key must be 32 bytes.".to_string())?;
    let verifying_key = VerifyingKey::from_bytes(&public_key_array)
        .map_err(|_| "The embedded desktop update public key could not be loaded.".to_string())?;
    let signature_bytes = base64::engine::general_purpose::STANDARD
        .decode(signature_b64.trim())
        .map_err(|_| "The release manifest signature is not valid base64.".to_string())?;
    let signature = Signature::from_slice(&signature_bytes)
        .map_err(|_| "The release manifest signature has an invalid length.".to_string())?;
    let payload = base64::engine::general_purpose::STANDARD
        .decode(payload_b64.trim())
        .map_err(|_| "The signed release manifest payload is not valid base64.".to_string())?;
    verifying_key.verify_strict(&payload, &signature)
        .map_err(|_| "The release manifest signature is invalid. The update was rejected.".to_string())?;
    let value: serde_json::Value = serde_json::from_slice(&payload)
        .map_err(|_| "The signed release manifest payload is not valid JSON.".to_string())?;
    Ok((payload, value))
}

fn verify_signed_manifest_payload(payload_b64: &str, signature_b64: &str) -> Result<(Vec<u8>, serde_json::Value), String> {
    let public_key_b64 = option_env!("RAYANAQUA_UPDATE_PUBLIC_KEY")
        .ok_or_else(|| "Desktop update signing is not configured in this build. Updates are disabled.".to_string())?;
    verify_signed_manifest_payload_with_key(payload_b64, signature_b64, public_key_b64)
}

#[cfg(test)]
mod update_signature_tests {
    use super::verify_signed_manifest_payload_with_key;
    use base64::Engine;
    use ed25519_dalek::{Signer, SigningKey};

    #[test]
    fn accepts_a_valid_ed25519_preview_manifest() {
        let signing_key = SigningKey::from_bytes(&[42_u8; 32]);
        let payload = br#"{"productId":"com.rayanaqua.desktop","channel":"preview","version":"0.1.1"}"#;
        let payload_b64 = base64::engine::general_purpose::STANDARD.encode(payload);
        let signature = signing_key.sign(payload);
        let signature_b64 = base64::engine::general_purpose::STANDARD.encode(signature.to_bytes());
        let public_key_b64 = base64::engine::general_purpose::STANDARD.encode(signing_key.verifying_key().to_bytes());

        let (verified, value) = verify_signed_manifest_payload_with_key(&payload_b64, &signature_b64, &public_key_b64)
            .expect("a correctly signed manifest should verify");
        assert_eq!(verified, payload);
        assert_eq!(value["productId"], "com.rayanaqua.desktop");
        assert_eq!(value["channel"], "preview");
    }

    #[test]
    fn rejects_a_tampered_manifest_payload() {
        let signing_key = SigningKey::from_bytes(&[42_u8; 32]);
        let original = br#"{"productId":"com.rayanaqua.desktop","channel":"preview"}"#;
        let tampered = br#"{"productId":"com.example.other","channel":"preview"}"#;
        let payload_b64 = base64::engine::general_purpose::STANDARD.encode(tampered);
        let signature = signing_key.sign(original);
        let signature_b64 = base64::engine::general_purpose::STANDARD.encode(signature.to_bytes());
        let public_key_b64 = base64::engine::general_purpose::STANDARD.encode(signing_key.verifying_key().to_bytes());

        assert!(verify_signed_manifest_payload_with_key(&payload_b64, &signature_b64, &public_key_b64).is_err());
    }
}

#[tauri::command]
fn verify_update_manifest(payload: String, signature: String) -> Result<String, String> {
    let (bytes, _) = verify_signed_manifest_payload(&payload, &signature)?;
    String::from_utf8(bytes).map_err(|_| "The signed release manifest is not UTF-8.".to_string())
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
    // Never retain a std::sync::MutexGuard across an await point: Tauri commands
    // require Send futures. Keep every worker-state access in a short sync block.
    let existing = {
        let mut guard = state.gis_worker.lock()
            .map_err(|_| "The local GIS worker state is unavailable.".to_string())?;
        // Child::try_wait requires a mutable borrow and cannot run in a Rust
        // match guard. Check liveness first, then borrow the stored metadata.
        let worker_running = match guard.as_mut() {
            Some(worker) => worker.child.try_wait()
                .map_err(|error| error.to_string())?.is_none(),
            None => false,
        };
        if worker_running {
            guard.as_ref().map(|worker| (worker.port, worker.api_key.clone()))
        } else {
            *guard = None;
            None
        }
    };
    if let Some(existing) = existing {
        return Ok(existing);
    }

    let root = gis_runtime_root(app)?;
    let python = root.join("python.exe");
    let server = root.join("app.py");
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .map_err(|error| format!("Could not reserve a local GIS port: {error}"))?;
    let port = listener.local_addr().map_err(|error| error.to_string())?.port();
    drop(listener);
    let api_key = uuid::Uuid::new_v4().to_string();
    let library = root.join("Library");
    let qgis_prefix = library.clone();
    let gdal_data = library.join("share").join("gdal");
    let proj_data = library.join("share").join("proj");
    let gdal_driver_path = library.join("lib").join("gdalplugins");
    let geotiff_csv = library.join("share").join("epsg_csv");
    let qt_plugin_paths = vec![library.join("qtplugins"), library.join("plugins")];
    let python_paths = vec![library.join("python"), library.join("python").join("plugins")];
    let qt_plugins = std::env::join_paths(qt_plugin_paths).map_err(|error| error.to_string())?;
    let python_path = std::env::join_paths(python_paths).map_err(|error| error.to_string())?;

    let mut path_entries = vec![root.clone(), root.join("Scripts"), library.join("bin")];
    if let Some(existing) = std::env::var_os("PATH") {
        path_entries.extend(std::env::split_paths(&existing));
    }
    let joined_path = std::env::join_paths(path_entries).map_err(|error| error.to_string())?;

    let log_root = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("RayanAqua")
        .join("logs");
    fs::create_dir_all(&log_root)
        .map_err(|error| format!("Could not create the local GIS log folder: {error}"))?;
    let log_file = OpenOptions::new().create(true).append(true)
        .open(log_root.join("gis-worker.log"))
        .map_err(|error| format!("Could not open the local GIS worker log: {error}"))?;
    let error_log = log_file.try_clone().map_err(|error| error.to_string())?;

    let child = Command::new(&python)
        .arg(&server)
        .current_dir(&root)
        .env("PORT", port.to_string())
        .env("PYQGIS_API_KEY", &api_key)
        .env("RAYANAQUA_LOCAL_WORKER", "1")
        .env("QGIS_PREFIX_PATH", qgis_prefix)
        .env("GDAL_DATA", gdal_data)
        .env("PROJ_LIB", &proj_data)
        .env("PROJ_DATA", &proj_data)
        .env("GDAL_DRIVER_PATH", gdal_driver_path)
        .env("GEOTIFF_CSV", geotiff_csv)
        .env("PYTHONPATH", python_path)
        .env("QT_PLUGIN_PATH", qt_plugins)
        .env("QT_QPA_PLATFORM", "offscreen")
        .env("PATH", joined_path)
        .stdin(Stdio::null())
        .stdout(Stdio::from(log_file))
        .stderr(Stdio::from(error_log))
        .spawn()
        .map_err(|error| format!("Could not start the packaged PyQGIS runtime: {error}"))?;

    // Another concurrent command may have started the worker while this one
    // was spawning. Keep one process and terminate the redundant child.
    let mut child = Some(child);
    let selected = {
        let mut guard = state.gis_worker.lock()
            .map_err(|_| "The local GIS worker state is unavailable.".to_string())?;
        if let Some(worker) = guard.as_mut() {
            if worker.child.try_wait().map_err(|error| error.to_string())?.is_none() {
                Some((worker.port, worker.api_key.clone()))
            } else {
                *guard = Some(GisWorkerProcess {
                    child: child.take().expect("new GIS worker child is available"),
                    port,
                    api_key: api_key.clone(),
                });
                None
            }
        } else {
            *guard = Some(GisWorkerProcess {
                child: child.take().expect("new GIS worker child is available"),
                port,
                api_key: api_key.clone(),
            });
            None
        }
    };
    if let Some(mut redundant) = child {
        let _ = redundant.kill();
        let _ = redundant.wait();
    }
    if let Some(existing) = selected {
        return Ok(existing);
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(1))
        .build()
        .map_err(|error| error.to_string())?;
    let health_url = format!("http://127.0.0.1:{port}/health");
    for _ in 0..60 {
        let alive = {
            let mut guard = state.gis_worker.lock()
                .map_err(|_| "The local GIS worker state is unavailable.".to_string())?;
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
    let request = if method == "GET" { client.get(url) } else {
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

fn find_update_package_root(root: &Path) -> Option<std::path::PathBuf> {
    if root.join("install.ps1").is_file()
        && root.join("rayanaqua-desktop.exe").is_file()
        && root.join("MicrosoftEdgeWebView2RuntimeInstallerX64.exe").is_file()
        && root.join("gis-runtime").join("python.exe").is_file()
    {
        return Some(root.to_path_buf());
    }
    let entries = fs::read_dir(root).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir()
            && path.join("install.ps1").is_file()
            && path.join("rayanaqua-desktop.exe").is_file()
            && path.join("MicrosoftEdgeWebView2RuntimeInstallerX64.exe").is_file()
            && path.join("gis-runtime").join("python.exe").is_file()
        {
            return Some(path);
        }
    }
    None
}

#[tauri::command]
async fn download_and_install_update(
    app: AppHandle,
    chunks: Vec<UpdateChunk>,
    sha256: String,
    size: u64,
    version: String,
    channel: String,
    commit_sha: String,
    manifest_payload: String,
    manifest_signature: String,
) -> Result<(), String> {
    let (_, manifest) = verify_signed_manifest_payload(&manifest_payload, &manifest_signature)?;
    if manifest.get("available").and_then(|value| value.as_bool()) != Some(true)
        || manifest.get("productId").and_then(|value| value.as_str()) != Some("com.rayanaqua.desktop")
        || manifest.get("platform").and_then(|value| value.as_str()) != Some("windows-x64")
        || manifest.get("artifactChunks").and_then(|value| serde_json::from_value::<Vec<UpdateChunk>>(value.clone()).ok()).map(|items| items.len()) != Some(chunks.len())
        || manifest.get("sha256").and_then(|value| value.as_str()).map(|value| value.to_lowercase()) != Some(sha256.to_lowercase())
        || manifest.get("size").and_then(|value| value.as_u64()) != Some(size)
        || manifest.get("version").and_then(|value| value.as_str()) != Some(version.as_str())
        || manifest.get("channel").and_then(|value| value.as_str()) != Some(channel.as_str())
        || manifest.get("commitSha").and_then(|value| value.as_str()) != Some(commit_sha.as_str())
        || manifest.get("available").and_then(|value| value.as_bool()) != Some(true)
    {
        return Err("The requested update details do not match the release manifest.".to_string());
    }
    if chunks.len() < 2 || chunks.len() > 32 {
        return Err("The update must contain between 2 and 32 verified package chunks.".to_string());
    }
    let manifest_chunks = manifest.get("artifactChunks").and_then(|value| value.as_array())
        .ok_or_else(|| "The signed manifest has no package chunks.".to_string())?;
    if manifest_chunks.len() != chunks.len() {
        return Err("The package chunk list does not match the signed manifest.".to_string());
    }
    for (index, chunk) in chunks.iter().enumerate() {
        let signed = &manifest_chunks[index];
        if !chunk.url.starts_with("https://github.com/lwambibrayan-netizen/rayan-aqua-tech-consultancy/releases/download/")
            || signed.get("url").and_then(|v| v.as_str()) != Some(chunk.url.as_str())
            || signed.get("sha256").and_then(|v| v.as_str()).map(|v| v.to_lowercase()) != Some(chunk.sha256.to_lowercase())
            || signed.get("size").and_then(|v| v.as_u64()) != Some(chunk.size)
            || chunk.size == 0 || chunk.size > 1_000_000_000
            || chunk.sha256.len() != 64 || !chunk.sha256.chars().all(|v| v.is_ascii_hexdigit()) {
            return Err(format!("Update chunk {} does not match its signed manifest entry.", index + 1));
        }
    }
    if chunks.iter().map(|chunk| chunk.size).sum::<u64>() != size || size > 8_000_000_000 {
        return Err("The signed update chunk sizes do not match the full package size.".to_string());
    }
    if sha256.len() != 64 || !sha256.chars().all(|character| character.is_ascii_hexdigit()) {
        return Err("The update manifest contains an invalid SHA-256 checksum.".to_string());
    }
    if size == 0 || size > 8_000_000_000 {
        return Err("The update package size is outside the supported range.".to_string());
    }
    if version.split('.').count() != 3 || !version.split('.').all(|part| part.parse::<u64>().is_ok()) {
        return Err("The update version is not a valid numeric semantic version.".to_string());
    }
    if !matches!(channel.as_str(), "preview" | "stable" | "emergency") {
        return Err("The update channel is not supported.".to_string());
    }
    if commit_sha.len() != 40 || !commit_sha.chars().all(|character| character.is_ascii_hexdigit()) {
        return Err("The update commit identifier is invalid.".to_string());
    }

    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::limited(5))
        .timeout(Duration::from_secs(1800))
        .build()
        .map_err(|error| error.to_string())?;
    let staging = std::env::temp_dir().join(format!("rayanaqua-update-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&staging).map_err(|error| error.to_string())?;
    let archive_path = staging.join("package.zip");
    let mut archive_file = File::create(&archive_path).map_err(|error| error.to_string())?;
    let mut full_hasher = Sha256::new();
    let mut downloaded = 0_u64;
    for (index, chunk) in chunks.iter().enumerate() {
        let mut response = client.get(&chunk.url).send().await
            .map_err(|error| format!("Could not download update chunk {}: {error}", index + 1))?;
        if !response.status().is_success() {
            return Err(format!("Update chunk {} returned HTTP {}.", index + 1, response.status()));
        }
        if response.content_length().is_some_and(|length| length != chunk.size) {
            return Err(format!("Update chunk {} has an unexpected content length.", index + 1));
        }
        let mut chunk_hasher = Sha256::new();
        let mut chunk_size = 0_u64;
        while let Some(bytes) = response.chunk().await.map_err(|error| error.to_string())? {
            chunk_size += bytes.len() as u64;
            downloaded += bytes.len() as u64;
            if chunk_size > chunk.size || downloaded > size {
                return Err("The downloaded update exceeded its signed size.".to_string());
            }
            chunk_hasher.update(&bytes);
            full_hasher.update(&bytes);
            archive_file.write_all(&bytes).map_err(|error| error.to_string())?;
        }
        if chunk_size != chunk.size || format!("{:x}", chunk_hasher.finalize()).to_lowercase() != chunk.sha256.to_lowercase() {
            return Err(format!("Update chunk {} failed its size or SHA-256 verification.", index + 1));
        }
    }
    archive_file.sync_all().map_err(|error| error.to_string())?;
    drop(archive_file);
    if downloaded != size || format!("{:x}", full_hasher.finalize()).to_lowercase() != sha256.to_lowercase() {
        return Err("The assembled update package failed its full size or SHA-256 verification.".to_string());
    }

    let extraction = staging.join("extracted");
    fs::create_dir_all(&extraction).map_err(|error| error.to_string())?;
    let mut zip = zip::ZipArchive::new(File::open(&archive_path).map_err(|error| error.to_string())?)
        .map_err(|error| format!("The update package is not a valid ZIP archive: {error}"))?;
    let mut expanded_size = 0_u64;
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index).map_err(|error| error.to_string())?;
        let relative = entry.enclosed_name().ok_or_else(|| "The update package contains an unsafe file path.".to_string())?.to_path_buf();
        expanded_size = expanded_size.saturating_add(entry.size());
        if expanded_size > 8_000_000_000 {
            return Err("The expanded update package exceeds the safety limit.".to_string());
        }
        let output = extraction.join(relative);
        if entry.is_dir() {
            fs::create_dir_all(&output).map_err(|error| error.to_string())?;
        } else {
            if let Some(parent) = output.parent() {
                fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            let mut file = File::create(&output).map_err(|error| error.to_string())?;
            io::copy(&mut entry, &mut file).map_err(|error| error.to_string())?;
        }
    }
    let package_root = find_update_package_root(&extraction)
        .ok_or_else(|| "The update package is missing the desktop executable, GIS runtime or installer script.".to_string())?;
    if !package_root.join("gis-runtime").join("app.py").is_file()
        || !package_root.join("gis-runtime").join("worker.py").is_file()
    {
        return Err("The update package is missing required PyQGIS worker files.".to_string());
    }
    let metadata_text = fs::read_to_string(package_root.join("build-metadata.json"))
        .map_err(|error| format!("The update package has no build metadata: {error}"))?;
    let metadata: serde_json::Value = serde_json::from_str(&metadata_text)
        .map_err(|error| format!("The update package build metadata is invalid: {error}"))?;
    if metadata.get("productId").and_then(|value| value.as_str()) != Some("com.rayanaqua.desktop")
        || metadata.get("version").and_then(|value| value.as_str()) != Some(version.as_str())
        || metadata.get("channel").and_then(|value| value.as_str()) != Some(channel.as_str())
        || metadata.get("commitSha").and_then(|value| value.as_str()) != Some(commit_sha.as_str())
    {
        return Err("The update package identity, version or channel does not match its release manifest.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        let script = package_root.join("install.ps1");
        let parent_pid = std::process::id().to_string();
        Command::new("powershell.exe")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(script)
            .arg("-LaunchedFromUpdater")
            .arg("-ParentPid")
            .arg(parent_pid)
            .current_dir(&package_root)
            .spawn()
            .map_err(|error| format!("The verified update could not start its installer: {error}"))?;
        app.exit(0);
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Err("Automatic desktop updates are currently supported only on Windows.".to_string())
    }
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

fn validate_auth_storage_key(key: &str) -> Result<(), String> {
    if !key.starts_with("sb-") || key.len() > 128
        || !key.chars().all(|character| character.is_ascii_alphanumeric() || character == '-')
    {
        return Err("The Supabase auth storage key is invalid.".to_string());
    }
    Ok(())
}

// Windows Credential Manager limits each credential blob. Store larger Supabase
// sessions as bounded chunks, and publish the manifest only after every chunk is
// safely written. Every chunk remains protected by Windows Credential Manager.
#[cfg(target_os = "windows")]
fn auth_credential_entry(username: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new("com.rayanaqua.desktop", username).map_err(|error| error.to_string())
}

#[cfg(target_os = "windows")]
fn read_auth_credential(username: &str) -> Result<Option<String>, String> {
    let entry = auth_credential_entry(username)?;
    match entry.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(target_os = "windows")]
fn delete_auth_credential(username: &str) -> Result<(), String> {
    let entry = auth_credential_entry(username)?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn save_auth_storage(key: String, value: String) -> Result<(), String> {
    validate_auth_storage_key(&key)?;
    if value.len() > 64 * 1024 {
        return Err("The Supabase session exceeds the supported secure-storage size.".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        const CHUNK_BYTES: usize = 512;
        let mut chunks: Vec<String> = Vec::new();
        let mut current = String::new();
        for character in value.chars() {
            if current.len() + character.len_utf8() > CHUNK_BYTES {
                chunks.push(std::mem::take(&mut current));
            }
            current.push(character);
        }
        if !current.is_empty() || chunks.is_empty() {
            chunks.push(current);
        }
        let generation = uuid::Uuid::new_v4().to_string();
        for (index, chunk) in chunks.iter().enumerate() {
            let username = format!("supabase:{key}:v2:{generation}:{index}");
            auth_credential_entry(&username)?.set_password(chunk)
                .map_err(|error| format!("Could not securely save Supabase session chunk: {error}"))?;
        }
        let manifest = format!("{generation}:{}", chunks.len());
        auth_credential_entry(&format!("supabase:{key}:manifest"))?.set_password(&manifest)
            .map_err(|error| format!("Could not finish saving the secure Supabase session: {error}"))?;
        delete_auth_credential(&format!("supabase:{key}"))?;
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = value;
        Err("Secure Supabase session storage is currently supported only on Windows.".to_string())
    }
}

#[tauri::command]
fn read_auth_storage(key: String) -> Result<Option<String>, String> {
    validate_auth_storage_key(&key)?;
    #[cfg(target_os = "windows")]
    {
        if let Some(manifest) = read_auth_credential(&format!("supabase:{key}:manifest"))? {
            let (generation, count_text) = manifest.split_once(':')
                .ok_or_else(|| "The secure Supabase session index is invalid.".to_string())?;
            if generation.len() != 36 || !generation.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
                return Err("The secure Supabase session index is invalid.".to_string());
            }
            let count: usize = count_text.parse()
                .map_err(|_| "The secure Supabase session index is invalid.".to_string())?;
            if count == 0 || count > 128 {
                return Err("The secure Supabase session index is outside the supported range.".to_string());
            }
            let mut value = String::new();
            for index in 0..count {
                let username = format!("supabase:{key}:v2:{generation}:{index}");
                let chunk = read_auth_credential(&username)?
                    .ok_or_else(|| "A secure Supabase session part is missing. Sign in again.".to_string())?;
                value.push_str(&chunk);
            }
            return Ok(Some(value));
        }
        // Read sessions created by the previous MSI version.
        return read_auth_credential(&format!("supabase:{key}"));
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Secure Supabase session storage is currently supported only on Windows.".to_string())
    }
}

#[tauri::command]
fn clear_auth_storage(key: String) -> Result<(), String> {
    validate_auth_storage_key(&key)?;
    #[cfg(target_os = "windows")]
    {
        let manifest_username = format!("supabase:{key}:manifest");
        if let Some(manifest) = read_auth_credential(&manifest_username)? {
            if let Some((generation, count_text)) = manifest.split_once(':') {
                if let Ok(count) = count_text.parse::<usize>() {
                    if generation.len() == 36 && count <= 128 {
                        for index in 0..count {
                            delete_auth_credential(&format!("supabase:{key}:v2:{generation}:{index}"))?;
                        }
                    }
                }
            }
        }
        delete_auth_credential(&manifest_username)?;
        delete_auth_credential(&format!("supabase:{key}"))?;
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Secure Supabase session storage is currently supported only on Windows.".to_string())
    }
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
fn mark_update_healthy() -> Result<(), String> {
    let data_root = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("RayanAqua");
    let marker = data_root.join("update-pending.json");
    if marker.exists() {
        fs::remove_file(marker).map_err(|error| format!("Could not clear the update health marker: {error}"))?;
    }
    Ok(())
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
        .setup(|app| {
            // Fit the initial desktop window to the monitor's usable work area.
            // Monitor sizes are physical pixels, so keep all calculations in that space
            // to account for Windows display scaling correctly.
            if let Some(window) = app.get_webview_window("main") {
                let monitor = window.current_monitor()?.or(window.primary_monitor()?);
                if let Some(monitor) = monitor {
                    let work_area = monitor.work_area();
                    let work_size = work_area.size;
                    let work_position = work_area.position;
                    let scale = monitor.scale_factor().max(1.0);

                    let target_width = ((work_size.width as f64) * 0.94)
                        .min(1440.0 * scale)
                        .max(1.0) as u32;
                    let target_height = ((work_size.height as f64) * 0.92)
                        .min(900.0 * scale)
                        .max(1.0) as u32;
                    let minimum_width = ((work_size.width as f64) * 0.65)
                        .min(900.0 * scale)
                        .max(1.0) as u32;
                    let minimum_height = ((work_size.height as f64) * 0.65)
                        .min(600.0 * scale)
                        .max(1.0) as u32;

                    window.set_min_size(Some(tauri::PhysicalSize::new(
                        minimum_width.min(target_width),
                        minimum_height.min(target_height),
                    )))?;
                    window.set_size(tauri::PhysicalSize::new(target_width, target_height))?;

                    let x = work_position.x
                        + ((work_size.width.saturating_sub(target_width)) / 2) as i32;
                    // Tauri's requested height sizes the WebView content area. On Windows,
                    // the visible DWM frame also includes the title bar/non-client area
                    // (about 32 physical pixels at 100% scaling). Offset by half of that
                    // frame before centering so the *visible* window, not just its content,
                    // is centered inside the monitor work area.
                    let vertical_frame_compensation = (16.0 * scale).round() as i32;
                    let y = work_position.y
                        + ((work_size.height.saturating_sub(target_height)) / 2) as i32
                        - vertical_frame_compensation;
                    window.set_position(tauri::PhysicalPosition::new(x, y))?;
                }
            }
            Ok(())
        })
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            gis_runtime_health,
            gis_runtime_request,
            gis_runtime_download,
            download_and_install_update,
            verify_update_manifest,
            save_auth_storage,
            read_auth_storage,
            clear_auth_storage,
            save_offline_grant,
            read_offline_grant,
            clear_offline_grant,
            mark_update_healthy
        ])
        .run(tauri::generate_context!())
        .expect("RayanAqua desktop runtime failed to start");
}


#[cfg(all(test, target_os = "windows"))]
mod windows_credential_store_tests {
    use super::{
        clear_auth_storage, clear_offline_grant, read_auth_storage, read_offline_grant,
        save_auth_storage, save_offline_grant,
    };

    #[test]
    fn offline_identity_round_trips_through_windows_credential_manager() {
        let grant = r#"{"version":1,"userId":"offline-test-user","email":"offline-test@example.invalid","deviceId":"offline-test-device","offlineUntil":null}"#;
        save_offline_grant(grant.to_string()).expect("offline identity should save to Windows Credential Manager");
        assert_eq!(
            read_offline_grant().expect("offline identity should be readable"),
            Some(grant.to_string())
        );
        clear_offline_grant().expect("offline identity should be removable");
        assert_eq!(read_offline_grant().expect("cleared offline identity should be readable"), None);
    }

    #[test]
    fn supabase_auth_storage_round_trips_through_windows_credential_manager() {
        let key = "sb-test-auth-storage";
        // Synthetic realistic-size session: no real credentials or user data.
        let session = format!(
            r#"{{"access_token":"{}","refresh_token":"{}","user":{{"id":"test-user","email":"desktop-test@example.invalid","user_metadata":{{"full_name":"RayanAqua Desktop Test","profile":"{}"}}}}}}"#,
            "a".repeat(4200),
            "r".repeat(320),
            "m".repeat(2400)
        );
        assert!(session.len() > 2400);
        save_auth_storage(key.to_string(), session.clone())
            .expect("large Supabase session should save securely in chunks");
        assert_eq!(
            read_auth_storage(key.to_string()).expect("Supabase session should be readable"),
            Some(session)
        );
        clear_auth_storage(key.to_string()).expect("Supabase session should be removable");
        assert_eq!(
            read_auth_storage(key.to_string()).expect("cleared Supabase session should be readable"),
            None
        );
    }
}
