# -*- coding: utf-8 -*-
"""Ghép nội dung đề cương vào file mẫu (giữ nguyên bìa, khung viền, header/footer)."""
import re, zipfile, shutil, os, sys
from xml.sax.saxutils import escape

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "x")          # mẫu đã giải nén
OUT_DIR = os.path.join(HERE, "y")
OUT = os.path.join(HERE, "DeCuong_DoAn_ChamCongKhuonMat.docx")

# ───────────────────────── XML helpers ─────────────────────────
FONT = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman"/>'

def rpr(b=False, i=False, sz=26, color=None):
    x = FONT
    if b: x += "<w:b/><w:bCs/>"
    if i: x += "<w:i/><w:iCs/>"
    if color: x += f'<w:color w:val="{color}"/>'
    x += f'<w:sz w:val="{sz}"/><w:szCs w:val="{sz}"/>'
    return f"<w:rPr>{x}</w:rPr>"

def run(text, **k):
    return f'<w:r>{rpr(**k)}<w:t xml:space="preserve">{escape(text)}</w:t></w:r>'

def runs(text, **k):
    """**đậm** và *nghiêng* trong chuỗi."""
    text = re.sub(r"\s*\[\d+\](?:,\s*\[\d+\])*", "", text)
    out = []
    for tok in re.split(r"(\*\*[^*]+\*\*|\*[^*]+\*)", text):
        if not tok: continue
        if tok.startswith("**"): out.append(run(tok[2:-2], **{**k, "b": True}))
        elif tok.startswith("*"): out.append(run(tok[1:-1], **{**k, "i": True}))
        else: out.append(run(tok, **k))
    return "".join(out)

def para(inner, jc="both", left=0, hanging=0, first=0, before=0, after=0, line=360, keep=False, tabs=None):
    p = f'<w:spacing w:before="{before}" w:after="{after}" w:line="{line}" w:lineRule="auto"/>'
    if left or hanging or first:
        ind = f'<w:ind w:left="{left}"'
        if hanging: ind += f' w:hanging="{hanging}"'
        if first: ind += f' w:firstLine="{first}"'
        p += ind + "/>"
    if tabs:
        p += "<w:tabs>" + "".join(f'<w:tab w:val="{a}" w:pos="{b}"/>' for a, b in tabs) + "</w:tabs>"
    p += f'<w:jc w:val="{jc}"/>'
    if keep: p = "<w:keepNext/>" + p
    return f"<w:p><w:pPr>{p}</w:pPr>{inner}</w:p>"

def H(text, sz=26, jc="left", before=120, after=0, left=0):
    return para(run(text, b=True, sz=sz), jc=jc, before=before, after=after, keep=True, left=left)

def P(text, first=567, **k):
    return para(runs(text), first=first, **k)

def B(text, left=567):   # dòng "+ ..."
    return para(runs(text), left=left + 284, hanging=284)

def empty(after=0):
    return para("", after=after, line=360)

def cell(inner, w, jc="left", shade=None, vmerge=None, span=None):
    tc = f'<w:tcW w:w="{w}" w:type="dxa"/>'
    if span: tc += f'<w:gridSpan w:val="{span}"/>'
    if shade: tc += f'<w:shd w:val="clear" w:color="auto" w:fill="{shade}"/>'
    tc += '<w:vAlign w:val="center"/>'
    if not inner.startswith("<w:p"):
        inner = para(inner, jc=jc, line=360, before=40, after=40)
    return f"<w:tc><w:tcPr>{tc}</w:tcPr>{inner}</w:tc>"

def table(widths, rows, header=True, jcs=None, indent=0, keep=False):
    jcs = jcs or ["left"] * len(widths)
    b = '<w:tblBorders>' + "".join(f'<w:{s} w:val="single" w:sz="4" w:space="0" w:color="000000"/>' for s in ("top", "left", "bottom", "right", "insideH", "insideV")) + "</w:tblBorders>"
    tblpr = f'<w:tblPr><w:tblW w:w="{sum(widths)}" w:type="dxa"/><w:tblInd w:w="{indent}" w:type="dxa"/>{b}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="04A0"/></w:tblPr>'
    grid = "<w:tblGrid>" + "".join(f'<w:gridCol w:w="{w}"/>' for w in widths) + "</w:tblGrid>"
    out = []
    for ri, r in enumerate(rows):
        trpr = "<w:trPr><w:cantSplit/>" + ("<w:tblHeader/>" if header and ri == 0 else "") + "</w:trPr>"
        cells = []
        for ci, c in enumerate(r):
            if ri == 0 and header:
                cells.append(cell(para(run(c, b=True), jc="center", line=360, before=40, after=40, keep=keep), widths[ci], shade="F2F2F2"))
            else:
                cells.append(cell(para(runs(c), jc=jcs[ci], line=360, before=40, after=40, keep=keep and ri < len(rows) - 1), widths[ci]))
        out.append(f"<w:tr>{trpr}{''.join(cells)}</w:tr>")
    return f"<w:tbl>{tblpr}{grid}{''.join(out)}</w:tbl>"

TEXT_W = 11907 - 1984 - 1134   # 8789

# ───────────────────────── NỘI DUNG ─────────────────────────
TITLE_LINES = ["XÂY DỰNG HỆ THỐNG CHẤM CÔNG", "BẰNG NHẬN DIỆN KHUÔN MẶT", "CÓ CHỐNG GIẢ MẠO CHO DOANH NGHIỆP"]
STUDENT = {"sv": "Bùi Ngọc Nam", "cbhd": "ThS. Dương Hồng Giang", "khoa": "K16", "lop": "CNTT-CQ1603"}
TITLE_3 = "(Ứng dụng tại Công ty TNHH BINTSON)"

ABBR = [
    ("API", "Giao diện lập trình ứng dụng (Application Programming Interface)"),
    ("CNN", "Mạng nơ-ron tích chập (Convolutional Neural Network)"),
    ("CPU", "Bộ xử lý trung tâm (Central Processing Unit)"),
    ("CSDL", "Cơ sở dữ liệu"),
    ("FPS", "Số khung hình mỗi giây (Frames Per Second)"),
    ("GVHD", "Giảng viên hướng dẫn"),
    ("HTTP(S)", "Giao thức truyền siêu văn bản (bảo mật)"),
    ("JSON", "Định dạng dữ liệu dạng văn bản (JavaScript Object Notation)"),
    ("LFW", "Bộ dữ liệu đối sánh khuôn mặt Labeled Faces in the Wild"),
    ("NMS", "Khử trùng lặp khung phát hiện (Non-Maximum Suppression)"),
    ("NV", "Nhân viên"),
    ("ONNX", "Định dạng trao đổi mô hình học sâu (Open Neural Network Exchange)"),
    ("PAD", "Phát hiện tấn công trình diện – chống giả mạo (Presentation Attack Detection)"),
    ("REST", "Kiểu kiến trúc API trên HTTP (Representational State Transfer)"),
    ("UI", "Giao diện người dùng (User Interface)"),
    ("WASM", "Mã nhị phân chạy trong trình duyệt (WebAssembly)"),
]

FIGS = [
    ("Hình 2.1", "Quy trình nhận diện khuôn mặt bốn khâu: phát hiện, căn chỉnh, trích đặc trưng, so khớp", "9"),
    ("Hình 2.2", "Máy trạng thái hai thử thách chủ động (chớp mắt, quay đầu) và nguyên lý chống ảnh phẳng", "13"),
    ("Hình 2.3", "Chuỗi kiểm chứng một lượt chấm công tại kiosk", "15"),
    ("Hình 3.1", "Kiến trúc tổng thể của hệ thống (kiosk, web quản trị, backend, mô hình)", "18"),
    ("Hình 3.2", "Sơ đồ ca sử dụng với bốn tác nhân: quản trị, nhân sự, trưởng phòng, nhân viên", "17"),
    ("Hình 3.3", "Mô hình dữ liệu: nhân viên, sự kiện chấm công, đơn từ, tài khoản, khoá tháng, nhật ký", "19"),
    ("Hình 3.4", "Cây quyết định trạng thái ngày công", "21"),
    ("Hình 3.5", "Quy trình gửi, duyệt và áp dụng đơn từ", "24"),
    ("Hình 3.6", "Quy trình chốt công tháng", "25"),
    ("Hình 3.7", "Trình tự đăng nhập và kiểm tra quyền khi gọi API", "26"),
    ("Hình 4.2", "Kiosk chấm công toàn màn hình", "31"),
    ("Hình 4.3", "Trang tổng quan chấm công (vai trò Nhân sự)", "32"),
    ("Hình 4.5", "Bảng công tháng dạng lưới", "34"),
    ("Hình 4.10", "Cài đặt quy tắc kiosk và hai lớp kiểm chứng khuôn mặt thật", "37"),
    ("Hình 4.15", "Bảng công xuất Excel sau khi chốt công", "39"),
    ("Bảng 1.1", "Thông tin đơn vị ứng dụng (Công ty TNHH BINTSON)", "4"),
    ("Bảng 2.1", "So sánh các phương pháp phát hiện khuôn mặt", "10"),
    ("Bảng 2.2", "Tham số mặc định của chuỗi kiểm chứng", "15"),
    ("Bảng 3.1", "Yêu cầu chức năng theo tác nhân", "16"),
    ("Bảng 3.3", "Mười một trạng thái ngày công và ký hiệu trên bảng công", "22"),
    ("Bảng 3.5", "Ma trận phân quyền bốn vai trò", "26"),
    ("Bảng 3.6", "Các nhóm API chính của backend", "27"),
    ("Bảng 4.4", "Độ trễ từng khâu xử lý trên CPU", "40"),
    ("Bảng 4.5", "Độ trễ đầu-cuối qua HTTP", "40"),
    ("Bảng 4.6", "Kết quả kiểm thử chức năng và phân quyền", "41"),
]

REFS = [
    "ISO/IEC 30107-1:2023, *Information technology — Biometric presentation attack detection — Part 1: Framework*, International Organization for Standardization, Geneva, 2023.",
    "Quốc hội nước Cộng hoà xã hội chủ nghĩa Việt Nam, *Bộ luật Lao động*, Luật số 45/2019/QH14, Hà Nội, 2019.",
    "Chính phủ nước Cộng hoà xã hội chủ nghĩa Việt Nam, *Nghị định số 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân*, Hà Nội, 2023.",
    "P. Viola and M. Jones, “Rapid object detection using a boosted cascade of simple features,” in *Proc. IEEE Conf. Computer Vision and Pattern Recognition (CVPR)*, 2001, pp. 511–518.",
    "W. Wu, H. Peng and S. Yu, “YuNet: A tiny millisecond-level face detector,” *Machine Intelligence Research*, vol. 20, pp. 656–665, 2023.",
    "F. Schroff, D. Kalenichenko and J. Philbin, “FaceNet: A unified embedding for face recognition and clustering,” in *Proc. IEEE CVPR*, 2015, pp. 815–823.",
    "J. Deng, J. Guo, N. Xue and S. Zafeiriou, “ArcFace: Additive angular margin loss for deep face recognition,” in *Proc. IEEE/CVF CVPR*, 2019, pp. 4690–4699.",
    "Y. Zhong, W. Deng, J. Hu, D. Zhao, X. Li and D. Wen, “SFace: Sigmoid-constrained hypersphere loss for robust face recognition,” *IEEE Trans. Image Processing*, vol. 30, pp. 2587–2598, 2021.",
    "OpenCV, “OpenCV Zoo: Model zoo for OpenCV DNN,” 2023. [Trực tuyến]. Địa chỉ: https://github.com/opencv/opencv_zoo.",
    "Y. Zhang *et al.*, “CelebA-Spoof: Large-scale face anti-spoofing dataset with rich annotations,” in *Proc. European Conf. Computer Vision (ECCV)*, 2020, pp. 70–85.",
    "Minivision AI, “Silent-Face-Anti-Spoofing,” 2020. [Trực tuyến]. Địa chỉ: https://github.com/minivision-ai/Silent-Face-Anti-Spoofing.",
    "Google, “MediaPipe Face Landmarker task guide,” 2025. [Trực tuyến]. Địa chỉ: https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker.",
    "S. Ramírez, “FastAPI documentation,” 2026. [Trực tuyến]. Địa chỉ: https://fastapi.tiangolo.com.",
    "Vercel, “Next.js documentation,” 2026. [Trực tuyến]. Địa chỉ: https://nextjs.org/docs.",
]

def body_xml():
    x = []
    x.append(H("BỐ CỤC CỦA KHÓA LUẬN", sz=28, before=0, after=120))
    x.append(H("1. Lời cam đoan", before=60))
    x.append(P("Sinh viên cam đoan đồ án “Xây dựng hệ thống chấm công bằng nhận diện khuôn mặt có chống giả mạo cho doanh nghiệp” là công trình do bản thân thực hiện dưới sự hướng dẫn của giảng viên hướng dẫn. Phần lõi nhận diện khuôn mặt được kế thừa từ bài tập lớn học phần Thị giác máy tính của chính sinh viên; các mô hình học sâu được sử dụng (YuNet, SFace, MiniFASNet, MediaPipe Face Landmarker) là mô hình đã công bố và được ghi rõ nguồn gốc. Số liệu thực nghiệm trong khóa luận là số liệu đo thực tế, không sao chép từ công trình khác."))
    x.append(H("2. Mục lục"))
    x.append(P("Mục lục được tạo tự động từ các đề mục của khóa luận: Lời cam đoan; Danh mục từ viết tắt; Danh mục sơ đồ, bảng biểu; Phần mở đầu; Chương 1 đến Chương 4; Kết luận; Phụ lục."))
    x.append(H("3. Danh mục các từ viết tắt", after=60))
    w = [900, 1700, TEXT_W - 2600]
    rows = [("STT", "Từ viết tắt", "Nghĩa đầy đủ Tiếng Việt")] + [(str(i + 1), a, b) for i, (a, b) in enumerate(ABBR)]
    x.append(table(w, rows, jcs=["center", "center", "left"]))
    x.append(empty())
    x.append(H("4. Danh mục các sơ đồ, Bảng biểu", after=60))
    w = [700, 1500, TEXT_W - 700 - 1500 - 1100, 1100]
    rows = [("STT", "Tên sơ đồ, Bảng biểu", "Nội dung", "Số trang")] + [(str(i + 1), a, b, c) for i, (a, b, c) in enumerate(FIGS)]
    x.append(table(w, rows, jcs=["center", "center", "left", "center"]))
    x.append(para(runs("*(Số trang là số trang dự kiến theo bản thảo khóa luận; danh mục đầy đủ gồm 25 hình và 21 bảng sẽ được tạo tự động trong khóa luận.)*"), jc="left", before=60, line=360))

    # ── PHẦN MỞ ĐẦU ──
    x.append(H("PHẦN MỞ ĐẦU", sz=28, before=240, after=120))
    x.append(H("1. Tìm hiểu tổng quan chung về hệ thống chấm công bằng nhận diện khuôn mặt có chống giả mạo"))
    x.append(P("Chấm công là nghiệp vụ lặp lại hằng ngày của mọi doanh nghiệp và là đầu vào trực tiếp cho việc tính lương, đánh giá kỷ luật lao động. Các hình thức chấm công truyền thống (ký sổ, thẻ từ, vân tay) đều có điểm yếu: ký sổ dễ sai lệch, thẻ từ có thể đưa người khác quẹt hộ, vân tay gặp khó khi tay ướt hoặc trong điều kiện vệ sinh dịch tễ. Chấm công bằng khuôn mặt khắc phục được phần lớn các nhược điểm đó vì khuôn mặt không thể cho mượn và không cần chạm vào thiết bị. Tuy nhiên, một hệ thống nhận diện khuôn mặt đơn thuần lại mở ra kiểu gian lận mới: giơ ảnh in hoặc ảnh trên màn hình điện thoại trước camera để chấm hộ. Vì vậy, một hệ thống chấm công khuôn mặt dùng được trong thực tế phải giải quyết đồng thời ba bài toán: định danh tập mở (nhận ra nhân viên và từ chối người lạ), phát hiện tấn công trình diện (PAD) theo chuẩn ISO/IEC 30107 [1], và mô hình hoá quy tắc tính công của doanh nghiệp (ca làm việc, đi muộn, về sớm, nghỉ phép, chốt công)."))
    x.append(P("Về công nghệ, các bộ phát hiện khuôn mặt tinh gọn như YuNet [5] và các mô hình trích đặc trưng học trên siêu cầu như ArcFace [7], SFace [8] cho phép nhận diện thời gian thực trên CPU văn phòng mà không cần GPU. Chống giả mạo có hai hướng bổ trợ nhau: hướng thụ động phân loại thật/giả từ một khung hình bằng mô hình học sâu (MiniFASNet huấn luyện trên CelebA-Spoof [10], [11]) và hướng chủ động yêu cầu người dùng thực hiện thử thách (chớp mắt, quay đầu) được kiểm tra bằng điểm mốc khuôn mặt của MediaPipe [12]. Đồ án kết hợp cả hai hướng thành chuỗi kiểm chứng có thể cấu hình tại kiosk và xây dựng toàn bộ phần nghiệp vụ nhân sự xung quanh lõi nhận diện đó."))
    x.append(H("1.1. Đối tượng nghiên cứu:", before=60))
    x.append(B("+ **Đối tượng nghiên cứu chính:** bài toán nhận diện khuôn mặt tập mở (phát hiện, căn chỉnh, trích đặc trưng, so khớp) và bài toán chống giả mạo khuôn mặt bằng ảnh in, ảnh và video trên màn hình, áp dụng cho chấm công thời gian thực trên phần cứng phổ thông."))
    x.append(B("+ **Đối tượng nghiên cứu phụ:** quy tắc tính công của doanh nghiệp (ca làm việc, ngày lễ, mười một trạng thái ngày công, đơn từ, chốt công tháng), mô hình phân quyền bốn vai trò, nhật ký thao tác và các quy định pháp lý liên quan (Bộ luật Lao động 2019 [2], Nghị định 13/2023/NĐ-CP về dữ liệu cá nhân [3])."))
    x.append(B("+ **Đối tượng nghề nghiệp:** bộ phận hành chính – nhân sự, kế toán tiền lương, trưởng các phòng ban và nhân viên của doanh nghiệp nhỏ và vừa; cụ thể là Công ty TNHH BINTSON (lĩnh vực quảng cáo, Hà Nội)."))
    x.append(B("+ **Đối tượng phân tích:** quy trình chấm công hiện hành của doanh nghiệp (bảng chấm công giấy, báo nghỉ qua nhóm chat), các kiểu gian lận chấm hộ, yêu cầu chức năng và phi chức năng của hệ thống, độ trễ và độ chính xác của các mô hình YuNet, SFace, MiniFASNet, MediaPipe Face Landmarker trên CPU."))
    x.append(H("1.2. Phạm vi nghiên cứu:", before=60))
    x.append(B("+ **Phạm vi nội dung:** nghiên cứu, lựa chọn và kết hợp các mô hình nhận diện, chống giả mạo đã công bố (không huấn luyện mô hình mới); phân tích, thiết kế và cài đặt hệ thống chấm công hoàn chỉnh gồm kiosk chấm công, trang quản trị web, backend API, cổng tự phục vụ cho nhân viên, xuất bảng công Excel; kiểm thử chức năng, phân quyền và đo hiệu năng."))
    x.append(B("+ **Phạm vi không gian:** triển khai thử nghiệm tại Công ty TNHH BINTSON, số 103B ngõ 281 đường Trương Định, quận Hoàng Mai, Hà Nội; một đến vài điểm chấm công dùng webcam phổ thông và máy tính văn phòng không có GPU; dữ liệu lưu trữ nội bộ, có thể truy cập từ xa qua đường hầm HTTPS."))
    x.append(B("+ **Phạm vi thời gian:** đồ án thực hiện trong học kỳ I năm học 2026–2027 (từ tháng 9/2026 đến tháng 12/2026); dữ liệu chấm công thử nghiệm được thu thập trong tháng 10 và tháng 11 năm 2026."))
    x.append(B("+ **Phạm vi đối tượng nghiên cứu:** doanh nghiệp quy mô vài chục nhân viên, làm việc theo giờ hành chính hoặc theo ca cố định; khuôn mặt chụp từ camera 2D trong điều kiện ánh sáng văn phòng; các hình thức giả mạo phổ biến gồm ảnh in, ảnh và video phát lại trên màn hình điện thoại, máy tính bảng (không xét mặt nạ 3D)."))

    x.append(H("2. Lý do chọn đề tài", before=120))
    x.append(P("Qua khảo sát tại Công ty TNHH BINTSON, quy trình chấm công hiện hành dựa trên bảng chấm công giấy do từng trưởng phòng ghi nhận rồi tổng hợp cuối tháng, kết hợp với tin nhắn báo nghỉ, báo muộn qua nhóm chat. Cách làm này bộc lộ nhiều vấn đề: số liệu không có bằng chứng khách quan về giờ vào, giờ ra nên hay tranh cãi khi tính đi muộn, tăng ca; nhân viên quên báo nghỉ hoặc trưởng phòng quên ghi, cuối tháng phải truy hồi; việc tổng hợp thủ công mất một đến hai ngày làm việc của kế toán mỗi kỳ lương; bảng công bị sửa đi sửa lại vì không có mốc “chốt”; và không có nhật ký ai sửa số liệu, sửa lúc nào nên khó truy trách nhiệm."))
    x.append(P("Các máy chấm công khuôn mặt thương mại (ZKTeco, Hikvision, các giải pháp SaaS trong nước) giải quyết được phần ghi nhận nhưng đòi hỏi phần cứng chuyên dụng, phí theo người dùng và thường đồng bộ dữ liệu khuôn mặt lên máy chủ bên thứ ba, điều không phù hợp với yêu cầu bảo vệ dữ liệu sinh trắc học theo Nghị định 13/2023/NĐ-CP. Các thư viện mã nguồn mở (dlib, InsightFace) cung cấp lõi nhận diện tốt nhưng không có nghiệp vụ chấm công và không có chống giả mạo."))
    x.append(P("Bên cạnh đó, trong bài tập lớn học phần Thị giác máy tính, sinh viên đã xây dựng được hệ thống điểm danh thời gian thực bằng YuNet và SFace nhưng chưa có chống giả mạo và chưa có bất kỳ nghiệp vụ tính công nào. Đồ án tốt nghiệp này là bước tiếp nối tự nhiên: đưa sản phẩm từ mức “nhận ra ai đang đứng trước camera” lên mức “dùng được thật trong một doanh nghiệp”, với chống giả mạo nhiều lớp, quy tắc tính công theo ca, đơn từ, chốt công, phân quyền và báo cáo. Đề tài vừa có giá trị thực tiễn (doanh nghiệp dùng ngay với chi phí một webcam và một máy tính văn phòng), vừa có giá trị học thuật (kết hợp chống giả mạo thụ động và xác thực chủ động, đo đạc độ trễ thực trên CPU, chuyển quy tắc nghiệp vụ thành thuật toán kiểm thử được)."))

    x.append(H("3. Mục tiêu của đề tài", before=120))
    x.append(H("3.1. Mục tiêu chung", before=60))
    x.append(P("Xây dựng một hệ thống chấm công bằng nhận diện khuôn mặt hoàn chỉnh, có chống giả mạo, triển khai được cho doanh nghiệp nhỏ và vừa trên phần cứng phổ thông, dữ liệu lưu trữ nội bộ, đáp ứng đầy đủ luồng nghiệp vụ nhân sự từ ghi nhận giờ vào – ra đến bảng công tháng, đơn từ, chốt công và xuất báo cáo; ứng dụng thử nghiệm tại Công ty TNHH BINTSON."))
    x.append(H("3.2. Mục tiêu cụ thể:", before=60))
    goals = [
        "Khảo sát nghiệp vụ chấm công tại doanh nghiệp, các hình thức gian lận và các quy định pháp lý liên quan; từ đó xác định yêu cầu chức năng, phi chức năng của hệ thống.",
        "Nghiên cứu, lựa chọn và đánh giá các mô hình phát hiện khuôn mặt (YuNet), trích đặc trưng (SFace), chống giả mạo thụ động (MiniFASNet) và điểm mốc khuôn mặt (MediaPipe Face Landmarker); xây dựng quy trình nhận diện tập mở với ngưỡng từ chối người lạ.",
        "Thiết kế chuỗi kiểm chứng tại kiosk gồm kiểm tra chất lượng khung hình, chống giả mạo thụ động phía máy chủ, thử thách chủ động (chớp mắt, quay đầu) phía trình duyệt và so khớp danh tính; tổng độ trễ xử lý mỗi khung hình dưới 50 ms trên CPU, không cần GPU.",
        "Phân tích, thiết kế hệ thống theo hướng tách bạch giao diện – nghiệp vụ – thuật toán: ca sử dụng, kiến trúc, mô hình dữ liệu, API REST, bốn vai trò (quản trị, nhân sự, trưởng phòng, nhân viên) và nhật ký hệ thống.",
        "Cài đặt mô-đun tính bảng công tự động từ sự kiện chấm công, ca làm việc, lịch nghỉ lễ và đơn từ đã duyệt với mười một trạng thái ngày công; luồng đơn từ (nghỉ phép, bổ sung công, giải trình đi muộn) duyệt theo cấp; chốt công tháng và xuất Excel đúng mẫu doanh nghiệp.",
        "Xây dựng giao diện web quản trị (tổng quan, nhân viên, bảng công, nhật ký chấm công, đơn từ, cài đặt), kiosk chấm công toàn màn hình và cổng tự phục vụ cho nhân viên bằng Next.js; backend bằng FastAPI, OpenCV và onnxruntime.",
        "Kiểm thử tự động các kịch bản chức năng và phân quyền, đo độ trễ từng khâu và độ trễ đầu-cuối, triển khai thử nghiệm thực tế và đánh giá, đề xuất hướng cải tiến.",
    ]
    for i, g in enumerate(goals):
        x.append(para(runs(f"({i + 1}) {g}"), left=851, hanging=284))

    x.append(H("4. Kết quả dự kiến:", before=120, after=60))
    w = [700, 3300, TEXT_W - 4000]
    rows = [
        ("Stt", "Diễn giải", "Kết quả đạt được"),
        ("1", "Đánh giá và đề xuất giải pháp cải tiến", "Nêu rõ trong bài khóa luận: đánh giá quy trình chấm công hiện hành, so sánh với hệ thống điểm danh ở bài tập lớn trước, đề xuất hướng phát triển."),
        ("2", "Kết quả tính toán và mô phỏng", "Bảng độ trễ từng khâu xử lý trên CPU và độ trễ đầu-cuối qua HTTP; kết quả kiểm thử tự động các kịch bản nghiệp vụ, phân quyền; bảng công tháng tính tự động trên dữ liệu thử nghiệm."),
        ("3", "Sản phẩm demo chạy thực tế", "Có. Hệ thống web gồm kiosk chấm công với hai lớp chống giả mạo, trang quản trị bốn vai trò, cổng tự phục vụ nhân viên, xuất bảng công Excel; chạy trên máy tính văn phòng không có GPU."),
        ("4", "Bài báo khoa học được công bố", "Không"),
    ]
    x.append(table(w, rows, jcs=["center", "left", "left"], keep=True))

    x.append(H("5. Kết cấu khóa luận:", before=160))
    x.append(P("Ngoài phần mở đầu, kết luận và phụ lục, khóa luận gồm bốn chương:", first=0))
    CH = [
        ("Chương 1: Giới thiệu", None, [
            ("1.1. Đặt vấn đề", "ba bài toán của chấm công khuôn mặt: định danh tập mở, phát hiện tấn công trình diện và mô hình hoá quy tắc tính công; ràng buộc thời gian thực trên CPU."),
            ("1.2. Khảo sát nghiệp vụ chấm công tại doanh nghiệp", "thông tin Công ty TNHH BINTSON, quy trình chấm công hiện hành, các vấn đề tồn tại, quy định pháp lý liên quan."),
            ("1.3. Các nghiên cứu và sản phẩm liên quan", "nhận diện khuôn mặt, chống giả mạo khuôn mặt, các sản phẩm chấm công thương mại và mã nguồn mở."),
            ("1.4. Mục tiêu và yêu cầu của hệ thống", "các yêu cầu cụ thể hệ thống phải đạt."),
            ("1.5. Bố cục báo cáo", ""),
        ]),
        ("Chương 2: Phương pháp nhận diện khuôn mặt và chống giả mạo", "Chương này trình bày cơ sở lý thuyết và các mô hình được lựa chọn cho lõi nhận diện của hệ thống, cách kết hợp chúng thành chuỗi kiểm chứng chạy thời gian thực trên CPU.", [
            ("2.1. Quy trình nhận diện khuôn mặt", "bốn khâu phát hiện – căn chỉnh – trích đặc trưng – so khớp; luồng dữ liệu từ khung hình webcam tại kiosk đến quyết định danh tính; lý do chọn hướng dùng mô hình đã công bố thay vì huấn luyện mới."),
            ("2.2. Phát hiện khuôn mặt với YuNet", "kiến trúc mạng tinh gọn, đầu ra gồm khung bao, điểm tin cậy và năm điểm mốc; khử trùng lặp NMS; so sánh với Haar cascade, MTCNN, RetinaFace về độ chính xác và độ trễ; lựa chọn độ phân giải đầu vào và quy tắc chỉ xử lý khuôn mặt lớn nhất."),
            ("2.3. Căn chỉnh và trích xuất đặc trưng với SFace", "phép biến đổi affine theo năm điểm mốc đưa khuôn mặt về ảnh chuẩn 112×112; vector đặc trưng 128 chiều đã chuẩn hoá; hàm mất mát sigmoid trên siêu cầu và ý nghĩa đối với dữ liệu nhiễu; quy trình đăng ký nhiều mẫu cho mỗi nhân viên."),
            ("2.4. So khớp tập mở và ngưỡng quyết định", "độ tương tự cosin giữa vector truy vấn và tập mẫu; lấy điểm khớp cao nhất theo từng nhân viên; ba vùng quyết định chấp nhận – xác nhận bằng tay – từ chối; cách chọn ngưỡng cân bằng tỉ lệ nhận nhầm và tỉ lệ từ chối nhầm; chi phí so khớp theo số nhân viên."),
            ("2.5. Chống giả mạo thụ động bằng MiniFASNet", "các dấu hiệu của ảnh in và màn hình (hoa văn moiré, mất chi tiết, phản xạ bề mặt phẳng, sai lệch màu); kiến trúc MiniFASNet huấn luyện trên CelebA-Spoof; hai mô hình với tỉ lệ cắt khác nhau chạy bằng onnxruntime; hợp nhất xác suất và ngưỡng mặt thật; lưu cảnh báo an ninh kèm ảnh khi phát hiện giả mạo."),
            ("2.6. Xác thực chủ động bằng MediaPipe Face Landmarker", "mô hình 478 điểm mốc chạy bằng WebAssembly ngay trong trình duyệt; tỉ số khép mắt (EAR) để phát hiện chớp mắt; góc quay đầu (yaw) tính từ điểm mốc; máy trạng thái hai thử thách chớp mắt – quay đầu với thời gian chờ; nguyên lý loại bỏ ảnh phẳng và video phát lại thông thường."),
            ("2.7. Kiểm tra chất lượng khung hình", "kích thước khuôn mặt tối thiểu, độ sáng trung bình, độ nét bằng phương sai Laplacian, góc nghiêng cho phép; loại bỏ khung hình xấu trước khi tốn chi phí nhận diện; thông báo hướng dẫn người dùng tại kiosk."),
            ("2.8. Chuỗi kiểm chứng tại kiosk", "thứ tự các bước kiểm tra chất lượng – chống giả mạo thụ động – thử thách chủ động – so khớp danh tính – quy tắc ghi công; bảng tham số cấu hình (ngưỡng khớp, ngưỡng mặt thật, thời gian đệm, số khung hình mỗi giây); xử lý từng trường hợp thất bại; ước lượng độ trễ tổng của một lượt chấm công."),
        ]),
        ("Chương 3: Phân tích và thiết kế hệ thống chấm công", "Chương này chuyển kết quả khảo sát nghiệp vụ ở chương 1 và lõi nhận diện ở chương 2 thành thiết kế hoàn chỉnh của hệ thống.", [
            ("3.1. Yêu cầu hệ thống", "các tác nhân (quản trị viên, nhân sự, trưởng phòng, nhân viên, kiosk); bảng yêu cầu chức năng theo tác nhân; yêu cầu phi chức năng về độ trễ, bảo mật, dữ liệu lưu nội bộ, dễ triển khai; sơ đồ ca sử dụng tổng thể."),
            ("3.2. Kiến trúc tổng thể", "ba thành phần kiosk và web quản trị (Next.js) – backend API (FastAPI) – lớp mô hình (OpenCV, onnxruntime); giao tiếp HTTP/JSON; backend phục vụ cả giao diện và API trên một địa chỉ; phương án truy cập từ xa qua đường hầm HTTPS."),
            ("3.3. Thiết kế dữ liệu", "các thực thể nhân viên, mẫu khuôn mặt, sự kiện chấm công, ca làm việc, ngày lễ, đơn từ, tài khoản, khoá tháng, nhật ký hệ thống, cảnh báo giả mạo; thuộc tính và quan hệ giữa các thực thể; cách tổ chức lưu trữ và sao lưu."),
            ("3.4. Quy tắc tính bảng công", "suy ra trạng thái ngày công từ sự kiện vào – ra, ca làm việc, ngày nghỉ, ngày lễ và đơn đã duyệt; mười một trạng thái ngày công và ký hiệu trên bảng công; cây quyết định; công thức tổng hợp số công, số phút đi muộn, về sớm, tăng ca, ngày phép, ngày vắng."),
            ("3.5. Quy tắc ghi công tại kiosk", "mỗi ngày đúng một lượt vào và một lượt ra; thời gian đệm chống bấm lặp; xác nhận danh tính bằng tay khi độ khớp ở vùng nghi ngờ; lưu ảnh và các chỉ số kiểm chứng của từng lượt để truy vết."),
            ("3.6. Luồng đơn từ", "ba loại đơn nghỉ phép (năm loại nghỉ), bổ sung công, giải trình đi muộn; vòng đời đơn (chờ duyệt, đã duyệt, từ chối, thu hồi); quyền duyệt của trưởng phòng và nhân sự; cách áp dụng đơn vào bảng công và sự kiện thủ công sinh ra từ đơn bổ sung công."),
            ("3.7. Chốt công tháng và xuất báo cáo", "điều kiện chốt (không còn đơn chờ duyệt), khoá sửa sau khi chốt, quyền mở khoá của quản trị viên; mẫu bảng công Excel của doanh nghiệp với thông tin pháp lý, phần chữ ký và chú giải ký hiệu."),
            ("3.8. Xác thực, phân quyền và nhật ký hệ thống", "đăng nhập bằng tài khoản – mật khẩu, băm mật khẩu PBKDF2, phiên làm việc, bắt buộc đổi mật khẩu lần đầu; ma trận phân quyền bốn vai trò với phạm vi toàn công ty, phòng ban, bản thân; nhật ký ghi mọi thao tác quan trọng."),
            ("3.9. Thiết kế API", "các nhóm REST: xác thực, nhân viên và mẫu khuôn mặt, chấm công tại kiosk, bảng công, đơn từ, chốt công, cài đặt, nhật ký; định dạng yêu cầu – phản hồi JSON; mã lỗi và thông báo."),
            ("3.10. Thiết kế giao diện", "danh sách màn hình quản trị (tổng quan, nhân viên, bảng công, nhật ký chấm công, đơn từ, cài đặt, nhật ký hệ thống), kiosk toàn màn hình, cổng tự phục vụ của nhân viên; nguyên tắc bố cục, màu sắc và luồng thao tác."),
        ]),
        ("Chương 4: Cài đặt và thực nghiệm", None, [
            ("4.1. Môi trường thực nghiệm", "phần cứng, phần mềm, thư viện."),
            ("4.2. Cài đặt và triển khai", "cấu trúc mã nguồn, cách chạy, triển khai thử nghiệm tại doanh nghiệp."),
            ("4.3. Giao diện các màn hình", "kết quả cài đặt từng màn hình."),
            ("4.4. Dữ liệu thử nghiệm", "các tình huống được cài vào dữ liệu hai tháng."),
            ("4.5. Kết quả hiệu năng", "độ trễ từng khâu trên CPU và độ trễ đầu-cuối qua HTTP."),
            ("4.6. Kiểm thử chức năng và phân quyền", "các kịch bản kiểm thử tự động và kết quả."),
            ("4.7. Đánh giá nhận diện và chống giả mạo", "thử nghiệm với ảnh in, ảnh và video trên màn hình."),
            ("4.8. Nhận xét chung", "so sánh với hệ thống điểm danh trước và với sản phẩm thương mại."),
        ]),
    ]
    for title, intro, subs in CH:
        x.append(para(run(title, b=True), left=567, before=80, keep=True))
        if intro:
            x.append(para(runs(intro), left=567, first=567))
        for st, d in subs:
            txt = f"**{st}:** {d}" if d else f"**{st}.**"
            x.append(para(runs(txt), left=1134, hanging=0))
    x.append(H("KẾT LUẬN", sz=28, before=200, after=60))
    x.append(P("Phần kết luận tổng kết các kết quả đạt được so với mục tiêu đề ra: hệ thống chấm công khuôn mặt hoàn chỉnh với hai lớp chống giả mạo chạy thời gian thực trên CPU; mô-đun tính công, đơn từ, chốt công và phân quyền bám sát nghiệp vụ doanh nghiệp; số liệu độ trễ và kết quả kiểm thử thực tế. Đồng thời nêu các hạn chế (chưa xử lý mặt nạ 3D, chưa thử nghiệm quy mô hàng trăm nhân viên, lưu trữ dạng tệp) và hướng phát triển: chuyển sang cơ sở dữ liệu quan hệ, hỗ trợ nhiều điểm chấm công đồng thời, tích hợp phần mềm tính lương, bổ sung chống giả mạo bằng camera độ sâu."))

    x.append(empty(after=60))
    # chữ ký
    w2 = [TEXT_W // 2, TEXT_W - TEXT_W // 2]
    right = (para(runs("*Hà Nội, ngày …… tháng …… năm 2026*"), jc="center", line=360)
             + para(run("Giảng viên hướng dẫn", b=True), jc="center", line=360, before=60)
             + para(runs("*(Ký và ghi rõ họ tên)*"), jc="center", line=360))
    left = (para("", jc="center", line=360) + para(run("Sinh viên thực hiện", b=True), jc="center", line=360, before=60)
            + para(runs("*(Ký và ghi rõ họ tên)*"), jc="center", line=360))
    b = '<w:tblBorders>' + "".join(f'<w:{s} w:val="nil"/>' for s in ("top", "left", "bottom", "right", "insideH", "insideV")) + "</w:tblBorders>"
    x.append(f'<w:tbl><w:tblPr><w:tblW w:w="{TEXT_W}" w:type="dxa"/>{b}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="{w2[0]}"/><w:gridCol w:w="{w2[1]}"/></w:tblGrid><w:tr>{cell(left, w2[0])}{cell(right, w2[1])}</w:tr></w:tbl>')
    x.append(para("", line=360))
    return "".join(x)

# ───────────────────────── GHÉP VÀO MẪU ─────────────────────────
def cover_fix(parts):
    """parts: danh sách đoạn (đã split) của trang bìa."""
    # đoạn 11: dòng chấm → tên đồ án; bỏ 2 đoạn trống 12, 13
    t = lambda s, sz=28: para(run(s, b=True, sz=sz), jc="center", line=360)
    parts[11] = "".join(t(l) for l in TITLE_LINES) + para(run(TITLE_3, b=True, i=True, sz=28), jc="center", line=360, after=120)
    parts[12] = ""
    parts[13] = ""
    fills = {14: STUDENT["sv"], 15: STUDENT["cbhd"], 16: STUDENT["khoa"], 17: STUDENT["lop"]}
    for i, v in fills.items():
        parts[i] = parts[i].replace("</w:p>", run(v, b=True, sz=28) + "</w:p>")
    # bớt đoạn trống để "Năm 2026" không rớt trang
    parts[22] = ""
    parts[23] = ""
    return parts

def main():
    doc = open(os.path.join(SRC, "word", "document.xml"), encoding="utf-8").read()
    head = doc[: doc.find("<w:body>") + 8]
    tail_i = doc.rfind("</w:body>")
    body = doc[doc.find("<w:body>") + 8: tail_i]
    tail = doc[tail_i:]
    parts = re.split(r"(?=<w:p[ >])", body)
    assert "Năm 2026" in "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", parts[24])), "layout mẫu thay đổi"
    m = re.search(r"<w:sectPr(?:(?!<w:sectPr).)*</w:sectPr>\s*$", parts[-1], re.S)
    assert m, "không thấy sectPr cuối"
    final_sect = m.group(0)
    cover = cover_fix(parts[:25])
    new_body = "".join(cover) + body_xml() + final_sect
    if os.path.exists(OUT_DIR): shutil.rmtree(OUT_DIR)
    shutil.copytree(SRC, OUT_DIR)
    open(os.path.join(OUT_DIR, "word", "document.xml"), "w", encoding="utf-8").write(head + new_body + tail)
    if os.path.exists(OUT): os.remove(OUT)
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
        # [Content_Types].xml phải đứng đầu
        z.write(os.path.join(OUT_DIR, "[Content_Types].xml"), "[Content_Types].xml")
        for root, _, files in os.walk(OUT_DIR):
            for f in files:
                full = os.path.join(root, f)
                rel = os.path.relpath(full, OUT_DIR).replace(os.sep, "/")
                if rel == "[Content_Types].xml": continue
                z.write(full, rel)
    print("wrote", OUT)

if __name__ == "__main__":
    main()
