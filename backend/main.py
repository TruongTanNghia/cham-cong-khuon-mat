"""
ĐIỂM MẶT · Hệ thống chấm công khuôn mặt — backend.

Toàn bộ logic nghiệp vụ + nhận diện chạy ở đây bằng Python:
  - Dò khuôn mặt   : YuNet   (face_detection_yunet_2023mar.onnx)
  - Trích đặc trưng : SFace   (face_recognition_sface_2021dec.onnx, 128D)
  - So khớp        : cosine similarity, ngưỡng 0.363 (chuẩn của SFace)
  - Nghiệp vụ      : nhân viên · ca làm việc · sự kiện vào/ra · bảng công
                     · đơn từ (nghỉ phép / bổ sung công / giải trình)
  - Lưu trữ        : store.py — JSON trong backend/data/ khi chạy trên máy,
                     Postgres khi có DATABASE_URL (Vercel)

Chạy:  python -m uvicorn main:app --app-dir backend --port 8000
"""

from __future__ import annotations

import calendar
import json
import threading
import time
import uuid
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Literal

import cv2
import numpy as np
from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

import auth
import store
from export_xlsx import build_timesheet_xlsx
from vntime import datetime  # giờ Việt Nam, kể cả khi máy chủ chạy UTC (Vercel)

BASE_DIR = Path(__file__).resolve().parent
MODEL_DIR = BASE_DIR / "models"
DATA_DIR = store.DATA_DIR

# tên tài liệu trong store (chạy trên máy: backend/data/<tên>.json)
EMPLOYEES_FILE = "employees"
EVENTS_FILE = "events"
REQUESTS_FILE = "requests"
SETTINGS_FILE = "settings"
ALERTS_FILE = "alerts"
LOCKS_FILE = "locks"  # các tháng đã chốt công
AUDIT_FILE = "audit"  # nhật ký thao tác hệ thống
# dữ liệu phiên bản cũ (điểm danh) — tự chuyển đổi lần đầu
LEGACY_PEOPLE_FILE = DATA_DIR / "people.json"
LEGACY_LOGS_FILE = DATA_DIR / "logs.json"

DETECTOR_MODEL = MODEL_DIR / "face_detection_yunet_2023mar.onnx"
RECOGNIZER_MODEL = MODEL_DIR / "face_recognition_sface_2021dec.onnx"
# Chống giả mạo: MiniFASNet (Silent-Face-Anti-Spoofing) huấn luyện trên CelebA-Spoof,
# bản ONNX từ github.com/hairymax/Face-AntiSpoofing. Crop vuông 1.5× bbox, 128×128, RGB/255.
ANTISPOOF_BIN_MODEL = MODEL_DIR / "AntiSpoofing_bin_1.5_128.onnx"  # 0 = thật, 1 = giả
ANTISPOOF_PR_MODEL = MODEL_DIR / "AntiSpoofing_print-replay_1.5_128.onnx"  # 0 = thật, 1 = ảnh in, 2 = màn hình

MATCH_THRESHOLD = 0.363  # cosine SFace: >= là cùng một người
MAX_EVENTS = 20000
MAX_ALERTS = 2000
MAX_AUDIT = 5000
MAX_SIDE = 1280
SNAP_SIZE = 128
# Ngưỡng chất lượng khung hình (ảnh gửi lên rộng ~480px)
BLUR_MIN_VAR = 28.0  # phương sai Laplacian trên vùng mặt 128px
DARK_MIN_MEAN = 45.0  # độ sáng trung bình (0..255) vùng mặt

if not store.USE_DB:
    for _d in (DATA_DIR, *(DATA_DIR / k for k in store.BLOB_KINDS)):
        _d.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="DIEM MAT · Cham cong backend")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

_infer_lock = threading.Lock()
_alert_lock = threading.Lock()  # chỉ giới hạn tần suất ghi cảnh báo trong một bản backend
_last_alert_ms = 0
# Mọi vùng đọc-sửa-ghi dữ liệu dùng store.lock(): khoá luồng khi chạy trên máy,
# giao dịch + khoá advisory khi chạy Postgres (nhiều bản backend song song trên Vercel).

_detector = cv2.FaceDetectorYN.create(
    str(DETECTOR_MODEL), "", (320, 320), score_threshold=0.6, nms_threshold=0.3
)
_recognizer = cv2.FaceRecognizerSF.create(str(RECOGNIZER_MODEL), "")

# onnxruntime chỉ cần cho chống giả mạo — thiếu thì tắt tính năng, không làm hỏng app
try:
    import onnxruntime as ort  # type: ignore

    _antispoof_bin = ort.InferenceSession(str(ANTISPOOF_BIN_MODEL), providers=["CPUExecutionProvider"])
    _antispoof_pr = ort.InferenceSession(str(ANTISPOOF_PR_MODEL), providers=["CPUExecutionProvider"])
    ANTISPOOF_AVAILABLE = True
except Exception as _e:  # pragma: no cover
    _antispoof_bin = _antispoof_pr = None
    ANTISPOOF_AVAILABLE = False
    print(f"[canh bao] Khong tai duoc model chong gia mao: {_e}")


# ═══════════════════════════════════════════════════════════════
# Lưu trữ (xem store.py)
# ═══════════════════════════════════════════════════════════════


def _read_json(name: str, fallback: Any) -> Any:
    return store.read(name, fallback)


def _write_json(name: str, value: Any) -> None:
    store.write(name, value)


def _serve_blob(kind: str, name: str) -> Response:
    """Ảnh chụp chấm công / ảnh cảnh báo / logo. Tên do backend sinh ngẫu nhiên nên không đổi nội dung."""
    found = store.blob_get(kind, name)
    if found is None:
        raise HTTPException(404, "Không tìm thấy ảnh")
    data, ctype = found
    headers = {"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"}
    if ctype == "image/svg+xml":  # SVG tải lên không được chạy script
        headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    return Response(content=data, media_type=ctype, headers=headers)


@app.get("/snapshots/{name}")
def get_snapshot(name: str):
    return _serve_blob("snapshots", name)


@app.get("/alerts/{name}")
def get_alert_image(name: str):
    return _serve_blob("alerts", name)


@app.get("/branding/{name}")
def get_branding(name: str):
    return _serve_blob("branding", name)


def _new_id() -> str:
    return uuid.uuid4().hex[:12]


def _now_ms() -> int:
    return int(time.time() * 1000)


DEFAULT_SETTINGS: dict = {
    "company": {
        "name": "Công ty TNHH BINTSON",
        "legalName": "CÔNG TY TNHH BINTSON",
        "intlName": "BINTSON COMPANY LIMITED",
        "shortName": "BT",
        "taxCode": "0109952952",
        "address": "Số nhà 103B, Ngõ 281 đường Trương Định, Phường Tương Mai, Quận Hoàng Mai, Thành phố Hà Nội, Việt Nam",
        "representative": "Thái Bình",
        "phone": "0796766799",
        "email": "",
        "website": "",
        "foundedDate": "2022-04-04",
        "industry": "Quảng cáo",
        "businessType": "Công ty trách nhiệm hữu hạn ngoài NN",
        "taxOffice": "Thuế cơ sở 13 thành phố Hà Nội",
        # đường dẫn logo: file trong public/ của frontend hoặc /branding/... trên backend (tải lên ở Cài đặt)
        "logo": "/logo-bintson.svg",
    },
    # 0 = Thứ Hai … 6 = Chủ nhật (theo Python weekday)
    "workDays": [0, 1, 2, 3, 4],
    "holidays": [
        {"date": "2026-01-01", "name": "Tết Dương lịch"},
        {"date": "2026-04-30", "name": "Giải phóng miền Nam"},
        {"date": "2026-05-01", "name": "Quốc tế Lao động"},
        {"date": "2026-09-02", "name": "Quốc khánh"},
    ],
    "departments": [
        "Ban Giám hiệu",
        "Phòng Đào tạo",
        "Phòng Hành chính - Nhân sự",
        "Phòng Tài chính - Kế toán",
        "Phòng Công tác sinh viên",
        "Khoa Công nghệ thông tin",
        "Khoa Kinh tế - Quản trị",
    ],
    "shifts": [
        {
            "id": "hc",
            "name": "Hành chính",
            "start": "08:30",
            "end": "17:30",
            "graceLateMin": 5,
            "earlyLeaveGraceMin": 0,
            "breakMin": 60,
            "overtimeAfterMin": 30,
        },
        {
            "id": "s1",
            "name": "Ca sáng",
            "start": "06:00",
            "end": "14:00",
            "graceLateMin": 5,
            "earlyLeaveGraceMin": 0,
            "breakMin": 30,
            "overtimeAfterMin": 30,
        },
    ],
    "defaultShiftId": "hc",
    "kiosk": {
        "cooldownSec": 60,
        "confirmBelow": 0.6,
        "minGapMin": 1,
        "snapshot": True,
        # chống giả mạo thụ động (model MiniFASNet) — xác suất "mặt thật" tối thiểu
        "antiSpoof": True,
        "antiSpoofThreshold": 0.7,
        # xác thực chủ động tại kiosk: off | blink (chớp mắt) | challenge (ngẫu nhiên chớp mắt / quay đầu)
        "liveness": "blink",
        # khuôn mặt phải rộng tối thiểu bằng tỉ lệ này của khung hình (đứng đủ gần)
        "minFaceRatio": 0.14,
    },
}


def _load_settings() -> dict:
    s = _read_json(SETTINGS_FILE, None)
    if not isinstance(s, dict):
        s = json.loads(json.dumps(DEFAULT_SETTINGS))
        _write_json(SETTINGS_FILE, s)
        return s
    # bổ sung khoá thiếu khi nâng cấp
    changed = False
    for k, v in DEFAULT_SETTINGS.items():
        if k not in s:
            s[k] = json.loads(json.dumps(v))
            changed = True
    for k, v in DEFAULT_SETTINGS["kiosk"].items():
        if k not in s["kiosk"]:
            s["kiosk"][k] = v
            changed = True
    for k, v in DEFAULT_SETTINGS["company"].items():
        if k not in s["company"]:
            s["company"][k] = v
            changed = True
    if changed:
        _write_json(SETTINGS_FILE, s)
    return s


def _load_employees() -> list[dict]:
    return _read_json(EMPLOYEES_FILE, [])


def _load_events() -> list[dict]:
    """Sự kiện mới nhất đứng đầu."""
    return _read_json(EVENTS_FILE, [])


def _load_requests() -> list[dict]:
    return _read_json(REQUESTS_FILE, [])


def _load_alerts() -> list[dict]:
    return _read_json(ALERTS_FILE, [])


def _load_locks() -> list[dict]:
    return _read_json(LOCKS_FILE, [])


def _load_audit() -> list[dict]:
    return _read_json(AUDIT_FILE, [])


def _audit(user: dict | None, action: str, target: str = "", detail: Any = None) -> None:
    """Ghi nhật ký thao tác: ai, làm gì, với đối tượng nào."""
    entry = {
        "id": _new_id(),
        "time": _now_ms(),
        "userId": user["id"] if user else None,
        "username": user["username"] if user else "hệ thống",
        "name": user.get("name", "") if user else "",
        "role": user["role"] if user else None,
        "action": action,
        "target": target,
        "detail": detail,
    }
    with store.lock():
        logs = [entry] + _load_audit()
        _write_json(AUDIT_FILE, logs[:MAX_AUDIT])


def _month_of_ms(ms: int) -> str:
    return _ms_to_dt(ms).strftime("%Y-%m")


def _is_locked(month: str) -> bool:
    return any(l["month"] == month for l in _load_locks())


def _assert_unlocked(month: str) -> None:
    if _is_locked(month):
        raise HTTPException(409, f"Tháng {month[5:]}/{month[:4]} đã chốt công — không thể thay đổi dữ liệu. Quản trị viên có thể mở lại tại Bảng công.")


# ── phạm vi dữ liệu theo vai trò ─────────────────────────────


def _user_employee(user: dict, emps: list[dict]) -> dict | None:
    return next((e for e in emps if e["id"] == user.get("employeeId")), None)


def _scope_employees(user: dict, emps: list[dict]) -> list[dict]:
    """admin/hr: tất cả · manager: phòng ban của mình · employee: chỉ bản thân."""
    if user["role"] in ("admin", "hr"):
        return emps
    me = _user_employee(user, emps)
    if user["role"] == "manager" and me:
        return [e for e in emps if e.get("department") == me.get("department")]
    return [e for e in emps if e["id"] == user.get("employeeId")]


def _can_see_employee(user: dict, emp: dict, emps: list[dict]) -> bool:
    return any(e["id"] == emp["id"] for e in _scope_employees(user, emps))


def _scoped_department(user: dict, department: str | None, emps: list[dict]) -> str | None:
    """Trưởng phòng luôn bị khoá vào phòng ban của mình."""
    if user["role"] == "manager":
        me = _user_employee(user, emps)
        return me.get("department") if me else "__none__"
    return department


def _migrate_legacy() -> None:
    """people.json / logs.json (bản điểm danh cũ) → employees.json / events.json (chỉ khi chạy trên máy)."""
    if store.USE_DB or store.exists(EMPLOYEES_FILE) or not LEGACY_PEOPLE_FILE.exists():
        return
    settings = _load_settings()
    try:
        people = json.loads(LEGACY_PEOPLE_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        people = []
    employees = []
    for i, p in enumerate(people, start=1):
        employees.append(
            {
                "id": p["id"],
                "code": f"NV{i:03d}",
                "name": p["name"],
                "department": settings["departments"][0]
                if settings["departments"]
                else "",
                "position": "",
                "shiftId": settings["defaultShiftId"],
                "email": "",
                "phone": "",
                "active": True,
                "embeddings": p.get("embeddings", []),
                "thumb": p.get("thumb"),
                "createdAt": p.get("createdAt", _now_ms()),
                "updatedAt": _now_ms(),
            }
        )
    _write_json(EMPLOYEES_FILE, employees)
    if not store.exists(EVENTS_FILE):
        try:
            logs = json.loads(LEGACY_LOGS_FILE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            logs = []
        events = [
            {
                "id": l["id"],
                "employeeId": l["personId"],
                "time": l["time"],
                "type": "in",
                "confidence": l.get("confidence", 0),
                "source": "kiosk",
                "note": "Chuyển từ dữ liệu điểm danh cũ",
                "snapshot": None,
            }
            for l in logs
        ]
        _write_json(EVENTS_FILE, events)
    LEGACY_PEOPLE_FILE.rename(LEGACY_PEOPLE_FILE.with_suffix(".migrated.json"))
    if LEGACY_LOGS_FILE.exists():
        LEGACY_LOGS_FILE.rename(LEGACY_LOGS_FILE.with_suffix(".migrated.json"))


with store.lock():
    _migrate_legacy()
    _load_settings()
if auth.ensure_default_admin():
    print(f"[thong tin] Da tao tai khoan quan tri mac dinh: {auth.DEFAULT_ADMIN['username']} / {auth.DEFAULT_ADMIN['password']}")


# ═══════════════════════════════════════════════════════════════
# Thời gian & lịch làm việc
# ═══════════════════════════════════════════════════════════════


def _ms_to_dt(ms: int) -> datetime:
    return datetime.fromtimestamp(ms / 1000)


def _date_str(d: date | datetime) -> str:
    return d.strftime("%Y-%m-%d")


def _parse_date(s: str) -> date:
    try:
        return datetime.strptime(s, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(400, f"Ngày không hợp lệ: {s}")


def _hm_to_min(hm: str) -> int:
    h, m = hm.split(":")
    return int(h) * 60 + int(m)


def _min_to_hm(mins: int) -> str:
    return f"{mins // 60:02d}:{mins % 60:02d}"


def _dt_minutes(dt: datetime) -> int:
    return dt.hour * 60 + dt.minute


def _shift_of(settings: dict, shift_id: str | None) -> dict:
    shifts = settings["shifts"]
    for s in shifts:
        if s["id"] == shift_id:
            return s
    for s in shifts:
        if s["id"] == settings["defaultShiftId"]:
            return s
    return shifts[0] if shifts else DEFAULT_SETTINGS["shifts"][0]


def _holiday_name(settings: dict, d: date) -> str | None:
    ds = _date_str(d)
    for h in settings["holidays"]:
        if h["date"] == ds:
            return h["name"]
    return None


def _is_work_day(settings: dict, d: date) -> bool:
    return d.weekday() in settings["workDays"] and _holiday_name(settings, d) is None


# ═══════════════════════════════════════════════════════════════
# Nghiệp vụ bảng công
# ═══════════════════════════════════════════════════════════════

Status = Literal[
    "on_time",  # đúng giờ
    "late",  # đi muộn
    "early",  # về sớm
    "late_early",  # muộn + về sớm
    "working",  # đã vào, chưa ra (hôm nay)
    "missing_out",  # quên chấm ra
    "missing_in",  # chỉ có giờ ra
    "absent",  # vắng không phép
    "leave",  # nghỉ có đơn được duyệt
    "off",  # ngày nghỉ / lễ
    "future",  # chưa tới
]

LEAVE_LABEL = {
    "annual": "Nghỉ phép năm",
    "sick": "Nghỉ ốm",
    "unpaid": "Nghỉ không lương",
    "remote": "Làm việc từ xa",
    "business": "Công tác",
}


def _approved_requests_for(
    requests: list[dict], employee_id: str, d: date
) -> list[dict]:
    ds = _date_str(d)
    out = []
    for r in requests:
        if r["employeeId"] != employee_id or r["status"] != "approved":
            continue
        if r["type"] == "leave" and r["fromDate"] <= ds <= r["toDate"]:
            out.append(r)
        elif r["type"] in ("late_excuse", "adjust") and r.get("date") == ds:
            out.append(r)
    return out


def _daily_record(
    emp: dict,
    d: date,
    day_events: list[dict],
    settings: dict,
    requests: list[dict],
    now: datetime,
) -> dict:
    """Tính bản ghi công 1 ngày của 1 nhân viên từ danh sách sự kiện ngày đó."""
    shift = _shift_of(settings, emp.get("shiftId"))
    start = _hm_to_min(shift["start"])
    end = _hm_to_min(shift["end"])
    shift_len = max(1, end - start - shift.get("breakMin", 0))

    evs = sorted(day_events, key=lambda e: e["time"])
    ins = [e for e in evs if e["type"] == "in"]
    outs = [e for e in evs if e["type"] == "out"]
    check_in = ins[0] if ins else None
    check_out = outs[-1] if outs else None
    # nếu "ra" cuối cùng đứng trước "vào" đầu tiên thì coi như chưa ra
    if check_in and check_out and check_out["time"] < check_in["time"]:
        check_out = None

    approved = _approved_requests_for(requests, emp["id"], d)
    leave = next((r for r in approved if r["type"] == "leave"), None)
    excused = any(r["type"] == "late_excuse" for r in approved)

    rec: dict = {
        "date": _date_str(d),
        "employeeId": emp["id"],
        "shiftId": shift["id"],
        "checkIn": check_in["time"] if check_in else None,
        "checkOut": check_out["time"] if check_out else None,
        "checkInId": check_in["id"] if check_in else None,
        "checkOutId": check_out["id"] if check_out else None,
        "lateMinutes": 0,
        "earlyMinutes": 0,
        "workedMinutes": 0,
        "overtimeMinutes": 0,
        "workUnit": 0.0,
        "status": "off",
        "excused": excused,
        "leaveType": leave["leaveType"] if leave else None,
        "holiday": _holiday_name(settings, d),
        "events": len(evs),
    }

    is_work = _is_work_day(settings, d)
    today = now.date()

    if not evs:
        if leave:
            rec["status"] = "leave"
            rec["workUnit"] = 1.0 if leave["leaveType"] != "unpaid" else 0.0
        elif not is_work:
            rec["status"] = "off"
        elif d > today:
            rec["status"] = "future"
        elif d == today and _dt_minutes(now) < start + shift.get("graceLateMin", 0):
            rec["status"] = "future"
        else:
            rec["status"] = "absent"
        return rec

    if check_in:
        cin = _dt_minutes(_ms_to_dt(check_in["time"]))
        if cin > start + shift.get("graceLateMin", 0):
            rec["lateMinutes"] = cin - start
    if check_out:
        cout = _dt_minutes(_ms_to_dt(check_out["time"]))
        if cout < end - shift.get("earlyLeaveGraceMin", 0):
            rec["earlyMinutes"] = end - cout
        if cout - end >= shift.get("overtimeAfterMin", 30):
            rec["overtimeMinutes"] = cout - end

    if check_in and check_out:
        span = (check_out["time"] - check_in["time"]) // 60000
        # trừ giờ nghỉ nếu làm xuyên trưa (ước lượng: ca dài hơn nửa ca)
        worked = span - shift.get("breakMin", 0) if span > shift_len / 2 else span
        rec["workedMinutes"] = max(0, int(worked))
        rec["workUnit"] = 1.0 if rec["workedMinutes"] >= shift_len * 0.5 else 0.5
        late = rec["lateMinutes"] > 0 and not excused
        early = rec["earlyMinutes"] > 0
        rec["status"] = (
            "late_early" if late and early else "late" if late else "early" if early else "on_time"
        )
    elif check_in and not check_out:
        if d == today:
            rec["status"] = "working"
            rec["workedMinutes"] = max(0, (now.timestamp() * 1000 - check_in["time"]) // 60000)
        else:
            rec["status"] = "missing_out"
            rec["workUnit"] = 0.5
    else:  # chỉ có giờ ra
        rec["status"] = "missing_in"
        rec["workUnit"] = 0.5
    return rec


def _events_by_emp_day(events: list[dict]) -> dict[tuple[str, str], list[dict]]:
    idx: dict[tuple[str, str], list[dict]] = {}
    for e in events:
        key = (e["employeeId"], _date_str(_ms_to_dt(e["time"])))
        idx.setdefault(key, []).append(e)
    return idx


def _emp_public(e: dict, with_face: bool = False) -> dict:
    out = {
        "id": e["id"],
        "code": e["code"],
        "name": e["name"],
        "department": e.get("department", ""),
        "position": e.get("position", ""),
        "shiftId": e.get("shiftId"),
        "email": e.get("email", ""),
        "phone": e.get("phone", ""),
        "active": e.get("active", True),
        "sampleCount": len(e.get("embeddings", [])),
        "thumb": e.get("thumb"),
        "createdAt": e.get("createdAt"),
        "updatedAt": e.get("updatedAt"),
    }
    return out


def _emp_brief(e: dict | None) -> dict | None:
    if not e:
        return None
    return {
        "id": e["id"],
        "code": e["code"],
        "name": e["name"],
        "department": e.get("department", ""),
        "thumb": e.get("thumb"),
    }


# ═══════════════════════════════════════════════════════════════
# Xử lý ảnh
# ═══════════════════════════════════════════════════════════════


def _decode_image(data: bytes) -> np.ndarray:
    arr = np.frombuffer(data, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(400, "Không đọc được dữ liệu ảnh")
    return img


def _detect_faces(img: np.ndarray) -> tuple[np.ndarray, float, np.ndarray]:
    h, w = img.shape[:2]
    scale = 1.0
    small = img
    if max(h, w) > MAX_SIDE:
        scale = MAX_SIDE / max(h, w)
        small = cv2.resize(img, (round(w * scale), round(h * scale)))
    _detector.setInputSize((small.shape[1], small.shape[0]))
    _, faces = _detector.detect(small)
    if faces is None:
        faces = np.empty((0, 15), dtype=np.float32)
    return faces, scale, small


def _embed(img_small: np.ndarray, face_row: np.ndarray) -> np.ndarray:
    aligned = _recognizer.alignCrop(img_small, face_row)
    feat = _recognizer.feature(aligned).flatten().astype(np.float64)
    norm = np.linalg.norm(feat)
    return feat / norm if norm > 0 else feat


def _analyze(data: bytes) -> tuple[np.ndarray, list[dict]]:
    """Trả (ảnh gốc, danh sách mặt với toạ độ theo ảnh gốc + embedding)."""
    img = _decode_image(data)
    with _infer_lock:
        faces, scale, small = _detect_faces(img)
        out = []
        for row in faces:
            emb = _embed(small, row)
            x, y, w, h = (float(v) / scale for v in row[:4])
            out.append({"x": x, "y": y, "w": w, "h": h, "embedding": emb})
    return img, out


def _best_match(embedding: np.ndarray, employees: list[dict]) -> tuple[dict | None, float]:
    best = None
    best_sim = -1.0
    for e in employees:
        embs = np.asarray(e.get("embeddings", []), dtype=np.float64)
        if embs.size == 0:
            continue
        norms = np.linalg.norm(embs, axis=1)
        norms[norms == 0] = 1.0
        sim = float(((embs @ embedding) / norms).max())
        if sim > best_sim:
            best_sim, best = sim, e
    if best is None or best_sim < MATCH_THRESHOLD:
        return None, best_sim
    return best, best_sim


def _confidence(sim: float) -> float:
    """cosine (0.363..1) → độ tin cậy hiển thị (0.5..1)."""
    return round(min(1.0, 0.5 + 0.5 * (sim - MATCH_THRESHOLD) / (1 - MATCH_THRESHOLD)), 4)


def _face_crop(img: np.ndarray, face: dict, scale: float, pad_black: bool) -> np.ndarray | None:
    """Crop vuông quanh khuôn mặt, cạnh = max(w,h)*scale. pad_black: bù viền đen khi tràn ảnh."""
    H, W = img.shape[:2]
    cx, cy = face["x"] + face["w"] / 2, face["y"] + face["h"] / 2
    side = int(max(face["w"], face["h"]) * scale)
    if side <= 0:
        return None
    x0, y0 = int(cx - side / 2), int(cy - side / 2)
    x1, y1 = x0 + side, y0 + side
    cx0, cy0, cx1, cy1 = max(0, x0), max(0, y0), min(W, x1), min(H, y1)
    crop = img[cy0:cy1, cx0:cx1]
    if crop.size == 0:
        return None
    if pad_black and (cx0 != x0 or cy0 != y0 or cx1 != x1 or cy1 != y1):
        crop = cv2.copyMakeBorder(
            crop, cy0 - y0, y1 - cy1, cx0 - x0, x1 - cx1, cv2.BORDER_CONSTANT, value=[0, 0, 0]
        )
    return crop


def _save_face_jpg(img: np.ndarray, face: dict, kind: str, name: str) -> bool:
    try:
        crop = _face_crop(img, face, 1.4, pad_black=False)
        if crop is None:
            return False
        ok, buf = cv2.imencode(".jpg", cv2.resize(crop, (SNAP_SIZE, SNAP_SIZE)), [cv2.IMWRITE_JPEG_QUALITY, 82])
        if not ok:
            return False
        store.blob_put(kind, name, buf.tobytes(), "image/jpeg")
        return True
    except Exception as e:
        print(f"[canh bao] Khong luu duoc anh {kind}/{name}: {e}")
        return False


def _save_snapshot(img: np.ndarray, face: dict, event_id: str) -> str | None:
    return f"/snapshots/{event_id}.jpg" if _save_face_jpg(img, face, "snapshots", f"{event_id}.jpg") else None


# ── chất lượng khung hình & chống giả mạo ─────────────────────


def _quality_issue(img: np.ndarray, face: dict, settings: dict) -> dict | None:
    """Trả {reason, message} nếu khung hình chưa đủ điều kiện để nhận diện tin cậy."""
    W = img.shape[1]
    min_ratio = float(settings["kiosk"].get("minFaceRatio", 0.14))
    if face["w"] < W * min_ratio:
        return {"reason": "small", "message": "Vui lòng lại gần camera hơn"}
    crop = _face_crop(img, face, 1.0, pad_black=False)
    if crop is None:
        return None
    gray = cv2.cvtColor(cv2.resize(crop, (128, 128)), cv2.COLOR_BGR2GRAY)
    if float(gray.mean()) < DARK_MIN_MEAN:
        return {"reason": "dark", "message": "Thiếu sáng — hãy đứng nơi đủ ánh sáng"}
    if float(cv2.Laplacian(gray, cv2.CV_64F).var()) < BLUR_MIN_VAR:
        return {"reason": "blur", "message": "Ảnh bị mờ — giữ yên một chút"}
    return None


def _softmax(x: np.ndarray) -> np.ndarray:
    e = np.exp(x - x.max())
    return e / e.sum()


def _liveness_score(img: np.ndarray, face: dict) -> dict | None:
    """
    Xác suất khuôn mặt là người thật (không phải ảnh in / màn hình).
    Kết hợp 2 model MiniFASNet: nhị phân (thật/giả) và 3 lớp (thật/in/màn hình).
    """
    if not ANTISPOOF_AVAILABLE:
        return None
    crop = _face_crop(img, face, 1.5, pad_black=True)
    if crop is None:
        return None
    rgb = cv2.cvtColor(cv2.resize(crop, (128, 128)), cv2.COLOR_BGR2RGB)
    x = rgb.transpose(2, 0, 1).astype(np.float32)[None] / 255.0
    with _infer_lock:
        p_bin = _softmax(_antispoof_bin.run(None, {"input": x})[0][0])
        p_pr = _softmax(_antispoof_pr.run(None, {"input": x})[0][0])
    live = float((p_bin[0] + p_pr[0]) / 2)
    attack = "print" if p_pr[1] > p_pr[2] else "replay"
    return {
        "score": round(live, 4),
        "bin": round(float(p_bin[0]), 4),
        "print": round(float(p_pr[1]), 4),
        "replay": round(float(p_pr[2]), 4),
        "attack": attack,
    }


def _log_alert(img: np.ndarray, face: dict, liveness: dict, emp: dict | None, confidence: float) -> None:
    """Ghi cảnh báo giả mạo (tối đa 1 lần / 10 giây) kèm ảnh để Nhân sự kiểm tra."""
    global _last_alert_ms
    now = _now_ms()
    with _alert_lock:
        if now - _last_alert_ms < 10_000:
            return
        _last_alert_ms = now
    alert_id = _new_id()
    has_img = _save_face_jpg(img, face, "alerts", f"{alert_id}.jpg")
    entry = {
        "id": alert_id,
        "time": now,
        "kind": "spoof",
        "attack": liveness["attack"],
        "liveness": liveness["score"],
        "employeeId": emp["id"] if emp else None,
        "confidence": round(confidence, 4) if emp else 0,
        "snapshot": f"/alerts/{alert_id}.jpg" if has_img else None,
    }
    with store.lock():
        alerts = [entry] + _load_alerts()
        _write_json(ALERTS_FILE, alerts[:MAX_ALERTS])


# ═══════════════════════════════════════════════════════════════
# Schemas
# ═══════════════════════════════════════════════════════════════


class SampleIn(BaseModel):
    embedding: list[float] = Field(min_length=128, max_length=128)
    thumb: str | None = None


class EmployeeIn(BaseModel):
    code: str = Field(min_length=1, max_length=30)
    name: str = Field(min_length=1, max_length=100)
    department: str = ""
    position: str = ""
    shiftId: str | None = None
    email: str = ""
    phone: str = ""
    samples: list[SampleIn] = []


class EmployeePatch(BaseModel):
    code: str | None = Field(default=None, min_length=1, max_length=30)
    name: str | None = Field(default=None, min_length=1, max_length=100)
    department: str | None = None
    position: str | None = None
    shiftId: str | None = None
    email: str | None = None
    phone: str | None = None
    active: bool | None = None


class SamplesIn(BaseModel):
    samples: list[SampleIn] = Field(min_length=1)


class ManualEventIn(BaseModel):
    employeeId: str
    time: int
    type: Literal["in", "out"]
    note: str = ""


class KioskConfirmIn(BaseModel):
    employeeId: str
    mode: Literal["auto", "in", "out"] = "auto"
    confidence: float = 0
    liveness: float | None = None
    challenge: str | None = None


class RequestIn(BaseModel):
    employeeId: str
    type: Literal["leave", "adjust", "late_excuse"]
    # leave
    fromDate: str | None = None
    toDate: str | None = None
    leaveType: Literal["annual", "sick", "unpaid", "remote", "business"] | None = None
    # adjust / late_excuse
    date: str | None = None
    checkIn: str | None = None  # "HH:MM"
    checkOut: str | None = None
    reason: str = Field(default="", max_length=500)


class DecisionIn(BaseModel):
    status: Literal["approved", "rejected"]
    note: str = ""


# ═══════════════════════════════════════════════════════════════
# Endpoints: hệ thống & cài đặt
# ═══════════════════════════════════════════════════════════════


@app.get("/api/health")
def health():
    with store.lock():
        emps = _load_employees()
        settings = _load_settings()
    return {
        "status": "ok",
        "engine": "Python · OpenCV YuNet + SFace" + (" + MiniFASNet" if ANTISPOOF_AVAILABLE else ""),
        "employees": len([e for e in emps if e.get("active", True)]),
        "threshold": MATCH_THRESHOLD,
        "antiSpoofAvailable": ANTISPOOF_AVAILABLE,
        "company": settings["company"],
        "serverTime": _now_ms(),
        "storage": "postgres" if store.USE_DB else "file",
        # admin còn mật khẩu mặc định → trang đăng nhập hiện gợi ý tài khoản demo
        "setupHint": auth.admin_uses_default_password(),
    }


@app.get("/api/settings")
def get_settings():
    with store.lock():
        return _load_settings()


@app.put("/api/settings")
def put_settings(body: dict, user: dict = Depends(auth.require("admin", "hr"))):
    with store.lock():
        cur = _load_settings()
        for k in ("company", "workDays", "holidays", "departments", "shifts", "defaultShiftId", "kiosk"):
            if k in body:
                cur[k] = body[k]
        if not cur["shifts"]:
            raise HTTPException(400, "Phải có ít nhất một ca làm việc")
        for s in cur["shifts"]:
            try:
                if _hm_to_min(s["start"]) >= _hm_to_min(s["end"]):
                    raise HTTPException(400, f"Ca '{s['name']}': giờ bắt đầu phải trước giờ kết thúc")
            except (KeyError, ValueError):
                raise HTTPException(400, "Ca làm việc thiếu giờ bắt đầu/kết thúc")
        if not any(s["id"] == cur["defaultShiftId"] for s in cur["shifts"]):
            cur["defaultShiftId"] = cur["shifts"][0]["id"]
        _write_json(SETTINGS_FILE, cur)
    _audit(user, "settings.update", "settings", {"keys": [k for k in body.keys()]})
    return cur


@app.post("/api/settings/logo")
def upload_logo(image: UploadFile = File(...), user: dict = Depends(auth.require("admin", "hr"))):
    """Tải logo đơn vị (PNG/JPG/SVG/WebP ≤ 2MB); lưu tại data/branding, trả đường dẫn /branding/..."""
    ext = {"image/png": "png", "image/jpeg": "jpg", "image/svg+xml": "svg", "image/webp": "webp"}.get(image.content_type or "")
    if not ext:
        raise HTTPException(400, "Chỉ nhận PNG, JPG, SVG hoặc WebP")
    data = image.file.read()
    if len(data) > 2 * 1024 * 1024:
        raise HTTPException(400, "Logo tối đa 2MB")
    name = f"logo-{_new_id()}.{ext}"
    store.blob_put("branding", name, data, image.content_type or store.content_type_of(name))
    with store.lock():
        cur = _load_settings()
        cur["company"]["logo"] = f"/branding/{name}"
        _write_json(SETTINGS_FILE, cur)
    for old in store.blob_names("branding"):
        if old.startswith("logo-") and old != name:
            store.blob_delete("branding", old)
    _audit(user, "settings.logo", name)
    return {"logo": f"/branding/{name}"}


# ═══════════════════════════════════════════════════════════════
# Endpoints: nhân viên
# ═══════════════════════════════════════════════════════════════


@app.get("/api/employees")
def list_employees(all: bool = Query(False, description="Gồm cả nhân viên đã nghỉ"), user: dict = Depends(auth.current_user)):
    with store.lock():
        emps = _load_employees()
    emps = _scope_employees(user, emps)
    if not all:
        emps = [e for e in emps if e.get("active", True)]
    emps.sort(key=lambda e: e["code"])
    return [_emp_public(e) for e in emps]


@app.post("/api/employees", status_code=201)
def create_employee(body: EmployeeIn, user: dict = Depends(auth.require("admin", "hr"))):
    code = body.code.strip().upper()
    name = body.name.strip()
    with store.lock():
        emps = _load_employees()
        if any(e["code"].upper() == code for e in emps):
            raise HTTPException(409, f"Mã nhân viên {code} đã tồn tại")
        settings = _load_settings()
        shift_id = body.shiftId or settings["defaultShiftId"]
        emp = {
            "id": _new_id(),
            "code": code,
            "name": name,
            "department": body.department.strip(),
            "position": body.position.strip(),
            "shiftId": shift_id,
            "email": body.email.strip(),
            "phone": body.phone.strip(),
            "active": True,
            "embeddings": [s.embedding for s in body.samples],
            "thumb": next((s.thumb for s in body.samples if s.thumb), None),
            "createdAt": _now_ms(),
            "updatedAt": _now_ms(),
        }
        emps.append(emp)
        _write_json(EMPLOYEES_FILE, emps)
    _audit(user, "employee.create", f"{code} · {name}", {"employeeId": emp["id"], "samples": len(body.samples)})
    return _emp_public(emp)


@app.get("/api/employees/next-code")
def next_employee_code(user: dict = Depends(auth.require("admin", "hr"))):
    with store.lock():
        emps = _load_employees()
    mx = 0
    for e in emps:
        digits = "".join(ch for ch in e["code"] if ch.isdigit())
        if digits:
            mx = max(mx, int(digits))
    return {"code": f"NV{mx + 1:03d}"}


@app.get("/api/employees/{eid}")
def get_employee(eid: str, month: str | None = None, user: dict = Depends(auth.current_user)):
    with store.lock():
        emps = _load_employees()
        emp = next((e for e in emps if e["id"] == eid), None)
        if not emp:
            raise HTTPException(404, "Không tìm thấy nhân viên")
        if not _can_see_employee(user, emp, emps):
            raise HTTPException(403, "Bạn không có quyền xem hồ sơ này")
        events = _load_events()
        requests = _load_requests()
        settings = _load_settings()
    now = datetime.now()
    month = month or now.strftime("%Y-%m")
    y, m = (int(v) for v in month.split("-"))
    days = calendar.monthrange(y, m)[1]
    idx = _events_by_emp_day([e for e in events if e["employeeId"] == eid])
    records = [
        _daily_record(emp, date(y, m, d), idx.get((eid, _date_str(date(y, m, d))), []), settings, requests, now)
        for d in range(1, days + 1)
    ]
    recent = [e for e in events if e["employeeId"] == eid][:30]
    my_requests = [r for r in requests if r["employeeId"] == eid]
    return {
        "employee": _emp_public(emp),
        "month": month,
        "records": records,
        "summary": _summarize(records),
        "recentEvents": recent,
        "requests": my_requests,
    }


@app.patch("/api/employees/{eid}")
def patch_employee(eid: str, body: EmployeePatch, user: dict = Depends(auth.require("admin", "hr"))):
    with store.lock():
        emps = _load_employees()
        emp = next((e for e in emps if e["id"] == eid), None)
        if not emp:
            raise HTTPException(404, "Không tìm thấy nhân viên")
        data = body.model_dump(exclude_unset=True)
        if "code" in data and data["code"]:
            code = data["code"].strip().upper()
            if any(e["code"].upper() == code and e["id"] != eid for e in emps):
                raise HTTPException(409, f"Mã nhân viên {code} đã tồn tại")
            data["code"] = code
        for k, v in data.items():
            if v is None:
                continue
            emp[k] = v.strip() if isinstance(v, str) else v
        emp["updatedAt"] = _now_ms()
        _write_json(EMPLOYEES_FILE, emps)
    _audit(user, "employee.update", f"{emp['code']} · {emp['name']}", data)
    return _emp_public(emp)


@app.post("/api/employees/{eid}/samples")
def add_samples(eid: str, body: SamplesIn, user: dict = Depends(auth.require("admin", "hr"))):
    with store.lock():
        emps = _load_employees()
        emp = next((e for e in emps if e["id"] == eid), None)
        if not emp:
            raise HTTPException(404, "Không tìm thấy nhân viên")
        emp.setdefault("embeddings", []).extend(s.embedding for s in body.samples)
        if not emp.get("thumb"):
            emp["thumb"] = next((s.thumb for s in body.samples if s.thumb), None)
        emp["updatedAt"] = _now_ms()
        _write_json(EMPLOYEES_FILE, emps)
    _audit(user, "employee.samples", f"{emp['code']} · {emp['name']}", {"added": len(body.samples), "total": len(emp["embeddings"])})
    return _emp_public(emp)


@app.delete("/api/employees/{eid}/samples")
def reset_samples(eid: str, user: dict = Depends(auth.require("admin", "hr"))):
    with store.lock():
        emps = _load_employees()
        emp = next((e for e in emps if e["id"] == eid), None)
        if not emp:
            raise HTTPException(404, "Không tìm thấy nhân viên")
        emp["embeddings"] = []
        emp["thumb"] = None
        emp["updatedAt"] = _now_ms()
        _write_json(EMPLOYEES_FILE, emps)
    _audit(user, "employee.samples.reset", f"{emp['code']} · {emp['name']}")
    return _emp_public(emp)


@app.delete("/api/employees/{eid}")
def delete_employee(eid: str, purge: bool = False, user: dict = Depends(auth.require("admin", "hr"))):
    """Xoá nhân viên. purge=true xoá luôn lịch sử chấm công & đơn từ (chỉ admin)."""
    if purge and user["role"] != "admin":
        raise HTTPException(403, "Chỉ quản trị viên được xoá kèm lịch sử chấm công")
    with store.lock():
        emps = _load_employees()
        target = next((e for e in emps if e["id"] == eid), None)
        if not target:
            raise HTTPException(404, "Không tìm thấy nhân viên")
        _write_json(EMPLOYEES_FILE, [e for e in emps if e["id"] != eid])
        purged_snaps: list[str] = []
        if purge:
            events = _load_events()
            purged_snaps = [f"{e['id']}.jpg" for e in events if e["employeeId"] == eid and e.get("snapshot")]
            _write_json(EVENTS_FILE, [e for e in events if e["employeeId"] != eid])
            _write_json(REQUESTS_FILE, [r for r in _load_requests() if r["employeeId"] != eid])
        # gỡ liên kết tài khoản
        users = auth.load_users()
        for u in users:
            if u.get("employeeId") == eid:
                u["employeeId"] = None
                if u["role"] in ("employee", "manager"):
                    u["active"] = False
        auth.save_users(users)
    for snap in purged_snaps:
        store.blob_delete("snapshots", snap)
    _audit(user, "employee.delete", f"{target['code']} · {target['name']}", {"purge": purge})
    return {"ok": True}


# ═══════════════════════════════════════════════════════════════
# Endpoints: nhận diện & kiosk chấm công
# ═══════════════════════════════════════════════════════════════


@app.post("/api/analyze")
def analyze(image: UploadFile = File(...), user: dict = Depends(auth.require("admin", "hr"))):
    """Dò mặt + trả embedding (dùng khi đăng ký mẫu khuôn mặt)."""
    _, faces = _analyze(image.file.read())
    return {
        "faces": [
            {"x": f["x"], "y": f["y"], "w": f["w"], "h": f["h"], "embedding": f["embedding"].tolist()}
            for f in faces
        ]
    }


@app.post("/api/recognize")
def recognize(image: UploadFile = File(...), user: dict = Depends(auth.require("admin", "hr"))):
    """Dò và so khớp mọi khuôn mặt trong ảnh (không ghi công)."""
    _, faces = _analyze(image.file.read())
    with store.lock():
        emps = [e for e in _load_employees() if e.get("active", True)]
    out = []
    for f in faces:
        emp, sim = _best_match(f["embedding"], emps)
        out.append(
            {
                "x": f["x"], "y": f["y"], "w": f["w"], "h": f["h"],
                "employee": _emp_brief(emp),
                "confidence": _confidence(sim) if emp else 0,
            }
        )
    return {"faces": out}


def _greeting(now: datetime, action: str) -> str:
    if action == "out":
        return "Hẹn gặp lại"
    h = now.hour
    if h < 11:
        return "Chào buổi sáng"
    if h < 14:
        return "Chào buổi trưa"
    if h < 18:
        return "Chào buổi chiều"
    return "Chào buổi tối"


def _record_attendance(
    emp: dict,
    mode: str,
    confidence: float,
    source: str,
    img: np.ndarray | None = None,
    face: dict | None = None,
    liveness: float | None = None,
    challenge: str | None = None,
) -> dict:
    """Quy tắc ghi công tại kiosk (gọi trong store.lock())."""
    settings = _load_settings()
    kiosk = settings["kiosk"]
    events = _load_events()
    now = datetime.now()
    now_ms = _now_ms()
    today = _date_str(now)

    today_events = sorted(
        (e for e in events if e["employeeId"] == emp["id"] and _date_str(_ms_to_dt(e["time"])) == today),
        key=lambda e: e["time"],
    )
    last = today_events[-1] if today_events else None

    first_in = next((e for e in today_events if e["type"] == "in"), None)
    first_out = next((e for e in today_events if e["type"] == "out"), None)
    hm = lambda e: _ms_to_dt(e["time"]).strftime("%H:%M")  # noqa: E731

    # 1. cooldown: vừa chấm xong thì không ghi lại
    if last and now_ms - last["time"] < kiosk["cooldownSec"] * 1000:
        return {
            "kind": "cooldown",
            "employee": _emp_brief(emp),
            "lastEvent": last,
            "message": f"Bạn vừa chấm {'vào' if last['type'] == 'in' else 'ra'} lúc {_ms_to_dt(last['time']).strftime('%H:%M:%S')}",
        }

    # 2. quyết định vào/ra — mỗi ngày tối đa 1 lượt VÀO và 1 lượt RA
    if mode == "in":
        if first_in:
            return {"kind": "already", "employee": _emp_brief(emp), "lastEvent": first_in,
                    "message": f"Hôm nay bạn đã chấm VÀO lúc {hm(first_in)}. Mỗi ngày chỉ ghi một lượt vào."}
        action = "in"
    elif mode == "out":
        if first_out:
            return {"kind": "already", "employee": _emp_brief(emp), "lastEvent": first_out,
                    "message": f"Hôm nay bạn đã chấm RA lúc {hm(first_out)}. Mỗi ngày chỉ ghi một lượt ra."}
        action = "out"
    else:
        if not first_in:
            action = "in"
        elif not first_out:
            action = "out"
        else:
            return {"kind": "done", "employee": _emp_brief(emp), "lastEvent": first_out,
                    "message": f"Hôm nay bạn đã chấm công đủ: vào {hm(first_in)}, ra {hm(first_out)}. Hẹn gặp lại ngày mai!"}

    # 3. khoảng cách tối thiểu giữa vào → ra
    if first_in and action == "out":
        gap_min = (now_ms - first_in["time"]) / 60000
        if gap_min < kiosk["minGapMin"]:
            return {
                "kind": "too_soon",
                "employee": _emp_brief(emp),
                "lastEvent": first_in,
                "message": f"Bạn vừa chấm vào lúc {hm(first_in)}. Chờ ít nhất {kiosk['minGapMin']} phút để chấm ra.",
            }
    warning = None if first_in or action == "in" else "Chưa có giờ vào hôm nay — hãy làm đơn bổ sung công nếu quên chấm vào"

    event = {
        "id": _new_id(),
        "employeeId": emp["id"],
        "time": now_ms,
        "type": action,
        "confidence": round(confidence, 4),
        "source": source,
        "note": "",
        "snapshot": None,
        "liveness": liveness,
        "challenge": challenge,
    }
    if img is not None and face is not None and kiosk.get("snapshot", True):
        event["snapshot"] = _save_snapshot(img, face, event["id"])
    events.insert(0, event)
    _write_json(EVENTS_FILE, events[:MAX_EVENTS])

    requests = _load_requests()
    record = _daily_record(emp, now.date(), today_events + [event], settings, requests, now)
    shift = _shift_of(settings, emp.get("shiftId"))
    return {
        "kind": "ok",
        "action": action,
        "employee": _emp_brief(emp),
        "event": event,
        "record": record,
        "shift": shift,
        "greeting": _greeting(now, action),
        "warning": warning,
    }


@app.post("/api/kiosk/recognize")
def kiosk_recognize(
    image: UploadFile = File(...),
    mode: str = Form("auto"),
    commit: str = Form("1"),
    liveness: str = Form("0"),
    challenge: str = Form(""),
):
    """
    Kiosk — chuỗi kiểm chứng cho khuôn mặt lớn nhất (người gần camera nhất):
      1. chất lượng khung hình (đủ gần, đủ sáng, không mờ)
      2. chống giả mạo thụ động (MiniFASNet): ảnh in / màn hình → từ chối + ghi cảnh báo
      3. so khớp danh tính (SFace)
      4. xác thực chủ động: kiosk phải báo đã vượt thử thách (chớp mắt / quay đầu)
      5. độ tin cậy thấp → yêu cầu xác nhận tay
      6. ghi công theo quy tắc (cooldown, vào/ra tự động)
    Trả thêm toạ độ mọi khuôn mặt để UI vẽ khung.
    """
    if mode not in ("auto", "in", "out"):
        mode = "auto"
    data = image.file.read()
    img, faces = _analyze(data)
    with store.lock():
        emps_all = _load_employees()
        settings = _load_settings()
    kiosk = settings["kiosk"]
    active = [e for e in emps_all if e.get("active", True)]

    boxes = []
    matched: list[tuple[dict, dict | None, float]] = []
    for f in faces:
        emp, sim = _best_match(f["embedding"], emps_all)
        matched.append((f, emp, sim))
        boxes.append(
            {
                "x": f["x"], "y": f["y"], "w": f["w"], "h": f["h"],
                "employee": _emp_brief(emp) if emp and emp.get("active", True) else None,
                "confidence": _confidence(sim) if emp else 0,
                "inactive": bool(emp and not emp.get("active", True)),
            }
        )

    if not faces:
        return {"faces": boxes, "result": {"kind": "none"}}

    # chỉ xử lý khuôn mặt lớn nhất — chấm công từng người một
    face, emp, sim = max(matched, key=lambda t: t[0]["w"] * t[0]["h"])
    conf = _confidence(sim) if emp else 0.0

    # 1. chất lượng
    issue = _quality_issue(img, face, settings)
    if issue:
        return {"faces": boxes, "result": {"kind": "quality", **issue}}

    # 2. chống giả mạo thụ động
    live: dict | None = None
    if kiosk.get("antiSpoof", True) and ANTISPOOF_AVAILABLE:
        live = _liveness_score(img, face)
        if live and live["score"] < float(kiosk.get("antiSpoofThreshold", 0.7)):
            _log_alert(img, face, live, emp, conf)
            return {
                "faces": boxes,
                "result": {
                    "kind": "spoof",
                    "score": live["score"],
                    "attack": live["attack"],
                    "employee": _emp_brief(emp) if emp else None,
                    "message": "Phát hiện ảnh in hoặc màn hình thay vì khuôn mặt thật. Vui lòng chấm công trực tiếp.",
                },
            }
    live_score = live["score"] if live else None

    # 3. danh tính
    if not emp:
        return {"faces": boxes, "result": {"kind": "unknown", "message": "Không nhận diện được khuôn mặt. Vui lòng liên hệ Nhân sự để đăng ký."}}
    if not emp.get("active", True):
        return {"faces": boxes, "result": {"kind": "inactive", "employee": _emp_brief(emp), "message": "Nhân viên đã nghỉ việc, không thể chấm công."}}
    if not active:
        return {"faces": boxes, "result": {"kind": "unknown"}}

    # 4. xác thực chủ động — chưa vượt thử thách thì chỉ trả về "match" để kiosk chạy thử thách
    need_live = kiosk.get("liveness", "off") != "off"
    passed = liveness == "1"
    if commit != "1" or (need_live and not passed):
        return {
            "faces": boxes,
            "result": {"kind": "match", "employee": _emp_brief(emp), "confidence": conf, "liveness": live_score, "needChallenge": need_live and not passed},
        }
    challenge_name = challenge.strip() or None if passed else None

    # 5. độ tin cậy thấp → xác nhận tay
    if conf < kiosk["confirmBelow"]:
        return {
            "faces": boxes,
            "result": {"kind": "confirm", "employee": _emp_brief(emp), "confidence": conf, "mode": mode, "liveness": live_score, "challenge": challenge_name},
        }

    # 6. ghi công (tháng đã chốt thì không ghi)
    if _is_locked(datetime.now().strftime("%Y-%m")):
        return {"faces": boxes, "result": {"kind": "locked", "employee": _emp_brief(emp), "message": "Tháng này đã chốt công, kiosk tạm khoá. Vui lòng liên hệ Nhân sự."}}
    with store.lock():
        result = _record_attendance(emp, mode, conf, "kiosk", img, face, live_score, challenge_name)
    return {"faces": boxes, "result": result}


@app.get("/api/kiosk/recent")
def kiosk_recent(limit: int = Query(8, ge=1, le=30)):
    """Danh sách 'vừa chấm công' hôm nay cho màn hình kiosk (không cần đăng nhập, dữ liệu tối thiểu)."""
    today = _date_str(datetime.now())
    with store.lock():
        events = _load_events()
        emps = {e["id"]: e for e in _load_employees()}
    out = []
    for ev in events:
        if _date_str(_ms_to_dt(ev["time"])) != today:
            break
        e = emps.get(ev["employeeId"])
        out.append({"id": ev["id"], "time": ev["time"], "type": ev["type"], "snapshot": ev.get("snapshot"), "employee": _emp_brief(e)})
        if len(out) >= limit:
            break
    return {"events": out}


@app.post("/api/kiosk/confirm")
def kiosk_confirm(body: KioskConfirmIn):
    """Người dùng xác nhận danh tính khi độ tin cậy thấp (sau khi đã qua các bước kiểm chứng)."""
    with store.lock():
        emp = next((e for e in _load_employees() if e["id"] == body.employeeId), None)
        if not emp:
            raise HTTPException(404, "Không tìm thấy nhân viên")
        if not emp.get("active", True):
            raise HTTPException(400, "Nhân viên đã nghỉ việc")
        return {"result": _record_attendance(emp, body.mode, body.confidence, "kiosk-confirm", liveness=body.liveness, challenge=body.challenge)}


# ═══════════════════════════════════════════════════════════════
# Endpoints: cảnh báo an ninh (giả mạo)
# ═══════════════════════════════════════════════════════════════


@app.get("/api/alerts")
def list_alerts(limit: int = Query(200, ge=1, le=2000), from_: str | None = Query(None, alias="from"), to: str | None = None, user: dict = Depends(auth.require("admin", "hr"))):
    with store.lock():
        alerts = _load_alerts()
        emps = {e["id"]: e for e in _load_employees()}
    if from_:
        t0 = datetime.combine(_parse_date(from_), datetime.min.time()).timestamp() * 1000
        alerts = [a for a in alerts if a["time"] >= t0]
    if to:
        t1 = datetime.combine(_parse_date(to) + timedelta(days=1), datetime.min.time()).timestamp() * 1000
        alerts = [a for a in alerts if a["time"] < t1]
    return {
        "total": len(alerts),
        "alerts": [{**a, "employee": _emp_brief(emps.get(a["employeeId"])) if a.get("employeeId") else None} for a in alerts[:limit]],
    }


@app.delete("/api/alerts")
def clear_alerts(user: dict = Depends(auth.require("admin", "hr"))):
    with store.lock():
        _write_json(ALERTS_FILE, [])
    _audit(user, "alerts.clear")
    store.blob_clear("alerts", ".jpg")
    return {"ok": True}


# ═══════════════════════════════════════════════════════════════
# Endpoints: sự kiện chấm công (nhật ký)
# ═══════════════════════════════════════════════════════════════


@app.get("/api/events")
def list_events(
    from_: str | None = Query(None, alias="from"),
    to: str | None = None,
    employeeId: str | None = None,
    type: str | None = None,
    source: str | None = None,
    limit: int = Query(500, ge=1, le=5000),
    user: dict = Depends(auth.current_user),
):
    with store.lock():
        events = _load_events()
        all_emps = _load_employees()
    emps = {e["id"]: e for e in all_emps}
    if user["role"] not in ("admin", "hr"):
        allowed = {e["id"] for e in _scope_employees(user, all_emps)}
        events = [e for e in events if e["employeeId"] in allowed]
    if from_:
        t0 = datetime.combine(_parse_date(from_), datetime.min.time()).timestamp() * 1000
        events = [e for e in events if e["time"] >= t0]
    if to:
        t1 = datetime.combine(_parse_date(to) + timedelta(days=1), datetime.min.time()).timestamp() * 1000
        events = [e for e in events if e["time"] < t1]
    if employeeId:
        events = [e for e in events if e["employeeId"] == employeeId]
    if type in ("in", "out"):
        events = [e for e in events if e["type"] == type]
    if source:
        events = [e for e in events if e["source"] == source]
    total = len(events)
    return {
        "total": total,
        "events": [{**e, "employee": _emp_brief(emps.get(e["employeeId"]))} for e in events[:limit]],
    }


@app.post("/api/events", status_code=201)
def add_manual_event(body: ManualEventIn, user: dict = Depends(auth.require("admin", "hr"))):
    _assert_unlocked(_month_of_ms(body.time))
    with store.lock():
        emp = next((e for e in _load_employees() if e["id"] == body.employeeId), None)
        if not emp:
            raise HTTPException(404, "Không tìm thấy nhân viên")
        if body.time > _now_ms() + 60000:
            raise HTTPException(400, "Không thể ghi công cho thời điểm trong tương lai")
        event = {
            "id": _new_id(),
            "employeeId": body.employeeId,
            "time": body.time,
            "type": body.type,
            "confidence": 0,
            "source": "manual",
            "note": body.note.strip(),
            "snapshot": None,
        }
        events = _load_events()
        events.insert(0, event)
        events.sort(key=lambda e: -e["time"])
        _write_json(EVENTS_FILE, events[:MAX_EVENTS])
    _audit(user, "event.manual", f"{emp['code']} · {emp['name']}", {"type": body.type, "time": body.time, "note": body.note})
    return {**event, "employee": _emp_brief(emp)}


@app.delete("/api/events/{eid}")
def delete_event(eid: str, user: dict = Depends(auth.require("admin", "hr"))):
    with store.lock():
        events = _load_events()
        target = next((e for e in events if e["id"] == eid), None)
        if not target:
            raise HTTPException(404, "Không tìm thấy sự kiện")
        _assert_unlocked(_month_of_ms(target["time"]))
        _write_json(EVENTS_FILE, [e for e in events if e["id"] != eid])
    _audit(user, "event.delete", target["employeeId"], {"type": target["type"], "time": target["time"]})
    if target.get("snapshot"):
        store.blob_delete("snapshots", f"{eid}.jpg")
    return {"ok": True}


@app.delete("/api/events")
def clear_events(user: dict = Depends(auth.require("admin"))):
    with store.lock():
        _write_json(EVENTS_FILE, [])
    _audit(user, "event.clear")
    store.blob_clear("snapshots", ".jpg")
    return {"ok": True}


# ═══════════════════════════════════════════════════════════════
# Endpoints: bảng công & tổng quan
# ═══════════════════════════════════════════════════════════════


def _summarize(records: list[dict]) -> dict:
    s = {
        "workUnits": 0.0,
        "presentDays": 0,
        "onTimeDays": 0,
        "lateCount": 0,
        "lateMinutes": 0,
        "earlyCount": 0,
        "earlyMinutes": 0,
        "missingCount": 0,
        "absentDays": 0,
        "leaveDays": 0,
        "workedMinutes": 0,
        "overtimeMinutes": 0,
        "workDaysInMonth": 0,
    }
    for r in records:
        st = r["status"]
        if st not in ("off",):
            if st != "future" or True:
                pass
        if r["holiday"] is None and st != "off":
            s["workDaysInMonth"] += 1
        s["workUnits"] += r["workUnit"]
        s["workedMinutes"] += int(r["workedMinutes"])
        s["overtimeMinutes"] += r["overtimeMinutes"]
        if st in ("on_time", "late", "early", "late_early", "working", "missing_out", "missing_in"):
            s["presentDays"] += 1
        if st == "on_time" or (st in ("late", "late_early") and r["excused"]):
            s["onTimeDays"] += 1
        if r["lateMinutes"] > 0 and not r["excused"]:
            s["lateCount"] += 1
            s["lateMinutes"] += r["lateMinutes"]
        if r["earlyMinutes"] > 0:
            s["earlyCount"] += 1
            s["earlyMinutes"] += r["earlyMinutes"]
        if st in ("missing_out", "missing_in"):
            s["missingCount"] += 1
        if st == "absent":
            s["absentDays"] += 1
        if st == "leave":
            s["leaveDays"] += 1
    s["workUnits"] = round(s["workUnits"], 1)
    return s


def _timesheet_data(month: str | None, department: str | None, all: bool, user: dict) -> dict:
    now = datetime.now()
    month = month or now.strftime("%Y-%m")
    try:
        y, m = (int(v) for v in month.split("-"))
        ndays = calendar.monthrange(y, m)[1]
    except (ValueError, IndexError):
        raise HTTPException(400, "Tháng không hợp lệ, định dạng YYYY-MM")
    with store.lock():
        emps = _load_employees()
        events = _load_events()
        requests = _load_requests()
        settings = _load_settings()
    department = _scoped_department(user, department, emps)
    emps = _scope_employees(user, emps)
    if not all:
        emps = [e for e in emps if e.get("active", True)]
    if department:
        emps = [e for e in emps if e.get("department") == department]
    emps.sort(key=lambda e: e["code"])

    t0 = datetime(y, m, 1).timestamp() * 1000
    t1 = (datetime(y, m, ndays) + timedelta(days=1)).timestamp() * 1000
    idx = _events_by_emp_day([e for e in events if t0 <= e["time"] < t1])

    days = []
    for d in range(1, ndays + 1):
        dd = date(y, m, d)
        days.append(
            {
                "date": _date_str(dd),
                "day": d,
                "weekday": dd.weekday(),
                "isWorkDay": _is_work_day(settings, dd),
                "holiday": _holiday_name(settings, dd),
                "isToday": dd == now.date(),
            }
        )
    rows = []
    for emp in emps:
        recs = [
            _daily_record(emp, date(y, m, d["day"]), idx.get((emp["id"], d["date"]), []), settings, requests, now)
            for d in days
        ]
        rows.append({"employee": _emp_public(emp), "records": recs, "summary": _summarize(recs)})
    lock = next((l for l in _load_locks() if l["month"] == month), None)
    return {"month": month, "days": days, "rows": rows, "shifts": settings["shifts"], "locked": bool(lock), "lock": lock}


@app.get("/api/timesheet")
def timesheet(month: str | None = None, department: str | None = None, all: bool = False, user: dict = Depends(auth.require("admin", "hr", "manager"))):
    return _timesheet_data(month, department, all, user)


@app.get("/api/export/timesheet.xlsx")
def export_timesheet(month: str | None = None, department: str | None = None, all: bool = False, user: dict = Depends(auth.require("admin", "hr", "manager"))):
    """Bảng công tháng dạng Excel (tiêu đề đơn vị, màu trạng thái, tổng hợp, chữ ký)."""
    ts = _timesheet_data(month, department, all, user)
    with store.lock():
        company = _load_settings()["company"]
    data = build_timesheet_xlsx(ts, company, ts["locked"], user.get("name") or user["username"])
    _audit(user, "export.timesheet", ts["month"], {"department": department, "rows": len(ts["rows"])})
    fname = f"bang-cong-{ts['month']}{'-' + department if department else ''}.xlsx"
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{fname}"},
    )


@app.get("/api/timesheet/day")
def timesheet_day(date_: str | None = Query(None, alias="date"), department: str | None = None, user: dict = Depends(auth.require("admin", "hr", "manager"))):
    now = datetime.now()
    d = _parse_date(date_) if date_ else now.date()
    with store.lock():
        all_emps = _load_employees()
        events = _load_events()
        requests = _load_requests()
        settings = _load_settings()
    department = _scoped_department(user, department, all_emps)
    emps = [e for e in _scope_employees(user, all_emps) if e.get("active", True)]
    if department:
        emps = [e for e in emps if e.get("department") == department]
    emps.sort(key=lambda e: e["code"])
    ds = _date_str(d)
    idx = _events_by_emp_day([e for e in events if _date_str(_ms_to_dt(e["time"])) == ds])
    rows = [
        {"employee": _emp_public(e), "record": _daily_record(e, d, idx.get((e["id"], ds), []), settings, requests, now)}
        for e in emps
    ]
    return {"date": ds, "isWorkDay": _is_work_day(settings, d), "holiday": _holiday_name(settings, d), "rows": rows}


@app.get("/api/dashboard")
def dashboard(user: dict = Depends(auth.require("admin", "hr", "manager"))):
    now = datetime.now()
    today = now.date()
    with store.lock():
        all_emps = _load_employees()
        events = _load_events()
        requests = _load_requests()
        settings = _load_settings()
    emps = [e for e in _scope_employees(user, all_emps) if e.get("active", True)]
    emp_map = {e["id"]: e for e in emps}
    if user["role"] == "manager":
        events = [e for e in events if e["employeeId"] in emp_map]
        requests = [r for r in requests if r["employeeId"] in emp_map]

    # 7 ngày làm việc gần nhất (gồm hôm nay)
    trend_days: list[date] = []
    d = today
    while len(trend_days) < 7 and (today - d).days < 30:
        if _is_work_day(settings, d) or d == today:
            trend_days.append(d)
        d -= timedelta(days=1)
    trend_days.reverse()
    t0 = datetime.combine(trend_days[0], datetime.min.time()).timestamp() * 1000
    idx = _events_by_emp_day([e for e in events if e["time"] >= t0])

    def day_stats(dd: date) -> dict:
        ds = _date_str(dd)
        st = {"date": ds, "weekday": dd.weekday(), "present": 0, "late": 0, "absent": 0, "leave": 0, "onTime": 0}
        for e in emps:
            r = _daily_record(e, dd, idx.get((e["id"], ds), []), settings, requests, now)
            s = r["status"]
            if s in ("on_time", "late", "early", "late_early", "working", "missing_out", "missing_in"):
                st["present"] += 1
                if r["lateMinutes"] > 0 and not r["excused"]:
                    st["late"] += 1
                else:
                    st["onTime"] += 1
            elif s == "absent":
                st["absent"] += 1
            elif s == "leave":
                st["leave"] += 1
        return st

    trend = [day_stats(dd) for dd in trend_days]

    ds = _date_str(today)
    totals = {
        "employees": len(emps), "present": 0, "onTime": 0, "late": 0, "working": 0,
        "checkedOut": 0, "absent": 0, "notYet": 0, "leave": 0, "early": 0,
    }
    by_dept: dict[str, dict] = {}
    today_rows = []
    for e in emps:
        r = _daily_record(e, today, idx.get((e["id"], ds), []), settings, requests, now)
        s = r["status"]
        dept = by_dept.setdefault(e.get("department") or "Chưa phân", {"name": e.get("department") or "Chưa phân", "total": 0, "present": 0, "late": 0, "absent": 0, "leave": 0})
        dept["total"] += 1
        if s in ("on_time", "late", "early", "late_early", "working", "missing_out", "missing_in"):
            totals["present"] += 1
            dept["present"] += 1
            if r["lateMinutes"] > 0 and not r["excused"]:
                totals["late"] += 1
                dept["late"] += 1
            else:
                totals["onTime"] += 1
            if s == "working":
                totals["working"] += 1
            elif r["checkOut"]:
                totals["checkedOut"] += 1
            if r["earlyMinutes"] > 0:
                totals["early"] += 1
        elif s == "absent":
            totals["absent"] += 1
            dept["absent"] += 1
        elif s == "leave":
            totals["leave"] += 1
            dept["leave"] += 1
        elif s == "future":
            totals["notYet"] += 1
        today_rows.append({"employee": _emp_brief(e), "record": r})

    recent = [{**ev, "employee": _emp_brief(emp_map.get(ev["employeeId"]))} for ev in events[:12]]
    pending = [r for r in requests if r["status"] == "pending"]
    day_start = datetime.combine(today, datetime.min.time()).timestamp() * 1000
    with store.lock():
        alerts_today = len([a for a in _load_alerts() if a["time"] >= day_start])
    return {
        "spoofAlertsToday": alerts_today,
        "date": ds,
        "serverTime": _now_ms(),
        "isWorkDay": _is_work_day(settings, today),
        "holiday": _holiday_name(settings, today),
        "totals": totals,
        "byDepartment": sorted(by_dept.values(), key=lambda x: -x["total"]),
        "trend": trend,
        "recent": recent,
        "today": today_rows,
        "pendingRequests": len(pending),
        "company": settings["company"],
    }


# ═══════════════════════════════════════════════════════════════
# Endpoints: đơn từ
# ═══════════════════════════════════════════════════════════════


def _request_public(r: dict, emp: dict | None) -> dict:
    return {**r, "employee": _emp_brief(emp)}


@app.get("/api/requests")
def list_requests(status: str | None = None, employeeId: str | None = None, user: dict = Depends(auth.current_user)):
    with store.lock():
        reqs = _load_requests()
        all_emps = _load_employees()
    emps = {e["id"]: e for e in all_emps}
    if user["role"] not in ("admin", "hr"):
        allowed = {e["id"] for e in _scope_employees(user, all_emps)}
        reqs = [r for r in reqs if r["employeeId"] in allowed]
    if status:
        reqs = [r for r in reqs if r["status"] == status]
    if employeeId:
        reqs = [r for r in reqs if r["employeeId"] == employeeId]
    reqs.sort(key=lambda r: (r["status"] != "pending", -r["createdAt"]))
    return [_request_public(r, emps.get(r["employeeId"])) for r in reqs]


@app.post("/api/requests", status_code=201)
def create_request(body: RequestIn, user: dict = Depends(auth.current_user)):
    if user["role"] not in ("admin", "hr") and body.employeeId != user.get("employeeId"):
        raise HTTPException(403, "Bạn chỉ có thể tạo đơn cho chính mình")
    with store.lock():
        emp = next((e for e in _load_employees() if e["id"] == body.employeeId), None)
        if not emp:
            raise HTTPException(404, "Không tìm thấy nhân viên")
        r: dict = {
            "id": _new_id(),
            "employeeId": body.employeeId,
            "type": body.type,
            "reason": body.reason.strip(),
            "status": "pending",
            "createdAt": _now_ms(),
            "decidedAt": None,
            "decisionNote": "",
            "createdBy": user["id"],
            "createdByName": user.get("name") or user["username"],
            "decidedBy": None,
            "decidedByName": None,
        }
        if body.type == "leave":
            if not body.fromDate or not body.toDate or not body.leaveType:
                raise HTTPException(400, "Đơn nghỉ cần từ ngày, đến ngày và loại nghỉ")
            if _parse_date(body.fromDate) > _parse_date(body.toDate):
                raise HTTPException(400, "Từ ngày phải trước hoặc bằng đến ngày")
            r.update(fromDate=body.fromDate, toDate=body.toDate, leaveType=body.leaveType)
        elif body.type == "adjust":
            if not body.date or not (body.checkIn or body.checkOut):
                raise HTTPException(400, "Đơn bổ sung công cần ngày và ít nhất một mốc giờ")
            _parse_date(body.date)
            for hm in (body.checkIn, body.checkOut):
                if hm:
                    try:
                        _hm_to_min(hm)
                    except ValueError:
                        raise HTTPException(400, f"Giờ không hợp lệ: {hm}")
            r.update(date=body.date, checkIn=body.checkIn, checkOut=body.checkOut)
        else:  # late_excuse
            if not body.date:
                raise HTTPException(400, "Đơn giải trình cần ngày")
            _parse_date(body.date)
            r.update(date=body.date)
        reqs = _load_requests()
        reqs.insert(0, r)
        _write_json(REQUESTS_FILE, reqs)
    _audit(user, "request.create", f"{emp['code']} · {emp['name']}", {"type": body.type, "requestId": r["id"]})
    return _request_public(r, emp)


@app.patch("/api/requests/{rid}")
def decide_request(rid: str, body: DecisionIn, user: dict = Depends(auth.require("admin", "hr", "manager"))):
    """Duyệt / từ chối. Duyệt đơn bổ sung công sẽ tạo sự kiện vào/ra thủ công."""
    with store.lock():
        reqs = _load_requests()
        r = next((x for x in reqs if x["id"] == rid), None)
        if not r:
            raise HTTPException(404, "Không tìm thấy đơn")
        if r["status"] != "pending":
            raise HTTPException(409, "Đơn này đã được xử lý")
        all_emps = _load_employees()
        emp = next((e for e in all_emps if e["id"] == r["employeeId"]), None)
        if user["role"] == "manager":
            if r["employeeId"] == user.get("employeeId"):
                raise HTTPException(403, "Không thể tự duyệt đơn của mình — chuyển Nhân sự xử lý")
            if not emp or not _can_see_employee(user, emp, all_emps):
                raise HTTPException(403, "Đơn này không thuộc phòng ban của bạn")
        if body.status == "approved":
            month = (r.get("date") or r.get("fromDate") or "")[:7]
            if month:
                _assert_unlocked(month)
        r["status"] = body.status
        r["decidedAt"] = _now_ms()
        r["decisionNote"] = body.note.strip()
        r["decidedBy"] = user["id"]
        r["decidedByName"] = user.get("name") or user["username"]
        if body.status == "approved" and r["type"] == "adjust":
            events = _load_events()
            d = _parse_date(r["date"])
            for hm, typ in ((r.get("checkIn"), "in"), (r.get("checkOut"), "out")):
                if not hm:
                    continue
                mins = _hm_to_min(hm)
                t = datetime(d.year, d.month, d.day, mins // 60, mins % 60)
                events.insert(
                    0,
                    {
                        "id": _new_id(),
                        "employeeId": r["employeeId"],
                        "time": int(t.timestamp() * 1000),
                        "type": typ,
                        "confidence": 0,
                        "source": "manual",
                        "note": f"Bổ sung công theo đơn #{r['id'][:6]}",
                        "snapshot": None,
                    },
                )
            events.sort(key=lambda e: -e["time"])
            _write_json(EVENTS_FILE, events[:MAX_EVENTS])
        _write_json(REQUESTS_FILE, reqs)
    _audit(user, "request.decide", f"{emp['code']} · {emp['name']}" if emp else r["employeeId"], {"status": body.status, "type": r["type"], "requestId": rid, "note": body.note})
    return _request_public(r, emp)


@app.delete("/api/requests/{rid}")
def delete_request(rid: str, user: dict = Depends(auth.current_user)):
    with store.lock():
        reqs = _load_requests()
        target = next((x for x in reqs if x["id"] == rid), None)
        if not target:
            raise HTTPException(404, "Không tìm thấy đơn")
        if user["role"] not in ("admin", "hr"):
            if target["employeeId"] != user.get("employeeId") or target["status"] != "pending":
                raise HTTPException(403, "Chỉ có thể rút đơn của mình khi còn chờ duyệt")
        _write_json(REQUESTS_FILE, [x for x in reqs if x["id"] != rid])
    _audit(user, "request.delete", target["employeeId"], {"type": target["type"], "status": target["status"]})
    return {"ok": True}


# ═══════════════════════════════════════════════════════════════
# Sao lưu
# ═══════════════════════════════════════════════════════════════


@app.get("/api/backup")
def backup(user: dict = Depends(auth.require("admin"))):
    _audit(user, "backup.download")
    with store.lock():
        payload = {
            "exportedAt": _now_ms(),
            "settings": _load_settings(),
            "employees": _load_employees(),
            "events": _load_events(),
            "requests": _load_requests(),
            "alerts": _load_alerts(),
        }

    # trả từng phần: bản sao lưu có thể lớn hơn giới hạn 4.5MB một phản hồi của Vercel
    def chunks():
        yield "{"
        for i, (k, v) in enumerate(payload.items()):
            yield ("," if i else "") + json.dumps(k) + ":"
            if isinstance(v, list):
                yield "["
                for j, item in enumerate(v):
                    yield ("," if j else "") + json.dumps(item, ensure_ascii=False)
                yield "]"
            else:
                yield json.dumps(v, ensure_ascii=False)
        yield "}"

    return StreamingResponse(chunks(), media_type="application/json; charset=utf-8")


# ═══════════════════════════════════════════════════════════════
# Endpoints: chốt công tháng
# ═══════════════════════════════════════════════════════════════


class LockIn(BaseModel):
    month: str = Field(pattern=r"^\d{4}-\d{2}$")
    note: str = ""


@app.get("/api/locks")
def list_locks(user: dict = Depends(auth.require("admin", "hr", "manager"))):
    return _load_locks()


@app.post("/api/locks", status_code=201)
def lock_month(body: LockIn, user: dict = Depends(auth.require("admin", "hr"))):
    """Chốt công: khoá mọi thay đổi dữ liệu của tháng (nhập tay, xoá, duyệt đơn, kiosk)."""
    if body.month > datetime.now().strftime("%Y-%m"):
        raise HTTPException(400, "Không thể chốt tháng trong tương lai")
    with store.lock():
        locks = _load_locks()
        if any(l["month"] == body.month for l in locks):
            raise HTTPException(409, "Tháng này đã được chốt")
        pending = [r for r in _load_requests() if r["status"] == "pending" and (r.get("date") or r.get("fromDate") or "")[:7] == body.month]
        if pending:
            raise HTTPException(409, f"Còn {len(pending)} đơn chờ duyệt thuộc tháng này — hãy xử lý trước khi chốt")
        entry = {"month": body.month, "lockedAt": _now_ms(), "lockedBy": user["id"], "lockedByName": user.get("name") or user["username"], "note": body.note.strip()}
        locks.append(entry)
        _write_json(LOCKS_FILE, locks)
    _audit(user, "lock.create", body.month, {"note": body.note})
    return entry


@app.delete("/api/locks/{month}")
def unlock_month(month: str, user: dict = Depends(auth.require("admin"))):
    with store.lock():
        locks = _load_locks()
        nxt = [l for l in locks if l["month"] != month]
        if len(nxt) == len(locks):
            raise HTTPException(404, "Tháng này chưa chốt")
        _write_json(LOCKS_FILE, nxt)
    _audit(user, "lock.remove", month)
    return {"ok": True}


# ═══════════════════════════════════════════════════════════════
# Endpoints: nhật ký thao tác
# ═══════════════════════════════════════════════════════════════


@app.get("/api/audit")
def list_audit(limit: int = Query(300, ge=1, le=5000), action: str | None = None, userId: str | None = None, q: str | None = None, user: dict = Depends(auth.require("admin", "hr"))):
    logs = _load_audit()
    if action:
        logs = [l for l in logs if l["action"].startswith(action)]
    if userId:
        logs = [l for l in logs if l["userId"] == userId]
    if q:
        ql = q.lower()
        logs = [l for l in logs if ql in (l.get("target") or "").lower() or ql in (l.get("username") or "").lower() or ql in (l.get("name") or "").lower()]
    return {"total": len(logs), "logs": logs[:limit]}


# ═══════════════════════════════════════════════════════════════
# Endpoints: xác thực & tài khoản
# ═══════════════════════════════════════════════════════════════


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class PasswordIn(BaseModel):
    current: str
    new: str


class UserIn(BaseModel):
    username: str = Field(min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9._-]+$")
    password: str = Field(min_length=6, max_length=128)
    name: str = Field(min_length=1, max_length=100)
    role: Literal["admin", "hr", "manager", "employee"]
    employeeId: str | None = None


class UserPatch(BaseModel):
    name: str | None = None
    role: Literal["admin", "hr", "manager", "employee"] | None = None
    employeeId: str | None = None
    active: bool | None = None
    password: str | None = Field(default=None, min_length=6, max_length=128)


def _me_payload(u: dict) -> dict:
    with store.lock():
        emps = _load_employees()
    emp = _user_employee(u, emps)
    return {"user": auth.public_user(u), "employee": _emp_brief(emp), "department": emp.get("department") if emp else None}


@app.post("/api/auth/login")
def login(body: LoginIn, request: Request, response: Response):
    u = auth.find_user(body.username)
    if not u or not auth.verify_password(body.password, u["passwordHash"]):
        _audit(None, "login.failed", body.username.strip().lower())
        raise HTTPException(401, "Tên đăng nhập hoặc mật khẩu không đúng")
    if not u.get("active", True):
        raise HTTPException(403, "Tài khoản đã bị khoá. Liên hệ quản trị viên.")
    with store.lock():
        token = auth.create_session(u["id"])
        users = auth.load_users()
        for x in users:
            if x["id"] == u["id"]:
                x["lastLoginAt"] = _now_ms()
        auth.save_users(users)
    auth.set_cookie(response, token, request)
    _audit(u, "login")
    return _me_payload(u)


@app.post("/api/auth/logout")
def logout(request: Request, response: Response):
    u = auth.user_from_request(request)
    auth.destroy_session(request.cookies.get(auth.COOKIE))
    auth.clear_cookie(response)
    if u:
        _audit(u, "logout")
    return {"ok": True}


@app.get("/api/auth/me")
def me(user: dict = Depends(auth.current_user)):
    return _me_payload(user)


@app.post("/api/auth/password")
def change_password(body: PasswordIn, user: dict = Depends(auth.current_user)):
    if not auth.verify_password(body.current, user["passwordHash"]):
        raise HTTPException(400, "Mật khẩu hiện tại không đúng")
    if err := auth.validate_password(body.new):
        raise HTTPException(400, err)
    new_hash = auth.hash_password(body.new)
    with store.lock():
        users = auth.load_users()
        for x in users:
            if x["id"] == user["id"]:
                x["passwordHash"] = new_hash
                x["mustChangePassword"] = False
        auth.save_users(users)
    _audit(user, "password.change")
    return {"ok": True}


@app.get("/api/users")
def list_users(user: dict = Depends(auth.require("admin"))):
    with store.lock():
        emps = {e["id"]: e for e in _load_employees()}
    return [{**auth.public_user(u), "employee": _emp_brief(emps.get(u.get("employeeId")))} for u in auth.load_users()]


@app.post("/api/users", status_code=201)
def create_user(body: UserIn, user: dict = Depends(auth.require("admin"))):
    if auth.find_user(body.username):
        raise HTTPException(409, "Tên đăng nhập đã tồn tại")
    if body.role in ("manager", "employee") and not body.employeeId:
        raise HTTPException(400, "Vai trò Trưởng phòng / Nhân viên phải gắn với một nhân viên")
    password_hash = auth.hash_password(body.password)
    with store.lock():
        emps = _load_employees()
        if body.employeeId and not any(e["id"] == body.employeeId for e in emps):
            raise HTTPException(404, "Không tìm thấy nhân viên để gắn tài khoản")
        users = auth.load_users()
        if auth.find_user(body.username):
            raise HTTPException(409, "Tên đăng nhập đã tồn tại")
        if body.employeeId and any(u.get("employeeId") == body.employeeId for u in users):
            raise HTTPException(409, "Nhân viên này đã có tài khoản")
        nu = {
            "id": _new_id(),
            "username": body.username.strip().lower(),
            "name": body.name.strip(),
            "passwordHash": password_hash,
            "role": body.role,
            "employeeId": body.employeeId,
            "active": True,
            "mustChangePassword": False,
            "createdAt": _now_ms(),
            "lastLoginAt": None,
        }
        users.append(nu)
        auth.save_users(users)
    _audit(user, "user.create", nu["username"], {"role": body.role, "employeeId": body.employeeId})
    return auth.public_user(nu)


@app.post("/api/users/bulk-employees", status_code=201)
def create_employee_accounts(user: dict = Depends(auth.require("admin"))):
    """Tạo tài khoản 'Nhân viên' cho mọi nhân viên đang làm chưa có tài khoản (user = mã NV, mật khẩu = 123456)."""
    with store.lock():
        emps = [e for e in _load_employees() if e.get("active", True)]
        users = auth.load_users()
        linked = {u.get("employeeId") for u in users}
        taken = {u["username"].lower() for u in users}
        created = []
        for e in emps:
            if e["id"] in linked:
                continue
            uname = e["code"].lower()
            if uname in taken:
                uname = f"{uname}-{e['id'][:4]}"
            users.append({
                "id": _new_id(), "username": uname, "name": e["name"], "passwordHash": auth.hash_password(auth.DEFAULT_PASSWORD),
                "role": "employee", "employeeId": e["id"], "active": True, "mustChangePassword": False, "createdAt": _now_ms(), "lastLoginAt": None,
            })
            taken.add(uname)
            created.append({"username": uname, "name": e["name"], "code": e["code"]})
        auth.save_users(users)
    _audit(user, "user.bulk", "", {"created": len(created)})
    return {"created": created, "defaultPassword": auth.DEFAULT_PASSWORD}


@app.patch("/api/users/{uid}")
def patch_user(uid: str, body: UserPatch, user: dict = Depends(auth.require("admin"))):
    with store.lock():
        users = auth.load_users()
        target = next((u for u in users if u["id"] == uid), None)
        if not target:
            raise HTTPException(404, "Không tìm thấy tài khoản")
        data = body.model_dump(exclude_unset=True)
        admins = [u for u in users if u["role"] == "admin" and u.get("active", True)]
        if target["role"] == "admin" and len(admins) <= 1 and (data.get("role") not in (None, "admin") or data.get("active") is False):
            raise HTTPException(400, "Phải giữ ít nhất một tài khoản quản trị đang hoạt động")
        if uid == user["id"] and data.get("active") is False:
            raise HTTPException(400, "Không thể tự khoá tài khoản của mình")
        if "password" in data and data["password"]:
            target["passwordHash"] = auth.hash_password(data.pop("password"))
            target["mustChangePassword"] = False
            auth.destroy_user_sessions(uid)
        elif "password" in data:
            data.pop("password")
        if "employeeId" in data and data["employeeId"]:
            if any(u.get("employeeId") == data["employeeId"] and u["id"] != uid for u in users):
                raise HTTPException(409, "Nhân viên này đã gắn với tài khoản khác")
        for k, v in data.items():
            if k == "name" and v is not None:
                target[k] = v.strip()
            elif k in ("role", "employeeId", "active"):
                target[k] = v
        if target["role"] in ("manager", "employee") and not target.get("employeeId"):
            raise HTTPException(400, "Vai trò Trưởng phòng / Nhân viên phải gắn với một nhân viên")
        if data.get("active") is False:
            auth.destroy_user_sessions(uid)
        auth.save_users(users)
    _audit(user, "user.update", target["username"], {k: v for k, v in data.items()})
    return auth.public_user(target)


@app.delete("/api/users/{uid}")
def delete_user(uid: str, user: dict = Depends(auth.require("admin"))):
    if uid == user["id"]:
        raise HTTPException(400, "Không thể xoá tài khoản đang đăng nhập")
    with store.lock():
        users = auth.load_users()
        target = next((u for u in users if u["id"] == uid), None)
        if not target:
            raise HTTPException(404, "Không tìm thấy tài khoản")
        if target["role"] == "admin" and len([u for u in users if u["role"] == "admin"]) <= 1:
            raise HTTPException(400, "Không thể xoá tài khoản quản trị cuối cùng")
        auth.save_users([u for u in users if u["id"] != uid])
        auth.destroy_user_sessions(uid)
    _audit(user, "user.delete", target["username"])
    return {"ok": True}
