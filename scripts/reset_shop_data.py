#!/usr/bin/env python3
"""RESET sach du lieu ban hang: san pham + kho + don hang + giao dich.

Xoa: products/variants/images/reviews/combos, warehouse_skus/inventory_lots/
stock_movements/stock_receipts/lot_allocations/returned_stock, orders/order_items/
fulfillments/payments/carts/payos logs va moi ban ghi con tro FK vao chung.

Giu lai: users, categories, promotions, community/rescue, site settings.
- rescue_supply_pledges.shop_order_id duoc set NULL (giu ho so trao, mat lien ket don).
- Anh san pham tren object storage khong xoa (file mo, co the don tay sau).

Mac dinh DRY-RUN. Them --apply de xoa that. CHAY: 
  docker compose exec -T fastapi-api python - -- --apply < scripts/reset_shop_data.py
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from collections import defaultdict

from sqlalchemy import MetaData, delete, or_, select, update

from app.core.database import AsyncSessionLocal

ROOT_TABLES = (
    "products",
    "orders",
    "carts",
    "stock_receipts",
    "warehouse_skus",
    "payos_transaction_logs",
)

PROTECTED_TABLES = {
    "users",
    "categories",
    "promotions",
    "community_posts",
    "rescue_animals",
    "site_settings",
    "site_theme_settings",
    "admin_archives",
}


def parse_args(argv: list[str]) -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--apply", action="store_true", help="Thuc su xoa. Mac dinh chi xem truoc.")
    return p.parse_args(argv)


async def main(args: argparse.Namespace) -> int:
    async with AsyncSessionLocal() as db:
        metadata = MetaData()
        connection = await db.connection()
        await connection.run_sync(metadata.reflect)
        t = metadata.tables

        selected: dict[str, set] = defaultdict(set)
        for name in ROOT_TABLES:
            table = t.get(name)
            if table is not None and "id" in table.c:
                selected[name] = set((await db.scalars(select(table.c.id))).all())

        # Lan toa FK xuong bang con (chi theo FK, khong bao gio cham users/categories).
        changed = True
        while changed:
            changed = False
            for name, child in t.items():
                if "id" not in child.c or name in PROTECTED_TABLES or name in ROOT_TABLES:
                    continue
                clauses = []
                for fk in child.foreign_keys:
                    parent = fk.column.table.name
                    if fk.column.name == "id" and selected.get(parent):
                        clauses.append(fk.parent.in_(selected[parent]))
                if not clauses:
                    continue
                ids = set((await db.scalars(select(child.c.id).where(or_(*clauses)))).all())
                added = ids - selected[name]
                if added:
                    selected[name].update(added)
                    changed = True

        leaked = {name: len(selected[name]) for name in PROTECTED_TABLES if selected.get(name)}
        if leaked:
            print(json.dumps({"error": "LO truy cap vao bang duoc bao ve", "tables": leaked}, ensure_ascii=False))
            return 1

        # commerce_jobs / operation logs khong co FK truc tiep — don theo business_key.
        resources = set().union(*selected.values()) if selected else set()
        if "commerce_jobs" in t and selected.get("orders"):
            jobs = t["commerce_jobs"]
            order_strs = [str(x) for x in selected["orders"]]
            selected["commerce_jobs"].update(
                (
                    await db.scalars(
                        select(jobs.c.id).where(
                            or_(*[jobs.c.business_key.like("%:" + oid) for oid in order_strs])
                        )
                    )
                ).all()
            )

        report = {
            "mode": "APPLY" if args.apply else "DRY-RUN (chua xoa)",
            "will_delete_counts": {k: len(v) for k, v in sorted(selected.items()) if v},
        }
        print(json.dumps(report, ensure_ascii=False, indent=2), flush=True)

        if not args.apply:
            return 0
        if not resources:
            print("Khong co gi de xoa.", flush=True)
            return 0

        # Giu ho so trao tang rescue, chi go lien ket don shop.
        if "rescue_supply_pledges" in t:
            await db.execute(
                update(t["rescue_supply_pledges"]).values(shop_order_id=None)
            )

        archive = t.get("admin_archives")
        uuid_resources = [x for x in resources if hasattr(x, "bytes")]
        if archive is not None and uuid_resources:
            await db.execute(delete(archive).where(archive.c.resource_id.in_(uuid_resources)))

        for table in reversed(metadata.sorted_tables):
            if selected.get(table.name) and "id" in table.c:
                await db.execute(delete(table).where(table.c.id.in_(selected[table.name])))

        await db.commit()

        try:
            from app.core.revalidation import _tasks, schedule

            schedule({"products", "categories", "community", "rescue", "station-config"})
            if _tasks:
                await asyncio.gather(*list(_tasks), return_exceptions=True)
        except Exception as exc:  # revalidation chi la cache, khong chan xoa
            print(f"Warning: revalidation failed: {exc}", file=sys.stderr)

        print("Da reset sach du lieu shop!", flush=True)
        return 0


if __name__ == "__main__":
    argv = sys.argv[1:]
    if argv and argv[0] == "--":
        argv = argv[1:]
    raise SystemExit(asyncio.run(main(parse_args(argv))))
