"""Read-only smoke checks against nginx; no database or credentials required."""
import json
import os
import re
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
             "/api/v1/categories", "/api/v1/community/posts"]:
    request(path)
    response, _ = request(path)
    assert response.status == 200
    assert response.headers.get("X-PetHome-Cache") == "HIT", path
    assert "s-maxage=15" in response.headers["Cache-Control"], path
    for headers in [{"Cookie": "session_present=1"}, {"Authorization": "Bearer invalid"},
                    {"RSC": "1"}, {"Next-Router-Prefetch": "1"}]:
        response, _ = request(path, headers)
        assert response.headers.get("X-PetHome-Cache") == "BYPASS", path
        assert response.headers["Cache-Control"] == "private, no-store", path

for path in ["/login", "/account", "/cart", "/checkout", "/admin",
             "/api/v1/auth/me", "/api/v1/cart"]:
    response, _ = request(path)
    assert response.headers.get("X-PetHome-Cache") != "HIT", path
    assert response.headers.get("Cache-Control") == "private, no-store", path

_, body = request("/")
asset = re.search(rb'(/_next/static/[^" ]+\.js)', body)
assert asset
response, _ = request(asset[1].decode())
assert response.status == 200
assert response.headers["Cache-Control"] == "public, max-age=31536000, immutable"
print(json.dumps(results, indent=2))
