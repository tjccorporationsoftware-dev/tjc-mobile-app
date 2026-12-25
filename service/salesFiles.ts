// service/salesFiles.ts — ลิงก์รูปหน้างาน สลิป ใบเสร็จ ของงานขาย สำหรับหน้าจอเดิมที่ต่อลิงก์จากชื่อไฟล์เอง
//   เซิร์ฟเวอร์ตรวจสิทธิ์ก่อนเปิดไฟล์งานขาย (tjc-api/sales_file.php) จึงต้องแนบบัตรผ่าน ?p=
//   บัตรผ่านขอจาก sales_API_mobile.php?action=file_pass ด้วย token ที่ได้ตอนล็อกอิน · จอขายใหม่ได้ลิงก์ที่มีลายเซ็นจาก API อยู่แล้ว ไม่ต้องใช้ไฟล์นี้
import AsyncStorage from "@react-native-async-storage/async-storage";
import axios from "axios";
import { API_MODULES } from "../constants/config";
import { getSalesToken } from "./salesToken";

const KEY = "tjc_sales_file_pass";
/** ชื่อไฟล์งานขายใน uploads/ ชุดเดียวกับ SALES_FILE_RE ฝั่งเซิร์ฟเวอร์ */
const SALES_FILE = /^(site|exp|slip)_\d{14}_[0-9a-f]{8,12}\.(jpe?g|png|webp|gif|heic|heif|pdf)$/i;
let pass = "";
let asked: Promise<void> | null = null;

// บัตรผ่านเดิมในเครื่อง ใช้ได้ทันทีตอนเปิดแอป ก่อนขอใบใหม่เสร็จ
AsyncStorage.getItem(KEY).then((v) => { if (v && !pass) pass = v; }).catch(() => {});

/** ขอบัตรผ่านใหม่หลังล็อกอิน (เรียกซ้ำได้ ขอจริงครั้งเดียว) · ขอไม่ได้ = ใช้ใบเดิมต่อ */
export function loadFilePass(): Promise<void> {
  asked ??= (async () => {
    const token = await getSalesToken();
    if (!token) return;
    try {
      const res = await axios.get(`${API_MODULES}/sales_API_mobile.php`, { params: { action: "file_pass" }, headers: { "X-TJC-Token": token }, timeout: 20000 });
      const p = String(res.data?.pass || "");
      if (res.data?.status === "success" && /^\d+\.\d{13}\.[0-9a-f]{32}$/.test(p)) {
        pass = p;
        await AsyncStorage.setItem(KEY, p);
      }
    } catch {
      asked = null; // เน็ตหลุด ให้ลองใหม่ครั้งหน้า
    }
  })();
  return asked;
}

/** ออกจากระบบ: ทิ้งบัตรผ่าน */
export async function clearFilePass(): Promise<void> {
  pass = "";
  asked = null;
  await AsyncStorage.removeItem(KEY).catch(() => {});
}

/** ลิงก์ไฟล์ใน uploads/ · ถ้าเป็นไฟล์งานขายแนบบัตรผ่าน ไฟล์อื่นคืนลิงก์เดิม */
export function withPass(url: string): string {
  if (!pass || !url) return url;
  const m = /\/uploads\/([^/?#]+)(\?[^#]*)?$/.exec(url);
  if (!m) return url;
  let name = m[1];
  try {
    name = decodeURIComponent(name);
  } catch {
    return url;
  }
  if (!SALES_FILE.test(name)) return url;
  return url + (m[2] ? "&" : "?") + "p=" + pass;
}
