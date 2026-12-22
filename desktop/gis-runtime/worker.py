"""Local PyQGIS worker for the RayanAqua Windows desktop runtime.

The worker is intentionally isolated from the UI process. It initializes QGIS in
headless mode and exposes a small loopback-only health endpoint when started with
--serve. Engineering operations are added behind this process boundary.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def configure_qgis_environment() -> Path:
    runtime = Path(__file__).resolve().parent
    qgis_prefix = runtime / "Library" / "apps" / "qgis"
    os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
    os.environ.setdefault("QGIS_PREFIX_PATH", str(qgis_prefix))
    os.environ.setdefault("PROJ_LIB", str(runtime / "Library" / "share" / "proj"))
    os.environ.setdefault("GDAL_DATA", str(runtime / "Library" / "share" / "gdal"))
    os.environ.setdefault("QT_PLUGIN_PATH", str(runtime / "Library" / "plugins"))
    os.environ["PATH"] = os.pathsep.join([
        str(runtime), str(runtime / "Scripts"), str(runtime / "Library" / "bin"),
        str(qgis_prefix / "bin"), os.environ.get("PATH", ""),
    ])
    for folder in (runtime, runtime / "Library" / "bin", qgis_prefix / "bin", runtime / "Library" / "plugins"):
        if folder.is_dir() and hasattr(os, "add_dll_directory"):
            try:
                _DLL_HANDLES.append(os.add_dll_directory(str(folder)))
            except OSError:
                pass
    if str(qgis_prefix / "python") not in sys.path:
        sys.path.extend([str(qgis_prefix / "python"), str(qgis_prefix / "python" / "plugins")])
    return runtime

_DLL_HANDLES = []


def inspect_runtime() -> dict:
    runtime = configure_qgis_environment()
    try:
        from qgis.core import Qgis, QgsApplication
        from osgeo import gdal
        from pyproj import __version__ as pyproj_version

        app = QgsApplication([], False)
        app.initQgis()
        result = {
            "available": True,
            "qgisVersion": Qgis.QGIS_VERSION,
            "gdalVersion": gdal.VersionInfo("--version"),
            "pyprojVersion": pyproj_version,
            "runtime": str(runtime),
            "providerCount": len(QgsApplication.processingRegistry().providers()),
        }
        app.exitQgis()
        return result
    except Exception as exc:  # reported to the desktop diagnostics, not swallowed
        return {
            "available": False,
            "runtime": str(runtime),
            "error": f"{type(exc).__name__}: {exc}",
        }


class HealthHandler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path != "/health":
            self.send_error(404)
            return
        payload = json.dumps(inspect_runtime()).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, _format: str, *_args: object) -> None:
        return


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--health-check", action="store_true")
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=0)
    args = parser.parse_args()

    if args.health_check:
        result = inspect_runtime()
        print(json.dumps(result))
        return 0 if result.get("available") else 2
    if args.serve:
        configure_qgis_environment()
        server = ThreadingHTTPServer((args.host, args.port), HealthHandler)
        print(json.dumps({"host": args.host, "port": server.server_address[1]}), flush=True)
        server.serve_forever()
        return 0
    parser.error("Choose --health-check or --serve")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
