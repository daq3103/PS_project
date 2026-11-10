import json
import pathlib
import sys
import time
import urllib.request

root = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "scripts"))
from seed_demo_2026_11_10 import Client  # noqa: E402 - local project script

m = json.loads((root / "test-reports/du-lieu-mau-2026-11-10.json").read_text())
c = Client()
c.staff_login()
product = m["products"][-1]
original = product["name"]
marker = original + " · Bộ sưu tập PetHome"


def get(path):
    return urllib.request.urlopen("http://127.0.0.1" + path, timeout=20).read().decode()


results = []
try:
    for path in ["/", "/shop", "/c/thuc-an-hat", "/c/phu-kien", "/tram-cuu-ho"]:
        text = get(path)
        assert any(term in text for term in ["pethome-demo-", "Một mái nhà cho"])
        results.append({"path": path, "new_data": True})
    for path in ["/", "/shop"]:
        get(path)
    start = time.monotonic()
    c.call("PATCH", "/api/v1/products/" + product["id"], {"name": marker})
    for path in ["/", "/shop"]:
        while marker not in get(path):
            assert time.monotonic() - start < 15, "Cache did not refresh within 15 seconds"
            time.sleep(0.3)
        results.append({"path": path, "fresh_after_seconds": round(time.monotonic() - start, 2)})
finally:
    c.call("PATCH", "/api/v1/products/" + product["id"], {"name": original})
print(json.dumps(results, ensure_ascii=False, indent=2))
