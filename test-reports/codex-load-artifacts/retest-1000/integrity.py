import asyncio
import json
from pathlib import Path
from uuid import UUID
from sqlalchemy import MetaData, select, func
from app.core.database import AsyncSessionLocal
from app.core.storage import get_storage

async def main():
    manifest = json.loads(Path('/tmp/load-manifest.json').read_text())
    async with AsyncSessionLocal() as db:
        metadata = MetaData()
        await (await db.connection()).run_sync(metadata.reflect)
        t = metadata.tables
        result = {'orders': await db.scalar(select(func.count()).select_from(t['orders']))}
        for key, table in [('categories','categories'),('products','products'),('posts','community_posts'),('animals','rescue_animals'),('lots','inventory_lots'),('uploads','community_uploads')]:
            ids = [UUID(r.get('id',r.get('upload_id'))) for r in manifest[key]]
            result[key] = {'expected':len(ids),'present':await db.scalar(select(func.count()).select_from(t[table]).where(t[table].c.id.in_(ids)))}
        for table,col in [('users','username'),('community_posts','title'),('products','slug'),('categories','slug')]:
            result['load_'+table] = await db.scalar(select(func.count()).select_from(t[table]).where(t[table].c[col].startswith('codex_load_',autoescape=True)))
        storage = get_storage()
        product_ids = [UUID(r['id']) for r in manifest['products']]
        upload_ids = [UUID(r.get('id',r.get('upload_id'))) for r in manifest['uploads']]
        public_keys = (await db.scalars(select(t['product_images'].c.storage_key).where(t['product_images'].c.product_id.in_(product_ids)))).all()
        private_keys = (await db.scalars(select(t['community_uploads'].c.object_key).where(t['community_uploads'].c.id.in_(upload_ids)))).all()
        present = 0
        for keys, public in [(public_keys,True),(private_keys,False)]:
            for key in keys:
                assert storage.get(key, public=public), 'Empty sample object'
                present += 1
        result['sample_objects_readable'] = present
        print(json.dumps(result, indent=2))
asyncio.run(main())
