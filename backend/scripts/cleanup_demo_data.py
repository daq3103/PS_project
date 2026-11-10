"""Delete only recorded demo IDs or strict codex_load_/codex_test_ prefixes.

Dry run by default. Run in API container with --manifest FILE (retained sample)
or --prefix codex_load_ (temporary load data). Add --apply to delete.
Refuses deletion if orders or real adoption requests depend on selected data.
"""

import argparse
import asyncio
import json
from pathlib import Path
from uuid import UUID

from app.core.database import AsyncSessionLocal
from app.core.revalidation import _tasks, schedule
from app.core.storage import get_storage
from sqlalchemy import MetaData, delete, or_, select


async def main(args):
    async with AsyncSessionLocal() as db:
        metadata = MetaData()
        connection = await db.connection()
        await connection.run_sync(metadata.reflect)
        tables = metadata.tables
        selected = {name: set() for name, t in tables.items() if "id" in t.c}
        manifest = json.loads(Path(args.manifest).read_text()) if args.manifest else None
        if manifest:
            assert manifest["date"] == "2026-11-10"
            for key, table in [
                ("categories", "categories"),
                ("products", "products"),
                ("posts", "community_posts"),
                ("animals", "rescue_animals"),
                ("lots", "inventory_lots"),
                ("uploads", "community_uploads"),
            ]:
                selected[table].update(UUID(r.get("id", r.get("upload_id"))) for r in manifest[key])
            # Prevent a supplied or stale manifest from selecting unrelated catalog rows.
            for ident in selected["products"]:
                slug = await db.scalar(
                    select(tables["products"].c.slug).where(tables["products"].c.id == ident)
                )
                assert slug is None or slug.startswith("pethome-demo-"), "Unexpected product slug"
            for ident in selected["categories"]:
                record = next(r for r in manifest["categories"] if UUID(r["id"]) == ident)
                slug = await db.scalar(
                    select(tables["categories"].c.slug).where(tables["categories"].c.id == ident)
                )
                assert slug is None or slug == record["slug"], "Unexpected category slug"
        else:
            assert args.prefix in ("codex_load_", "codex_test_")
            for table, col in [
                ("users", "username"),
                ("products", "slug"),
                ("categories", "slug"),
                ("community_posts", "title"),
            ]:
                t = tables[table]
                selected[table].update(
                    (
                        await db.scalars(
                            select(t.c.id).where(t.c[col].startswith(args.prefix, autoescape=True))
                        )
                    ).all()
                )
        root_products = set(selected["products"])
        root_animals = set(selected["rescue_animals"])
        root_categories = set(selected["categories"])
        root_lots = set(selected["inventory_lots"])
        # Build exact dependent ID sets from database foreign keys, never broad TRUNCATE.
        changed = True
        while changed:
            changed = False
            for name, child in tables.items():
                if name not in selected:
                    continue
                clauses = []
                for fk in child.foreign_keys:
                    parent = fk.column.table.name
                    if fk.column.name == "id" and selected.get(parent):
                        clauses.append(fk.parent.in_(selected[parent]))
                if clauses:
                    ids = set((await db.scalars(select(child.c.id).where(or_(*clauses)))).all())
                    added = ids - selected[name]
                    if added:
                        selected[name].update(added)
                        changed = True
        if manifest:
            assert selected["products"] <= root_products, (
                "Category has additional products; refusing"
            )
            assert selected["categories"] <= root_categories, (
                "Category has additional child categories; refusing"
            )
            assert selected["inventory_lots"] <= root_lots, (
                "Products have additional lots; refusing"
            )
            assert not selected["cart_items"], "Sample products remain in baskets; refusing"
            assert selected["rescue_animals"] <= root_animals, (
                "Post linked to an unrecorded animal; refusing"
            )
        for name in [
            "orders",
            "order_items",
            "payments",
            "adoption_requests",
            "rescue_episodes",
            "staff_role_changes",
        ]:
            assert not selected.get(name), f"Real business dependency in {name}; refusing"
        # Tables with logical IDs rather than foreign keys.
        resources = set().union(*selected.values())
        for name, col in [
            ("rescue_audit", "resource_id"),
            ("rescue_publications", "resource_id"),
            ("community_receipts", "resource_id"),
        ]:
            t = tables[name]
            selected[name].update(
                (await db.scalars(select(t.c.id).where(t.c[col].in_(resources)))).all()
            )
        jobs = tables["community_job_outbox"]
        conditions = []
        for field in ["user_id", "post_id", "animal_id"]:
            conditions.append(jobs.c.payload[field].astext.in_([str(x) for x in resources]))
        selected[jobs.name].update(
            (await db.scalars(select(jobs.c.id).where(or_(*conditions)))).all()
        )
        receipts = tables["rescue_operation_receipts"]
        selected[receipts.name].update(
            (
                await db.scalars(
                    select(receipts.c.id).where(
                        receipts.c.result["id"].astext.in_([str(x) for x in resources])
                    )
                )
            ).all()
        )
        objects = []
        for name, col, public in [
            ("product_images", "storage_key", True),
            ("community_uploads", "object_key", False),
        ]:
            t = tables[name]
            for key in (await db.scalars(select(t.c[col]).where(t.c.id.in_(selected[name])))).all():
                if key:
                    objects.append((key, public))
        plan = {k: len(v) for k, v in selected.items() if v}
        print(
            json.dumps(
                {"apply": args.apply, "plan": plan, "storage_objects": len(objects)},
                ensure_ascii=False,
            ),
            flush=True,
        )
        if not args.apply:
            return
        archive = (
            tables["admin_archives"] if "admin_archives" in tables else tables.get("admin_archive")
        )
        if archive is not None:
            await db.execute(delete(archive).where(archive.c.resource_id.in_(resources)))
        # Delete children first. Retry ordering only for cycles is deliberately omitted:
        # an unforeseen FK conflict rolls back the entire transaction safely.
        for t in reversed(metadata.sorted_tables):
            if selected.get(t.name):
                await db.execute(delete(t).where(t.c.id.in_(selected[t.name])))
        await db.commit()
        storage = get_storage()
        for key, public in objects:
            storage.delete(key, public=public)
        if manifest:
            # Restore menu only when current menu still has the exact demo categories;
            # custom entries added by an operator are retained by filtering demo keys.
            t = tables["shop_navigation_settings"]
            row = (await db.execute(select(t))).mappings().first()
            if row:
                keys = {"category:" + str(x) for x in selected["categories"]}
                items = [item for item in row["items"] if item["key"] not in keys]
                await db.execute(t.update().where(t.c.id == 1).values(items=items))
                await db.commit()
        schedule({"products", "categories", "community", "rescue", "station-config"})
        if _tasks:
            await asyncio.gather(*list(_tasks), return_exceptions=True)
        print("Cleanup committed; exact storage objects deleted.")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    group = p.add_mutually_exclusive_group(required=True)
    group.add_argument("--manifest")
    group.add_argument("--prefix", choices=["codex_load_", "codex_test_"])
    p.add_argument("--apply", action="store_true")
    asyncio.run(main(p.parse_args()))
