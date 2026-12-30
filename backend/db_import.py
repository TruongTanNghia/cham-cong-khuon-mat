"""
Chép dữ liệu đang có trên máy (backend/data/) lên Postgres dùng cho bản Vercel.

    set DATABASE_URL=postgresql://...        (Windows: lấy chuỗi kết nối từ Neon / Vercel Storage)
    python backend/db_import.py              (từ chối nếu cơ sở dữ liệu đã có dữ liệu)
    python backend/db_import.py --force      (ghi đè những tài liệu trùng tên)

Không chép gì thì bản Vercel vẫn chạy: lần đầu nó tự tạo cài đặt mặc định và tài khoản admin / 123456.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

DOCS = ("settings", "employees", "events", "requests", "alerts", "locks", "audit", "users", "sessions")


def main() -> int:
    force = "--force" in sys.argv[1:]
    if not (os.environ.get("DATABASE_URL") or os.environ.get("POSTGRES_URL")):
        print("Chua co DATABASE_URL. Vi du (PowerShell):  $env:DATABASE_URL = 'postgresql://...'")
        return 2

    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import store

    data_dir = store.DATA_DIR
    if not data_dir.is_dir():
        print(f"Khong thay thu muc du lieu: {data_dir}")
        return 2

    with store._conn() as conn:  # noqa: SLF001 - công cụ nội bộ
        existing = conn.execute("select count(*) from app_docs").fetchone()[0]
    if existing and not force:
        print(f"Co so du lieu da co {existing} tai lieu. Them --force neu muon ghi de.")
        return 1

    n_docs = n_blobs = 0
    with store.lock():
        for name in DOCS:
            path = data_dir / f"{name}.json"
            if not path.exists():
                continue
            try:
                value = json.loads(path.read_text(encoding="utf-8"))
            except ValueError:
                print(f"  bo qua {path.name}: khong doc duoc JSON")
                continue
            store.write(name, value)
            n_docs += 1
            print(f"  {name}: {len(value) if isinstance(value, (list, dict)) else 1} muc")
        for kind in store.BLOB_KINDS:
            folder = data_dir / kind
            if not folder.is_dir():
                continue
            for p in folder.iterdir():
                if p.is_file() and store.safe_name(p.name):
                    store.blob_put(kind, p.name, p.read_bytes(), store.content_type_of(p.name))
                    n_blobs += 1
    print(f"Xong: {n_docs} tai lieu, {n_blobs} anh.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
