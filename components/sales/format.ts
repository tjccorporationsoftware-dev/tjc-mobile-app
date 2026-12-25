// วันที่/เวลา/เงินของจอขาย — วันที่บนสาย = YYYY-MM-DD (ค.ศ.) บนจอ = พ.ศ.
import { useSyncExternalStore } from "react";

export const WD = ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "อาทิตย์"];
export const WD1 = ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"];
export const MO = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
export const MO1 = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

const two = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** เที่ยงวัน กันวันเลื่อนตอนเขตเวลาเปลี่ยน */
export const toDate = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12);
};
export const addDays = (s: string, n: number) => {
  const d = toDate(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
/** 0 = จันทร์ */
export const wdOf = (s: string) => (toDate(s).getDay() + 6) % 7;
export const dayNo = (s: string) => toDate(s).getDate();
export const monthOf = (s: string) => s.slice(0, 7);
export const monthAdd = (m: string, n: number) => {
  const [y, mm] = m.split("-").map(Number);
  const d = new Date(y, mm - 1 + n, 1, 12);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}`;
};
export const monthDays = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  return new Date(y, mm, 0).getDate();
};
/** ธันวาคม 2569 */
export const monthName = (m: string) => `${MO[Number(m.slice(5, 7)) - 1]} ${Number(m.slice(0, 4)) + 543}`;
/** 17 ธ.ค. (คนละปีกับวันนี้ ใส่ปีด้วย) */
export const dM = (s: string, today?: string) => {
  const t = `${dayNo(s)} ${MO1[toDate(s).getMonth()]}`;
  return today && today.slice(0, 4) !== s.slice(0, 4) ? `${t} ${(toDate(s).getFullYear() + 543) % 100}` : t;
};
/** พฤหัสบดี 17 ธันวาคม 2569 */
export const dFull = (s: string) => `${WD[wdOf(s)]} ${dayNo(s)} ${monthName(monthOf(s))}`;

/** เดินทุกนาที ให้ "วันนี้" ขยับเองถ้าเปิดแอปค้างข้ามคืน */
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let cur = ymd(new Date());
export function useToday(): string {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      if (!timer)
        timer = setInterval(() => {
          const n = ymd(new Date());
          if (n !== cur) {
            cur = n;
            subs.forEach((x) => x());
          }
        }, 30000);
      return () => {
        subs.delete(f);
        if (!subs.size && timer) {
          clearInterval(timer);
          timer = null;
        }
      };
    },
    () => cur,
    () => cur,
  );
}
/** วันนี้ / พรุ่งนี้ / เมื่อวาน / ศุกร์ */
export const dayName = (s: string, today: string) =>
  s === today ? "วันนี้" : s === addDays(today, 1) ? "พรุ่งนี้" : s === addDays(today, -1) ? "เมื่อวาน" : WD[wdOf(s)];
/** พรุ่งนี้ 18 ธ.ค. */
export const dayShort = (s: string, today: string) => `${dayName(s, today)} ${dM(s, today)}`;
/** "วันนี้ 14:15 น." · ไกลกว่าพรุ่งนี้ใส่วันที่ด้วย */
export const whenText = (s: string, time: string, today: string) =>
  `${s === today || s === addDays(today, 1) ? dayName(s, today) : dayShort(s, today)}${time ? ` ${time} น.` : ""}`;

export const hhmm = (d = new Date()) => `${two(d.getHours())}:${two(d.getMinutes())}`;
/** "YYYY-MM-DD HH:MM:SS" หรือ "HH:MM" → HH:MM */
export const timeOf = (s: string) => (s.length > 8 ? s.slice(11, 16) : s.slice(0, 5));

const com = (t: string) => t.replace(/\B(?=(\d{3})+$)/g, ",");
export const money = (n: number) => {
  const p = n.toFixed(2).split(".");
  return `${com(p[0])}.${p[1]}`;
};
export const num = (t: string) => parseFloat(t.replace(/,/g, "")) || 0;
/** จัดรูปตัวเลขระหว่างพิมพ์: ใส่ลูกน้ำให้ ทศนิยมไม่เกิน 2 */
export const typeMoney = (t: string, max = 7) => {
  const p = t.replace(/[^\d.]/g, "").split(".");
  return com(p[0].replace(/^0+(?=\d)/, "").slice(0, max)) + (p.length > 1 ? `.${p[1].slice(0, 2)}` : "");
};
/** ยอดเดิมใส่กลับในช่องกรอก: 1250.5 → 1,250.50 · 800 → 800 */
export const moneyIn = (n: number, max = 7) => typeMoney(Number.isInteger(n) ? String(n) : n.toFixed(2), max);
/** 820 ม. / 1.5 กม. */
export const distText = (m: number) => (m < 1000 ? `${Math.round(m)} ม.` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} กม.`);

/** บรรทัดใต้ชื่อลูกค้า: ไม่ได้ตั้งชื่องาน = ระบบใช้ชื่อลูกค้าแทน ห้ามโชว์ซ้ำ */
export const jobText = (p: { title: string; detail: string; customer: { name: string } }, titleFirst = false) => {
  const t = p.title === p.customer.name ? "" : p.title;
  return (titleFirst ? t || p.detail : p.detail || t) || "ไม่ได้ใส่รายละเอียด";
};
/** แยกชื่อสถานที่กับที่อยู่ที่เก็บต่อกันมา: "ชื่อ 156/19 ถนน..." หรือ "ชื่อ ต.… อ.…" (แยกไม่ได้ = ชื่ออย่างเดียว) */
export const placeParts = (s: string): [string, string] => {
  if (/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(s.trim())) return ["จุดที่ปักหมุดไว้", ""]; // งานนอกแผนเก็บเป็นพิกัดล้วน
  const plus = s.trim().match(/^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3},?\s*(.*)$/); // รหัสจุดของ Google อ่านไม่รู้เรื่อง
  if (plus) return ["จุดที่ปักหมุดไว้", plus[1]];
  // จุดที่ไม่มีชื่อสถานที่ขึ้นต้นด้วยที่อยู่เลย ("เลขที่ 311 อำเภอ...") ตัดที่ตำบล/อำเภอ ไม่งั้นชื่อเหลือแค่คำว่า "เลขที่"
  const m = /^(\d|เลขที่|หมู่|ม\.|ซอย|ซ\.|ถนน|ถ\.)/.test(s.trim())
    ? s.trim().match(/^(.{3,}?)\s+((?:ตำบล|ต\.|แขวง|อำเภอ|อ\.|เขต|จังหวัด|จ\.).*)$/)
    : s.trim().match(/^(.{3,}?)\s+((?:\d+[\d/-]*\s|เลขที่|หมู่|ม\.\s?\d|ซอย|ซ\.|ถนน|ถ\.|ตำบล|ต\.|แขวง|อำเภอ|อ\.|เขต|จังหวัด|จ\.).*)$/);
  return m ? [m[1], m[2]] : [s.trim(), ""];
};
