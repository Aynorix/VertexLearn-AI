import hashlib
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


def get_json(url, token=None):
    headers = {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as e:
        return e.code, e.read()[:300]
    except Exception as e:
        return "ERR", str(e)[:200]


def get_bytes(url):
    req = urllib.request.Request(url)
    with urllib.request.urlopen(req, timeout=15) as resp:
        return resp.status, resp.read()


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


Path("scripts/_test_upload.txt").write_text("Roundtrip payload 1234567890")
token = login("student@vertexlearn.ai", "Demo1234").get("accessToken")
print("LOGIN:", bool(token))

status, data = multipart_upload(token, "scripts/_test_upload.txt")
print("UPLOAD:", status)
print(json.dumps(data, indent=2)[:800] if isinstance(data, dict) else data)
if status != 201:
    raise SystemExit(1)

key = (data or {}).get("key") or (data or {}).get("objectKey") or (data or {}).get("file", {}).get("key")
print("KEY:", key)
if not key:
    raise SystemExit(2)

status, pres = get_json(f"{BASE}/api/v1/uploads/{key}", token)
print("PRESIGN:", status, (pres or {}).get("url", "")[:120] if isinstance(pres, dict) else pres)
if status != 200:
    raise SystemExit(3)

url = pres["url"]
dstatus, dbytes = get_bytes(url)
print("DOWNLOAD:", dstatus, "bytes:", len(dbytes))
expected = Path("scripts/_test_upload.txt").read_bytes()
print("MATCH:", hashlib.sha256(dbytes).hexdigest() == hashlib.sha256(expected).hexdigest())