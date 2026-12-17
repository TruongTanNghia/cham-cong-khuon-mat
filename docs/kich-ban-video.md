# 🎬 KỊCH BẢN QUAY VIDEO TRÌNH BÀY BÀI TẬP LỚN

> **Yêu cầu của giảng viên:** video tự mình trình bày chi tiết toàn bộ BTL, **camera rõ mặt
> người trình bày**, và **nói rõ mình đóng góp / trực tiếp làm phần công việc nào**.
>
> Thời lượng khuyến nghị: **8–10 phút**. Nói tự nhiên theo ý — KHÔNG đọc thuộc lòng từng chữ,
> phần "thoại gợi ý" dưới đây chỉ là khung sườn.

---

## PHẦN 0 — CHUẨN BỊ TRƯỚC KHI BẤM QUAY (10 phút)

### Phần mềm & thiết bị
- [ ] Cài **OBS Studio** (miễn phí) — cảnh gồm: **quay màn hình** + **webcam ở góc phải dưới,
      đủ to để rõ mặt** (khoảng 1/5 màn hình). Hoặc đơn giản hơn: Zoom/Google Meet tự họp một mình,
      bật camera + share màn hình rồi Record.
- [ ] Thử mic: đọc 1 câu, nghe lại — không rè, không vọng.
- [ ] Ánh sáng: ngồi **quay mặt về phía cửa sổ/đèn**, không ngược sáng (mặt tối = coi như rớt yêu cầu "rõ mặt").

### Chạy sẵn hệ thống (bắt buộc, đừng vừa quay vừa loay hoay)
```bash
# Terminal 1
npm run backend
# Terminal 2
npm run dev
```
- [ ] Mở sẵn http://localhost:3000 — camera hoạt động, FPS hiện ổn định
- [ ] **Đăng ký sẵn 1–2 người** (chính mình + 1 bạn/ảnh) để demo nhận diện thành công ngay
- [ ] Xóa bớt log rác ở trang Điểm danh cho gọn
- [ ] Mở sẵn: **Slides** (chế độ trình chiếu) · trang web app · file `backend/main.py` trong VS Code

### Trên bàn/màn hình phụ
- [ ] Mở file `on-tap-van-dap.html` để liếc khi quên ý (đừng nhìn chằm chằm)

---

## PHẦN 1 — MỞ ĐẦU + KHAI ĐÓNG GÓP *(0:00 – 1:00, quay rõ mặt, chưa cần slide)*

**Thoại gợi ý:**

> "Em chào thầy/cô. Em là **[HỌ TÊN]**, mã sinh viên **[MSSV]**, lớp **[LỚP]**.
> Đây là video trình bày bài tập lớn học phần Thị giác máy tính của em, đề tài
> **Xây dựng hệ thống nhận diện khuôn mặt và điểm danh tự động thời gian thực**.
>
> Về phân công: bài tập này em thực hiện **cá nhân**, em trực tiếp làm toàn bộ các khâu:
> khảo sát và lựa chọn phương pháp, xây dựng backend nhận diện bằng Python với OpenCV,
> xây dựng giao diện web, đo đạc thực nghiệm và viết báo cáo."

⚠️ **Nếu làm nhóm:** thay đoạn cuối bằng phần việc THẬT của mình, cụ thể đến mức file/chức năng,
ví dụ: *"Em trực tiếp làm backend nhận diện (file main.py) và toàn bộ phần thực nghiệm chương 3;
bạn A làm giao diện; bạn B viết chương 1–2 của báo cáo."* — Cô gài mục này để đối chiếu khi
vấn đáp, khai đúng phần mình làm thì vấn đáp mới khớp.

---

## PHẦN 2 — BÀI TOÁN & PHƯƠNG PHÁP *(1:00 – 3:30, chiếu slides 3 → 9)*

Đi qua slides, mỗi slide nói 2–3 câu **theo khung "vấn đề → giải pháp → đánh đổi"**:

| Slide | Ý chính cần nói ra miệng |
|---|---|
| 3 — Bài toán | "Bài toán của em là **định danh tập mở**: không chỉ hỏi *là ai* mà phải biết **từ chối người lạ** khi độ giống dưới ngưỡng." |
| 4 — Lựa chọn | "Máy em không có GPU nên em chọn cặp **YuNet + SFace** chạy mili-giây trên CPU, tổng 2 mô hình chỉ 39 MB." |
| 5 — Kiến trúc | "Giao diện tách hẳn khỏi thuật toán: trình duyệt chỉ gửi ảnh và vẽ kết quả, **toàn bộ trí tuệ nằm trong backend Python**." |
| 6 — Pipeline | Chỉ tay theo 4 hộp: "Ở đâu → Chỉnh lại → Thành số → Là ai. Đây là xương sống của mọi hệ nhận diện hiện đại." |
| 7 — YuNet + căn chỉnh | "YuNet trả luôn 5 điểm mốc nên em không cần mô hình dò landmark riêng. Căn chỉnh bắt buộc vì SFace huấn luyện trên ảnh đã căn chỉnh." |
| 8 — SFace | "Mỗi khuôn mặt thành **véc-tơ 128 chiều**; cùng người thì gần nhau. Em **không huấn luyện mô hình** — em dùng pre-trained, đóng góp của em là kỹ thuật hệ thống và đo đạc." |
| 9 — Ngưỡng | "Ngưỡng 0,363 là khuyến nghị của tác giả. Hạ xuống thì nhận nhầm tăng, nâng lên thì từ chối nhầm tăng — với điểm danh, nhận nhầm nguy hiểm hơn nên em giữ nguyên." |

---

## PHẦN 3 — DEMO TRỰC TIẾP *(3:30 – 6:00, chuyển sang app — phần ăn điểm nhất)*

Kịch bản demo theo đúng thứ tự này (đã tập trước 1 lần):

1. **Trang Trực tiếp** — bật camera, đưa mặt vào:
   > "Hệ thống nhận ra em là [Tên], độ tin cậy khoảng [X]%, và thầy/cô để ý góc trái —
   > tốc độ đang khoảng **25 khung hình/giây trên CPU**, không dùng GPU."
   - Quay mặt nghiêng nhiều / che mặt → khung chuyển "Người lạ":
   > "Khi em nghiêng quá 45 độ, độ giống rơi xuống dưới ngưỡng và hệ thống **từ chối an toàn**
   > thay vì đoán bừa — đây chính là hành vi tập mở em thiết kế."

2. **Trang Đăng ký** — đăng ký nhanh 1 người mới (hoặc thêm mẫu):
   > "Em chụp 3 mẫu ở các góc hơi khác nhau, đặt tên, lưu — backend trích embedding 128 chiều
   > và ghi vào people.json ngay trên máy."
   - Quay lại trang Trực tiếp → nhận được ngay người vừa đăng ký.

3. **Trang Điểm danh** — chỉ vào các dòng log:
   > "Mỗi lần nhận ra người quen, hệ tự ghi điểm danh, mỗi người tối đa 1 lượt mỗi 60 giây
   > để không spam. Và đây — xuất CSV mở được bằng Excel, tiếng Việt đủ dấu."
   (bấm xuất CSV, mở file cho thấy)

4. **Trang Quản lý** — sửa tên 1 người, xóa 1 người:
   > "Toàn bộ dữ liệu nằm trong 2 file JSON ở thư mục backend/data — không có gì gửi ra Internet."

5. **Mở nhanh `backend/main.py`** trong VS Code, cuộn đến hàm `_best_match`:
   > "Đây là phần lõi em viết: so khớp cosine véc-tơ hóa bằng NumPy — 50 người đăng ký
   > chỉ tốn 1,64 mili-giây."

---

## PHẦN 4 — THỰC NGHIỆM & SỐ LIỆU *(6:00 – 7:30, quay lại slides 12 → 14)*

> "Em đo trên máy của em — Ryzen 5 4600H, không GPU. Nguyên tắc đo: warm-up trước,
> lặp 30–40 lần lấy trung bình, và đo **đầu-cuối từ phía client** để bao gồm cả nén ảnh
> và truyền dữ liệu — đúng cái người dùng phải chờ.
>
> Kết quả: dò mặt 12,2 mili-giây, embedding 13,6 mili-giây mỗi mặt, tổng đầu-cuối với
> một khuôn mặt khoảng **40 mili-giây, tương đương 25 FPS — vượt mục tiêu 20 FPS** em đặt ra.
> Về độ chính xác, con số trên 99% trên bộ LFW là **số công bố của tác giả SFace**;
> em nói rõ trong báo cáo là em **chưa đo định lượng** trên tập người thật đủ lớn —
> đây là hạn chế em chủ động nêu, không giấu."

---

## PHẦN 5 — KẾT LUẬN *(7:30 – 8:30, slide 15–16, quay rõ mặt lần cuối)*

> "Tóm lại, em đã xây được một pipeline thị giác máy tính hoàn chỉnh — phát hiện, căn chỉnh,
> embedding, so khớp tập mở — chạy thời gian thực trên CPU phổ thông, thành một sản phẩm
> điểm danh dùng được thật.
>
> Ba hạn chế em nhìn nhận: chưa chống giả mạo bằng ảnh in; chưa có đánh giá định lượng
> độ chính xác; và lưu trữ JSON chỉ phù hợp một máy. Nếu phát triển tiếp, việc đầu tiên
> em làm là xây bộ dữ liệu đánh giá — vì không đo được thì không cải tiến có căn cứ được.
>
> Em cảm ơn thầy/cô đã theo dõi. Em xin hết ạ."

---

## ✅ CHECKLIST TRƯỚC KHI NỘP VIDEO

- [ ] Mặt mình **rõ, đủ sáng, xuất hiện xuyên suốt** (yêu cầu cứng của cô)
- [ ] Đã **xưng tên + MSSV** ngay đầu video
- [ ] Đã **khai rõ phần việc mình trực tiếp làm** (đầu video, bằng lời)
- [ ] Có demo chạy thật: nhận diện + đăng ký + điểm danh + CSV
- [ ] Có nhắc ít nhất 3 con số: **0,363 · 128D · ~25 FPS**
- [ ] Âm thanh nghe rõ từ đầu đến cuối, không đoạn nào câm
- [ ] Thời lượng 8–10 phút (dưới 6 phút dễ bị coi là sơ sài)
- [ ] Xem lại 1 lần từ đầu trước khi nộp — đừng nộp file chưa xem

### Mẹo cuối
- Quay **từng phần một** rồi ghép cũng được (CapCut/Clipchamp) — đỡ áp lực quay 1 lèo.
- Nói vấp thì dừng 2 giây rồi **nói lại nguyên câu** — lúc cắt sẽ dễ.
- Đừng đọc slide word-by-word — cô nghe là biết ngay. Nhìn slide, nói bằng lời của mình.
- Tối trước khi quay: đọc lại `on-tap-van-dap.html` một lượt, đặc biệt 6 con số đầu trang.
