"""Unit tests for staff self-publishing, adoption notifications/counts, and rescue coordination."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import HTTPException
from pydantic import SecretStr

from app.core.database import get_db
from app.core.security import create_access_token
from app.models.community import CommunityAuditLog, CommunityPost
from app.models.rescue import RescueAnimal
from app.models.user import User
from app.modules.community import admin_router, schemas, service
from app.modules.rescue import service as rescue_svc
from app.modules.rescue import workflow_router, workflow_schemas, workflow_service
from app.worker import enqueue, order_notifications


def _post_create_payload(**overrides):
    data = {
        "post_type": "lost_pet",
        "title": "Tìm mèo lạc tại Quận Ba Đình",
        "pet_type": "cat",
        "province_id": 1,
        "province_name": "Hà Nội",
        "contact_phone": "0901234567",
    }
    data.update(overrides)
    return schemas.CommunityPostCreateIn(**data)


class FakeCommunitySession:
    """In-memory async session fake for community post & adoption service tests."""

    def __init__(self, users: list[SimpleNamespace] | None = None, posts: list[CommunityPost] | None = None):
        self.users_by_id = {u.id: u for u in (users or [])}
        self.posts_by_id = {p.id: p for p in (posts or [])}
        self.added: list[object] = []
        self.executed: list[object] = []
        self.scalar_value: object = None

    async def get(self, model, ident):
        if model is User:
            return self.users_by_id.get(ident)
        if model is CommunityPost:
            return self.posts_by_id.get(ident)
        return None

    def add(self, obj):
        self.added.append(obj)
        if isinstance(obj, CommunityPost):
            self.posts_by_id[obj.id] = obj

    async def flush(self):
        return None

    async def execute(self, stmt, params=None):
        self.executed.append((stmt, params))
        return MagicMock()

    async def scalar(self, stmt):
        if isinstance(self.scalar_value, dict):
            sql = str(stmt)
            for pattern, val in self.scalar_value.items():
                if pattern in sql:
                    return val
            return None
        return self.scalar_value

    async def scalars(self, _stmt):
        res = MagicMock()
        res.all.return_value = list(self.users_by_id.values())
        return res


def test_can_self_publish_permissions():
    owner = SimpleNamespace(id=uuid4(), role="owner", staff_permissions=[], is_active=True)
    rescue_staff = SimpleNamespace(
        id=uuid4(), role="cskh_staff", staff_permissions=["rescue_manage"], is_active=True
    )
    support_staff = SimpleNamespace(
        id=uuid4(), role="cskh_staff", staff_permissions=["customer_support"], is_active=True
    )
    platform_staff = SimpleNamespace(
        id=uuid4(), role="warehouse_staff", staff_permissions=["platform_manage"], is_active=True
    )
    warehouse_only = SimpleNamespace(
        id=uuid4(), role="warehouse_staff", staff_permissions=["warehouse"], is_active=True
    )
    inactive_staff = SimpleNamespace(
        id=uuid4(), role="cskh_staff", staff_permissions=["rescue_manage"], is_active=False
    )
    customer = SimpleNamespace(id=uuid4(), role="customer", staff_permissions=[], is_active=True)

    assert service.can_self_publish(owner) is True
    assert service.can_self_publish(rescue_staff) is True
    assert service.can_self_publish(support_staff) is True
    assert service.can_self_publish(platform_staff) is True
    assert service.can_self_publish(warehouse_only) is False
    assert service.can_self_publish(inactive_staff) is False
    assert service.can_self_publish(customer) is False
    assert service.can_self_publish(None) is False


@pytest.mark.asyncio
async def test_staff_create_non_adoption_post_is_auto_approved_while_customer_is_pending():
    staff_user = SimpleNamespace(
        id=uuid4(), role="cskh_staff", staff_permissions=["rescue_manage"], is_active=True
    )
    customer_user = SimpleNamespace(
        id=uuid4(), role="customer", staff_permissions=[], is_active=True
    )
    session = FakeCommunitySession(users=[staff_user, customer_user])

    staff_post = await service.create_post(
        session, staff_user.id, _post_create_payload(post_type="lost_pet"), "idem-staff-12345"
    )
    assert staff_post.moderation_status == "approved"
    assert staff_post.moderated_by == staff_user.id
    assert staff_post.moderated_at is not None

    customer_post = await service.create_post(
        session, customer_user.id, _post_create_payload(post_type="found_pet"), "idem-cust-12345"
    )
    assert customer_post.moderation_status == "pending"
    assert customer_post.moderated_by is None
    assert customer_post.moderated_at is None


@pytest.mark.asyncio
async def test_staff_edit_and_renew_stay_approved_while_customer_resets_to_pending():
    staff_user = SimpleNamespace(
        id=uuid4(), role="cskh_staff", staff_permissions=["customer_support"], is_active=True
    )
    customer_user = SimpleNamespace(
        id=uuid4(), role="customer", staff_permissions=[], is_active=True
    )
    session = FakeCommunitySession(users=[staff_user, customer_user])

    # Staff creates & edits approved adoption post ("Bé Mận tại Hà Nội") -> stays approved
    adoption_post = await service.create_post(
        session,
        staff_user.id,
        _post_create_payload(post_type="adoption", title="Bé Mận tại Hà Nội"),
        "idem-adopt-12345",
        adoption=True,
    )
    assert adoption_post.moderation_status == "approved"

    await service.update_post(
        session,
        adoption_post,
        staff_user.id,
        schemas.CommunityPostUpdateIn(version=adoption_post.version, title="Bé Mận tại Hà Nội (cập nhật)"),
    )
    assert adoption_post.moderation_status == "approved"
    assert adoption_post.moderated_by == staff_user.id
    assert adoption_post.moderated_at is not None
    edit_audits = [a for a in session.added if isinstance(a, CommunityAuditLog) and a.action == "edit"]
    assert edit_audits[-1].old_status == "approved"
    assert edit_audits[-1].new_status == "approved"

    # Staff renews closed post -> stays approved
    adoption_post.lifecycle_status = "closed"
    await service.transition_lifecycle(
        session, adoption_post, "renew", staff_user.id, None, version=adoption_post.version
    )
    assert adoption_post.lifecycle_status == "open"
    assert adoption_post.moderation_status == "approved"

    # Customer edits an approved lost_pet post -> resets to pending
    cust_post = await service.create_post(
        session, customer_user.id, _post_create_payload(post_type="lost_pet"), "idem-cust-edit-1"
    )
    cust_post.moderation_status = "approved"
    cust_post.moderated_by = staff_user.id
    cust_post.moderated_at = service.now()

    await service.update_post(
        session,
        cust_post,
        customer_user.id,
        schemas.CommunityPostUpdateIn(version=cust_post.version, title="Tìm mèo mướp cập nhật"),
    )
    assert cust_post.moderation_status == "pending"
    assert cust_post.moderated_by is None
    assert cust_post.moderated_at is None
    cust_audits = [a for a in session.added if isinstance(a, CommunityAuditLog) and a.action == "edit"]
    assert cust_audits[-1].old_status == "approved"
    assert cust_audits[-1].new_status == "pending"

    # Customer renews closed post -> becomes pending
    cust_post.moderation_status = "approved"
    cust_post.lifecycle_status = "closed"
    await service.transition_lifecycle(
        session, cust_post, "renew", customer_user.id, None, version=cust_post.version
    )
    assert cust_post.moderation_status == "pending"


@pytest.mark.asyncio
async def test_create_adoption_request_notifies_all_reviewer_staff_and_dedupes_author(monkeypatch):
    author_staff = SimpleNamespace(
        id=uuid4(), role="cskh_staff", staff_permissions=["rescue_manage"], is_active=True
    )
    owner = SimpleNamespace(id=uuid4(), role="owner", staff_permissions=[], is_active=True)
    support_staff = SimpleNamespace(
        id=uuid4(), role="cskh_staff", staff_permissions=["customer_support"], is_active=True
    )
    platform_staff = SimpleNamespace(
        id=uuid4(), role="warehouse_staff", staff_permissions=["platform_manage"], is_active=True
    )
    warehouse_only = SimpleNamespace(
        id=uuid4(), role="warehouse_staff", staff_permissions=["warehouse"], is_active=True
    )
    inactive_reviewer = SimpleNamespace(
        id=uuid4(), role="cskh_staff", staff_permissions=["rescue_manage"], is_active=False
    )
    applicant = SimpleNamespace(id=uuid4(), role="customer", staff_permissions=[], is_active=True)

    session = FakeCommunitySession(
        users=[
            author_staff,
            owner,
            support_staff,
            platform_staff,
            warehouse_only,
            inactive_reviewer,
            applicant,
        ]
    )
    post = CommunityPost(
        id=uuid4(),
        author_user_id=author_staff.id,
        post_type="adoption",
        title="Bé Mận tại Hà Nội",
        slug="be-man-tai-ha-noi-123456",
        pet_type="cat",
        province_id=1,
        province_name="Hà Nội",
        contact_phone="0901234567",
        moderation_status="approved",
        lifecycle_status="open",
        expires_at=service.now() + timedelta(days=20),
        images=[],
    )
    monkeypatch.setattr(service, "get_post", AsyncMock(return_value=post))
    monkeypatch.setattr(rescue_svc, "adoption_guard", AsyncMock(return_value=None))

    notified: list[tuple[UUID, str, str, str]] = []

    async def fake_notify(_sess, uid, message, href, key):
        notified.append((uid, message, href, key))

    monkeypatch.setattr(service, "notify", fake_notify)
    tg_mock = AsyncMock(return_value=False)
    monkeypatch.setattr(enqueue, "enqueue_adoption_telegram_notification", tg_mock)

    body = schemas.AdoptionCreateIn(
        consent=False,
        applicant_name="Nguyễn Văn Minh",
        applicant_phone="0912345678",
        applicant_address="123 Kim Mã, Ba Đình, Hà Nội",
        living_condition="Nhà riêng kín cổng, đã nuôi mèo 3 năm",
    )
    row = await service.create_adoption_request(
        session, post.id, applicant.id, body, "idem-apply-12345"
    )

    recipient_ids = [item[0] for item in notified]
    expected_ids = {author_staff.id, owner.id, support_staff.id, platform_staff.id}
    assert set(recipient_ids) == expected_ids
    # Author is also reviewer staff -> notified exactly once (deduped)
    assert len(recipient_ids) == len(expected_ids)
    assert warehouse_only.id not in recipient_ids
    assert inactive_reviewer.id not in recipient_ids
    assert applicant.id not in recipient_ids

    keys = {item[3] for item in notified}
    assert len(keys) == len(expected_ids)
    for _, msg, href, _ in notified:
        assert msg == 'Hồ sơ nhận nuôi mới cho "Bé Mận tại Hà Nội" từ Nguyễn Văn Minh'
        assert href == "/admin/community/adoptions"

    tg_mock.assert_awaited_once_with("Bé Mận tại Hà Nội", "Nguyễn Văn Minh")
    assert row.status == "pending"


@pytest.mark.asyncio
async def test_pending_adoption_count_endpoint_returns_count_and_requires_staff():
    from app.main import app

    rescue_staff = User(
        id=uuid4(),
        full_name="Rescue Staff",
        role="cskh_staff",
        staff_permissions=["rescue_manage"],
        is_active=True,
        auth_version=0,
    )
    customer = User(
        id=uuid4(),
        full_name="Customer",
        role="customer",
        staff_permissions=[],
        is_active=True,
        auth_version=0,
    )
    warehouse_only = User(
        id=uuid4(),
        full_name="Warehouse",
        role="warehouse_staff",
        staff_permissions=["warehouse"],
        is_active=True,
        auth_version=0,
    )
    users = {u.id: u for u in (rescue_staff, customer, warehouse_only)}

    fake_db = SimpleNamespace(
        get=AsyncMock(side_effect=lambda model, ident: users.get(ident) if model is User else None),
        scalar=AsyncMock(return_value=4),
    )

    async def override_db():
        yield fake_db

    app.dependency_overrides[get_db] = override_db
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            # Unauthenticated -> 401
            unauth = await client.get("/api/v1/admin/community/adoption-requests/pending-count")
            assert unauth.status_code == 401

            # Customer -> 403
            cust_token = create_access_token(subject=str(customer.id), role="customer")
            cust_res = await client.get(
                "/api/v1/admin/community/adoption-requests/pending-count",
                headers={"Authorization": f"Bearer {cust_token}"},
            )
            assert cust_res.status_code == 403

            # Warehouse-only staff -> 403
            wh_token = create_access_token(subject=str(warehouse_only.id), role="warehouse_staff")
            wh_res = await client.get(
                "/api/v1/admin/community/adoption-requests/pending-count",
                headers={"Authorization": f"Bearer {wh_token}"},
            )
            assert wh_res.status_code == 403

            # Rescue staff -> 200 with {"pending": 4}
            staff_token = create_access_token(subject=str(rescue_staff.id), role="cskh_staff")
            ok_res = await client.get(
                "/api/v1/admin/community/adoption-requests/pending-count",
                headers={"Authorization": f"Bearer {staff_token}"},
            )
            assert ok_res.status_code == 200
            assert ok_res.json() == {"pending": 4}
    finally:
        app.dependency_overrides.pop(get_db, None)

    # Direct handler check for 0/None scalar fallback
    empty_db = SimpleNamespace(scalar=AsyncMock(return_value=None))
    assert await admin_router.pending_adoption_count(_user=rescue_staff, session=empty_db) == {
        "pending": 0
    }


@pytest.mark.asyncio
async def test_adoption_telegram_notification_best_effort(monkeypatch):
    # Unconfigured -> skips without hitting Redis or Telegram
    unconfigured = SimpleNamespace(
        telegram_bot_token=SecretStr(""),
        telegram_chat_id="",
        app_public_url="https://pethome.example",
    )
    monkeypatch.setattr(order_notifications, "get_settings", lambda: unconfigured)
    enqueue_spy = AsyncMock()
    monkeypatch.setattr(enqueue, "enqueue_after_commit", enqueue_spy)

    assert await enqueue.enqueue_adoption_telegram_notification("Bé Mận", "Minh") is False
    enqueue_spy.assert_not_awaited()
    assert await order_notifications.notify_adoption_application_telegram(
        {}, "Bé Mận", "Minh"
    ) == {"status": "not_configured"}

    # Configured -> enqueues job and sends formatted message; never raises on failure
    configured = SimpleNamespace(
        telegram_bot_token=SecretStr("bot-secret-do-not-log"),
        telegram_chat_id="-100123456",
        app_public_url="https://pethome.example/",
    )
    monkeypatch.setattr(order_notifications, "get_settings", lambda: configured)
    assert await enqueue.enqueue_adoption_telegram_notification("Bé Mận tại Hà Nội", "Minh") is True
    enqueue_spy.assert_awaited_once_with(
        "notify_adoption_application_telegram", "Bé Mận tại Hà Nội", "Minh"
    )

    sent_messages: list[str] = []

    async def fake_send(_settings, msg: str):
        sent_messages.append(msg)

    monkeypatch.setattr(order_notifications, "_send_telegram", fake_send)
    res = await order_notifications.notify_adoption_application_telegram(
        {}, "Bé Mận tại Hà Nội", "Nguyễn Văn Minh"
    )
    assert res == {"status": "sent"}
    assert sent_messages == [
        "Hồ sơ nhận nuôi mới: Bé Mận tại Hà Nội – Nguyễn Văn Minh. Xem: https://pethome.example/admin/community/adoptions"
    ]

    # Failure in _send_telegram or enqueue_after_commit must not raise
    monkeypatch.setattr(
        order_notifications, "_send_telegram", AsyncMock(side_effect=RuntimeError("boom"))
    )
    failed_res = await order_notifications.notify_adoption_application_telegram(
        {}, "Bé Mận tại Hà Nội", "Nguyễn Văn Minh"
    )
    assert failed_res == {"status": "failed"}

    monkeypatch.setattr(
        enqueue, "enqueue_after_commit", AsyncMock(side_effect=ConnectionError("redis down"))
    )
    assert await enqueue.enqueue_adoption_telegram_notification("Bé Mận", "Minh") is False


@pytest.mark.asyncio
async def test_coordination_payload_includes_post_title_slug_and_linked_animal():
    operator = SimpleNamespace(
        id=uuid4(), full_name="Điều phối viên", role="cskh_staff", staff_permissions=["rescue_manage"]
    )
    post_man_id = uuid4()
    post_bap_id = uuid4()
    animal_bap_id = uuid4()

    app_unlinked = SimpleNamespace(
        id=uuid4(),
        user_id=uuid4(),
        applicant_name="Trần Thị Hoa",
        status="pending",
        post_id=post_man_id,
    )
    app_linked = SimpleNamespace(
        id=uuid4(),
        user_id=uuid4(),
        applicant_name="Lê Văn Nam",
        status="contacted",
        post_id=post_bap_id,
    )
    animal_bap = SimpleNamespace(
        id=animal_bap_id,
        name="Bắp",
        version=1,
        profile={},
        post_id=post_bap_id,
    )

    execute_calls = 0

    async def fake_execute(_stmt):
        nonlocal execute_calls
        execute_calls += 1
        result = MagicMock()
        if execute_calls == 1:
            # support_threads
            result.all.return_value = []
        else:
            # applications join CommunityPost + outerjoin RescueAnimal
            result.all.return_value = [
                (app_unlinked, "Bé Mận tại Hà Nội", "be-man-tai-ha-noi", None),
                (app_linked, "Bé Bắp tìm nhà", "be-bap-tim-nha", animal_bap_id),
            ]
        return result

    scalars_calls = 0

    async def fake_scalars(_stmt):
        nonlocal scalars_calls
        scalars_calls += 1
        res = MagicMock()
        # 8 generic tables -> [], 9th is staff, 10th is animals
        if scalars_calls <= 8:
            res.all.return_value = []
        elif scalars_calls == 9:
            res.all.return_value = [operator]
        else:
            res.all.return_value = [animal_bap]
        return res

    db = SimpleNamespace(execute=fake_execute, scalars=fake_scalars)
    payload = await workflow_router.coordination(user=operator, db=db)

    assert payload["applications"] == [
        {
            "id": app_unlinked.id,
            "user_id": app_unlinked.user_id,
            "name": "Trần Thị Hoa",
            "status": "pending",
            "post_id": post_man_id,
            "post_title": "Bé Mận tại Hà Nội",
            "post_slug": "be-man-tai-ha-noi",
            "animal_id": None,
        },
        {
            "id": app_linked.id,
            "user_id": app_linked.user_id,
            "name": "Lê Văn Nam",
            "status": "contacted",
            "post_id": post_bap_id,
            "post_title": "Bé Bắp tìm nhà",
            "post_slug": "be-bap-tim-nha",
            "animal_id": animal_bap_id,
        },
    ]


@pytest.mark.asyncio
async def test_create_appointment_rejects_mismatched_animal_post_id_with_422(monkeypatch):
    operator = SimpleNamespace(
        id=uuid4(), role="cskh_staff", staff_permissions=["rescue_manage"], is_active=True
    )
    applicant = SimpleNamespace(id=uuid4(), role="customer", staff_permissions=[], is_active=True)

    post_man_id = uuid4()
    post_bap_id = uuid4()
    app_row = SimpleNamespace(
        id=uuid4(),
        user_id=applicant.id,
        post_id=post_man_id,
        status="pending",
    )
    wrong_animal = SimpleNamespace(id=uuid4(), name="Bắp", post_id=post_bap_id)
    unlinked_animal = SimpleNamespace(id=uuid4(), name="Mận", post_id=None)

    monkeypatch.setattr(rescue_svc, "assignee", AsyncMock(return_value=operator))
    monkeypatch.setattr(rescue_svc, "animal", AsyncMock(return_value=wrong_animal))
    monkeypatch.setattr(workflow_service, "calendar_free", AsyncMock(return_value=None))
    monkeypatch.setattr(service, "notify", AsyncMock(return_value=None))

    starts = datetime.now(UTC) + timedelta(hours=3)
    ends = starts + timedelta(hours=1)

    async def fake_get(model, ident):
        if model is User and ident == applicant.id:
            return applicant
        if model is RescueAnimal:
            return wrong_animal if ident == wrong_animal.id else unlinked_animal
        return app_row if ident == app_row.id else None

    db = SimpleNamespace(
        get=AsyncMock(side_effect=fake_get),
        add=MagicMock(),
        flush=AsyncMock(),
    )

    # Case 1: Animal has a post_id that differs from application.post_id -> 422 "Bé không khớp với hồ sơ nhận nuôi"
    mismatch_body = workflow_schemas.AppointmentIn(
        animal_id=wrong_animal.id,
        application_id=app_row.id,
        organizer_id=operator.id,
        participant_id=applicant.id,
        starts_at=starts,
        ends_at=ends,
        kind="visit",
        location="Trạm cứu hộ Hà Nội",
    )
    with pytest.raises(HTTPException) as exc_info:
        await workflow_service.create_appointment(db, operator, mismatch_body)
    assert exc_info.value.status_code == 422
    assert "Bé không khớp với hồ sơ nhận nuôi" in str(exc_info.value.detail)

    # Case 2: Animal has post_id=None (unlinked station animal) -> allowed
    monkeypatch.setattr(rescue_svc, "animal", AsyncMock(return_value=unlinked_animal))
    ok_body = workflow_schemas.AppointmentIn(
        animal_id=unlinked_animal.id,
        application_id=app_row.id,
        organizer_id=operator.id,
        participant_id=applicant.id,
        starts_at=starts,
        ends_at=ends,
        kind="visit",
        location="Trạm cứu hộ Hà Nội",
    )
    created = await workflow_service.create_appointment(db, operator, ok_body)
    assert created["animal_id"] == str(unlinked_animal.id)
    assert created["application_id"] == str(app_row.id)
