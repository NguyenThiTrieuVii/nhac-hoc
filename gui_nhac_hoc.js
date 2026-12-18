// Gửi thông báo nhắc học đúng giờ hẹn.
// GitHub Actions tự khởi động file này 30 phút một lần (phút 10 và 40, xem .github/workflows/nhac_hoc.yml).
// Mỗi lượt xem trong 45 phút tới có ai hẹn nhắc không, rồi chờ tới đúng phút hẹn mới gửi.
// Các lượt gối lên nhau 15 phút: lượt sau có khởi động trễ thì lượt trước vẫn đang chờ và gửi đúng giờ.
// Trong lúc chờ, cứ 2 phút đọc lại những người vừa bật / đổi giờ (theo nhacHoc.capNhat, chỉ tốn lượt đọc
// cho người vừa đổi): đặt giờ sát mấy cũng được gửi đúng giờ ngay từ hôm đó.
// Trước khi gửi, ghi nhacHoc.daGui = ngày (trong một giao dịch) nên hai lượt chạy cùng lúc không gửi trùng.
// Người học chọn giờ trong app: nhacHoc.phut = số phút từ 0 giờ, giờ Việt Nam.
// Khóa dịch vụ Firebase nằm trong GitHub Secrets (KHOA_FIREBASE), không bao giờ để trong code.
const admin = require('firebase-admin');

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.KHOA_FIREBASE)) });
const db = admin.firestore();

const PHUT = 60 * 1000;
const NGAY = 24 * 60 * PHUT;
const LECH_VN = 7 * 60 * PHUT;   // giờ Việt Nam = UTC + 7
const CUA_SO = 45 * PHUT;        // canh giờ cho 45 phút tới
const TRE_TOI_DA = 180 * PHUT;   // quá giờ hẹn hơn 3 tiếng (GitHub bỏ lượt, vừa bật lúc khuya...) thì để mai
const DOC_LAI = 2 * PHUT;        // trong lúc chờ, 2 phút đọc lại người vừa đổi giờ một lần

// Mã máy không còn dùng được (gỡ app, xóa dữ liệu trình duyệt...): xóa khỏi hồ sơ
const MA_HONG = [
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
];

/// Ngày (giờ Việt Nam) của một thời điểm, dạng 2026-12-18 giống maNgay trong app
const maNgay = (luc) => new Date(luc + LECH_VN).toISOString().slice(0, 10);
const chuGio = (luc) => new Date(luc + LECH_VN).toISOString().slice(11, 16);
const ngu = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

function phutHen(nh) {
  if (typeof nh.phut === 'number') return nh.phut;
  if (typeof nh.gio === 'number') return nh.gio * 60; // bản cũ chỉ lưu giờ
  return null;
}

/// Các lần cần nhắc của những hồ sơ trong [ds], trong khoảng [bây giờ - 3 tiếng, hết lượt chạy]
function lichCua(ds, bayGio, hetLuot) {
  const nuaDemVN = Math.floor((bayGio + LECH_VN) / NGAY) * NGAY - LECH_VN; // 0 giờ hôm nay (giờ VN), tính theo UTC
  const lich = [];
  for (const nguoi of ds.docs) {
    const nh = nguoi.get('nhacHoc') || {};
    if (nh.bat !== true) continue;
    const hen = phutHen(nh);
    if (hen === null) continue;
    // Xét cả hôm qua, hôm nay, ngày mai cho trường hợp qua nửa đêm
    for (const lechNgay of [-1, 0, 1]) {
      const luc = nuaDemVN + lechNgay * NGAY + hen * PHUT;
      if (luc < bayGio - TRE_TOI_DA || luc > hetLuot) continue;
      const ngay = maNgay(luc);
      if (nh.daGui === ngay) continue;
      lich.push({ ref: nguoi.ref, hen, luc, ngay });
    }
  }
  return lich;
}

/// Giữ chỗ lần nhắc này: ghi daGui trong một giao dịch. Trả về dữ liệu hồ sơ, hoặc null nếu
/// lượt khác đã giữ, người học đã tắt nhắc hoặc đã đổi giờ (lượt sau sẽ lo giờ mới).
async function giuCho(muc) {
  return db.runTransaction(async (gd) => {
    const s = await gd.get(muc.ref);
    const nh = s.get('nhacHoc') || {};
    if (nh.bat !== true || nh.daGui === muc.ngay || phutHen(nh) !== muc.hen) return null;
    gd.update(muc.ref, { 'nhacHoc.daGui': muc.ngay });
    return s.data();
  });
}

async function guiMot(muc) {
  const d = await giuCho(muc);
  if (!d) return;
  const id = muc.ref.id;

  // Hôm đó đã học (có ghi nhật ký) thì không nhắc
  const nhatKy = await muc.ref.collection('nhat_ky').doc(muc.ngay).get();
  if (nhatKy.exists && (nhatKy.get('giay') || 0) > 0) {
    console.log(`${id}: ${muc.ngay} đã học, không nhắc`);
    return;
  }

  const ma = ((d.nhacHoc && d.nhacHoc.ma) || []).filter(Boolean);
  if (ma.length === 0) return;

  // Chuỗi ngày học còn giữ được nếu hôm trước có học
  const tk = d.thongKeHoc || {};
  const chuoi = tk.ngayCuoi === maNgay(muc.luc - NGAY) ? (tk.chuoiHienTai || 0) : 0;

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
    await muc.ref.update({ 'nhacHoc.ma': admin.firestore.FieldValue.arrayRemove(...hong) });
  }
  console.log(`${id}: hẹn ${chuGio(muc.luc)}, gửi lúc ${chuGio(Date.now())}: được ${kq.successCount}, lỗi ${kq.failureCount}`);
}

async function main() {
  const batDau = Date.now();
  const hetLuot = batDau + CUA_SO;
  const lich = new Map(); // khóa: mã người + ngày + giờ hẹn (thêm trùng thì bỏ qua)
  const them = (ds) => {
    let n = 0;
    for (const m of lichCua(ds, Date.now(), hetLuot)) {
      const khoa = `${m.ref.id}|${m.ngay}|${m.hen}`;
      if (!lich.has(khoa)) {
        lich.set(khoa, m);
        n++;
      }
    }
    return n;
  };

  // Lần đầu: đọc mọi người đang bật nhắc
  let lanDoc = admin.firestore.Timestamp.now();
  them(await db.collection('users').where('nhacHoc.bat', '==', true).get());
  console.log(`Bắt đầu ${maNgay(batDau)} ${chuGio(batDau)}: ${lich.size} lần nhắc trong 45 phút tới`);
  let docLaiLuc = Date.now() + DOC_LAI;

  while (Date.now() < hetLuot) {
    // Gửi những lần đã tới giờ
    const toiGio = [...lich.values()].filter((m) => m.luc <= Date.now()).sort((a, b) => a.luc - b.luc);
    for (const muc of toiGio) {
      lich.delete(`${muc.ref.id}|${muc.ngay}|${muc.hen}`);
      try {
        await guiMot(muc);
      } catch (e) {
        console.error(`${muc.ref.id}: lỗi`, e);
      }
    }

    // Đọc lại những người vừa bật / đổi giờ (lùi 1 phút cho chắc, trùng thì Map tự bỏ)
    if (Date.now() >= docLaiLuc) {
      const tu = admin.firestore.Timestamp.fromMillis(lanDoc.toMillis() - PHUT);
      lanDoc = admin.firestore.Timestamp.now();
      const moi = them(await db.collection('users').where('nhacHoc.capNhat', '>', tu).get());
      if (moi > 0) console.log(`${chuGio(Date.now())}: thêm ${moi} lần nhắc vừa đặt`);
      docLaiLuc = Date.now() + DOC_LAI;
    }

    // Ngủ tới lần gửi kế tiếp hoặc lần đọc lại kế tiếp, cái nào tới trước
    const ke = Math.min(docLaiLuc, ...[...lich.values()].map((m) => m.luc), hetLuot);
    await ngu(ke - Date.now());
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
