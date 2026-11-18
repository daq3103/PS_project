"""Contact phone format checks shared by customer and checkout flows."""
import re


def valid_contact_phone(value: str) -> bool:
    domestic = "0" + value[3:] if value.startswith("+84") else value
    vietnamese = bool(re.fullmatch(r"0(?:[35789][0-9]{8}|2[0-9]{9})", domestic))
    international = not value.startswith("+84") and bool(re.fullmatch(r"\+[1-9][0-9]{8,14}", value))
    return (vietnamese or international) and len(set(value.lstrip("+"))) > 1
