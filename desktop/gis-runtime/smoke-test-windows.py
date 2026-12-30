from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path


def main() -> int:
    runtime = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / "src-tauri" / "resources" / "gis-runtime"
    python = runtime / "python.exe"
    server = runtime / "app.py"
    if not python.is_file() or not server.is_file():
        raise RuntimeError("The packaged Python executable or PyQGIS API entrypoint is missing.")

    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]

    api_key = "desktop-runtime-smoke-test"
    env = os.environ.copy()
    qgis_prefix = runtime / "Library"
    env.update({
        "PORT": str(port),
        "PYQGIS_API_KEY": api_key,
        "RAYANAQUA_LOCAL_WORKER": "1",
        "QGIS_PREFIX_PATH": str(qgis_prefix),
        "GDAL_DATA": str(qgis_prefix / "share" / "gdal"),
        "PROJ_LIB": str(qgis_prefix / "share" / "proj"),
        "PROJ_DATA": str(qgis_prefix / "share" / "proj"),
        "GDAL_DRIVER_PATH": str(qgis_prefix / "lib" / "gdalplugins"),
        "GEOTIFF_CSV": str(qgis_prefix / "share" / "epsg_csv"),
        "QT_PLUGIN_PATH": os.pathsep.join([str(qgis_prefix / "qtplugins"), str(qgis_prefix / "plugins")]),
        "PYTHONPATH": os.pathsep.join([str(qgis_prefix / "python"), str(qgis_prefix / "python" / "plugins")]),
        "QT_QPA_PLATFORM": "offscreen",
        "PATH": os.pathsep.join([
            str(runtime),
            str(runtime / "Scripts"),
            str(runtime / "Library" / "bin"),
            
            env.get("PATH", ""),
        ]),
    })
    process = subprocess.Popen(
        [str(python), str(server)],
        cwd=str(runtime),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    base_url = f"http://127.0.0.1:{port}"
    headers = {"Authorization": f"Bearer {api_key}"}
    try:
        health = None
        for _ in range(90):
            if process.poll() is not None:
                output = process.stdout.read() if process.stdout else ""
                raise RuntimeError(f"PyQGIS API exited during startup. Output: {output[-6000:]}")
            try:
                request = urllib.request.Request(base_url + "/health", headers=headers)
                with urllib.request.urlopen(request, timeout=2) as response:
                    health = json.loads(response.read().decode("utf-8"))
                    break
            except (urllib.error.URLError, TimeoutError, ConnectionError):
                time.sleep(0.5)
        if not health or health.get("status") != "ok" or not health.get("qgisVersion"):
            raise RuntimeError("PyQGIS API health response was invalid.")

        payload = json.dumps({
            "userId": "ci-smoke-user",
            "projectId": "ci-smoke-project",
            "lat": -1.2864,
            "lon": 36.8172,
        }).encode("utf-8")
        request = urllib.request.Request(
            base_url + "/terrain/status",
            data=payload,
            headers={**headers, "Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=15) as response:
            terrain = json.loads(response.read().decode("utf-8"))
        if response.status != 200 or terrain.get("status") != "local_dem_required":
            raise RuntimeError(f"Offline terrain status smoke test failed: {terrain}")
        print(json.dumps({"status": "ok", "qgisVersion": health.get("qgisVersion"), "gdalVersion": health.get("gdalVersion"), "terrain": terrain.get("status")}))
        return 0
    finally:
        process.terminate()
        try:
            process.wait(timeout=15)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=10)


if __name__ == "__main__":
    raise SystemExit(main())
