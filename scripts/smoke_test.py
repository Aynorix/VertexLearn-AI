import json
import time
import urllib.request
import urllib.error


def req(method, port, path, body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    r = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r, timeout=5) as resp:
            raw = resp.read()
            return resp.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, raw.decode(errors="replace")
    except Exception as e:
        return "ERR", str(e)


def wait_healthy(port, path, timeout=45):
    deadline = time.time() + timeout
    while time.time() < deadline:
        status, data = req("GET", port, path)
        if status == 200:
            return True
        time.sleep(2)
    return False


print("Waiting for services...")
all_ok = True
for name, port in [
    ("auth", 8001),
    ("course", 8002),
    ("assessment", 8003),
    ("ai", 8004),
    ("engagement", 8005),
    ("core", 3000),
    ("gateway", 4000),
]:
    ok = wait_healthy(port, "/health")
    status, data = req("GET", port, "/health")
    print(f"{name:11} port {port}: {'UP' if ok else 'DOWN'} ({status})")
    all_ok = all_ok and ok

print("\n--- Login via auth service ---")
status, data = req("POST", 8001, "/api/v1/auth/login", {"email": "student@vertexlearn.ai", "password": "Demo1234"})
token = None
if isinstance(data, dict):
    token = data.get("accessToken") or data.get("access_token") or data.get("token")
print("login status:", status, "token:", bool(token))

print("\n--- Auth /me with token ---")
if token:
    status, data = req("GET", 8001, "/api/v1/auth/me", token=token)
    print("auth /me:", status, data if isinstance(data, str) else (data.get("full_name") if isinstance(data, dict) else data))

print("\n--- Course catalog via gateway ---")
status, data = req("GET", 4000, "/api/v1/courses", token=token)
if isinstance(data, list):
    print("gateway /courses:", status, f"{len(data)} courses")
else:
    print("gateway /courses:", status, data)

print("\n--- Catalog cache/DB via course service ---")
status, data = req("GET", 8002, "/api/v1/courses", token=token)
print("course /courses:", status, f"{len(data) if isinstance(data, list) else data} items")

print("\n=== RESULT:", "ALL UP" if all_ok and token else "SERVICE ISSUE", "===")