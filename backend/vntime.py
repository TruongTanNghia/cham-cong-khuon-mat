"""
Giờ Việt Nam (UTC+7) cố định, không phụ thuộc múi giờ của máy chủ.

Máy chủ Vercel chạy theo UTC, còn code chấm công dùng giờ "địa phương" không kèm múi giờ
(datetime.now(), fromtimestamp, .timestamp()). Lớp datetime dưới đây giữ nguyên cách dùng đó
nhưng luôn hiểu giờ địa phương là giờ Việt Nam:  `from vntime import datetime`.
"""

from __future__ import annotations

import datetime as _dt

VN_TZ = _dt.timezone(_dt.timedelta(hours=7), "ICT")
_EPOCH = _dt.datetime(1970, 1, 1, tzinfo=_dt.timezone.utc)


class datetime(_dt.datetime):  # noqa: N801 - cùng tên để thay thế trực tiếp
    @classmethod
    def now(cls, tz=None):
        if tz is not None:
            return super().now(tz)
        return super().now(VN_TZ).replace(tzinfo=None)

    @classmethod
    def today(cls):
        return cls.now()

    @classmethod
    def fromtimestamp(cls, t, tz=None):
        if tz is not None:
            return super().fromtimestamp(t, tz)
        return super().fromtimestamp(t, VN_TZ).replace(tzinfo=None)

    def timestamp(self) -> float:
        if self.tzinfo is None:
            return (self.replace(tzinfo=VN_TZ) - _EPOCH).total_seconds()
        return super().timestamp()


def today() -> _dt.date:
    return datetime.now().date()
