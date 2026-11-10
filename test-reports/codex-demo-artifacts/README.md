# Chạy lại demo PetHome

- `scripts/generate_demo_images.py OUTPUT`: tạo 60 minh họa hình học CC0-1.0 bằng Pillow. Không dùng ảnh hoặc nhãn hiệu bên thứ ba.
- `python3 scripts/seed_demo_2026_11_10.py`: đăng nhập bằng file `~/tai-khoan-nhanvien.txt`, thêm dữ liệu qua API. Manifest được ghi sau mỗi lần tạo; kiểm tra manifest trước khi chạy lại nếu có lỗi giữa chừng.
- `browser.cjs`: Playwright Chromium, đăng ký tài khoản `codex_load_browser_*`, đăng nhập bằng giao diện, mua hàng đến checkout, đăng tin có ảnh. Chạy trong image `mcr.microsoft.com/playwright:v1.55.0-noble`, cài `playwright@1.55.0` ở `/tmp`, mount thư mục này vào `/artifacts`. Không đặt đơn.
- `run-load.py`: 100 → 300 → 500 → 1000 VU, 120 giây/mức nếu không chạm ngưỡng. k6 giới hạn 2 CPU/1 GiB. 80% xem, 15% tài khoản/giỏ, 5% đăng tin; nghỉ ngẫu nhiên 3–10 giây giữa mọi thao tác. Giữ cookie giữa vòng. Tất cả HTTP >=400, timeout và 429 tính là lỗi; không bỏ lỗi chống spam. Giám sát khoảng 4 giây/lần (nghỉ 2 giây + Docker stats), có thể bỏ lỡ đỉnh ngắn.
- `load-harness-aborted-*`: lần đầu script quên giữ cookie giữa vòng, đã dừng và dọn dữ liệu. Không dùng để kết luận năng lực máy.
- `browser*.log`: giữ các lỗi locator/harness trong quá trình kiểm tra. Một lần có React #418 chưa tái hiện ở lượt hoàn chỉnh cuối và lượt đọc 11 trang; không thay code để che lỗi.
- Raw k6 JSONL và ảnh chụp giữ trên máy. Summary, monitor, script và manifest là bằng chứng chính.

## Dọn dữ liệu

Chạy trong API container. Script `backend/scripts/cleanup_demo_data.py` mặc định chỉ liệt kê; kiểm tra kế hoạch trước khi thêm `--apply`. Script từ chối nếu có đơn hàng, hồ sơ nhận nuôi hoặc dữ liệu nghiệp vụ mới phụ thuộc vào dữ liệu mẫu. Không xóa tài khoản nhân viên.

```bash
docker cp backend/scripts/cleanup_demo_data.py ps_project-fastapi-api-1:/app/scripts/cleanup_demo_data.py
# Dữ liệu tải tạm (đã dọn sau phiên đo)
docker compose exec -T fastapi-api python -m scripts.cleanup_demo_data --prefix codex_load_ --apply
# Dữ liệu mẫu GIỮ LẠI: chỉ liệt kê, chưa xóa
docker cp test-reports/du-lieu-mau-2026-11-10.json ps_project-fastapi-api-1:/tmp/demo-manifest.json
docker compose exec -T fastapi-api python -m scripts.cleanup_demo_data --manifest /tmp/demo-manifest.json
# Khi anh Quân muốn xóa, thêm --apply vào lệnh ngay trên.
```

Script xóa đúng UUID và bản ghi phụ thuộc trong giao dịch, sau commit mới xóa object ảnh, lọc menu theo ID danh mục mẫu và gửi revalidate. Khi gặp phụ thuộc không an toàn, toàn bộ phần DB rollback. Cần giữ manifest để biết chính xác dữ liệu của phiên này.
