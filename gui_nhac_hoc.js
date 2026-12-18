// Gửi thông báo nhắc học. GitHub Actions chạy file này mỗi giờ (xem .github/workflows/nhac_hoc.yml).
// Ai hẹn nhắc đúng giờ này (giờ Việt Nam) mà hôm nay chưa học thì nhận một thông báo.
// Khóa dịch vụ Firebase nằm trong GitHub Secrets (KHOA_FIREBASE), không bao giờ để trong code.
const admin = require('firebase-admin');

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.KHOA_FIREBASE)) });
const db = admin.firestore();

// Mã máy không còn dùng được (gỡ app, xóa dữ liệu trình duyệt...): xóa khỏi hồ sơ
const MA_HONG = [
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
];

function bayGioVietNam() {
  const d = new Date(Date.now() + 7 * 3600 * 1000);
  const homQua = new Date(d.getTime() - 24 * 3600 * 1000);
  // Ngày dạng 2026-12-18, giống maNgay trong app
  return { gio: d.getUTCHours(), ngay: d.toISOString().slice(0, 10), homQua: homQua.toISOString().slice(0, 10) };
}

async function main() {
  const { gio, ngay, homQua } = bayGioVietNam();
  const ds = await db.collection('users')
    .where('nhacHoc.bat', '==', true)
    .where('nhacHoc.gio', '==', gio)
    .get();
  console.log(`${ngay} ${gio}h: ${ds.size} người hẹn nhắc giờ này`);

  for (const nguoi of ds.docs) {
    const ma = (nguoi.get('nhacHoc.ma') || []).filter(Boolean);
    if (ma.length === 0) continue;

    // Hôm nay đã học (có ghi nhật ký) thì không nhắc
    const nhatKy = await nguoi.ref.collection('nhat_ky').doc(ngay).get();
    if (nhatKy.exists && (nhatKy.get('giay') || 0) > 0) continue;

    // Chuỗi ngày học còn giữ được nếu hôm qua có học
    const tk = nguoi.get('thongKeHoc') || {};
    const chuoi = tk.ngayCuoi === homQua ? (tk.chuoiHienTai || 0) : 0;
    const kq = await admin.messaging().sendEachForMulticast({
      tokens: ma,
      notification: {
        title: 'Đến giờ học tiếng Anh rồi',
        body: chuoi > 0
          ? `Hôm nay bạn chưa học. Dành vài phút để giữ chuỗi ${chuoi} ngày nhé!`
          : 'Hôm nay bạn chưa học. Dành vài phút ôn từ vựng nhé!',
      },
      webpush: { fcmOptions: { link: 'https://ung-dung-tieng.web.app/' } },
    });

    const hong = ma.filter((_, i) => {
      const r = kq.responses[i];
      return !r.success && MA_HONG.includes(r.error && r.error.code);
    });
    if (hong.length > 0) {
      await nguoi.ref.update({ 'nhacHoc.ma': admin.firestore.FieldValue.arrayRemove(...hong) });
    }
    console.log(`${nguoi.id}: gửi được ${kq.successCount}, lỗi ${kq.failureCount}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
