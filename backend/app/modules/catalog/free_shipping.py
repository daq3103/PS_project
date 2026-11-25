import re
import unicodedata
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import require_shop_staff
from app.models.free_shipping import FreeShippingRule
from app.modules.community.locations import PROVINCES

Db = Annotated[AsyncSession, Depends(get_db)]


def location_key(value: str) -> str:
    folded = unicodedata.normalize("NFKD", value.casefold().replace("đ", "d"))
    return " ".join("".join(c for c in folded if not unicodedata.combining(c)).split())


PROVINCE_IDS = {location_key(name): ident for ident, name in PROVINCES.items()}


def district_key(value: str) -> str:
    key = location_key(value)
    for prefix in ("quan ", "huyen ", "thi xa ", "thanh pho "):
        if key.startswith(prefix):
            return key[len(prefix):]
    return key


class RuleArea(BaseModel):
    province_id: int = Field(strict=True)
    districts: list[Annotated[str, Field(max_length=100)]] = Field(default_factory=list, max_length=100)

    @field_validator("province_id")
    @classmethod
    def validate_province(cls, value: int) -> int:
        if value not in PROVINCES:
            raise ValueError("Tỉnh/thành phố không thuộc danh mục hỗ trợ.")
        return value

    @field_validator("districts")
    @classmethod
    def validate_districts(cls, values: list[str]) -> list[str]:
        districts = {}
        for value in values:
            key = district_key(value)
            if not key:
                raise ValueError("Tên quận/huyện không được để trống.")
            districts.setdefault(key, " ".join(value.split()))
        return list(districts.values())


class RuleInput(BaseModel):
    enabled: bool = Field(strict=True)
    minimum_subtotal: int = Field(ge=0, le=2_147_483_647, strict=True)
    areas: list[RuleArea] = Field(min_length=1, max_length=len(PROVINCES))

    @model_validator(mode="after")
    def unique_provinces(self):
        if len({area.province_id for area in self.areas}) != len(self.areas):
            raise ValueError("Mỗi tỉnh/thành phố chỉ được chọn một lần trong một quy tắc.")
        return self


class RuleOut(RuleInput):
    id: int
    model_config = {"from_attributes": True}


router = APIRouter(
    prefix="/api/v1/admin/shop/shipping/rules",
    tags=["catalog"],
    dependencies=[Depends(require_shop_staff)],
)

public_router = APIRouter(prefix="/api/v1/shipping", tags=["catalog"])


def build_free_zones(rules) -> list[dict]:
    ordered = sorted(
        (rule for rule in rules if rule.enabled),
        key=lambda rule: (rule.minimum_subtotal, rule.id or 0),
    )
    zones: list[dict] = []
    for rule in ordered:
        areas = [
            {
                "province_id": pid,
                "province_name": PROVINCES[pid],
                "districts": [
                    d for d in (area.get("districts") or []) if isinstance(d, str) and d.strip()
                ],
            }
            for area in (rule.areas or [])
            if isinstance(area, dict)
            and type(pid := area.get("province_id")) is int
            and pid in PROVINCES
        ]
        if areas:
            zones.append({"minimum_subtotal": rule.minimum_subtotal, "areas": areas})
    return zones


@public_router.get("/free-zones")
async def list_free_zones(response: Response, db: Db) -> dict[str, list[dict]]:
    response.headers["Cache-Control"] = "public, max-age=30"
    rules = (
        await db.scalars(
            select(FreeShippingRule)
            .where(FreeShippingRule.enabled.is_(True))
            .order_by(FreeShippingRule.minimum_subtotal, FreeShippingRule.id)
        )
    ).all()
    return {"zones": build_free_zones(rules)}


@router.get("", response_model=list[RuleOut])
async def list_rules(db: Db):
    return (await db.scalars(select(FreeShippingRule).order_by(FreeShippingRule.id))).all()


@router.post("", response_model=RuleOut, status_code=201)
async def create_rule(body: RuleInput, db: Db):
    rule = FreeShippingRule(**body.model_dump())
    db.add(rule)
    await db.flush()
    return rule


async def get_rule(db: Db, rule_id: int) -> FreeShippingRule:
    rule = await db.get(FreeShippingRule, rule_id)
    if rule is None:
        raise HTTPException(404, "Không tìm thấy quy tắc miễn phí giao hàng.")
    return rule


@router.put("/{rule_id}", response_model=RuleOut)
async def update_rule(rule_id: int, body: RuleInput, db: Db):
    data = body.model_dump()
    rule = await get_rule(db, rule_id)
    for key, value in data.items():
        setattr(rule, key, value)
    await db.flush()
    return rule


@router.delete("/{rule_id}", status_code=204)
async def delete_rule(rule_id: int, db: Db):
    await db.delete(await get_rule(db, rule_id))
    return Response(status_code=204)


def area_matches(area: dict, district: str | None, address_text: str = "") -> bool:
    districts = area.get("districts") or []
    if not districts:
        return True
    keys = [key for value in districts if (key := district_key(value))]
    if isinstance(district, str) and district.strip():
        return district_key(district) in keys
    normalized = location_key(address_text)
    return any(
        re.search(
            r"(?<![a-z0-9])"
            + (rf"(?:quan |q\.? ?){re.escape(key)}" if key.isdigit() else re.escape(key))
            + r"(?![a-z0-9])",
            normalized,
        )
        for key in keys
    )


async def regional_minimum(db: AsyncSession, address: dict) -> int | None:
    province_id = address.get("province_id")
    if province_id in (None, "", 0):
        name = address.get("province") or address.get("province_name")
        province_id = PROVINCE_IDS.get(location_key(name)) if isinstance(name, str) else None
    elif isinstance(province_id, str) and province_id.isascii() and province_id.isdecimal():
        province_id = int(province_id) if len(province_id) <= 3 else None
    if type(province_id) is not int or province_id not in PROVINCES:
        return None

    name = address.get("district") or address.get("district_name")
    district = name if isinstance(name, str) and name.strip() else ""
    address_text = (
        ""
        if district
        else location_key(
            ", ".join(
                value
                for field in ("full_address", "street", "street_address", "ward", "ward_name")
                if isinstance(value := address.get(field), str) and value.strip()
            )
        )
    )
    rules = await db.execute(
        select(FreeShippingRule.minimum_subtotal, FreeShippingRule.areas)
        .where(FreeShippingRule.enabled.is_(True))
    )
    return min(
        (
            minimum
            for minimum, areas in rules
            for area in areas
            if area["province_id"] == province_id
            and area_matches(area, district, address_text)
        ),
        default=None,
    )
