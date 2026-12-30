"""
Xuất bảng công tháng ra Excel (.xlsx) theo mẫu doanh nghiệp:
tiêu đề đơn vị, bảng chấm công nhân viên × ngày, tổng hợp, chú giải và chữ ký.
"""

from __future__ import annotations

from vntime import datetime  # giờ Việt Nam, kể cả khi máy chủ chạy UTC
from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

STATUS_CELL = {
    "on_time": ("✓", "E3F3EA", "1F8A5B"),
    "late": ("M", "FBF0D6", "9A6400"),
    "early": ("S", "FBF0D6", "9A6400"),
    "late_early": ("MS", "FBF0D6", "9A6400"),
    "working": ("●", "E3ECFB", "2A6FD6"),
    "missing_out": ("?R", "FBE5E3", "C9403A"),
    "missing_in": ("?V", "FBE5E3", "C9403A"),
    "absent": ("V", "FBE5E3", "C9403A"),
    "leave": ("P", "E2F0EA", "0F5E4A"),
    "off": ("", "F1F2EF", "9A9A9A"),
    "future": ("", "FFFFFF", "9A9A9A"),
}
LEGEND = [
    ("✓", "Đúng giờ"), ("M", "Đi muộn"), ("S", "Về sớm"), ("MS", "Muộn & về sớm"), ("●", "Đang làm"),
    ("?R", "Thiếu giờ ra"), ("?V", "Thiếu giờ vào"), ("V", "Vắng không phép"), ("P", "Nghỉ có phép"),
]
WEEKDAY = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"]

thin = Side(style="thin", color="C9CEC6")
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)
CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)
LEFT = Alignment(horizontal="left", vertical="center", wrap_text=True)


def _fmt_hm(ms: int | None) -> str:
    return datetime.fromtimestamp(ms / 1000).strftime("%H:%M") if ms else ""


def build_timesheet_xlsx(ts: dict, company: dict, locked: bool, exported_by: str) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Bang cong"
    days = ts["days"]
    nd = len(days)
    y, m = ts["month"].split("-")

    # ── tiêu đề đơn vị ──
    fixed = ["STT", "Mã NV", "Họ và tên", "Phòng ban", "Ca"]
    sums = ["Công", "Có mặt", "Đúng giờ", "Muộn (lần)", "Muộn (phút)", "Sớm (lần)", "Thiếu giờ", "Vắng", "Phép", "Giờ làm", "Tăng ca (giờ)"]
    total_cols = len(fixed) + nd + len(sums)

    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=max(8, total_cols // 3))
    ws["A1"] = (company.get("legalName") or company.get("name") or "").upper()
    ws["A1"].font = Font(bold=True, size=13)
    info = []
    if company.get("taxCode"):
        info.append(f"MST: {company['taxCode']}")
    if company.get("address"):
        info.append(f"Địa chỉ: {company['address']}")
    if company.get("phone"):
        info.append(f"ĐT: {company['phone']}")
    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=max(8, total_cols // 3))
    ws["A2"] = " · ".join(info)
    ws["A2"].font = Font(size=9, color="555555")

    ws.merge_cells(start_row=1, start_column=max(9, total_cols // 3 + 1), end_row=1, end_column=total_cols)
    c = ws.cell(row=1, column=max(9, total_cols // 3 + 1), value=f"BẢNG CHẤM CÔNG THÁNG {int(m):02d}/{y}")
    c.font = Font(bold=True, size=16)
    c.alignment = CENTER
    ws.merge_cells(start_row=2, start_column=max(9, total_cols // 3 + 1), end_row=2, end_column=total_cols)
    c = ws.cell(
        row=2,
        column=max(9, total_cols // 3 + 1),
        value=f"{'ĐÃ CHỐT CÔNG' if locked else 'Bản tạm — chưa chốt'} · Xuất {datetime.now().strftime('%d/%m/%Y %H:%M')} bởi {exported_by}",
    )
    c.font = Font(size=9, italic=True, color="9A6400" if not locked else "1F8A5B")
    c.alignment = CENTER

    # ── header ──
    hr1, hr2 = 4, 5
    col = 1
    for h in fixed:
        ws.merge_cells(start_row=hr1, start_column=col, end_row=hr2, end_column=col)
        ws.cell(row=hr1, column=col, value=h)
        col += 1
    for d in days:
        c1 = ws.cell(row=hr1, column=col, value=d["day"])
        c2 = ws.cell(row=hr2, column=col, value=WEEKDAY[d["weekday"]])
        if not d["isWorkDay"]:
            c1.fill = c2.fill = PatternFill("solid", fgColor="E8E8E4")
        if d.get("holiday"):
            c1.font = Font(bold=True, color="C9403A")
        col += 1
    for h in sums:
        ws.merge_cells(start_row=hr1, start_column=col, end_row=hr2, end_column=col)
        ws.cell(row=hr1, column=col, value=h)
        col += 1
    for r in (hr1, hr2):
        for cc in range(1, total_cols + 1):
            cell = ws.cell(row=r, column=cc)
            cell.font = cell.font.copy(bold=True, size=9) if cell.font else Font(bold=True, size=9)
            cell.alignment = CENTER
            cell.border = BORDER
            if cc <= len(fixed) or cc > len(fixed) + nd:
                cell.fill = PatternFill("solid", fgColor="DCE7E2")

    # ── dữ liệu ──
    shifts = {s["id"]: s for s in ts.get("shifts", [])}
    row = hr2 + 1
    for i, rr in enumerate(ts["rows"], start=1):
        e, recs, s = rr["employee"], rr["records"], rr["summary"]
        vals = [i, e["code"], e["name"], e.get("department", ""), shifts.get(e.get("shiftId"), {}).get("name", "")]
        for j, v in enumerate(vals, start=1):
            c = ws.cell(row=row, column=j, value=v)
            c.alignment = CENTER if j != 3 else LEFT
            c.border = BORDER
            c.font = Font(size=9)
        col = len(fixed) + 1
        for rec in recs:
            code, bg, fg = STATUS_CELL.get(rec["status"], ("", "FFFFFF", "000000"))
            if rec["status"] == "late" and rec.get("excused"):
                code, bg, fg = "✓", "E3F3EA", "1F8A5B"
            c = ws.cell(row=row, column=col, value=code)
            c.alignment = CENTER
            c.border = BORDER
            c.font = Font(size=9, bold=True, color=fg)
            c.fill = PatternFill("solid", fgColor=bg)
            tip = []
            if rec["checkIn"]:
                tip.append(f"Vào {_fmt_hm(rec['checkIn'])}")
            if rec["checkOut"]:
                tip.append(f"Ra {_fmt_hm(rec['checkOut'])}")
            if rec["lateMinutes"]:
                tip.append(f"muộn {rec['lateMinutes']}p")
            if rec["earlyMinutes"]:
                tip.append(f"sớm {rec['earlyMinutes']}p")
            if tip:
                from openpyxl.comments import Comment

                c.comment = Comment(" · ".join(tip), "ĐIỂM MẶT")
            col += 1
        svals = [
            s["workUnits"], s["presentDays"], s["onTimeDays"], s["lateCount"], s["lateMinutes"], s["earlyCount"],
            s["missingCount"], s["absentDays"], s["leaveDays"], round(s["workedMinutes"] / 60, 1), round(s["overtimeMinutes"] / 60, 1),
        ]
        for v in svals:
            c = ws.cell(row=row, column=col, value=v)
            c.alignment = CENTER
            c.border = BORDER
            c.font = Font(size=9, bold=(col == len(fixed) + nd + 1))
            col += 1
        row += 1

    # ── tổng ──
    ws.cell(row=row, column=1, value="TỔNG").font = Font(bold=True, size=9)
    ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=len(fixed) + nd)
    for k in range(len(sums)):
        col = len(fixed) + nd + 1 + k
        letter = get_column_letter(col)
        c = ws.cell(row=row, column=col, value=f"=SUM({letter}{hr2 + 1}:{letter}{row - 1})" if ts["rows"] else 0)
        c.font = Font(bold=True, size=9)
        c.alignment = CENTER
        c.border = BORDER
        c.fill = PatternFill("solid", fgColor="DCE7E2")
    for cc in range(1, len(fixed) + nd + 1):
        ws.cell(row=row, column=cc).border = BORDER
        ws.cell(row=row, column=cc).fill = PatternFill("solid", fgColor="DCE7E2")

    # ── chú giải + chữ ký ──
    row += 2
    ws.cell(row=row, column=1, value="Chú giải:").font = Font(bold=True, size=9)
    col = 2
    for code, label in LEGEND:
        bg = next((v[1] for k, v in STATUS_CELL.items() if v[0] == code), "FFFFFF")
        c = ws.cell(row=row, column=col, value=code)
        c.fill = PatternFill("solid", fgColor=bg)
        c.alignment = CENTER
        c.border = BORDER
        c.font = Font(size=9, bold=True)
        ws.merge_cells(start_row=row, start_column=col + 1, end_row=row, end_column=col + 3)
        ws.cell(row=row, column=col + 1, value=label).font = Font(size=9)
        col += 4
    row += 2
    sig_cols = [2, len(fixed) + nd // 3, len(fixed) + (2 * nd) // 3, len(fixed) + nd + 2]
    for cc, title in zip(sig_cols, ["Người lập biểu", "Trưởng phòng Nhân sự", "Kế toán trưởng", "Giám đốc"]):
        ws.merge_cells(start_row=row, start_column=cc, end_row=row, end_column=cc + 4)
        c = ws.cell(row=row, column=cc, value=title)
        c.font = Font(bold=True, size=9)
        c.alignment = CENTER
        ws.merge_cells(start_row=row + 1, start_column=cc, end_row=row + 1, end_column=cc + 4)
        c = ws.cell(row=row + 1, column=cc, value="(Ký, ghi rõ họ tên)")
        c.font = Font(italic=True, size=8, color="777777")
        c.alignment = CENTER
    if company.get("representative"):
        ws.merge_cells(start_row=row + 5, start_column=sig_cols[-1], end_row=row + 5, end_column=sig_cols[-1] + 4)
        c = ws.cell(row=row + 5, column=sig_cols[-1], value=company["representative"].upper())
        c.font = Font(bold=True, size=9)
        c.alignment = CENTER

    # ── kích thước ──
    widths = {1: 5, 2: 9, 3: 24, 4: 20, 5: 11}
    for cidx, w in widths.items():
        ws.column_dimensions[get_column_letter(cidx)].width = w
    for d in range(nd):
        ws.column_dimensions[get_column_letter(len(fixed) + 1 + d)].width = 3.6
    for k in range(len(sums)):
        ws.column_dimensions[get_column_letter(len(fixed) + nd + 1 + k)].width = 8
    ws.freeze_panes = f"{get_column_letter(len(fixed) + 1)}{hr2 + 1}"  # địa chỉ dạng chữ: tránh lỗi khi ô là ô gộp (bảng trống)
    ws.sheet_view.zoomScale = 90
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.print_title_rows = f"{hr1}:{hr2}"

    # ── sheet chi tiết ──
    ws2 = wb.create_sheet("Chi tiet")
    head = ["Mã NV", "Họ tên", "Phòng ban", "Ngày", "Thứ", "Trạng thái", "Giờ vào", "Giờ ra", "Muộn (phút)", "Sớm (phút)", "Giờ làm (phút)", "Tăng ca (phút)", "Công", "Ghi chú"]
    for j, h in enumerate(head, start=1):
        c = ws2.cell(row=1, column=j, value=h)
        c.font = Font(bold=True, size=9)
        c.fill = PatternFill("solid", fgColor="DCE7E2")
        c.border = BORDER
        c.alignment = CENTER
    LABEL = {
        "on_time": "Đúng giờ", "late": "Đi muộn", "early": "Về sớm", "late_early": "Muộn & về sớm", "working": "Đang làm",
        "missing_out": "Thiếu giờ ra", "missing_in": "Thiếu giờ vào", "absent": "Vắng", "leave": "Nghỉ có phép", "off": "Nghỉ", "future": "",
    }
    LEAVE = {"annual": "Phép năm", "sick": "Ốm", "unpaid": "Không lương", "remote": "Từ xa", "business": "Công tác"}
    r2 = 2
    for rr in ts["rows"]:
        e = rr["employee"]
        for d, rec in zip(days, rr["records"]):
            if rec["status"] in ("off", "future"):
                continue
            note = []
            if rec.get("excused"):
                note.append("Muộn có phép")
            if rec.get("leaveType"):
                note.append(LEAVE.get(rec["leaveType"], rec["leaveType"]))
            if d.get("holiday"):
                note.append(d["holiday"])
            vals = [
                e["code"], e["name"], e.get("department", ""), datetime.strptime(rec["date"], "%Y-%m-%d").strftime("%d/%m/%Y"), WEEKDAY[d["weekday"]],
                LABEL.get(rec["status"], rec["status"]), _fmt_hm(rec["checkIn"]), _fmt_hm(rec["checkOut"]), rec["lateMinutes"], rec["earlyMinutes"],
                int(rec["workedMinutes"]), rec["overtimeMinutes"], rec["workUnit"], ", ".join(note),
            ]
            for j, v in enumerate(vals, start=1):
                c = ws2.cell(row=r2, column=j, value=v)
                c.font = Font(size=9)
                c.border = BORDER
            r2 += 1
    for j, w in enumerate([9, 24, 20, 11, 5, 14, 8, 8, 10, 10, 12, 12, 6, 24], start=1):
        ws2.column_dimensions[get_column_letter(j)].width = w
    ws2.freeze_panes = "A2"
    ws2.auto_filter.ref = f"A1:{get_column_letter(len(head))}{max(1, r2 - 1)}"

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()
