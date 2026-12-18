# Nhắc học bằng thông báo

App lưu giờ hẹn của mỗi người vào `users/{uid}.nhacHoc`. Mỗi giờ, GitHub Actions chạy
`gui_nhac_hoc.js`: ai hẹn đúng giờ đó (giờ Việt Nam) mà hôm nay chưa học thì nhận một thông báo.
Không cần bật trả phí Firebase. GitHub miễn phí 2000 phút mỗi tháng cho repo riêng tư,
việc này dùng khoảng 720 phút.

## 1. Khóa thông báo web (VAPID) cho app
1. Firebase console > dự án ung-dung-tieng > bánh răng Project settings > tab Cloud Messaging.
2. Mục Web Push certificates > Generate key pair.
3. Chép chuỗi Key pair, dán vào `khoaVapid` trong `lib/du_lieu/dich_vu/dich_vu_nhac_hoc.dart`.
   (Khóa công khai, để trong code được.)

## 2. Khóa dịch vụ cho máy gửi
1. Firebase console > Project settings > tab Service accounts > Generate new private key.
   Máy tải về một file .json. File này có toàn quyền với dự án: không gửi cho ai, không đưa lên GitHub.
2. Tạo repo mới trên GitHub, để **Private**, tên ví dụ `nhac-hoc`.
3. Đưa lên repo 4 thứ trong thư mục này: `gui_nhac_hoc.js`, `package.json`, `.gitignore`,
   thư mục `.github` (đúng đường dẫn `.github/workflows/nhac_hoc.yml`).
4. Repo > Settings > Secrets and variables > Actions > New repository secret:
   Name: `KHOA_FIREBASE`, Secret: mở file .json ở bước 1, chép toàn bộ nội dung dán vào.
5. Xóa file .json trên máy sau khi dán xong.

## 3. Thử
- Trong app: Hồ sơ > Nhắc học mỗi ngày > chọn giờ. iPhone phải mở app từ biểu tượng ở màn hình chính
  (iOS 16.4 trở lên), bấm Cho phép khi được hỏi.
- Thử ngay: chọn giờ hiện tại trong app, rồi trên GitHub vào tab Actions > Nhắc học > Run workflow.
  Nếu hôm nay đã học thì sẽ không có thông báo (đúng như thiết kế); muốn thử thì dùng tài khoản chưa học hôm nay.
- Xem kết quả gửi ở tab Actions (dòng "gửi được ..., lỗi ...").

## Lưu ý
- GitHub chạy theo lịch có thể trễ vài phút đến khoảng nửa giờ vào giờ cao điểm.
- Nếu lưu giờ nhắc báo lỗi quyền (permission-denied): luật Firestore đang chặn ghi trường `nhacHoc`
  trong `users/{uid}`, cần cho phép người dùng ghi trường này trên hồ sơ của chính mình.
