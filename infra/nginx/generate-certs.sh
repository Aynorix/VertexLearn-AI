import os
import subprocess

from pathlib import Path

CERTS_DIR = Path(__file__).resolve().parent / "certs"

if not (CERTS_DIR / "server.crt").exists() or not (CERTS_DIR / "server.key").exists():
    CERTS_DIR.mkdir(parents=True, exist_ok=True)
    print("[nginx] generating self-signed TLS certificates...")
    subprocess.run(
        [
            "openssl", "req", "-x509", "-nodes", "-days", "365",
            "-newkey", "rsa:2048",
            "-keyout", str(CERTS_DIR / "server.key"),
            "-out", str(CERTS_DIR / "server.crt"),
            "-subj", "/CN=localhost",
        ],
        check=True,
    )
    print("[nginx] certificates generated in", CERTS_DIR)
else:
    print("[nginx] certificates already present")