#!/usr/bin/env python3
"""Xoa an toan du lieu mau do AI tao (manifest 2026-11-10 + tien to pethome-demo-/codex_*).

An toan tuyet doi cho du lieu that:
- Chi xoa san pham trong manifest AI (60 SP pethome-demo-*) va codex_test_/codex_load_
  (them --include-test1 neu muon xoa ca SP thu nghiem slug=test1).
- Chi xoa danh muc mau NEU KHONG CON san pham that nao nam trong danh muc do.
- Chi xoa tin cong dong / ho so cuu ho / anh upload khop dung UUID manifest AI 10/11
  (KHONG xoa tin/be that tao sau do).
- Mac dinh CHI XEM TRUOC (dry-run), khong ghi DB. Them --apply de xoa that.

Cach chay tren server (trong thu muc ~/code/PS_project):
  # 1. Xem truoc (khong xoa):
  docker compose exec -T fastapi-api python - < scripts/cleanup_ai_demo_data.py

  # 2. Xoa du lieu mau (va don thu nghiem chi chua hang mau, chua tra payOS):
  docker compose exec -T fastapi-api python - -- --apply --include-demo-orders < scripts/cleanup_ai_demo_data.py

  # 3. Neu muon xoa luon ca SP Test1 va don payOS thu nghiem da thanh toan:
  docker compose exec -T fastapi-api python - -- --apply --include-demo-orders --include-paid-demo-orders --include-test1 < scripts/cleanup_ai_demo_data.py
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from collections import defaultdict
from uuid import UUID

from sqlalchemy import MetaData, delete, or_, select

from app.core.database import AsyncSessionLocal
from app.core.revalidation import _tasks, schedule
from app.core.storage import get_storage

MANIFEST_CATEGORY_IDS = (
    "5e5b407f-4dd0-476f-8071-8e793782ba1d",
    "f9db9f80-9086-42f4-8f4e-592de910190d",
    "154504fd-8b8d-4ee9-afc4-f2be38d5976a",
    "02bb2e29-a1b3-42da-a580-ac629051c50a",
    "e875f060-4781-45e6-86bc-8c94ff795057",
    "2de3eadc-2ac7-404e-93f7-662654722a43",
    "b517046e-685a-47ba-bb33-b012560c3840",
    "af47b04c-1357-4c7f-b70d-dd478298afae",
    "256ec937-c372-43b5-9346-93c9cf739cc3",
)

MANIFEST_PRODUCT_IDS = (
    "81e060ba-9446-40d4-8877-849bb25a919c",
    "f609fe5b-dbdc-4eb2-9072-a34d1fa8f099",
    "8c4046e4-22d5-4164-82c4-dfaa21c94570",
    "034a0d55-9ae3-4255-bf50-6165cc97d063",
    "c1771a76-5a7c-4951-b2ea-b765b00ba245",
    "3eec715d-b032-441d-8845-7cf2cd928670",
    "d22150ac-e79c-43ee-a88a-063154a7004d",
    "64d6fe07-eb5e-47fe-b876-0fd0df7854d0",
    "49202c64-d7b2-4e17-87cd-2768fc063145",
    "a4aea197-bd92-43a8-8cc9-c06a3d1f7f45",
    "d998cbd5-7da2-4638-acba-4d7f881d8a18",
    "add90b9b-f0ec-47f9-8318-176ad00d11e2",
    "911cc2d6-5199-4faf-8082-42185d90207e",
    "6e94b905-e5e4-4251-9726-866c98efac37",
    "8a4c67c9-9d54-4c36-9dc4-768831b736bf",
    "c350041d-8ed7-4e9c-8170-b3e87c372504",
    "c7cc3769-a686-49dd-bb8e-604194d41882",
    "afeafc19-7746-48ee-83a0-295123546f51",
    "615d10d1-6f77-452f-95de-4a47fd15a21b",
    "1a42dcb6-bec2-4c78-ac30-d6f24e63f015",
    "c910e8c7-514b-499e-8ec6-03b977b37f22",
    "8a69448b-864c-48f0-9e04-e83c3c371459",
    "70a36d04-f3c0-4689-80be-e1b7f3fd8abe",
    "bbaf7689-935a-4464-9139-8be0508d1194",
    "011a97ca-d82e-4e9b-bc2f-6da667ed29b5",
    "fc76db7e-a07d-45de-a379-8ee7c23a2394",
    "2be06c65-4db6-40b8-aefb-0e1da31ef0bf",
    "5ae39aee-1e37-4590-afbf-6bf4d6b94517",
    "8b885fe6-f4f8-437e-a33e-3ad0626ff9de",
    "814fc6d1-7f81-4255-aeb5-fddb18990252",
    "890df95b-a22d-4679-af09-345ac16237f8",
    "99506d34-03fa-4a41-8f3d-fee9dd8fa36c",
    "8e0f662c-e798-4ed6-a72f-b7d07767e210",
    "189c02c1-a750-4fc5-b964-15b09bb7dbde",
    "bd758f20-0496-4e03-a84c-8c29b3941451",
    "aeb61307-411b-48f2-b733-227f4f56fd4e",
    "cf569097-6cae-4805-b817-34669d9d8218",
    "7020e008-a840-4717-ab6c-1d99f023fece",
    "8052601f-cf16-46f4-bd20-fcbe963e2215",
    "64a9bfad-03f7-49cb-97f6-bb003502e6af",
    "5a52453f-b8c7-4792-adda-ee587223bd54",
    "2b0e69f0-3774-40d1-a2ef-38676c072a8b",
    "a15b8c28-7e6d-4c10-bbc5-0f5ee40da6dc",
    "67c42b7c-dca1-4dac-9f11-2cf1f056c5e4",
    "7b3a8cea-93d7-485f-8c6f-baee106b9ef7",
    "9194b79e-e8a5-41d8-b76e-7d4d12e5d492",
    "f6739b29-3b1e-490b-851e-81adb4c31236",
    "5a12e8c4-f64a-4edb-a489-587376beb3b4",
    "8cdad7c7-83c9-4bf6-9c63-25aaef4a1261",
    "ffe4d748-f782-4efc-8da2-fb0067ae1625",
    "4956f814-ffeb-4f63-8059-55a066fcd62d",
    "62516dc8-2029-49e3-aa9e-934ba712ee21",
    "8213420c-49b9-4954-9f80-d8bf57f2c2aa",
    "5ddde8cf-9017-44cb-9168-36fc4b6d002a",
    "1688d82b-9174-40b8-b14f-f470fa93e7ab",
    "826404c5-8277-4ab4-86ce-8ea15aa212cd",
    "cc9896a0-9f7a-462d-8695-c5ef85fdf55a",
    "63e109af-b3ca-41de-b865-6fde40d45475",
    "c1ed9b8f-4eb1-4d9f-9a47-df5b42cc0a64",
    "2c4b9319-a557-492e-b84d-634a8acdf8e2",
)

MANIFEST_POST_IDS = (
    "a39cbc5d-2aac-42da-bc0c-4b96f87ca9af",
    "55c01821-eca0-41d0-91db-78dfb4ef00aa",
    "1a1c3210-a7fa-4ba2-9c1d-536b25bd72b3",
    "4d2bffeb-2870-469d-aabe-b68828bb68a3",
    "14047923-b415-4e35-8773-cecf448d9ad8",
    "5b2d9594-6d23-4a10-a3d4-5caee2307457",
    "875c1fa2-9af6-4db9-b419-c0dde062a596",
    "844b0766-ea18-48c0-b2d5-ce5897d38cb3",
    "550ff7f9-61b4-4214-8051-6a29fa85ca3a",
    "5f02b3cd-0873-42f3-ad69-cc9e68817e6d",
    "96bd1830-e9c1-453b-8894-bdae5d8a92c7",
    "2a5e4caf-bcc6-4dec-9ff3-4900c5667a51",
    "c64d681c-74e0-4ba7-8136-f552b153dd8e",
    "76af154d-67f4-4dab-9fd5-ffd4d247a673",
    "d8fe5e40-1005-4a26-a3d9-1fdb4f7dbd89",
    "f228f5ee-0544-409f-ba73-722343e9f1a2",
    "c9ac1d08-096c-4add-9f47-f50b18d060a4",
    "9c07c622-fb30-4863-9a1a-753e638ce097",
)

MANIFEST_ANIMAL_IDS = (
    "6f0e8130-834b-4201-abea-137365c26cd1",
    "90f2df53-ad87-4b87-a454-ec526b1232bc",
    "5a658f22-5258-4039-a12c-e3d16e4d3436",
    "e7c331d4-a78c-4b37-8ac0-103a203698f5",
    "9a799b40-4c15-42ad-b6d6-d01c3af3bf60",
    "a98a3fa0-3a2a-447d-af9d-1a5f1aaa89a4",
    "b9632fc9-3f8a-4150-ac35-3a5a1ed9e467",
    "6ebf841d-645d-4e86-ad49-2eff6b97c2b2",
    "947cac96-589c-4fe6-a470-2da84e1fc909",
)

MANIFEST_UPLOAD_IDS = (
    "4a95599f-81fe-4c80-a9d6-df5e3df3cd67",
    "106e0e70-7d6f-4068-a851-50c810e3773a",
    "c75c2bb2-3899-448e-8a36-e0e621ea5989",
    "e9c2d4c5-17be-4594-89fc-4e558cb3cce9",
    "7117ffb4-2ffe-409c-abf5-27159f43cfe0",
    "6035f394-5532-4391-ada6-0734a70c6628",
    "06afa351-c02f-42a8-bd3f-827dc8e15a09",
    "d6747260-f9e2-4683-bb36-5cc5b3bc3929",
    "0b0e559c-bd11-46b8-abd5-892ea0673d51",
    "4b4c8f95-86bc-4832-8451-f0de8659a69c",
    "f0d08dcc-79c9-44c8-b4aa-c13fa99b1973",
    "dae2fcf4-ae00-4e48-9e63-f4c6bb150d96",
    "5beef498-6b4a-46b5-bf50-803b3c2f1bca",
    "dba2c2ba-b02c-4a24-9c64-1c240b912535",
    "bb675a91-a17e-43f6-ac74-52d58896fdbf",
    "f38eac20-dd18-43b5-8679-6eb9e314824b",
    "ab1c9f92-b84f-4218-a75a-2a2a5382f9fc",
    "51ca6121-5475-46e5-8a04-063655aa07fa",
    "e6d083dc-b7dc-4e97-8df0-b9662fc8eab8",
)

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
    "cat-ve-ssinh",
)


def parse_args(argv: list[str]) -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--apply", action="store_true", help="Thuc su xoa trong DB. Mac dinh chi xem truoc.")
    p.add_argument("--include-test1", action="store_true", help="Xoa them san pham thu nghiem slug=test1.")
    p.add_argument(
        "--include-demo-orders",
        action="store_true",
        help="Xoa cac don hang chi chua san pham mau (khong xoa don payOS da tra tru khi bat --include-paid-demo-orders).",
    )
    p.add_argument(
        "--include-paid-demo-orders",
        action="store_true",
        help="Cho phep xoa ca don payOS thu nghiem da thanh toan gan san pham mau/Test1.",
    )
    p.add_argument(
        "--include-demo-adoptions",
        action="store_true",
        help="Cho phep xoa ho so yeu cau nhan nuoi gan vao be mau 10/11 (neu co).",
    )
    return p.parse_args(argv)


async def ids_where(db, table, *clauses) -> set:
    if table is None or not clauses or "id" not in table.c:
        return set()
    return set((await db.scalars(select(table.c.id).where(*clauses))).all())


async def main(args: argparse.Namespace) -> int:
    manifest_cat_uuids = {UUID(x) for x in MANIFEST_CATEGORY_IDS}
    manifest_prod_uuids = {UUID(x) for x in MANIFEST_PRODUCT_IDS}
    manifest_post_uuids = {UUID(x) for x in MANIFEST_POST_IDS}
    manifest_animal_uuids = {UUID(x) for x in MANIFEST_ANIMAL_IDS}
    manifest_upload_uuids = {UUID(x) for x in MANIFEST_UPLOAD_IDS}

    async with AsyncSessionLocal() as db:
        metadata = MetaData()
        connection = await db.connection()
        await connection.run_sync(metadata.reflect)
        t = metadata.tables

        products = t["products"]
        categories = t["categories"]
        orders = t["orders"]
        order_items = t["order_items"]
        variants = t["product_variants"]

        # 1. Xac dinh chinh xac san pham mau AI
        prod_clauses = [
            products.c.id.in_(manifest_prod_uuids),
            products.c.slug.like("pethome-demo-%"),
            products.c.slug.like("codex_test_%"),
            products.c.slug.like("codex_load_%"),
        ]
        if args.include_test1:
            prod_clauses.append(products.c.slug == "test1")
        candidate_products = await ids_where(db, products, or_(*prod_clauses))

        # Kiem tra combo that co dung bien the mau khong
        combo_blocked_products = set()
        if "combo_components" in t and candidate_products:
            cc = t["combo_components"]
            demo_variant_ids = await ids_where(db, variants, variants.c.product_id.in_(candidate_products))
            if demo_variant_ids:
                combo_rows = (
                    await db.execute(
                        select(cc.c.combo_product_id, variants.c.product_id)
                        .join(variants, cc.c.component_variant_id == variants.c.id)
                        .where(cc.c.component_variant_id.in_(demo_variant_ids))
                    )
                ).all()
                for combo_pid, comp_pid in combo_rows:
                    if combo_pid not in candidate_products:
                        combo_blocked_products.add(comp_pid)

        # 2. Kiem tra don hang lien quan toi san pham mau
        selected_orders: set = set()
        blocked_orders: list[dict] = []
        order_blocked_products: set = set()

        if candidate_products:
            touched_order_ids = set(
                (
                    await db.scalars(
                        select(order_items.c.order_id)
                        .where(order_items.c.product_id.in_(candidate_products))
                        .distinct()
                    )
                ).all()
            )
            if touched_order_ids:
                order_rows = (
                    await db.execute(
                        select(
                            orders.c.id,
                            orders.c.order_code,
                            orders.c.status,
                            orders.c.payment_method,
                            orders.c.payment_status,
                            orders.c.total_amount,
                        ).where(orders.c.id.in_(touched_order_ids))
                    )
                ).all()
                items_by_order: dict = defaultdict(set)
                for oid, pid in (
                    await db.execute(
                        select(order_items.c.order_id, order_items.c.product_id).where(
                            order_items.c.order_id.in_(touched_order_ids)
                        )
                    )
                ).all():
                    items_by_order[oid].add(pid)

                for row in sorted(order_rows, key=lambda r: r.order_code):
                    pids = items_by_order[row.id]
                    has_real_product = bool(pids - candidate_products)
                    is_paid_payos = row.payment_method == "payos" and row.payment_status == "paid"

                    if has_real_product:
                        blocked_orders.append(
                            {
                                "order_code": row.order_code,
                                "status": row.status,
                                "payment_status": row.payment_status,
                                "total_amount": int(row.total_amount),
                                "reason": "Don co ca san pham that — khong tu dong xoa",
                            }
                        )
                        order_blocked_products.update(pids & candidate_products)
                    elif is_paid_payos and not args.include_paid_demo_orders:
                        blocked_orders.append(
                            {
                                "order_code": row.order_code,
                                "status": row.status,
                                "payment_status": row.payment_status,
                                "total_amount": int(row.total_amount),
                                "reason": "Don payOS da tra — them --include-paid-demo-orders neu muon xoa",
                            }
                        )
                        order_blocked_products.update(pids & candidate_products)
                    elif not args.include_demo_orders and not is_paid_payos:
                        blocked_orders.append(
                            {
                                "order_code": row.order_code,
                                "status": row.status,
                                "payment_status": row.payment_status,
                                "total_amount": int(row.total_amount),
                                "reason": "Don gan hang mau — them --include-demo-orders neu muon xoa",
                            }
                        )
                        order_blocked_products.update(pids & candidate_products)
                    else:
                        selected_orders.add(row.id)

        selected_products = candidate_products - order_blocked_products - combo_blocked_products

        # 3. Danh muc mau: CHI xoa danh muc khong con san pham that (va khong con danh muc con that)
        candidate_categories = await ids_where(
            db,
            categories,
            or_(
                categories.c.id.in_(manifest_cat_uuids),
                categories.c.slug.in_(DEMO_CATEGORY_SLUGS),
                categories.c.slug.like("codex_test_%"),
                categories.c.slug.like("codex_load_%"),
            ),
        )
        kept_demo_categories: list[dict] = []
        selected_categories: set = set()
        if candidate_categories:
            cat_rows = (
                await db.execute(
                    select(categories.c.id, categories.c.slug, categories.c.name).where(
                        categories.c.id.in_(candidate_categories)
                    )
                )
            ).all()
            for crow in cat_rows:
                remaining_clause = (
                    (products.c.category_id == crow.id) & (~products.c.id.in_(selected_products))
                    if selected_products
                    else (products.c.category_id == crow.id)
                )
                remaining_prods = (await db.scalars(select(products.c.slug).where(remaining_clause))).all()
                child_cats = (
                    await db.scalars(
                        select(categories.c.slug).where(
                            categories.c.parent_id == crow.id,
                            ~categories.c.id.in_(candidate_categories),
                        )
                    )
                ).all()
                if remaining_prods or child_cats:
                    kept_demo_categories.append(
                        {
                            "slug": crow.slug,
                            "name": crow.name,
                            "reason": f"Dang chua {len(remaining_prods)} SP giu lai",
                            "sample_kept_products": list(remaining_prods[:5]),
                        }
                    )
                else:
                    selected_categories.add(crow.id)

        # 4. Cong dong & Cuu ho: CHI xoa dung UUID manifest AI 10/11 + tien to codex_
        selected_posts = await ids_where(
            db,
            t.get("community_posts"),
            or_(
                t["community_posts"].c.id.in_(manifest_post_uuids),
                t["community_posts"].c.title.like("codex_test_%"),
                t["community_posts"].c.title.like("codex_load_%"),
            ),
        )
        candidate_animals = await ids_where(
            db,
            t.get("rescue_animals"),
            t["rescue_animals"].c.id.in_(manifest_animal_uuids),
        )
        selected_uploads = await ids_where(
            db,
            t.get("community_uploads"),
            t["community_uploads"].c.id.in_(manifest_upload_uuids),
        )

        # Kiem tra ho so nhan nuoi gan vao be mau
        adoption_blocked_animals = set()
        blocked_adoptions = 0
        if "adoption_requests" in t and candidate_animals and not args.include_demo_adoptions:
            ar = t["adoption_requests"]
            col = ar.c.get("animal_id")
            if col is not None:
                linked = (await db.scalars(select(col).where(col.in_(candidate_animals)))).all()
                if linked:
                    adoption_blocked_animals.update(linked)
                    blocked_adoptions = len(linked)
        selected_animals = candidate_animals - adoption_blocked_animals

        # 5. Lan toa FK an toan (chi trong pham vi bang con, KHONG lan vao bang goc)
        selected: dict[str, set] = defaultdict(set)
        selected["products"] = selected_products
        selected["categories"] = selected_categories
        selected["orders"] = selected_orders
        selected["community_posts"] = selected_posts
        selected["rescue_animals"] = selected_animals
        selected["community_uploads"] = selected_uploads

        changed = True
        while changed:
            changed = False
            for name, child in t.items():
                if "id" not in child.c:
                    continue
                if name in ("products", "categories", "orders", "users", "community_posts", "rescue_animals"):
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

        # Bang tham chieu logic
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
            res_strs = [str(x) for x in resources]
            selected["community_job_outbox"].update(
                (
                    await db.scalars(
                        select(jobs.c.id).where(
                            or_(
                                jobs.c.payload["user_id"].astext.in_(res_strs),
                                jobs.c.payload["post_id"].astext.in_(res_strs),
                                jobs.c.payload["animal_id"].astext.in_(res_strs),
                            )
                        )
                    )
                ).all()
            )

        if "community_notifications" in t and selected["community_posts"]:
            notif = t["community_notifications"]
            post_strs = [str(x) for x in selected["community_posts"]]
            selected["community_notifications"].update(
                (
                    await db.scalars(
                        select(notif.c.id).where(
                            or_(*[notif.c.href.like("%" + pid + "%") for pid in post_strs])
                        )
                    )
                ).all()
            )

        if "rescue_operation_receipts" in t and resources:
            receipts = t["rescue_operation_receipts"]
            res_strs = [str(x) for x in resources]
            selected["rescue_operation_receipts"].update(
                (
                    await db.scalars(
                        select(receipts.c.id).where(receipts.c.result["id"].astext.in_(res_strs))
                    )
                ).all()
            )

        if "commerce_jobs" in t and selected["orders"]:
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

        # Thu thap file anh local cua du lieu mau (khong bao gio dong banner R2)
        objects: list[tuple[str, bool]] = []
        for name, col, public in (
            ("product_images", "storage_key", True),
            ("community_uploads", "object_key", False),
        ):
            if name in t and selected.get(name):
                for key in (
                    await db.scalars(select(t[name].c[col]).where(t[name].c.id.in_(selected[name])))
                ).all():
                    if key:
                        objects.append((key, public))

        # Thong ke du lieu THAT se duoc giu lai
        kept_prod_clause = ~products.c.id.in_(selected_products) if selected_products else True
        kept_products_list = (await db.scalars(select(products.c.name).where(kept_prod_clause))).all()
        kept_animals_count = (
            (
                await db.scalars(
                    select(t["rescue_animals"].c.id).where(
                        ~t["rescue_animals"].c.id.in_(selected_animals) if selected_animals else True
                    )
                )
            ).all()
            if "rescue_animals" in t
            else []
        )
        kept_posts_count = (
            (
                await db.scalars(
                    select(t["community_posts"].c.id).where(
                        ~t["community_posts"].c.id.in_(selected_posts) if selected_posts else True
                    )
                )
            ).all()
            if "community_posts" in t
            else []
        )

        report = {
            "mode": "APPLY" if args.apply else "DRY-RUN (chua xoa)",
            "will_delete_counts": {k: len(v) for k, v in sorted(selected.items()) if v},
            "will_delete_local_files": len(objects),
            "blocked_by_orders": blocked_orders,
            "blocked_by_combo_products": len(combo_blocked_products),
            "blocked_by_adoptions": blocked_adoptions,
            "kept_demo_categories_still_in_use": kept_demo_categories,
            "kept_real_data_summary": {
                "products_kept_count": len(kept_products_list),
                "products_kept_names": list(kept_products_list[:20]),
                "rescue_animals_kept_count": len(kept_animals_count),
                "community_posts_kept_count": len(kept_posts_count),
            },
        }
        print(json.dumps(report, ensure_ascii=False, indent=2), flush=True)

        if not args.apply:
            return 0

        if not any(selected.values()):
            print("Khong co ban ghi mau nao can xoa.", flush=True)
            return 0

        archive = t["admin_archives"] if "admin_archives" in t else t.get("admin_archive")
        if archive is not None and resources:
            await db.execute(delete(archive).where(archive.c.resource_id.in_(resources)))

        # Xoa theo thu tu nguoc FK do PostgreSQL/SQLAlchemy tu tinh (bang con truoc, bang cha sau).
        for table in reversed(metadata.sorted_tables):
            if selected.get(table.name) and "id" in table.c:
                await db.execute(delete(table).where(table.c.id.in_(selected[table.name])))

        nav = t.get("shop_navigation_settings")
        nav_keys_to_drop = {f"category:{cid}" for cid in selected_categories}
        if nav is not None and nav_keys_to_drop:
            row = (await db.execute(select(nav))).mappings().first()
            if row and row.get("items"):
                items = [item for item in row["items"] if item.get("key") not in nav_keys_to_drop]
                await db.execute(nav.update().where(nav.c.id == 1).values(items=items))

        await db.commit()

        storage = get_storage()
        for key, public in objects:
            try:
                storage.delete(key, public=public)
            except Exception as exc:
                print(f"Warning: could not delete storage key {key}: {exc}", file=sys.stderr)

        schedule({"products", "categories", "community", "rescue", "station-config"})
        if _tasks:
            await asyncio.gather(*list(_tasks), return_exceptions=True)

        print("Da xoa xong du lieu mau AI va cap nhat lai cache!", flush=True)
        return 0


if __name__ == "__main__":
    argv = sys.argv[1:]
    if argv and argv[0] == "--":
        argv = argv[1:]
    raise SystemExit(asyncio.run(main(parse_args(argv))))
