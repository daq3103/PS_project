"""Seed retained demo through staff login/API. No secrets in artifacts; resumable manifest."""

import http.cookiejar
import json
import pathlib
import urllib.error
import urllib.request
import uuid

ROOT = pathlib.Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "test-reports/du-lieu-mau-2026-11-10.json"
BASE = "http://127.0.0.1:8000"


class Client:
    def __init__(self):
        self.cookies = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.cookies))

    def call(self, method, path, body=None, image=None):
        headers = {
            "X-CSRF-Token": next((c.value for c in self.cookies if c.name == "csrf_token"), ""),
            "Idempotency-Key": "demo-20261110-" + uuid.uuid4().hex,
        }
        data = None
        if image:
            boundary = "demo" + uuid.uuid4().hex
            data = (
                f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="minh-hoa.png"\r\nContent-Type: image/png\r\n\r\n'.encode()
                + image.read_bytes()
                + f"\r\n--{boundary}--\r\n".encode()
            )
            headers["Content-Type"] = "multipart/form-data; boundary=" + boundary
        elif body is not None:
            data = json.dumps(body, ensure_ascii=False).encode()
            headers["Content-Type"] = "application/json"
        try:
            with self.opener.open(
                urllib.request.Request(BASE + path, data=data, method=method, headers=headers),
                timeout=45,
            ) as r:
                return json.load(r) if r.status != 204 else None
        except urllib.error.HTTPError as e:
            # No request bodies, cookies or credentials in errors.
            raise RuntimeError(
                f"{method} {path}: HTTP {e.code}: {e.read().decode()[:400]}"
            ) from None

    def staff_login(self):
        text = pathlib.Path.home().joinpath("tai-khoan-nhanvien.txt").read_text()
        password = next(
            x.split(":", 1)[1].strip() for x in text.splitlines() if x.startswith("Mật khẩu")
        )
        u = self.call(
            "POST", "/api/v1/auth/login", {"username": "nhanvien_pethome", "password": password}
        )
        assert u["username"] == "nhanvien_pethome" and u["role"] != "owner"
        return u


CATEGORIES = [
    ("Thức ăn chó", "thuc-an-cho"),
    ("Thức ăn mèo", "thuc-an-meo"),
    ("Thức ăn hạt", "thuc-an-hat"),
    ("Cát vệ sinh", "cat-ve-sinh"),
    ("Đồ chơi", "do-choi"),
    ("Phụ kiện", "phu-kien"),
    ("Chăm sóc – vệ sinh", "cham-soc-ve-sinh"),
    ("Chuồng – đệm", "chuong-dem"),
    ("Vitamin – dinh dưỡng", "vitamin-dinh-duong"),
]
NAMES = [
    [
        "Pate gà rau củ cho chó",
        "Pate bò bí đỏ cho chó",
        "Bánh thưởng mềm vị vịt",
        "Thịt gà sấy miếng nhỏ",
        "Súp cá hồi cho chó",
        "Bánh thưởng làm sạch răng",
        "Pate cừu khoai lang",
    ],
    [
        "Pate cá ngừ cho mèo",
        "Pate gà bí đỏ cho mèo",
        "Súp thưởng cá hồi",
        "Thịt gà sấy cho mèo",
        "Pate cá biển cho mèo con",
        "Súp dinh dưỡng vị vịt",
        "Bánh thưởng giòn vị cá",
    ],
    [
        "Hạt gà cho chó trưởng thành",
        "Hạt cá hồi cho mèo trưởng thành",
        "Hạt mềm cho mèo con",
        "Hạt cừu cho chó nhỏ",
        "Hạt gà cho mèo triệt sản",
        "Hạt cá biển cho mèo lớn tuổi",
        "Hạt vịt cho chó con",
    ],
    [
        "Cát đậu nành hương trà xanh",
        "Cát đất sét không mùi",
        "Cát gỗ ép tự nhiên",
        "Cát đậu nành hương sữa",
        "Cát khoáng vón nhanh",
        "Cát hữu cơ hương cà phê",
        "Cát đậu nành than hoạt tính",
    ],
    [
        "Cần câu mèo lông vũ",
        "Bóng cao su có chuông",
        "Dây thừng gặm cho chó",
        "Chuột vải mềm cho mèo",
        "Đĩa bay dẻo cho chó",
        "Thảm tìm đồ ăn",
        "Bóng lăn thưởng thông minh",
    ],
    [
        "Dây dắt phản quang",
        "Vòng cổ vải mềm",
        "Bát ăn inox chống trượt",
        "Yếm ngực thoáng khí",
        "Bình nước du lịch",
        "Túi đựng đồ đi dạo",
        "Bảng tên thú cưng",
    ],
    [
        "Sữa tắm yến mạch dịu nhẹ",
        "Lược chải lông hai mặt",
        "Khăn lau chân mềm",
        "Bàn chải răng đầu nhỏ",
        "Kìm cắt móng an toàn",
        "Túi vệ sinh tự phân hủy",
    ],
    [
        "Đệm ngủ bông êm",
        "Nhà vải gấp gọn",
        "Lồng vận chuyển thoáng khí",
        "Thảm nằm mát",
        "Chăn nỉ cho thú cưng",
        "Ổ tròn giữ ấm",
    ],
    [
        "Dầu cá hỗ trợ da lông",
        "Men dinh dưỡng cho chó mèo",
        "Bột bổ sung chất xơ",
        "Gel dinh dưỡng cho mèo",
        "Viên bổ sung canxi",
        "Bột dinh dưỡng tảo biển",
    ],
]


def main():
    c = Client()
    u = c.staff_login()
    m = (
        json.loads(MANIFEST.read_text())
        if MANIFEST.exists()
        else {
            "date": "2026-11-10",
            "staff_id": u["id"],
            "source": "Minh họa hình học tự tạo bằng Pillow, không dùng ảnh bên thứ ba; CC0-1.0. Dữ liệu mô phỏng, không phải tư vấn thú y.",
            "categories": [],
            "products": [],
            "posts": [],
            "animals": [],
            "lots": [],
            "uploads": [],
            "images": [],
        }
    )

    def save():
        MANIFEST.write_text(json.dumps(m, ensure_ascii=False, indent=2) + "\n")

    for i, (name, slug) in enumerate(CATEGORIES):
        if len(m["categories"]) > i:
            continue
        row = c.call(
            "POST",
            "/api/v1/categories",
            {
                "name": name,
                "slug": slug,
                "sort_order": i,
                "show_in_nav": i in (2, 4, 5),
                "is_active": True,
            },
        )
        m["categories"].append(row)
        save()
    n = 0
    for group, names in enumerate(NAMES):
        for title in names:
            i = n
            n += 1
            if len(m["products"]) > i:
                continue
            food = group < 4
            sizes = (
                ["500 g", "1 kg"] if group < 3 else ["2 kg", "5 kg"] if group == 3 else ["S", "M"]
            )
            base = [45000, 35000, 95000, 65000, 39000, 59000, 79000, 189000, 119000][group] + (
                i % 5
            ) * 10000
            row = c.call(
                "POST",
                "/api/v1/products",
                {
                    "category_id": m["categories"][group]["id"],
                    "name": title,
                    "slug": f"pethome-demo-{i + 1:02}",
                    "brand": ["Mộc Pet", "Nhà Cún", "Mây Care"][i % 3] + " (mẫu)",
                    "pet_type": "dog" if group == 0 else "cat" if group in (1, 3) else "both",
                    "life_stage": ["adult", "all", "baby", "senior"][i % 4],
                    "has_expiry": food,
                    "short_description": f"{title}, lựa chọn tiện lợi cho sinh hoạt mỗi ngày. Sản phẩm minh họa PetHome.",
                    "description": f"{title} được giới thiệu trong bộ dữ liệu mẫu PetHome. Chọn biến thể phù hợp với cân nặng và thói quen của bé. Bảo quản nơi khô thoáng, kiểm tra bao bì trước khi dùng. Đây là hàng mẫu để khám phá website, không phải thông tin bán hàng hay khuyến cáo y tế.",
                    "attributes": {
                        "demo_batch": "2026-11-10",
                        "material": "Bao bì minh họa / chất liệu tham khảo",
                    },
                    "status": "active",
                    "variants": [
                        {
                            "sku": f"PH-DEMO-{i + 1:02}-{j + 1}",
                            "title": size,
                            "options": {"Quy cách": size},
                            "price": base * (j + 1),
                            "weight_grams": 500 * (j + 1),
                        }
                        for j, size in enumerate(sizes)
                    ],
                },
            )
            m["products"].append(row)
            save()
            for j, v in enumerate(row["variants"]):
                lot = c.call(
                    "POST",
                    "/api/v1/admin/lots",
                    {
                        "variant_id": v["id"],
                        "lot_no": f"PH-DEMO-{i + 1:02}-{j + 1}",
                        "qty": 30 + i % 20,
                        "unit_cost": int(base * 0.6),
                        "expiry_date": "2028-06-30" if food else None,
                        "note": "Dữ liệu mẫu giữ lại, batch 2026-11-10",
                    },
                )
                m["lots"].append(lot)
                save()
            image = c.call(
                "POST",
                f"/api/v1/admin/products/{row['id']}/images/upload",
                image=ROOT / f"test-reports/codex-demo-artifacts/images/{i:02}.png",
            )
            m["images"].append(image)
            save()
            print("product", i + 1, flush=True)
    nav = c.call("GET", "/api/v1/admin/shop/navigation")
    if "navigation_before" not in m:
        m["navigation_before"] = nav
        save()
    c.call("PUT", "/api/v1/admin/shop/navigation", {"items": nav})
    provinces = [
        (1, "Hà Nội"),
        (2, "Hồ Chí Minh"),
        (3, "Đà Nẵng"),
        (4, "Hải Phòng"),
        (5, "Cần Thơ"),
    ]
    nicknames = [
        "Mướp",
        "Bông",
        "Đậu",
        "Mít",
        "Nâu",
        "Sữa",
        "Mun",
        "Gạo",
        "Bắp",
        "Mây",
        "Cam",
        "Sóc",
        "Kem",
        "Bơ",
        "Lạc",
        "Tôm",
        "Na",
        "Mận",
    ]
    for i in range(18):
        if len(m["posts"]) > i:
            continue
        kind = ("lost_pet" if i % 2 == 0 else "found_pet") if i < 3 else "adoption"
        province, pname = provinces[i % 5]
        pet = "cat" if i % 2 == 0 else "dog"
        up = c.call(
            "POST",
            "/api/v1/community/uploads",
            image=ROOT / f"test-reports/codex-demo-artifacts/images/{i:02}.png",
        )
        m["uploads"].append(up)
        save()
        title = f"{('Tìm bé' if kind == 'lost_pet' else 'Giúp bé tìm lại gia đình:' if kind == 'found_pet' else 'Một mái nhà cho')} {nicknames[i]} tại {pname}"
        post = c.call(
            "POST",
            "/api/v1/admin/community/posts" if kind == "adoption" else "/api/v1/community/posts",
            {
                "post_type": kind,
                "title": title,
                "pet_type": pet,
                "province_id": province,
                "province_name": pname,
                "contact_phone": "0900000000",
                "image_upload_ids": [up["upload_id"]],
                "description": f"Bé {nicknames[i]} hiền lành, thích được vuốt ve và đã quen ăn đúng bữa. Mong có người đồng hành kiên nhẫn, dành thời gian cho bé thích nghi. Khu vực ghi trong tin chỉ để minh họa. Đây là tin mẫu PetHome, không có ca cứu hộ thật. Số 0900000000 là số giả, không gọi; email minh họa demo@example.invalid.",
                "location_detail": "Khu vực minh họa, không phải địa chỉ thật",
                "color": ["Vàng trắng", "Đen trắng", "Nâu"][i % 3],
            },
        )
        m["posts"].append(post)
        save()
        if post["moderation_status"] != "approved":
            c.call(
                "POST",
                f"/api/v1/admin/community/posts/{post['id']}/moderate",
                {"action": "approve", "version": post["version"]},
            )
        print("post", i + 1, flush=True)
    for i, name in enumerate(nicknames[:9]):
        if len(m["animals"]) > i:
            continue
        animal = c.call(
            "POST",
            "/api/v1/admin/rescue/animals",
            {
                "name": name,
                "species": "cat" if i % 2 == 0 else "dog",
                "sex": "female" if i % 2 == 0 else "male",
                "age_months": 6 + i * 3,
                "story": f"{name} đang làm quen với nếp sinh hoạt tại trạm. Bé thích chỗ nằm yên tĩnh và những giờ chơi nhẹ nhàng. Hồ sơ minh họa, không có động vật thật.",
                "care_summary": "Theo dõi ăn uống mỗi ngày, giữ nơi nằm sạch và khô. Dữ liệu mẫu.",
                "public_area": provinces[i % 5][1],
            },
        )
        m["animals"].append(animal)
        save()
        aid = animal["id"]
        detail = c.call("GET", f"/api/v1/admin/rescue/animals/{aid}")
        # Publishing uses the same official action as staff UI.
        c.call(
            "POST",
            f"/api/v1/admin/rescue/animals/{aid}/action",
            {
                "version": detail["version"],
                "action": "publish",
                "reason": "Công bố hồ sơ minh họa PetHome",
            },
        )
    save()
    print(
        "DONE",
        json.dumps(
            {k: len(m[k]) for k in ["categories", "products", "posts", "animals", "lots", "images"]}
        ),
    )


if __name__ == "__main__":
    main()
