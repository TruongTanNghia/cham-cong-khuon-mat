"""
Xác thực & phân quyền cho ĐIỂM MẶT.

- Người dùng lưu tại data/users.json, mật khẩu băm PBKDF2-SHA256 (thư viện chuẩn, không cần phụ thuộc).
- Phiên đăng nhập = cookie HttpOnly `dm_session` (7 ngày), lưu data/sessions.json để sống qua khởi động lại.
- Vai trò:
    admin    : toàn quyền (cài đặt, tài khoản, mở lại tháng đã chốt, xoá dữ liệu)
    hr       : nhân sự — quản lý nhân viên, nhật ký, duyệt đơn, chốt công, xuất báo cáo
    manager  : trưởng phòng — xem bảng công & duyệt đơn của phòng mình
    employee : nhân viên — cổng cá nhân: xem công của mình, gửi đơn
Kiosk (nhận diện tại cổng) không cần đăng nhập.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from pathlib import Path
from typing import Callable

from fastapi import HTTPException, Request, Response

DATA_DIR = Path(__file__).resolve().parent / "data"
USERS_FILE = DATA_DIR / "users.json"
SESSIONS_FILE = DATA_DIR / "sessions.json"

COOKIE = "dm_session"
SESSION_TTL_S = 7 * 24 * 3600
ROLES = ("admin", "hr", "manager", "employee")
ROLE_LABEL = {"admin": "Quản trị hệ thống", "hr": "Nhân sự", "manager": "Trưởng phòng", "employee": "Nhân viên"}

# Bản demo: mật khẩu mặc định đơn giản và không bắt đổi khi đăng nhập lần đầu.
DEFAULT_PASSWORD = "123456"
DEFAULT_ADMIN = {"username": "admin", "password": DEFAULT_PASSWORD, "name": "Quản trị viên"}
_LEGACY_ADMIN_PASSWORD = "admin123"

_lock = threading.Lock()


# ── lưu trữ ──────────────────────────────────────────────────


def _read(path: Path, fallback):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return fallback


def _write(path: Path, value) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def _now_ms() -> int:
    return int(time.time() * 1000)


def load_users() -> list[dict]:
    return _read(USERS_FILE, [])


def save_users(users: list[dict]) -> None:
    _write(USERS_FILE, users)


def _load_sessions() -> dict:
    return _read(SESSIONS_FILE, {})


def _save_sessions(s: dict) -> None:
    _write(SESSIONS_FILE, s)


# ── mật khẩu ─────────────────────────────────────────────────


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    iters = 200_000
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iters)
    return f"pbkdf2_sha256${iters}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, iters, salt_hex, dk_hex = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), int(iters))
        return hmac.compare_digest(dk.hex(), dk_hex)
    except (ValueError, AttributeError):
        return False


def validate_password(pw: str) -> str | None:
    if len(pw) < 6:
        return "Mật khẩu tối thiểu 6 ký tự"
    if len(pw) > 128:
        return "Mật khẩu quá dài"
    return None


# ── người dùng ───────────────────────────────────────────────


def public_user(u: dict) -> dict:
    return {
        "id": u["id"],
        "username": u["username"],
        "name": u.get("name", ""),
        "role": u["role"],
        "roleLabel": ROLE_LABEL.get(u["role"], u["role"]),
        "employeeId": u.get("employeeId"),
        "active": u.get("active", True),
        "mustChangePassword": u.get("mustChangePassword", False),
        "createdAt": u.get("createdAt"),
        "lastLoginAt": u.get("lastLoginAt"),
    }


def ensure_default_admin() -> bool:
    """Tạo tài khoản admin mặc định nếu chưa có người dùng nào. Trả True nếu vừa tạo."""
    with _lock:
        users = load_users()
        if users:
            _drop_forced_change(users)
            return False
        users.append(
            {
                "id": secrets.token_hex(6),
                "username": DEFAULT_ADMIN["username"],
                "name": DEFAULT_ADMIN["name"],
                "passwordHash": hash_password(DEFAULT_ADMIN["password"]),
                "role": "admin",
                "employeeId": None,
                "active": True,
                "mustChangePassword": False,
                "createdAt": _now_ms(),
                "lastLoginAt": None,
            }
        )
        save_users(users)
        return True


def _drop_forced_change(users: list[dict]) -> None:
    """Dữ liệu tạo từ bản cũ: bỏ cờ bắt đổi mật khẩu. Admin chưa từng đổi mật khẩu
    (vẫn là admin123 của bản cũ) được chuyển sang mật khẩu demo mới."""
    changed = False
    for u in users:
        if not u.get("mustChangePassword"):
            continue
        if u["username"] == DEFAULT_ADMIN["username"] and verify_password(_LEGACY_ADMIN_PASSWORD, u["passwordHash"]):
            u["passwordHash"] = hash_password(DEFAULT_PASSWORD)
        u["mustChangePassword"] = False
        changed = True
    if changed:
        save_users(users)


_default_check: dict[str, bool] = {}


def admin_uses_default_password() -> bool:
    """Admin còn dùng mật khẩu mặc định? Nhớ kết quả theo mã băm vì /api/health gọi liên tục."""
    u = find_user(DEFAULT_ADMIN["username"])
    if not u:
        return False
    h = u["passwordHash"]
    if h not in _default_check:
        _default_check.clear()
        _default_check[h] = verify_password(DEFAULT_PASSWORD, h)
    return _default_check[h]


def find_user(username: str) -> dict | None:
    u = username.strip().lower()
    return next((x for x in load_users() if x["username"].lower() == u), None)


def get_user(uid: str) -> dict | None:
    return next((x for x in load_users() if x["id"] == uid), None)


# ── phiên ────────────────────────────────────────────────────


def create_session(user_id: str) -> str:
    token = secrets.token_urlsafe(32)
    with _lock:
        sessions = _load_sessions()
        now = _now_ms()
        # dọn phiên hết hạn
        sessions = {t: s for t, s in sessions.items() if s["exp"] > now}
        sessions[token] = {"userId": user_id, "exp": now + SESSION_TTL_S * 1000, "createdAt": now}
        _save_sessions(sessions)
    return token


def destroy_session(token: str | None) -> None:
    if not token:
        return
    with _lock:
        sessions = _load_sessions()
        if token in sessions:
            del sessions[token]
            _save_sessions(sessions)


def destroy_user_sessions(user_id: str) -> None:
    with _lock:
        sessions = _load_sessions()
        sessions = {t: s for t, s in sessions.items() if s["userId"] != user_id}
        _save_sessions(sessions)


def set_cookie(response: Response, token: str, request: Request) -> None:
    secure = request.headers.get("x-forwarded-proto", request.url.scheme) == "https"
    response.set_cookie(COOKIE, token, max_age=SESSION_TTL_S, httponly=True, samesite="lax", secure=secure, path="/")


def clear_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE, path="/")


def user_from_request(request: Request) -> dict | None:
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    s = _load_sessions().get(token)
    if not s or s["exp"] < _now_ms():
        return None
    u = get_user(s["userId"])
    if not u or not u.get("active", True):
        return None
    return u


# ── dependency ───────────────────────────────────────────────


def current_user(request: Request) -> dict:
    u = user_from_request(request)
    if not u:
        raise HTTPException(401, "Vui lòng đăng nhập")
    return u


def optional_user(request: Request) -> dict | None:
    return user_from_request(request)


def require(*roles: str) -> Callable[[Request], dict]:
    """Dependency: yêu cầu đăng nhập và thuộc một trong các vai trò."""

    def dep(request: Request) -> dict:
        u = current_user(request)
        if roles and u["role"] not in roles:
            raise HTTPException(403, "Bạn không có quyền thực hiện thao tác này")
        return u

    return dep
