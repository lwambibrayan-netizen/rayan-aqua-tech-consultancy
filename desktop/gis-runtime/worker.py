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
    library = runtime / "Library"
    os.environ["QT_QPA_PLATFORM"] = "offscreen"
    os.environ["QGIS_PREFIX_PATH"] = str(library)
    os.environ["PROJ_LIB"] = str(library / "share" / "proj")
    os.environ["PROJ_DATA"] = str(library / "share" / "proj")
    os.environ["GDAL_DATA"] = str(library / "share" / "gdal")
    os.environ["GDAL_DRIVER_PATH"] = str(library / "lib" / "gdalplugins")
    os.environ["GEOTIFF_CSV"] = str(library / "share" / "epsg_csv")
    qt_paths = [library / "qtplugins", library / "plugins"]
    os.environ["QT_PLUGIN_PATH"] = os.pathsep.join(str(path) for path in qt_paths)
    python_paths = [library / "python", library / "python" / "plugins"]
    os.environ["PYTHONPATH"] = os.pathsep.join(str(path) for path in python_paths)
    os.environ["PATH"] = os.pathsep.join([
        str(runtime), str(runtime / "Scripts"), str(library / "bin"),
        os.environ.get("PATH", ""),
    ])
    for folder in (runtime, library / "bin", library / "qtplugins", library / "plugins"):
        if folder.is_dir() and hasattr(os, "add_dll_directory"):
            try:
                _DLL_HANDLES.append(os.add_dll_directory(str(folder)))
            except OSError:
                pass
    for folder in python_paths:
        if folder.is_dir() and str(folder) not in sys.path:
            sys.path.append(str(folder))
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
