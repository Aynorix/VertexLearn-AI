import json
import urllib.request
import urllib.error
import uuid
from pathlib import Path

BASE = "http://127.0.0.1:4000"


def multipart_upload(token, file_path, field="file"):
    boundary = uuid.uuid4().hex
    file_bytes = Path(file_path).read_bytes()
    filename = Path(file_path).name
    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="{field}"; filename="{filename}"\r\n'
        f"Content-Type: text/plain\r\n\r\n".encode()
        + file_bytes
        + f"\r\n--{boundary}--\r\n".encode()
    )
    headers = {"Content-Type": f"multipart/form-data; boundary={boundary}"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(f"{BASE}/api/v1/uploads", data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read()
            return resp.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, raw[:300]
    except Exception as e:
        return "ERR", str(e)[:200]


def login(email, password):
    body = json.dumps({"email": email, "password": password}).encode()
    req = urllib.request.Request(
        f"{BASE}/api/v1/auth/login",
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        return json.loads(resp.read())


# Create a test file
Path("scripts/_test_upload.txt").write_text("Hello from a file upload test!")

token = login("student@vertexlearn.ai", "Demo1234").get("accessToken")
print("LOGIN:", bool(token))

status, data = multipart_upload(token, "scripts/_test_upload.txt")
print("UPLOAD:", status)
print(json.dumps(data, indent=2)[:500] if isinstance(data, dict) else data)
