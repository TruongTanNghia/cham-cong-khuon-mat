"""
Lưu trữ dùng chung cho backend: một giao diện, hai nơi lưu.

- Không có DATABASE_URL (chạy trên máy, chay-server.bat): file JSON và ảnh trong backend/data/, như trước.
- Có DATABASE_URL hoặc POSTGRES_URL (Vercel + Postgres, ví dụ Neon): mọi thứ nằm trong Postgres,
  vì máy chủ Vercel không giữ lại file giữa các lần chạy.

Dữ liệu được lưu theo "tài liệu": mỗi tài liệu là một danh sách/đối tượng JSON trọn vẹn
(employees, events, users...), đúng như các file .json cũ. Ảnh (ảnh chụp lúc chấm công,
ảnh cảnh báo, logo) lưu theo (loại, tên).

`lock()` thay cho các threading.Lock cũ. Trên Postgres nó mở một giao dịch và giữ khoá
pg_advisory_xact_lock, nên nhiều bản backend chạy song song trên Vercel vẫn không ghi đè
dữ liệu của nhau. Lồng nhau thì dùng chung giao dịch ngoài cùng.
"""

from __future__ import annotations

import contextvars
import json
import os
import re
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

DATABASE_URL = os.environ.get("DATABASE_URL") or os.environ.get("POSTGRES_URL") or ""
USE_DB = bool(DATABASE_URL)

DATA_DIR = Path(__file__).resolve().parent / "data"
BLOB_KINDS = ("snapshots", "alerts", "branding")
_NAME_RE = re.compile(r"^[A-Za-z0-9._-]{1,120}$")
_LOCK_KEY = 7_220_011  # khoá advisory dùng chung cho mọi thao tác dữ liệu


def safe_name(name: str) -> bool:
    return bool(_NAME_RE.match(name)) and ".." not in name


# ═══════════════════════════════════════════════════════════════
# Chế độ file (chạy trên máy)
# ═══════════════════════════════════════════════════════════════

_file_lock = threading.RLock()


def _doc_path(name: str) -> Path:
    return DATA_DIR / f"{name}.json"


def _file_read(name: str, fallback: Any) -> Any:
    try:
        return json.loads(_doc_path(name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return fallback


def _file_write(name: str, value: Any) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    path = _doc_path(name)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


# ═══════════════════════════════════════════════════════════════
# Chế độ Postgres (Vercel)
# ═══════════════════════════════════════════════════════════════

_pool = None
_pool_lock = threading.Lock()
_tx_conn: contextvars.ContextVar = contextvars.ContextVar("store_tx_conn", default=None)
# tài liệu đã ghi trong giao dịch đang mở: chưa commit nên không được đưa vào bộ nhớ đệm
_tx_dirty: contextvars.ContextVar = contextvars.ContextVar("store_tx_dirty", default=None)
# bộ nhớ đệm theo bản backend: tên tài liệu -> (phiên bản, chuỗi JSON). Chỉ tải lại khi phiên bản đổi.
_cache: dict[str, tuple[int, str]] = {}
_cache_lock = threading.Lock()

_SCHEMA = """
create table if not exists app_docs (
    name text primary key,
    data text not null,
    version bigint not null default 1,
    updated_at timestamptz not null default now()
);
create table if not exists app_blobs (
    kind text not null,
    name text not null,
    content_type text not null,
    data bytea not null,
    created_at timestamptz not null default now(),
    primary key (kind, name)
);
"""


def _get_pool():
    global _pool
    if _pool is None:
        with _pool_lock:
            if _pool is None:
                from psycopg_pool import ConnectionPool

                pool = ConnectionPool(
                    DATABASE_URL,
                    min_size=1,
                    max_size=int(os.environ.get("DB_POOL_MAX", "4")),
                    # prepare_threshold=None: an toàn với pgbouncer/pooler của Neon, Supabase
                    kwargs={"autocommit": True, "prepare_threshold": None},
                    check=ConnectionPool.check_connection,
                    open=True,
                )
                with pool.connection() as conn:
                    conn.execute(f"select pg_advisory_lock({_LOCK_KEY})")
                    try:
                        conn.execute(_SCHEMA)
                    finally:
                        conn.execute(f"select pg_advisory_unlock({_LOCK_KEY})")
                _pool = pool
    return _pool


@contextmanager
def _conn() -> Iterator[Any]:
    """Kết nối của giao dịch đang mở, hoặc mượn tạm một kết nối tự commit."""
    conn = _tx_conn.get()
    if conn is not None:
        yield conn
        return
    with _get_pool().connection() as c:
        yield c


def _db_read(name: str, fallback: Any) -> Any:
    dirty = _tx_dirty.get()
    use_cache = not (dirty and name in dirty)
    with _cache_lock:
        cached = _cache.get(name) if use_cache else None
    known = cached[0] if cached else -1
    with _conn() as conn:
        row = conn.execute(
            "select version, case when version <> %s then data end from app_docs where name = %s",
            (known, name),
        ).fetchone()
    if row is None:
        return fallback
    version, text = row
    if text is None and cached:
        text = cached[1]
    elif use_cache:
        with _cache_lock:
            _cache[name] = (version, text)
    try:
        return json.loads(text)
    except ValueError:
        return fallback


def _db_write(name: str, value: Any) -> None:
    text = json.dumps(value, ensure_ascii=False)
    with _conn() as conn:
        row = conn.execute(
            "insert into app_docs (name, data) values (%s, %s) "
            "on conflict (name) do update set data = excluded.data, version = app_docs.version + 1, updated_at = now() "
            "returning version",
            (name, text),
        ).fetchone()
    dirty = _tx_dirty.get()
    if dirty is None:  # tự commit: đã chắc chắn lưu
        with _cache_lock:
            _cache[name] = (row[0], text)
    else:
        dirty.add(name)
        with _cache_lock:
            _cache.pop(name, None)


# ═══════════════════════════════════════════════════════════════
# Giao diện chung
# ═══════════════════════════════════════════════════════════════


def read(name: str, fallback: Any) -> Any:
    return _db_read(name, fallback) if USE_DB else _file_read(name, fallback)


def write(name: str, value: Any) -> None:
    if USE_DB:
        _db_write(name, value)
    else:
        _file_write(name, value)


def exists(name: str) -> bool:
    if USE_DB:
        with _conn() as conn:
            return conn.execute("select 1 from app_docs where name = %s", (name,)).fetchone() is not None
    return _doc_path(name).exists()


@contextmanager
def lock() -> Iterator[None]:
    """Vùng đọc-sửa-ghi an toàn. Postgres: một giao dịch + khoá advisory toàn cục."""
    if not USE_DB:
        with _file_lock:
            yield
        return
    if _tx_conn.get() is not None:  # lồng nhau: dùng giao dịch ngoài cùng
        yield
        return
    with _get_pool().connection() as conn:
        with conn.transaction():
            conn.execute(f"select pg_advisory_xact_lock({_LOCK_KEY})")
            token = _tx_conn.set(conn)
            dirty_token = _tx_dirty.set(set())
            try:
                yield
            finally:
                _tx_dirty.reset(dirty_token)
                _tx_conn.reset(token)


# ── ảnh ──────────────────────────────────────────────────────


def _blob_path(kind: str, name: str) -> Path:
    if kind not in BLOB_KINDS or not safe_name(name):
        raise ValueError("tên ảnh không hợp lệ")
    return DATA_DIR / kind / name


def blob_put(kind: str, name: str, data: bytes, content_type: str) -> None:
    path = _blob_path(kind, name)
    if USE_DB:
        with _conn() as conn:
            conn.execute(
                "insert into app_blobs (kind, name, content_type, data) values (%s, %s, %s, %s) "
                "on conflict (kind, name) do update set content_type = excluded.content_type, data = excluded.data",
                (kind, name, content_type, data),
            )
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def blob_get(kind: str, name: str) -> tuple[bytes, str] | None:
    try:
        path = _blob_path(kind, name)
    except ValueError:
        return None
    if USE_DB:
        with _conn() as conn:
            row = conn.execute("select data, content_type from app_blobs where kind = %s and name = %s", (kind, name)).fetchone()
        return (bytes(row[0]), row[1]) if row else None
    try:
        return path.read_bytes(), content_type_of(name)
    except OSError:
        return None


def blob_delete(kind: str, name: str) -> None:
    try:
        path = _blob_path(kind, name)
    except ValueError:
        return
    if USE_DB:
        with _conn() as conn:
            conn.execute("delete from app_blobs where kind = %s and name = %s", (kind, name))
        return
    try:
        path.unlink(missing_ok=True)
    except OSError:
        pass


def blob_names(kind: str) -> list[str]:
    if kind not in BLOB_KINDS:
        return []
    if USE_DB:
        with _conn() as conn:
            return [r[0] for r in conn.execute("select name from app_blobs where kind = %s", (kind,)).fetchall()]
    folder = DATA_DIR / kind
    return [p.name for p in folder.iterdir() if p.is_file()] if folder.is_dir() else []


def blob_clear(kind: str, suffix: str = "") -> None:
    for name in blob_names(kind):
        if name.endswith(suffix):
            blob_delete(kind, name)


def content_type_of(name: str) -> str:
    ext = name.rsplit(".", 1)[-1].lower()
    return {
        "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png",
        "svg": "image/svg+xml", "webp": "image/webp",
    }.get(ext, "application/octet-stream")


def describe() -> str:
    return "Postgres" if USE_DB else f"file ({DATA_DIR})"
