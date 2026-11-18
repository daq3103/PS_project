# Cloudflare Tunnel demo

Đưa PetHome lên Internet qua named tunnel `pethome` của Cloudflare.

## Yêu cầu

- Stack chính đã tạo mạng `pethome_tunnel_ingress`. Trên máy shop, giữ nguyên project Compose và các file override đang dùng.
- Tunnel định tuyến hostname công khai tới `http://nginx:80`. Nginx và cloudflared dùng chung mạng dành riêng cho origin.
- Đặt `TUNNEL_TOKEN` của named tunnel trong `.env` ở thư mục này.

## Cách dùng

```powershell
cd cloudflare-tunnel-demo
.\run.ps1
```

Trên Linux của shop, chạy từ thư mục gốc sau khi đã tạo mạng bằng stack chính:

```bash
sg docker -c 'docker compose --env-file cloudflare-tunnel-demo/.env -f cloudflare-tunnel-demo/docker-compose.yml up -d --no-deps cloudflared'
```

Địa chỉ `172.30.250.2` trong Compose của cloudflared phải khớp `set_real_ip_from` trong nginx. Trước khi triển khai, kiểm tra subnet `172.30.250.0/28` chưa được dùng trên host hoặc mạng Docker. Khi đổi subnet, cập nhật ba cấu hình cùng lúc.

## Dừng / dọn dẹp

```powershell
.\stop.ps1
```

Hoặc xóa luôn folder `cloudflare-tunnel-demo/`.
