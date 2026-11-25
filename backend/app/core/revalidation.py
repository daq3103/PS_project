"""Invalidate public Next caches only after a successful database commit.

Redis coalesces commits across API processes and the worker over a two-second window.
The HTTP request and Redis work run in a retained task, never on the write path.
"""
import asyncio
import logging

import httpx
from sqlalchemy import event
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.redis import redis_cache

logger = logging.getLogger(__name__)
_tasks: set[asyncio.Task] = set()
_KEY = "pethome:revalidate:pending"
_LOCK = "pethome:revalidate:batch"


def table_tags(table: str) -> set[str]:
    if table == "categories":
        return {"categories", "products"}
    if table in {"products", "product_variants", "product_images", "reviews", "combo_components"}:
        return {"products"}
    if table == "home_banner_settings":
        return {"home-banners"}
    if table == "shop_navigation_settings":
        return {"station-config"}
    if table in {"community_posts", "community_post_images"}:
        return {"community", "rescue"}
    if table.startswith("rescue_"):
        return {"rescue"}
    return set()


async def send_tags(tags: set[str]) -> None:
    settings = get_settings()
    try:
        async with httpx.AsyncClient(timeout=2.0, trust_env=False) as client:
            response = await client.post(
                settings.nextjs_revalidate_url,
                json={"secret": settings.revalidate_secret, "tags": sorted(tags)},
            )
            response.raise_for_status()
    except Exception as exc:
        # Do not log request/response bodies, headers, URL or secret.
        logger.warning("Public cache invalidation failed (%s)", type(exc).__name__)


async def _batch(tags: set[str]) -> None:
    try:
        async with redis_cache.pipeline(transaction=True) as pipe:
            pipe.sadd(_KEY, *tags)
            pipe.expire(_KEY, 60)
            await pipe.execute()
        if not await redis_cache.set(_LOCK, "1", nx=True, ex=5):
            return
        await asyncio.sleep(2)
        # Drain and unlock atomically: commits arriving during HTTP start a new batch.
        pending = await redis_cache.eval(
            "local t=redis.call('SMEMBERS',KEYS[1]); "
            "redis.call('DEL',KEYS[1],KEYS[2]); return t", 2, _KEY, _LOCK
        )
        if pending:
            await send_tags(set(pending))
    except Exception as exc:
        logger.warning("Public cache batch failed (%s)", type(exc).__name__)
        await send_tags(tags)


def schedule(tags: set[str]) -> None:
    if not tags:
        return
    try:
        task = asyncio.get_running_loop().create_task(_batch(tags))
    except RuntimeError:
        return  # Synchronous tooling has no running server loop.
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


@event.listens_for(Session, "before_flush")
def collect_changes(session, _context, _instances):
    tags = session.info.setdefault("public_cache_tags", set())
    for row in session.new | session.dirty | session.deleted:
        if row in session.dirty and not session.is_modified(row, include_collections=False):
            continue
        tags.update(table_tags(row.__table__.name))


@event.listens_for(Session, "do_orm_execute")
def collect_bulk_changes(state):
    if state.is_update or state.is_delete or state.is_insert:
        table = getattr(state.statement, "table", None)
        if table is not None:
            state.session.info.setdefault("public_cache_tags", set()).update(table_tags(table.name))


@event.listens_for(Session, "after_commit")
def committed(session):
    if not session.in_nested_transaction():
        schedule(session.info.pop("public_cache_tags", set()))


@event.listens_for(Session, "after_rollback")
def rolled_back(session):
    if not session.in_nested_transaction():
        session.info.pop("public_cache_tags", None)
