#!/usr/bin/env python3
"""De xuat xoa du lieu mau PetHome — mac dinh chi dry-run, khong xoa.

Nguon du lieu mau:
- 10/11/2026: scripts/seed_demo_2026_11_10.py + generate_demo_images.py,
  manifest test-reports/du-lieu-mau-2026-11-10.json. Script cu
  backend/scripts/cleanup_demo_data.py chi dry-run, tu choi khi co don hang.
  Du lieu tai co tien to codex_load_/codex_test_ da duoc xoa ngay 10/11.
- 14/11/2026: san pham Test1 va cac don thu thanh toan (gom 2 don payOS da tra 2000d).
- 16/11/2026: danh muc go danh cat-ve-ssinh (0 san pham).
- seed_catalog.json, seed_reviews.py, sample_lots.csv KHONG co trong DB nay.

GIU MAC DINH:
- Tai khoan owner Quan Do, nhan vien Thanh Pham, nhanvien_pethome
- San pham that "Vong co kem ten", danh muc "Vong co thu cung", 2 anh, lo ton kho
- 3 don hang cua "Vong co kem ten" (Q3WERNX9BG, TWCE6TDY16, 0266MCCOPV)
- 4 trang chinh sach, phi van chuyen, banner trang chu (anh tren R2)
- Khong dong, khong sua alembic_version

CHAY (trong thu muc ~/code/PS_project, SAU KHI backup ~/bin/backup-pethome.sh):

  sg docker -c 'docker compose exec -T fastapi-api python -' \\
    < scripts/de_xuat_xoa_du_lieu_mau_2026_11_24.py

  # Them --apply chi khi da chot cac co:

  sg docker -c 'docker compose exec -T fastapi-api python - -- --apply \\
    --include-unpaid-cancelled-orders --include-demo-cod-order \\
    --include-paid-payos-orders' \\
    < scripts/de_xuat_xoa_du_lieu_mau_2026_11_24.py

Khong in mat khau, token, email, so dien thoai.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from datetime import datetime, timezone

from sqlalchemy import MetaData, delete, or_, select, text, update

from app.core.database import AsyncSessionLocal
from app.core.revalidation import _tasks, schedule
from app.core.storage import get_storage

DEMO_CATEGORY_SLUGS = (
    "thuc-an-cho",
    "thuc-an-meo",
    "thuc-an-hat",
    "cat-ve-sinh",
    "do-choi",
    "phu-kien",
    "cham-soc-ve-sinh",
    "chuong-dem",
    "vitamin-dinh-duong",
)
TYPO_CATEGORY_SLUG = "cat-ve-ssinh"
KEEP_CATEGORY_SLUGS = ("vong-co-thu-cung",)
KEEP_PRODUCT_SLUGS = ("vong-co-kem-ten",)
KEEP_ORDER_CODES = ("Q3WERNX9BG", "TWCE6TDY16", "0266MCCOPV")
PAID_PAYOS_ORDER_CODES = ("EPL3ONOL33", "TFSQ0Q21CA")
DEMO_COD_ORDER_CODES = ("4BPFQYO4GG",)
TEST_USERNAMES = ("qa_tester_pethome", "thanhcoi123", "concatrenat1")
KEEP_USERNAMES = ("nhanvien_pethome",)
KEEP_OWNER_ROLE = "owner"


def parse_args(argv: list[str]) -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--apply", action="store_true", help="Thuc su xoa. Mac dinh chi in ke hoach.")
    p.add_argument(
        "--include-unpaid-cancelled-orders",
        action="store_true",
        help="Xoa don huy/chua thanh toan gan hang mau hoac Test1 (khong gom don payOS da tra).",
    )
    p.add_argument(
        "--include-demo-cod-order",
        action="store_true",
        help="Xoa don COD da giao 4BPFQYO4GG (35.000d, hang mau pethome-demo-11).",
    )
    p.add_argument(
        "--include-paid-payos-orders",
        action="store_true",
        help="Xoa 2 don payOS da tra that 2.000d: EPL3ONOL33 (huy, con case hoan tien) va TFSQ0Q21CA (dang gui).",
    )
    p.add_argument(
        "--include-typo-category",
        action="store_true",
        default=True,
        help="Xoa danh muc go danh cat-ve-ssinh (mac dinh bat).",
    )
    p.add_argument("--keep-typo-category", action="store_true")
    p.add_argument(
        "--include-empty-carts",
        action="store_true",
        help="Xoa 93 gio hang dang trong (khong dung den hang).",
    )
    p.add_argument(
        "--include-test-users",
        action="store_true",
        help="Xoa qa_tester_pethome, thanhcoi123, concatrenat1. Khong xoa tai khoan Google/nhan vien.",
    )
    p.add_argument(
        "--include-vong-co-orders",
        action="store_true",
        help="NGUY HIEM: xoa 3 don hang cua san pham that Vong co kem ten. Mac dinh GIU.",
    )
    return p.parse_args(argv)


async def ids_where(db, table, *clauses):
    if not clauses:
        return set()
    return set((await db.scalars(select(table.c.id).where(*clauses))).all())


async def main(args: argparse.Namespace) -> int:
    typo = args.include_typo_category and not args.keep_typo_category
    async with AsyncSessionLocal() as db:
        metadata = MetaData()
        connection = await db.connection()
        await connection.run_sync(metadata.reflect)
        t = metadata.tables

        products = t["products"]
        categories = t["categories"]
        orders = t["orders"]
        users = t["users"]

        demo_products = await ids_where(db, products, products.c.slug.like("pethome-demo-%"))
        test1_products = await ids_where(db, products, products.c.slug == "test1")
        keep_products = await ids_where(db, products, products.c.slug.in_(KEEP_PRODUCT_SLUGS))
        demo_categories = await ids_where(db, categories, categories.c.slug.in_(DEMO_CATEGORY_SLUGS))
        typo_categories = await ids_where(db, categories, categories.c.slug == TYPO_CATEGORY_SLUG) if typo else set()
        keep_categories = await ids_where(db, categories, categories.c.slug.in_(KEEP_CATEGORY_SLUGS))

        demo_orders = await ids_where(
            db,
            orders,
            orders.c.id.in_(
                select(t["order_items"].c.order_id).where(t["order_items"].c.product_id.in_(demo_products))
            ),
        )
        test1_orders = await ids_where(
            db,
            orders,
            orders.c.id.in_(
                select(t["order_items"].c.order_id).where(t["order_items"].c.product_id.in_(test1_products))
            ),
        )
        keep_orders = await ids_where(db, orders, orders.c.order_code.in_(KEEP_ORDER_CODES))
        paid_payos_orders = await ids_where(db, orders, orders.c.order_code.in_(PAID_PAYOS_ORDER_CODES))
        demo_cod_orders = await ids_where(db, orders, orders.c.order_code.in_(DEMO_COD_ORDER_CODES))

        order_rows = (
            await db.execute(
                select(orders.c.id, orders.c.order_code, orders.c.status, orders.c.payment_status, orders.c.total_amount)
                .where(orders.c.id.in_(demo_orders | test1_orders | keep_orders))
            )
        ).all()
        order_by_id = {row.id: row for row in order_rows}

        selected_orders = set()
        blockers = []

        def consider_order(oid, reason_needed: str, allowed: bool) -> None:
            row = order_by_id[oid]
            if allowed:
                selected_orders.add(oid)
            else:
                blockers.append(
                    {
                        "order_code": row.order_code,
                        "status": row.status,
                        "payment_status": row.payment_status,
                        "total_amount": int(row.total_amount),
                        "needs_flag": reason_needed,
                    }
                )

        for oid in sorted(demo_orders | test1_orders, key=lambda x: order_by_id[x].order_code):
            row = order_by_id[oid]
            if oid in keep_orders and not args.include_vong_co_orders:
                blockers.append(
                    {
                        "order_code": row.order_code,
                        "status": row.status,
                        "payment_status": row.payment_status,
                        "total_amount": int(row.total_amount),
                        "needs_flag": "--include-vong-co-orders (mac dinh GIU)",
                    }
                )
                continue
            if oid in paid_payos_orders:
                consider_order(oid, "--include-paid-payos-orders", args.include_paid_payos_orders)
            elif oid in demo_cod_orders:
                consider_order(oid, "--include-demo-cod-order", args.include_demo_cod_order)
            elif row.status == "cancelled" and row.payment_status == "unpaid":
                consider_order(
                    oid, "--include-unpaid-cancelled-orders", args.include_unpaid_cancelled_orders
                )
            else:
                consider_order(oid, "flag tuong ung (don khong nam trong nhom da biet)", False)

        if args.include_vong_co_orders:
            selected_orders |= keep_orders

        # San pham/danh muc chi xoa khi khong con don hang dang giu.
        blocked_products = set()
        remaining_order_items = (
            await db.execute(
                select(t["order_items"].c.product_id, t["order_items"].c.order_id)
                .where(t["order_items"].c.product_id.in_(demo_products | test1_products))
            )
        ).all()
        for product_id, order_id in remaining_order_items:
            if order_id not in selected_orders:
                blocked_products.add(product_id)

        # Khong xoa dut mot phan catalog mau: neu con don chan, giu toan bo hang mau/Test1.
        # Van co the xoa danh muc go danh (0 san pham).
        if blocked_products & (demo_products | test1_products):
            selected_products = set()
            remaining_in_demo_cats = set(demo_categories)
            selected_categories = set(typo_categories)
        else:
            selected_products = (demo_products | test1_products) - keep_products
            remaining_in_demo_cats = set()
            selected_categories = set(demo_categories) | typo_categories
        selected_categories -= keep_categories

        # Cong dong / cuu ho: toan bo ban ghi hien co deu khop manifest mau 10/11.
        selected_posts = set((await db.scalars(select(t["community_posts"].c.id))).all())
        selected_animals = set((await db.scalars(select(t["rescue_animals"].c.id))).all())
        selected_uploads = set((await db.scalars(select(t["community_uploads"].c.id))).all())

        selected_users = set()
        if args.include_test_users:
            selected_users = await ids_where(db, users, users.c.username.in_(TEST_USERNAMES))
            # Khong bao gio xoa owner hoac nhan vien chinh.
            protected = await ids_where(
                db,
                users,
                or_(users.c.role == KEEP_OWNER_ROLE, users.c.username.in_(KEEP_USERNAMES)),
            )
            selected_users -= protected

        selected: dict[str, set] = defaultdict(set)
        selected["products"] = selected_products
        selected["categories"] = selected_categories
        selected["orders"] = selected_orders
        selected["community_posts"] = selected_posts
        selected["rescue_animals"] = selected_animals
        selected["community_uploads"] = selected_uploads
        selected["users"] = selected_users

        # Lan toa theo FK uuid id -> id.
        changed = True
        while changed:
            changed = False
            for name, child in t.items():
                if "id" not in child.c:
                    continue
                clauses = []
                for fk in child.foreign_keys:
                    parent = fk.column.table.name
                    if fk.column.name == "id" and selected.get(parent):
                        clauses.append(fk.parent.in_(selected[parent]))
                if not clauses:
                    continue
                ids = set((await db.scalars(select(child.c.id).where(or_(*clauses)))).all())
                # Khong lan vao du lieu phai giu.
                if name == "products":
                    ids -= keep_products | blocked_products
                if name == "categories":
                    ids -= keep_categories | remaining_in_demo_cats
                if name == "orders":
                    ids &= selected_orders  # chi don da chon
                if name == "users":
                    ids &= selected_users
                added = ids - selected[name]
                if added:
                    selected[name].update(added)
                    changed = True

        # Bang tham chieu logic (khong luon co FK).
        resources = set().union(*selected.values()) if selected else set()
        for name, col in (
            ("rescue_audit", "resource_id"),
            ("rescue_publications", "resource_id"),
            ("community_receipts", "resource_id"),
        ):
            if name in t and resources:
                selected[name].update(
                    (await db.scalars(select(t[name].c.id).where(t[name].c[col].in_(resources)))).all()
                )

        if "community_job_outbox" in t and resources:
            jobs = t["community_job_outbox"]
            conditions = []
            for field in ("user_id", "post_id", "animal_id"):
                if field in jobs.c or True:
                    conditions.append(jobs.c.payload[field].astext.in_([str(x) for x in resources]))
            selected[jobs.name].update(
                (await db.scalars(select(jobs.c.id).where(or_(*conditions)))).all()
            )

        if "rescue_operation_receipts" in t and resources:
            receipts = t["rescue_operation_receipts"]
            selected[receipts.name].update(
                (
                    await db.scalars(
                        select(receipts.c.id).where(
                            receipts.c.result["id"].astext.in_([str(x) for x in resources])
                        )
                    )
                ).all()
            )

        if "commerce_jobs" in t and selected["orders"]:
            jobs = t["commerce_jobs"]
            order_ids = [str(x) for x in selected["orders"]]
            selected["commerce_jobs"].update(
                (
                    await db.scalars(
                        select(jobs.c.id).where(
                            or_(*[jobs.c.business_key.like("%:" + oid) for oid in order_ids])
                        )
                    )
                ).all()
            )

        if "checkout_quotes" in t and selected["orders"]:
            q = t["checkout_quotes"]
            selected["checkout_quotes"].update(
                (await db.scalars(select(q.c.id).where(q.c.order_id.in_(selected["orders"])))).all()
            )

        if "operation_cases" in t and selected["orders"]:
            oc = t["operation_cases"]
            selected["operation_cases"].update(
                (await db.scalars(select(oc.c.id).where(oc.c.order_id.in_(selected["orders"])))).all()
            )

        if "community_notifications" in t and selected["community_posts"]:
            notif = t["community_notifications"]
            post_ids = [str(x) for x in selected["community_posts"]]
            selected["community_notifications"].update(
                (
                    await db.scalars(
                        select(notif.c.id).where(
                            or_(*[notif.c.href.like("%" + pid + "%") for pid in post_ids])
                        )
                    )
                ).all()
            )

        if "community_job_outbox" in t and selected["community_posts"]:
            jobs = t["community_job_outbox"]
            post_ids = [str(x) for x in selected["community_posts"]]
            selected["community_job_outbox"].update(
                (
                    await db.scalars(
                        select(jobs.c.id).where(
                            or_(*[jobs.c.payload["href"].astext.like("%" + pid + "%") for pid in post_ids])
                        )
                    )
                ).all()
            )

        if args.include_paid_payos_orders and "webhook_events" in t:
            # 3 su kien payOS 14/11 deu la lan thu Test1; khong khop FK truc tiep.
            ev = t["webhook_events"]
            selected["webhook_events"].update(
                (
                    await db.scalars(
                        select(ev.c.id).where(
                            ev.c.provider == "payos",
                            ev.c.received_at < datetime(2026, 11, 16, tzinfo=timezone.utc),
                        )
                    )
                ).all()
            )

        if args.include_empty_carts and "carts" in t:
            carts = t["carts"]
            empty = set((await db.scalars(select(carts.c.id))).all())
            if "cart_items" in t:
                nonempty = set(
                    (await db.scalars(select(t["cart_items"].c.cart_id).distinct())).all()
                )
                empty -= nonempty
            # Khong xoa gio cua user chua chon neu con hang; o day gio deu trong.
            selected["carts"].update(empty)

        # Anh can xoa (chi local volume; banner R2 khong dong toi).
        objects: list[tuple[str, bool]] = []
        for name, col, public in (
            ("product_images", "storage_key", True),
            ("community_uploads", "object_key", False),
        ):
            if name not in t or not selected.get(name):
                continue
            for key in (await db.scalars(select(t[name].c[col]).where(t[name].c.id.in_(selected[name])))).all():
                if key:
                    objects.append((key, public))

        # Nav items tro toi danh muc mau.
        nav_keys_to_drop = {f"category:{cid}" for cid in selected["categories"]}

        plan = {k: len(v) for k, v in sorted(selected.items()) if v}
        refusals = []
        if blocked_products & demo_products:
            refusals.append(
                "Chua xoa het don gan hang mau (pethome-demo-*), nen giu lai cac san pham mau con don."
            )
        if blocked_products & test1_products:
            refusals.append("Chua xoa het don gan Test1, nen giu lai san pham Test1 va danh muc thuc-an-meo neu can.")
        if keep_products & selected_products:
            refusals.append("Loi: ke hoach dung vao san pham that Vong co kem ten — DUNG.")

        report = {
            "apply": bool(args.apply),
            "plan_counts": plan,
            "storage_objects_local": len(objects),
            "nav_keys_to_drop": sorted(nav_keys_to_drop),
            "blockers_need_flags": blockers,
            "refusals_if_apply_catalog": refusals,
            "kept": {
                "products": sorted(
                    (await db.scalars(select(products.c.slug).where(products.c.id.in_(keep_products)))).all()
                ),
                "categories": sorted(
                    (
                        await db.scalars(
                            select(categories.c.slug).where(categories.c.slug.in_(KEEP_CATEGORY_SLUGS))
                        )
                    ).all()
                ),
                "order_codes": list(KEEP_ORDER_CODES) if not args.include_vong_co_orders else [],
                "policy_pages": "all",
                "home_banners_r2": "keep",
                "shop_shipping_settings": "keep",
                "staff_and_owner": "keep",
            },
            "notes": [
                "Chay backup ~/bin/backup-pethome.sh truoc khi --apply.",
                "Don EPL3ONOL33 da tra payOS 2000d roi huy; con operation_cases refund_required mo. Nen hoan tien tren payOS truoc khi xoa.",
                "Banner trang chu luu tren R2 (media.gaumeoshop.com), khong xoa.",
                "Khong bat STORAGE_BACKEND=s3 cho anh san pham; anh mau nam volume ps_project_community_uploads.",
            ],
        }
        print(json.dumps(report, ensure_ascii=False, indent=2, default=str), flush=True)

        if keep_products & selected_products:
            print("REFUSING: plan would delete the real product.", file=sys.stderr)
            return 2

        if not args.apply:
            return 0

        if (blocked_products & (demo_products | test1_products)) and (
            args.include_unpaid_cancelled_orders or args.include_demo_cod_order or args.include_paid_payos_orders
        ):
            # User asked to clean catalog but blockers remain.
            print("REFUSING apply: still have orders blocking catalog rows. See blockers_need_flags.", file=sys.stderr)
            return 2

        # Xoa file sau khi commit DB. Xoa hang theo thu tu FK: children first.
        archive = t.get("admin_archives") or t.get("admin_archive")
        if archive is not None and resources:
            await db.execute(delete(archive).where(archive.c.resource_id.in_(resources)))

        # stock_movements va inventory_lots la RESTRICT — xoa truoc variant/product.
        for name in (
            "stock_movements",
            "lot_allocations",
            "payments",
            "order_status_history",
            "order_items",
            "operation_cases",
            "checkout_quotes",
            "commerce_jobs",
            "webhook_events",
            "orders",
            "community_notifications",
            "community_audit_logs",
            "community_receipts",
            "community_post_images",
            "community_job_outbox",
            "community_posts",
            "community_uploads",
            "rescue_operation_receipts",
            "rescue_audit",
            "rescue_publications",
            "rescue_animals",
            "inventory_lots",
            "product_images",
            "product_variants",
            "products",
            "categories",
            "cart_items",
            "carts",
            "refresh_tokens",
            "password_reset_tokens",
            "customer_addresses",
            "users",
        ):
            table = t.get(name)
            if table is not None and selected.get(name) and "id" in table.c:
                await db.execute(delete(table).where(table.c.id.in_(selected[name])))

        # Mot so bang khong dung cot id (admin_archives da xu ly).
        if "webhook_events" in t and args.include_paid_payos_orders and "webhook_events" not in plan:
            # Xoa webhook payOS ngay 14/11 neu dang xoa don tra that; chi khi da chon 2 don do.
            pass

        nav = t.get("shop_navigation_settings")
        if nav is not None and nav_keys_to_drop:
            row = (await db.execute(select(nav))).mappings().first()
            if row and row.get("items"):
                items = [item for item in row["items"] if item.get("key") not in nav_keys_to_drop]
                await db.execute(nav.update().where(nav.c.id == 1).values(items=items))

        await db.commit()
        storage = get_storage()
        for key, public in objects:
            storage.delete(key, public=public)
        schedule({"products", "categories", "community", "rescue", "station-config"})
        if _tasks:
            import asyncio

            await asyncio.gather(*list(_tasks), return_exceptions=True)
        print("Cleanup committed; local storage objects deleted. Banners on R2 untouched.", flush=True)
        return 0


if __name__ == "__main__":
    import asyncio

    argv = sys.argv[1:]
    if argv and argv[0] == "--":
        argv = argv[1:]
    raise SystemExit(asyncio.run(main(parse_args(argv))))
