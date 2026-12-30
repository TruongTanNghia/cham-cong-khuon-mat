# ĐIỂM MẶT — Hệ thống chấm công khuôn mặt · Công ty TNHH BINTSON

<p align="center"><img src="public/logo-bintson.svg" alt="BINTSON" width="120"></p>

| | |
|---|---|
| **Đơn vị sử dụng** | CÔNG TY TNHH BINTSON (BINTSON COMPANY LIMITED) |
| **Mã số thuế** | 0109952952 · Thuế cơ sở 13 thành phố Hà Nội |
| **Trụ sở** | Số nhà 103B, Ngõ 281 đường Trương Định, Phường Tương Mai, Quận Hoàng Mai, Hà Nội |
| **Người đại diện** | Thái Bình · ĐT 0796766799 |
| **Hoạt động từ** | 04/04/2022 · Ngành nghề chính: Quảng cáo |

Thông tin trên sửa được tại **Cài đặt → Thông tin doanh nghiệp** và được in lên tiêu đề / chữ ký của bảng công Excel.

Web app chấm công bằng nhận diện khuôn mặt: **UI Next.js kiểu phần mềm HR** + **toàn bộ nghiệp vụ & nhận diện bằng Python**. Dữ liệu lưu 100% nội bộ.

## Kiến trúc

```
Trình duyệt (Next.js 16 · Tailwind v4 · tiếng Việt · sáng/tối)
   │  khung hình JPEG từ kiosk · gọi REST API
   ▼
Backend Python (FastAPI, port 8000)                  ← backend/main.py
   ├─ Nhận diện : OpenCV YuNet (dò mặt) + SFace (embedding 128D, cosine ≥ 0.363)
   ├─ Chống giả : MiniFASNet ONNX (Silent-Face-Anti-Spoofing) qua onnxruntime — thật / ảnh in / màn hình
   ├─ Kiosk     : chất lượng ảnh → chống giả mạo → so khớp → thử thách (MediaPipe, trình duyệt)
   │              → quy tắc ghi công (1 VÀO + 1 RA mỗi ngày, cooldown, xác nhận tay khi độ khớp thấp)
   ├─ Bảng công : tính từ sự kiện + ca làm việc + lịch nghỉ + đơn từ đã duyệt
   ├─ Đơn từ    : nghỉ phép · bổ sung công · giải trình đi muộn (duyệt → áp dụng)
   └─ Lưu trữ   : backend/store.py — chạy trên máy: backend/data/*.json + ảnh;
                  có DATABASE_URL (Vercel): toàn bộ dữ liệu và ảnh nằm trong Postgres
```

## Chạy nhanh trên Windows

- Bấm đúp `chay-server.bat`: bật backend và giao diện, mở http://localhost:3200.
- Bấm đúp `deploy.bat`: như trên, kèm link HTTPS công khai qua Cloudflare Tunnel (cần cài `cloudflared`). Link được chép sẵn, đổi mỗi lần chạy và tắt khi đóng cửa sổ.

## Deploy lên Vercel

Dùng 2 project Vercel từ cùng repo này, cộng một cơ sở dữ liệu Postgres (Neon). Vercel không giữ file giữa các lần chạy,
nên khi có biến `DATABASE_URL` (hoặc `POSTGRES_URL`) backend tự lưu mọi thứ vào Postgres. Giờ chấm công luôn tính theo giờ Việt Nam,
dù máy chủ Vercel chạy giờ UTC.

1. **Backend**: Vercel → Add New → Project → chọn repo → **Root Directory = `backend`** (Vercel tự nhận FastAPI ở `main.py`, Python 3.12).
   Trước khi bấm Deploy: tab Storage → Create Database → **Neon (Postgres)** → Connect vào project này
   (tự thêm `DATABASE_URL`). Deploy xong, mở `https://<backend>.vercel.app/api/health` phải thấy `"storage":"postgres"`.
2. **Frontend**: Add New → Project → chọn lại repo, **Root Directory để trống** (Next.js),
   thêm biến môi trường `BACKEND_URL = https://<backend>.vercel.app` (không có dấu `/` cuối) → Deploy.
   Mọi đường dẫn `/api`, `/snapshots`, `/alerts`, `/branding` được chuyển sang backend nên cookie đăng nhập vẫn chạy như một trang.
3. Đăng nhập `admin / 123456`. Cơ sở dữ liệu mới thì trống, bắt đầu với cài đặt mặc định.
   Muốn mang dữ liệu đang có trên máy lên (nhân viên, khuôn mặt, chấm công, tài khoản):

   ```powershell
   pip install "psycopg[binary]" psycopg_pool
   $env:DATABASE_URL = "postgresql://...chuỗi kết nối Neon..."
   python backend/db_import.py      # thêm --force nếu cơ sở dữ liệu đã có dữ liệu
   ```

Lưu ý: `.vercelignore` chặn `backend/data/` (khuôn mặt, mật khẩu) không bị tải lên. Link Vercel là công khai,
mà admin đang dùng mật khẩu demo `123456` — đổi mật khẩu admin nếu dùng thật.

## Chạy app (2 cửa sổ terminal)

```bash
# Terminal 1 — backend Python (lần đầu: pip install -r backend/requirements.txt)
npm run backend

# Terminal 2 — frontend Next.js
npm run dev
```

Mở **http://localhost:3000** (Chrome/Edge). Trang kiosk cần quyền camera.

> Dữ liệu từ bản "điểm danh" cũ (`people.json`, `logs.json`) được tự chuyển sang
> `employees.json` / `events.json` ở lần khởi động đầu tiên (file cũ đổi tên `*.migrated.json`).

## Đăng nhập & phân quyền

Lần chạy đầu hệ thống tạo tài khoản **admin / 123456**, không bắt đổi mật khẩu (bản demo). Dữ liệu cũ còn admin / admin123 chưa đổi sẽ tự chuyển sang 123456. Kiosk tại cổng **không cần đăng nhập**.

| Vai trò | Được làm gì |
|---|---|
| **Quản trị hệ thống** (admin) | Toàn quyền: cài đặt, tài khoản & phân quyền, mở lại tháng đã chốt, xoá dữ liệu, sao lưu |
| **Nhân sự** (hr) | Quản lý nhân viên & khuôn mặt, nhật ký chấm công, bổ sung công, duyệt mọi đơn, chốt công tháng, xuất Excel |
| **Trưởng phòng** (manager) | Xem tổng quan / nhân viên / bảng công / nhật ký của **phòng mình**, duyệt đơn của nhân viên trong phòng (không tự duyệt đơn của mình) |
| **Nhân viên** (employee) | Cổng cá nhân *Của tôi*: bảng công tháng, lịch sử chấm công, gửi & rút đơn |

Tạo tài khoản cho toàn bộ nhân viên bằng một nút ở **Cài đặt → Tài khoản & phân quyền** (tên đăng nhập = mã NV, mật khẩu `123456`). Mọi thao tác quan trọng được ghi vào **Nhật ký hệ thống** (ai, làm gì, lúc nào).

## Chốt công tháng

Cuối tháng Nhân sự bấm **Chốt công** tại Bảng công (phải xử lý hết đơn chờ duyệt của tháng đó trước). Sau khi chốt: không thể bổ sung / xoá sự kiện, duyệt đơn hay chấm kiosk cho tháng đó; file Excel xuất ra ghi rõ "ĐÃ CHỐT CÔNG". Chỉ quản trị viên mới mở lại được, và việc mở lại được ghi nhật ký.

## Các màn hình

| Đường dẫn | Chức năng |
|---|---|
| `/dang-nhap` | **Đăng nhập** theo tài khoản được cấp |
| `/toi` | **Của tôi** (nhân viên / trưởng phòng): bảng công cá nhân, sự kiện, đơn từ, nút Gửi đơn |
| `/nhat-ky-he-thong` | **Nhật ký hệ thống**: lịch sử thao tác của mọi tài khoản, lọc theo nhóm, xuất CSV |
| `/` | **Tổng quan**: có mặt / đi muộn / vắng / nghỉ phép hôm nay, xu hướng 7 ngày, theo phòng ban, hoạt động gần đây |
| `/kiosk` | **Kiosk chấm công** (toàn màn hình, không sidebar): camera, đồng hồ, chế độ Tự động / Chỉ VÀO / Chỉ RA, hộp xác nhận khi độ khớp thấp, danh sách vừa chấm |
| `/nhan-vien` | **Nhân viên**: tìm kiếm, lọc phòng ban, thêm (2 bước: thông tin → khuôn mặt), sửa, nghỉ việc / kích hoạt, bổ sung mẫu mặt, xuất CSV |
| `/nhan-vien/[id]` | **Hồ sơ**: lịch công tháng, tổng hợp, sự kiện gần đây, đơn từ, xoá mẫu mặt / xoá nhân viên |
| `/bang-cong` | **Bảng công**: lưới tháng (nhân viên × ngày, màu theo trạng thái, tổng công/muộn/vắng/phép) · theo ngày (bổ sung vào/ra tại chỗ) · **xuất Excel** đúng mẫu (tiêu đề đơn vị, chú giải, chữ ký, sheet chi tiết) · **Chốt công / Mở lại** |
| `/nhat-ky` | **Nhật ký chấm công**: sự kiện thô theo khoảng ngày / nhân viên / loại / nguồn, ảnh chấm công, nhập tay, xoá, xuất CSV |
| `/don-tu` | **Đơn từ**: tạo đơn, duyệt / từ chối (có ghi chú); đơn duyệt tự áp vào bảng công |
| `/cai-dat` | **Cài đặt**: công ty, ngày làm việc & ngày lễ, phòng ban, ca làm việc (giờ, cho phép muộn/sớm, nghỉ giữa ca, tăng ca), quy tắc kiosk, sao lưu JSON |

## Quy tắc nghiệp vụ

**Kiosk — chuỗi kiểm chứng mỗi lượt**
1. **Chất lượng khung hình**: mặt phải đủ lớn (mặc định ≥ 14% chiều rộng khung), đủ sáng, không mờ. Chưa đạt → gợi ý "lại gần hơn / thiếu sáng / giữ yên", không nhận diện.
2. **Chống giả mạo thụ động** (máy chủ, mỗi khung hình): 2 model MiniFASNet cho xác suất "mặt thật"; dưới ngưỡng (mặc định 70%) → từ chối, ghi **Cảnh báo an ninh** kèm ảnh (tối đa 1 cảnh báo/10 giây). Phân biệt *ảnh in* và *màn hình/video*.
3. **So khớp** với nhân viên đang làm việc. Mỗi khung hình chỉ xử lý **khuôn mặt lớn nhất** — chấm từng người.
4. **Xác thực chủ động** (trình duyệt kiosk, MediaPipe Face Landmarker, offline): *Chớp mắt* hoặc *Thử thách ngẫu nhiên* (chớp mắt / quay đầu trái / phải). Tối đa 10 giây, mất dấu mặt 2,5 giây thì huỷ. Ảnh phẳng xoay không làm mũi lệch so với hai mắt nên không qua được.
5. Độ khớp < ngưỡng xác nhận (mặc định 60%) → hỏi "Bạn có phải là…?" (12 giây), lưu nguồn `kiosk-confirm`.
6. **Ghi công**: mỗi ngày **đúng 1 lượt VÀO và 1 lượt RA**. Tự động: chưa vào → VÀO; đã vào chưa ra → RA (sau khoảng cách tối thiểu, mặc định 1 phút); đã đủ → "Hôm nay đã chấm đủ". Ép VÀO/RA khi đã có → "Đã chấm lúc …", không ghi thêm. Chưa vào mà chấm RA vẫn ghi (ngày đó là *Thiếu giờ vào*, làm đơn bổ sung công). Cooldown 60s chặn bấm lặp.

Sự kiện lưu kèm `liveness` (xác suất mặt thật) và `challenge` (động tác đã vượt) để Nhân sự đối soát trong Nhật ký. Nhân viên đã nghỉ việc không chấm được. Có thể lưu **ảnh 128px** mỗi lượt.

**Bảng công (mỗi nhân viên, mỗi ngày)**
- Giờ vào = sự kiện "vào" **đầu tiên**, giờ ra = sự kiện "ra" **cuối cùng**.
- Đi muộn khi vào sau `giờ bắt đầu + phút cho phép`; về sớm khi ra trước `giờ kết thúc − phút cho phép`; tăng ca khi ra sau giờ kết thúc ≥ ngưỡng.
- Giờ làm = ra − vào − nghỉ giữa ca (nếu làm quá nửa ca). **Công** = 1 nếu làm ≥ 50% ca, 0,5 nếu ít hơn hoặc thiếu giờ vào/ra.
- Không có sự kiện: ngày làm việc đã qua → **Vắng**; có đơn nghỉ duyệt → **Nghỉ có phép**; cuối tuần / lễ → Ngày nghỉ; chưa tới → bỏ qua.
- Hôm nay đã vào chưa ra → **Đang làm việc**; ngày trước chỉ có vào → **Thiếu giờ ra** (0,5 công).

**Đơn từ** (duyệt một lần, không sửa lại)
- *Nghỉ phép* (phép năm / ốm / không lương / từ xa / công tác): ngày trong khoảng → Nghỉ có phép (không lương = 0 công).
- *Bổ sung công*: duyệt → tự tạo sự kiện vào/ra nguồn `manual` kèm ghi chú số đơn.
- *Giải trình đi muộn*: duyệt → ngày đó không tính vi phạm đi muộn.

## API chính (backend)

`GET/PUT /api/settings` · `GET/POST /api/employees` · `PATCH/DELETE /api/employees/{id}` · `POST/DELETE /api/employees/{id}/samples`
`POST /api/analyze` (embedding để đăng ký) · `POST /api/kiosk/recognize` (form: image, mode, commit, liveness, challenge) · `POST /api/kiosk/confirm`
`GET/DELETE /api/alerts` (cảnh báo giả mạo) · `GET /api/export/timesheet.xlsx`
`POST /api/auth/login|logout|password` · `GET /api/auth/me` · `GET/POST/PATCH/DELETE /api/users` · `POST /api/users/bulk-employees`
`GET/POST /api/locks` · `DELETE /api/locks/{month}` · `GET /api/audit`
`GET/POST/DELETE /api/events` · `GET /api/timesheet?month=` · `GET /api/timesheet/day?date=` · `GET /api/dashboard`
`GET/POST /api/requests` · `PATCH /api/requests/{id}` · `GET /api/backup`

## Ghi chú

- Model ONNX trong `backend/models/`: YuNet ~230KB, SFace ~39MB, 2 model MiniFASNet ~1,9MB mỗi cái (nguồn: github.com/hairymax/Face-AntiSpoofing, huấn luyện trên CelebA-Spoof).
- MediaPipe chạy offline từ `public/mediapipe/wasm/` (runtime) và `public/models/face_landmarker.task` (model).
- Tên / logo / website đơn vị đổi tại **Cài đặt → Đơn vị** (logo tải lên lưu ở `backend/data/branding/`; mặc định dùng `public/logo.png`).
- UI và API đi chung một cổng: Next.js proxy `/api`, `/snapshots`, `/alerts`, `/branding` sang backend (`BACKEND_URL`, mặc định `http://127.0.0.1:8000`). Nhờ vậy chỉ cần mở **một** địa chỉ HTTPS (ví dụ `cloudflared tunnel --url http://localhost:3000`) là dùng được từ xa, kể cả camera. Đặt `NEXT_PUBLIC_API_URL` nếu muốn trình duyệt gọi thẳng backend.
- Phiên đăng nhập là cookie HttpOnly 7 ngày; khi chạy sau tunnel/HTTPS cookie tự bật cờ Secure. Mật khẩu băm PBKDF2-SHA256. Dữ liệu người dùng tại `backend/data/users.json`.
- Chống giả mạo giảm mạnh rủi ro ảnh in / màn hình nhưng không tuyệt đối (mặt nạ 3D, deepfake thời gian thực). Giữ **Thử thách ngẫu nhiên** + lưu ảnh để Nhân sự đối soát khi cần.
