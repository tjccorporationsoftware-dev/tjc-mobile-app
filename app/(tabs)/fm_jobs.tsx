// app/(tabs)/fm_jobs.tsx
// ตารางงานขนส่ง (Fleet Schedule) — คนขับ → รายการงาน (accordion)
// อ้างอิง fm_jobs.php + fm_job_form.php + api_fm.php (ดู docs/FleetSchedule_Spec.md)
// 20 พ.ย. 69 อัปเดตตามเว็บ: หน้างาน (ค้น/ดึงข้อมูล) · บริษัท · วันที่ขึ้นของ · ลิงก์ GPS 2 ช่อง · รถหลายคันต่อเที่ยว (trip_key)
//   · ช่องของส่ง (ใบส่งของของรอบที่ผูก · แตะเปิดหน้าคนขับ) · คัดลอกจากงานเดิม · รูปหลักฐานหลายรูป · อัปเดตเองเมื่อมีคนแก้ (schedule_stamp)
//   แอปไม่มี session เว็บ → ส่ง app_user_id ทุกคำขอ (ลงชื่อผู้บันทึก/ผู้แจ้งแพลน + ค้นหน้างาน)

import { FontAwesome5, Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import axios from "axios";
import { requireOptionalNativeModule } from "expo";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  NativeModules,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  ToastAndroid,
  TouchableOpacity,
  TurboModuleRegistry,
  useColorScheme,
  View,
} from "react-native";

import {
  DateField,
  formatShortThaiDate,
  formatShortThaiDateTime,
  TimeField,
} from "../../components/DateTimeField";
import { API_BASE, IMG_BASE_URL } from "../../constants/config";
import { captureRef } from "react-native-view-shot";
import { useAuth } from "../_layout";

// ------------------------------------------------------------------
// ค่าคงที่: สถานะงาน + สี (ตาม spec ข้อ 1 · คำเดียวกับเว็บ)
// ------------------------------------------------------------------
const STATUS_ORDER = ["pending", "in_progress", "completed", "failed"] as const;
type JobStatus = (typeof STATUS_ORDER)[number];

const STATUS_META: Record<
  JobStatus,
  { label: string; short: string; color: string }
> = {
  pending: { label: "⏳ รอดำเนินการ", short: "รอดำเนินการ", color: "#f59e0b" },
  in_progress: { label: "🚚 กำลังส่ง", short: "กำลังส่ง", color: "#0ea5e9" },
  completed: { label: "✅ เสร็จสิ้น", short: "เสร็จสิ้น", color: "#10b981" },
  failed: { label: "❌ ส่งพลาด", short: "ส่งพลาด", color: "#ef4444" },
};

const COLORS = {
  light: {
    bg: "#f1f5f9",
    bgSecondary: "#f8fafc",
    card: "#ffffff",
    text: "#1e293b",
    textSecondary: "#64748b",
    border: "#e2e8f0",
    primary: "#3b82f6",
    overlay: "rgba(0,0,0,0.5)",
    ok: "#047857",
    okBg: "#dcf5e8",
    warn: "#a64b06",
    warnBg: "#fdf1d8",
    bad: "#b91c1c",
    badBg: "#fdeaea",
    info: "#1d4ed8",
    infoBg: "#e3ebff",
  },
  dark: {
    bg: "#0f172a",
    bgSecondary: "#1e293b",
    card: "#1e293b",
    text: "#f1f5f9",
    textSecondary: "#cbd5e1",
    border: "#334155",
    primary: "#60a5fa",
    overlay: "rgba(0,0,0,0.7)",
    ok: "#6ee7b7",
    okBg: "#123a2c",
    warn: "#fbbf24",
    warnBg: "#3a2a0d",
    bad: "#fca5a5",
    badBg: "#3d1515",
    info: "#93c5fd",
    infoBg: "#172554",
  },
};

const STAMP_MS = 20000; // ถามว่ามีคนแก้ตารางไหมทุก 20 วิ (เหมือนเว็บ)
const PROOF_BATCH = 5; // ส่งรูปหลักฐานครั้งละไม่เกิน 5 รูป (เซิร์ฟเวอร์ต่อท้ายรูปเดิมทุกครั้ง)

// ------------------------------------------------------------------
// Helper วันเวลา
// ------------------------------------------------------------------
const pad = (n: number) => String(n).padStart(2, "0");

// คืนค่ารูปแบบ YYYY-MM-DD HH:MM:SS (โซนเวลาเครื่อง = เวลาไทย)
const toMysqlDateTime = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

const parseDateTime = (s?: string | null): Date | null => {
  if (!s) return null;
  // รองรับ "YYYY-MM-DD HH:MM:SS" (แปลง space เป็น T กัน iOS งอแง)
  const iso = s.includes("T") ? s : s.replace(" ", "T");
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
};

const dateKeyOf = (s?: string | null) => (s ? String(s).substring(0, 10) : "");

// ยังไม่รู้เวลา = เก็บ 00:00:00 ของวันนั้น (เหมือนเว็บ 24 พ.ย. 69) แสดง "ไม่ระบุเวลา"
const NO_TIME = "00:00:00";
const hasTime = (s?: string | null) => !!s && String(s).length >= 16 && String(s).substring(11, 16) !== "00:00";
const formatTime = (s?: string | null) => (hasTime(s) ? String(s).substring(11, 16) + " น." : "ไม่ระบุเวลา");
const formatStart = (s?: string | null) =>
  !s || hasTime(s) ? formatShortThaiDateTime(s) : `${formatShortThaiDate(String(s).slice(0, 10))} ไม่ระบุเวลา`;

// จุดรับของ (เหมือนเว็บ 25 พ.ย. 69 · includes/fm_pickup.php): รับที่คลัง / รับที่อื่น · งานก่อนมีปุ่มดูจากข้อความ (ว่าง/ขีด/มีคำว่าคลัง = รับที่คลัง)
type Pickup = "warehouse" | "other";
const pickupOf = (job: { pickup_kind?: string | null; origin?: string | null }): Pickup => {
  const kind = String(job.pickup_kind || "").trim();
  if (kind) return kind === "other" ? "other" : "warehouse";
  const text = String(job.origin || "").trim();
  return !text || text === "-" || text.includes("คลัง") ? "warehouse" : "other";
};
// ข้อความคลังที่งานเดิมพิมพ์ไว้เอง: บริษัทเดิม = คงข้อความเดิม (เหมือน pickupKept ของเว็บ)
const keptWarehouse = (job?: Job | null): { text: string; company: number | null } => {
  const text = String(job?.origin || "").trim();
  if (!job || pickupOf(job) === "other" || !text || text === "-") return { text: "", company: null };
  return { text, company: job.company_id ? Number(job.company_id) : null };
};

// ------------------------------------------------------------------
// รูปหลักฐาน (เก็บหลายรูปคั่นด้วย , ใน jobs.proof_image)
// ------------------------------------------------------------------
const proofBase = () =>
  IMG_BASE_URL.replace(/\/uploads\/?$/, "").replace(/\/$/, "") + "/uploads/proofs/";

const proofUrls = (src?: string | null): string[] =>
  String(src || "")
    .split(",")
    .map((n) => n.trim())
    .filter((n) => n && n !== "null")
    .map((n) =>
      n.startsWith("http")
        ? n
        : proofBase() + encodeURIComponent(n.replace(/^\/?(uploads\/)?(proofs\/)?/, "")),
    );

// ------------------------------------------------------------------
// คัดลอกไป LINE (เหมือนเว็บ fm_jobs.php openLineShare · ผู้ใช้สั่ง 26 พ.ย. 69 · ไม่ใช้ LINE OA)
//   ข้อความ = วันที่ส่ง + ลูกค้า + ภารกิจ · รูป = หลักฐาน (jobs.proof_image) + รูปรวมส่งของสำเร็จของใบส่งของ (api_fm delivery_proof_photos)
//   คัดลอกแยก 2 ปุ่ม (ผู้ใช้สั่ง 26 พ.ย. 69 เอาแชร์ออก): 1. คัดลอกข้อความ 2. คัดลอกรูปภาพ (รูปทุกรูปรวมเป็นภาพเดียว ไม่มีข้อความบนภาพ)
//   expo-clipboard + react-native-view-shot มีเฉพาะแอปที่ build ใหม่ · แอปตัวเก่าที่ได้ OTA = กดค้างที่ข้อความเพื่อคัดลอก (ไม่เด้ง)
// ------------------------------------------------------------------
// คอลัมน์รูปในภาพ (เหมือนเว็บ lineGridCols): 1 รูปเต็มกว้าง · 2/4 รูป = 2 · ไม่เกิน 9 = 3 · มากกว่านั้น = 4
const lineGridCols = (n: number) => (n <= 1 ? 1 : n === 2 || n === 4 ? 2 : n <= 9 ? 3 : 4);
const LINE_SHOT_WIDTH = 360; // ภาพรวม (dp) · เครื่องส่วนใหญ่ได้ ~1080px
const TH_MONTHS_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

const deliveryProofBase = () =>
  IMG_BASE_URL.replace(/\/uploads\/?$/, "").replace(/\/$/, "") + "/uploads/delivery_proofs/";

const lineParseDate = (v?: string | null): Date | null => {
  const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : null;
};

type LineJob = { customer_name?: string; job_desc?: string; do_done_at?: string | null; end_time?: string | null; start_time?: string | null };

// วันที่ส่ง: คนขับบันทึกส่งของ (ใบส่งของ) > เวลาเสร็จงาน > วันเริ่มงาน
const lineShareTextOf = (jobs: LineJob[]) => {
  const pick = (key: "do_done_at" | "end_time" | "start_time") =>
    jobs.map((j) => lineParseDate(j[key])).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0] || null;
  const at = pick("do_done_at") || pick("end_time") || pick("start_time");
  const date = at ? `${at.getDate()} ${TH_MONTHS_SHORT[at.getMonth()]} ${String(at.getFullYear() + 543).slice(-2)}` : "-";
  const job: LineJob = jobs[0] || {};
  return [
    "วันที่ส่ง " + date,
    "ลูกค้า: " + (String(job.customer_name || "").trim() || "-"),
    "ภารกิจ: " + (String(job.job_desc || "").trim() || "-"),
  ].join("\n");
};

// expo-clipboard (native) มีไหม · ไม่มี = null (import ตรง ๆ แล้วแอปตัวเก่าเด้ง เพราะ module เรียก requireNativeModule ตอนโหลด)
const clipboardModule = (): any => {
  try {
    return requireOptionalNativeModule("ExpoClipboard") ? require("expo-clipboard") : null;
  } catch {
    return null;
  }
};
// react-native-view-shot (native) มีไหม (ถ่ายภาพรวม)
const canShot = () => !!(TurboModuleRegistry.get("RNViewShot") || (NativeModules as any).RNViewShot);

// ลิงก์ GPS ที่เปิดได้ (http/https เท่านั้น เหมือนเว็บ)
const gpsUrl = (value?: string | null) => {
  const url = String(value || "").trim();
  return /^https?:\/\/[^\s"'<>]+$/i.test(url) ? url : "";
};

// เลขหน้างานสั้น: 2026-1211 → 1211
const siteNo = (code?: string | null) =>
  String(code || "").replace(/^\d{4}-/, "");

// ------------------------------------------------------------------
// Types
// ------------------------------------------------------------------
interface PartnerVehicle {
  id: number;
  vehicle_text: string;
  is_primary?: number | string;
}
interface Driver {
  id: number;
  name: string;
  category?: string;
  priority?: number;
  default_vehicle_id?: number | null;
  partner_vehicle_text?: string;
  partner_vehicles?: PartnerVehicle[];
  user_id?: number | string | null; // บัญชีผู้ใช้ของคนขับ (พนักงานจัดส่งเปิดหน้า = กรองงานของตัวเอง)
}
interface Vehicle {
  id: number;
  plate_number?: string;
  fleet_number?: string;
}
interface Company {
  id: number;
  label: string;
  name?: string;
  short?: string;
}
// รถไม่ว่างช่วงงานนี้ (api_fm.php car_availability · includes/fm_car_booking.php fcb_busy_cars) — เหมือนฟอร์มเว็บ fm_job_form
//   manual = พนักงานทั่วไปจองในหน้าจองรถ → แดง เลือกไม่ได้ · repair = แจ้งซ่อม → แดง เลือกได้
//   job / sic / crew = ทีมขนส่งใช้รถช่วงนั้น → ส้ม เลือกได้ = ฝากงานไปกับรถคันนั้น + ดึงคนขับ/ผู้ช่วยมาใส่ให้
interface BusyItem {
  kind: string;
  text: string;
  driver_id?: number;
  driver_name?: string;
  assistant_id?: number;
  assistant_name?: string;
}
interface BusyState {
  cars: Record<string, { plate?: string; items: BusyItem[] }>;
  window: { start: string; end: string; text: string } | null;
}
const BUSY_HARD = ["manual", "repair"]; // สีแดง
const BUSY_BLOCK = ["manual"]; // กดเลือกไม่ได้
const isBlocked = (items: BusyItem[]) => items.some((it) => BUSY_BLOCK.includes(it.kind));
// ทีมของรถคันนั้น (งานขนส่ง/รอบส่งของ/พนักงานขนส่งจองเอง ที่มีคนขับหรือผู้ช่วย) · ไม่มี = null
const crewOf = (items: BusyItem[]) =>
  items.find((it) => !BUSY_HARD.includes(it.kind) && (Number(it.driver_id) > 0 || Number(it.assistant_id) > 0)) || null;
// ข้อความใต้ช่องรถของคันที่เลือก (ตรงกับ busyNoteOf ของเว็บ)
const busyNoteOf = (items: BusyItem[], span: string): { level: "hard" | "soft" | "free"; text: string } => {
  const of = (kinds: string[]) => items.filter((it) => kinds.includes(it.kind)).map((it) => it.text);
  const blocked = of(BUSY_BLOCK);
  const repair = of(["repair"]);
  const soft = items.filter((it) => !BUSY_HARD.includes(it.kind)).map((it) => it.text);
  const crew = crewOf(items);
  const parts: string[] = [];
  if (blocked.length) parts.push("ไม่ว่าง: " + blocked.join(" · ") + " · พนักงานจองใช้อยู่ เลือกคันนี้ไม่ได้");
  if (repair.length) parts.push(repair.join(" · "));
  if (soft.length)
    parts.push(
      "ฝากงานไปกับรถคันนี้: " + soft.join(" · ") +
        (crew ? " · ทีม " + [crew.driver_name, crew.assistant_name].filter(Boolean).join(" / ") : ""),
    );
  if (!parts.length) return { level: "free", text: "ว่าง " + span + " · บันทึกแล้วจะจองรถให้" };
  return { level: blocked.length || repair.length ? "hard" : "soft", text: parts.join(" · ") };
};
// ผลจองรถหลังบันทึก (car_booking ของ save_job / update_status)
const bookingResult = (data: any) => {
  const b = data?.car_booking || {};
  return {
    booked: Number(b.booked) || 0,
    warnings: Array.isArray(b.warnings) ? (b.warnings as string[]) : [],
    notices: Array.isArray(b.notices) ? (b.notices as string[]) : [], // ฝากงานไปกับใบจองของพนักงานขนส่ง (ไม่จองซ้อน)
  };
};
interface Job {
  id: number;
  company_id?: number | null;
  company_name?: string;
  customer_name?: string;
  customer_address?: string;
  customer_phone?: string;
  customer_phone2?: string;
  job_desc?: string;
  note?: string;
  origin?: string;
  pickup_kind?: string | null; // warehouse รับที่คลัง · other รับที่อื่น · ว่าง = ดูจากข้อความ
  destination?: string;
  gps_link?: string;
  gps_link_dest?: string;
  driver_id?: number | null;
  assistant_id?: number | null;
  vehicle_id?: number | null;
  partner_vehicle_text?: string;
  start_time?: string;
  end_time?: string | null;
  load_date?: string | null;
  planned_end?: string | null; // สิ้นสุด / คืนรถ (เวลาคืนรถในหน้าจองรถ) · คนละช่องกับ end_time = เวลาเสร็จจริง
  status?: JobStatus;
  cost?: string | number;
  actual_price?: string | number;
  price_note?: string;
  proof_image?: string;
  group_id?: number;
  group_name?: string;
  group_price?: string | number;
  project_id?: number | null;
  project_code?: string | null;
  linked_project_name?: string | null;
  check_round?: number | null;
  trip_key?: string | null;
  // ช่องของส่ง (งานที่ผูกรอบหน้าเช็คของส่ง · ไม่มี = ไม่ผูกรอบ)
  do_no?: string;
  do_lines?: number;
  do_wait?: number;
  do_issue?: number;
  do_done_at?: string | null; // เวลาคนขับบันทึกส่งของ (ใบส่งของ)
}

// รถคันที่ 2 ขึ้นไปของเที่ยว (1 คัน = 1 งาน · job_id = คันเดิมตอนแก้งาน)
interface ExtraCar {
  key: string;
  job_id?: number;
  status?: string;
  driver_id: number | null;
  vehicle_id: number | null;
  partner_vehicle_text: string;
  assistant_id: number | null;
  keep_vehicle_id?: number | null; // รถที่คันนี้บันทึกไว้แล้ว = ไม่ล้างแม้พนักงานจองทับ (ข้อมูลเก่า)
}

interface JobForm {
  id?: number;
  project_id: number | null;
  project_label: string; // ข้อความสถานะหน้างาน
  project_tone: "info" | "ok" | "warn";
  company_id: number | null;
  customer_name: string;
  customer_address: string;
  customer_phone: string;
  customer_phone2: string;
  job_desc: string;
  pickup: Pickup;
  origin: string; // จุดรับของเมื่อรับที่อื่น (รับที่คลัง = ข้อความคลังตามบริษัท · warehouseText)
  destination: string;
  gps_link: string;
  gps_link_dest: string;
  driver_id: number | null;
  assistant_id: number | null;
  vehicle_id: number | null;
  // รถร่วม: เลือกรถที่เชื่อมไว้ (id) หรือ "__new__" พิมพ์เอง + เพิ่มคันใหม่/อัปเดตทับคันเดิม
  pv_choice: string;
  pv_text: string;
  pv_mode: "new" | "update";
  pv_target: string;
  start_time: string; // YYYY-MM-DD HH:MM:SS
  load_date: string; // YYYY-MM-DD หรือ ""
  // สิ้นสุด / คืนรถ (ไม่บังคับ · YYYY-MM-DD HH:MM:SS หรือ "") = เวลาคืนรถในใบจองหน้าจองรถ · ไม่ใส่ = 18:00 ของวันเริ่มงาน
  planned_end: string;
  keep_vehicle_id: number | null; // รถที่งานนี้บันทึกไว้แล้ว = ไม่ล้างแม้พนักงานจองทับ
  note: string;
  // ไม่แสดงในฟอร์ม (เว็บซ่อนไว้) แต่ส่งค่าเดิมกลับตอนแก้งาน ไม่ให้หาย
  cost: string;
  actual_price: string;
}

const NO_PROJECT_TEXT = "ไม่ผูกหน้างาน · บันทึกได้ แต่งานนี้จะไม่ขึ้นหน้าแจ้งจัดงาน";

const emptyForm = (): JobForm => ({
  project_id: null,
  project_label: NO_PROJECT_TEXT,
  project_tone: "info",
  company_id: null,
  customer_name: "",
  customer_address: "",
  customer_phone: "",
  customer_phone2: "",
  job_desc: "",
  pickup: "warehouse",
  origin: "",
  destination: "",
  gps_link: "",
  gps_link_dest: "",
  driver_id: null,
  assistant_id: null,
  vehicle_id: null,
  pv_choice: "",
  pv_text: "",
  pv_mode: "new",
  pv_target: "",
  start_time: toMysqlDateTime(new Date()),
  load_date: "",
  planned_end: "",
  keep_vehicle_id: null,
  note: "",
  cost: "",
  actual_price: "",
});

// รถของคนขับรถร่วม (มีได้หลายคัน · ข้อมูลเก่าเก็บคันเดียว)
const partnerVehiclesOf = (d?: Driver | null): PartnerVehicle[] => {
  if (!d) return [];
  const list = Array.isArray(d.partner_vehicles) ? d.partner_vehicles.slice() : [];
  if (!list.length && d.partner_vehicle_text)
    list.push({ id: 0, vehicle_text: d.partner_vehicle_text, is_primary: 1 });
  return list;
};
const isPartner = (d?: Driver | null) => !!d && d.category === "partner";

// ช่องของส่ง: ข้อความ + โทนสี (เหมือน renderDeliveryCell ของเว็บ)
const deliveryInfo = (job: Job) => {
  if (job.do_no === undefined) return null;
  if (!job.do_no) return { no: "", text: "ยังไม่มีใบส่ง", tone: "muted" as const };
  const total = Number(job.do_lines) || 0;
  const wait = Number(job.do_wait) || 0;
  const issue = Number(job.do_issue) || 0;
  if (wait === 0 && total > 0)
    return issue
      ? { no: job.do_no, text: `ส่งแล้ว · มีปัญหา ${issue} รายการ`, tone: "bad" as const }
      : { no: job.do_no, text: `ส่งครบแล้ว ${total} รายการ`, tone: "ok" as const };
  if (wait < total)
    return { no: job.do_no, text: `บันทึกส่งแล้ว ${total - wait}/${total} รายการ`, tone: "warn" as const };
  return { no: job.do_no, text: `รอคนขับบันทึกส่ง ${total} รายการ`, tone: "warn" as const };
};

let extraSeq = 0;
const newExtraKey = () => `x${++extraSeq}`;

// ==================================================================
// Component หลัก
// ==================================================================
export default function FmJobs() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const colors = isDark ? COLORS.dark : COLORS.light;
  const s = useMemo(() => getStyles(colors), [colors]);
  const router = useRouter();
  const { user } = useAuth();
  const appUserId = user ? String(user.id) : "";

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  // สิทธิ์ปุ่ม เพิ่มงาน / แก้ไข / คัดลอกจากงานเดิม / ลบ ตามหน้ากำหนดสิทธิ์ (เหมือนเว็บ · ผู้ใช้สั่ง 28 พ.ย. 69)
  //   api_fm.php fetch_schedule ส่ง can ตาม app_user_id · ยังโหลดไม่เสร็จ = ซ่อนไว้ก่อน · เซิร์ฟเวอร์ตัวเก่าไม่ส่ง can = ไม่ซ่อน (ตัวเก่าก็ไม่กัน)
  const [can, setCan] = useState({ add: false, edit: false, copy: false, delete: false });
  const copiedFrom = useRef(0); // งานที่คัดลอกมาในฟอร์มงานใหม่ → ส่ง copy_from ให้เซิร์ฟเวอร์เช็คสิทธิ์คัดลอกแทนเพิ่มงาน
  const [provinces, setProvinces] = useState<{ name_th: string }[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [years, setYears] = useState<number[]>([]);

  const [expandedDrivers, setExpandedDrivers] = useState<number[]>([]);

  // Filters
  const [search, setSearch] = useState("");
  const [filterDate, setFilterDate] = useState<string>(""); // YYYY-MM-DD ("" = ทุกวัน)
  const [filterDriverId, setFilterDriverId] = useState<number | null>(null);
  const [filterStatus, setFilterStatus] = useState<JobStatus | "all">("all");
  const [showFilters, setShowFilters] = useState(false);
  const [driverPickerOpen, setDriverPickerOpen] = useState(false);

  // การเลือกงานเพื่อรวมบิล
  const [selectMode, setSelectMode] = useState(false);
  const [selectedJobIds, setSelectedJobIds] = useState<number[]>([]);
  const [groupModal, setGroupModal] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupPrice, setGroupPrice] = useState("");

  // Job modal (เพิ่ม/แก้ไข)
  const [jobModal, setJobModal] = useState(false);
  const [form, setForm] = useState<JobForm>(emptyForm());
  const [extras, setExtras] = useState<ExtraCar[]>([]);
  const [saving, setSaving] = useState(false);
  // รถของเที่ยวตอนเปิดฟอร์มแก้ (cars_same / trip_loaded) · ข้อความคลังของงานเดิม (keptWarehouse)
  const loadedTrip = useRef<Job[]>([]);
  const pickupKept = useRef<{ text: string; company: number | null }>({ text: "", company: null });
  const [projectEdit, setProjectEdit] = useState<boolean | null>(null); // true ผูกอยู่ / false งานเก่าไม่ผูก / null งานใหม่
  const [siteYear, setSiteYear] = useState(new Date().getFullYear() + 543);
  const [siteText, setSiteText] = useState("");
  const [siteResults, setSiteResults] = useState<any[] | null>(null);
  const [siteLoading, setSiteLoading] = useState(false);
  const siteSeq = useRef(0);
  const siteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [copyText, setCopyText] = useState("");
  const [copyInfo, setCopyInfo] = useState("");
  const [openPicker, setOpenPicker] = useState<string | null>(null);
  // รถไม่ว่างช่วงงานนี้ (ตัวเลือกรถบอกคันไม่ว่าง · ช่วงเดียวกับที่บันทึกแล้วจะจองรถให้)
  const [busy, setBusy] = useState<BusyState>({ cars: {}, window: null });
  const busySeq = useRef(0);

  // Complete modal (สถานะ completed)
  const [completeModal, setCompleteModal] = useState(false);
  const [completeJobTarget, setCompleteJobTarget] = useState<Job | null>(null);
  const [completeEndTime, setCompleteEndTime] = useState(toMysqlDateTime(new Date()));
  const [completeProofs, setCompleteProofs] = useState<string[]>([]);
  const [completing, setCompleting] = useState(false);
  const [completeProgress, setCompleteProgress] = useState("");

  // สถานะ dropdown ต่อ 1 การ์ด
  const [statusMenuJobId, setStatusMenuJobId] = useState<number | null>(null);

  // Preview รูปเต็มจอ
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  // Popup รายละเอียดงาน
  const [detailJob, setDetailJob] = useState<Job | null>(null);

  // คัดลอกไป LINE (งานในแถว/เที่ยวนั้น) · รูป = URL บนเซิร์ฟเวอร์ · ภาพรวมวาดในกล่องซ่อนแล้วถ่ายภาพ (react-native-view-shot)
  const [lineJobs, setLineJobs] = useState<Job[] | null>(null);
  const [linePhotos, setLinePhotos] = useState<string[]>([]);
  const [lineLoading, setLineLoading] = useState(false);
  const [lineBusy, setLineBusy] = useState("");
  const [lineStatus, setLineStatus] = useState<{ text: string; bad?: boolean } | null>(null);
  const [lineDone, setLineDone] = useState<string[]>([]); // ปุ่มที่กดคัดลอกแล้ว (ทำจาง)
  const [lineShooting, setLineShooting] = useState(false); // กำลังวาดภาพรวม (กล่องซ่อน)
  const lineShotRef = useRef<React.ComponentRef<typeof View>>(null);
  const lineShotWait = useRef<{ need: number; got: number; done: (() => void) | null }>({ need: 0, got: 0, done: null });

  // อัปเดตอัตโนมัติ (schedule_stamp)
  const stampRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  const modalOpen = jobModal || completeModal || groupModal || !!detailJob || !!previewImage || !!lineJobs;
  const modalOpenRef = useRef(false);
  modalOpenRef.current = modalOpen;

  // ----------------------------------------------------------------
  // โหลดข้อมูล
  // ----------------------------------------------------------------
  const fetchStamp = async (): Promise<string | null> => {
    try {
      const res = await axios.get(`${API_BASE}/api_fm.php`, {
        params: { action: "schedule_stamp", _: Date.now() },
      });
      return res.data && res.data.success === true ? String(res.data.stamp) : null;
    } catch {
      return null; // เน็ตหลุดชั่วคราว ลองรอบถัดไป
    }
  };

  const fetchSchedule = async (silent = false) => {
    try {
      const stamp = await fetchStamp(); // เก็บก่อนดึง (มีคนแก้ระหว่างดึง = รอบหน้าดึงใหม่)
      const res = await axios.get(`${API_BASE}/api_fm.php`, {
        params: { action: "fetch_schedule", app_user_id: appUserId, _: Date.now() },
      });
      const d = res.data || {};
      setCan(
        d.can
          ? { add: !!d.can.add, edit: !!d.can.edit, copy: !!d.can.copy, delete: !!d.can.delete }
          : { add: true, edit: true, copy: true, delete: true },
      );
      const drv: Driver[] = (d.drivers || []).slice();
      drv.sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999));
      setDrivers(drv);
      setVehicles(d.vehicles || []);
      setJobs(d.jobs || []);
      if (stamp !== null) stampRef.current = stamp;
    } catch (e) {
      console.error("fetch_schedule error:", e);
      if (!silent) Alert.alert("ผิดพลาด", "โหลดตารางงานไม่สำเร็จ");
    }
  };

  const fetchProvinces = async () => {
    try {
      const res = await axios.get(`${API_BASE}/api_fm.php`, {
        params: { action: "fetch_provinces" },
      });
      setProvinces(Array.isArray(res.data) ? res.data : res.data?.provinces || []);
    } catch (e) {
      console.log("fetch_provinces error:", e); // ไม่ critical — แค่ทำให้ autocomplete ว่าง
    }
  };

  const fetchMeta = async () => {
    try {
      const res = await axios.get(`${API_BASE}/api_fm.php`, {
        params: { action: "fetch_job_form_meta" },
      });
      if (res.data?.success) {
        setCompanies(res.data.companies || []);
        setYears(res.data.years || []);
        if (res.data.current_year) setSiteYear(Number(res.data.current_year));
      }
    } catch (e) {
      console.log("fetch_job_form_meta error:", e);
    }
  };

  const loadAll = async () => {
    setLoading(true);
    await Promise.all([fetchSchedule(), fetchProvinces(), fetchMeta()]);
    setLoading(false);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchSchedule();
    setRefreshing(false);
  };

  useEffect(() => {
    loadAll();
  }, []);

  // มีคนแก้ตาราง (เว็บ/หน้าเช็คของส่ง/คนขับบันทึกส่ง) → ดึงใหม่เอง · ไม่ดึงตอนเปิดฟอร์ม/ป๊อปอัปอยู่
  useFocusEffect(
    useCallback(() => {
      const check = async () => {
        if (busyRef.current || stampRef.current === null || modalOpenRef.current) return;
        busyRef.current = true;
        try {
          const now = await fetchStamp();
          if (now !== null && now !== stampRef.current && !modalOpenRef.current) await fetchSchedule(true);
        } finally {
          busyRef.current = false;
        }
      };
      check();
      const timer = setInterval(check, STAMP_MS);
      return () => clearInterval(timer);
    }, []),
  );

  // ----------------------------------------------------------------
  // POST helper (FormData) · ทุกคำขอแนบ app_user_id (แอปไม่มี session เว็บ)
  // ----------------------------------------------------------------
  const postForm = async (action: string, fields: Record<string, any>) => {
    const fd = new FormData();
    fd.append("action", action);
    if (appUserId) fd.append("app_user_id", appUserId);
    Object.entries(fields).forEach(([k, v]) => {
      if (v === null || v === undefined) return;
      fd.append(k, typeof v === "number" ? String(v) : v);
    });
    const res = await fetch(`${API_BASE}/api_fm.php?action=${action}`, {
      method: "POST",
      body: fd,
      headers: { Accept: "application/json" },
    });
    const txt = await res.text();
    try {
      return JSON.parse(txt);
    } catch {
      console.log(`ผลลัพธ์ ${action} ไม่ใช่ JSON:`, txt);
      throw new Error("เซิร์ฟเวอร์ตอบกลับผิดรูปแบบ");
    }
  };

  // ----------------------------------------------------------------
  // ข้อความ / การกรอง
  // ----------------------------------------------------------------
  const vehicleById = (id?: number | null) => (id ? vehicles.find((x) => x.id == id) : undefined);
  const vehicleLabel = (id?: number | null) => {
    const v = vehicleById(id);
    if (!v) return "";
    return `${v.fleet_number ? "เบอร์ " + v.fleet_number : ""} ${v.plate_number || ""}`.trim();
  };
  // รถของงาน: รถบริษัท หรือข้อความรถร่วม
  const jobVehicleText = (job: Job) => vehicleLabel(job.vehicle_id) || String(job.partner_vehicle_text || "").trim();

  const driverById = (id?: number | null) => (id ? drivers.find((d) => d.id == id) || null : null);
  const driverName = (id?: number | null) => {
    if (!id) return "-";
    return driverById(id)?.name || "ไม่ระบุ";
  };

  // พนักงานจัดส่ง (role delivery) = ล็อกให้เห็นแค่งานของตัวเอง เลือกคนขับคนอื่นไม่ได้ (ผู้ใช้สั่ง 21 พ.ย. 69)
  //   จับคู่บัญชีด้วย fm_drivers.user_id · ยังไม่ผูกบัญชี = ไม่เห็นงานของใครเลย (-1 ไม่ตรงคนขับคนไหน)
  const isDelivery = String(user?.role || "").trim().toLowerCase() === "delivery";
  const myDriver = useMemo(
    () => drivers.find((x) => x.user_id != null && String(x.user_id) === String(user?.id)) || null,
    [drivers, user?.id],
  );
  const activeDriverId: number | null = isDelivery ? myDriver?.id ?? -1 : filterDriverId;
  const activeFilterCount =
    (filterDate ? 1 : 0) + (!isDelivery && filterDriverId ? 1 : 0) + (filterStatus !== "all" ? 1 : 0);
  const clearFilters = () => {
    setFilterDate("");
    setFilterStatus("all");
    if (!isDelivery) setFilterDriverId(null);
  };
  // พนักงานจัดส่ง: ตัวกรองวันที่เริ่มที่วันนี้ (ผู้ใช้สั่ง 28 พ.ย. 69 เหมือนเว็บ fm_jobs.php) · ใส่ครั้งเดียวตอนรู้ว่าเป็นพนักงานจัดส่ง
  //   ล้างวันที่ / เลือกวันอื่นเองได้ ไม่ใส่ทับ · ล้างตัวกรอง = ทุกวัน
  const myTodayApplied = useRef(false);
  useEffect(() => {
    if (!isDelivery || myTodayApplied.current) return;
    myTodayApplied.current = true;
    const d = new Date();
    setFilterDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  }, [isDelivery]);
  // พนักงานจัดส่ง: กล่องงานของตัวเองกางไว้เลยตอนเปิดหน้า (ผู้ใช้สั่ง 28 พ.ย. 69) · ครั้งเดียวตอนโหลดรายชื่อคนขับแล้ว · แตะหัวกล่องพับเองได้
  const myExpandApplied = useRef(false);
  useEffect(() => {
    if (!isDelivery || !myDriver || myExpandApplied.current) return;
    myExpandApplied.current = true;
    setExpandedDrivers((prev) => (prev.includes(myDriver.id) ? prev : [...prev, myDriver.id]));
  }, [isDelivery, myDriver]);

  // ----------------------------------------------------------------
  // รถไม่ว่าง (เหมือนฟอร์มเว็บ fm_job_form · ผู้ใช้สั่ง 21 พ.ย. 69 "ตรงรถให้รู้ว่าคันไหนไม่ว่าง จองไปแล้ว จะได้ไม่จองทับ")
  //   เลือกรถที่ไม่ว่าง = จ่ายงานเพิ่มให้รถคันนั้น ไม่แย่งรถ · ใบที่พนักงานทั่วไปจอง = เลือกไม่ได้ ("เราดูแค่พนักงานขนส่ง")
  // ----------------------------------------------------------------
  const busyOf = (id?: number | null): BusyItem[] => (id ? busy.cars[String(id)]?.items ?? [] : []);

  // ช่วงเวลาเปลี่ยน (เริ่มงาน/ขึ้นของ/คืนรถ) = ถามรถว่างใหม่ · แก้งาน = ใบจองของรถทุกคันในเที่ยวนี้เองไม่นับ
  useEffect(() => {
    if (!jobModal) {
      busySeq.current++;
      setBusy({ cars: {}, window: null });
      return;
    }
    const seq = ++busySeq.current;
    const timer = setTimeout(async () => {
      try {
        const data = await postForm("car_availability", {
          start_time: form.start_time,
          load_date: form.load_date,
          end_time: form.planned_end,
          job_id: form.id ? String(form.id) : undefined,
        });
        if (seq !== busySeq.current || data?.success !== true) return;
        setBusy({ cars: data.cars && typeof data.cars === "object" ? data.cars : {}, window: data.window || null });
      } catch {
        // ตรวจไม่ได้ = ตัวเลือกรถแบบเดิม
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [jobModal, form.id, form.start_time, form.load_date, form.planned_end]);

  // รถที่พนักงานทั่วไปจองไว้: ค่าที่ระบบใส่ให้เอง (รถประจำคนขับ) หรือเลื่อนเวลาแล้วชน → ล้างแล้วบอก · รถที่งานบันทึกไว้แล้วคงไว้
  const extraVehicleKey = extras.map((c) => `${c.key}:${c.vehicle_id ?? ""}:${c.driver_id ?? ""}`).join(",");
  useEffect(() => {
    if (!jobModal) return;
    const blockedAuto = (id: number | null, keep?: number | null, driverId?: number | null) =>
      !!id && id !== keep && !isPartner(driverById(driverId)) && isBlocked(busyOf(id));
    const cleared: string[] = [];
    if (blockedAuto(form.vehicle_id, form.keep_vehicle_id, form.driver_id)) {
      cleared.push(vehicleLabel(form.vehicle_id));
      setForm((f) => ({ ...f, vehicle_id: null }));
    }
    const bad = extras.filter((c) => blockedAuto(c.vehicle_id, c.keep_vehicle_id, c.driver_id));
    if (bad.length) {
      bad.forEach((c) => cleared.push(vehicleLabel(c.vehicle_id)));
      setExtras((list) => list.map((c) => (bad.some((b) => b.key === c.key) ? { ...c, vehicle_id: null } : c)));
    }
    if (cleared.length) {
      const text = `รถ ${cleared.join(", ")} พนักงานจองใช้อยู่ เลือกรถคันอื่น`;
      if (Platform.OS === "android") ToastAndroid.show(text, ToastAndroid.LONG);
      else Alert.alert("เลือกรถคันอื่น", text);
    }
  }, [jobModal, busy, form.vehicle_id, form.driver_id, extraVehicleKey]);

  // ตัวเลือกรถ: ต่อท้ายว่าติดอะไร · แดง = ไม่ว่าง · ส้ม = มีงาน (ฝากงานได้) · พนักงานจองไว้ = กดไม่ได้ (เว้นคันที่เลือกอยู่)
  const vehicleOptionsFor = (current: number | null) => [
    { value: "", label: "— เลือกรถ —" },
    ...vehicles.map((v) => {
      const items = busyOf(v.id);
      const hard = items.some((it) => BUSY_HARD.includes(it.kind));
      return {
        value: String(v.id),
        label:
          vehicleLabel(v.id) +
          (items.length
            ? ` — ${hard ? "ไม่ว่าง" : "มีงาน"}: ${items[0].text}${items.length > 1 ? ` (+${items.length - 1})` : ""}`
            : ""),
        color: items.length ? (hard ? colors.bad : colors.warn) : undefined,
        disabled: isBlocked(items) && v.id != current,
      };
    }),
  ];

  // ข้อความใต้ช่องรถ: คันที่เลือกติดอะไรช่วงไหน / ว่าง (บันทึกแล้วจองให้) · ยังไม่รู้ช่วงเวลา = ไม่แสดง
  const renderBusyNote = (vehicleId: number | null) => {
    if (!vehicleId || !busy.window) return null;
    const info = busyNoteOf(busyOf(vehicleId), busy.window.text);
    const color = info.level === "hard" ? colors.bad : info.level === "soft" ? colors.warn : colors.ok;
    return <Text style={[s.hint, { color }]}>{info.text}</Text>;
  };

  // เลือกรถที่ทีมขนส่งใช้อยู่ = ฝากงานไปกับรถคันนั้น → คนขับ/ผู้ช่วยของรถคันนั้นมาใส่ในงานนี้ (ตั้งค่าตรง ไม่ผ่าน pickDriver ที่จะเปลี่ยนรถเป็นรถประจำ)
  const crewPatch = (vehicleId: number | null) => {
    const crew = vehicleId ? crewOf(busyOf(vehicleId)) : null;
    if (!crew) return null;
    const valid = (id?: number) => {
      const d = Number(id) > 0 ? driverById(Number(id)) : null;
      return d && !isPartner(d) ? Number(d.id) : null;
    };
    const patch = { driver_id: valid(crew.driver_id), assistant_id: valid(crew.assistant_id) };
    if ((patch.driver_id || patch.assistant_id) && Platform.OS === "android")
      ToastAndroid.show("ฝากงานไปกับรถคันนี้ · ดึงคนขับ/ผู้ช่วยมาให้แล้ว", ToastAndroid.SHORT);
    return patch;
  };
  const pickVehicle = (id: number | null) => {
    const crew = crewPatch(id);
    setForm((f) => ({ ...f, vehicle_id: id, ...(crew || {}) }));
  };
  const pickExtraVehicle = (car: ExtraCar, id: number | null) => {
    const crew = crewPatch(id);
    updateExtra(car.key, { vehicle_id: id, ...(crew || {}) });
  };

  // รถคันอื่นของเที่ยวเดียวกัน (trip_key) + ลำดับคัน (เรียงตามเลขงาน = คันที่ 1, 2, ...)
  const tripOf = (job?: Job | null): Job[] => {
    const key = String(job?.trip_key || "").trim();
    if (!job || !key) return job ? [job] : [];
    return jobs.filter((j) => String(j.trip_key || "").trim() === key).sort((a, b) => Number(a.id) - Number(b.id));
  };
  const tripMates = (job?: Job | null) => tripOf(job).filter((j) => job && j.id !== job.id);

  // ----------------------------------------------------------------
  // คัดลอกไป LINE (ทีละงาน = ทั้งเที่ยว รวมรูปทุกคัน)
  // ----------------------------------------------------------------
  const openLineShare = async (job: Job) => {
    const trip = tripOf(job);
    setLineJobs(trip);
    setLineStatus(null);
    setLineDone([]);
    setLineBusy("");
    setLineShooting(false);
    const urls: string[] = [];
    trip.forEach((j) => proofUrls(j.proof_image).forEach((u) => urls.push(u)));
    setLinePhotos([...new Set(urls)]);
    const dos = [...new Set(trip.map((j) => String(j.do_no || "").trim()).filter(Boolean))];
    if (!dos.length) return;
    setLineLoading(true);
    try {
      const res = await axios.get(`${API_BASE}/api_fm.php`, { params: { action: "delivery_proof_photos", do: dos.join(","), _: Date.now() } });
      if (res.data?.success && Array.isArray(res.data.files))
        res.data.files.forEach((n: string) => urls.push(deliveryProofBase() + encodeURIComponent(n)));
      else setLineStatus({ text: "โหลดรูปส่งของไม่สำเร็จ", bad: true });
    } catch {
      setLineStatus({ text: "โหลดรูปส่งของไม่สำเร็จ", bad: true });
    } finally {
      setLinePhotos([...new Set(urls)]);
      setLineLoading(false);
    }
  };

  const closeLineShare = () => {
    setLineJobs(null);
    setLinePhotos([]);
    setLineBusy("");
    setLineShooting(false);
  };

  const lineMark = (key: string) => setLineDone((list) => (list.includes(key) ? list : [...list, key]));

  // รูปในภาพรวมโหลดเสร็จ (สำเร็จหรือไม่ก็ตาม) ครบแล้วค่อยถ่าย
  const lineShotLoaded = () => {
    const w = lineShotWait.current;
    w.got += 1;
    if (w.got >= w.need && w.done) {
      const done = w.done;
      w.done = null;
      done();
    }
  };

  // 1. คัดลอกข้อความ
  const lineCopyText = async () => {
    const Clipboard = clipboardModule();
    if (!lineJobs || !Clipboard || lineBusy) return;
    try {
      await Clipboard.setStringAsync(lineShareTextOf(lineJobs));
      lineMark("text");
      setLineStatus({ text: "คัดลอกข้อความแล้ว ไปวางในแชท LINE" });
    } catch {
      setLineStatus({ text: "คัดลอกข้อความไม่สำเร็จ", bad: true });
    }
  };

  // 2. คัดลอกรูปภาพ: วาดรูปทุกรูปในกล่องซ่อน → รอรูปโหลด (สูงสุด 15 วิ) → ถ่ายเป็น PNG → คลิปบอร์ด
  const lineCopyImage = async () => {
    const Clipboard = clipboardModule();
    if (!Clipboard || !canShot() || !linePhotos.length || lineBusy) return;
    setLineBusy("กำลังทำภาพ...");
    try {
      await new Promise<void>((resolve) => {
        lineShotWait.current = { need: linePhotos.length, got: 0, done: resolve };
        setLineShooting(true);
        setTimeout(() => {
          if (lineShotWait.current.done === resolve) {
            lineShotWait.current.done = null;
            resolve();
          }
        }, 15000);
      });
      await new Promise((r) => setTimeout(r, 250)); // ให้วาดเสร็จก่อนถ่าย
      const base64 = await captureRef(lineShotRef, { format: "png", result: "base64" });
      await Clipboard.setImageAsync(base64);
      lineMark("img");
      setLineStatus({ text: "คัดลอกรูปภาพแล้ว ไปวางในแชท LINE" });
    } catch {
      setLineStatus({ text: "คัดลอกรูปไม่สำเร็จ", bad: true });
    } finally {
      setLineBusy("");
      setLineShooting(false);
    }
  };

  const jobMatchesFilter = (job: Job) => {
    if (filterStatus !== "all" && job.status !== filterStatus) return false;
    if (filterDate && dateKeyOf(job.start_time) !== filterDate) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = [
        job.customer_name, job.destination, job.origin, job.project_code ? siteNo(job.project_code) : "",
        job.company_name, job.job_desc, job.note, job.partner_vehicle_text, job.do_no,
      ].map((v) => String(v || "")).join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  };

  const sortByStart = (list: Job[]) =>
    list.sort(
      (a, b) =>
        (parseDateTime(b.start_time)?.getTime() || 0) -
        (parseDateTime(a.start_time)?.getTime() || 0),
    );

  // งานของคนขับ 1 คน (จับคู่ทั้ง driver_id และ assistant_id) + ผ่าน filter
  const jobsForDriver = (driverId: number) =>
    sortByStart(
      jobs.filter(
        (j) => (j.driver_id == driverId || j.assistant_id == driverId) && jobMatchesFilter(j),
      ),
    );

  // งานที่ยังไม่มอบหมายคนขับ (เว็บมีตารางแยก) · เสร็จแล้วไม่ต้องแสดง
  const unassignedJobs = useMemo(
    () => sortByStart(jobs.filter((j) => !j.driver_id && j.status !== "completed" && jobMatchesFilter(j))),
    [jobs, search, filterDate, filterStatus],
  );

  // จัดกลุ่มงานตามวัน (วันใหม่ → เก่า)
  const groupByDate = (list: Job[]) => {
    const map: Record<string, Job[]> = {};
    list.forEach((j) => {
      const key = dateKeyOf(j.start_time) || "ไม่ระบุวันที่";
      (map[key] = map[key] || []).push(j);
    });
    return Object.keys(map)
      .sort((a, b) => (a < b ? 1 : -1))
      .map((key) => ({ key, jobs: map[key] }));
  };

  const visibleDrivers = useMemo(() => {
    let list = drivers;
    if (activeDriverId) list = list.filter((d) => d.id == activeDriverId);
    return list;
  }, [drivers, activeDriverId]);

  // ข้อความจุดรับของเมื่อรับที่คลัง: งานเดิมที่พิมพ์ไว้เอง (บริษัทเดิม) คงไว้ · นอกนั้น "คลัง <บริษัท>" · ยังไม่เลือกบริษัท = ว่าง (เซิร์ฟเวอร์ใส่ให้)
  const warehouseText = (companyId: number | null) => {
    if (pickupKept.current.text && pickupKept.current.company === companyId) return pickupKept.current.text;
    const c = companies.find((x) => x.id == companyId);
    const name = c ? String(c.short || c.name || "").trim() : "";
    return name ? "คลัง " + name : "";
  };
  const companyLabel = (id?: number | null) => companies.find((c) => c.id == id)?.label || "";

  // ----------------------------------------------------------------
  // ฟอร์มงาน: เปิด
  // ----------------------------------------------------------------
  const toggleDriver = (id: number) =>
    setExpandedDrivers((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const resetSiteSearch = () => {
    if (siteTimer.current) clearTimeout(siteTimer.current);
    siteSeq.current++;
    setSiteResults(null);
    setSiteLoading(false);
  };

  // ค่าเริ่มของรถเมื่อเลือกคนขับ: รถบริษัท = รถประจำ · รถร่วม = คันหลักที่เชื่อมไว้ (ไม่มี = พิมพ์เอง)
  const vehicleDefaults = (driverId: number | null, savedVehicleId: number | null = null, savedPartnerText = "") => {
    const d = driverById(driverId);
    if (!isPartner(d)) {
      return { vehicle_id: savedVehicleId ?? d?.default_vehicle_id ?? null, pv_choice: "", pv_text: "", pv_mode: "new" as const, pv_target: "" };
    }
    const list = partnerVehiclesOf(d);
    const saved = savedPartnerText.trim();
    const matched = saved ? list.find((v) => String(v.vehicle_text).trim().toLowerCase() === saved.toLowerCase()) : undefined;
    const primary = list.find((v) => Number(v.is_primary) === 1) || list[0];
    const choice = matched ? String(matched.id) : saved ? "__new__" : primary ? String(primary.id) : "__new__";
    return {
      vehicle_id: null,
      pv_choice: choice,
      pv_text: matched ? "" : saved,
      pv_mode: "new" as const,
      pv_target: String((matched || primary || { id: "" }).id),
    };
  };

  const openAddJob = (driverId: number | null = null) => {
    const f = emptyForm();
    Object.assign(f, { driver_id: driverId }, vehicleDefaults(driverId));
    setForm(f);
    setExtras([]);
    loadedTrip.current = [];
    pickupKept.current = keptWarehouse(null);
    setProjectEdit(null);
    setSiteText("");
    setCopyText("");
    setCopyInfo("");
    copiedFrom.current = 0;
    setOpenPicker(null);
    resetSiteSearch();
    setJobModal(true);
  };

  const openEditJob = (job: Job) => {
    copiedFrom.current = 0;
    const linked = !!(job.project_id && job.project_code);
    loadedTrip.current = [job, ...tripMates(job)];
    pickupKept.current = keptWarehouse(job);
    setForm({
      ...emptyForm(),
      id: job.id,
      project_id: linked ? Number(job.project_id) : null,
      project_label: linked
        ? `ผูกหน้างาน ${job.project_code}${job.linked_project_name ? " · " + job.linked_project_name : ""}`
        : NO_PROJECT_TEXT,
      project_tone: linked ? "ok" : "info",
      company_id: job.company_id ? Number(job.company_id) : null,
      customer_name: job.customer_name || "",
      customer_address: job.customer_address || "",
      customer_phone: job.customer_phone || "",
      customer_phone2: job.customer_phone2 || "",
      job_desc: job.job_desc || "",
      pickup: pickupOf(job),
      origin: pickupOf(job) === "other" ? job.origin || "" : "",
      destination: job.destination || "",
      gps_link: job.gps_link || "",
      gps_link_dest: job.gps_link_dest || "",
      driver_id: job.driver_id ? Number(job.driver_id) : null,
      assistant_id: job.assistant_id ? Number(job.assistant_id) : null,
      ...vehicleDefaults(job.driver_id ? Number(job.driver_id) : null, job.vehicle_id ? Number(job.vehicle_id) : null, job.partner_vehicle_text || ""),
      start_time: job.start_time || toMysqlDateTime(new Date()),
      load_date: job.load_date ? String(job.load_date).slice(0, 10) : "",
      planned_end: job.planned_end ? String(job.planned_end).slice(0, 16) + ":00" : "",
      keep_vehicle_id: job.vehicle_id ? Number(job.vehicle_id) : null,
      note: job.note || "",
      cost: job.cost != null ? String(job.cost) : "",
      actual_price: job.actual_price != null ? String(job.actual_price) : "",
    });
    // รถคันอื่นของเที่ยว แก้ในฟอร์มเดียวกัน (เหมือนเว็บ)
    setExtras(
      tripMates(job).map((m) => ({
        key: newExtraKey(),
        job_id: m.id,
        status: m.status,
        driver_id: m.driver_id ? Number(m.driver_id) : null,
        vehicle_id: isPartner(driverById(m.driver_id)) ? null : m.vehicle_id ? Number(m.vehicle_id) : null,
        partner_vehicle_text: isPartner(driverById(m.driver_id)) ? m.partner_vehicle_text || "" : "",
        assistant_id: m.assistant_id ? Number(m.assistant_id) : null,
        keep_vehicle_id: m.vehicle_id ? Number(m.vehicle_id) : null,
      })),
    );
    setProjectEdit(linked);
    setSiteText(linked ? siteNo(job.project_code) : "");
    if (linked) {
      const y = Number(String(job.project_code).split("-")[0]);
      if (y) setSiteYear(y + 543);
    }
    setCopyText("");
    setCopyInfo("");
    setOpenPicker(null);
    resetSiteSearch();
    setJobModal(true);
  };

  // ----------------------------------------------------------------
  // หน้างาน: ค้น (search_projects) + ดึงข้อมูล (fetch_project_wip_info)
  // ----------------------------------------------------------------
  const setProject = (project: { id: number; code: string; name?: string } | null, note = "") =>
    setForm((f) => ({
      ...f,
      project_id: project ? project.id : null,
      project_label: project
        ? `ผูกหน้างาน ${project.code}${project.name ? " · " + project.name : ""}`
        : note || NO_PROJECT_TEXT,
      project_tone: project ? "ok" : note ? "warn" : "info",
    }));

  // แก้ช่องหน้างาน/ปีหลังผูกแล้ว = ยกเลิกการผูก (กันบันทึกผิดหน้างาน) · ลบจนว่าง = ไม่ผูก (งานที่ผูกแล้วต้องเลือกใหม่)
  const onSiteTextChange = (t: string) => {
    setSiteText(t);
    const empty = !t.trim();
    if (empty && projectEdit !== true) {
      setProject(null);
    } else if (form.project_id) {
      setProject(
        null,
        projectEdit === true
          ? "เปลี่ยนหน้างานแล้ว · งานนี้ผูกหน้างานไว้ เลือกหน้างานจากรายการใหม่ก่อนบันทึก"
          : "เปลี่ยนหน้างานแล้ว · เลือกจากรายการเพื่อผูกใหม่ ไม่เลือกก็บันทึกได้ แต่ไม่ขึ้นหน้าแจ้งจัดงาน",
      );
    }
    if (siteTimer.current) clearTimeout(siteTimer.current);
    const q = t.trim();
    if (!(q.length >= 2 || /^\d+$/.test(q))) {
      siteSeq.current++;
      setSiteResults(null);
      return;
    }
    siteTimer.current = setTimeout(() => searchSites(q), 300);
  };

  const searchSites = async (q: string) => {
    const seq = ++siteSeq.current;
    try {
      const res = await axios.get(`${API_BASE}/api_fm.php`, {
        params: { action: "search_projects", q, app_user_id: appUserId },
        validateStatus: () => true,
      });
      if (seq !== siteSeq.current) return; // พิมพ์ต่อแล้ว ผลเก่าทิ้ง
      if (!res.data || res.data.success !== true) throw new Error(res.data?.message || "ค้นหาหน้างานไม่สำเร็จ");
      setSiteResults(Array.isArray(res.data.projects) ? res.data.projects : []);
    } catch (e: any) {
      if (seq !== siteSeq.current) return;
      setSiteResults([]);
      console.log("search_projects:", e?.message);
    }
  };

  // code = รหัสเต็ม (เลือกจากรายการ) · ไม่ส่ง = ปี + เลขที่พิมพ์ (แบบเดิม)
  const fetchSiteInfo = async (code?: string) => {
    const jobNum = code || siteText.trim();
    if (!jobNum) {
      Alert.alert("แจ้งเตือน", "พิมพ์เลขหน้างาน ชื่อลูกค้า หรือชื่อโครงการก่อน");
      return;
    }
    resetSiteSearch();
    setSiteLoading(true);
    try {
      const data = await postForm("fetch_project_wip_info", { year: String(siteYear), job_number: jobNum });
      if (data?.success && data.project_id) {
        setProject({ id: Number(data.project_id), code: data.project_code || jobNum, name: data.project_name || "" });
      } else if (data?.success) {
        setProject(null, "หน้างานเก่า (มีแค่ในข้อมูล WIP) · เติมข้อมูลให้แล้ว บันทึกได้ แต่ไม่ขึ้นหน้าแจ้งจัดงาน");
      } else {
        setProject(null, (data?.message || "ไม่พบหน้างานนี้ในระบบ") + " · บันทึกได้ แต่ไม่ขึ้นหน้าแจ้งจัดงาน");
        return;
      }
      const province = String(data.province || "").trim() || extractProvince(data.address || "");
      setForm((f) => ({
        ...f,
        company_id: data.company_id ? Number(data.company_id) : null,
        customer_name: data.customer || f.customer_name,
        customer_phone: data.phone || f.customer_phone,
        customer_address: data.address || f.customer_address,
        destination: province || f.destination,
      }));
      if (!data.company_id) Alert.alert("ดึงข้อมูลแล้ว", "ไม่พบบริษัทของหน้างานนี้ กรุณาเลือกบริษัท");
    } catch (e: any) {
      Alert.alert("ผิดพลาด", e.message || "ดึงข้อมูลไม่สำเร็จ");
    } finally {
      setSiteLoading(false);
    }
  };

  const pickSite = (p: any) => {
    const [y, no] = String(p.code || "").split("-");
    if (Number(y)) setSiteYear(Number(y) + 543);
    setSiteText(no || p.code);
    fetchSiteInfo(String(p.code));
  };

  // ชื่อจังหวัดจากข้อความที่อยู่ (ยาวก่อนสั้น กันจับจังหวัดที่ชื่อซ้อนกัน)
  const extractProvince = (address: string) => {
    if (!address) return "";
    if (/กรุงเทพ|กทม\./.test(address)) return "กรุงเทพมหานคร";
    const sorted = [...provinces].sort((a, b) => b.name_th.length - a.name_th.length);
    for (const p of sorted) if (p.name_th !== "กรุงเทพมหานคร" && address.includes(p.name_th)) return p.name_th;
    return "";
  };

  // ----------------------------------------------------------------
  // คัดลอกจากงานเดิม (งานใหม่เท่านั้น) · ไม่ก๊อปคนขับ/รถ/วันเวลา/ค่าใช้จ่าย
  // ----------------------------------------------------------------
  const copyCandidates = useMemo(() => {
    const q = copyText.trim().toLowerCase();
    if (!q) return [];
    return jobs
      .filter((j) =>
        [j.project_code, j.customer_name, j.destination, j.origin, j.job_desc, j.customer_address]
          .map((v) => String(v || "")).join(" ").toLowerCase().includes(q),
      )
      .sort((a, b) => String(b.start_time || "").localeCompare(String(a.start_time || "")) || b.id - a.id)
      .slice(0, 10);
  }, [jobs, copyText]);

  const copyJobFrom = (src: Job) => {
    const linked = !!(src.project_id && src.project_code);
    pickupKept.current = keptWarehouse(src);
    setForm((f) => ({
      ...f,
      company_id: src.company_id ? Number(src.company_id) : null,
      customer_name: src.customer_name || "",
      customer_address: src.customer_address || "",
      customer_phone: src.customer_phone || "",
      customer_phone2: src.customer_phone2 || "",
      job_desc: src.job_desc || "",
      pickup: pickupOf(src),
      origin: pickupOf(src) === "other" ? src.origin || "" : "",
      destination: src.destination || "",
      gps_link: src.gps_link || "",
      gps_link_dest: src.gps_link_dest || "",
      note: src.note || "",
    }));
    if (linked) {
      const y = Number(String(src.project_code).split("-")[0]);
      if (y) setSiteYear(y + 543);
      setSiteText(siteNo(src.project_code));
      setProject({ id: Number(src.project_id), code: String(src.project_code), name: src.linked_project_name || "" });
    } else {
      setSiteText("");
      setProject(null);
    }
    setCopyText("");
    copiedFrom.current = src.id;
    setCopyInfo(
      `คัดลอกจาก ${src.project_code ? "หน้างาน " + siteNo(src.project_code) : "งานไม่ผูกหน้างาน"} · ${src.customer_name || "-"} · เลือกคนขับ ผู้ช่วย รถ และวันเวลาเริ่มงานใหม่`,
    );
  };

  // ----------------------------------------------------------------
  // คนขับ / รถ (คันแรก + คันที่ 2 ขึ้นไป)
  // ----------------------------------------------------------------
  const pickDriver = (id: number | null) => {
    setForm((f) => ({ ...f, driver_id: id, ...vehicleDefaults(id) }));
    setOpenPicker(null);
  };

  const addExtra = () =>
    setExtras((list) => [
      ...list,
      { key: newExtraKey(), driver_id: null, vehicle_id: null, partner_vehicle_text: "", assistant_id: null },
    ]);

  const updateExtra = (key: string, patch: Partial<ExtraCar>) =>
    setExtras((list) => list.map((c) => (c.key === key ? { ...c, ...patch } : c)));

  const pickExtraDriver = (car: ExtraCar, id: number | null) => {
    const d = driverById(id);
    if (isPartner(d)) {
      const list = partnerVehiclesOf(d);
      const primary = list.find((v) => Number(v.is_primary) === 1) || list[0];
      updateExtra(car.key, { driver_id: id, vehicle_id: null, partner_vehicle_text: primary?.vehicle_text || "" });
    } else {
      updateExtra(car.key, { driver_id: id, partner_vehicle_text: "", vehicle_id: d?.default_vehicle_id ?? car.vehicle_id });
    }
    setOpenPicker(null);
  };

  // รถร่วมคันแรก: ค่าที่ส่งไปบันทึก (ชื่อรถ / คันที่อ้างถึง / วิธีจัดการข้อมูลรถของคนขับ) · ตรงกับ syncJobPartnerVehicle ของเว็บ
  const partnerPayload = () => {
    const d = driverById(form.driver_id);
    if (!isPartner(d)) return { partner_vehicle_text: "", partner_vehicle_id: "", partner_vehicle_mode: "" };
    if (form.pv_choice !== "__new__") {
      const v = partnerVehiclesOf(d).find((x) => String(x.id) === form.pv_choice);
      return { partner_vehicle_text: v?.vehicle_text || "", partner_vehicle_id: form.pv_choice, partner_vehicle_mode: "existing" };
    }
    const canUpdate = partnerVehiclesOf(d).length > 0;
    const mode = canUpdate ? form.pv_mode : "new";
    return {
      partner_vehicle_text: form.pv_text.trim(),
      partner_vehicle_id: mode === "update" ? form.pv_target : "",
      partner_vehicle_mode: mode,
    };
  };

  // ----------------------------------------------------------------
  // บันทึก
  // ----------------------------------------------------------------
  const ask = (title: string, message: string, ok: string) =>
    new Promise<boolean>((resolve) =>
      Alert.alert(title, message, [
        { text: "กลับไปแก้", style: "cancel", onPress: () => resolve(false) },
        { text: ok, style: "destructive", onPress: () => resolve(true) },
      ], { cancelable: true, onDismiss: () => resolve(false) }),
    );

  const saveJob = async () => {
    if (saving) return;
    if (!form.company_id) return Alert.alert("ข้อมูลไม่ครบ", "กรุณาเลือกบริษัท (เลือกหน้างานแล้วระบบเลือกให้เอง)");
    if (!form.customer_name.trim()) return Alert.alert("ข้อมูลไม่ครบ", "กรุณาระบุชื่อลูกค้า/หน้างาน");
    if (!form.destination.trim()) return Alert.alert("ข้อมูลไม่ครบ", "กรุณาระบุปลายทาง");
    if (form.pickup === "other" && !form.origin.trim()) return Alert.alert("ข้อมูลไม่ครบ", "รับที่อื่น: กรอกจุดรับของก่อนบันทึก");
    if (!dateKeyOf(form.start_time)) return Alert.alert("ข้อมูลไม่ครบ", "กรุณาระบุวันที่เริ่มงาน");
    if (form.planned_end && form.planned_end.slice(0, 16) <= form.start_time.slice(0, 16))
      return Alert.alert("วันเวลาไม่ถูกต้อง", "วันเวลาสิ้นสุด / คืนรถ ต้องหลังวันเวลาเริ่มงาน");
    if (!form.project_id && projectEdit === true)
      return Alert.alert("ยังไม่ได้เลือกหน้างาน", "งานนี้ผูกหน้างานไว้แล้ว เลือกหน้างานจากรายการก่อนบันทึก (เปลี่ยนหน้างานได้ เอาออกไม่ได้)");
    const partner = partnerPayload();
    if (isPartner(driverById(form.driver_id)) && !partner.partner_vehicle_text)
      return Alert.alert("ยังไม่ได้เลือกรถร่วม", "กรุณาเลือกรถที่เชื่อมไว้ หรือพิมพ์ชื่อ/ทะเบียนรถร่วมที่ใช้");

    // คันที่ 2 ขึ้นไป: คันเดิมส่งเสมอ (ไม่ส่ง = เอาออก) · คันใหม่ที่ว่างทั้งแถวตัดทิ้ง
    const extraList = extras
      .map((c) => ({
        job_id: c.job_id ? String(c.job_id) : "",
        driver_id: c.driver_id ? String(c.driver_id) : "",
        assistant_id: c.assistant_id ? String(c.assistant_id) : "",
        vehicle_id: c.vehicle_id ? String(c.vehicle_id) : "",
        partner_vehicle_text: c.partner_vehicle_text.trim(),
      }))
      .filter((c) => c.job_id || c.driver_id || c.assistant_id || c.vehicle_id || c.partner_vehicle_text);
    const missing = extraList.findIndex((c) => isPartner(driverById(Number(c.driver_id))) && !c.partner_vehicle_text);
    if (missing >= 0) return Alert.alert("ยังไม่ได้ระบุรถร่วม", `รถคันที่ ${missing + 2}: พิมพ์ชื่อหรือทะเบียนรถร่วมที่ใช้`);

    // แก้งานทั้งเที่ยว: คันเดิมที่เอาออก = ลบงานคันนั้น · ถามก่อน
    const editJob = form.id ? jobs.find((j) => j.id === form.id) : null;
    const kept = new Set(extraList.map((c) => c.job_id).filter(Boolean));
    const removing = tripMates(editJob).filter((j) => !kept.has(String(j.id)));
    if (removing.length) {
      const ok = await ask(
        `เอารถออก ${removing.length} คัน?`,
        `งานของรถคันที่เอาออกจะถูกลบจากตารางงานขนส่ง (${removing.map((j) => "งาน #" + j.id).join(", ")})`,
        "เอาออกแล้วบันทึก",
      );
      if (!ok) return;
    }

    // ใครกรอกรถล่าสุดใช้ของคนนั้น (เหมือนเว็บ 24 พ.ย. 69): คันที่ไม่ได้แก้รถในฟอร์มนี้ เซิร์ฟเวอร์ใช้รถล่าสุด · คันที่คลังเพิ่มหลังเปิดฟอร์มไม่ถือว่าเอาออก
    const same = (a: any, b: any) => (Number(a) || 0) === (Number(b) || 0);
    const untouched = (car: { job_id: string; driver_id: string; assistant_id: string; vehicle_id: string; partner_vehicle_text: string }) => {
      const job = loadedTrip.current.find((j) => String(j.id) === car.job_id);
      if (!job || !same(job.driver_id, car.driver_id) || !same(job.assistant_id, car.assistant_id)) return false;
      if (isPartner(driverById(Number(car.driver_id))))
        return String(job.partner_vehicle_text || "").trim() === car.partner_vehicle_text.trim();
      return same(job.vehicle_id, car.vehicle_id);
    };
    const mainCar = {
      job_id: form.id ? String(form.id) : "",
      driver_id: form.driver_id ? String(form.driver_id) : "",
      assistant_id: form.assistant_id ? String(form.assistant_id) : "",
      vehicle_id: !isPartner(driverById(form.driver_id)) && form.vehicle_id ? String(form.vehicle_id) : "",
      partner_vehicle_text: partner.partner_vehicle_text,
    };

    setSaving(true);
    try {
      const data = await postForm("save_job", {
        id: form.id,
        project_id: form.project_id ? String(form.project_id) : "",
        company_id: String(form.company_id),
        customer_name: form.customer_name.trim(),
        customer_address: form.customer_address.trim(),
        customer_phone: form.customer_phone.trim(),
        customer_phone2: form.customer_phone2.trim(),
        job_desc: form.job_desc.trim(),
        pickup_kind: form.pickup,
        origin: form.pickup === "other" ? form.origin.trim() : warehouseText(form.company_id), // รับที่คลัง ว่าง = เซิร์ฟเวอร์ใส่ตามบริษัท
        destination: form.destination.trim(),
        gps_link: form.gps_link.trim(),
        gps_link_dest: form.gps_link_dest.trim(),
        start_time: form.start_time,
        load_date: form.load_date, // ส่งเสมอ (ว่าง = ล้าง) · ไม่ส่ง = เซิร์ฟเวอร์คงค่าเดิม
        planned_end: form.planned_end, // สิ้นสุด / คืนรถ · ส่งเสมอ (ว่าง = ล้าง = 18:00 ของวันเริ่มงาน)
        driver_id: mainCar.driver_id,
        vehicle_id: mainCar.vehicle_id,
        assistant_id: mainCar.assistant_id,
        ...partner,
        note: form.note.trim(),
        cost: form.cost,
        actual_price: form.actual_price,
        extra_vehicles: extraList.length ? JSON.stringify(extraList) : undefined,
        trip_edit: form.id ? "1" : undefined, // ฟอร์มนี้ส่งรถครบทั้งเที่ยว คันเดิมที่ไม่ส่งมา = เอาออก
        trip_loaded: form.id ? loadedTrip.current.map((j) => j.id).join(",") : undefined,
        cars_same: form.id ? [mainCar, ...extraList].filter(untouched).map((c) => c.job_id).join(",") : undefined,
        copy_from: !form.id && copiedFrom.current ? String(copiedFrom.current) : undefined, // งานใหม่จากการคัดลอก = เช็คสิทธิ์คัดลอก
      });
      if (!data?.success) {
        Alert.alert("บันทึกไม่สำเร็จ", data?.message || "เกิดข้อผิดพลาด");
        return;
      }
      setJobModal(false);
      await fetchSchedule();
      const extra = Array.isArray(data.extra_ids) ? data.extra_ids.length : 0;
      const removed = Number(data.removed) || 0;
      // จองรถในหน้าจองรถให้อัตโนมัติ (api_fm.php fmSyncCarBookings) · จองไม่ได้/ฝากงาน = แจ้งให้รู้ (เหมือนฟอร์มเว็บ)
      const booking = bookingResult(data);
      const notes = [
        extra ? `เพิ่มรถอีก ${extra} คันในหน้างานเดียวกันแล้ว` : "",
        removed ? `เอารถออก ${removed} คัน` : "",
        data.pickup_other
          ? "รับที่อื่น ไม่ขึ้นแพลนจัดส่ง"
          : Number(data.round)
            ? `เชื่อมรอบ ${Number(data.round)} หน้าเช็คของแล้ว`
            : form.project_id && data.round !== undefined
              ? "ยังไม่เชื่อมรอบไหน"
              : "",
        booking.booked ? `จองรถในหน้าจองรถแล้ว ${booking.booked} คัน` : "",
        !form.project_id && siteText.trim() ? "ไม่ผูกหน้างาน ไม่ขึ้นหน้าแจ้งจัดงาน" : "",
      ].filter(Boolean);
      const savedTitle = form.id ? "บันทึกการแก้ไขแล้ว" : "บันทึกงานแล้ว";
      if (booking.warnings.length || booking.notices.length)
        Alert.alert(
          savedTitle + (booking.warnings.length ? " แต่จองรถไม่ได้" : " · ฝากงานไปกับรถที่จองไว้แล้ว"),
          [...booking.warnings, ...booking.notices].join("\n") + (notes.length ? `\n\n(${notes.join(" · ")})` : ""),
        );
      else if (notes.length) Alert.alert(savedTitle, notes.join("\n"));
    } catch (e: any) {
      Alert.alert("ผิดพลาด", e.message || "บันทึกไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = (job: Job) => {
    Alert.alert("ลบงาน", `ต้องการลบงานของ "${job.customer_name || "-"}" ใช่หรือไม่?`, [
      { text: "ยกเลิก", style: "cancel" },
      {
        text: "ลบ",
        style: "destructive",
        onPress: async () => {
          try {
            const data = await postForm("delete_job", { id: job.id });
            if (data?.success) await fetchSchedule();
            else Alert.alert("ลบไม่สำเร็จ", data?.message || "");
          } catch (e: any) {
            Alert.alert("ผิดพลาด", e.message || "ลบไม่สำเร็จ");
          }
        },
      },
    ]);
  };

  const changeStatus = async (job: Job, status: JobStatus) => {
    setStatusMenuJobId(null);
    if (status === "completed") {
      // เปิด modal ขอ end_time + รูป
      setCompleteJobTarget(job);
      setCompleteEndTime(job.end_time || toMysqlDateTime(new Date()));
      setCompleteProofs([]);
      setCompleteProgress("");
      setCompleteModal(true);
      return;
    }
    try {
      const data = await postForm("update_status", { id: job.id, status });
      if (data?.success) {
        await fetchSchedule();
        // กลับมาเปิดงาน = จองรถใหม่ · จองไม่ได้ = บอก
        const booking = bookingResult(data);
        if (booking.warnings.length || booking.notices.length)
          Alert.alert(
            booking.warnings.length ? "เปลี่ยนสถานะแล้ว แต่จองรถไม่ได้" : "เปลี่ยนสถานะแล้ว",
            [...booking.warnings, ...booking.notices].join("\n"),
          );
      } else Alert.alert("เปลี่ยนสถานะไม่สำเร็จ", data?.message || "");
    } catch (e: any) {
      Alert.alert("ผิดพลาด", e.message || "เปลี่ยนสถานะไม่สำเร็จ");
    }
  };

  // แนบรูปหลักฐานได้หลายรูป (ถ่ายทีละรูป / เลือกจากคลังหลายรูป)
  const pickCompleteProof = async () => {
    Alert.alert("แนบรูปหลักฐาน", "เลือกวิธี", [
      {
        text: "📷 ถ่ายรูป",
        onPress: async () => {
          const perm = await ImagePicker.requestCameraPermissionsAsync();
          if (!perm.granted) return Alert.alert("แจ้งเตือน", "กรุณาอนุญาตกล้อง");
          const r = await ImagePicker.launchCameraAsync({ quality: 0.5 });
          if (!r.canceled) setCompleteProofs((list) => [...list, r.assets[0].uri]);
        },
      },
      {
        text: "🖼️ เลือกจากคลัง",
        onPress: async () => {
          const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!perm.granted) return Alert.alert("แจ้งเตือน", "กรุณาอนุญาตคลังรูป");
          const r = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ["images"],
            quality: 0.5,
            allowsMultipleSelection: true,
          });
          if (!r.canceled) setCompleteProofs((list) => [...list, ...r.assets.map((a) => a.uri)]);
        },
      },
      { text: "ยกเลิก", style: "cancel" },
    ]);
  };

  const submitComplete = async () => {
    if (!completeJobTarget) return;
    setCompleting(true);
    const batches: string[][] = [];
    for (let i = 0; i < completeProofs.length; i += PROOF_BATCH) batches.push(completeProofs.slice(i, i + PROOF_BATCH));
    if (!batches.length) batches.push([]); // ไม่แนบรูปก็ยังต้องอัปเดตสถานะ
    let uploaded = 0;
    let failed = 0;
    let lastError = "";
    try {
      for (let b = 0; b < batches.length; b++) {
        const fd = new FormData();
        fd.append("action", "complete_job");
        fd.append("id", String(completeJobTarget.id));
        fd.append("end_time", completeEndTime);
        if (appUserId) fd.append("app_user_id", appUserId);
        batches[b].forEach((uri, i) => {
          const ext = (uri.split(".").pop() || "jpg").toLowerCase();
          fd.append("proof_image[]", {
            uri,
            name: `proof_${Date.now()}_${b}_${i}.${ext}`,
            type: `image/${ext === "jpg" ? "jpeg" : ext}`,
          } as any);
        });
        if (completeProofs.length)
          setCompleteProgress(`กำลังอัปโหลดรูป ${Math.min((b + 1) * PROOF_BATCH, completeProofs.length)}/${completeProofs.length}`);
        try {
          // ส่งด้วย axios (XHR) — fetch ของ Expo (expo/fetch) ไม่รองรับไฟล์แบบ { uri, name, type } ใน FormData
          const res = await axios.post(`${API_BASE}/api_fm.php?action=complete_job`, fd, {
            headers: { Accept: "application/json", "Content-Type": "multipart/form-data" },
            responseType: "text",
            transformResponse: (d) => d,
            validateStatus: () => true,
          });
          const data = JSON.parse(String(res.data ?? ""));
          if (!data?.success) throw new Error(data?.message || "บันทึกไม่สำเร็จ");
          uploaded += Number(data.uploaded) || 0;
          if (Array.isArray(data.skipped)) failed += data.skipped.length;
        } catch (err: any) {
          lastError = err?.message || "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ";
          failed += batches[b].length;
          if (!batches[b].length) throw err; // ไม่มีรูป = สถานะไม่เปลี่ยน แจ้งพลาด
        }
      }
      setCompleteModal(false);
      setCompleteJobTarget(null);
      await fetchSchedule();
      if (failed)
        Alert.alert("มีรูปที่แนบไม่สำเร็จ", `แนบสำเร็จ ${uploaded} รูป · ไม่สำเร็จ ${failed} รูป${lastError ? "\n" + lastError : ""}`);
    } catch (e: any) {
      Alert.alert("ผิดพลาด", e.message || "บันทึกงานจบไม่สำเร็จ");
    } finally {
      setCompleting(false);
      setCompleteProgress("");
    }
  };

  const toggleSelectJob = (id: number) =>
    setSelectedJobIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const submitGroup = async () => {
    if (!groupName.trim()) return Alert.alert("แจ้งเตือน", "กรุณาระบุชื่อบิล/กลุ่ม");
    if (selectedJobIds.length < 2) return Alert.alert("แจ้งเตือน", "เลือกงานอย่างน้อย 2 รายการ");
    // ใช้วันของงานแรกที่เลือกเป็น job_date
    const first = jobs.find((j) => j.id == selectedJobIds[0]);
    const jobDate = dateKeyOf(first?.start_time) || toMysqlDateTime(new Date()).substring(0, 10);
    try {
      const data = await postForm("create_group", {
        group_name: groupName.trim(),
        total_price: groupPrice.trim() || "0",
        type: "cost",
        job_ids: JSON.stringify(selectedJobIds),
        job_date: jobDate,
      });
      if (data?.success) {
        setGroupModal(false);
        setSelectMode(false);
        setSelectedJobIds([]);
        setGroupName("");
        setGroupPrice("");
        await fetchSchedule();
      } else {
        Alert.alert("รวมบิลไม่สำเร็จ", data?.message || "");
      }
    } catch (e: any) {
      Alert.alert("ผิดพลาด", e.message || "รวมบิลไม่สำเร็จ");
    }
  };

  // ช่องของส่ง: แตะ = หน้าคนขับของใบนั้นในแอป
  const openDelivery = (doNo: string) => {
    setDetailJob(null);
    router.push({ pathname: "/DriverConfirmItems", params: { do_no: doNo, from: "fm_jobs" } } as never); // from = ปุ่มย้อนกลับกลับมาหน้านี้
  };

  // ----------------------------------------------------------------
  // Render
  // ----------------------------------------------------------------
  const provinceSuggestions = (text: string) => {
    const q = text.trim();
    if (!q) return [];
    return provinces.filter((p) => p.name_th && p.name_th.includes(q) && p.name_th !== q).slice(0, 6);
  };

  const inputStyle = [s.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.bgSecondary }];
  const toneColor = (tone: string) =>
    tone === "ok" ? [colors.ok, colors.okBg] : tone === "warn" ? [colors.warn, colors.warnBg] : tone === "bad" ? [colors.bad, colors.badBg] : [colors.info, colors.infoBg];

  const driverOptions = [
    { value: "", label: "— ยังไม่มอบหมายคนขับ —" },
    ...drivers.map((d) => ({ value: String(d.id), label: d.name + (isPartner(d) ? " (รถร่วม)" : "") })),
  ];
  const assistantOptions = [
    { value: "", label: "— ไม่มีผู้ช่วย —" },
    ...drivers.map((d) => ({ value: String(d.id), label: d.name })),
  ];

  // ctxDriver = คนขับของกลุ่มที่แสดงอยู่ (การ์ดบอกชื่อคนขับเฉพาะงานของคนอื่น เช่น กลุ่มนี้เป็นผู้ช่วย)
  const renderJobCard = (job: Job, ctxDriver: number) => {
    const trip = tripOf(job);
    return (
      <JobCard
        key={job.id}
        job={job}
        colors={colors}
        s={s}
        selectMode={selectMode}
        selected={selectedJobIds.includes(job.id)}
        onToggleSelect={() => toggleSelectJob(job.id)}
        driverText={job.driver_id && job.driver_id != ctxDriver ? driverName(job.driver_id) : ""}
        assistantName={job.assistant_id ? driverName(job.assistant_id) : ""}
        vehicleText={jobVehicleText(job)}
        tripText={trip.length > 1 ? `รถ ${trip.length} คัน · คันที่ ${trip.findIndex((j) => j.id === job.id) + 1}` : ""}
        delivery={deliveryInfo(job)}
        toneColor={toneColor}
        onOpenDelivery={openDelivery}
        onEdit={can.edit ? () => openEditJob(job) : undefined}
        onDelete={can.delete ? () => confirmDelete(job) : undefined}
        onOpenStatus={() => setStatusMenuJobId(statusMenuJobId === job.id ? null : job.id)}
        statusMenuOpen={statusMenuJobId === job.id}
        onChangeStatus={(st: JobStatus) => changeStatus(job, st)}
        onOpenProof={(uri: string) => setPreviewImage(uri)}
        onOpenDetail={() => setDetailJob(job)}
        onShareLine={() => openLineShare(job)}
      />
    );
  };

  const renderDateGroups = (list: Job[], ctxDriver = 0) =>
    groupByDate(list).map((g) => (
      <View key={g.key} style={{ marginBottom: 6 }}>
        <View style={s.dateHeadRow}>
          <View style={[s.dateBadge, { backgroundColor: colors.primary }]}>
            <Ionicons name="calendar" size={10} color="#fff" />
            <Text style={s.dateBadgeTxt}>{formatShortThaiDate(g.key)}</Text>
          </View>
          <View style={[s.dateLine, { backgroundColor: colors.border }]} />
        </View>
        {g.jobs.map((job) => renderJobCard(job, ctxDriver))}
      </View>
    ));

  const detailTrip = tripOf(detailJob);
  const [projTone, projBg] = toneColor(form.project_tone);
  const formDriver = driverById(form.driver_id);
  const formPartnerList = partnerVehiclesOf(formDriver);

  return (
    <View style={[s.container, { backgroundColor: colors.bg }]}>
      {/* Header + Filter */}
      <View style={[s.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={s.headerRow}>
          <View style={s.searchBox}>
            <Ionicons name="search" size={16} color={colors.textSecondary} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="ค้นหาลูกค้า / ปลายทาง / เลขหน้างาน"
              placeholderTextColor={colors.textSecondary}
              style={[s.searchInput, { color: colors.text }]}
            />
            {search ? (
              <TouchableOpacity onPress={() => setSearch("")}>
                <Ionicons name="close-circle" size={16} color={colors.textSecondary} />
              </TouchableOpacity>
            ) : null}
          </View>
          <TouchableOpacity
            style={[s.iconBtn, { backgroundColor: showFilters ? colors.primary : colors.bgSecondary, borderColor: colors.border }]}
            onPress={() => setShowFilters((v) => !v)}
            accessibilityLabel="ตัวกรอง"
          >
            <Ionicons name="options-outline" size={18} color={showFilters ? "#fff" : colors.primary} />
            {activeFilterCount > 0 && (
              <View style={[s.filterBadge, { borderColor: colors.card }]}>
                <Text style={s.filterBadgeTxt}>{activeFilterCount}</Text>
              </View>
            )}
          </TouchableOpacity>
          {can.add && (
            <TouchableOpacity
              style={[s.iconBtn, { backgroundColor: colors.primary, borderColor: colors.primary }]}
              onPress={() => openAddJob(null)}
              accessibilityLabel="เพิ่มงาน"
            >
              <Ionicons name="add" size={22} color="#fff" />
            </TouchableOpacity>
          )}
        </View>

        {showFilters && (
          <View style={[s.filterPanel, { backgroundColor: colors.bg, borderColor: colors.border }]}>
            <View style={s.filterPanelHead}>
              <Ionicons name="funnel-outline" size={14} color={colors.primary} />
              <Text style={[s.filterPanelTitle, { color: colors.text }]}>ตัวกรอง</Text>
              <View style={{ flex: 1 }} />
              {activeFilterCount > 0 && (
                <TouchableOpacity style={s.filterLink} onPress={clearFilters} accessibilityLabel="ล้างตัวกรองทั้งหมด">
                  <Ionicons name="refresh" size={13} color="#ef4444" />
                  <Text style={s.filterLinkTxt}>ล้างทั้งหมด</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* วันที่ | คนขับ (2 กล่องครึ่งจอ) */}
            <View style={s.filterGridRow}>
              <View style={[s.filterBox, s.filterBoxHalf, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={s.filterBoxHead}>
                  <Ionicons name="calendar-outline" size={13} color={colors.textSecondary} />
                  <Text style={[s.filterBoxLabel, { color: colors.textSecondary }]} numberOfLines={1}>วันที่</Text>
                  {filterDate ? (
                    <TouchableOpacity onPress={() => setFilterDate("")} hitSlop={8} accessibilityLabel="ล้างวันที่">
                      <Ionicons name="close-circle" size={16} color="#ef4444" />
                    </TouchableOpacity>
                  ) : null}
                </View>
                <DateField value={filterDate} onChange={(ymd) => setFilterDate(ymd)} placeholder="ทุกวัน" style={s.filterControl} />
              </View>

              <View style={[s.filterBox, s.filterBoxHalf, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={s.filterBoxHead}>
                  <Ionicons name="person-outline" size={13} color={colors.textSecondary} />
                  <Text style={[s.filterBoxLabel, { color: colors.textSecondary }]} numberOfLines={1}>คนขับ</Text>
                  {isDelivery ? (
                    <Ionicons name="lock-closed" size={13} color={colors.textSecondary} accessibilityLabel="ดูได้เฉพาะงานของตัวเอง" />
                  ) : filterDriverId ? (
                    <TouchableOpacity onPress={() => setFilterDriverId(null)} hitSlop={8} accessibilityLabel="ล้างคนขับ">
                      <Ionicons name="close-circle" size={16} color="#ef4444" />
                    </TouchableOpacity>
                  ) : null}
                </View>
                {isDelivery ? (
                  // พนักงานจัดส่ง: แสดงชื่อตัวเองเฉย ๆ กดเปลี่ยนไม่ได้
                  <View style={[s.filterControl, s.filterSelect, { opacity: 0.85 }]}>
                    <Ionicons name="person-circle-outline" size={15} color="#4338ca" />
                    <Text style={[s.filterSelectTxt, !myDriver && { color: "#b45309" }]} numberOfLines={1}>
                      {myDriver ? myDriver.name : "ยังไม่ผูกบัญชี"}
                    </Text>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={[s.filterControl, s.filterSelect]}
                    onPress={() => setDriverPickerOpen(true)}
                    accessibilityRole="button"
                    accessibilityLabel="เลือกคนขับ"
                  >
                    <Ionicons name="person-circle-outline" size={15} color="#4338ca" />
                    <Text style={[s.filterSelectTxt, !filterDriverId && { color: "#94a3b8", fontWeight: "400" }]} numberOfLines={1}>
                      {filterDriverId ? driverName(filterDriverId) : "ทั้งหมด"}
                    </Text>
                    <Ionicons name="chevron-down" size={14} color="#94a3b8" />
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* สถานะ: ทุกสถานะ เต็มแถว + 4 สถานะ ตาราง 2x2 */}
            <View style={[s.filterBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={s.filterBoxHead}>
                <Ionicons name="flag-outline" size={13} color={colors.textSecondary} />
                <Text style={[s.filterBoxLabel, { color: colors.textSecondary }]}>สถานะงาน</Text>
              </View>
              <View style={s.statusGrid}>
                <FilterChip
                  active={filterStatus === "all"}
                  label="ทุกสถานะ"
                  onPress={() => setFilterStatus("all")}
                  colors={colors}
                  style={s.statusCellFull}
                />
                {STATUS_ORDER.map((st) => (
                  <FilterChip
                    key={st}
                    active={filterStatus === st}
                    label={STATUS_META[st].short}
                    dotColor={STATUS_META[st].color}
                    onPress={() => setFilterStatus(filterStatus === st ? "all" : st)}
                    colors={colors}
                    style={s.statusCell}
                  />
                ))}
              </View>
            </View>

            {/* โหมดเลือกหลายงาน */}
            <TouchableOpacity
              style={[s.selectModeBtn, { borderColor: colors.primary, backgroundColor: selectMode ? colors.primary : "transparent" }]}
              onPress={() => {
                setSelectMode((v) => !v);
                setSelectedJobIds([]);
              }}
            >
              <Ionicons name={selectMode ? "checkbox" : "checkbox-outline"} size={16} color={selectMode ? "#fff" : colors.primary} />
              <Text style={{ color: selectMode ? "#fff" : colors.primary, fontWeight: "700", fontSize: 13 }}>
                {selectMode ? "ยกเลิกเลือก" : "เลือกหลายงาน (รวมบิล)"}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* รายการคนขับ */}
      {loading ? (
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 50 }} />
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 12, paddingBottom: selectMode ? 100 : 30 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        >
          {/* งานที่ยังไม่มอบหมายคนขับ (เว็บมีตารางแยก) */}
          {!activeDriverId && unassignedJobs.length > 0 && (
            <View style={[s.driverCard, { backgroundColor: colors.card, borderColor: colors.warn }]}>
              <TouchableOpacity style={s.driverHeader} onPress={() => toggleDriver(0)} activeOpacity={0.7}>
                <View style={[s.avatar, { backgroundColor: colors.warnBg }]}>
                  <Ionicons name="alert" size={18} color={colors.warn} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.driverName, { color: colors.text }]}>ยังไม่มอบหมายคนขับ</Text>
                  <Text style={{ fontSize: 10, color: colors.textSecondary }}>แตะงานแล้วกดแก้ไขเพื่อเลือกคนขับ/รถ</Text>
                </View>
                <View style={[s.countBadge, { backgroundColor: colors.warn }]}>
                  <Text style={{ color: "#fff", fontSize: 12, fontWeight: "800" }}>{unassignedJobs.length}</Text>
                </View>
                <Ionicons name={expandedDrivers.includes(0) ? "chevron-up" : "chevron-down"} size={20} color={colors.textSecondary} style={{ marginLeft: 8 }} />
              </TouchableOpacity>
              {expandedDrivers.includes(0) && (
                <View style={[s.jobsWrap, { borderTopColor: colors.border, backgroundColor: colors.bgSecondary }]}>
                  {renderDateGroups(unassignedJobs)}
                </View>
              )}
            </View>
          )}

          {visibleDrivers.length === 0 && (
            <Text style={{ color: colors.textSecondary, textAlign: "center", marginTop: 40, paddingHorizontal: 20 }}>
              {isDelivery && drivers.length
                ? "บัญชีนี้ยังไม่ได้ผูกกับรายชื่อคนขับ จึงยังไม่เห็นงาน\nแจ้งแอดมินให้ผูกบัญชีผู้ใช้ในหน้าจัดการคนขับ"
                : "ไม่พบคนขับ"}
            </Text>
          )}
          {visibleDrivers.map((driver) => {
            const dJobs = jobsForDriver(driver.id);
            const isExpanded = expandedDrivers.includes(driver.id);
            return (
              <View key={driver.id} style={[s.driverCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <TouchableOpacity style={s.driverHeader} onPress={() => toggleDriver(driver.id)} activeOpacity={0.7}>
                  <View style={[s.avatar, { backgroundColor: colors.primary + "22" }]}>
                    <Text style={[s.avatarTxt, { color: colors.primary }]}>{driver.name?.charAt(0) || "?"}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.driverName, { color: colors.text }]}>{driver.name}</Text>
                    {isPartner(driver) && <Text style={{ fontSize: 10, color: colors.textSecondary }}>รถร่วม</Text>}
                  </View>
                  <View style={[s.countBadge, { backgroundColor: dJobs.length ? colors.primary : colors.border }]}>
                    <Text style={{ color: "#fff", fontSize: 12, fontWeight: "800" }}>{dJobs.length}</Text>
                  </View>
                  <Ionicons name={isExpanded ? "chevron-up" : "chevron-down"} size={20} color={colors.textSecondary} style={{ marginLeft: 8 }} />
                </TouchableOpacity>

                {isExpanded && (
                  <View style={[s.jobsWrap, { borderTopColor: colors.border, backgroundColor: colors.bgSecondary }]}>
                    {can.add && (
                      <TouchableOpacity style={[s.addJobBtn, { borderColor: colors.primary }]} onPress={() => openAddJob(driver.id)}>
                        <Ionicons name="add-circle-outline" size={18} color={colors.primary} />
                        <Text style={{ color: colors.primary, fontWeight: "700", fontSize: 13 }}>เพิ่มงานให้ {driver.name}</Text>
                      </TouchableOpacity>
                    )}
                    {dJobs.length === 0 && (
                      <Text style={{ color: colors.textSecondary, fontSize: 12, textAlign: "center", paddingVertical: 12 }}>ยังไม่มีงาน</Text>
                    )}
                    {renderDateGroups(dJobs, driver.id)}
                  </View>
                )}
              </View>
            );
          })}
        </ScrollView>
      )}

      {/* Footer รวมบิล */}
      {selectMode && selectedJobIds.length > 0 && (
        <View style={[s.footerBar, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          <Text style={{ color: colors.text, fontWeight: "700" }}>เลือกแล้ว {selectedJobIds.length} งาน</Text>
          <TouchableOpacity style={[s.groupBtn, { backgroundColor: colors.primary }]} onPress={() => setGroupModal(true)}>
            <MaterialCommunityIcons name="format-list-group" size={18} color="#fff" />
            <Text style={{ color: "#fff", fontWeight: "800" }}>รวมบิล / เหมา</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* ---------- Job Modal (เพิ่ม/แก้ไข · ช่องเดียวกับหน้าเว็บ fm_job_form.php) ---------- */}
      <Modal visible={jobModal} animationType="slide" transparent onRequestClose={() => setJobModal(false)}>
        <View style={[s.modalOverlay, { backgroundColor: colors.overlay }]}>
          <View style={[s.modalSheet, { backgroundColor: colors.card }]}>
            <View style={[s.modalHead, { borderBottomColor: colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[s.modalTitle, { color: colors.text }]}>{form.id ? "แก้ไขงานขนส่ง" : "เพิ่มงานขนส่ง"}</Text>
                {form.id ? (
                  <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                    งาน #{form.id}
                    {extras.length ? ` · รถ ${extras.length + 1} คัน` : ""}
                  </Text>
                ) : null}
              </View>
              <TouchableOpacity onPress={() => setJobModal(false)} accessibilityLabel="ปิด">
                <Ionicons name="close" size={26} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
              <ScrollView style={{ padding: 16 }} keyboardShouldPersistTaps="handled">
                {/* คัดลอกจากงานเดิม (งานใหม่ · สิทธิ์คัดลอกเป็นงานใหม่) */}
                {!form.id && can.copy && (
                  <Section title="คัดลอกจากงานเดิม" desc="หน้างานเดิมไปส่งรอบใหม่ เลือกงานเดิมแล้วระบบเติมข้อมูลให้" colors={colors} s={s}>
                    <TextInput
                      value={copyText}
                      onChangeText={setCopyText}
                      placeholder="พิมพ์เลขหน้างาน ลูกค้า หรือปลายทาง"
                      placeholderTextColor={colors.textSecondary}
                      style={inputStyle}
                    />
                    {copyText.trim() !== "" && (
                      <View style={[s.inlineList, { borderColor: colors.border, backgroundColor: colors.card }]}>
                        {copyCandidates.length === 0 ? (
                          <Text style={[s.inlineEmpty, { color: colors.textSecondary }]}>ไม่พบงาน</Text>
                        ) : (
                          copyCandidates.map((j) => (
                            <TouchableOpacity key={j.id} style={s.pickerOption} onPress={() => copyJobFrom(j)}>
                              <Text style={{ color: colors.text, fontWeight: "700", fontSize: 13 }}>
                                {j.project_code ? "หน้างาน " + siteNo(j.project_code) : "ไม่ผูกหน้างาน"} · {j.customer_name || "-"}
                              </Text>
                              <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                                {[j.destination ? "ปลายทาง " + j.destination : "", j.job_desc || "", j.start_time ? formatShortThaiDate(dateKeyOf(j.start_time)) : ""]
                                  .filter(Boolean).join(" · ")}
                              </Text>
                            </TouchableOpacity>
                          ))
                        )}
                      </View>
                    )}
                    {!!copyInfo && <Note text={copyInfo} color={colors.info} bg={colors.infoBg} />}
                  </Section>
                )}

                {/* หน้างาน */}
                <Section title="หน้างาน" desc="เลือกหน้างานแล้วงานนี้ขึ้นหน้าแจ้งจัดงาน และระบบเติมบริษัท ลูกค้า ปลายทางให้" colors={colors} s={s}>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <View style={{ width: 96 }}>
                      <Text style={[s.fieldLabel, { color: colors.textSecondary }]}>ปี</Text>
                      <SelectField
                        id="year"
                        open={openPicker}
                        setOpen={setOpenPicker}
                        value={String(siteYear)}
                        options={(years.length ? years : [siteYear]).map((y) => ({ value: String(y), label: String(y) }))}
                        onChange={(v: string) => {
                          setSiteYear(Number(v));
                          if (form.project_id) onSiteTextChange(siteText);
                        }}
                        colors={colors}
                        s={s}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.fieldLabel, { color: colors.textSecondary }]}>หน้างาน (ไม่บังคับ)</Text>
                      <TextInput
                        value={siteText}
                        onChangeText={onSiteTextChange}
                        onSubmitEditing={() => fetchSiteInfo()}
                        returnKeyType="search"
                        placeholder="เลข / ชื่อลูกค้า / โครงการ"
                        placeholderTextColor={colors.textSecondary}
                        style={inputStyle}
                      />
                    </View>
                  </View>
                  {siteResults !== null && (
                    <View style={[s.inlineList, { borderColor: colors.border, backgroundColor: colors.card }]}>
                      {siteResults.length === 0 ? (
                        <Text style={[s.inlineEmpty, { color: colors.textSecondary }]}>ไม่พบหน้างาน · ลองพิมพ์เลขหน้างาน ชื่อลูกค้า หรือชื่อโครงการอื่น</Text>
                      ) : (
                        siteResults.map((p: any, i: number) => (
                          <TouchableOpacity key={p.code || i} style={s.pickerOption} onPress={() => pickSite(p)}>
                            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 13 }}>
                              หน้างาน {p.number} · {p.customer || p.name || "-"}
                            </Text>
                            <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                              {[p.customer ? p.name : "", p.company, p.year_th ? "ปี " + p.year_th : "", p.status].filter(Boolean).join(" · ")}
                            </Text>
                          </TouchableOpacity>
                        ))
                      )}
                    </View>
                  )}
                  <TouchableOpacity
                    style={[s.outlineBtn, { borderColor: colors.primary }]}
                    onPress={() => fetchSiteInfo()}
                    disabled={siteLoading}
                  >
                    {siteLoading ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <Text style={{ color: colors.primary, fontWeight: "700" }}>ดึงข้อมูลหน้างาน</Text>
                    )}
                  </TouchableOpacity>
                  <Note
                    text={
                      form.project_label +
                      (form.project_id
                        ? form.pickup === "other"
                          ? " · รับที่อื่น ไม่ขึ้นแพลนจัดส่งในหน้าแจ้งจัดงาน"
                          : " · จะขึ้นหน้าแจ้งจัดงานเป็นแพลนจัดส่ง"
                        : "")
                    }
                    color={projTone}
                    bg={projBg}
                  />
                </Section>

                {/* ลูกค้า */}
                <Section title="ลูกค้า" desc="บริษัทที่รับงาน และข้อมูลติดต่อหน้างานที่คนขับใช้" colors={colors} s={s}>
                  <Field label="บริษัท *" colors={colors} s={s}>
                    <SelectField
                      id="company"
                      open={openPicker}
                      setOpen={setOpenPicker}
                      value={form.company_id ? String(form.company_id) : ""}
                      placeholder="— เลือกบริษัท —"
                      options={companies.map((c) => ({ value: String(c.id), label: c.label }))}
                      onChange={(v: string) => setForm((f) => ({ ...f, company_id: v ? Number(v) : null }))}
                      colors={colors}
                      s={s}
                    />
                  </Field>
                  <Field label="ลูกค้า / หน้างาน *" colors={colors} s={s}>
                    <TextInput
                      value={form.customer_name}
                      onChangeText={(t) => setForm((f) => ({ ...f, customer_name: t }))}
                      placeholder="ชื่อลูกค้า"
                      placeholderTextColor={colors.textSecondary}
                      style={inputStyle}
                    />
                  </Field>
                  <Field label="ที่อยู่ลูกค้า" colors={colors} s={s}>
                    <TextInput
                      value={form.customer_address}
                      onChangeText={(t) => setForm((f) => ({ ...f, customer_address: t }))}
                      placeholder="ที่อยู่เต็มของหน้างาน (ถ้ามี)"
                      placeholderTextColor={colors.textSecondary}
                      multiline
                      style={[...inputStyle, { minHeight: 44, textAlignVertical: "top" }]}
                    />
                  </Field>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Field label="เบอร์โทร" colors={colors} s={s} style={{ flex: 1 }}>
                      <TextInput
                        value={form.customer_phone}
                        onChangeText={(t) => setForm((f) => ({ ...f, customer_phone: t }))}
                        keyboardType="phone-pad"
                        placeholder="0xx-xxx-xxxx"
                        placeholderTextColor={colors.textSecondary}
                        style={inputStyle}
                      />
                    </Field>
                    <Field label="เบอร์เพิ่มเติม" colors={colors} s={s} style={{ flex: 1 }}>
                      <TextInput
                        value={form.customer_phone2}
                        onChangeText={(t) => setForm((f) => ({ ...f, customer_phone2: t }))}
                        keyboardType="phone-pad"
                        placeholder="0xx-xxx-xxxx"
                        placeholderTextColor={colors.textSecondary}
                        style={inputStyle}
                      />
                    </Field>
                  </View>
                </Section>

                {/* เส้นทางและเวลา */}
                <Section title="เส้นทางและเวลา" desc="วันเวลาเริ่มงานลิงก์กับวันเวลาส่งของรอบในหน้าเช็คของส่ง" colors={colors} s={s}>
                  <Field label="ภารกิจ / รายละเอียด" colors={colors} s={s}>
                    <TextInput
                      value={form.job_desc}
                      onChangeText={(t) => setForm((f) => ({ ...f, job_desc: t }))}
                      placeholder="เช่น ส่งสินค้า, รับผู้บริหาร"
                      placeholderTextColor={colors.textSecondary}
                      style={inputStyle}
                    />
                  </Field>
                  {/* จุดรับของ (เหมือนเว็บ 25 พ.ย. 69): รับที่คลัง = ใส่ชื่อคลังให้ · รับที่อื่น = กรอกเอง ไม่ขึ้นแพลนจัดส่ง */}
                  <Field label="จุดรับของ" colors={colors} s={s}>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      {(["warehouse", "other"] as Pickup[]).map((kind) => {
                        const on = form.pickup === kind;
                        return (
                          <TouchableOpacity
                            key={kind}
                            style={[s.pickupBtn, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary : colors.card }]}
                            onPress={() => setForm((f) => ({ ...f, pickup: kind }))}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: on }}
                          >
                            <Text style={{ color: on ? "#fff" : colors.text, fontWeight: "700", fontSize: 14 }}>
                              {kind === "other" ? "รับที่อื่น" : "รับที่คลัง"}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    <Text style={[s.hint, { color: colors.textSecondary }]}>
                      {form.pickup === "other"
                        ? "งานนี้ไม่ขึ้นแพลนจัดส่งในหน้าแจ้งจัดงาน"
                        : warehouseText(form.company_id)
                          ? "รับที่ " + warehouseText(form.company_id)
                          : "เลือกบริษัทแล้วระบบใส่ชื่อคลังให้"}
                    </Text>
                  </Field>
                  {form.pickup === "other" && (
                    <ProvinceField
                      label="รับของที่ *"
                      placeholder="เช่น ชื่อร้าน, จังหวัด"
                      value={form.origin}
                      onChange={(t: string) => setForm((f) => ({ ...f, origin: t }))}
                      suggestions={provinceSuggestions(form.origin)}
                      colors={colors}
                      s={s}
                    />
                  )}
                  <ProvinceField
                    label="ปลายทาง *"
                    placeholder="ดึงจังหวัดจากข้อมูลลูกค้า"
                    value={form.destination}
                    onChange={(t: string) => setForm((f) => ({ ...f, destination: t }))}
                    suggestions={provinceSuggestions(form.destination)}
                    colors={colors}
                    s={s}
                  />
                  <Field label="ลิงก์ GPS จุดรับของ (ไม่ระบุก็ได้)" colors={colors} s={s}>
                    <TextInput
                      value={form.gps_link}
                      onChangeText={(t) => setForm((f) => ({ ...f, gps_link: t }))}
                      placeholder="https://maps.app.goo.gl/..."
                      placeholderTextColor={colors.textSecondary}
                      autoCapitalize="none"
                      keyboardType="url"
                      style={inputStyle}
                    />
                  </Field>
                  <Field label="ลิงก์ GPS ปลายทาง (ไม่ระบุก็ได้)" colors={colors} s={s}>
                    <TextInput
                      value={form.gps_link_dest}
                      onChangeText={(t) => setForm((f) => ({ ...f, gps_link_dest: t }))}
                      placeholder="https://maps.app.goo.gl/..."
                      placeholderTextColor={colors.textSecondary}
                      autoCapitalize="none"
                      keyboardType="url"
                      style={inputStyle}
                    />
                  </Field>
                  <Field label="วันเวลาเริ่มงาน *" colors={colors} s={s}>
                    <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                      <DateField
                        value={dateKeyOf(form.start_time)}
                        onChange={(ymd) =>
                          setForm((f) => ({ ...f, start_time: `${ymd} ${f.start_time.substring(11, 19) || NO_TIME}` }))
                        }
                        style={{ flex: 1 }}
                      />
                      <TimeField
                        value={hasTime(form.start_time) ? form.start_time.substring(11, 16) : ""}
                        placeholder="ไม่ระบุเวลา"
                        onChange={(hm) =>
                          setForm((f) => ({
                            ...f,
                            start_time: `${dateKeyOf(f.start_time) || toMysqlDateTime(new Date()).substring(0, 10)} ${hm}:00`,
                          }))
                        }
                        style={{ flex: 1 }}
                      />
                      <TouchableOpacity
                        style={[s.nowBtn, { backgroundColor: colors.primary }]}
                        onPress={() => setForm((f) => ({ ...f, start_time: toMysqlDateTime(new Date()) }))}
                      >
                        <Text style={{ color: "#fff", fontWeight: "700", fontSize: 12 }}>เดี๋ยวนี้</Text>
                      </TouchableOpacity>
                    </View>
                    {hasTime(form.start_time) ? (
                      <TouchableOpacity
                        style={s.noTimeBtn}
                        onPress={() => setForm((f) => ({ ...f, start_time: `${dateKeyOf(f.start_time)} ${NO_TIME}` }))}
                        accessibilityRole="button"
                      >
                        <Text style={{ color: colors.primary, fontWeight: "700", fontSize: 12 }}>ยังไม่รู้เวลา · เว้นว่างไว้</Text>
                      </TouchableOpacity>
                    ) : (
                      <Text style={[s.hint, { color: colors.textSecondary }]}>ยังไม่รู้เวลา เว้นไว้ได้ · เลือกเวลาทีหลังได้</Text>
                    )}
                  </Field>
                  {/* สิ้นสุด / คืนรถ (ผู้ใช้สั่ง 21 พ.ย. 69 · ไม่บังคับ) = เวลาคืนรถในใบจองหน้าจองรถ · ใส่วันไม่ใส่เวลา = 18:00 */}
                  <Field label="สิ้นสุด / คืนรถ (ไม่บังคับ)" colors={colors} s={s}>
                    <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                      <DateField
                        value={dateKeyOf(form.planned_end)}
                        onChange={(ymd) =>
                          setForm((f) => ({ ...f, planned_end: `${ymd} ${f.planned_end.substring(11, 16) || "18:00"}:00` }))
                        }
                        minimumDate={parseDateTime(dateKeyOf(form.start_time) + " 00:00:00") || undefined}
                        placeholder="วันที่"
                        style={{ flex: 1 }}
                      />
                      <TimeField
                        value={form.planned_end.substring(11, 16)}
                        onChange={(hm) =>
                          setForm((f) => ({
                            ...f,
                            planned_end: `${dateKeyOf(f.planned_end) || dateKeyOf(f.start_time)} ${hm}:00`,
                          }))
                        }
                        placeholder="เวลา"
                        style={{ flex: 1 }}
                      />
                      {!!form.planned_end && (
                        <TouchableOpacity style={s.clearPill} onPress={() => setForm((f) => ({ ...f, planned_end: "" }))}>
                          <Text style={{ color: "#ef4444", fontSize: 12, fontWeight: "700" }}>ล้าง</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    <Text style={[s.hint, { color: colors.textSecondary }]}>เป็นเวลาคืนรถในหน้าจองรถ · ไม่ใส่ = 18:00 ของวันเริ่มงาน</Text>
                  </Field>
                  <Field label="วันที่ขึ้นของ (ไม่บังคับ)" colors={colors} s={s}>
                    <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                      <DateField
                        value={form.load_date}
                        onChange={(ymd) => setForm((f) => ({ ...f, load_date: ymd }))}
                        placeholder="ยังไม่กำหนด"
                        style={{ flex: 1 }}
                      />
                      {!!form.load_date && (
                        <TouchableOpacity style={s.clearPill} onPress={() => setForm((f) => ({ ...f, load_date: "" }))}>
                          <Text style={{ color: "#ef4444", fontSize: 12, fontWeight: "700" }}>ล้าง</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    <Text style={[s.hint, { color: colors.textSecondary }]}>กดรับงานที่หน้าแจ้งจัดงานแล้ว วันที่นี้ไปขึ้นหน้าเช็คของส่ง</Text>
                  </Field>
                </Section>

                {/* รถและคนขับ */}
                <Section title="รถและคนขับ" desc="ยังไม่มอบหมายก็บันทึกได้ · เที่ยวเดียวไปหลายคัน กดเพิ่มรถอีกคัน" colors={colors} s={s}>
                  {extras.some((c) => c.job_id) && (
                    <Note
                      text={`เที่ยวนี้มีรถ ${extras.length + 1} คัน หน้างานเดียวกัน · แก้คนขับ/รถของทุกคันได้ในฟอร์มนี้ · ข้อมูลหน้างาน ลูกค้า ปลายทาง วันเวลา ใช้ร่วมกันทุกคัน`}
                      color={colors.info}
                      bg={colors.infoBg}
                    />
                  )}
                  {extras.length > 0 && <Text style={[s.carTitle, { color: colors.text }]}>รถคันที่ 1</Text>}
                  <Field label="คนขับ" colors={colors} s={s}>
                    <SelectField
                      id="driver"
                      open={openPicker}
                      setOpen={setOpenPicker}
                      value={form.driver_id ? String(form.driver_id) : ""}
                      options={driverOptions}
                      onChange={(v: string) => pickDriver(v ? Number(v) : null)}
                      colors={colors}
                      s={s}
                    />
                  </Field>
                  {isPartner(formDriver) ? (
                    <Field label="รถร่วมที่ใช้" colors={colors} s={s}>
                      <SelectField
                        id="pv"
                        open={openPicker}
                        setOpen={setOpenPicker}
                        value={form.pv_choice}
                        options={[
                          ...(formPartnerList.length ? [] : [{ value: "", label: "— ยังไม่มีรถที่เชื่อมไว้ —" }]),
                          ...formPartnerList.map((v) => ({
                            value: String(v.id),
                            label: v.vehicle_text + (Number(v.is_primary) === 1 && formPartnerList.length > 1 ? " (คันหลัก)" : ""),
                          })),
                          { value: "__new__", label: "พิมพ์ชื่อ/ทะเบียนรถเอง..." },
                        ]}
                        onChange={(v: string) => setForm((f) => ({ ...f, pv_choice: v }))}
                        colors={colors}
                        s={s}
                      />
                      {form.pv_choice === "__new__" && (
                        <View style={{ marginTop: 8, gap: 8 }}>
                          <TextInput
                            value={form.pv_text}
                            onChangeText={(t) => setForm((f) => ({ ...f, pv_text: t }))}
                            placeholder="ชื่อหรือทะเบียนรถร่วมคันใหม่"
                            placeholderTextColor={colors.textSecondary}
                            style={inputStyle}
                          />
                          {formPartnerList.length > 0 && (
                            <View style={{ gap: 6 }}>
                              <Radio
                                label="ไม่อัปเดตทับ เพิ่มเป็นรถอีกคันของคนขับ"
                                on={form.pv_mode === "new"}
                                onPress={() => setForm((f) => ({ ...f, pv_mode: "new" }))}
                                colors={colors}
                              />
                              <Radio
                                label="อัปเดตทับรถคันเดิมที่เชื่อมไว้"
                                on={form.pv_mode === "update"}
                                onPress={() => setForm((f) => ({ ...f, pv_mode: "update" }))}
                                colors={colors}
                              />
                              {form.pv_mode === "update" && (
                                <SelectField
                                  id="pvTarget"
                                  open={openPicker}
                                  setOpen={setOpenPicker}
                                  value={form.pv_target}
                                  options={formPartnerList.map((v) => ({ value: String(v.id), label: v.vehicle_text }))}
                                  onChange={(v: string) => setForm((f) => ({ ...f, pv_target: v }))}
                                  colors={colors}
                                  s={s}
                                />
                              )}
                            </View>
                          )}
                        </View>
                      )}
                      <Text style={[s.hint, { color: colors.textSecondary }]}>เลือกรถที่เชื่อมไว้กับคนขับ หรือพิมพ์คันใหม่</Text>
                    </Field>
                  ) : (
                    <Field label="รถที่ใช้" colors={colors} s={s}>
                      <SelectField
                        id="vehicle"
                        open={openPicker}
                        setOpen={setOpenPicker}
                        value={form.vehicle_id ? String(form.vehicle_id) : ""}
                        options={vehicleOptionsFor(form.vehicle_id)}
                        onChange={(v: string) => pickVehicle(v ? Number(v) : null)}
                        colors={colors}
                        s={s}
                      />
                      {renderBusyNote(form.vehicle_id)}
                    </Field>
                  )}
                  <Field label="ผู้ช่วย" colors={colors} s={s}>
                    <SelectField
                      id="assistant"
                      open={openPicker}
                      setOpen={setOpenPicker}
                      value={form.assistant_id ? String(form.assistant_id) : ""}
                      options={assistantOptions.filter((o) => !o.value || Number(o.value) !== form.driver_id)}
                      onChange={(v: string) => setForm((f) => ({ ...f, assistant_id: v ? Number(v) : null }))}
                      colors={colors}
                      s={s}
                    />
                  </Field>

                  {/* รถคันที่ 2 ขึ้นไป */}
                  {extras.map((car, i) => {
                    const d = driverById(car.driver_id);
                    const locked = !!car.status && car.status !== "pending";
                    return (
                      <View key={car.key} style={[s.extraBox, { borderColor: colors.border, backgroundColor: colors.bgSecondary }]}>
                        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 8 }}>
                          <Text style={[s.carTitle, { color: colors.text, marginBottom: 0 }]}>รถคันที่ {i + 2}</Text>
                          <Text style={{ color: colors.textSecondary, fontSize: 12, marginLeft: 8, flex: 1 }}>
                            {car.job_id ? `งาน #${car.job_id} · ${STATUS_META[(car.status as JobStatus) || "pending"]?.short || car.status}` : "คันใหม่"}
                          </Text>
                          <TouchableOpacity
                            onPress={() => setExtras((list) => list.filter((c) => c.key !== car.key))}
                            disabled={locked}
                            accessibilityLabel={`เอารถคันที่ ${i + 2} ออก`}
                          >
                            <Text style={{ color: locked ? colors.textSecondary : colors.bad, fontWeight: "700", fontSize: 12 }}>
                              {locked ? "ออกไปแล้ว เอาออกไม่ได้" : "เอาคันนี้ออก"}
                            </Text>
                          </TouchableOpacity>
                        </View>
                        <Field label="คนขับ" colors={colors} s={s}>
                          <SelectField
                            id={`xd${car.key}`}
                            open={openPicker}
                            setOpen={setOpenPicker}
                            value={car.driver_id ? String(car.driver_id) : ""}
                            options={driverOptions}
                            onChange={(v: string) => pickExtraDriver(car, v ? Number(v) : null)}
                            colors={colors}
                            s={s}
                          />
                        </Field>
                        {isPartner(d) ? (
                          <Field label="รถร่วมที่ใช้" colors={colors} s={s}>
                            <TextInput
                              value={car.partner_vehicle_text}
                              onChangeText={(t) => updateExtra(car.key, { partner_vehicle_text: t })}
                              placeholder="ชื่อหรือทะเบียนรถร่วม"
                              placeholderTextColor={colors.textSecondary}
                              style={inputStyle}
                            />
                          </Field>
                        ) : (
                          <Field label="รถที่ใช้" colors={colors} s={s}>
                            <SelectField
                              id={`xv${car.key}`}
                              open={openPicker}
                              setOpen={setOpenPicker}
                              value={car.vehicle_id ? String(car.vehicle_id) : ""}
                              options={vehicleOptionsFor(car.vehicle_id)}
                              onChange={(v: string) => pickExtraVehicle(car, v ? Number(v) : null)}
                              colors={colors}
                              s={s}
                            />
                            {renderBusyNote(car.vehicle_id)}
                          </Field>
                        )}
                        <Field label="ผู้ช่วย" colors={colors} s={s} style={{ marginBottom: 0 }}>
                          <SelectField
                            id={`xa${car.key}`}
                            open={openPicker}
                            setOpen={setOpenPicker}
                            value={car.assistant_id ? String(car.assistant_id) : ""}
                            options={assistantOptions}
                            onChange={(v: string) => updateExtra(car.key, { assistant_id: v ? Number(v) : null })}
                            colors={colors}
                            s={s}
                          />
                        </Field>
                      </View>
                    );
                  })}
                  <TouchableOpacity style={[s.addJobBtn, { borderColor: colors.primary, marginBottom: 0 }]} onPress={addExtra}>
                    <Ionicons name="add-circle-outline" size={18} color={colors.primary} />
                    <Text style={{ color: colors.primary, fontWeight: "700", fontSize: 13 }}>เพิ่มรถอีกคัน</Text>
                  </TouchableOpacity>
                </Section>

                {/* หมายเหตุ */}
                <Section title="หมายเหตุ" desc="ข้อความถึงคนขับและทีมจัดส่ง" colors={colors} s={s}>
                  <TextInput
                    value={form.note}
                    onChangeText={(t) => setForm((f) => ({ ...f, note: t }))}
                    placeholder="เช่น โทรหาลูกค้าก่อนเข้า"
                    placeholderTextColor={colors.textSecondary}
                    multiline
                    style={[...inputStyle, { minHeight: 70, textAlignVertical: "top" }]}
                  />
                </Section>

                <TouchableOpacity style={[s.saveBtn, { backgroundColor: colors.primary }]} onPress={saveJob} disabled={saving}>
                  {saving ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="save-outline" size={20} color="#fff" />
                      <Text style={{ color: "#fff", fontWeight: "800", fontSize: 16 }}>{form.id ? "บันทึกการแก้ไข" : "บันทึกงาน"}</Text>
                    </>
                  )}
                </TouchableOpacity>
                <View style={{ height: 40 }} />
              </ScrollView>
            </KeyboardAvoidingView>
          </View>
        </View>
      </Modal>

      {/* ---------- Complete Modal ---------- */}
      <Modal visible={completeModal} animationType="fade" transparent onRequestClose={() => setCompleteModal(false)}>
        <View style={[s.modalOverlay, { backgroundColor: colors.overlay, justifyContent: "center", padding: 20 }]}>
          <View style={[s.completeCard, { backgroundColor: colors.card }]}>
            <Text style={[s.modalTitle, { color: colors.text, marginBottom: 4 }]}>ปิดงาน (เสร็จสิ้น)</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 12, marginBottom: 14 }}>{completeJobTarget?.customer_name}</Text>

            <Text style={[s.fieldLabel, { color: colors.textSecondary }]}>เวลาที่เสร็จ</Text>
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}>
              <DateField
                value={dateKeyOf(completeEndTime)}
                onChange={(ymd) => setCompleteEndTime(`${ymd} ${completeEndTime.substring(11, 19) || "00:00:00"}`)}
                style={{ flex: 1 }}
              />
              <TimeField
                value={completeEndTime.substring(11, 16)}
                onChange={(hm) =>
                  setCompleteEndTime(`${dateKeyOf(completeEndTime) || toMysqlDateTime(new Date()).substring(0, 10)} ${hm}:00`)
                }
                style={{ flex: 1 }}
              />
              <TouchableOpacity style={[s.nowBtn, { backgroundColor: colors.primary }]} onPress={() => setCompleteEndTime(toMysqlDateTime(new Date()))}>
                <Text style={{ color: "#fff", fontWeight: "700", fontSize: 12 }}>เดี๋ยวนี้</Text>
              </TouchableOpacity>
            </View>

            <Text style={[s.fieldLabel, { color: colors.textSecondary }]}>รูปหลักฐาน (ไม่บังคับ · แนบได้หลายรูป)</Text>
            {completeProofs.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginBottom: 10 }}>
                {completeProofs.map((uri, i) => (
                  <View key={uri + i}>
                    <Image source={{ uri }} style={{ width: 84, height: 84, borderRadius: 10 }} />
                    <TouchableOpacity
                      style={s.removeProof}
                      onPress={() => setCompleteProofs((list) => list.filter((_, k) => k !== i))}
                      accessibilityLabel={`เอารูปที่ ${i + 1} ออก`}
                    >
                      <Ionicons name="close-circle" size={22} color="#ef4444" />
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
            )}
            <TouchableOpacity style={[s.uploadBox, { borderColor: colors.border, paddingVertical: completeProofs.length ? 12 : 24 }]} onPress={pickCompleteProof}>
              <Ionicons name="camera-outline" size={24} color={colors.primary} />
              <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 4 }}>
                {completeProofs.length ? `แนบแล้ว ${completeProofs.length} รูป · แตะเพื่อเพิ่ม` : "แตะเพื่อแนบรูป"}
              </Text>
            </TouchableOpacity>
            {!!completeProgress && <Text style={{ color: colors.textSecondary, fontSize: 12, marginBottom: 8 }}>{completeProgress}</Text>}

            <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
              <TouchableOpacity style={[s.modalCancel, { borderColor: colors.border }]} onPress={() => setCompleteModal(false)} disabled={completing}>
                <Text style={{ color: colors.textSecondary, fontWeight: "700" }}>ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.modalConfirm, { backgroundColor: STATUS_META.completed.color }]} onPress={submitComplete} disabled={completing}>
                {completing ? <ActivityIndicator color="#fff" /> : <Text style={{ color: "#fff", fontWeight: "800" }}>ยืนยันปิดงาน</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ---------- เลือกคนขับ (ตัวกรอง · พนักงานจัดส่งเปิดไม่ได้) ---------- */}
      <Modal
        visible={driverPickerOpen && !isDelivery}
        animationType="fade"
        transparent
        onRequestClose={() => setDriverPickerOpen(false)}
      >
        <View style={[s.modalOverlay, { backgroundColor: colors.overlay, justifyContent: "center", padding: 20 }]}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setDriverPickerOpen(false)}
            accessibilityLabel="ปิด"
          />
          <View style={[s.pickCard, { backgroundColor: colors.card }]}>
            <View style={[s.modalHead, { borderBottomColor: colors.border, paddingVertical: 12 }]}>
              <Text style={[s.modalTitle, { color: colors.text, fontSize: 16 }]}>เลือกคนขับ</Text>
              <TouchableOpacity onPress={() => setDriverPickerOpen(false)} hitSlop={8} accessibilityLabel="ปิด">
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ flexShrink: 1 }}>
              {[null, ...drivers].map((d) => {
                const id = d ? d.id : null;
                const on = filterDriverId === id;
                const count = d ? jobsForDriver(d.id).length : null;
                const mine = !!d && d.user_id != null && String(d.user_id) === String(user?.id);
                return (
                  <TouchableOpacity
                    key={id ?? "all"}
                    style={[s.pickRow, on && { backgroundColor: colors.primary + "14" }]}
                    onPress={() => {
                      setFilterDriverId(id);
                      setDriverPickerOpen(false);
                    }}
                  >
                    <Ionicons
                      name={on ? "radio-button-on" : "radio-button-off"}
                      size={18}
                      color={on ? colors.primary : colors.textSecondary}
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        style={{ color: on ? colors.primary : colors.text, fontSize: 14, fontWeight: on ? "800" : "600" }}
                        numberOfLines={1}
                      >
                        {d ? d.name + (mine ? " (ฉัน)" : "") : "คนขับทั้งหมด"}
                      </Text>
                      {d && isPartner(d) && <Text style={{ fontSize: 11, color: colors.textSecondary }}>รถร่วม</Text>}
                    </View>
                    {count !== null && (
                      <View style={[s.pickCount, { backgroundColor: count ? colors.primary : colors.border }]}>
                        <Text style={{ color: "#fff", fontSize: 11, fontWeight: "800" }}>{count}</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ---------- Group Modal ---------- */}
      <Modal visible={groupModal} animationType="fade" transparent onRequestClose={() => setGroupModal(false)}>
        <View style={[s.modalOverlay, { backgroundColor: colors.overlay, justifyContent: "center", padding: 20 }]}>
          <View style={[s.completeCard, { backgroundColor: colors.card }]}>
            <Text style={[s.modalTitle, { color: colors.text, marginBottom: 14 }]}>รวมบิล / เหมา ({selectedJobIds.length} งาน)</Text>
            <Text style={[s.fieldLabel, { color: colors.textSecondary }]}>ชื่อบิล / กลุ่ม</Text>
            <TextInput
              value={groupName}
              onChangeText={setGroupName}
              placeholder="เช่น เหมาส่งของโซนเหนือ"
              placeholderTextColor={colors.textSecondary}
              style={[...inputStyle, { marginBottom: 12 }]}
            />
            <Text style={[s.fieldLabel, { color: colors.textSecondary }]}>ราคารวม (เหมา)</Text>
            <TextInput
              value={groupPrice}
              onChangeText={(t) => setGroupPrice(t.replace(/[^0-9.]/g, ""))}
              keyboardType="numeric"
              placeholder="0"
              placeholderTextColor={colors.textSecondary}
              style={[...inputStyle, { marginBottom: 16 }]}
            />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity style={[s.modalCancel, { borderColor: colors.border }]} onPress={() => setGroupModal(false)}>
                <Text style={{ color: colors.textSecondary, fontWeight: "700" }}>ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.modalConfirm, { backgroundColor: colors.primary }]} onPress={submitGroup}>
                <Text style={{ color: "#fff", fontWeight: "800" }}>รวมบิล</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ---------- Job Detail Modal ---------- */}
      <Modal visible={!!detailJob} animationType="slide" transparent onRequestClose={() => setDetailJob(null)}>
        <View style={[s.modalOverlay, { backgroundColor: colors.overlay }]}>
          <View style={[s.detailSheet, { backgroundColor: colors.card }]}>
            <View style={[s.modalHead, { borderBottomColor: colors.border }]}>
              <Text style={[s.modalTitle, { color: colors.text }]}>รายละเอียดงาน</Text>
              <TouchableOpacity onPress={() => setDetailJob(null)} accessibilityLabel="ปิด">
                <Ionicons name="close" size={26} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {detailJob &&
              (() => {
                const st = (detailJob.status && detailJob.status in STATUS_META ? detailJob.status : "pending") as JobStatus;
                const meta = STATUS_META[st];
                const proofs = proofUrls(detailJob.proof_image);
                const phones = [detailJob.customer_phone, detailJob.customer_phone2].filter((p) => p && String(p).trim());
                const dlv = deliveryInfo(detailJob);
                const gpsFrom = gpsUrl(detailJob.gps_link);
                const gpsTo = gpsUrl(detailJob.gps_link_dest);
                return (
                  <ScrollView style={{ padding: 16 }} showsVerticalScrollIndicator={false}>
                    {/* สถานะ + id */}
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                      <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: "700" }}>
                        งาน #{detailJob.id}
                        {detailJob.project_code ? ` · หน้างาน ${siteNo(detailJob.project_code)}` : ""}
                      </Text>
                      <View style={[s.detailStatusTag, { backgroundColor: meta.color + "22" }]}>
                        <Text style={{ color: meta.color, fontWeight: "800", fontSize: 12 }}>{meta.label}</Text>
                      </View>
                    </View>

                    {/* ลูกค้า */}
                    <Text style={s.detailCaption}>ลูกค้า</Text>
                    <Text style={{ fontSize: 22, fontWeight: "800", color: colors.text, marginBottom: 4 }}>{detailJob.customer_name || "-"}</Text>
                    {!!(detailJob.company_name || companyLabel(detailJob.company_id)) && (
                      <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{detailJob.company_name || companyLabel(detailJob.company_id)}</Text>
                    )}
                    {!!detailJob.linked_project_name && (
                      <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{detailJob.linked_project_name}</Text>
                    )}
                    {!!detailJob.customer_address && (
                      <Text style={{ color: colors.text, fontSize: 13, marginTop: 4 }}>{detailJob.customer_address}</Text>
                    )}

                    {/* เบอร์โทร (แตะเพื่อโทร) */}
                    {phones.length > 0 && (
                      <>
                        <Text style={[s.detailCaption, { marginTop: 10 }]}>เบอร์ติดต่อ (แตะเพื่อโทร)</Text>
                        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4, marginBottom: 6 }}>
                          {phones.map((p, i) => (
                            <TouchableOpacity
                              key={i}
                              style={[s.detailPhoneBtn, { backgroundColor: colors.primary + "18" }]}
                              onPress={() => Linking.openURL(`tel:${String(p).replace(/[^0-9]/g, "")}`)}
                            >
                              <Ionicons name="call" size={14} color={colors.primary} />
                              <Text style={{ color: colors.primary, fontWeight: "700" }}>{p}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </>
                    )}

                    {/* ของส่ง */}
                    {dlv && (
                      <>
                        <View style={[s.detailDivider, { backgroundColor: colors.border }]} />
                        <Text style={[s.detailSectionTitle, { color: colors.text }]}>ของส่ง</Text>
                        <DeliveryChip info={dlv} toneColor={toneColor} onPress={openDelivery} colors={colors} />
                      </>
                    )}

                    <View style={[s.detailDivider, { backgroundColor: colors.border }]} />

                    {/* เส้นทาง + เวลา */}
                    <Text style={[s.detailSectionTitle, { color: colors.text }]}>เส้นทางและเวลา</Text>
                    <DetailLine icon="navigate-circle-outline" label="จุดรับของ" value={detailJob.origin} colors={colors} />
                    {!!gpsFrom && <GpsButton url={gpsFrom} label="GPS จุดรับของ" s={s} />}
                    <DetailLine icon="location-sharp" label="ปลายทาง" value={detailJob.destination} colors={colors} highlight />
                    {!!gpsTo && <GpsButton url={gpsTo} label="GPS ปลายทาง" s={s} />}
                    <DetailLine icon="time-outline" label="เริ่มงาน" value={formatStart(detailJob.start_time)} colors={colors} />
                    {!!detailJob.planned_end && (
                      <DetailLine icon="time-outline" label="สิ้นสุด / คืนรถ" value={formatShortThaiDateTime(detailJob.planned_end)} colors={colors} />
                    )}
                    <DetailLine
                      icon="cube-outline"
                      label="วันที่ขึ้นของ"
                      value={detailJob.load_date ? formatShortThaiDate(String(detailJob.load_date).slice(0, 10)) : ""}
                      colors={colors}
                    />
                    <DetailLine
                      icon="checkmark-circle-outline"
                      label="จบงาน"
                      value={detailJob.end_time ? formatShortThaiDateTime(detailJob.end_time) : "-"}
                      colors={colors}
                    />

                    <View style={[s.detailDivider, { backgroundColor: colors.border }]} />

                    {/* ทีมงาน + รถ (เที่ยวหลายคัน = ทุกคัน) */}
                    <Text style={[s.detailSectionTitle, { color: colors.text }]}>
                      ทีมงานและพาหนะ{detailTrip.length > 1 ? ` · รถ ${detailTrip.length} คัน` : ""}
                    </Text>
                    {detailTrip.map((car, i) => (
                      <View
                        key={car.id}
                        style={
                          detailTrip.length > 1
                            ? [s.extraBox, { borderColor: car.id === detailJob.id ? colors.primary : colors.border, backgroundColor: colors.bgSecondary }]
                            : undefined
                        }
                      >
                        {detailTrip.length > 1 && (
                          <Text style={[s.carTitle, { color: colors.text }]}>
                            คันที่ {i + 1} · งาน #{car.id} · {STATUS_META[(car.status as JobStatus) || "pending"]?.short || car.status}
                          </Text>
                        )}
                        <View style={{ flexDirection: "row" }}>
                          <View style={{ flex: 1 }}>
                            <DetailLine icon="person" label="คนขับ" value={car.driver_id ? driverName(car.driver_id) : "ยังไม่มอบหมาย"} colors={colors} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <DetailLine icon="people-outline" label="ผู้ช่วย" value={car.assistant_id ? driverName(car.assistant_id) : "-"} colors={colors} />
                          </View>
                        </View>
                        <DetailLine icon="car-sport-outline" label="รถ / ทะเบียน" value={jobVehicleText(car) || "-"} colors={colors} />
                        {detailTrip.length > 1 && !!deliveryInfo(car)?.no && car.do_no !== detailJob.do_no && (
                          <DeliveryChip info={deliveryInfo(car)!} toneColor={toneColor} onPress={openDelivery} colors={colors} />
                        )}
                      </View>
                    ))}

                    {/* ภารกิจ + หมายเหตุ */}
                    {!!detailJob.job_desc && (
                      <View style={[s.detailDescBox, { backgroundColor: STATUS_META.pending.color + "15", borderColor: STATUS_META.pending.color }]}>
                        <Text style={{ fontSize: 12, fontWeight: "700", color: STATUS_META.pending.color, marginBottom: 4 }}>ภารกิจ / รายละเอียด</Text>
                        <Text style={{ fontSize: 14, color: colors.text }}>{detailJob.job_desc}</Text>
                      </View>
                    )}
                    {!!detailJob.note && (
                      <View style={[s.detailDescBox, { borderColor: colors.border }]}>
                        <Text style={{ fontSize: 12, fontWeight: "700", color: colors.textSecondary, marginBottom: 4 }}>หมายเหตุ</Text>
                        <Text style={{ fontSize: 14, color: colors.text }}>{detailJob.note}</Text>
                      </View>
                    )}

                    {/* กลุ่ม/บิลเหมา */}
                    {!!detailJob.group_name && (
                      <View style={[s.detailGroupBox, { backgroundColor: colors.primary + "12", borderColor: colors.primary }]}>
                        <MaterialCommunityIcons name="format-list-group" size={16} color={colors.primary} />
                        <Text style={{ color: colors.primary, fontWeight: "700", flex: 1 }}>
                          {detailJob.group_name}
                          {detailJob.group_price ? `  ·  ฿${Number(detailJob.group_price).toLocaleString()}` : ""}
                        </Text>
                      </View>
                    )}

                    {/* รูปหลักฐาน */}
                    <Text style={[s.detailSectionTitle, { color: colors.text, marginTop: 16 }]}>
                      หลักฐานงานจบ{proofs.length > 1 ? ` (${proofs.length} รูป)` : ""}
                    </Text>
                    {proofs.length ? (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                        {proofs.map((url) => (
                          <TouchableOpacity key={url} onPress={() => setPreviewImage(url)} activeOpacity={0.9}>
                            <Image
                              source={{ uri: url }}
                              style={{ width: proofs.length > 1 ? 160 : 300, height: 160, borderRadius: 12, backgroundColor: colors.bgSecondary }}
                              resizeMode="cover"
                            />
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    ) : (
                      <View style={[s.detailNoImg, { backgroundColor: colors.bgSecondary, borderColor: colors.border }]}>
                        <Ionicons name="image-outline" size={40} color={colors.textSecondary} />
                        <Text style={{ color: colors.textSecondary, marginTop: 4, fontSize: 12 }}>ยังไม่มีรูปหลักฐาน</Text>
                      </View>
                    )}

                    {/* ปุ่ม คัดลอกไป LINE */}
                    <TouchableOpacity
                      style={[s.saveBtn, { backgroundColor: "#06c755", marginTop: 18 }]}
                      onPress={() => {
                        const j = detailJob;
                        setDetailJob(null);
                        openLineShare(j);
                      }}
                    >
                      <FontAwesome5 name="line" brand size={18} color="#fff" />
                      <Text style={{ color: "#fff", fontWeight: "800", fontSize: 16 }}>คัดลอกไป LINE</Text>
                    </TouchableOpacity>

                    {/* ปุ่ม แก้ไข (สิทธิ์แก้ไขงาน) */}
                    {can.edit && (
                      <TouchableOpacity
                        style={[s.saveBtn, { backgroundColor: colors.primary, marginTop: 10 }]}
                        onPress={() => {
                          const j = detailJob;
                          setDetailJob(null);
                          openEditJob(j);
                        }}
                      >
                        <Ionicons name="create-outline" size={20} color="#fff" />
                        <Text style={{ color: "#fff", fontWeight: "800", fontSize: 16 }}>แก้ไขงานนี้</Text>
                      </TouchableOpacity>
                    )}
                    <View style={{ height: 30 }} />
                  </ScrollView>
                );
              })()}
          </View>
        </View>
      </Modal>

      {/* ---------- คัดลอกไป LINE (คัดลอกข้อความ / คัดลอกเป็นรูปเดียว · เหมือนเว็บ) ---------- */}
      <Modal visible={!!lineJobs} animationType="slide" transparent onRequestClose={closeLineShare}>
        <View style={[s.modalOverlay, { backgroundColor: colors.overlay }]}>
          <View style={[s.detailSheet, { backgroundColor: colors.card }]}>
            <View style={[s.modalHead, { borderBottomColor: colors.border }]}>
              <Text style={[s.modalTitle, { color: colors.text }]}>คัดลอกไป LINE</Text>
              <TouchableOpacity onPress={closeLineShare} accessibilityLabel="ปิด">
                <Ionicons name="close" size={26} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            {lineJobs &&
              (() => {
                const text = lineShareTextOf(lineJobs);
                const hasClip = !!clipboardModule();
                const canImage = hasClip && canShot() && linePhotos.length > 0;
                const waiting = lineLoading || !!lineBusy;
                const cols = lineGridCols(linePhotos.length);
                const cell = Math.floor((LINE_SHOT_WIDTH - 20 - 4 * (cols - 1)) / cols);
                return (
                  <View style={{ flex: 1 }}>
                    {/* ภาพรวมที่จะถ่าย (ซ่อน · กล่องนอกโปร่งใส ตัวภาพทึบ) */}
                    {lineShooting && (
                      <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, opacity: 0 }}>
                        <View ref={lineShotRef} collapsable={false} style={{ width: LINE_SHOT_WIDTH, padding: 10, backgroundColor: "#ffffff" }}>
                          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
                            {linePhotos.map((url) => (
                              <Image
                                key={url}
                                source={{ uri: url }}
                                style={{ width: cell, height: cell, backgroundColor: "#e2e8f0" }}
                                resizeMode="cover"
                                onLoadEnd={lineShotLoaded}
                              />
                            ))}
                          </View>
                        </View>
                      </View>
                    )}
                    <ScrollView style={{ padding: 16 }} showsVerticalScrollIndicator={false}>
                      <View style={[s.detailDescBox, { borderColor: colors.border, marginTop: 0 }]}>
                        <Text selectable style={{ fontSize: 14, lineHeight: 22, color: colors.text }}>
                          {text}
                        </Text>
                      </View>
                      {lineLoading ? (
                        <ActivityIndicator color={colors.primary} style={{ marginVertical: 12 }} />
                      ) : linePhotos.length ? (
                        <>
                          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }} style={{ marginTop: 10 }}>
                            {linePhotos.map((url) => (
                              <Image key={url} source={{ uri: url }} style={{ width: 72, height: 72, borderRadius: 8, backgroundColor: colors.bgSecondary }} />
                            ))}
                          </ScrollView>
                          <Text style={[s.hint, { color: colors.textSecondary }]}>รูป {linePhotos.length} รูป</Text>
                        </>
                      ) : (
                        <Text style={[s.hint, { color: colors.textSecondary, marginTop: 10 }]}>งานนี้ยังไม่มีรูป คัดลอกได้แค่ข้อความ</Text>
                      )}

                      {hasClip ? (
                        <>
                          <TouchableOpacity
                            style={[s.saveBtn, { backgroundColor: "#06c755", marginTop: 8 }, lineDone.includes("text") && { opacity: 0.55 }]}
                            onPress={lineCopyText}
                            disabled={waiting}
                          >
                            <Text style={{ color: "#fff", fontWeight: "800", fontSize: 15 }}>{canImage ? "1. " : ""}คัดลอกข้อความ</Text>
                          </TouchableOpacity>
                          {canImage && (
                            <TouchableOpacity
                              style={[s.saveBtn, { backgroundColor: "#06c755", marginTop: 8 }, lineDone.includes("img") && { opacity: 0.55 }]}
                              onPress={lineCopyImage}
                              disabled={waiting}
                            >
                              <Text style={{ color: "#fff", fontWeight: "800", fontSize: 15 }}>2. คัดลอกรูปภาพ</Text>
                            </TouchableOpacity>
                          )}
                        </>
                      ) : (
                        <Text style={{ color: colors.warn, fontSize: 13, marginTop: 10 }}>
                          อัปเดตแอปเวอร์ชันใหม่เพื่อกดคัดลอก · ตอนนี้กดค้างที่ข้อความเพื่อคัดลอก
                        </Text>
                      )}

                      {!!lineBusy && (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 }}>
                          <ActivityIndicator size="small" color={colors.primary} />
                          <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{lineBusy}</Text>
                        </View>
                      )}
                      {!!lineStatus && (
                        <Text style={{ color: lineStatus.bad ? colors.bad : colors.ok, fontSize: 13, marginTop: 10 }}>{lineStatus.text}</Text>
                      )}
                      <Text style={[s.hint, { color: colors.textSecondary, marginTop: 10 }]}>
                        {canImage ? "กด 1 วางในแชท LINE แล้วกด 2 วางต่อในแชทเดิม · " : ""}วาง: กดค้างที่ช่องพิมพ์ในแชท LINE → วาง
                      </Text>
                      <View style={{ height: 30 }} />
                    </ScrollView>
                  </View>
                );
              })()}
          </View>
        </View>
      </Modal>

      {/* ---------- Image Preview ---------- */}
      <Modal visible={!!previewImage} transparent animationType="fade" onRequestClose={() => setPreviewImage(null)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.95)", justifyContent: "center", alignItems: "center" }}>
          <TouchableOpacity
            style={{ position: "absolute", top: 50, right: 20, padding: 10, zIndex: 10 }}
            onPress={() => setPreviewImage(null)}
            accessibilityLabel="ปิดรูป"
          >
            <Ionicons name="close-circle" size={36} color="#fff" />
          </TouchableOpacity>
          {previewImage && <Image source={{ uri: previewImage }} style={{ width: "100%", height: "80%" }} resizeMode="contain" />}
        </View>
      </Modal>
    </View>
  );
}

// ==================================================================
// Sub-components
// ==================================================================
// ปุ่มตัวกรอง · style = ความกว้างในตาราง (ข้อความยาวตัดด้วย … ไม่ล้นกล่อง)
function FilterChip({ active, label, onPress, colors, dotColor, style }: any) {
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      style={[
        {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderRadius: 10,
          borderWidth: 1,
          backgroundColor: active ? colors.primary : colors.bgSecondary,
          borderColor: active ? colors.primary : colors.border,
        },
        style,
      ]}
    >
      {dotColor && (
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dotColor, borderWidth: active ? 1 : 0, borderColor: "#fff" }} />
      )}
      <Text style={{ color: active ? "#fff" : colors.text, fontSize: 12, fontWeight: "700", flexShrink: 1 }} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function Section({ title, desc, children, colors, s }: any) {
  return (
    <View style={[s.section, { borderColor: colors.border }]}>
      <Text style={[s.sectionTitle, { color: colors.text }]}>{title}</Text>
      {!!desc && <Text style={[s.sectionDesc, { color: colors.textSecondary }]}>{desc}</Text>}
      {children}
    </View>
  );
}

function Note({ text, color, bg }: { text: string; color: string; bg: string }) {
  return (
    <View style={{ backgroundColor: bg, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, marginTop: 8 }}>
      <Text style={{ color, fontSize: 12, fontWeight: "600" }}>{text}</Text>
    </View>
  );
}

function Radio({ label, on, onPress, colors }: any) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
      accessibilityRole="radio"
      aria-checked={on}
    >
      <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={18} color={on ? colors.primary : colors.textSecondary} />
      <Text style={{ color: colors.text, fontSize: 13, flex: 1 }}>{label}</Text>
    </TouchableOpacity>
  );
}

function Field({ label, children, colors, s, style }: any) {
  return (
    <View style={[{ marginBottom: 12 }, style]}>
      <Text style={[s.fieldLabel, { color: colors.textSecondary }]}>{label}</Text>
      {children}
    </View>
  );
}

// ตัวเลือกแบบรายการใต้ปุ่ม (เปิดได้ทีละอัน · id ซ้ำกันไม่ได้)
function SelectField({ id, open, setOpen, value, options, onChange, placeholder, colors, s }: any) {
  const isOpen = open === id;
  const current = options.find((o: any) => o.value === value);
  return (
    <View>
      <TouchableOpacity
        style={[s.input, { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderColor: colors.border, backgroundColor: colors.bgSecondary }]}
        onPress={() => setOpen(isOpen ? null : id)}
        accessibilityRole="button"
      >
        <Text style={{ color: current ? current.color || colors.text : colors.textSecondary, flex: 1 }} numberOfLines={1}>
          {current ? current.label : placeholder || "— เลือก —"}
        </Text>
        <Ionicons name={isOpen ? "chevron-up" : "chevron-down"} size={16} color={colors.textSecondary} />
      </TouchableOpacity>
      {isOpen && (
        <View style={[s.inlineList, { borderColor: colors.border, backgroundColor: colors.card }]}>
          <ScrollView nestedScrollEnabled style={{ maxHeight: 260 }} keyboardShouldPersistTaps="handled">
            {options.map((o: any) => (
              // o.color = สีของตัวเลือก (เช่น รถไม่ว่าง แดง/ส้ม) · o.disabled = กดไม่ได้ (รถที่พนักงานจองไว้)
              <TouchableOpacity
                key={o.value || "_"}
                style={[s.pickerOption, o.disabled && { opacity: 0.45 }]}
                disabled={!!o.disabled}
                onPress={() => {
                  onChange(o.value);
                  setOpen(null);
                }}
              >
                <Text
                  style={{
                    color: o.value === value ? colors.primary : o.color || colors.text,
                    fontWeight: o.value === value ? "800" : "500",
                    fontSize: 14,
                  }}
                >
                  {o.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

function ProvinceField({ label, value, onChange, suggestions, colors, s, placeholder }: any) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={[s.fieldLabel, { color: colors.textSecondary }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 150)}
        placeholder={placeholder || "พิมพ์ชื่อจังหวัด/สถานที่"}
        placeholderTextColor={colors.textSecondary}
        style={[s.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.bgSecondary }]}
      />
      {focused && suggestions.length > 0 && (
        <View style={[s.inlineList, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {suggestions.map((p: any, i: number) => (
            <TouchableOpacity key={i} style={s.pickerOption} onPress={() => onChange(p.name_th)}>
              <Text style={{ color: colors.text, fontSize: 14 }}>{p.name_th}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

function GpsButton({ url, label, s }: any) {
  return (
    <TouchableOpacity style={[s.detailGpsBtn, { borderColor: "#0ea5e9", marginBottom: 12 }]} onPress={() => Linking.openURL(url)}>
      <Ionicons name="map" size={16} color="#0ea5e9" />
      <Text style={{ color: "#0ea5e9", fontWeight: "700" }}>{label}</Text>
    </TouchableOpacity>
  );
}

// ช่องของส่ง: กล่องแบบคอลัมน์ "ของส่ง" บนเว็บ (fm_jobs.php .do-cell · ผู้ใช้สั่ง 28 พ.ย. 69)
//   กรอบเส้นบาง · บรรทัดบน = เลขใบตัวหนา · บรรทัดล่าง = สถานะสีตามผล (รอ = ส้ม · ครบ = เขียว · มีปัญหา = แดง) · แตะ = หน้าคนขับ
//   ยังไม่มีใบ = ข้อความเทาเฉย ๆ แตะไม่ได้ (เหมือนเว็บ)
function DeliveryChip({ info, toneColor, onPress, colors }: any) {
  if (!info.no) {
    return <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 6 }}>{info.text}</Text>;
  }
  const [fg] = toneColor(info.tone);
  return (
    <TouchableOpacity
      onPress={() => onPress(info.no)}
      activeOpacity={0.6}
      accessibilityLabel={`เปิดหน้าบันทึกส่งของ ใบส่ง ${info.no}`}
      style={{ alignSelf: "flex-start", marginTop: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 6, gap: 3 }}
    >
      <Text style={{ color: colors.text, fontSize: 13, fontWeight: "700" }}>{info.no}</Text>
      <Text style={{ color: fg, fontSize: 12, fontWeight: "700" }}>{info.text}</Text>
    </TouchableOpacity>
  );
}

function DetailLine({ icon, label, value, colors, highlight }: any) {
  if (!value) return null;
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", marginBottom: 12 }}>
      <Ionicons name={icon} size={18} color={highlight ? colors.primary : colors.textSecondary} style={{ width: 28, paddingTop: 2 }} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 11, color: colors.textSecondary, marginBottom: 2 }}>{label}</Text>
        <Text style={{ fontSize: 14, fontWeight: "600", color: highlight ? colors.primary : colors.text }}>{value}</Text>
      </View>
    </View>
  );
}

function JobCard({
  job,
  colors,
  s,
  selectMode,
  selected,
  onToggleSelect,
  driverText,
  assistantName,
  vehicleText,
  tripText,
  delivery,
  toneColor,
  onOpenDelivery,
  onEdit,
  onDelete,
  onOpenStatus,
  statusMenuOpen,
  onChangeStatus,
  onOpenProof,
  onOpenDetail,
  onShareLine,
}: any) {
  const meta = STATUS_META[(job.status as JobStatus) in STATUS_META ? (job.status as JobStatus) : "pending"];
  const proofs = proofUrls(job.proof_image);
  const gpsFrom = gpsUrl(job.gps_link);
  const gpsTo = gpsUrl(job.gps_link_dest);
  return (
    <View style={[s.jobCard, { backgroundColor: colors.card, borderLeftColor: meta.color }]}>
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 6 }}>
        {selectMode && (
          <TouchableOpacity onPress={onToggleSelect} style={{ marginRight: 8 }}>
            <Ionicons name={selected ? "checkbox" : "square-outline"} size={22} color={colors.primary} />
          </TouchableOpacity>
        )}
        <Text style={[s.jobTime, { color: colors.primary }]}>{formatTime(job.start_time)}</Text>
        {!!job.project_code && (
          <View style={[s.siteTag, { backgroundColor: colors.primary + "18" }]}>
            <Text style={{ color: colors.primary, fontSize: 11, fontWeight: "800" }}>หน้างาน {siteNo(job.project_code)}</Text>
          </View>
        )}
        <View style={{ flex: 1 }} />
        <TouchableOpacity style={[s.statusPill, { backgroundColor: meta.color + "22" }]} onPress={onOpenStatus}>
          <Text style={{ color: meta.color, fontWeight: "800", fontSize: 11 }}>{meta.label}</Text>
          <Ionicons name="chevron-down" size={12} color={meta.color} />
        </TouchableOpacity>
      </View>

      {statusMenuOpen && (
        <View style={[s.inlineList, { marginTop: 0, marginBottom: 8, backgroundColor: colors.bgSecondary, borderColor: colors.border }]}>
          {STATUS_ORDER.map((st) => (
            <TouchableOpacity key={st} style={s.pickerOption} onPress={() => onChangeStatus(st)}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: STATUS_META[st].color }} />
                <Text style={{ color: colors.text, fontSize: 13, fontWeight: job.status === st ? "800" : "500" }}>{STATUS_META[st].label}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <TouchableOpacity activeOpacity={0.7} onPress={onOpenDetail}>
        <Text style={[s.jobCustomer, { color: colors.text }]}>{job.customer_name || "-"}</Text>

        {!!job.customer_phone && (
          <TouchableOpacity
            style={s.jobRow}
            onPress={() => Linking.openURL(`tel:${String(job.customer_phone).replace(/[^0-9]/g, "")}`)}
          >
            <Ionicons name="call" size={13} color={colors.textSecondary} />
            <Text style={[s.jobRowText, { color: colors.primary }]}>
              {job.customer_phone}
              {job.customer_phone2 ? `, ${job.customer_phone2}` : ""}
            </Text>
          </TouchableOpacity>
        )}

        {/* คนขับ (การ์ดในกลุ่มยังไม่มอบหมาย/ผู้ช่วย) + รถ */}
        {!!driverText && (
          <View style={s.jobRow}>
            <Ionicons name="person-outline" size={13} color={colors.textSecondary} />
            <Text style={[s.jobRowText, { color: colors.textSecondary }]}>คนขับ: {driverText}</Text>
          </View>
        )}
        {!!assistantName && (
          <View style={s.jobRow}>
            <Ionicons name="people-outline" size={13} color={colors.textSecondary} />
            <Text style={[s.jobRowText, { color: colors.textSecondary }]}>ผู้ช่วย: {assistantName}</Text>
          </View>
        )}
        <View style={s.jobRow}>
          <Ionicons name="car-outline" size={13} color={vehicleText ? colors.textSecondary : colors.warn} />
          <Text style={[s.jobRowText, { color: vehicleText ? colors.textSecondary : colors.warn }]}>
            {vehicleText || "ยังไม่ระบุรถ"}
            {tripText ? `  ·  ${tripText}` : ""}
          </Text>
        </View>

        {!!job.job_desc && (
          <View style={s.jobRow}>
            <Ionicons name="document-text-outline" size={13} color={colors.textSecondary} />
            <Text style={[s.jobRowText, { color: colors.textSecondary }]} numberOfLines={2}>{job.job_desc}</Text>
          </View>
        )}

        {!!job.origin && (
          <View style={s.jobRow}>
            <Ionicons name="navigate-circle-outline" size={13} color={colors.textSecondary} />
            <Text style={[s.jobRowText, { color: colors.text }]} numberOfLines={2}>รับของ: {job.origin}</Text>
          </View>
        )}
        <View style={s.jobRow}>
          <Ionicons name="location-outline" size={13} color="#ef4444" />
          <Text style={[s.jobRowText, { color: colors.text, fontWeight: "700" }]} numberOfLines={2}>{job.destination || "-"}</Text>
        </View>
        {!!job.load_date && (
          <View style={s.jobRow}>
            <Ionicons name="cube-outline" size={13} color={colors.textSecondary} />
            <Text style={[s.jobRowText, { color: colors.textSecondary }]}>ขึ้นของ {formatShortThaiDate(String(job.load_date).slice(0, 10))}</Text>
          </View>
        )}

        {!!job.group_name && (
          <View style={[s.groupTag, { backgroundColor: colors.primary + "18" }]}>
            <MaterialCommunityIcons name="format-list-group" size={12} color={colors.primary} />
            <Text style={{ color: colors.primary, fontSize: 11, fontWeight: "700" }}>
              {job.group_name}
              {job.group_price ? ` · ฿${Number(job.group_price).toLocaleString()}` : ""}
            </Text>
          </View>
        )}
      </TouchableOpacity>

      {/* ของส่ง (ใบส่งของของรอบที่ผูก) */}
      {delivery && <DeliveryChip info={delivery} toneColor={toneColor} onPress={onOpenDelivery} colors={colors} />}

      {/* Action row */}
      <View style={[s.jobActions, { borderTopColor: colors.border }]}>
        {!!gpsFrom && (
          <TouchableOpacity style={s.actionBtn} onPress={() => Linking.openURL(gpsFrom)} accessibilityLabel="GPS จุดรับของ">
            <Ionicons name="map-outline" size={16} color="#0ea5e9" />
            <Text style={[s.actionTxt, { color: "#0ea5e9" }]}>GPS รับของ</Text>
          </TouchableOpacity>
        )}
        {!!gpsTo && (
          <TouchableOpacity style={s.actionBtn} onPress={() => Linking.openURL(gpsTo)} accessibilityLabel="GPS ปลายทาง">
            <Ionicons name="map" size={16} color="#0ea5e9" />
            <Text style={[s.actionTxt, { color: "#0ea5e9" }]}>GPS ปลายทาง</Text>
          </TouchableOpacity>
        )}
        {proofs.length > 0 && (
          <TouchableOpacity style={s.actionBtn} onPress={() => (proofs.length > 1 ? onOpenDetail() : onOpenProof(proofs[0]))}>
            <Ionicons name="image-outline" size={16} color="#10b981" />
            <Text style={[s.actionTxt, { color: "#10b981" }]}>รูป{proofs.length > 1 ? ` ${proofs.length}` : ""}</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={s.actionBtn} onPress={onShareLine} accessibilityLabel="คัดลอกไป LINE">
          <FontAwesome5 name="line" brand size={15} color="#06c755" />
          <Text style={[s.actionTxt, { color: "#06c755" }]}>LINE</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }} />
        {/* ไม่มีสิทธิ์ = ไม่ส่ง onEdit / onDelete มา = ไม่แสดงปุ่ม */}
        {!!onEdit && (
          <TouchableOpacity style={s.actionBtn} onPress={onEdit}>
            <Ionicons name="create-outline" size={16} color={colors.primary} />
            <Text style={[s.actionTxt, { color: colors.primary }]}>แก้ไข</Text>
          </TouchableOpacity>
        )}
        {!!onDelete && (
          <TouchableOpacity style={s.actionBtn} onPress={onDelete}>
            <Ionicons name="trash-outline" size={16} color="#ef4444" />
            <Text style={[s.actionTxt, { color: "#ef4444" }]}>ลบ</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

// ==================================================================
// Styles
// ==================================================================
const getStyles = (colors: any) =>
  StyleSheet.create({
    container: { flex: 1 },
    header: {
      paddingHorizontal: 14,
      paddingTop: 12,
      paddingBottom: 12,
      borderBottomWidth: 1,
      zIndex: 20,
    },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    searchBox: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: colors.bgSecondary,
      borderRadius: 10,
      paddingHorizontal: 12,
      height: 42,
      borderWidth: 1,
      borderColor: colors.border,
    },
    searchInput: { flex: 1, fontSize: 14, padding: 0 },
    iconBtn: {
      width: 42,
      height: 42,
      borderRadius: 10,
      justifyContent: "center",
      alignItems: "center",
      borderWidth: 1,
    },
    // ตัวกรอง: แผงกล่อง (วันที่ | คนขับ) + สถานะ 2x2 · ทุกอย่างอยู่ในความกว้างจอ ไม่เลื่อนข้าง
    filterBadge: {
      position: "absolute",
      top: -6,
      right: -6,
      minWidth: 18,
      height: 18,
      borderRadius: 9,
      paddingHorizontal: 4,
      backgroundColor: "#ef4444",
      borderWidth: 2,
      justifyContent: "center",
      alignItems: "center",
    },
    filterBadgeTxt: { color: "#fff", fontSize: 10, fontWeight: "800" },
    filterPanel: { marginTop: 10, padding: 10, borderRadius: 14, borderWidth: 1, gap: 8 },
    filterPanelHead: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 2, minHeight: 22 },
    filterPanelTitle: { fontSize: 13, fontWeight: "800" },
    filterLink: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 2 },
    filterLinkTxt: { color: "#ef4444", fontSize: 12, fontWeight: "700" },
    filterGridRow: { flexDirection: "row", gap: 8 },
    filterBox: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 8 },
    filterBoxHalf: { flex: 1, minWidth: 0 },
    filterBoxHead: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 16 },
    filterBoxLabel: { flex: 1, fontSize: 11, fontWeight: "700" },
    // ช่องเลือกหน้าตาเดียวกับ DateField (components/DateTimeField)
    filterControl: { minHeight: 38, borderRadius: 10 },
    filterSelect: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderWidth: 1,
      borderColor: "#e2e8f0",
      paddingHorizontal: 10,
      backgroundColor: "#ffffff",
    },
    filterSelectTxt: { flex: 1, fontSize: 12, color: "#0f172a", fontWeight: "600" },
    statusGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    statusCellFull: { width: "100%" },
    statusCell: { flexGrow: 1, flexBasis: "45%" },
    pickCard: { borderRadius: 16, maxHeight: "75%", overflow: "hidden" },
    pickRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    pickCount: { minWidth: 26, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 10, alignItems: "center" },
    pickupBtn: { flex: 1, borderWidth: 1, borderRadius: 10, paddingVertical: 11, alignItems: "center" },
    noTimeBtn: { alignSelf: "flex-start", paddingVertical: 8 },
    clearPill: { paddingHorizontal: 10, paddingVertical: 8 },
    selectModeBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingVertical: 9,
      borderRadius: 10,
      borderWidth: 1,
    },
    // Driver
    driverCard: {
      borderRadius: 14,
      marginBottom: 10,
      borderWidth: 1,
      overflow: "hidden",
    },
    driverHeader: { flexDirection: "row", alignItems: "center", padding: 12 },
    avatar: {
      width: 40,
      height: 40,
      borderRadius: 20,
      justifyContent: "center",
      alignItems: "center",
      marginRight: 12,
    },
    avatarTxt: { fontWeight: "800", fontSize: 16 },
    driverName: { fontSize: 15, fontWeight: "700" },
    countBadge: {
      minWidth: 26,
      paddingHorizontal: 8,
      height: 24,
      borderRadius: 12,
      justifyContent: "center",
      alignItems: "center",
    },
    jobsWrap: { borderTopWidth: 1, padding: 10 },
    addJobBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      borderWidth: 1,
      borderStyle: "dashed",
      borderRadius: 10,
      paddingVertical: 10,
      marginBottom: 12,
    },
    dateHeadRow: {
      flexDirection: "row",
      alignItems: "center",
      marginBottom: 8,
      marginTop: 4,
    },
    dateBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 14,
    },
    dateBadgeTxt: { color: "#fff", fontSize: 11, fontWeight: "700" },
    dateLine: { flex: 1, height: 1, marginLeft: 10 },
    // Job card
    jobCard: {
      borderRadius: 12,
      padding: 12,
      marginBottom: 10,
      borderLeftWidth: 5,
      elevation: 1,
    },
    jobTime: { fontSize: 15, fontWeight: "800" },
    siteTag: { marginLeft: 8, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
    statusPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 14,
    },
    jobCustomer: { fontSize: 15, fontWeight: "800", marginBottom: 4 },
    jobRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginTop: 3,
    },
    jobRowText: { fontSize: 13, flex: 1 },
    groupTag: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      alignSelf: "flex-start",
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 8,
      marginTop: 8,
    },
    jobActions: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 6,
      marginTop: 10,
      paddingTop: 8,
      borderTopWidth: 1,
    },
    actionBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    actionTxt: { fontSize: 12, fontWeight: "700" },
    // Footer
    footerBar: {
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingVertical: 12,
      paddingBottom: Platform.OS === "ios" ? 28 : 12,
      borderTopWidth: 1,
    },
    groupBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 10,
    },
    // Modal
    modalOverlay: { flex: 1, justifyContent: "flex-end" },
    modalSheet: {
      height: "94%",
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
    },
    modalHead: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      padding: 16,
      borderBottomWidth: 1,
    },
    modalTitle: { fontSize: 17, fontWeight: "800" },
    section: { borderBottomWidth: 1, paddingBottom: 14, marginBottom: 14 },
    sectionTitle: { fontSize: 15, fontWeight: "800", marginBottom: 2 },
    sectionDesc: { fontSize: 12, marginBottom: 10 },
    carTitle: { fontSize: 13, fontWeight: "800", marginBottom: 8 },
    extraBox: { borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 12 },
    hint: { fontSize: 11, marginTop: 4 },
    outlineBtn: {
      borderWidth: 1,
      borderRadius: 10,
      paddingVertical: 10,
      alignItems: "center",
      marginTop: 8,
    },
    fieldLabel: { fontSize: 12, fontWeight: "700", marginBottom: 6 },
    input: {
      borderWidth: 1,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14,
    },
    nowBtn: {
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 10,
      justifyContent: "center",
      alignItems: "center",
    },
    // รายการเลือกแบบต่อใต้ช่อง (ไม่ลอยทับ ใช้ใน ScrollView ได้)
    inlineList: {
      borderWidth: 1,
      borderRadius: 10,
      marginTop: 6,
      overflow: "hidden",
    },
    inlineEmpty: { padding: 12, fontSize: 13 },
    pickerOption: {
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    saveBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingVertical: 14,
      borderRadius: 12,
      marginTop: 8,
    },
    // Complete / Group modal card
    completeCard: { borderRadius: 16, padding: 18 },
    uploadBox: {
      borderWidth: 1,
      borderStyle: "dashed",
      borderRadius: 12,
      paddingVertical: 24,
      alignItems: "center",
      marginBottom: 12,
    },
    removeProof: {
      position: "absolute",
      top: 2,
      right: 2,
      backgroundColor: "#fff",
      borderRadius: 11,
    },
    modalCancel: {
      flex: 1,
      paddingVertical: 12,
      borderRadius: 10,
      borderWidth: 1,
      alignItems: "center",
    },
    modalConfirm: {
      flex: 1.4,
      paddingVertical: 12,
      borderRadius: 10,
      alignItems: "center",
    },
    // Detail modal
    detailSheet: {
      height: "88%",
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
    },
    detailCaption: {
      fontSize: 11,
      fontWeight: "700",
      color: colors.textSecondary,
      marginBottom: 3,
    },
    detailStatusTag: {
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderRadius: 8,
    },
    detailPhoneBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 20,
    },
    detailDivider: { height: 1, marginVertical: 14 },
    detailSectionTitle: { fontSize: 14, fontWeight: "800", marginBottom: 12 },
    detailGpsBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      alignSelf: "flex-start",
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 10,
      borderWidth: 1,
      marginTop: -4,
    },
    detailDescBox: {
      padding: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: "dashed",
      marginTop: 10,
    },
    detailGroupBox: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      padding: 12,
      borderRadius: 10,
      borderWidth: 1,
      marginTop: 12,
    },
    detailNoImg: {
      height: 130,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: "dashed",
      justifyContent: "center",
      alignItems: "center",
    },
  });
