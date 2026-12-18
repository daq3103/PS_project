# Thay đổi Trạm cứu hộ — áp dụng trên server

Ngày: 2026-12-01  
Project: `PS_project` (không phải `Traffic_service`)

---

## Mục tiêu

Rút gọn Trạm cứu hộ thành **1 luồng dễ hiểu**:

1. **Tiếp nhận** — báo tin sự kiện, tương tác được  
2. **Đăng tin nhận nuôi** — form tối giản  
3. **Hồ sơ nhận nuôi** — 3 bước: **Xác nhận → Đã liên hệ → Hoàn thành**

---

## 1. Bỏ các phần không cần

### 1.1. Form “Điều kiện sống và kinh nghiệm chăm sóc”

- Đã xóa khỏi form đăng ký nhận nuôi (public).
- Backend vẫn nhận được (default rỗng), không bắt buộc nữa.
- Admin không còn hiển thị field này nếu trống.

### 1.2. “Báo cáo tin không phù hợp” + “Lý do”

- Đã xóa component `frontend/src/components/community/ReportForm.tsx`.
- Gỡ khỏi trang chi tiết tin `/tram-cuu-ho/[slug]`.
- Gỡ `reportCommunityPost` khỏi `api-client.ts`.
- Admin nav bỏ mục “Báo cáo vi phạm” (API admin xử lý report cũ vẫn còn nếu cần).

---

## 2. Luồng Trạm cứu hộ (UX)

### Trang `/tram-cuu-ho`

Hero có 3 ô:

1. Báo tin sự kiện → `/tram-cuu-ho/bao-tin`  
2. Đăng tin nhận nuôi / tìm chủ → `/tram-cuu-ho/dang-tin`  
3. Hồ sơ nhận nuôi → `/tram-cuu-ho?post_type=adoption`

### Header menu

Thêm nhanh:

- Báo tin sự kiện  
- Đăng tin  
- Tin của tôi  
- Hồ sơ nhận nuôi  

### Admin nav (`CommunityAdminNav`)

Chỉ còn:

- Tiếp nhận tin  
- Đăng tin nhận nuôi  
- Hồ sơ nhận nuôi  
- Theo dõi  

---

## 3. Hồ sơ nhận nuôi — 3 bước

Backend **không đổi state machine** (vẫn `pending → contacted → approved → completed`).  
Chỉ đổi **nhãn + nút** cho dễ hiểu:

| Status DB   | Nhãn hiển thị | Nút thao tác admin |
|-------------|----------------|--------------------|
| `pending`   | Chờ xác nhận   | **Xác nhận**       |
| `contacted` | Đã xác nhận    | **Đã liên hệ**     |
| `approved`  | Đã liên hệ     | **Hoàn thành**     |
| `completed` | Hoàn thành     | —                  |
| `rejected`  | Từ chối        | —                  |

File chính:

- `frontend/src/components/community/labels.ts`
- `frontend/src/app/(admin)/admin/community/adoptions/page.tsx`
- `backend/app/modules/community/service.py` (nội dung thông báo)

---

## 4. Đăng tin nhận nuôi — form tối giản

Khi `adoption=true` (trang `/admin/community/new`), form **chỉ còn**:

1. **Loài**  
2. **Giống**  
3. **Mô tả** (bắt buộc, ≥ 10 ký tự)  
4. **Ảnh** (bắt buộc ≥ 1)

Tự động:

- Tiêu đề: `Nhận nuôi {loài} {giống}` (vd. `Nhận nuôi mèo Persian`)  
- Khu vực: ưu tiên Hà Nội, không thì tỉnh đầu danh sách  
- SĐT liên hệ: lấy từ SĐT tài khoản staff (bắt buộc có SĐT hợp lệ trên tài khoản)  
- Các field tiêm phòng / triệt sản / điều kiện… = rỗng  

File: `frontend/src/components/community/PostForm.tsx`

> Form tin **thất lạc / tìm chủ** (`/tram-cuu-ho/dang-tin`) vẫn giữ đầy đủ field như cũ.

Trang chi tiết: khối tiêm phòng / triệt sản chỉ hiện nếu có dữ liệu cũ.

---

## 5. File đã đụng (checklist)

### Frontend

- [x] `frontend/src/components/community/PostForm.tsx` — form nhận nuôi tối giản  
- [x] `frontend/src/components/community/AdoptionForm.tsx` — bỏ living_condition  
- [x] `frontend/src/components/community/ReportForm.tsx` — **đã xóa**  
- [x] `frontend/src/components/community/labels.ts` — nhãn 3 bước  
- [x] `frontend/src/components/community/AdminNav.tsx` — nav gọn  
- [x] `frontend/src/components/SiteHeader.tsx` — menu cứu hộ  
- [x] `frontend/src/app/(storefront)/tram-cuu-ho/page.tsx` — hero 3 bước  
- [x] `frontend/src/app/(storefront)/tram-cuu-ho/[slug]/page.tsx` — bỏ report + ẩn meta rỗng  
- [x] `frontend/src/app/(admin)/admin/community/adoptions/page.tsx` — nút 3 bước  
- [x] `frontend/src/lib/api-client.ts` — bỏ report API client; AdoptionInput gọn  

### Backend

- [x] `backend/app/modules/community/schemas.py` — `living_condition` default `""`  
- [x] `backend/app/modules/community/service.py` — luôn lưu `living_condition=""`; message 3 bước  

### QA

- [x] `qa-e2e/tests/05-community.spec.ts` — cập nhật flow adoption  

---

## 6. Cách deploy trên server

Docker production **không mount source** → phải **build lại**:

```bash
cd ~/path/to/PS_project   # thư mục repo trên server

# Kéo code mới (git pull / scp / rsync)
git status
git pull   # nếu dùng git

# Build + restart service liên quan
docker compose up -d --build nextjs fastapi-api fastapi-worker

# Kiểm tra
docker compose ps
docker compose logs -f --tail=80 nextjs fastapi-api
```

Nếu build toàn bộ:

```bash
docker compose up -d --build
```

### Kiểm tra nhanh sau deploy

1. Mở `/tram-cuu-ho` → thấy 3 ô Tiếp nhận / Đăng tin / Hồ sơ.  
2. `/admin/community/new` → chỉ Loài, Giống, Mô tả, Ảnh.  
3. Đăng ký nhận nuôi trên tin adoption → không còn “Điều kiện sống…”.  
4. Trang tin → không còn “Báo cáo tin không phù hợp”.  
5. `/admin/community/adoptions` → nút **Xác nhận → Đã liên hệ → Hoàn thành**.  

### Lưu ý

- Staff đăng tin nhận nuôi **phải có SĐT** trên tài khoản, không sẽ báo lỗi.  
- Cần ≥ 1 ảnh khi đăng nhận nuôi.  
- Không cần migration DB mới cho các thay đổi này.

---

## 7. Copy code từ máy local lên server (nếu không dùng git)

Từ máy Windows (PowerShell):

```powershell
# Nén các file đã sửa (ví dụ)
cd D:\code\PS_project
tar -czf tram-cuu-ho-patch.tar.gz `
  frontend/src/components/community `
  frontend/src/components/SiteHeader.tsx `
  frontend/src/app/(storefront)/tram-cuu-ho `
  frontend/src/app/(admin)/admin/community `
  frontend/src/lib/api-client.ts `
  backend/app/modules/community/schemas.py `
  backend/app/modules/community/service.py `
  docs/CHANGELOG_TRAM_CUU_HO_2026-12-01.md

scp tram-cuu-ho-patch.tar.gz user@server:~/PS_project/
```

Trên server:

```bash
cd ~/PS_project
tar -xzf tram-cuu-ho-patch.tar.gz
docker compose up -d --build nextjs fastapi-api fastapi-worker
```

---

## 8. Tóm tắt 1 dòng

Bỏ living_condition + report public; tram cứu hộ 3 bước UX; đăng nhận nuôi chỉ còn Loài–Giống–Mô tả–Ảnh; hồ sơ admin: Xác nhận → Đã liên hệ → Hoàn thành; **server cần `docker compose up -d --build`**.
