from __future__ import annotations

from typing import Any
from pydantic import BaseModel, Field


class VisitPayload(BaseModel):
    id: int | None = None
    booking_id: str = ""
    movie_title: str = Field(..., min_length=1)
    theater_name: str = Field(..., min_length=1)
    raw_theater_name: str = ""
    theater_location: str = ""
    city: str = "Bengaluru"
    booking_date: str = ""
    show_date: str = Field(..., min_length=1)
    show_time: str = ""
    hour_24: int | None = None
    platform: str = "BookMyShow"
    ticket_count: int = Field(default=1, ge=1)
    total_ticket_amount: float = Field(default=0.0, ge=0.0)
    base_ticket_amount: float | None = None
    per_person_ticket_amount: float | None = None
    fb_amount: float = Field(default=0.0, ge=0.0)
    travel_amount: float = Field(default=0.0, ge=0.0)
    runtime_mins: int | None = None
    rating: int = Field(default=0, ge=0, le=5)
    custom_poster: str = ""
    screen_format: str = "2D"
    format_tags: list[str] = Field(default_factory=list)
    booking_status: str = "Confirmed"
    source_account: str = "User Logged"
    verification_status: str = "User Logged"
    group_type: str = "Group"
    re_release_year: int | None = None
    language: str = ""
    seats: str = ""
    notes: str = ""


class ImportPayload(BaseModel):
    visits: list[dict[str, Any]]


class AuthRegisterPayload(BaseModel):
    email: str = Field(..., min_length=3)
    password: str = Field(..., min_length=4)
    username: str = ""


class AuthLoginPayload(BaseModel):
    email: str = Field(..., min_length=3)
    password: str = Field(..., min_length=1)


class AuthForgotPayload(BaseModel):
    email: str = Field(..., min_length=3)


class AuthResetPayload(BaseModel):
    email: str = Field(..., min_length=3)
    new_password: str = Field(..., min_length=4)
    reset_token: str = ""


class AuthProfileUpdatePayload(BaseModel):
    username: str = Field(..., min_length=1, max_length=80)


class PreferencesPayload(BaseModel):
    theme: str = "editorial-gold"
    default_city: str = "Bengaluru"
    default_platform: str = "BookMyShow"
    assumed_avg_mins: int = Field(default=145, ge=60, le=300)


class GmailConnectPayload(BaseModel):
    frontend_origin: str = ""
    login_hint: str = ""


class GmailScanPayload(BaseModel):
    connection_ids: list[str] = Field(default_factory=list)
    date_from: str = "2026-01-01"
    date_to: str = "2026-12-31"


class SyncConfirmPayload(BaseModel):
    visits: list[dict[str, Any]] = Field(default_factory=list)


class ForwardingTogglePayload(BaseModel):
    is_active: bool


class BookingImportUpdatePayload(BaseModel):
    movie_title: str | None = None
    theater_name: str | None = None
    theater_location: str | None = None
    show_date: str | None = None
    show_time: str | None = None
    ticket_count: int | None = Field(default=None, ge=1, le=50)
    seat_numbers: str | None = None
    booking_id: str | None = None
    platform: str | None = None
    screen_format: str | None = None
    ticket_amount: float | None = Field(default=None, ge=0.0)
    convenience_fee: float | None = Field(default=None, ge=0.0)
    tax_amount: float | None = Field(default=None, ge=0.0)
    total_amount_paid: float | None = Field(default=None, ge=0.0)
