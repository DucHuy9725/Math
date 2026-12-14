# Bộ não Gia sư Toán AI

Ứng dụng chạy cục bộ với Express, SQLite qua `better-sqlite3` và React + Vite. Chặng 1 gồm tải ảnh đề Toán, xác nhận bản chép của Gemini, học theo từng bước, hỏi đáp và đánh dấu bài cần ôn lại. Các máy chủ lắng nghe trên `127.0.0.1`.

## 1. Kiểm tra Node.js

Mở PowerShell tại thư mục dự án. Dùng Node.js 22.12 trở lên. Dự án đã được chạy thử trên Node.js 24.

```powershell
cd 'C:\Users\Admin\Downloads\Math'
node --version
npm.cmd --version
```

## 2. Cài và chạy backend

Trong cửa sổ PowerShell thứ nhất, cài dependency và tạo file cấu hình nếu chưa có.

```powershell
cd backend
npm.cmd ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
```

Để dùng chức năng đọc ảnh và gia sư, tạo API key rồi thay `your_key_here` trong `backend/.env`. Giữ key trong file này. [Google AI Studio – API Keys](https://aistudio.google.com/apikey)

```dotenv
PORT=5000
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
```

`GEMINI_MODEL` có thể bỏ trống hoặc bỏ dòng để dùng mô hình mặc định. Sau khi lưu cấu hình, chạy backend.

```powershell
npm.cmd run dev
```

`backend/.npmrc` tắt script cài đặt dependency trong backend để `better-sqlite3` dùng thư viện SQLite biên dịch sẵn đi kèm gói. Trên Windows x64, bước này không yêu cầu cài Visual Studio C++ Build Tools.

Khi khởi động thành công, terminal hiển thị `API listening at http://127.0.0.1:5000`. Backend tự tạo `backend/data/math-tutor.sqlite` hoặc cập nhật lược đồ của bản cũ. Ảnh đã quét được lưu trong `backend/uploads/`. Giữ cửa sổ này mở khi kiểm tra. Sau khi đổi key trong `.env`, nhấn `Ctrl+C` rồi chạy lại `npm.cmd run dev`.

## 3. Kiểm tra API

Trong cửa sổ PowerShell thứ hai, dùng `curl.exe` để xem JSON trực tiếp.

```powershell
curl.exe --fail-with-body http://127.0.0.1:5000/api/health
curl.exe --fail-with-body http://127.0.0.1:5000/api/problems
```

Kết quả của lệnh đầu là `{"status":"ok"}`. Lệnh thứ hai trả `[]` với cơ sở dữ liệu mới. Nếu đã đổi `PORT` trong `backend/.env`, thay `5000` bằng cổng đã chọn.

Để thử lưu và xác nhận một bài toán, gửi JSON từ PowerShell. Các lệnh sau tạo một bản ghi mẫu trong cơ sở dữ liệu cục bộ.

```powershell
$api = 'http://127.0.0.1:5000/api'
$draft = Invoke-RestMethod -Method Post -Uri "$api/problems/scan" `
    -ContentType 'application/json' `
    -Body (@{ ocr_text = '2x + 3 = 7'; topic = 'Dai so' } | ConvertTo-Json)

Invoke-RestMethod -Method Patch -Uri "$api/problems/$($draft.id)/confirm" `
    -ContentType 'application/json' `
    -Body (@{ confirmed_text = '2x + 3 = 7' } | ConvertTo-Json)

Invoke-RestMethod -Uri "$api/problems/$($draft.id)" | ConvertTo-Json -Depth 4
```

## 4. Cài và chạy frontend

Trong cửa sổ PowerShell thứ hai, sau khi kiểm tra API, chạy các lệnh sau.

```powershell
cd 'C:\Users\Admin\Downloads\Math\frontend'
npm.cmd ci
npm.cmd run dev
```

Mở [ứng dụng](http://127.0.0.1:5173). Trình duyệt gọi `/api` cùng origin với frontend. Vite chuyển tiếp yêu cầu tới cổng `PORT` của backend. Nhấn `Ctrl+C` trong mỗi cửa sổ để dừng máy chủ tương ứng.

## 5. Thử Bước 2 với ảnh viết tay

1. Viết **Giải phương trình x² − 5x + 6 = 0** trên giấy. Chụp ảnh hơi nghiêng nhưng vẫn thấy đủ đề. Có thể gạch nhẹ một ký hiệu để thử cảnh báo. Chọn ảnh JPG, PNG hoặc WebP tối đa 8 MB.
2. Tại [ứng dụng](http://127.0.0.1:5173), kéo thả hoặc chọn ảnh rồi bấm **Đọc ảnh bằng Gemini**. Kiểm tra ảnh, nội dung chép và cảnh báo cạnh ô chỉnh sửa nếu Gemini đánh dấu đoạn khó đọc.
3. Sửa nội dung hoặc nhập thử `Giải phương trình $x^2 - 5x + 6 = 0$`. Kiểm tra số mũ trong khung **Xem trước công thức**. Bấm **Xác nhận đề bài**. Cột phải hiển thị mã bài và mục **Đề bài đã xác nhận**.
4. Dùng mã bài hiển thị ở cột phải để kiểm tra `confirmed_text` đã được lưu. Thay `1` trong lệnh bằng mã thực tế.

   ```powershell
   Invoke-RestMethod -Uri 'http://127.0.0.1:5000/api/problems/1' | ConvertTo-Json -Depth 4
   ```

Khi bấm **Đọc ảnh bằng Gemini**, Sharp xử lý EXIF và căn đường chữ. Gemini chọn chiều đọc từ các ảnh xem trước, sau đó nhận ảnh đã xoay, cân sáng và cắt viền để chép đề. Ảnh gốc và ảnh `processed_...jpg` được lưu trong `backend/uploads/`. `ocr_text` giữ bản chép và `confirmed_text` giữ đề bạn đã xác nhận.

### Thử ảnh từ góc 10 giờ

1. Viết một đề có phân số, cận tích phân hoặc số mũ. Đặt camera gần vị trí 10 giờ so với đầu trang, chụp đủ đề rồi tải ảnh JPG, PNG hoặc WebP lên. Khi cập nhật bản đang chạy, cài Sharp bằng `npm.cmd install` trong `backend` và khởi động lại backend.
2. Sau khi đọc xong, chuyển qua lại giữa **Ảnh gốc từ camera** và **Ảnh đã tự xoay thẳng (AI đọc)**. Badge cho biết góc bù, dấu `+` là theo chiều kim đồng hồ. Đối chiếu các dấu `[?]` với ảnh trước khi xác nhận.
3. Nếu ảnh còn lệch, bấm **+15°**, **−15°** hoặc **+90°** để xem trước. Bấm **Đọc lại ảnh đã chỉnh** để lưu ảnh mới và chạy OCR lại. Khi bài đã xác nhận, dùng **Đưa bản OCR vào ô chỉnh sửa** nếu muốn lấy bản chép mới làm đề.
4. Mở **Giả lập Robot bàn học** để xem và chỉnh góc trên cùng bài. Hiệu quả phụ thuộc vào lượng chữ, độ rõ và phối cảnh của ảnh.

## 6. Thử Bước 3 với một bài đã xác nhận

1. Giữ `GEMINI_API_KEY` đang dùng trong `backend/.env`. Nếu backend cũ vẫn chạy, nhấn `Ctrl+C` trong terminal backend và chạy lại `npm.cmd run dev` từ thư mục `backend`. Backend tự nâng cấp SQLite khi khởi động. Mở [ứng dụng](http://127.0.0.1:5173) hoặc tải lại trang nếu đã mở.
2. Chọn bài `Giải phương trình $x^2 - 5x + 6 = 0$` trong **Lịch sử học tập**, hoặc tải ảnh và xác nhận một đề mới ở cột trái.
3. Bấm **Gợi ý từng bước**. Mở **Bước 2**, xem công thức và thử thu gọn bước. Nội dung gợi ý dẫn bạn tới thao tác tiếp theo để bạn tự tìm nghiệm.
4. Mở lại **Bước 2** và bấm **Giải thích bước này**. Khi gia sư trả lời, nhập câu nối tiếp như `Tại sao cách đó dùng được?` rồi bấm **Gửi câu hỏi**. Thử nhập bài làm của bạn, ví dụ `Mình viết $x^2 - 5x + 6 = (x-2)(x-3)$, bước này đúng chưa?`.
5. Bấm **Giải chi tiết** để xem phép biến đổi, lý do và bước **Kết luận**. Quay lại **Gợi ý từng bước** để kiểm tra các gợi ý đã tạo vẫn còn. Bấm **Cho gợi ý tiếp theo** hoặc **Tạo 1 bài tương tự** để thử thêm.
6. Tải lại trang. Bạn sẽ thấy cùng bài, các bước đã lưu và lịch sử chat. Nếu muốn xác minh dữ liệu từ terminal, thay `1` bằng mã bài hiển thị ở cột phải.

   ```powershell
   $problem = Invoke-RestMethod -Uri 'http://127.0.0.1:5000/api/problems/1'
   $problem.solution_steps | Format-Table mode, step_number, content
   $problem.chat_messages | Format-Table role, content
   ```

Lần đầu chọn một chế độ, Gemini tạo các bước từ đề đã xác nhận. Các lần mở sau dùng lại các bước đã lưu. Khi chỉ sửa ở ô nội dung, gia sư vẫn dùng bản đã xác nhận. Khi bạn xác nhận nội dung khác, gia sư bắt đầu một lượt học cho đề mới và SQLite giữ dữ liệu của phiên bản trước. Đề, các bước và lịch sử của phiên bản hiện tại được dùng làm ngữ cảnh khi gửi câu hỏi cho Gemini.

## 7. Mở lịch sử và đánh dấu bài cần ôn lại

1. Bấm **Lịch sử học tập**. Danh sách gồm cả bản quét chưa xác nhận. Bài có lời giải chi tiết đã lưu kèm bước **Kết luận** được gắn nhãn **Đã giải**. Bài mới có gợi ý vẫn mang nhãn **Chưa giải**.
2. Mở một bài trong danh sách. App nạp lại ảnh, nội dung xác nhận, các bước và chat. Bạn có thể hỏi tiếp ngay trong khung chat. Nếu từng xác nhận một nội dung khác cho cùng bài, mở **Phiên học trước** để xem các bước và chat của phiên bản trước.
3. Trong cột phải, mở **Đánh dấu và ghi chú lỗi sai**. Tích **Cần ôn lại**, nhập một ghi chú như `Nhầm dấu khi chuyển vế` và bấm **Lưu mục ôn tập**.
4. Mở lại **Lịch sử học tập** rồi chọn bộ lọc **Cần ôn lại**. Bài vừa đánh dấu và ghi chú sẽ xuất hiện. Để bỏ đánh dấu, mở lại bài, bỏ tích rồi lưu. Nội dung ghi chú được giữ cho đến khi bạn xóa nó trong ô nhập và lưu lại.

## Thử Giả lập Robot bàn học

1. Mở một bài đã xác nhận trong **Lịch sử học tập**, rồi chọn **Giả lập Robot bàn học**. Robot bắt đầu ở `OBSERVING`, hướng về vùng vở.
2. Chọn **Đứng bút lâu / Bế tắc** và giữ **Bật chế độ gợi ý nhẹ**. Kéo thời gian lên 60 giây rồi 61 giây. Robot chỉ đổi sang `NUDGING` ở 61 giây. Bấm **Bỏ qua** hoặc **Đang viết bài (Tĩnh)** để về `OBSERVING`.
3. Bấm **Bấm nút gọi gia sư** để vào `TUTORING`. Mở các bước hoặc gửi câu hỏi. **Nút gợi ý nhẹ** yêu cầu một câu gợi mở ở mức 1. **Nút giải tiếp bước này** dùng mức đã chọn, với mức 2 thiên về thao tác tiếp theo và mức 3 giải thích chi tiết. Nếu chưa mở bài đã xác nhận, robot sẽ hướng dẫn chọn bài.
4. Bấm **Chuyển sang trạng thái tĩnh ngay** trong lúc gia sư đang trả lời. Khung gia sư đóng ngay. Nếu thời gian vẫn trên 60 giây, robot giữ yên cho đến khi bạn mô phỏng lần đứng bút mới hoặc chủ động gọi lại.

Thanh thời gian là giá trị giả lập do bạn đặt. Chỉ thao tác chủ động trong `TUTORING` mới yêu cầu gợi ý, lời giải hoặc phản hồi từ API.

### Phiên học giả lập với vùng quét vở

1. Mở một đề đã xác nhận trong **Lịch sử học tập**, vào **Giả lập Robot bàn học**, chọn **Đứng bút lâu / Bế tắc** rồi kéo thời gian đến 61 giây. Kiểm tra `NUDGING` và bấm **Bỏ qua**.
2. Trong **Vùng quét vở**, bấm **Mở webcam**, cho phép camera và bấm **Chụp và quét vở**. Hoặc dùng **Chọn ảnh vở** rồi bấm **Quét ảnh vở**. Đối chiếu ảnh gốc, ảnh xử lý và mục **Bản đọc từ vở**. Bản quét được lưu như một bản nháp riêng.
3. Bấm **Xem lại bài nháp em vừa viết** để gia sư đối chiếu bản OCR với đề đang mở. Thử tiếp **Tại sao bước này đổi dấu?** hoặc **Gợi ý nhẹ bước tiếp theo**. Nếu chưa có đề đang mở, có thể chọn một bài từ lịch sử hoặc mở bản quét trong **Học bài** và xác nhận làm đề mới.
4. Bật **Đọc ngắn phản hồi gia sư**, gửi thêm một câu hỏi và thử **Tắt tiếng ngay** hoặc **Chuyển sang trạng thái tĩnh ngay**. Giọng đọc phụ thuộc trình duyệt và giọng có sẵn trên máy. Nhật ký ghi các sự kiện theo thứ tự mới nhất trước và có nút **Làm mới nhật ký**.

### Thử Auto-Watch trong 10 giây

1. Mở một đề đã xác nhận, vào **Giả lập Robot bàn học** và bật **Bật chế độ gợi ý nhẹ** trong bảng điều khiển. Trong **Vùng quét vở**, bấm **Test nhanh 10s** rồi bật **Theo dõi tự động qua Webcam**.
2. Cấp quyền camera và căn vở trong viền mờ. Viết trong khung, kiểm tra trạng thái **Phát hiện đang viết bài** và bộ đếm về 0. Tạm dừng chuyển động trong khung đến khi đạt 10 giây.
3. Robot chuyển sang `NUDGING` và hiện một câu gợi mở. Mở **Nhật ký robot** để kiểm tra `AUTO_NUDGE_TRIGGERED`, hoặc lọc `auto-nudge` trong tab **Network** của DevTools để thấy yêu cầu gửi một ảnh vùng vở khi chạm ngưỡng.
4. Tiếp tục đứng bút rồi bấm **Bỏ qua**. Cùng đợt đứng bút sẽ không phát sinh yêu cầu mới. Viết tiếp để đặt lại bộ đếm. Giữa hai lần gợi ý tự động có thời gian chờ tối thiểu 30 giây. Tắt Auto-Watch để dừng camera.

Ngưỡng mặc định là 60 giây. Trình duyệt lấy một mẫu vùng vở mỗi giây để đo chuyển động tại chỗ và tạm dừng khi tab ở nền. Ảnh vùng vở chỉ được gửi khi kích hoạt gợi ý. Ảnh tự động không tạo bản nháp trong lịch sử. Chuyển động là tín hiệu gần đúng, nên tay che trang hoặc camera dịch chuyển cũng có thể làm bộ đếm về 0.

### Thử chẩn đoán một dòng biến đổi sai

1. Mở đề đã xác nhận `Giải $x + 2 = 5$`. Ghi nháp hai dòng `$x+2=5$` và `$x=5+2$`. Có thể nhập hai dòng này vào **Kiểm tra bài nháp** trong **Học bài** để thử mà không cần camera.
2. Hoặc vào **Giả lập Robot bàn học**, đặt vở trong khung webcam hay chọn ảnh vở, rồi bấm **Kiểm tra bài nháp** trong **Vùng quét vở**. Kiểm tra thẻ **Chẩn đoán bài nháp** nêu dòng `$x=5+2$`, giải thích dấu và đặt một câu hỏi để em tự sửa.
3. Bấm **Đã hiểu, em tự sửa bước này** để trở về `OBSERVING`. Kiểm tra mục **Dạng lỗi hay gặp** và sự kiện **Đã chẩn đoán bài nháp** trong nhật ký.
4. Để thử tự động, bật **Tự soi nháp khi đứng bút**, **Bật chế độ gợi ý nhẹ** và **Auto-Watch**. Chọn **Test nhanh 10s** rồi dừng viết. Pipeline tự động căn độ nghiêng cục bộ và dùng một yêu cầu Gemini để đọc chiều ảnh, kiểm tra và gợi ý. Kiểm tra ảnh thủ công dùng bước chọn chiều đọc của pipeline đa góc trước lượt chẩn đoán.

Hệ thống chỉ ghi nhận dạng lỗi khi có một điểm sai hoặc điểm kẹt cụ thể. Với ảnh chưa đủ rõ, thẻ chẩn đoán yêu cầu làm rõ và không tăng thống kê lỗi. Đối chiếu dòng được trích với vở trước khi sửa bài.

## Xử lý lỗi thường gặp

| Hiện tượng | Cách xử lý |
| --- | --- |
| Trang báo `ERR_CONNECTION_REFUSED` ở cổng `5173` | Chạy `npm.cmd run dev` trong `frontend` và mở lại trang. Nếu lỗi xảy ra ở cổng `5000`, kiểm tra terminal backend bằng `/api/health`. |
| Thiếu key hoặc key không hợp lệ | Kiểm tra `GEMINI_API_KEY` trong `backend/.env`, sao chép lại key từ Google AI Studio nếu cần, sau đó khởi động lại backend. |
| Ảnh quá mờ hoặc thiếu phần đề | Chọn ảnh rõ hơn, hoặc nhập đề bằng tay ở ô **Nội dung đề bài** rồi xác nhận. App giữ ảnh đã quét để đối chiếu khi Gemini trả về bản chép trống. |
| Mất mạng, Gemini chậm hoặc tạm gián đoạn | Kiểm tra Internet và thử lại thao tác. Lịch sử đọc từ SQLite vẫn có thể mở khi frontend và backend trên máy đang chạy. |
| Gemini trả dữ liệu sai định dạng | Thử lại thao tác đọc ảnh, giải hoặc gửi câu hỏi. Các bước hoặc tin nhắn từ phản hồi lỗi sẽ không được lưu. |
| Gemini báo đã đạt giới hạn | Kiểm tra hạn mức dự án hoặc đợi rồi thử lại. [Hạn mức Google AI Studio](https://aistudio.google.com/rate-limit) |

## API

| Phương thức và đường dẫn | Hành vi |
| --- | --- |
| `GET /api/health` | `200` và `{"status":"ok"}`. |
| `POST /api/problems/scan` | `201` với `id`, `image_url`, `processed_image_url`, `detected_angle`, `ocr_text`, `confidence_note` khi gửi một ảnh qua trường `image` trong `multipart/form-data`. Vẫn hỗ trợ bản nháp nhập tay bằng JSON với `image_path` hoặc `ocr_text` và `topic` tùy chọn. |
| `POST /api/problems/:id/rotate` | Nhận JSON `angle` là góc bù thêm theo bội số 15°, dựng lại ảnh từ bản gốc và chạy lại OCR trên cùng bài. |
| `POST /api/robot/events` | Ghi `state`, `event_type`, `detail` tùy chọn và `problem_id` có thể bỏ trống hoặc gửi `null`. Trả `201` và sự kiện đã lưu. |
| `GET /api/robot/events?limit=30` | Trả sự kiện theo thứ tự mới nhất trước, hỗ trợ giới hạn từ 1 đến 100. |
| `POST /api/problems/:id/auto-nudge` | Nhận một ảnh vùng vở từ trường `image` trong `multipart/form-data`, gọi Gemini một lần và trả `{ "hint": "..." }` cho đề đã xác nhận. |
| `POST /api/problems/:id/check-draft` | Nhận `image` qua `multipart/form-data` hoặc `draftText` qua JSON. `triggerSource` nhận `manual` hay `auto_watch`. Trả `status`, `error_step`, `error_type`, `explanation`, `hint` và `mistake_id` nếu ghi nhận lỗi hay điểm kẹt. |
| `GET /api/mistakes?limit=10` | Trả `most_common` theo số lượt giảm dần và `recent` theo thời gian mới nhất trước. |
| `GET /api/uploads/:filename` | Hiển thị ảnh mà `/api/problems/scan` đã lưu. |
| `PATCH /api/problems/:id/confirm` | `200` và bài toán đã cập nhật. JSON cần `confirmed_text` và có thể kèm `topic`. |
| `PATCH /api/problems/:id/flag` | `200` với `id`, `needs_review`, `mistake_note`. Gửi `needs_review` kiểu boolean, `mistake_note` tối đa 500 ký tự hoặc cả hai. Gửi `null` hoặc chuỗi trống để xóa ghi chú. |
| `POST /api/problems/:id/solve` | Nhận JSON với `mode` bằng `hint` hoặc `full`. Trả `200` với `problem_id`, `revision`, `mode`, `steps`. Các bước đã lưu được dùng lại theo đề, phiên bản và chế độ. |
| `POST /api/problems/:id/chat` | Nhận JSON với `message`, `mode` tùy chọn (mặc định `hint`), `step_number` tùy chọn và `work_id` tùy chọn để kèm OCR của ảnh vở đã quét. Trả `200` với `problem_id`, `revision`, `user_message` và `assistant_message`. Hai tin nhắn được lưu cùng nhau sau khi Gemini trả lời. |
| `GET /api/problems` | `200` và tất cả bản quét, mới nhất trước, kèm `image_url`, `is_solved`, `needs_review` và `mistake_note`. |
| `GET /api/problems/:id` | `200` với ảnh qua `image_url`, `confirmed_text`, `solution_steps` và `chat_messages` của phiên bản hiện tại. `archived_sessions` có các bước và tin nhắn từ các phiên bản trước. |

API trả `400` khi ID hoặc dữ liệu gửi lên không hợp lệ, `404` khi bài toán không tồn tại và `409` khi đề cần xác nhận hoặc đã thay đổi. JSON vượt 100 KB trả `413`, định dạng body không được hỗ trợ trả `415`. Các route JSON nhận `Content-Type: application/json`. Hai route gia sư nhận `revision` tùy chọn để phát hiện yêu cầu từ một phiên bản cũ.
