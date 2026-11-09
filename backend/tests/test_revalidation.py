"""Commit/rollback, bulk writes and cross-process batch contract."""
import asyncio
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from sqlalchemy import Column, Integer, String, create_engine, delete, update
from sqlalchemy.orm import DeclarativeBase, Session

from app.core import revalidation as cache


class CacheBase(DeclarativeBase):
    pass


class CacheCategory(CacheBase):
    __tablename__ = "categories"
    id = Column(Integer, primary_key=True)
    name = Column(String)


def test_commit_only_and_bulk(monkeypatch):
    emitted = []
    monkeypatch.setattr(cache, "schedule", lambda tags: emitted.append(tags) if tags else None)
    engine = create_engine("sqlite://")
    CacheBase.metadata.create_all(engine)
    with Session(engine) as session:
        session.add(CacheCategory(id=1, name="codex_test_category"))
        session.flush()
        assert emitted == []
        session.rollback()
        session.commit()
        assert emitted == []
        session.add(CacheCategory(id=2, name="codex_test_category"))
        session.commit()
        assert emitted.pop() == {"categories", "products"}
        session.execute(update(CacheCategory).values(name="codex_test_updated"))
        session.commit()
        assert emitted.pop() == {"categories", "products"}
        session.execute(delete(CacheCategory))
        session.rollback()
        session.commit()
        assert emitted == []
        row = session.get(CacheCategory, 2)
        session.delete(row)
        session.commit()
        assert emitted.pop() == {"categories", "products"}
    engine.dispose()


@pytest.mark.asyncio
async def test_coalesces_tags_across_callers(monkeypatch):
    if cache._tasks:
        await asyncio.gather(*list(cache._tasks), return_exceptions=True)
    key = "codex_test_revalidate:" + uuid4().hex
    monkeypatch.setattr(cache, "_KEY", key)
    monkeypatch.setattr(cache, "_LOCK", key + ":lock")
    send = AsyncMock()
    monkeypatch.setattr(cache, "send_tags", send)
    await asyncio.gather(
        cache._batch({"products"}), cache._batch({"community"}), cache._batch({"rescue"})
    )
    send.assert_awaited_once_with({"products", "community", "rescue"})


@pytest.mark.asyncio
async def test_http_failure_is_log_only(monkeypatch, caplog):
    client = AsyncMock()
    client.post.side_effect = RuntimeError("secret must never be logged")
    context = AsyncMock()
    context.__aenter__.return_value = client
    monkeypatch.setattr(cache.httpx, "AsyncClient", lambda **kwargs: context)
    await cache.send_tags({"products"})
    assert "RuntimeError" in caplog.text
    assert "secret must never be logged" not in caplog.text


def test_scope():
    assert cache.table_tags("community_posts") == {"community", "rescue"}
    assert cache.table_tags("rescue_publications") == {"rescue"}
    assert cache.table_tags("users") == set()
    assert cache.table_tags("analytics_events") == set()
