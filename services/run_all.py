"""Start all microservices for local development."""
import os
import subprocess
import sys
import time
from pathlib import Path

SERVICES_DIR = Path(__file__).resolve().parent
PYTHON_SERVICES = [
    ("auth-service", 8001),
    ("course-service", 8002),
    ("assessment-service", 8003),
    ("ai-service", 8004),
    ("engagement-service", 8005),
]


def _load_env_file(path: Path) -> dict[str, str]:
    """Parse a simple .env file into a dict (no external deps)."""
    out: dict[str, str] = {}
    if not path.exists():
        return out
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        out[key.strip()] = value.strip().strip('"').strip("'")
    return out


def main() -> int:
    env = os.environ.copy()
    env["PYTHONPATH"] = str(SERVICES_DIR) + os.pathsep + env.get("PYTHONPATH", "")
    env["PYTHONUNBUFFERED"] = "1"
    # Inject the root .env values so Node services (core-service) resolve to localhost URLs.
    env.update(_load_env_file(SERVICES_DIR.parent / ".env"))
    procs: list[tuple[str, subprocess.Popen]] = []

    for name, port in PYTHON_SERVICES:
        command = [
            sys.executable,
            "-m",
            "uvicorn",
            "app.main:app",
            "--app-dir",
            str(SERVICES_DIR / name),
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
        ]
        print(f"[launcher] starting {name} on http://127.0.0.1:{port}", flush=True)
        procs.append((name, subprocess.Popen(command, env=env)))

    # Start Node.js core service if available
    core_dir = SERVICES_DIR / "core-service"
    if (core_dir / "package.json").exists():
        core_proc = subprocess.Popen(
            ["node", "src/index.js"],
            cwd=str(core_dir),
            env=env,
        )
        print(f"[launcher] starting core-service on http://127.0.0.1:3000", flush=True)
        procs.append(("core-service", core_proc))

    try:
        while True:
            for name, proc in procs:
                code = proc.poll()
                if code is not None:
                    if name == "core-service":
                        # Optional service: keep the Python microservices running.
                        print(f"[launcher] core-service exited (code {code}); continuing with Python services.", flush=True)
                        procs = [(n, p) for (n, p) in procs if n != "core-service"]
                        continue
                    print(f"[launcher] {name} exited with code {code}. Stopping all services.", flush=True)
                    return code or 1
            time.sleep(0.5)
    except KeyboardInterrupt:
        print("[launcher] stopping services", flush=True)
        return 0
    finally:
        for _, proc in procs:
            if proc.poll() is None:
                proc.terminate()
        for _, proc in procs:
            try:
                proc.wait(timeout=5)
            except Exception:  # noqa: BLE001
                proc.kill()


if __name__ == "__main__":
    raise SystemExit(main())