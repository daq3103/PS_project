"""Host-admin CLI to recover staff permissions when no owner account exists.

Usage: python -m scripts.grant_staff_permissions nhanvien_pethome --apply
Requires trusted container shell access. Never creates users or grants owner.
"""

import argparse
import asyncio
import json
from datetime import UTC, datetime

from app.core.database import AsyncSessionLocal
from app.core.deps import STAFF_PERMISSIONS
from app.models.user import RefreshToken, StaffRoleChange, User
from app.modules.admin.staff_router import StaffPermissionsIn
from sqlalchemy import select, update


async def main(username: str, apply: bool) -> None:
    async with AsyncSessionLocal() as db:
        user = await db.scalar(select(User).where(User.username == username).with_for_update())
        if not user or not user.is_active or user.role == "owner":
            raise SystemExit("Requires an existing active non-owner account")
        permissions = StaffPermissionsIn(permissions=sorted(STAFF_PERMISSIONS)).permissions
        result = {
            "username": username,
            "old_role": user.role,
            "new_role": "warehouse_staff",
            "permissions": permissions,
            "applied": apply,
            "audit": "Host administrator CLI; actor recorded as target account (no owner exists)",
        }
        if apply and (
            user.role != "warehouse_staff" or sorted(user.staff_permissions or []) != permissions
        ):
            db.add(
                StaffRoleChange(
                    actor_user_id=user.id,
                    target_user_id=user.id,
                    old_role=user.role,
                    new_role="warehouse_staff",
                    old_permissions=list(user.staff_permissions or []),
                    new_permissions=permissions,
                )
            )
            user.role = "warehouse_staff"
            user.staff_permissions = permissions
            user.auth_version += 1
            await db.execute(
                update(RefreshToken)
                .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
                .values(revoked_at=datetime.now(UTC))
            )
            await db.commit()
        print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("username")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    asyncio.run(main(args.username, args.apply))
