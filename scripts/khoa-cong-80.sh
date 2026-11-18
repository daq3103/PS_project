#!/usr/bin/env bash
set -euo pipefail

# Đọc script và kiểm tra tunnel đang dùng http://nginx:80 trong mạng Docker.
# Sau khi sao chép vào thư mục home, chạy: sudo bash ~/khoa-cong-80.sh
# Script dùng iptables của máy chủ và chỉ có hiệu lực tới khi firewall được
# nạp lại hoặc host khởi động lại. Giữ kết nối SSH khi xác minh sau khi chạy.
if (( EUID != 0 )); then
    echo "Cần chạy bằng sudo sau khi đọc script." >&2
    exit 1
fi

# Các cổng publish của Docker có thể đi qua FORWARD thay vì INPUT.
# Kiểm tra backend Docker iptables trước khi thêm rule.
for firewall in iptables ip6tables; do
    "$firewall" -w -S INPUT >/dev/null
done
if ! iptables -w -C FORWARD -j DOCKER-USER 2>/dev/null; then
    echo "Không tìm thấy hook DOCKER-USER của Docker IPv4, kiểm tra backend firewall trước." >&2
    exit 1
fi

block() {
    local firewall=$1 chain=$2
    shift 2
    if ! "$firewall" -w -C "$chain" "$@" -j DROP 2>/dev/null; then
        "$firewall" -w -I "$chain" 1 "$@" -j DROP
    fi
}

for firewall in iptables ip6tables; do
    block "$firewall" INPUT '!' -i lo -p tcp -m multiport --dports 80,443
    block "$firewall" INPUT '!' -i lo -p udp --dport 443

    # IPv6 cũng có thể publish qua NAT tùy cấu hình Docker. Nếu Docker không
    # tạo DOCKER-USER cho IPv6, kiểm tra traffic DNAT ở FORWARD.
    chain=DOCKER-USER
    if ! "$firewall" -w -C FORWARD -j DOCKER-USER 2>/dev/null; then
        chain=FORWARD
    fi
    for port in 80 443; do
        block "$firewall" "$chain" -p tcp -m conntrack --ctstate DNAT --ctdir ORIGINAL --ctorigdstport "$port"
    done
    block "$firewall" "$chain" -p udp -m conntrack --ctstate DNAT --ctdir ORIGINAL --ctorigdstport 443
done
