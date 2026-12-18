import importlib.util
import os
from pathlib import Path

import httpx
import pytest
import pytest_asyncio
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.core.database import get_db
from app.core.deps import get_current_user_optional
from app.core.validation_errors import install_validation_handlers
from app.models.user import User
from app.modules.catalog.policies import admin_router, router

PUBLIC = "/api/v1/shop/policies"
ADMIN = "/api/v1/admin/shop/policies"
SLUGS = ["doi-tra", "bao-mat", "giao-hang", "lien-he"]


def test_seed_migration():
    path = Path(__file__).resolve().parents[1] / "alembic/versions/0027_policy_pages.py"
    spec = importlib.util.spec_from_file_location("policy_migration", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    assert migration.down_revision == "0026_free_shipping_rules"

    with sa.create_engine("sqlite://").begin() as connection:
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
            pages = sa.Table("policy_pages", sa.MetaData(), autoload_with=connection)
            rows = connection.execute(sa.select(pages).order_by(pages.c.sort_order)).mappings().all()
            assert [row["slug"] for row in rows] == SLUGS
            assert [row["sort_order"] for row in rows] == [1, 2, 3, 4]
            assert all(row["is_published"] for row in rows)
            assert all("Ghi chú duyệt" not in row["content"] for row in rows)
            assert [row["product_summary"] for row in rows] == ["Đổi trả trong 7 ngày", None, "Giao 2–7 ngày", None]
            assert "[Liên hệ](/chinh-sach/lien-he)" in rows[0]["content"]
            assert "[EMAIL]" in rows[1]["content"]
            assert "](/chinh-sach/doi-tra)" in rows[2]["content"]
            assert "| Thông tin | Nội dung |" in rows[3]["content"]
            assert "[TÊN CHỦ SHOP / TÊN HỘ KINH DOANH HOẶC CÔNG TY]" in rows[3]["content"]
            assert "Khiếu nại, đổi trả, hỏi đơn" in rows[3]["content"]
            with pytest.raises(sa.exc.IntegrityError):
                with connection.begin_nested():
                    connection.execute(sa.insert(pages).values([
                        {field: rows[0][field] for field in ("slug", "title", "content", "is_published", "sort_order")}
                    ]))
            migration.downgrade()
            assert not sa.inspect(connection).has_table("policy_pages")


@pytest_asyncio.fixture
async def api_client():
    url = os.getenv("POLICY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set POLICY_TEST_DATABASE_URL to a migrated temporary PostgreSQL database.")
    engine = create_async_engine(url, hide_parameters=True)
    app = FastAPI()
    app.include_router(router)
    app.include_router(admin_router)
    install_validation_handlers(app)

    try:
        async with engine.connect() as connection, connection.begin():
            async def session():
                async with AsyncSession(bind=connection, expire_on_commit=False, join_transaction_mode="create_savepoint") as db:
                    yield db
                    await db.commit()

            app.dependency_overrides[get_db] = session
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                yield client, app
            await connection.rollback()
    finally:
        await engine.dispose()


def login(app, role, permissions=()):
    async def current_user():
        return User(role=role, staff_permissions=list(permissions))

    app.dependency_overrides[get_current_user_optional] = current_user


def payload(**changes):
    return {
        "title": "Trang chính sách thử",
        "content": "## Nội dung thử",
        "product_summary": None,
        "is_published": True,
        "sort_order": 5,
        **changes,
    }


async def test_public_policy_visibility_and_order(api_client):
    client, app = api_client
    response = await client.get(PUBLIC)
    assert response.status_code == 200
    assert [row["slug"] for row in response.json()] == SLUGS
    assert "content" not in response.json()[0]
    detail = await client.get(f"{PUBLIC}/doi-tra")
    assert detail.status_code == 200
    assert "[Liên hệ](/chinh-sach/lien-he)" in detail.json()["content"]
    assert (await client.get(f"{PUBLIC}/khong-co")).status_code == 404

    login(app, "owner")
    response = await client.put(f"{ADMIN}/doi-tra", json=payload(is_published=False, sort_order=8))
    assert response.status_code == 200
    assert response.json()["is_published"] is False
    assert (await client.get(f"{PUBLIC}/doi-tra")).status_code == 404
    assert [row["slug"] for row in (await client.get(PUBLIC)).json()] == SLUGS[1:]
    assert [row["slug"] for row in (await client.get(ADMIN)).json()] == [*SLUGS[1:], "doi-tra"]
    assert (await client.get(f"{ADMIN}/doi-tra")).json() == response.json()

    changes = payload(sort_order=0, product_summary="Đổi trả theo chính sách Shop")
    assert (await client.put(f"{ADMIN}/doi-tra", json=changes)).status_code == 200
    listed = (await client.get(PUBLIC)).json()
    assert [row["slug"] for row in listed] == SLUGS
    assert listed[0]["product_summary"] == changes["product_summary"]
    detail = (await client.get(f"{PUBLIC}/doi-tra")).json()
    assert (detail["title"], detail["content"]) == (changes["title"], changes["content"])


async def test_admin_policy_permissions(api_client):
    client, app = api_client
    slug_url = f"{ADMIN}/doi-tra"
    methods = [
        ("GET", ADMIN, None),
        ("GET", slug_url, None),
        ("POST", ADMIN, payload(slug="chinh-sach-thu")),
        ("PUT", slug_url, payload()),
        ("DELETE", slug_url, None),
    ]
    for method, url, body in methods:
        assert (await client.request(method, url, json=body)).status_code == 401
    login(app, "customer")
    assert (await client.get(ADMIN)).status_code == 403
    login(app, "warehouse_staff", ["rescue_manage"])
    for method, url, body in methods:
        assert (await client.request(method, url, json=body)).status_code == 403
    login(app, "warehouse_staff", ["warehouse"])
    assert (await client.get(ADMIN)).status_code == 403
    login(app, "cskh_staff", ["customer_support"])
    assert (await client.get(ADMIN)).status_code == 403
    login(app, "owner")
    assert (await client.get(ADMIN)).status_code == 200


async def test_admin_policy_crud_and_field_errors(api_client):
    client, app = api_client
    login(app, "owner")
    data = payload(slug="chinh-sach-thu")
    for field, value in [
        ("slug", "Đổi Trả"), ("slug", "doi-tra"), ("title", "  "),
        ("content", " \n "), ("sort_order", -1), ("is_published", "true"),
        ("product_summary", "a" * 121),
    ]:
        response = await client.post(ADMIN, json={**data, field: value})
        assert response.status_code == 422
        issue = response.json()["errors"][0]
        assert issue["field"] == field
        assert not issue["message"].isascii()
    url = f"{ADMIN}/{data['slug']}"
    created = await client.post(ADMIN, json=data)
    assert created.status_code == 201
    assert (await client.get(url)).json() == created.json()
    response = await client.put(url, json=payload(slug="slug-khac"))
    assert response.status_code == 422
    assert response.json()["errors"][0]["field"] == "slug"
    assert (await client.put(url, json=payload(title="Tiêu đề đã sửa"))).json()["title"] == "Tiêu đề đã sửa"
    assert (await client.delete(url)).status_code == 204
    assert (await client.get(url)).status_code == 404
    assert (await client.get(f"{PUBLIC}/{data['slug']}")).status_code == 404
    assert (await client.delete(f"{ADMIN}/doi-tra")).status_code == 409
