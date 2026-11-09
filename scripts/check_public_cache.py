"""Read-only smoke checks against nginx; no database or credentials required."""
import json
import os
import re
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

base = os.environ.get("CACHE_TEST_URL", "http://localhost")
results = []

def request(path, headers=None):
    try:
        response = urlopen(Request(base + path, headers=headers or {}), timeout=15)
    except HTTPError as error:
        response = error
    body = response.read()
    results.append({"path": path, "status": response.status,
                    "cache": response.headers.get("X-PetHome-Cache"),
                    "control": response.headers.get("Cache-Control")})
    return response, body

for path in ["/", "/shop", "/tram-cuu-ho", "/api/v1/products?limit=20",
             "/api/v1/categories", "/api/v1/community/posts", "/search?q=cache_probe_a"]:
    request(path)
    response, _ = request(path)
    for _ in range(50):
        if response.headers.get("X-PetHome-Cache") == "HIT":
            break
        time.sleep(0.1)
        response, _ = request(path)
    assert response.status == 200
    assert response.headers.get("X-PetHome-Cache") == "HIT", path
    ttl = 45 if path.startswith("/search") else 15
    assert f"s-maxage={ttl}" in response.headers["Cache-Control"], path
    for headers in [{"Cookie": "session_present=1"}, {"Authorization": "Bearer invalid"},
                    {"RSC": "1"}, {"RSC": "1", "Next-Router-Prefetch": "1"}]:
        response, _ = request(path, headers)
        assert response.status < 500, path
        assert response.headers.get("X-PetHome-Cache") == "BYPASS", path
        assert response.headers["Cache-Control"] == "private, no-store", path

# Distinct queries must never share cached search HTML.
for term in ["cache_probe_b", "cache_probe_a"]:
    response, body = request("/search?q=" + term)
    assert term.encode() in body
    assert response.headers.get("X-Robots-Tag") == "noindex, nofollow"
    other = "cache_probe_a" if term.endswith("b") else "cache_probe_b"
    assert other.encode() not in body

for path in ["/login", "/account", "/cart", "/checkout", "/admin",
             "/register", "/reset-password", "/track-order", "/tram-cuu-ho/dang-tin",
             "/api/v1/auth/me", "/api/v1/cart"]:
    for headers in [{}, {"Cookie": "session_present=1; access_token=cache_probe_a"},
                    {"Cookie": "session_present=1; access_token=cache_probe_b"},
                    {"Authorization": "Bearer invalid"}]:
        response, body = request(path, headers)
        assert response.status < 500, path
        assert response.headers.get("X-PetHome-Cache") == "BYPASS", path
        assert response.headers.get("Cache-Control") == "private, no-store", path
        assert b"cache_probe_a" not in body and b"cache_probe_b" not in body, path

_, body = request("/")
asset = re.search(rb'(/_next/static/[^" ]+\.js)', body)
assert asset
response, _ = request(asset[1].decode())
assert response.status == 200
assert response.headers["Cache-Control"] == "public, max-age=31536000, immutable"
print(json.dumps(results, indent=2))
