// service/salesApi.ts — ตัวเรียก API ระบบงานขาย (mobile_api/modules/sales_API_mobile.php)
//   ข้อตกลงทั้งหมดอยู่ที่ tjc-api/mobile_api/docs/README_sales.md
//   ต่างจาก API อื่นของแอป: ยืนยันตัวด้วย token (X-TJC-Token) เซิร์ฟเวอร์ไม่อ่าน user_id จากแอป
import axios from "axios";
import { API_MODULES } from "../constants/config";
import { getSalesToken } from "./salesToken";

export type Person = { id: number; name: string; avatar: string };
export type Stage = { id: number; name: string; kind: "open" | "won" | "lost" };
export type Leave = "" | "sick" | "personal" | "vacation";
export type Deal = {
  id: number;
  title: string;
  customer: { id: number; name: string };
  stage_id: number;
  stage: string;
  opened_at: string;
  last_visit: { date: string; summary: string } | null;
  visits: number;
  is_legacy: boolean;
  place: string;
  lat: number | null;
  lng: number | null;
  photo: string;
};
export type Plan = {
  id: number;
  date: string;
  time: string;
  stage_id: number | null;
  stage: string;
  customer: { id: number | null; name: string };
  deal: { id: number; title: string; status: string } | null;
  title: string;
  detail: string;
  place: string;
  lat: number | null;
  lng: number | null;
  photo: string;
  state: "wait" | "done" | "missed" | "canceled";
  offplan: boolean;
  seq: number;
  jump: { reason: string; label: string; note: string; at: string } | null;
  moved_from: string;
  owner: Person;
  member: Person | null;
  report_id: number | null;
  report_at: string;
  claim_id: number | null;
  can_edit: boolean;
  can_cancel: boolean;
};
export type Photo = { file: string; url: string; at: string; lat: number | null; lng: number | null };
export type Report = {
  id: number;
  plan_id: number;
  date: string;
  at: string;
  summary: string;
  photos: Photo[];
  lat: number | null;
  lng: number | null;
  distance_m: number | null;
  result: "" | "won" | "lost";
  won: { title: string; value: number; detail: string; /** แอดมินผูกกับโครงการแล้ว แก้งานที่ได้ไม่ได้ */ locked?: boolean } | null;
  lost: { reason: string } | null;
  can_edit: boolean;
  edit_until: string;
};
export type Slot = "slip" | "receipt" | "tax" | "other";
export type ClaimFile = { file: string; url: string; name: string; slot: Slot | "doc"; image: boolean };
export type Cat = "fuel" | "hotel" | "other";
export type ClaimItem = { cat: Cat; amount: number; detail: string; files: ClaimFile[] };
export type Expense = {
  id: number;
  no: string;
  date: string;
  total: number;
  state: "pending" | "returned" | "paid";
  return_reason: string;
  reviewed_at: string;
  paid_at: string;
  plans: { id: number; customer: string; title: string; date: string; report_at: string; photo?: string }[];
  items: ClaimItem[];
  version: number;
  can_edit: boolean;
};
export type Customer = {
  id: number;
  name: string;
  province: string;
  place: string;
  lat: number | null;
  lng: number | null;
  open_deals: { id: number; title: string }[];
};
export type Boot = {
  me: Person;
  today: string;
  stages: Stage[];
  lost_reasons: string[];
  /** เหตุผลยกเลิกแผน ข้อสุดท้ายให้พิมพ์เอง (เซิร์ฟเวอร์รุ่นก่อนไม่มี) */
  cancel_reasons?: string[];
  jump_reasons: { code: string; label: string }[];
  pin_radius_m: number;
};
export type UpFile = { uri: string; name: string; type: string };

/** ข้อผิดพลาดที่เซิร์ฟเวอร์ตอบมา (message พร้อมขึ้นจอ) · code "net" = ติดต่อเซิร์ฟเวอร์ไม่ได้ */
export class SalesError extends Error {
  code: string;
  data: any;
  constructor(code: string, message: string, data: any = {}) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

const URL_SALES = `${API_MODULES}/sales_API_mobile.php`;

let onAuthLost: (() => void) | null = null;
/** จอขายลงทะเบียนไว้: token หมดอายุ/ไม่มี token → ขึ้นป๊อปอัพให้เข้าสู่ระบบใหม่ */
export function setSalesAuthHandler(fn: (() => void) | null) {
  onAuthLost = fn;
}

/** ส่งไม่ถึงเซิร์ฟเวอร์เพราะไฟล์ถูกอ่านไปแล้ว */
const unsent = (e: any) => /stream closed/i.test(String(e?.request?._response ?? ""));
async function call<T>(method: "GET" | "POST", action: string, params?: Record<string, any>, body?: () => FormData): Promise<T> {
  const token = await getSalesToken();
  if (!token) {
    onAuthLost?.();
    throw new SalesError("auth", "เข้าสู่ระบบอีกครั้งเพื่อใช้งานต่อ");
  }
  let data: any;
  // ฟอร์มที่เปิดค้างไว้ การเชื่อมต่อเดิมถูกเซิร์ฟเวอร์ปิดไปแล้ว Android ลองส่งซ้ำเองแต่ไฟล์รูปถูกอ่านไปแล้ว จึงล้มด้วย "Stream Closed"
  // ก่อนถึงเซิร์ฟเวอร์ · สร้างฟอร์มใหม่แล้วส่งอีกครั้งได้เลย (แต่ละครั้งทิ้งการเชื่อมต่อเก่าไป 1 เส้น)
  for (let left = 5; ; left--) {
    try {
      const form = body?.();
      const res = await axios.request({
        url: URL_SALES,
        method,
        params: { action, ...(params || {}) },
        data: form,
        timeout: form ? 90000 : 20000, // ส่งรูปบนเน็ตช้าใช้เวลานาน
        headers: { "X-TJC-Token": token, ...(form ? { "Content-Type": "multipart/form-data" } : {}) },
      });
      data = res.data;
      break;
    } catch (e: any) {
      if (left && unsent(e)) continue;
      throw new SalesError("net", "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }
  }
  if (data?.status === "success") return data as T;
  const code = String(data?.code || "error");
  if (code === "auth") onAuthLost?.();
  throw new SalesError(code, String(data?.message || "เซิร์ฟเวอร์ตอบกลับไม่ถูกต้อง"), data || {});
}

/** ค่า undefined/null ไม่ส่ง · อาร์เรย์ส่งเป็น key[] */
function formOf(o: Record<string, any>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) v.forEach((x) => f.append(`${k}[]`, x as any));
    else f.append(k, typeof v === "object" ? (v as any) : String(v));
  }
  return f;
}
const get = <T,>(action: string, params?: Record<string, any>) => call<T>("GET", action, params);
const post = <T,>(action: string, o: Record<string, any>) => call<T>("POST", action, undefined, () => formOf(o));

/** สุ่ม 1 ครั้งต่อ 1 ฟอร์ม ส่งซ้ำด้วยค่าเดิม = เซิร์ฟเวอร์ไม่สร้างซ้ำ */
export const newClientKey = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;

export type DayMark = { total: number; done: number; leave: Leave };
export type DayData = { date: string; plans: Plan[]; leave: Leave };
export type PlanInput = {
  id?: number;
  client_key?: string;
  date: string;
  time: string;
  stage_id: number;
  deal_id?: number;
  customer_id?: number;
  customer_name?: string;
  new_deal?: 1;
  title?: string;
  detail?: string;
  place: string;
  lat?: number | null;
  lng?: number | null;
};
export type ReportInput = {
  plan_id?: number;
  offplan?: 1;
  client_key: string;
  summary: string;
  photo_file: UpFile[];
  photo_at: string[];
  photo_lat: string[];
  photo_lng: string[];
  keep_photo?: string[];
  lat?: number;
  lng?: number;
  result: "" | "won" | "lost";
  won_title?: string;
  won_value?: string;
  won_detail?: string;
  lost_reason?: string;
  lost_note?: string;
};

export const salesApi = {
  boot: () => get<Boot>("boot"),
  day: (date: string) => get<DayData>("day", { date }),
  days: (from: string, to: string) =>
    get<{ days: Record<string, DayMark> }>("days", { from, to }),
  /** แผนของฉันหลายวันในครั้งเดียว (ไม่เกิน 62 วัน) */
  plans: (from: string, to: string) => get<{ plans: Plan[] }>("plans", { from, to }),
  plan: (id: number) =>
    get<{ plan: Plan; report: Report | null; last_visit: { date: string; summary: string; who: string } | null }>("plan", { id }),
  myDeals: (q: string) => get<{ deals: Deal[]; total: number }>("my_deals", { q, limit: 50, offset: 0 }),
  customers: (q: string) => get<{ customers: Customer[] }>("customers", { q }),
  expenses: (month: string) => get<{ expenses: Expense[]; total: number }>("expenses", { month }),
  expense: (id: number) => get<{ expense: Expense }>("expense", { id }),

  planSave: (o: PlanInput) => post<{ plan: Plan }>("plan_save", o),
  planMove: (o: { id: number; date: string; time: string; reason: string }) => post<{ plan: Plan }>("plan_move", o),
  planCancel: (id: number, reason: string) => post<object>("plan_cancel", { id, reason }),
  planOrder: (o: {
    date: string;
    ids: string;
    jump_plan?: number;
    reason?: string;
    note?: string;
    move_plan?: number;
    move_date?: string;
    move_time?: string;
  }) => post<{ plans: Plan[] }>("plan_order", o),
  dayStatus: (o: { date: string; status: Leave }) => post<object>("day_status", o),
  reportSave: (o: ReportInput & Partial<PlanInput>) => post<{ report: Report; plan: Plan }>("report_save", o),
  expenseSave: (o: {
    id?: number;
    version?: number;
    client_key: string;
    date: string;
    plan_ids: string;
    items: string;
    file: UpFile[];
    file_ref: string[];
  }) => post<{ expense: Expense }>("expense_save", o),
  expenseDelete: (id: number, version: number) => post<object>("expense_delete", { id, version }),
  logout: () => post<object>("logout", {}),
};
