// ═══════════════════════════════════════════════════════════════
//  ระบบเยี่ยมลูกค้าเซลส์ (พอร์ตจากเว็บ sales_visit_map.php · 3 ธ.ค. 69) — 4 แท็บเหมือนเว็บ
//
//  แผนที่        จุดเช็คอิน (รายงานที่มีพิกัด) ของวัน · เลือกคน = เส้นทางตามลำดับเวลา
//                แผงล่าง: แผนงานวันนี้ / เข้าหน้างานวันนี้
//  สรุปรายคน     รายวัน/สัปดาห์/เดือน/ปี (sv_summary_payload) · กดคน = ไปแผนที่วันออกพื้นที่ล่าสุด
//  ลูกค้า        ทะเบียนลูกค้า + ตัวกรอง · นำทาง · ปักหมุดที่ตั้ง (ตำแหน่งปัจจุบัน · ครั้งเดียว)
//  จัดการแผนงาน  คิวของวัน (▲ = ลัดคิว ต้องมีเหตุผล · ▼) · รีเซ็ตลัดคิว · ยกเลิกเข้าพื้นที่
//                งานที่ยังไม่ได้ทำ (+ ไปวันนี้ / เอาออก) · ประวัติการเข้างาน 7/30/90 วัน
//  ข้อมูล: mobile_api/modules/sales_visit_API_mobile.php (เรียก includes/sales_visit_lib.php ชุดเดียวกับเว็บ)
//
//  สิทธิ์: หน้า sales_visit_map.php · แอดมินเห็นทุกคน (ลัดคิว/จัดลำดับได้ แต่เข้าพื้นที่/ปักหมุดไม่ได้)
//  คนอื่นเห็นเฉพาะของตัวเอง · ไม่มีในแอป: ลากสลับแท็บ / จุดทดสอบ / ลบเช็คอิน (ของทดสอบบนเว็บ)
// ═══════════════════════════════════════════════════════════════
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import axios from "axios";
import { useFocusEffect } from "expo-router";
import React, { useCallback, useMemo, useRef, useState } from "react";
import * as Location from "expo-location";
import {
  ActivityIndicator,
  Animated as RNAnimated,
  DeviceEventEmitter,
  PanResponder,
  Vibration,
  Alert,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from "react-native-maps";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "../app/_layout";
import { API_BASE, API_MODULES } from "../constants/config";
import { CalendarPickerModal, DateField, dateToYmd, formatShortThaiDate, ymdToDate } from "./DateTimeField";
import { ReportViewer } from "./ReportViewer";
import { fmtLatLng, openInGoogleMaps, PinPickerModal, PinPoint } from "./PinPickerModal";
import { ExpenseClaimTab } from "./ExpenseClaimTab";
import OwnerTag from "./OwnerTag";
const SV_API = `${API_MODULES}/sales_visit_API_mobile.php`;
export const SALES_VISIT_REFRESH_EVENT = "salesVisitRefresh";
// โหลดฟอร์มรายงานเมื่อกดแก้ไขเท่านั้น เพื่อเปิดเป็นป๊อปอัปเหนือแผนที่โดยไม่เปลี่ยนหน้า
const InlineWriteReportScreen = React.lazy(() => import("../app/(tabs)/write_report"));
// ธีมหลักของแอป (น้ำเงินเดียวกับหน้ารายงานฝ่ายขาย / แถบหัวแอป)
const PRIMARY = "#1d5fd6";

type Team = "" | "marketing" | "bidding";
interface Job {
  customer: string;
  project: string;
  value: string;
  status: string;
  color: string;
}
interface Photo {
  src: string;
  label: string;
  at: string;
  site?: boolean;
  lat?: number;
  lng?: number;
}
interface Stop {
  id: number;
  lat: number;
  lng: number;
  from: "gps" | "photo";
  time: string;
  place: string;
  address: string;
  jobs: Job[];
  note: string;
  next: string;
  who: string;
  photos: Photo[];
  plan?: "in" | "off" | "none";
  planSite?: string;
  planTask?: string;
  dist?: number | null;
  warn?: boolean;
  mine?: boolean; // ฉันเป็นคนส่งรายงานนี้ → ลบจุดเช็คอินได้
}
interface Person {
  name: string;
  img: string;
  color: string;
  office: number;
  stops: Stop[];
}
interface Plan {
  id: number;
  who: string;
  by: string;
  plan_date: string;
  ptime: string;
  place: string;
  lat?: number | null; // 📍 หมุดสถานที่ที่ปักไว้ตอนลงแผน
  lng?: number | null;
  at_site?: boolean; // เช็คอินอยู่ในรัศมีหมุด = ถึงจุดหน้างานแล้ว
  site_dist?: number | null; // ระยะเช็คอินที่ใกล้หมุดสุด (ม.)
  picked: boolean;
  jump: { label?: string; note?: string; at?: string; from?: number; to?: number } | null;
  arrived: string;
  unarrived: boolean;
  entered: string;
  agency: string;
  detail: string;
  // API sends `detail` as a short summary in a few views, while `detail_full`
  // contains the complete text entered when the plan was created.
  detail_full?: string;
  status: string;
  visited: boolean;
  time: string;
  rid?: number; // จุดเช็คอิน (รายงาน) ที่ตรงกับงานนี้ (ในรัศมีหมุด / ชื่อลูกค้า)
  src_rid: number;
  missing: string[];
  result: "won" | "lost" | "";
}
type AddPlanRow = {
  id: string;
  time: string;
  contact: string;
  place: string;
  detail: string;
  pin?: PinPoint | null; // 📍 หมุดสถานที่ (ไม่บังคับ)
};
type AddPlanDay = {
  id: string;
  date: string;
  forWho: string;
  rows: AddPlanRow[];
};
interface DonePoint {
  name: string;
  who: string;
  time: string;
  lat: number | null;
  lng: number | null;
}
interface MapData {
  date: string;
  label: string;
  today: boolean;
  prev: string;
  next: string;
  people: Person[];
  plans: Plan[];
  done: DonePoint[];
  tests?: { id: number; who: string; lat: number | null; lng: number | null; time: string }[]; // จุดทดสอบ (จำลองเช็คอินบนเว็บ)
  sum: { points: number; active: number; team: number; office: number };
}

const initials = (name: string) => {
  const n = name.replace(/^\[ทีม\]\s*/, "").trim();
  return n ? n.slice(0, 2) : "?";
};
const imgUrl = (src: string) => (src ? `${API_BASE}/${src}` : "");
// เรียบร้อย = (มีรายงานหรือเข้าพื้นที่แล้ว) และไม่ได้ถูกยกเลิกเข้าพื้นที่
const isDone = (p: Plan) => !p.unarrived && (p.src_rid > 0 || p.arrived !== "");
const isEntered = (p: Plan) => !p.unarrived && (p.entered !== "" || p.visited);
const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} กม.` : `${m} ม.`);
/** ป้ายสถานะงานในแผน · งานที่ปักหมุด: เช็คอินในรัศมี = "ถึงจุดหน้างานแล้ว" · ยังไม่ถึง = บอกระยะเช็คอินที่ใกล้สุด */
const planStatus = (p: Plan): { kind: "done" | "entered" | "pending"; text: string } => {
  if (isDone(p)) return { kind: "done", text: `เรียบร้อย${p.arrived ? " " + p.arrived : ""}` };
  const t = p.entered || p.time;
  if (p.at_site && !p.unarrived) return { kind: "entered", text: `ถึงจุดหน้างานแล้ว${t ? " " + t : ""}` };
  if (isEntered(p)) return { kind: "entered", text: `เข้าหน้างานแล้ว${t ? " " + t : ""}` };
  if (p.site_dist != null) return { kind: "pending", text: `ยังไม่ถึงหน้างาน (ห่าง ${fmtDist(p.site_dist)})` };
  return { kind: "pending", text: "ยังไม่ได้ไป" };
};

type MainTab = "map" | "summary" | "customers" | "plans" | "expense";
const MAIN_TABS: { k: MainTab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  // ลำดับเดียวกับเว็บ: แผนที่ · ลูกค้า · จัดการแผนงาน (+ เบิกค่าใช้จ่าย ของแอป) · สรุปรายคน
  { k: "map", label: "แผนที่", icon: "map" },
  { k: "customers", label: "ลูกค้า", icon: "business" },
  { k: "plans", label: "จัดการแผนงาน", icon: "list" },
  { k: "expense", label: "เบิกค่าใช้จ่าย", icon: "receipt" },
  { k: "summary", label: "สรุปรายคน", icon: "stats-chart" },
];
// 🎨 จานสีเส้นการเดินทาง: 12 เฉดสี (ทุก 30°) × 6 ระดับความสว่าง + แถวสีเทา → เลือกได้อิสระ (กรอก #RRGGBB เองได้อีกทาง)
const hslHex = (h: number, s: number, l: number) => {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};
const ROUTE_SWATCHES: string[] = [
  ...[25, 35, 45, 55, 68, 80].flatMap((l) => Array.from({ length: 12 }, (_, i) => hslHex(i * 30, 85, l))),
  ...[10, 25, 40, 55, 70, 82, 92, 0, 0, 0, 0, 0].slice(0, 7).map((l) => hslHex(0, 0, l)),
];
const fmtNum = (n: number) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const svPost = async (userId: string | number, fields: Record<string, string | number>) => {
  const fd = new FormData();
  fd.append("user_id", String(userId));
  Object.entries(fields).forEach(([k, v]) => fd.append(k, String(v)));
  const res = await axios.post(SV_API, fd, { headers: { "Content-Type": "multipart/form-data" } });
  return res.data;
};

// ใช้ 2 ที่: หน้าเมนู "แผนที่เยี่ยมลูกค้า" (app/(tabs)/sales_visit_map.tsx · มีแถบแท็บของตัวเอง)
//   และฝังในกล่องแผนงานของหน้ารายงานฝ่ายขาย (write_report.tsx · ใช้แถบแท็บของหน้านั้น สลับในหน้าเดิม)
export type SalesVisitTab = MainTab;
export function SalesVisitBoard({
  tab: tabProp,
  onTabChange,
  hideTabBar,
  onPhoto,
}: {
  tab?: MainTab;
  onTabChange?: (t: MainTab) => void;
  hideTabBar?: boolean;
  onPhoto?: (planId: number) => void; // ปุ่มถ่ายรูปของงานในแผน (เมื่อฝังในหน้าอื่น ให้หน้าปลายทางจัดการเอง)
} = {}) {
  const { user } = useAuth();
  const mapRef = useRef<MapView>(null);

  const [date, setDate] = useState(dateToYmd(new Date()));
  const [team, setTeam] = useState<Team>("");
  const [data, setData] = useState<MapData | null>(null);
  const [me, setMe] = useState("");
  const [seesAll, setSeesAll] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [focus, setFocus] = useState(""); // คนที่เลือกดู ("" = ทุกคน)
  const [tab, setTab] = useState<"plan" | "visit">("plan");
  const [mapType, setMapType] = useState<"standard" | "hybrid">("standard");
  const [showCal, setShowCal] = useState(false);
  const [stopView, setStopView] = useState<Stop | null>(null);
  const [planView, setPlanView] = useState<Plan | null>(null);
  // 📍 ชื่อสถานที่/ที่อยู่จากหมุดของงานที่เปิดดู (สถานที่ที่บันทึกไว้เป็นแค่พิกัด/ว่าง → หาชื่อให้จากพิกัด)
  const [planAddr, setPlanAddr] = useState<{ id: number; text: string } | null>(null);
  React.useEffect(() => {
    const p = planView;
    if (!p || p.lat == null || p.lng == null) return;
    let off = false;
    Location.reverseGeocodeAsync({ latitude: Number(p.lat), longitude: Number(p.lng) })
      .then((res) => {
        if (off) return;
        const a = res?.[0];
        const parts = a
          ? [a.name, a.street && a.street !== a.name ? a.street : "", a.district, a.subregion, a.city, a.region]
              .map((x) => String(x || "").trim())
              .filter(Boolean)
          : [];
        setPlanAddr({ id: p.id, text: Array.from(new Set(parts)).join(" ") });
      })
      .catch(() => !off && setPlanAddr({ id: p.id, text: "" }));
    return () => {
      off = true;
    };
  }, [planView]);
  // 📝 รายงานที่บันทึกในวันที่แสดงอยู่ — ใช้ตัดสินว่าการ์ดไหนเรียบร้อยในวันนี้ (plansToday)
  const [dayReports, setDayReports] = useState<any[]>([]);
  const [dayReadyFor, setDayReadyFor] = useState<string | null>(null); // วันที่โหลดรายงานเสร็จแล้ว
  const dayDate = data?.date;
  const dayReportsRequest = useRef(0);
  const loadDayReports = useCallback(async () => {
    const request = ++dayReportsRequest.current;
    if (!dayDate || !user?.fullname) {
      setDayReports([]);
      return;
    }
    try {
      const res = await axios.get(`${API_BASE}/api_mobile.php?action=get_history`, {
        params: { reporter_name: user.fullname, start_date: dayDate, end_date: dayDate },
      });
      if (request !== dayReportsRequest.current) return;
      const rows: any[] = Array.isArray(res.data?.history) ? res.data.history : [];
      setDayReports(rows.filter((r) => String(r.report_date || "").slice(0, 10) === dayDate && r.source_type === "sales"));
    } catch {
      if (request !== dayReportsRequest.current) return;
      setDayReports([]);
    } finally {
      if (request === dayReportsRequest.current) setDayReadyFor(dayDate);
    }
  }, [dayDate, user?.fullname]);
  React.useEffect(() => {
    void loadDayReports();
    return () => {
      dayReportsRequest.current += 1;
    };
  }, [loadDayReports]);
  // แผนของวันนี้: ผูกรายงานเฉพาะรายงานที่บันทึกในวันนี้เท่านั้น
  // รายการนัดหมายวันถัดไปที่สร้างจากรายงานวันก่อนหน้า จะไม่ถือว่าเรียบร้อยและแสดงเป็นฟอร์มว่าง
  const dayRidSet = useMemo(() => new Set(dayReports.map((r) => Number(r.id))), [dayReports]);
  const plansToday = useMemo(() => {
    const ps = data?.plans ?? [];
    return ps.map((p) => {
      // รายการที่ย้ายมาจากวันอื่น: สถานะเข้าพื้นที่/รายงานของวันเดิมไม่ติดมาที่วันนี้ (แสดงเป็นฟอร์มว่าง)
      if (p.plan_date && dayDate && p.plan_date !== dayDate) return { ...p, src_rid: 0, arrived: "", unarrived: false };
      if (dayReadyFor !== dayDate) return p; // ยังโหลดรายงานของวันนี้ไม่เสร็จ ใช้ข้อมูลเดิมก่อน
      return { ...p, src_rid: p.src_rid > 0 && dayRidSet.has(p.src_rid) ? p.src_rid : 0 };
    });
  }, [data, dayReadyFor, dayDate, dayRidSet]);
  const [reportView, setReportView] = useState<{ report: any | null; plan: Plan } | null>(null);
  const reportCache = useRef<Map<number, any>>(new Map());
  const [photoView, setPhotoView] = useState<string | null>(null);
  const [inlineReport, setInlineReport] = useState<{ id: string; data: string; planId: number } | null>(null);
  const [inlineNewPlanId, setInlineNewPlanId] = useState<number | null>(null);
  const [inlineReportBusy, setInlineReportBusy] = useState(false);
  const photo = (pid: number) => (onPhoto ? onPhoto(pid) : setInlineNewPlanId(pid));
  // แท็บหลักแบบเว็บ: แผนที่ / สรุปรายคน / ลูกค้า / จัดการแผนงาน
  // แผงซ้ายบนแผนที่ (แบบเว็บ) — กว้างไม่เกิน 360 หรือ 82% ของจอ · พับเก็บได้
  const { width: screenW } = useWindowDimensions();
  const panelW = Math.min(360, Math.round(screenW * 0.82));
  const [panelOpen, setPanelOpen] = useState(true);
  const [innerTab, setInnerTab] = useState<MainTab>("map");
  const mainTab = tabProp ?? innerTab;
  const setMainTab = (t: MainTab) => (onTabChange ? onTabChange(t) : setInnerTab(t));
  const visibleMainTabs = seesAll
    ? MAIN_TABS
    : MAIN_TABS.filter((tab) => tab.k === "map" || tab.k === "plans" || tab.k === "expense");
  React.useEffect(() => {
    if (!seesAll && (mainTab === "customers" || mainTab === "summary")) setMainTab("map");
  }, [seesAll, mainTab]);
  const [jumpReasons, setJumpReasons] = useState<Record<string, string>>({});
  const [cusPin, setCusPin] = useState<{ name: string; lat: number; lng: number } | null>(null);
  // 📅 จำนวนงานในแผนต่อวัน (จุดใต้วันที่ในปฏิทิน)
  // รองรับทั้งรูปแบบเดิม {date: จำนวนรวม} และรูปแบบใหม่ {date: {total, done}}
  const [planCounts, setPlanCounts] = useState<Record<string, { total: number; done: number }>>({});
  const countsRange = useRef<{ from: string; to: string } | null>(null);
  const loadCounts = useCallback(
    async (from?: string, to?: string) => {
      if (from && to) countsRange.current = { from, to };
      const r = countsRange.current;
      if (!user?.id || !r) return;
      try {
        const res = await axios.get(SV_API, {
          params: { action: "plan_counts", user_id: user.id, from: r.from, to: r.to, team, who: focus },
        });
        if (res.data?.status === "success") {
          const raw: Record<string, any> = res.data.counts || {};
          const norm: Record<string, { total: number; done: number }> = {};
          Object.keys(raw).forEach((k) => {
            const v = raw[k];
            norm[k] =
              typeof v === "number"
                ? { total: v, done: 0 }
                : { total: Number(v?.total) || 0, done: Number(v?.done) || 0 };
          });
          setPlanCounts(norm);
        }
      } catch (e: any) {
        console.log("❌ plan_counts:", e.response?.data || e.message);
      }
    },
    [user?.id, team, focus],
  );
  React.useEffect(() => {
    loadCounts();
  }, [loadCounts]);

  const load = useCallback(
    async (d: string = date, t: Team = team) => {
      if (!user?.id) return;
      setLoading(true);
      try {
        const res = await axios.get(SV_API, {
          params: { action: "map", user_id: user.id, date: d, team: t },
        });
        if (res.data?.status === "success") {
          setData(res.data.data);
          setMe(String(res.data.me || ""));
          setSeesAll(!!res.data.sees_all);
          if (res.data.jump_reasons) setJumpReasons(res.data.jump_reasons);
          setErr("");
          // ไม่ใช่แอดมิน = ดูของตัวเองเสมอ (เหมือนเว็บ)
          if (!res.data.sees_all) setFocus(String(res.data.me || ""));
        } else {
          setErr(res.data?.message || "โหลดข้อมูลไม่สำเร็จ");
        }
      } catch (e: any) {
        console.log("❌ sales_visit map:", e.response?.data || e.message);
        setErr("เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
      } finally {
        setLoading(false);
      }
    },
    [user?.id, date, team],
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // The report form can be displayed over this screen without a focus change.
  // Refresh all check-in-derived data as soon as that form saves successfully.
  React.useEffect(() => {
    const sub = DeviceEventEmitter.addListener(SALES_VISIT_REFRESH_EVENT, () => {
      void load();
      void loadCounts();
      void loadDayReports();
    });
    return () => sub.remove();
  }, [load, loadCounts, loadDayReports]);

  const goDate = (d: string) => {
    setDate(d);
    load(d, team);
  };
  const goTeam = (t: Team) => {
    setTeam(t);
    load(date, t);
  };

  // 👁 ดูรายละเอียด: มีรายงานแล้ว → ป๊อปอัปรายงานประจำวัน · ยังไม่มีรายงาน → ข้อมูลงานในแผน
  const openPlanDetail = async (plan: Plan) => {
    if (!plan.src_rid) return setPlanView(plan);
    if (!user?.id) return;
    // เปิดป๊อปอัปทันที: ถ้าเคยโหลดรายงานนี้แล้วใช้ของเดิมก่อน แล้วดึงใหม่อยู่เบื้องหลัง
    const cached = reportCache.current.get(plan.src_rid);
    setReportView({ report: cached ?? null, plan });
    try {
      const res = await axios.get(SV_API, { params: { action: "report", user_id: user.id, id: plan.src_rid } });
      if (res.data?.status !== "success") {
        if (!cached) setReportView(null);
        return Alert.alert("แจ้งเตือน", res.data?.message || "ไม่พบรายงาน");
      }
      reportCache.current.set(plan.src_rid, res.data.report);
      setReportView((prev) => (prev && prev.plan.id === plan.id ? { report: res.data.report, plan } : prev));
    } catch (e: any) {
      if (!cached) setReportView(null);
      Alert.alert("แจ้งเตือน", e?.message || "เปิดรายงานไม่สำเร็จ");
    }
  };

  // 🗑️ ลบจุดเช็คอิน (รายงานประจำวัน) — เช่น จุดที่ไม่ได้อยู่ในแผนแล้วค้างอยู่ · ไปถังขยะรายงาน กู้คืนได้
  const deleteCheckin = (s: Stop) =>
    Alert.alert(
      "ลบจุดเช็คอิน",
      `ลบจุดเช็คอิน${s.time ? ` เวลา ${s.time}` : ""} (${s.jobs.map((j) => j.customer).join(", ") || "-"})?\nลบเฉพาะจุดบนแผนที่ — รายงานประจำวันและงานในแผนยังอยู่`,
      [
        { text: "ไม่", style: "cancel" },
        {
          text: "ลบ",
          style: "destructive",
          onPress: async () => {
            try {
              if (!user?.id) return;
              const out = await svPost(user.id, { action: "report_delete", id: s.id });
              if (out?.status !== "success") return Alert.alert("แจ้งเตือน", out?.message || "ลบไม่สำเร็จ");
              setStopView(null);
              load();
              loadCounts();
            } catch (e: any) {
              Alert.alert("แจ้งเตือน", e?.message || "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
            }
          },
        },
      ],
    );

  const editReportInline = async (plan: Plan) => {
    if (!plan.src_rid) return photo(plan.id);
    if (!user?.id) return;
    setInlineReportBusy(true);
    try {
      const res = await axios.get(SV_API, { params: { action: "report", user_id: user.id, id: plan.src_rid } });
      if (res.data?.status !== "success") return Alert.alert("แจ้งเตือน", res.data?.message || "ไม่พบรายงาน");
      setInlineReport({ id: String(plan.src_rid), data: JSON.stringify(res.data.report), planId: plan.id });
    } catch (e: any) {
      Alert.alert("แจ้งเตือน", e?.message || "เปิดรายงานไม่สำเร็จ");
    } finally {
      setInlineReportBusy(false);
    }
  };

  const people = data?.people ?? [];
  const shownPeople = useMemo(
    () => (focus ? people.filter((p) => p.name === focus) : people),
    [people, focus],
  );
  // 🎨 สีเส้นการเดินทาง (แบบเว็บ): เลือกได้อิสระ · จำในเครื่องแยกตามบัญชี · เห็นเฉพาะคนที่ตั้ง
  //   แอดมิน = ตั้งสีแยกทีละคน (คนที่เลือกอยู่) · user = สีเดียวสำหรับเส้นของตัวเอง · ว่าง = สีประจำคน
  //   หมุด/เส้นของคนนั้นใช้สีนี้ทั้งหมด (ผ่าน colorOf)
  const [routeColors, setRouteColors] = useState<Record<string, string>>({});
  const [myRouteColor, setMyRouteColor] = useState("");
  const routeKey = `svRouteColor:${me}`;
  React.useEffect(() => {
    if (!me) return;
    AsyncStorage.getItem(routeKey)
      .then((v) => {
        if (!v) return;
        if (seesAll) {
          try {
            const o = JSON.parse(v);
            if (o && typeof o === "object") setRouteColors(o);
          } catch {}
        } else if (/^#[0-9a-f]{6}$/i.test(v)) setMyRouteColor(v);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, seesAll]);
  const colorOf = useMemo(() => {
    const m: Record<string, string> = {};
    people.forEach((p) => {
      const own = seesAll ? routeColors[p.name] : p.name === me ? myRouteColor : "";
      m[p.name] = own || p.color;
    });
    return m;
  }, [people, seesAll, routeColors, myRouteColor, me]);

  // 📍 งานในแผนที่ปักหมุดสถานที่ไว้
  const planPins = useMemo(
    () => plansToday.filter((p) => (!focus || p.who === focus) && p.lat != null && p.lng != null),
    [plansToday, focus],
  );
  // จุดเช็คอินที่เคยผูกกับงาน แต่สถานะงานถูกยกเลิก/ไม่อยู่ในพื้นที่แล้ว
  // ต้องไม่กลับมาแสดงในหมุดดิบและเส้นเวลา แม้ API จะยังส่ง at_site/time เดิมมา
  // ถ้าจุดเดียวกันยังผูกกับงานที่มีสถานะอยู่ ให้คงไว้
  const cancelledStopIds = useMemo(() => {
    const cancelled = new Set<number>();
    const stillUsed = new Set<number>();
    plansToday.forEach((p) => {
      const ids = [p.rid, p.src_rid].map(Number).filter(Boolean);
      ids.forEach((id) => (!isDone(p) && !isEntered(p) ? cancelled.add(id) : stillUsed.add(id)));
    });
    stillUsed.forEach((id) => cancelled.delete(id));
    return cancelled;
  }, [plansToday]);
  const visibleStopsOf = useCallback(
    (person: Person) => person.stops.filter((stop) => !cancelledStopIds.has(Number(stop.id))),
    [cancelledStopIds],
  );
  // เลื่อนแผนที่ให้เห็นทุกจุดที่แสดง (จุดเช็คอิน + หมุดสถานที่ในแผน)
  const fitAll = useCallback(() => {
    const coords = [
      ...shownPeople.flatMap((p) => visibleStopsOf(p).map((s) => ({ latitude: s.lat, longitude: s.lng }))),
      ...planPins.map((p) => ({ latitude: Number(p.lat), longitude: Number(p.lng) })),
    ];
    if (!coords.length || !mapRef.current) return;
    const lats = coords.map((c) => c.latitude);
    const lngs = coords.map((c) => c.longitude);
    // จุดเดียว/จุดติดกัน → fitToCoordinates ซูมสุดจนไม่เห็นถนน · ใช้ระยะซูมขั้นต่ำแทน
    if (Math.max(...lats) - Math.min(...lats) < 0.01 && Math.max(...lngs) - Math.min(...lngs) < 0.01) {
      mapRef.current.animateToRegion(
        {
          latitude: (Math.max(...lats) + Math.min(...lats)) / 2,
          longitude: (Math.max(...lngs) + Math.min(...lngs)) / 2,
          latitudeDelta: 0.03,
          longitudeDelta: 0.03,
        },
        600,
      );
      return;
    }
    {
      mapRef.current.fitToCoordinates(coords, {
        // แผงซ้ายเปิดอยู่ = เว้นด้านซ้ายให้หมุดไม่ไปอยู่ใต้แผง
        edgePadding: { top: 60, right: 60, bottom: 60, left: panelOpen ? panelW + 40 : 50 },
        animated: true,
      });
    }
  }, [shownPeople, visibleStopsOf, planPins, panelOpen, panelW]);

  React.useEffect(() => {
    const t = setTimeout(fitAll, 400);
    return () => clearTimeout(t);
  }, [fitAll]);

  const flyTo = (lat: number, lng: number) =>
    mapRef.current?.animateToRegion({ latitude: lat, longitude: lng, latitudeDelta: 0.01, longitudeDelta: 0.01 }, 700);

  // ── แผนงานวันนี้: แยกคน · ยังไม่ได้ไปก่อน (ตามลำดับคิว) แล้วเรียบร้อย (ล่าสุดก่อน) — pendFirst() ของเว็บ
  const planGroups = useMemo(() => {
    const plans = plansToday.filter((p) => !focus || p.who === focus);
    const whoOrder: string[] = [];
    plans.forEach((p) => !whoOrder.includes(p.who) && whoOrder.push(p.who));
    if (me && whoOrder.includes(me)) whoOrder.splice(0, 0, ...whoOrder.splice(whoOrder.indexOf(me), 1));
    return whoOrder.map((who) => {
      const list = plans.filter((p) => p.who === who);
      const pend = list.filter((p) => !isDone(p));
      const fin = list.filter(isDone).sort((a, b) => b.arrived.localeCompare(a.arrived));
      return { who, pend, fin };
    });
  }, [plansToday, focus, me]);
  // เวลาของจุดเช็คอินแต่ละจุด (id รายงาน → HH:MM) ใช้หาเวลาเช็คอินของงานจากรายงานที่ผูกไว้
  const stopTimeOf = useMemo(() => {
    const m = new Map<number, string>();
    people.forEach((pp) => pp.stops.forEach((s) => m.set(Number(s.id), s.time || "")));
    return m;
  }, [people]);
  // เวลาที่ไปถึงจุดนั้นจริง: เช็คอินที่ตรงกับงาน (ในรัศมีหมุด/ชื่อลูกค้า) → เวลาเข้าหน้างาน → เวลาเรียบร้อย · "" = ยังไม่ได้ไป
  const visitTime = (p: Plan) => {
    // งานที่มีรายงานผูกไว้ = ใช้เวลาของจุดเช็คอินของรายงานนั้นเอง (ไม่ใช่จุดเช็คอินที่ใกล้ที่สุด)
    //   เช็คอิน 2 ครั้งจากที่เดียวกัน → ระบบจับคู่ตามระยะได้เช็คอินแรกทั้งคู่ ลำดับ 1/2 จึงเพี้ยน
    if (!p.unarrived && p.src_rid && stopTimeOf.has(Number(p.src_rid))) return stopTimeOf.get(Number(p.src_rid)) || "99:99";
    // เช็คอินอยู่ในรัศมีหมุด (≤ 500 ม.) = ไปถึงจุดนั้นแล้วตามตำแหน่งจริง → นับลำดับ + รวมเป็นหมุดเดียวเสมอ
    //   (แม้กด "ยกเลิกเข้าพื้นที่" — งานไม่เรียบร้อย หมุดเป็นสีขาว แต่ไม่แยกเป็น 2 จุดซ้อนกัน)
    if (p.unarrived) return "";
    // `at_site`/`time` อาจเป็นค่าค้างหลังยกเลิก จึงนับได้เฉพาะสถานะที่ยัง active
    if (p.at_site && p.time && (isDone(p) || isEntered(p))) return p.time;
    if (p.visited && p.time) return p.time;
    if (p.entered) return p.entered;
    if (isDone(p)) return p.arrived || "99:99";
    return "";
  };
  // 🔢 ลำดับการไปของแต่ละคน (เลข 1 2 3 บนหมุด + เส้นโยง) = ลำดับเวลาเช็คอินจริง · ยังไม่ได้ไป = ไม่มีเลข
  //   หมุดที่อยู่ใกล้กันไม่เกิน ~30 ม. จะแยกเป็นคนละหมุดและกระจายตำแหน่งแสดงผลเล็กน้อย เพื่อให้แตะเลือกแต่ละงานได้
  const visitOrder = useMemo(() => {
    const no = new Map<number, number>();
    const routes: { who: string; pts: { latitude: number; longitude: number }[] }[] = [];
    const markers: { key: string; who: string; lat: number; lng: number; plans: Plan[]; nos: number[] }[] = [];
    const near = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
      Math.abs(a.lat - b.lat) < 0.0003 && Math.abs(a.lng - b.lng) < 0.0003; // ≈ 30 ม.
    planGroups.forEach((g) => {
      // เลขลำดับ = ลำดับเวลาที่ "ไปถึงจริง" (เช็คอินที่จุดนั้น / เรียบร้อย) เท่านั้น · ยังไม่ได้ไป = ไม่มีเลข
      const all = [...g.fin, ...g.pend];
      // 1 จุดเช็คอิน = นับให้งานเดียว (งานอยู่ใกล้กัน < 500 ม. เช็คอินครั้งเดียวไม่ทำให้ทุกงานขึ้นว่าไปแล้ว)
      //   ลำดับสิทธิ์: งานที่เรียบร้อยแล้ว (รายงานของเช็คอินนั้นผูกกับงานนี้) → งานที่อยู่ใกล้จุดเช็คอินที่สุด
      const owner = new Set<number>();
      const effTime = new Map<number, string>();
      [...all]
        .sort((a, b) => Number(isDone(b)) - Number(isDone(a)) || (a.site_dist ?? 1e9) - (b.site_dist ?? 1e9))
        .forEach((p) => {
          const t = visitTime(p);
          if (!t) return;
          const sid = Number((isDone(p) ? p.src_rid || p.rid : p.rid) || 0);
          if (sid && owner.has(sid)) return; // เช็คอินนี้เป็นของงานอื่นแล้ว → งานนี้ยังไม่ได้ไป
          // จองเฉพาะจุดเช็คอินของงานนี้เอง (งานเรียบร้อย = เช็คอินของรายงานที่ผูก) — ไม่จองจุดที่จับคู่ตามระยะเพิ่ม
          //   (เช็คอินหลายครั้งจากที่เดียวกัน จุดที่ใกล้สุดอาจเป็นเช็คอินของงานอื่น → งานนั้นจะไม่ได้เลข)
          if (sid) owner.add(sid);
          effTime.set(p.id, t);
        });
      const visited = all
        .filter((p) => effTime.has(p.id))
        .sort((a, b) => (effTime.get(a.id) || "").localeCompare(effTime.get(b.id) || ""));
      // เลข 1 = จุดที่เช็คอินครั้งแรก · 2 = ถัดมา … (ยังไม่ได้เช็คอิน = ไม่มีเลข)
      visited.forEach((p, i) => no.set(p.id, i + 1));
      // หมุด: ที่ไปแล้วตามลำดับก่อน แล้วตามด้วยที่ยังไม่ได้ไป (ไม่มีเลข)
      const seq = [...visited, ...all.filter((p) => !visited.includes(p))];
      const pinned = seq.filter((p) => p.lat != null && p.lng != null);
      const mine: typeof markers = [];
      const displayPoint = (p: Plan) => {
        const pt = { lat: Number(p.lat), lng: Number(p.lng) };
        const overlap = pinned.filter((q) => near({ lat: Number(q.lat), lng: Number(q.lng) }, pt));
        const overlapIndex = overlap.findIndex((q) => q.id === p.id);
        const angle = overlap.length > 1 ? (Math.PI * 2 * overlapIndex) / overlap.length : 0;
        const spread = overlap.length > 1 ? 0.00011 : 0;
        return {
          lat: pt.lat + Math.cos(angle) * spread,
          lng: pt.lng + Math.sin(angle) * spread,
        };
      };
      pinned.forEach((p) => {
        // งานที่พิกัดทับ/ใกล้กันมากต้องแสดงแยกทุกงาน ไม่รวมเป็นหมุดเดียว
        // จึงกระจายเฉพาะตำแหน่ง "แสดงผล" ราว 12 ม. รอบพิกัดจริง
        const pt = displayPoint(p);
        mine.push({
          key: `${g.who}-${p.id}`,
          who: g.who,
          lat: pt.lat,
          lng: pt.lng,
          plans: [p],
          nos: [no.get(p.id) ?? 0],
        });
      });
      markers.push(...mine);
      // เส้นทางใช้จุดเช็คอินจริงทั้งหมดของคนนี้ เรียงตามเวลา ไม่จำกัดแค่
      // งานที่มีหมุดในแผน เพื่อให้เส้นวิ่งครบทุกจุดที่เช็คอิน
      const pts: { latitude: number; longitude: number }[] = [];
      const personStops = (people.find((person) => person.name === g.who)?.stops ?? [])
        .filter((stop) => !cancelledStopIds.has(Number(stop.id)))
        .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));
      personStops.forEach((stop) => {
        const pt = { lat: stop.lat, lng: stop.lng };
        const last = pts[pts.length - 1];
        if (!last || !near({ lat: last.latitude, lng: last.longitude }, pt)) pts.push({ latitude: pt.lat, longitude: pt.lng });
      });
      if (pts.length > 1) routes.push({ who: g.who, pts });
    });
    // จุดเช็คอินที่ผูกกับหมุดแผนงานแล้ว ใช้หมุดแผนงานแสดงแทนเพื่อไม่ให้ซ้อนกัน
    // งานที่ถูกยกเลิกไม่มีเลขใน `no` จึงไม่ซ่อนจุดเช็คอินของงานนั้นโดยไม่ตั้งใจ
    const hideStops = new Set<number>();
    planGroups.forEach((g) =>
      [...g.fin, ...g.pend].forEach((p) => {
        if (p.lat == null || p.lng == null || !no.has(p.id)) return;
        if (p.rid) hideStops.add(Number(p.rid));
        if (p.src_rid) hideStops.add(Number(p.src_rid));
      }),
    );
    return { no, routes, markers, hideStops };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planGroups, people, cancelledStopIds, stopTimeOf]);
  // หมุดรวมหลายงาน → เลือกงานที่จะดู
  const openPinGroup = (plans: Plan[]) => {
    if (plans.length === 1) return openPlanDetail(plans[0]);
    Alert.alert(
      "งานที่สถานที่นี้",
      undefined,
      [
        ...plans.map((p) => ({
          text: `${visitOrder.no.get(p.id) ?? "-"}. ${p.agency}${p.ptime ? ` (${p.ptime.slice(0, 5)})` : ""}${isDone(p) ? " ✓" : ""}`,
          onPress: () => openPlanDetail(p),
        })),
        { text: "ปิด", style: "cancel" as const },
      ],
      { cancelable: true },
    );
  };

  // ── เข้าหน้างานวันนี้: ทุกเช็คอินเรียงตามเวลา
  const visits = useMemo(
    () =>
      shownPeople
        .flatMap((p) => visibleStopsOf(p).map((s) => ({ ...s, person: p.name, color: colorOf[p.name] || p.color })))
        .sort((a, b) => (a.time || "99").localeCompare(b.time || "99")),
    [shownPeople, visibleStopsOf, colorOf],
  );

  const tests = (data?.tests ?? []).filter((t) => !focus || t.who === focus);
  const planCount = plansToday.filter((p) => !focus || p.who === focus);
  const doneCount = planCount.filter(isDone).length;
  // เส้นเวลาเช็คอินบนแผนที่: ใช้ช่วงเวลาทำงาน 08:00–18:00 และตรึงจุดที่
  // เช็คอินก่อน/หลังช่วงไว้ที่ขอบ เพื่อให้ยังเห็นว่ามีการเช็คอินเกิดขึ้น
  const timelineStart = 8 * 60;
  const timelineEnd = 18 * 60;
  const timelineStops = useMemo(
    () =>
      visits.map((v) => {
        const match = String(v.time || "").match(/(\d{1,2}):(\d{2})/);
        const minutes = match ? Number(match[1]) * 60 + Number(match[2]) : timelineStart;
        const percent = Math.max(0, Math.min(100, ((minutes - timelineStart) / (timelineEnd - timelineStart)) * 100));
        return { ...v, percent };
      }),
    [visits],
  );
  const timelineName = focus || me || "เช็คอินวันนี้";
  const [legendOpen, setLegendOpen] = useState(true); // คำอธิบายหมุดใต้เส้นเวลา (เปิด/ปิดได้)
  const [timelineOpen, setTimelineOpen] = useState(true); // การ์ดเส้นเวลาทั้งใบ (ปิด = เหลือแถบหัว)
  // 📍 Android: หมุดแบบกำหนดเอง + tracksViewChanges={false} ถูกถ่ายภาพไว้ก่อนตัวเลขวาดเสร็จ → หมุดว่างไม่มีเลข
  //   ให้หมุดวาดใหม่ได้ช่วงสั้น ๆ หลังข้อมูลหมุดเปลี่ยน แล้วหยุด (ไม่วาดตลอดเวลา = แผนที่ไม่หน่วง) · iOS ไม่มีปัญหานี้
  const [trackPins, setTrackPins] = useState(Platform.OS === "android");
  const pinSig = useMemo(
    () =>
      JSON.stringify([
        visitOrder.markers.map((m) => [m.key, m.nos, m.plans.map(isDone)]),
        shownPeople.map((p) => visibleStopsOf(p).map((s) => s.id)),
        focus,
        colorOf, // เปลี่ยนสีเส้น/หมุด → ให้หมุดวาดใหม่ (Android)
      ]),
    [visitOrder, shownPeople, visibleStopsOf, focus, colorOf],
  );
  // แผนที่ยังโหลดไม่เสร็จ (เช่น เพิ่งสลับไปดูคนอื่น / เครื่องช้า) → ภาพหมุดที่ถ่ายไว้จะว่าง จึงรอ onMapReady ก่อนค่อยเริ่มนับเวลาหยุดวาด
  const [mapReady, setMapReady] = useState(false);
  React.useEffect(() => {
    if (mainTab !== "map") setMapReady(false); // ออกจากแท็บแผนที่ = MapView ถูกถอด → กลับมาต้องรอโหลดใหม่
  }, [mainTab]);
  React.useEffect(() => {
    if (Platform.OS !== "android") return;
    setTrackPins(true);
    if (!mapReady) return;
    const t = setTimeout(() => setTrackPins(false), 3000);
    return () => clearTimeout(t);
  }, [pinSig, mapReady]);
  // 🎨 แผงเลือกสีเส้น: คนที่กำลังตั้งสี = แอดมิน → คนที่เลือกอยู่ (ทั้งทีม = ยังตั้งไม่ได้) · user → ตัวเอง
  const [colorOpen, setColorOpen] = useState(false);
  const [hexDraft, setHexDraft] = useState("");
  const colorTarget = seesAll ? focus || "" : me;
  const routeColor = !colorTarget ? "" : seesAll ? routeColors[colorTarget] || "" : myRouteColor;
  const pickRouteColor = (c: string) => {
    if (!colorTarget) return;
    const ok = /^#[0-9a-f]{6}$/i.test(c);
    if (seesAll) {
      const next = { ...routeColors };
      if (ok) next[colorTarget] = c.toLowerCase();
      else delete next[colorTarget];
      setRouteColors(next);
      AsyncStorage.setItem(routeKey, JSON.stringify(next)).catch(() => {});
    } else {
      setMyRouteColor(ok ? c.toLowerCase() : "");
      (ok ? AsyncStorage.setItem(routeKey, c.toLowerCase()) : AsyncStorage.removeItem(routeKey)).catch(() => {});
    }
    setHexDraft(ok ? c.toUpperCase() : "");
  };

  // ── การ์ดงานในแผน
  const renderPlan = (p: Plan, qNo: number) => {
    const done = isDone(p);
    const entered = !done && isEntered(p);
    const nowHm = new Date().toTimeString().slice(0, 5);
    const late = !done && !entered && !!p.ptime && !!data?.today && p.ptime.slice(0, 5) < nowHm;
    return (
      <PlanCard
        key={p.id}
        q={qNo}
        agency={p.agency}
        sub={p.detail || "--"}
        place={p.place}
        ptime={p.ptime}
        late={late}
        status={planStatus(p)}
        fromPlan={p.picked && p.plan_date !== data?.date ? p.plan_date : ""}
        hasReport={p.src_rid > 0}
        result={p.result}
        jump={p.jump as any}
        missing={p.missing}
        compact
        right={
          // ทุกการ์ด ทุกวันที่ (อดีต/ปัจจุบัน/อนาคต) รวมโหมดดูอย่างเดียวของแอดมิน/ผู้ดูแล
          // งานที่เรียบร้อยแล้ว: เหลือเฉพาะปุ่มดูรายละเอียด
          <View style={{ flexDirection: "row", gap: 6 }}>
            <TouchableOpacity style={styles.cardPhotoBtn} onPress={() => openPlanDetail(p)} disabled={inlineReportBusy}>
              <Ionicons name="information-circle-outline" size={14} color="#34506b" />
              <Text style={styles.cardPhotoText}>ดูรายละเอียด</Text>
            </TouchableOpacity>
            {/* แก้ไข/ถ่ายรูปได้เฉพาะแผนงาน "วันนี้" — งานวันอื่น/งานที่ยังไม่ทำ ต้องดึงเข้าแผนวันนี้ก่อน */}
            {!done && !!data?.today && (
              <TouchableOpacity style={styles.cardPhotoBtn} onPress={() => editReportInline(p)} disabled={inlineReportBusy}>
                <Ionicons name="camera" size={14} color="#34506b" />
                <Text style={styles.cardPhotoText}>ถ่ายรูป</Text>
              </TouchableOpacity>
            )}
          </View>
        }
      />
    );
  };

  const focusedPerson = focus ? people.find((p) => p.name === focus) : undefined;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#eef1f4" }} edges={["bottom"]}>
      {/* ── แท็บหลัก (เหมือนเว็บ) ── */}
      {!hideTabBar && (
        <View style={{ paddingHorizontal: 10, paddingTop: 10, paddingBottom: 4 }}>
          {/* กดค้างที่แท็บ = จัดลำดับ (จำไว้ในเครื่อง เหมือนเว็บ) */}
          <ReorderTabs storageKey="svTabOrder:visit" tabs={visibleMainTabs} value={mainTab} onChange={setMainTab} />
        </View>
      )}

      {/* ── วันที่ + ทีม (แท็บแผนที่ / จัดการแผนงาน / เบิกค่าใช้จ่าย) ── */}
      {(mainTab === "map" || mainTab === "plans" || mainTab === "expense") && (
      <View style={styles.topBar}>
        {/* ปฏิทินสัปดาห์แบบดีไซน์ (จุด = จำนวนงานในแผนของวันนั้น · ดูทั้งเดือนได้) */}
        <WeekCalendar
          value={date}
          onSelect={goDate}
          counts={planCounts}
          onRangeChange={(f, t) => loadCounts(f, t)}
          resetting={loading}
          onReset={() => {
            // ปฏิทินเลือกวันนี้ให้แล้ว (goDate โหลดเอง) · อยู่วันนี้อยู่แล้ว = โหลดใหม่
            if (date === dateToYmd(new Date())) load();
            loadCounts();
          }}
        />
        {/* ทีม (ย่อเป็นปุ่มเดียว) + ตัวเลขของวัน */}
        <View style={[styles.teamRow, { marginTop: 2 }]}>
          {/* ผู้ใช้ทั่วไป: แสดงแค่ชื่อตัวเอง (เห็นเฉพาะข้อมูลของตัวเองอยู่แล้ว) · แอดมิน: เลือกทีม */}
          {!seesAll ? (
            <View style={styles.teamPick}>
              <View style={[styles.meDot, { backgroundColor: colorFor(me || "?") }]}>
                <Text style={styles.meDotText}>{initials(me)}</Text>
              </View>
              <Text style={styles.teamPickText} numberOfLines={1}>
                {me || "-"}
              </Text>
            </View>
          ) : (
          <TouchableOpacity
            style={styles.teamPick}
            onPress={() =>
              Alert.alert(
                "เลือกทีม",
                undefined,
                (
                  [
                    ["", "ทุกทีม"],
                    ["marketing", "ทีมการตลาด"],
                    ["bidding", "ทีมประมูล"],
                  ] as [Team, string][]
                ).map(([k, label]) => ({ text: (team === k ? "✓ " : "") + label, onPress: () => goTeam(k) })),
                { cancelable: true },
              )
            }
          >
            <Ionicons name="people" size={14} color={PRIMARY} />
            <Text style={styles.teamPickText}>
              {team === "marketing" ? "ทีมการตลาด" : team === "bidding" ? "ทีมประมูล" : "ทุกทีม"}
            </Text>
            <Ionicons name="chevron-down" size={14} color="#4a6178" />
          </TouchableOpacity>
          )}
          {data && (
            <View style={{ flexDirection: "row", gap: 6, marginLeft: "auto" }}>
              <Text style={styles.sumPill}>
                <Text style={{ fontWeight: "800", color: "#0b2540" }}>{data.sum.points}</Text> จุด
              </Text>
              <Text style={styles.sumPill}>
                <Text style={{ fontWeight: "800", color: "#0b2540" }}>
                  {data.sum.active}/{data.sum.team}
                </Text>{" "}
                คน
              </Text>
            </View>
          )}
        </View>
        {/* แอดมิน: เลือกดูทีละคน (เส้นทาง + แผนงานของคนนั้น) */}
        {seesAll && people.length > 0 && (
          <View style={{ marginTop: 8 }}>
            <PersonPicker
              people={people.map((p) => ({ name: p.name, count: visibleStopsOf(p).length, color: p.color }))}
              value={focus}
              onChange={setFocus}
              hint={mainTab === "map" ? "เลือกพนักงานเพื่อดูเส้นทาง" : "เลือกพนักงานเพื่อดูแผนงาน"}
            />
          </View>
        )}
        {!!err && <Text style={styles.errText}>{err}</Text>}
      </View>
      )}

      {seesAll && mainTab === "summary" && user?.id && (
        <SummaryTab
          userId={user.id}
          seesAll={seesAll}
          onOpenPerson={(name, day) => {
            if (seesAll) setFocus(name);
            setMainTab("map");
            if (day) goDate(day);
          }}
        />
      )}
      {seesAll && mainTab === "customers" && user?.id && (
        <CustomersTab
          userId={user.id}
          seesAll={seesAll}
          onOpenDay={(day) => {
            setMainTab("map");
            goDate(day);
          }}
          onShowOnMap={(c) => {
            setCusPin(c);
            setMainTab("map");
            setPanelOpen(false);
            setTimeout(() => flyTo(c.lat, c.lng), 500);
          }}
        />
      )}
      {mainTab === "plans" && user?.id && data && (
        <PlansTab
          userId={user.id}
          data={data}
          team={team}
          me={me}
          seesAll={seesAll}
          focus={focus}
          jumpReasons={jumpReasons}
          reload={() => {
            load();
            loadCounts(); // งานย้ายวัน/เพิ่มเข้าวันนี้ → จุดในปฏิทินเปลี่ยนตาม
          }}
          onPhoto={photo}
          onEditReport={editReportInline}
          onPlanDetail={openPlanDetail}
          onOpenDay={(day, who) => {
            if (seesAll && who) setFocus(who);
            setMainTab("map");
            goDate(day);
          }}
        />
      )}

      {mainTab === "expense" && user?.id && data && (
        <ExpenseClaimTab
          userId={user.id}
          date={data.date}
          me={me}
          seesAll={seesAll}
          focus={focus}
          plans={plansToday.map((p) => ({ id: p.id, agency: p.agency, who: p.who, place: p.place }))}
          onOpenPlan={(pid, name) => {
            const p = plansToday.find((x) => x.id === pid);
            if (p) openPlanDetail(p);
            else Alert.alert(name || "งาน", "งานนี้ไม่อยู่ในแผนของวันนี้แล้ว (อาจถูกลบหรือย้ายไปวันอื่น)");
          }}
        />
      )}

      {mainTab === "map" && (
      <View style={{ flex: 1 }}>
      {/* ── แผนที่ (เต็มพื้นที่ · แผงแผนงาน/เข้าหน้างานลอยด้านซ้ายแบบเว็บ) ── */}
      <View style={StyleSheet.absoluteFill}>
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          // iOS ใช้ Apple Maps (ไม่มี Google Maps API key ฝั่ง iOS ใน app.json · Expo Go iOS ไม่รองรับ Google) — Android ใช้ Google
          provider={Platform.OS === "android" ? PROVIDER_GOOGLE : undefined}
          mapType={mapType}
          onMapReady={() => setMapReady(true)}
          initialRegion={{ latitude: 13.3, longitude: 101.2, latitudeDelta: 9, longitudeDelta: 9 }}
        >
          {/* เส้นทางของคนที่เลือก (เรียงตามเวลาเช็คอิน) — มีเส้นโยงของหมุดงานแล้ว = ไม่วาดซ้อนอีกเส้น */}
          {focusedPerson && visibleStopsOf(focusedPerson).length > 1 && !visitOrder.routes.some((r) => r.who === focusedPerson.name) && (
            <Polyline
              coordinates={visibleStopsOf(focusedPerson).map((s) => ({ latitude: s.lat, longitude: s.lng }))}
              strokeColor={colorOf[focusedPerson.name] || focusedPerson.color}
              strokeWidth={4}
            />
          )}
          {/* จุดเช็คอิน — ที่ตรงกับงานที่ปักหมุดไว้ ใช้หมุดของงานนั้นแสดงแทน (เลขลำดับการไปจริง) */}
          {shownPeople.map((p) =>
            visibleStopsOf(p).map((s, i) => visitOrder.hideStops.has(s.id) ? null : (
              <Marker
                key={`s-${s.id}`}
                coordinate={{ latitude: s.lat, longitude: s.lng }}
                onPress={() => setStopView(s)}
                // หมุดวงกลม: จุดกึ่งกลางวงกลม = พิกัดจริง (Android ค่าเริ่มต้นเอาขอบล่างไปไว้ที่พิกัด → เส้นไม่ผ่านกลางหมุด)
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={trackPins}
              >
                <View style={styles.pinWrap}>
                  <View
                    style={[
                      styles.pin,
                      { backgroundColor: colorOf[p.name] || p.color, borderColor: s.plan === "off" ? "#f59e0b" : "#fff" },
                    ]}
                  >
                    <Text style={styles.pinText}>{focus ? String(i + 1) : initials(p.name)}</Text>
                  </View>
                  {s.warn && (
                    <View style={styles.pinWarn}>
                      <Text style={{ color: "#fff", fontSize: 9, fontWeight: "900" }}>!</Text>
                    </View>
                  )}
                  {s.photos.some((ph) => ph.site) && (
                    <View style={styles.pinCam}>
                      <Ionicons name="camera" size={8} color="#fff" />
                    </View>
                  )}
                </View>
              </Marker>
            )),
          )}
          {/* ที่ตั้งลูกค้าที่กด "ดูบนแผนที่" จากแท็บลูกค้า */}
          {cusPin && (
            <Marker
              key={`cus-${cusPin.name}`}
              coordinate={{ latitude: cusPin.lat, longitude: cusPin.lng }}
              title={`🏢 ${cusPin.name}`}
              description="ที่ตั้งลูกค้า"
              tracksViewChanges={trackPins}
            >
              <View style={styles.cusPin}>
                <Ionicons name="business" size={16} color="#fff" />
              </View>
            </Marker>
          )}
          {/* ลูกค้าที่กด "จบงาน" (ส่งสินค้าสำเร็จ) */}
          {(data?.done ?? [])
            .filter((d) => d.lat !== null && d.lng !== null && (!focus || d.who === focus))
            .map((d, i) => (
              <Marker
                key={`d-${i}`}
                coordinate={{ latitude: Number(d.lat), longitude: Number(d.lng) }}
                title={`🏁 ${d.name}`}
                description={`${d.who} · ${d.time}`}
                tracksViewChanges={trackPins}
              >
                <Ionicons name="flag" size={24} color="#16a34a" />
              </Marker>
            ))}
          {/* 🔗 เส้นโยงจุดที่จะไปตามลำดับ 1 → 2 → 3 (เส้นทึบสีประจำคน) */}
          {visitOrder.routes.map((r) => (
            <Polyline key={`route-${r.who}`} coordinates={r.pts} strokeColor={colorOf[r.who] || "#4a6178"} strokeWidth={4} />
          ))}
          {/* 📍 หมุดสถานที่ของงานในแผนวันนี้ — แยกทุกงานแม้พิกัดใกล้กัน · เลขคือลำดับการไป · เรียบร้อย = พื้นเขียว */}
          {visitOrder.markers.map((m) => {
            const c = colorOf[m.who] || "#4a6178";
            const done = m.plans.every(isDone);
            const label = m.nos.filter((n) => n > 0).join(",") || "•";
            return (
              <Marker
                key={`p-${m.key}-${label}-${done ? 1 : 0}`}
                coordinate={{ latitude: m.lat, longitude: m.lng }}
                onPress={() => openPinGroup(m.plans)}
                // กึ่งกลางวงกลม = พิกัดจริง → เส้นโยงลำดับผ่านกลางหมุดพอดี
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={trackPins}
                zIndex={10}
              >
                <View style={[styles.pinWrap, label.length > 2 && { width: 24 + label.length * 8 }]}>
                  <View
                    style={[
                      styles.pin,
                      { backgroundColor: done ? "#16a34a" : "#fff", borderColor: c, borderWidth: 3 },
                      label.length > 2 && { width: 16 + label.length * 8, paddingHorizontal: 4 },
                    ]}
                  >
                    {label === "•" ? (
                      // ยังไม่ได้ไป = ยังไม่มีเลขลำดับ แสดงธงแทน
                      <Ionicons name="flag-outline" size={14} color={c} />
                    ) : (
                      <Text style={[styles.pinText, { color: done ? "#fff" : c }]} numberOfLines={1}>
                        {label}
                      </Text>
                    )}
                  </View>
                  {done && (
                    <View style={[styles.pinWarn, { backgroundColor: "#16a34a" }]}>
                      <Ionicons name="checkmark" size={9} color="#fff" />
                    </View>
                  )}
                  <View style={[styles.pinCam, { backgroundColor: c }]}>
                    <Ionicons name="flag" size={8} color="#fff" />
                  </View>
                </View>
              </Marker>
            );
          })}
        </MapView>
        <View style={styles.mapBtns}>
          <TouchableOpacity style={styles.mapBtn} onPress={fitAll}>
            <Ionicons name="scan" size={18} color="#34506b" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.mapBtn}
            onPress={() => setMapType((m) => (m === "standard" ? "hybrid" : "standard"))}
          >
            <Ionicons name={mapType === "standard" ? "earth" : "map"} size={18} color="#34506b" />
          </TouchableOpacity>
          {/* 🎨 เลือกสีเส้นการเดินทาง */}
          <TouchableOpacity
            style={styles.mapBtn}
            onPress={() => {
              setHexDraft(routeColor ? routeColor.toUpperCase() : "");
              setColorOpen((o) => !o);
            }}
            accessibilityLabel="สีเส้นการเดินทาง"
          >
            <Ionicons name="color-palette" size={18} color={routeColor || "#34506b"} />
          </TouchableOpacity>
        </View>
        {colorOpen && (
          <View style={styles.colorPanel}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 6 }}>
              <Text style={[styles.colorPanelTitle, { flex: 1, marginBottom: 0 }]}>
                สีเส้นการเดินทาง{colorTarget ? ` · ${colorTarget}` : ""}
              </Text>
              <TouchableOpacity onPress={() => setColorOpen(false)} hitSlop={8} accessibilityLabel="ปิด">
                <Ionicons name="close" size={18} color="#4a6178" />
              </TouchableOpacity>
            </View>
            {!colorTarget ? (
              // แอดมินดูทั้งทีม: ตั้งสีได้ทีละคน (แบบเว็บ)
              <Text style={styles.colorHint}>เลือกพนักงานด้านบนก่อน แล้วค่อยตั้งสีเส้นของคนนั้น</Text>
            ) : (
              <>
                {/* จานสีอิสระ: 12 เฉดสี × 6 ระดับความสว่าง + เทา */}
                <View style={styles.colorGrid}>
                  {ROUTE_SWATCHES.map((c) => (
                    <TouchableOpacity
                      key={c}
                      style={[styles.colorCell, { backgroundColor: c }, routeColor === c && styles.colorCellOn]}
                      onPress={() => pickRouteColor(c)}
                      accessibilityLabel={`สี ${c}`}
                    />
                  ))}
                </View>
                {/* รหัสสีเอง (#RRGGBB) — กำหนดได้ทุกสี */}
                <View style={styles.hexRow}>
                  <View style={[styles.hexSwatch, { backgroundColor: routeColor || colorOf[colorTarget] || "#4a6178" }]} />
                  <TextInput
                    style={styles.hexInput}
                    value={hexDraft}
                    placeholder="#RRGGBB"
                    placeholderTextColor="#94a3b8"
                    autoCapitalize="characters"
                    maxLength={7}
                    onChangeText={(t) => {
                      const v = ("#" + t.replace(/[^0-9a-f]/gi, "")).slice(0, 7).toUpperCase();
                      setHexDraft(v);
                      if (/^#[0-9A-F]{6}$/.test(v)) pickRouteColor(v);
                    }}
                  />
                  <TouchableOpacity style={styles.colorAuto} onPress={() => pickRouteColor("")} accessibilityLabel="กลับเป็นสีเดิม">
                    <Ionicons name="refresh" size={13} color="#34506b" />
                    <Text style={styles.colorAutoText}>สีเดิม</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        )}
        {(screenW >= 600 || !panelOpen) && (
          <View style={[styles.checkinTimeline, panelOpen && { left: panelW + 12 }]}>
            {/* หัวการ์ด: แตะ = เปิด/ปิดเส้นเวลา (ปิด = เหลือแถบเดียว ไม่บังแผนที่) */}
            <TouchableOpacity style={styles.timelineHead} onPress={() => setTimelineOpen((o) => !o)} activeOpacity={0.7}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.timelineName} numberOfLines={1}>{timelineName}</Text>
                {timelineOpen && (
                  <Text style={styles.timelineSub}>
                    เส้นเวลาเช็คอินวันนี้
                    {timelineStops.length
                      ? ` · ${timelineStops[0].time || "-"} – ${timelineStops[timelineStops.length - 1].time || "-"}`
                      : ""}
                  </Text>
                )}
              </View>
              <Text style={styles.timelineCount}>
                {timelineStops.length ? `เช็คอิน ${timelineStops.length} จุด` : "ยังไม่มีเช็คอิน"}
              </Text>
              <Ionicons name={timelineOpen ? "chevron-down" : "chevron-up"} size={16} color="#4a6178" />
            </TouchableOpacity>
            {timelineOpen && (<>
            <View style={styles.timelineTrack}>
              <View style={styles.timelineLine} />
              {/* ✅ เส้นความสำเร็จ: ช่วงตั้งแต่เช็คอินแรกถึงเช็คอินล่าสุด (สีเขียว) */}
              {timelineStops.length > 0 && (
                <View
                  style={[
                    styles.timelineProgress,
                    {
                      left: `${timelineStops[0].percent}%`,
                      width: `${Math.max(0, timelineStops[timelineStops.length - 1].percent - timelineStops[0].percent)}%`,
                    },
                  ]}
                />
              )}
              {[8, 10, 12, 14, 16, 18].map((hour) => {
                const left = ((hour * 60 - timelineStart) / (timelineEnd - timelineStart)) * 100;
                return (
                  <View key={hour} style={[styles.timelineTick, { left: `${left}%` }]}>
                    <View style={styles.timelineTickMark} />
                    <Text style={styles.timelineTickText}>{String(hour).padStart(2, "0")}:00</Text>
                  </View>
                );
              })}
              {/* จุดเช็คอิน: เลขลำดับ (1 2 3 ตามเวลา) + เวลาเหนือจุด · เวลาซ้อนกัน = แสดงเฉพาะตัวแรกของกลุ่ม */}
              {timelineStops.map((stop, i) => {
                const prev = timelineStops[i - 1];
                const showTime = !!stop.time && (!prev || stop.percent - prev.percent > 7);
                return (
                  <TouchableOpacity
                    key={`timeline-${stop.id}`}
                    style={[styles.timelineStop, { left: `${stop.percent}%` }]}
                    onPress={() => {
                      flyTo(stop.lat, stop.lng);
                      setStopView(stop);
                    }}
                    accessibilityLabel={`เช็คอิน ${i + 1} ${stop.time || ""}`}
                  >
                    <Text style={[styles.timelineStopTime, !showTime && { opacity: 0 }]}>{stop.time || " "}</Text>
                    <View style={[styles.timelineStopDot, { backgroundColor: "#16a34a" }]}>
                      {/* 1 = เช็คอินครั้งแรก (ตรงกับเลขบนหมุดแผนที่) */}
                      <Text style={styles.timelineStopNo}>{i + 1}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
            {/* คำอธิบายหมุด — เปิด/ปิดได้ */}
            <TouchableOpacity style={styles.legendToggle} onPress={() => setLegendOpen((o) => !o)} hitSlop={6}>
              <Text style={styles.legendToggleText}>คำอธิบายหมุด</Text>
              <Ionicons name={legendOpen ? "chevron-down" : "chevron-up"} size={14} color="#4a6178" />
            </TouchableOpacity>
            {legendOpen && (
              <View style={styles.legend}>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: "#fff", borderColor: "#4a6178" }]} />
                  <Text style={styles.legendText}>จุดที่จะไป (ธง = ยังไม่ได้เช็คอิน · 1 = เช็คอินครั้งแรก)</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={{ width: 16, height: 3, borderRadius: 2, backgroundColor: (colorTarget && colorOf[colorTarget]) || "#4a6178" }} />
                  <Text style={styles.legendText}>เส้นโยงลำดับการไป</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={{ width: 16, height: 4, borderRadius: 2, backgroundColor: "#16a34a" }} />
                  <Text style={styles.legendText}>เส้นเวลาเช็คอิน (1 = ครั้งแรก)</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: "#16a34a", borderColor: "#16a34a" }]} />
                  <Text style={styles.legendText}>นัดที่เรียบร้อยแล้ว</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: "#4a6178", borderColor: "#fff" }]} />
                  <Text style={styles.legendText}>เช็คอินในแผน (สีตามคน)</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: "#4a6178", borderColor: "#f59e0b" }]} />
                  <Text style={styles.legendText}>นอกแผน</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: "#ea580c", width: 10, height: 10 }]} />
                  <Text style={styles.legendText}>ห่างจากลูกค้า</Text>
                </View>
                <View style={styles.legendItem}>
                  <Ionicons name="camera" size={11} color="#0b2540" />
                  <Text style={styles.legendText}>มีรูปถ่าย</Text>
                </View>
              </View>
            )}
            </>)}
          </View>
        )}
      </View>

      {/* ── แผงซ้าย: แผนงานวันนี้ / เข้าหน้างานวันนี้ (พับเก็บได้ ปุ่ม <) ── */}
      {!panelOpen && (
        <TouchableOpacity style={styles.panelOpenBtn} onPress={() => setPanelOpen(true)}>
          <Ionicons name="list" size={16} color="#fff" />
          <Text style={styles.panelOpenText}>
            แผนงาน {planCount.length > 0 ? `${doneCount}/${planCount.length}` : ""}
          </Text>
          <Ionicons name="chevron-forward" size={14} color="#fff" />
        </TouchableOpacity>
      )}
      {panelOpen && (
      <View style={[styles.sidePanel, { width: panelW }]}>
        <View style={styles.sideTabs}>
          <TouchableOpacity style={[styles.sideTab, tab === "plan" && styles.sideTabOn]} onPress={() => setTab("plan")}>
            <Ionicons name="list" size={14} color={tab === "plan" ? "#fff" : "#34506b"} />
            <Text style={[styles.sideTabText, tab === "plan" && { color: "#fff" }]}>แผนงานวันนี้</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.sideTab, tab === "visit" && styles.sideTabOn]} onPress={() => setTab("visit")}>
            <Ionicons name="location" size={14} color={tab === "visit" ? "#fff" : "#34506b"} />
            <Text style={[styles.sideTabText, tab === "visit" && { color: "#fff" }]}>เข้าหน้างานวันนี้</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.sideClose} onPress={() => setPanelOpen(false)} hitSlop={6}>
            <Ionicons name="chevron-back" size={18} color="#34506b" />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={{ padding: 10, paddingBottom: 30 }}>
          {tab === "plan" ? (
            <>
              <View style={styles.planSummaryRow}>
                <Text style={styles.planSummaryText}>
                  <Text style={styles.planSummaryStrong}>
                    {data?.today || !data?.date ? "แผนงานวันนี้" : `แผนงานวันที่ ${thDate(data.date)}`}
                  </Text>{" "}
                  {planCount.length} งาน · เรียบร้อย {doneCount} · เหลือ {planCount.length - doneCount}
                </Text>
                <TouchableOpacity style={styles.allPlansLink} onPress={() => setMainTab("plans")}>
                  <Ionicons name="map" size={12} color="#2563eb" />
                  <Text style={styles.allPlansLinkText}>ไปหน้าแผนงาน</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.panelHeadRow}>
                <Text style={[styles.panelSub, { flex: 1, marginBottom: 0 }]}>👁 ดูอย่างเดียว · ลำดับตามแผน</Text>
                <TouchableOpacity style={styles.refreshPlanBtn} onPress={() => load()} hitSlop={8}>
                  <Ionicons name="refresh" size={16} color="#4a6178" />
                </TouchableOpacity>
                <TouchableOpacity style={styles.editPlanBtn} onPress={() => setMainTab("plans")}>
                  <Ionicons name="pencil" size={13} color="#1d5fd6" />
                  <Text style={styles.editPlanText}>แก้ไขแผนงาน</Text>
                </TouchableOpacity>
              </View>
              {planGroups.length === 0 ? (
                <Text style={styles.empty}>ไม่มีงานในแผนของวันนี้</Text>
              ) : (
                planGroups.map((g) => (
                  <View key={g.who} style={{ marginBottom: 6 }}>
                    <PersonHead
                      name={g.who}
                      me={g.who === me}
                      color={colorOf[g.who]}
                      right={`ไปแล้ว ${g.fin.length}/${g.pend.length + g.fin.length}`}
                    />
                    {g.pend.map((p, i) => renderPlan(p, i + 1))}
                    {g.fin.map((p) => renderPlan(p, 0))}
                  </View>
                ))
              )}
            </>
          ) : (
            // ── เข้าหน้างานวันนี้ (แบบเว็บ): เช็คอิน x จุด · รายการเรียงตามเวลา · ป้ายรายงานประจำวัน / ตามแผน / ไม่อยู่ในแผน
            <>
              <Text style={styles.panelSub}>เช็คอิน {visits.length} จุด</Text>
              <Text style={styles.visitHead}>
                เช็คอินวันนี้ ({visits.length + tests.length}) · รายงาน {visits.length} · ทดสอบ {tests.length} · เรียงตามเวลา
              </Text>
              {visits.length + tests.length === 0 && <Text style={styles.empty}>ยังไม่มีการเข้าหน้างาน</Text>}
              {visits.map((v, i) => {
                const projects = v.jobs.map((j) => j.project).filter((x) => x && x !== "-");
                const sitePhotos = v.photos.filter((ph) => ph.site).length;
                return (
                  <TouchableOpacity
                    key={v.id}
                    style={styles.visitItem}
                    onPress={() => {
                      flyTo(v.lat, v.lng);
                      setStopView(v);
                    }}
                  >
                    <View style={[styles.visitDot2, { backgroundColor: v.color }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.visitTitle} numberOfLines={2}>
                        {i + 1}. {v.jobs.map((j) => j.customer).join(", ") || "-"}
                      </Text>
                      {projects.length > 0 && (
                        <Text style={styles.visitSub} numberOfLines={1}>
                          {projects.join(", ")}
                        </Text>
                      )}
                      <Text style={styles.visitSub} numberOfLines={2}>
                        รายงานประจำวัน {v.time ? `${v.time} ` : ""}น. · {v.person} · {v.place || v.address || "ไม่ได้ระบุ"}
                      </Text>
                      <View style={styles.visitChips}>
                        <View style={[styles.vChip, { backgroundColor: "#dcfce7" }]}>
                          <Ionicons name="document-text" size={11} color="#15803d" />
                          <Text style={[styles.vChipText, { color: "#15803d" }]}>รายงานประจำวัน</Text>
                        </View>
                        {v.plan === "in" ? (
                          <View style={[styles.vChip, { backgroundColor: "#dcfce7" }]}>
                            <Ionicons name="clipboard" size={11} color="#15803d" />
                            <Text style={[styles.vChipText, { color: "#15803d" }]}>ตามแผนที่ลงไว้</Text>
                          </View>
                        ) : (
                          <View style={[styles.vChip, styles.vChipDash]}>
                            <Text style={[styles.vChipText, { color: "#1d5fd6" }]}>ไม่อยู่ในแผน</Text>
                          </View>
                        )}
                        {v.warn && (
                          <View style={[styles.vChip, { backgroundColor: "#ffedd5" }]}>
                            <Ionicons name="warning" size={11} color="#c2410c" />
                            <Text style={[styles.vChipText, { color: "#c2410c" }]}>
                              ห่างลูกค้า {((v.dist || 0) / 1000).toFixed(1)} กม.
                            </Text>
                          </View>
                        )}
                        {sitePhotos > 0 && (
                          <View style={[styles.vChip, { backgroundColor: "#eef2f6" }]}>
                            <Ionicons name="camera" size={11} color="#34506b" />
                            <Text style={[styles.vChipText, { color: "#34506b" }]}>{sitePhotos}</Text>
                          </View>
                        )}
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
              {tests.map((t, i) => (
                <TouchableOpacity
                  key={`t-${t.id}`}
                  style={styles.visitItem}
                  onPress={() => t.lat !== null && t.lng !== null && flyTo(Number(t.lat), Number(t.lng))}
                >
                  <View style={[styles.visitDot2, { backgroundColor: colorOf[t.who] || "#8796a5" }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.visitTitle}>
                      {visits.length + i + 1}. จุดทดสอบ
                    </Text>
                    <Text style={styles.visitSub}>
                      {t.time ? `${t.time} น. · ` : ""}
                      {t.who}
                    </Text>
                    <View style={styles.visitChips}>
                      <View style={[styles.vChip, { backgroundColor: "#f3e8ff" }]}>
                        <Text style={[styles.vChipText, { color: "#7e22ce" }]}>ทดสอบ</Text>
                      </View>
                    </View>
                  </View>
                </TouchableOpacity>
              ))}
            </>
          )}
        </ScrollView>
      </View>
      )}
      </View>
      )}

      {/* ── รายละเอียดจุดเช็คอิน ── */}
      <Modal visible={!!stopView} transparent animationType="slide" onRequestClose={() => setStopView(null)}>
        <View style={styles.sheetOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setStopView(null)} />
          <View style={styles.sheet}>
            {stopView && (
              <ScrollView>
                <View style={styles.sheetHead}>
                  <View style={[styles.whoDot, { backgroundColor: colorOf[stopView.who] || PRIMARY, width: 34, height: 34, borderRadius: 17 }]}>
                    <Text style={[styles.whoDotText, { fontSize: 13 }]}>{initials(stopView.who)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sheetTitle}>{stopView.who}</Text>
                    <Text style={styles.sheetSub}>
                      🕐 {stopView.time || "-"} · {stopView.place || stopView.address || "-"}
                      {stopView.from === "photo" ? " · (พิกัดจากรูปถ่าย)" : ""}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setStopView(null)} hitSlop={10}>
                    <Ionicons name="close" size={24} color="#4a6178" />
                  </TouchableOpacity>
                </View>

                {stopView.plan === "in" && (
                  <Text style={[styles.planTag, { backgroundColor: "#dcfce7", color: "#166534" }]}>
                    ✓ ตามแผน: {stopView.planSite}
                    {stopView.planTask ? ` · ${stopView.planTask}` : ""}
                  </Text>
                )}
                {stopView.plan === "off" && (
                  <Text style={[styles.planTag, { backgroundColor: "#ffedd5", color: "#9a3412" }]}>นอกแผน (ไม่มีในสมุดลงแพลนงาน)</Text>
                )}
                {stopView.warn && (
                  <Text style={[styles.planTag, { backgroundColor: "#fff7ed", color: "#c2410c" }]}>
                    ⚠️ ห่างจากจุดเช็คอินแรกของลูกค้ารายนี้ {((stopView.dist || 0) / 1000).toFixed(1)} กม.
                  </Text>
                )}

                {stopView.jobs.map((j, i) => (
                  <View key={i} style={styles.jobRow}>
                    <Text style={styles.jobCus}>🏢 {j.customer}</Text>
                    {!!j.project && j.project !== "-" && <Text style={styles.jobProj}>📂 {j.project}</Text>}
                    <View style={{ flexDirection: "row", gap: 8, marginTop: 4, flexWrap: "wrap" }}>
                      {!!j.status && (
                        <Text style={[styles.tag, { backgroundColor: (j.color || "#4a6178") + "22", color: j.color || "#4a6178" }]}>
                          {j.status}
                        </Text>
                      )}
                      {!!j.value && <Text style={styles.jobVal}>💰 {j.value} บาท</Text>}
                    </View>
                  </View>
                ))}

                {!!stopView.note && <Text style={styles.noteText}>{stopView.note}</Text>}
                {!!stopView.next && <Text style={styles.sheetSub}>📅 นัดหมายครั้งถัดไป: {stopView.next}</Text>}

                {stopView.photos.length > 0 && (
                  <ScrollView horizontal style={{ marginTop: 10 }} showsHorizontalScrollIndicator={false}>
                    {stopView.photos.map((ph, i) => (
                      <TouchableOpacity key={i} onPress={() => setPhotoView(imgUrl(ph.src))} style={{ marginRight: 8 }}>
                        <Image source={{ uri: imgUrl(ph.src) }} style={styles.photo} />
                        <Text style={styles.photoLabel} numberOfLines={1}>
                          {ph.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                )}

                <TouchableOpacity
                  style={[styles.photoBtn, { backgroundColor: "#fff", borderWidth: 1, borderColor: PRIMARY, marginTop: 14 }]}
                  onPress={() =>
                    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${stopView.lat},${stopView.lng}`)
                  }
                >
                  <Ionicons name="navigate" size={15} color={PRIMARY} />
                  <Text style={[styles.photoBtnText, { color: PRIMARY }]}>นำทางด้วย Google Maps</Text>
                </TouchableOpacity>
                {/* 🗑️ ลบจุดเช็คอิน (เฉพาะคนที่ส่งรายงานเอง) → ย้ายรายงานไปถังขยะ กู้คืนได้ */}
                {(stopView.mine ?? stopView.who === me) && (
                  <TouchableOpacity
                    style={[styles.photoBtn, { backgroundColor: "#fff", borderWidth: 1, borderColor: "#dc2626", marginTop: 10 }]}
                    onPress={() => deleteCheckin(stopView)}
                  >
                    <Ionicons name="trash-outline" size={15} color="#dc2626" />
                    <Text style={[styles.photoBtnText, { color: "#dc2626" }]}>ลบจุดเช็คอิน</Text>
                  </TouchableOpacity>
                )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* ── ดูรูปเต็มจอ ── */}
      <Modal visible={!!photoView} transparent animationType="fade" onRequestClose={() => setPhotoView(null)}>
        <Pressable style={styles.photoFull} onPress={() => setPhotoView(null)}>
          {photoView && <Image source={{ uri: photoView }} style={{ width: "100%", height: "80%" }} resizeMode="contain" />}
        </Pressable>
      </Modal>

      <ReportViewer
        visible={!!reportView}
        report={reportView?.report ?? null}
        loading={!!reportView && !reportView.report}
        planTitle={reportView?.plan.agency}
        planPlace={reportView?.plan.place}
        planDetail={reportView?.plan.detail}
        done={!!reportView && isDone(reportView.plan)}
        onClose={() => setReportView(null)}
      />
      {/* 📋 รายละเอียดแผนงาน — หน้าตาเดียวกับป๊อปอัปรายงานประจำวัน (ReportViewer): หัวชื่องาน + ชิปสถานะ + การ์ดตาราง + แผนที่ */}
      <Modal visible={!!planView} transparent animationType="slide" onRequestClose={() => setPlanView(null)}>
        <View style={pv.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPlanView(null)} />
          <View style={pv.sheet}>
            {planView &&
              (() => {
                const st = planStatus(planView);
                const chip =
                  st.kind === "done"
                    ? { bg: "#dcfce7", fg: "#15803d", icon: "checkmark-circle" as const }
                    : st.kind === "entered"
                      ? { bg: "#dbeafe", fg: PRIMARY, icon: "location" as const }
                      : { bg: "#f1f5f9", fg: "#475569", icon: "time-outline" as const };
                const pin = planView.lat != null && planView.lng != null ? { lat: Number(planView.lat), lng: Number(planView.lng) } : null;
                // สถานที่ที่บันทึกไว้เป็นแค่ตัวเลขพิกัด (หรือว่าง) → ใช้ชื่อที่หาได้จากหมุดแทน
                const addr = planAddr && planAddr.id === planView.id ? planAddr.text : null; // null = กำลังหา
                const placeIsCoords = /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(planView.place || "");
                const placeText =
                  planView.place && !placeIsCoords
                    ? planView.place
                    : pin
                      ? addr === null
                        ? "กำลังหาชื่อสถานที่..."
                        : addr || "ไม่พบชื่อสถานที่ของพิกัดนี้"
                      : "-";
                const [py, pm, pd] = String(planView.plan_date || "").split("-").map(Number);
                const planDateTh = py ? `${pd}/${pm}/${String(py + 543).slice(-2)}` : "-";
                const PvRow = ({ label, children }: { label: string; children: React.ReactNode }) => (
                  <View style={pv.row}>
                    <Text style={pv.rowLabel}>{label}</Text>
                    <View style={{ flex: 1 }}>{children}</View>
                  </View>
                );
                return (
                  <>
                    {/* หัวเรื่องติดด้านบนเสมอ */}
                    <View style={pv.headRow}>
                      <Text style={pv.title} numberOfLines={2}>
                        {planView.agency || "ไม่ระบุ"}
                      </Text>
                      <TouchableOpacity onPress={() => setPlanView(null)} hitSlop={12} style={pv.closeBtn} accessibilityLabel="ปิด">
                        <Ionicons name="close" size={22} color="#334155" />
                      </TouchableOpacity>
                    </View>
                    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator>
                      <View style={pv.chipRow}>
                        <View style={[pv.chip, { backgroundColor: chip.bg }]}>
                          <Ionicons name={chip.icon} size={13} color={chip.fg} />
                          <Text style={[pv.chipText, { color: chip.fg }]}>{st.text}</Text>
                        </View>
                        {!!planView.ptime && (
                          <View style={[pv.chip, { backgroundColor: "#dbeafe" }]}>
                            <Ionicons name="alarm-outline" size={13} color={PRIMARY} />
                            <Text style={[pv.chipText, { color: PRIMARY }]}>นัด {planView.ptime.slice(0, 5)} น.</Text>
                          </View>
                        )}
                        <Text style={pv.subText}>แผนวันที่ {planDateTh}</Text>
                      </View>

                      <View style={pv.card}>
                        <View style={pv.cardHead}>
                          <Ionicons name="clipboard-outline" size={16} color={PRIMARY} />
                          <Text style={pv.cardTitle}>รายละเอียดแผนงาน</Text>
                        </View>
                        <PvRow label="ผู้ปฏิบัติงาน">
                          <Text style={pv.val}>{planView.who || "-"}</Text>
                        </PvRow>
                        <PvRow label="ผู้ลงแผน">
                          <Text style={pv.val}>{planView.by || "-"}</Text>
                        </PvRow>
                        <PvRow label="สถานที่">
                          <Text style={pv.val}>{placeText}</Text>
                        </PvRow>
                        <PvRow label="เวลานัด">
                          <Text style={pv.val}>{planView.ptime ? `${planView.ptime.slice(0, 5)} น.` : "ไม่ระบุ"}</Text>
                        </PvRow>
                        <PvRow label="รายละเอียดงาน">
                          <Text style={pv.val}>{planView.detail_full || planView.detail || "-"}</Text>
                        </PvRow>
                        <PvRow label="พิกัด">
                          {pin ? (
                            <TouchableOpacity onPress={() => openInGoogleMaps(pin)}>
                              <Text style={pv.val}>
                                {fmtLatLng(pin)} <Text style={pv.link}>เปิดใน Google Maps</Text>
                              </Text>
                              {/* ที่อยู่ของพิกัด (แบบเดียวกับรายงานประจำวัน) */}
                              {!!addr && <Text style={pv.subText}>{addr}</Text>}
                            </TouchableOpacity>
                          ) : (
                            <Text style={pv.val}>ยังไม่ได้ปักหมุด</Text>
                          )}
                        </PvRow>
                        {/* 🗺️ แผนที่จุดนัด · แตะ = เปิด Google Maps */}
                        {pin && (
                          <TouchableOpacity activeOpacity={0.85} onPress={() => openInGoogleMaps(pin)}>
                            <View pointerEvents="none" style={pv.map}>
                              <MapView
                                style={StyleSheet.absoluteFill}
                                provider={Platform.OS === "android" ? PROVIDER_GOOGLE : undefined}
                                initialRegion={{ latitude: pin.lat, longitude: pin.lng, latitudeDelta: 0.01, longitudeDelta: 0.01 }}
                                scrollEnabled={false}
                                zoomEnabled={false}
                                rotateEnabled={false}
                                pitchEnabled={false}
                              >
                                <Marker coordinate={{ latitude: pin.lat, longitude: pin.lng }} />
                              </MapView>
                            </View>
                          </TouchableOpacity>
                        )}
                      </View>

                      {!isDone(planView) && !data?.today && (
                        <Text style={pv.subText}>แก้ไข/ถ่ายรูปได้เฉพาะงานในแผนวันนี้ — ดึงงานนี้เข้าแผนวันนี้ก่อน (แท็บจัดการแผนงาน)</Text>
                      )}
                      {/* ปุ่มลัด: ถ่ายรูปเช็คอิน (งานวันนี้ที่ยังไม่เรียบร้อย) · นำทางไปจุดนัดด้วย Google Maps */}
                      {((!isDone(planView) && !!data?.today) || pin) && (
                        <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
                          {!isDone(planView) && !!data?.today && (
                            <TouchableOpacity
                              style={[styles.photoBtn, { flex: 1 }]}
                              onPress={() => {
                                setPlanView(null);
                                editReportInline(planView);
                              }}
                            >
                              <Ionicons name="camera" size={16} color="#fff" />
                              <Text style={styles.photoBtnText}>ถ่ายรูป</Text>
                            </TouchableOpacity>
                          )}
                          {pin && (
                            <TouchableOpacity
                              style={[styles.photoBtn, { flex: 1, backgroundColor: "#16a34a" }]}
                              onPress={() =>
                                Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${pin.lat},${pin.lng}`)
                              }
                            >
                              <Ionicons name="navigate" size={16} color="#fff" />
                              <Text style={styles.photoBtnText}>นำทาง</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      )}
                    </ScrollView>
                  </>
                );
              })()}
          </View>
        </View>
      </Modal>

      {/* แก้ไขรายงานในป๊อปอัปเหนือหน้าระบบเยี่ยมลูกค้า ไม่เปลี่ยนเส้นทางไปหน้ารายงานฝ่ายขาย */}
      <Modal visible={!!inlineReport || inlineNewPlanId !== null} animationType="slide" onRequestClose={() => { setInlineReport(null); setInlineNewPlanId(null); }}>
        <React.Suspense fallback={<View style={styles.inlineLoading}><ActivityIndicator size="large" color={PRIMARY} /></View>}>
          {inlineReport && (
            <InlineWriteReportScreen
              editId={inlineReport.id}
              editData={inlineReport.data}
              planId={inlineReport.planId}
              onClose={(saved) => {
                setInlineReport(null);
                if (saved) load();
              }}
            />
          )}
          {inlineNewPlanId !== null && (
            <InlineWriteReportScreen
              initialPlanId={inlineNewPlanId}
              onClose={(saved) => {
                setInlineNewPlanId(null);
                if (saved) load();
              }}
            />
          )}
        </React.Suspense>
      </Modal>

      {showCal && (
        <CalendarPickerModal
          value={ymdToDate(date)}
          onChange={(d) => goDate(dateToYmd(d))}
          onClose={() => setShowCal(false)}
        />
      )}
    </SafeAreaView>
  );
}

// ═══════════════════════════════════════════════════════════════
//  ✋ DragList — กดค้างแล้วลากเพื่อเรียงลำดับ (แนวตั้ง/แนวนอน) · ไม่ใช้ไลบรารีเพิ่ม (PanResponder + Animated)
//    กดค้าง ~0.3 วิ = หยิบ (สั่นเบา ๆ) → ลาก → ปล่อย = onReorder(from, to)
//    onDragActive(true/false) ให้หน้าแม่ปิดการเลื่อน ScrollView ระหว่างลาก
// ═══════════════════════════════════════════════════════════════
export function DragList<T>({
  data,
  keyOf,
  renderItem,
  onReorder,
  onPressItem,
  canDrag,
  onDragActive,
  horizontal,
  gap = 0,
  style,
  sideDrop,
}: {
  data: T[];
  keyOf: (item: T) => string;
  renderItem: (item: T, index: number, dragging: boolean) => React.ReactNode;
  onReorder: (from: number, to: number) => void;
  onPressItem?: (item: T, index: number) => void;
  canDrag?: (item: T, index: number) => boolean;
  onDragActive?: (on: boolean) => void;
  horizontal?: boolean;
  gap?: number;
  style?: any;
  // ลากออกด้านข้าง (รายการแนวตั้ง): ลากเกิน threshold ไปทาง dir แล้วปล่อย = onDrop แทนการเรียงลำดับ
  sideDrop?: { dir: "left" | "right"; threshold?: number; onDrop: (item: T, index: number) => void; onHint?: (on: boolean) => void };
}) {
  const sizes = useRef<number[]>([]);
  const activeRef = useRef<number | null>(null);
  const hoverRef = useRef<number | null>(null);
  const grantedRef = useRef(false);
  const sideOverRef = useRef(false);
  const [active, setActive] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const drag = useRef(new RNAnimated.Value(0)).current;
  const dragX = useRef(new RNAnimated.Value(0)).current;
  const n = data.length;
  // เก็บค่าล่าสุดไว้ใน ref (PanResponder สร้างครั้งเดียว)
  const latest = useRef({ n, gap, horizontal, onReorder, onDragActive, sideDrop, data });
  latest.current = { n, gap, horizontal, onReorder, onDragActive, sideDrop, data };

  const targetFor = (i: number, d: number) => {
    const { n: cnt, gap: g } = latest.current;
    let idx = i;
    let acc = 0;
    if (d > 0) {
      for (let j = i + 1; j < cnt; j++) {
        const s = (sizes.current[j] || 0) + g;
        if (d > acc + s / 2) {
          acc += s;
          idx = j;
        } else break;
      }
    } else {
      for (let j = i - 1; j >= 0; j--) {
        const s = (sizes.current[j] || 0) + g;
        if (-d > acc + s / 2) {
          acc += s;
          idx = j;
        } else break;
      }
    }
    return idx;
  };
  const start = (i: number) => {
    activeRef.current = i;
    hoverRef.current = i;
    grantedRef.current = false;
    drag.setValue(0);
    setActive(i);
    setHover(i);
    Vibration.vibrate(25);
    latest.current.onDragActive?.(true);
  };
  const end = () => {
    const from = activeRef.current;
    const to = hoverRef.current;
    const side = sideOverRef.current;
    activeRef.current = null;
    hoverRef.current = null;
    grantedRef.current = false;
    sideOverRef.current = false;
    drag.setValue(0);
    dragX.setValue(0);
    setActive(null);
    setHover(null);
    latest.current.onDragActive?.(false);
    const sd = latest.current.sideDrop;
    sd?.onHint?.(false);
    // ลากออกด้านข้างพ้นเส้น = ส่งไปอีกคอลัมน์ (ไม่เรียงลำดับ)
    if (side && sd && from !== null) {
      const item = latest.current.data[from];
      if (item !== undefined) sd.onDrop(item, from);
      return;
    }
    if (from !== null && to !== null && from !== to) latest.current.onReorder(from, to);
  };
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponderCapture: () => activeRef.current !== null,
        onMoveShouldSetPanResponder: () => activeRef.current !== null,
        onPanResponderGrant: () => {
          grantedRef.current = true;
        },
        onPanResponderMove: (_, g) => {
          if (activeRef.current === null) return;
          const sd = latest.current.sideDrop;
          if (sd && !latest.current.horizontal) {
            dragX.setValue(g.dx);
            const th = sd.threshold ?? 70;
            const over = sd.dir === "left" ? g.dx < -th : g.dx > th;
            if (over !== sideOverRef.current) {
              sideOverRef.current = over;
              sd.onHint?.(over);
            }
          }
          const d = latest.current.horizontal ? g.dx : g.dy;
          drag.setValue(d);
          const h = targetFor(activeRef.current, d);
          if (h !== hoverRef.current) {
            hoverRef.current = h;
            setHover(h);
          }
        },
        onPanResponderRelease: end,
        onPanResponderTerminate: end,
        onPanResponderTerminationRequest: () => false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const shiftOf = (j: number) => {
    if (active === null || hover === null || j === active) return 0;
    const s = (sizes.current[active] || 0) + gap;
    if (active < hover && j > active && j <= hover) return -s;
    if (active > hover && j >= hover && j < active) return s;
    return 0;
  };

  return (
    <View style={[{ flexDirection: horizontal ? "row" : "column", gap }, style]} {...responder.panHandlers}>
      {data.map((item, i) => {
        const isActive = active === i;
        const shift = shiftOf(i);
        const tr = isActive
          ? horizontal
            ? [{ translateX: drag }, { scale: 1.03 }]
            : [...(sideDrop ? [{ translateX: dragX }] : []), { translateY: drag }, { scale: 1.03 }]
          : [horizontal ? { translateX: shift } : { translateY: shift }];
        return (
          <RNAnimated.View
            key={keyOf(item)}
            onLayout={(e) => {
              sizes.current[i] = horizontal ? e.nativeEvent.layout.width : e.nativeEvent.layout.height;
            }}
            style={[{ transform: tr as any }, isActive && dl.active]}
          >
            <Pressable
              onPress={() => activeRef.current === null && onPressItem?.(item, i)}
              onLongPress={() => (canDrag ? canDrag(item, i) : true) && start(i)}
              delayLongPress={300}
              onPressOut={() => {
                // ปล่อยนิ้วโดยยังไม่ได้ลาก = ยกเลิกการหยิบ
                if (activeRef.current !== null && !grantedRef.current) end();
              }}
            >
              {renderItem(item, i, isActive)}
            </Pressable>
          </RNAnimated.View>
        );
      })}
    </View>
  );
}
// ═══════════════════════════════════════════════════════════════
//  ↔️ SideDrag — กดค้างการ์ดแล้วลากไปด้านข้างเพื่อส่งไปอีกคอลัมน์ (ใช้กับการ์ดใน FlatList ทีละใบ)
//    ลากเกิน threshold ไปทาง dir แล้วปล่อย = onDrop · onHint(true/false) ให้คอลัมน์ปลายทางแสดงว่าวางได้
// ═══════════════════════════════════════════════════════════════
function SideDrag({
  enabled,
  dir,
  threshold = 70,
  onDrop,
  onHint,
  onActive,
  children,
}: {
  enabled: boolean;
  dir: "left" | "right";
  threshold?: number;
  onDrop: () => void;
  onHint?: (on: boolean) => void;
  onActive?: (on: boolean) => void;
  children: React.ReactNode;
}) {
  const x = useRef(new RNAnimated.Value(0)).current;
  const activeRef = useRef(false);
  const grantedRef = useRef(false);
  const overRef = useRef(false);
  const [active, setActive] = useState(false);
  const latest = useRef({ dir, threshold, onDrop, onHint, onActive });
  latest.current = { dir, threshold, onDrop, onHint, onActive };
  const finish = () => {
    const drop = activeRef.current && overRef.current;
    activeRef.current = false;
    grantedRef.current = false;
    overRef.current = false;
    x.setValue(0);
    setActive(false);
    latest.current.onHint?.(false);
    latest.current.onActive?.(false);
    if (drop) latest.current.onDrop();
  };
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponderCapture: () => activeRef.current,
        onMoveShouldSetPanResponder: () => activeRef.current,
        onPanResponderGrant: () => {
          grantedRef.current = true;
        },
        onPanResponderMove: (_, g) => {
          if (!activeRef.current) return;
          x.setValue(g.dx);
          const { dir: d, threshold: th } = latest.current;
          const over = d === "left" ? g.dx < -th : g.dx > th;
          if (over !== overRef.current) {
            overRef.current = over;
            latest.current.onHint?.(over);
          }
        },
        onPanResponderRelease: finish,
        onPanResponderTerminate: finish,
        onPanResponderTerminationRequest: () => false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  return (
    <RNAnimated.View {...responder.panHandlers} style={[{ transform: [{ translateX: x }] }, active && dl.active]}>
      <Pressable
        disabled={!enabled}
        delayLongPress={300}
        onLongPress={() => {
          activeRef.current = true;
          setActive(true);
          Vibration.vibrate(25);
          latest.current.onActive?.(true);
        }}
        onPressOut={() => {
          // ปล่อยนิ้วโดยยังไม่ได้ลาก = ยกเลิกการหยิบ
          if (activeRef.current && !grantedRef.current) finish();
        }}
      >
        {children}
      </Pressable>
    </RNAnimated.View>
  );
}

const dl = StyleSheet.create({
  active: {
    zIndex: 50,
    elevation: 12,
    shadowColor: "#0b2540",
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    opacity: 0.97,
  },
});

// ═══════════════════════════════════════════════════════════════
//  🗂️ แถบแท็บที่ย้ายลำดับได้ (เหมือน js/tab_reorder.js บนเว็บ) — กดค้างแล้วลากซ้าย/ขวา · จำไว้ในเครื่อง
// ═══════════════════════════════════════════════════════════════
export interface TabDef<K extends string> {
  k: K;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}
export function ReorderTabs<K extends string>({
  storageKey,
  tabs,
  value,
  onChange,
}: {
  storageKey: string;
  tabs: TabDef<K>[];
  value: K;
  onChange: (k: K) => void;
}) {
  const [order, setOrder] = useState<K[]>(tabs.map((t) => t.k));
  const [dragging, setDragging] = useState(false);
  React.useEffect(() => {
    AsyncStorage.getItem(storageKey)
      .then((raw) => {
        const saved: K[] = raw ? JSON.parse(raw) : [];
        const known = tabs.map((t) => t.k);
        const merged = [...saved.filter((k) => known.includes(k)), ...known.filter((k) => !saved.includes(k))];
        setOrder(merged);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);
  const items = order.map((k) => tabs.find((t) => t.k === k)).filter(Boolean) as TabDef<K>[];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} scrollEnabled={!dragging} contentContainerStyle={t2.tabsTrack}>
      <DragList
        horizontal
        gap={4}
        data={items}
        keyOf={(t) => t.k}
        onDragActive={setDragging}
        onPressItem={(t) => onChange(t.k)}
        onReorder={(from, to) => {
          const next = items.map((t) => t.k);
          const [m] = next.splice(from, 1);
          next.splice(to, 0, m);
          setOrder(next);
          AsyncStorage.setItem(storageKey, JSON.stringify(next)).catch(() => {});
        }}
        renderItem={(t, _i, isDrag) => {
          const on = value === t.k;
          return (
            <View style={[t2.tab, on && t2.tabOn, isDrag && !on && { backgroundColor: "#fff" }]}>
              <Ionicons name={t.icon} size={14} color={on ? "#fff" : "#34506b"} />
              <Text style={[t2.tabText, on && { color: "#fff" }]}>{t.label}</Text>
            </View>
          );
        }}
      />
    </ScrollView>
  );
}

// ═══════════════════════════════════════════════════════════════
//  📅 ปฏิทินสัปดาห์ (ตามดีไซน์ "แผนงาน · แบบรวม") — เดือน + ‹ › · จ–อา · วันที่เลือก = วงกลมน้ำเงิน
//    จุดใต้วันที่ = จำนวนงานในแผนของวันนั้น · "ดูทั้งเดือน" กางเป็นปฏิทินเดือน
// ═══════════════════════════════════════════════════════════════
const TH_MONTH_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const TH_DOW = ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"];
const ymdAdd = (ymd: string, days: number) => {
  const d = new Date(ymd + "T00:00:00");
  d.setDate(d.getDate() + days);
  return dateToYmd(d);
};
const mondayOf = (ymd: string) => {
  const d = new Date(ymd + "T00:00:00");
  return ymdAdd(ymd, -((d.getDay() + 6) % 7));
};
export function WeekCalendar({
  value,
  onSelect,
  counts,
  onRangeChange,
  right,
  onReset,
  resetting,
}: {
  value: string;
  onSelect: (ymd: string) => void;
  counts: Record<string, { total: number; done: number }>;
  onRangeChange?: (from: string, to: string) => void;
  right?: React.ReactNode; // ปุ่มเสริมข้างหัวเดือน
  onReset?: () => void; // ปุ่ม ⟳ รีเซ็ต: กลับวันนี้ + สัปดาห์ปัจจุบัน แล้วให้หน้าแม่โหลดใหม่
  resetting?: boolean;
}) {
  const today = dateToYmd(new Date());
  const [weekStart, setWeekStart] = useState(mondayOf(value));
  const [expanded, setExpanded] = useState(false); // กางทั้งเดือน (แตะชื่อเดือน)
  const [collapsed, setCollapsed] = useState(false); // พับเหลือบรรทัดเดียว (จำไว้ในเครื่อง)
  const [monthStart, setMonthStart] = useState(value.slice(0, 8) + "01");
  React.useEffect(() => {
    AsyncStorage.getItem("svCalCollapsed")
      .then((v) => v === "1" && setCollapsed(true))
      .catch(() => {});
  }, []);
  const toggleCollapsed = () => {
    setCollapsed((c) => {
      AsyncStorage.setItem("svCalCollapsed", c ? "0" : "1").catch(() => {});
      return !c;
    });
    setExpanded(false);
  };
  // เลือกวันจากที่อื่น (เช่น ประวัติ / ลูกค้า) → เลื่อนปฏิทินตาม
  React.useEffect(() => {
    // วันที่เลือกยังอยู่ในช่วงที่เห็น = ไม่ต้องเลื่อน (ไม่กระโดดหลังปัดเลื่อนเอง)
    setWeekStart((ws) => (value >= ws && value <= ymdAdd(ws, 6) ? ws : mondayOf(value)));
    setMonthStart(value.slice(0, 8) + "01");
  }, [value]);

  // ช่องของเดือน (เริ่มวันจันทร์ · 5–6 แถว)
  const gridStart = mondayOf(monthStart);
  const monthEnd = (() => {
    const d = new Date(monthStart + "T00:00:00");
    return dateToYmd(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  })();
  const gridDays: string[] = [];
  for (let d = gridStart; d <= monthEnd || gridDays.length % 7 !== 0; d = ymdAdd(d, 1)) gridDays.push(d);
  const weekDays = Array.from({ length: 7 }, (_, i) => ymdAdd(weekStart, i));

  // ↔️ แถบวันปัดเลื่อนได้อิสระ: รายการวันต่อเนื่อง ±182 วันรอบ anchor · เห็นครั้งละ 7 ช่อง · หยุดตรงช่องวันเสมอ
  //   weekStart = วันแรกที่เห็นทางซ้าย (ไม่จำเป็นต้องเป็นวันจันทร์หลังปัดเลื่อนเอง)
  const SPAN = 56; // ±8 สัปดาห์รอบ anchor · ปัดเลยช่วง = สร้างรายการใหม่รอบวันนั้น
  const STRIP_H = 60; // ความสูงแถบวัน (ต้องกำหนด ไม่งั้นแถบแนวนอนยุบจนมองไม่เห็น)
  const [anchor, setAnchor] = useState(mondayOf(value));
  const stripDays = useMemo(() => Array.from({ length: SPAN * 2 + 1 }, (_, i) => ymdAdd(anchor, i - SPAN)), [anchor]);
  const [bandW, setBandW] = useState(0);
  const cellW = bandW > 0 ? bandW / 7 : 0;
  const stripRef = useRef<any>(null);
  const fromScrollRef = useRef(false); // weekStart เปลี่ยนเพราะผู้ใช้ปัดเอง → ไม่ต้องสั่งเลื่อนซ้ำ
  const userDragRef = useRef(false); // นับเฉพาะการปัดของผู้ใช้ (ไม่นับการเลื่อนที่แอปสั่ง)
  const placedRef = useRef<string | null>(null); // วาง offset เริ่มต้นแล้วสำหรับ anchor ไหน
  const idxOf = (ymd: string) =>
    Math.round((new Date(ymd + "T00:00:00").getTime() - new Date(stripDays[0] + "T00:00:00").getTime()) / 86400000);
  // ลูกศร / วันนี้ / เลือกวันจากที่อื่น → เลื่อนแถบไปตาม weekStart (ไม่ทำซ้ำตอนผู้ใช้ปัดเอง)
  React.useEffect(() => {
    if (!cellW || expanded) return;
    if (fromScrollRef.current) {
      fromScrollRef.current = false;
      return;
    }
    const i = idxOf(weekStart);
    if (i < 0 || i > stripDays.length - 7) {
      setAnchor(weekStart); // เลยช่วงที่สร้างไว้ → สร้างรายการใหม่รอบวันนั้น
      return;
    }
    stripRef.current?.scrollTo({ x: i * cellW, y: 0, animated: placedRef.current === anchor });
    placedRef.current = anchor;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart, cellW, stripDays, expanded]);
  const onStripEnd = (x: number) => {
    if (!userDragRef.current || !cellW) return;
    userDragRef.current = false;
    const i = Math.max(0, Math.min(stripDays.length - 7, Math.round(x / cellW)));
    const ws = stripDays[i];
    if (ws && ws !== weekStart) {
      fromScrollRef.current = true;
      setWeekStart(ws);
    }
  };

  const from = expanded ? gridDays[0] : weekDays[0];
  const to = expanded ? gridDays[gridDays.length - 1] : weekDays[6];
  React.useEffect(() => {
    onRangeChange?.(from, to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  // ชื่อเดือน: ทั้งเดือน = เดือนที่กาง · สัปดาห์ = เดือนของวันพฤหัส (วันส่วนใหญ่ของสัปดาห์)
  const labelYmd = expanded ? monthStart : ymdAdd(weekStart, 3);
  const [ly, lm] = labelYmd.split("-").map(Number);
  const label = `${TH_MONTH_FULL[lm - 1]} ${ly + 543}`;
  const go = (dir: -1 | 1) => {
    if (collapsed) return onSelect(ymdAdd(value, dir)); // พับอยู่ = เลื่อนทีละวัน
    if (expanded) {
      const d = new Date(monthStart + "T00:00:00");
      setMonthStart(dateToYmd(new Date(d.getFullYear(), d.getMonth() + dir, 1)));
    } else setWeekStart(ymdAdd(weekStart, 7 * dir));
  };

  const cell = (d: string, _i: number, dim: boolean, showDow: boolean) => {
    const sel = d === value;
    const isToday = d === today;
    const n = counts[d]?.total || 0;
    const nDone = counts[d]?.done || 0;
    // วันในสัปดาห์คิดจากวันที่จริง (แถบปัดเลื่อนอาจไม่เริ่มวันจันทร์)
    const i = (new Date(d + "T00:00:00").getDay() + 6) % 7;
    const weekend = i >= 5;
    return (
      <TouchableOpacity
        key={d}
        style={wc.cell}
        onPress={() => {
          onSelect(d);
          if (expanded) setExpanded(false);
        }}
        accessibilityLabel={`${thDate(d)}${n ? ` · ${n} งาน` : ""}`}
      >
        {showDow && <Text style={[wc.dow, weekend && { color: "#e5484d" }]}>{TH_DOW[i % 7]}</Text>}
        <View style={[wc.num, sel && wc.numSel, !sel && isToday && wc.numToday]}>
          <Text
            style={[
              wc.numText,
              weekend && { color: "#e5484d" },
              dim && { color: "#c4ced8" },
              !sel && isToday && wc.numTodayText,
              sel && { color: "#fff" },
            ]}
          >
            {Number(d.slice(8, 10))}
          </Text>
        </View>
        {/* จุดใต้วันที่ = จำนวนงานในแผน · เขียว = เรียบร้อยแล้ว · เทา = ยังไม่เรียบร้อย */}
        <View style={wc.dots}>
          {Array.from({ length: Math.min(n, 4) }).map((_, k) => (
            <View
              key={k}
              style={[wc.dot, { backgroundColor: dim ? "#c4ced8" : k < nDone ? "#16a34a" : "#9ca3af" }]}
            />
          ))}
        </View>
      </TouchableOpacity>
    );
  };

  // ⟳ รีเซ็ต: กลับวันที่ปัจจุบัน (ปฏิทินเลื่อนกลับสัปดาห์นี้ · ย่อทั้งเดือน) แล้วโหลดใหม่
  const reset = () => {
    setExpanded(false);
    setWeekStart(mondayOf(today));
    setMonthStart(today.slice(0, 8) + "01");
    if (value !== today) onSelect(today);
    onReset?.();
  };
  const resetBtn = onReset ? (
    <TouchableOpacity style={wc.arrow} onPress={reset} disabled={resetting} accessibilityLabel="กลับวันนี้และโหลดใหม่">
      {resetting ? <ActivityIndicator size="small" color={PRIMARY} /> : <Ionicons name="refresh" size={16} color={PRIMARY} />}
    </TouchableOpacity>
  ) : null;
  const arrows = (
    <>
      {resetBtn}
      <TouchableOpacity style={wc.arrow} onPress={() => go(-1)} accessibilityLabel={collapsed ? "วันก่อนหน้า" : "ก่อนหน้า"}>
        <Ionicons name="chevron-back" size={16} color={PRIMARY} />
      </TouchableOpacity>
      <TouchableOpacity style={wc.arrow} onPress={() => go(1)} accessibilityLabel={collapsed ? "วันถัดไป" : "ถัดไป"}>
        <Ionicons name="chevron-forward" size={16} color={PRIMARY} />
      </TouchableOpacity>
    </>
  );

  // ── พับ: บรรทัดเดียว "พฤ. 3 ธ.ค. 69 · 4 งาน" ──
  if (collapsed) {
    const n = counts[value]?.total || 0;
    const dow = TH_DOW[(new Date(value + "T00:00:00").getDay() + 6) % 7];
    return (
      <View style={wc.head}>
        <TouchableOpacity style={wc.collapsedLabel} onPress={toggleCollapsed} accessibilityLabel="กางปฏิทิน">
          <Ionicons name="calendar" size={15} color={PRIMARY} />
          <Text style={wc.collapsedText} numberOfLines={1}>
            {dow}. {thDate(value)}
            <Text style={wc.collapsedSub}>{n ? ` · ${n} งาน` : ""}</Text>
          </Text>
          <Ionicons name="chevron-down" size={14} color={PRIMARY} />
        </TouchableOpacity>
        {value !== today && (
          <TouchableOpacity style={wc.todayBtn} onPress={() => onSelect(today)}>
            <Text style={wc.todayText}>วันนี้</Text>
          </TouchableOpacity>
        )}
        <View style={{ flexDirection: "row", gap: 5, marginLeft: "auto", alignItems: "center" }}>
          {right}
          {arrows}
          {/* ปุ่มกาง อยู่ตำแหน่งเดียวกับปุ่มพับ (ขวาสุด) */}
          <TouchableOpacity style={wc.arrow} onPress={toggleCollapsed} accessibilityLabel="กางปฏิทิน">
            <Ionicons name="chevron-down" size={16} color="#4a6178" />
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View>
      <View style={wc.head}>
        {/* แตะชื่อเดือน = กาง/ย่อทั้งเดือน (แบบดีไซน์ "แตะชื่อเดือน เปิดปฏิทิน") */}
        <TouchableOpacity style={wc.monthBtn} onPress={() => setExpanded((v) => !v)} accessibilityLabel="ดูทั้งเดือน">
          <Text style={wc.month}>{label}</Text>
          <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={14} color={PRIMARY} />
        </TouchableOpacity>
        {value !== today && (
          <TouchableOpacity style={wc.todayBtn} onPress={() => onSelect(today)}>
            <Text style={wc.todayText}>วันนี้</Text>
          </TouchableOpacity>
        )}
        <View style={{ flexDirection: "row", gap: 5, marginLeft: "auto", alignItems: "center" }}>
          {right}
          {arrows}
          <TouchableOpacity style={wc.arrow} onPress={toggleCollapsed} accessibilityLabel="พับปฏิทิน">
            <Ionicons name="chevron-up" size={16} color="#4a6178" />
          </TouchableOpacity>
        </View>
      </View>
      <View style={wc.band} onLayout={(e) => setBandW(e.nativeEvent.layout.width - 4)}>
        {expanded ? (
          <>
            <View style={wc.row}>
              {TH_DOW.map((w, i) => (
                <Text key={w} style={[wc.dow, { flex: 1 }, i >= 5 && { color: "#e5484d" }]}>
                  {w}
                </Text>
              ))}
            </View>
            {Array.from({ length: gridDays.length / 7 }, (_, r) => (
              <View key={r} style={wc.row}>
                {gridDays.slice(r * 7, r * 7 + 7).map((d, i) => cell(d, i, d.slice(0, 7) !== monthStart.slice(0, 7), false))}
              </View>
            ))}
          </>
        ) : cellW > 0 ? (
          <ScrollView
            ref={stripRef}
            horizontal
            style={{ height: STRIP_H }}
            showsHorizontalScrollIndicator={false}
            snapToInterval={cellW}
            decelerationRate="fast"
            contentOffset={{ x: Math.max(0, Math.min(stripDays.length - 7, idxOf(weekStart))) * cellW, y: 0 }}
            onContentSizeChange={() => {
              // วางตำแหน่งเริ่มต้นครั้งแรกของแต่ละชุดวัน (กันกรณี contentOffset ไม่ทำงานบางเครื่อง)
              if (placedRef.current === anchor) return;
              const i = Math.max(0, Math.min(stripDays.length - 7, idxOf(weekStart)));
              stripRef.current?.scrollTo({ x: i * cellW, y: 0, animated: false });
              placedRef.current = anchor;
            }}
            onScrollBeginDrag={() => {
              userDragRef.current = true;
            }}
            onMomentumScrollEnd={(e) => onStripEnd(e.nativeEvent.contentOffset.x)}
            onScrollEndDrag={(e) => {
              const v = e.nativeEvent.velocity?.x ?? 0;
              if (Math.abs(v) < 0.05) onStripEnd(e.nativeEvent.contentOffset.x);
            }}
          >
            {stripDays.map((d, i) => (
              <View key={d} style={{ width: cellW, height: STRIP_H }}>
                {cell(d, i, false, true)}
              </View>
            ))}
          </ScrollView>
        ) : (
          <View style={wc.row}>{weekDays.map((d, i) => cell(d, i, false, true))}</View>
        )}
      </View>
    </View>
  );
}
const wc = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 },
  monthBtn: { flexDirection: "row", alignItems: "center", gap: 3, paddingVertical: 2 },
  month: { fontSize: 15, fontWeight: "700", color: "#0b2540" },
  todayBtn: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: "#e6f1fb" },
  todayText: { fontSize: 11.5, fontWeight: "700", color: PRIMARY },
  arrow: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "#d6e2ee",
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  band: { backgroundColor: "#f3f7fd", borderRadius: 14, paddingVertical: 4, paddingHorizontal: 2 },
  row: { flexDirection: "row" },
  dow: { textAlign: "center", fontSize: 10.5, fontWeight: "600", color: "#4a6178" },
  cell: { flex: 1, alignItems: "center", paddingVertical: 2 },
  num: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", marginTop: 1 },
  numSel: { backgroundColor: PRIMARY, shadowColor: PRIMARY, shadowOpacity: 0.35, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  numToday: { backgroundColor: "#16a34a", shadowColor: "#16a34a", shadowOpacity: 0.3, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  numTodayText: { color: "#fff" },
  numText: { fontSize: 14, fontWeight: "700", color: "#0b2540" },
  dots: { flexDirection: "row", gap: 2, height: 4, marginTop: 2 },
  dot: { width: 3.5, height: 3.5, borderRadius: 2, backgroundColor: PRIMARY },
  collapsedLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "#f3f7fd",
    flexShrink: 1,
  },
  collapsedText: { fontSize: 14, fontWeight: "700", color: "#0b2540", flexShrink: 1 },
  collapsedSub: { fontSize: 12.5, fontWeight: "600", color: PRIMARY },
});

// วันที่ไทยแบบเว็บ "3 ธ.ค. 69" · ป้ายเทียบวันนี้ (วันนี้ / พรุ่งนี้ / เมื่อวาน / x วันก่อน)
const TH_MON = ["", "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
/** พิมพ์เวลาเอง: เก็บเฉพาะตัวเลข 4 หลัก แล้วใส่ ":" หลัง 2 หลักแรก (0930 → 09:30) */
const typeTime = (t: string) => {
  const d = t.replace(/\D/g, "").slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
};

const thDate = (ymd: string) => {
  const [y, m, d] = String(ymd || "").slice(0, 10).split("-").map(Number);
  return y ? `${d} ${TH_MON[m]} ${String(y + 543).slice(-2)}` : "—";
};
const dayDiff = (ymd: string, base: string = dateToYmd(new Date())) =>
  Math.round((new Date(ymd + "T00:00:00").getTime() - new Date(base + "T00:00:00").getTime()) / 86400000);
const relDay = (ymd: string) => {
  const n = dayDiff(ymd);
  if (n === 0) return "วันนี้";
  if (n === 1) return "พรุ่งนี้";
  if (n === -1) return "เมื่อวาน";
  return n < 0 ? `${-n} วันก่อน` : `อีก ${n} วัน`;
};

// ═══════════════════════════════════════════════════════════════
//  📊 สรุปรายคน — sv_summary_payload · การ์ดตัวเลข 5 ใบ + ตารางรายคน (เรียงตามคอลัมน์ได้) แบบเว็บ
// ═══════════════════════════════════════════════════════════════
interface SumRow {
  name: string;
  img: string;
  field: number;
  office: number;
  stops: number;
  cus: number;
  new: number;
  in: number;
  off: number;
  warn: number;
  value: number;
  expense: number;
  last: string;
}
type Period = "day" | "week" | "month" | "year";
const PERIODS: [Period, string, string][] = [
  ["day", "รายวัน", "วัน"],
  ["week", "รายสัปดาห์", "สัปดาห์"],
  ["month", "รายเดือน", "เดือน"],
  ["year", "รายปี", "ปี"],
];
const SUM_COLS: { k: keyof SumRow; label: string; w: number; kind?: "in" | "off" | "warn" | "money" | "date" }[] = [
  { k: "field", label: "วันออกหน้างาน", w: 92 },
  { k: "office", label: "เข้าบริษัท", w: 76 },
  { k: "stops", label: "จุดเช็คอิน", w: 84 },
  { k: "cus", label: "ลูกค้าที่พบ", w: 84 },
  { k: "new", label: "ลูกค้าใหม่", w: 80 },
  { k: "in", label: "ตรงแผน", w: 70, kind: "in" },
  { k: "off", label: "นอกแผน", w: 70, kind: "off" },
  { k: "warn", label: "ห่างลูกค้า", w: 76, kind: "warn" },
  { k: "value", label: "มูลค่าเสนอ (บาท)", w: 120, kind: "money" },
  { k: "expense", label: "ค่าใช้จ่าย (บาท)", w: 108, kind: "money" },
  { k: "last", label: "ออกหน้างานล่าสุด", w: 112, kind: "date" },
];

function SummaryTab({
  userId,
  seesAll,
  onOpenPerson,
}: {
  userId: string | number;
  seesAll: boolean;
  onOpenPerson: (name: string, lastDay: string) => void;
}) {
  const [period, setPeriod] = useState<Period>("month");
  const [ref, setRef] = useState(dateToYmd(new Date()));
  const [team, setTeam] = useState<Team>("");
  const [sortBy, setSortBy] = useState<keyof SumRow>("stops");
  const [d, setD] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get(SV_API, { params: { action: "summary", user_id: userId, period, ref, team } });
      if (res.data?.status === "success") {
        setD(res.data.summary);
        setErr("");
      } else setErr(res.data?.message || "โหลดสรุปไม่สำเร็จ");
    } catch (e: any) {
      console.log("❌ summary:", e.response?.data || e.message);
      setErr("เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, [userId, period, ref, team]);

  React.useEffect(() => {
    load();
  }, [load]);

  const rows: SumRow[] = useMemo(
    () =>
      [...(d?.rows ?? [])].sort((a: any, b: any) =>
        sortBy === "last" ? String(b.last || "").localeCompare(String(a.last || "")) : (Number(b[sortBy]) || 0) - (Number(a[sortBy]) || 0),
      ),
    [d, sortBy],
  );
  const t = d?.total || {};
  const pWord = PERIODS.find((p) => p[0] === period)?.[2] || "เดือน";
  const kpis: [string, string, string][] = [
    [`จุดเช็คอินทั้ง${pWord}`, fmtNum(t.stops), "รายงานที่มีพิกัดหน้างาน"],
    ["ลูกค้าที่เข้าพบ", fmtNum(t.cus), "นับรายละครั้ง"],
    ["ลูกค้าใหม่", fmtNum(t.new), `พบครั้งแรกใน${pWord}นี้`],
    ["มูลค่าโครงการที่เสนอ", fmtNum(t.value), "บาท · โครงการละครั้ง"],
    ["ค่าใช้จ่าย", fmtNum(t.expense), "บาท · น้ำมัน ที่พัก อื่นๆ"],
  ];
  const ROW_H = 54;

  const cell = (r: SumRow, c: (typeof SUM_COLS)[number]) => {
    const v = r[c.k] as any;
    const n = Number(v) || 0;
    if (c.kind === "in")
      return n > 0 ? <Text style={[t2.badge, { backgroundColor: "#dcfce7", color: "#15803d" }]}>{n}</Text> : <Text style={t2.cellText}>0</Text>;
    if (c.kind === "off")
      return n > 0 ? <Text style={[t2.badge, t2.badgeDash]}>{n}</Text> : <Text style={t2.cellText}>0</Text>;
    if (c.kind === "warn")
      return n > 0 ? <Text style={[t2.badge, { backgroundColor: "#ffedd5", color: "#c2410c" }]}>{n}</Text> : <Text style={t2.cellText}>0</Text>;
    if (c.kind === "money") return <Text style={t2.cellText}>{fmtNum(n)}</Text>;
    if (c.kind === "date") return <Text style={t2.cellText}>{v ? thDate(v) : "—"}</Text>;
    return <Text style={t2.cellText}>{fmtNum(n)}</Text>;
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 40 }}>
      {/* แถบหัว: ช่วงเวลา · เลื่อนก่อน/ถัดไป · ทีม · คนออกหน้างาน */}
      <View style={t2.headCard}>
        <View style={styles.segRow}>
          {PERIODS.map(([k, label]) => (
            <TouchableOpacity key={k} style={[styles.seg, period === k && styles.segOn]} onPress={() => setPeriod(k)}>
              <Text style={[styles.segText, period === k && { color: "#fff" }]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={[styles.dateRow, { marginTop: 10 }]}>
          <TouchableOpacity style={styles.navBtn} onPress={() => d?.prev && setRef(d.prev)}>
            <Ionicons name="chevron-back" size={20} color="#34506b" />
          </TouchableOpacity>
          <View style={styles.dateBox}>
            <Text style={styles.dateText}>{d?.label || "-"}</Text>
          </View>
          <TouchableOpacity style={styles.navBtn} onPress={() => d?.next && setRef(d.next)}>
            <Ionicons name="chevron-forward" size={20} color="#34506b" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.navBtn} onPress={load} disabled={loading}>
            {loading ? <ActivityIndicator size="small" color={PRIMARY} /> : <Ionicons name="refresh" size={18} color="#34506b" />}
          </TouchableOpacity>
        </View>
        <View style={[styles.teamRow, { alignItems: "center" }]}>
          {(
            [
              ["", "ทุกทีม"],
              ["marketing", "ทีมการตลาด"],
              ["bidding", "ทีมประมูล"],
            ] as [Team, string][]
          ).map(([k, label]) => (
            <TouchableOpacity key={k || "all"} style={[styles.teamChip, team === k && styles.teamChipOn]} onPress={() => setTeam(k)}>
              <Text style={[styles.teamChipText, team === k && { color: "#fff" }]}>{label}</Text>
            </TouchableOpacity>
          ))}
          <Text style={[t2.pill, { marginLeft: "auto" }]}>
            <Text style={t2.pillStrong}>
              {fmtNum(t.active)}/{fmtNum(t.team)}
            </Text>{" "}
            คนออกหน้างาน
          </Text>
        </View>
      </View>
      {!!err && <Text style={styles.errText}>{err}</Text>}

      {/* การ์ดตัวเลข 5 ใบ */}
      <View style={t2.kpiWrap}>
        {kpis.map(([label, val, sub]) => (
          <View key={label} style={t2.kpi}>
            <Text style={t2.kpiLabel}>{label}</Text>
            <Text style={t2.kpiVal} numberOfLines={1}>
              {val}
            </Text>
            <Text style={t2.kpiSub}>{sub}</Text>
          </View>
        ))}
      </View>

      {/* ตาราง: คอลัมน์พนักงานตรึงซ้าย · คอลัมน์อื่นเลื่อนแนวนอน · กดหัวคอลัมน์ = เรียง */}
      <View style={t2.table}>
        <View style={{ width: 150 }}>
          <View style={[t2.th, { height: 40 }]}>
            <Text style={t2.thText}>พนักงาน</Text>
          </View>
          {rows.map((r) => (
            <TouchableOpacity
              key={r.name}
              style={[t2.td, { height: ROW_H, justifyContent: "flex-start", gap: 6 }]}
              disabled={!r.last}
              onPress={() => onOpenPerson(r.name, r.last)}
            >
              <View style={[t2.av, { backgroundColor: colorFor(r.name) }]}>
                <Text style={t2.avText}>{initials(r.name)}</Text>
              </View>
              <Text style={t2.nameText} numberOfLines={2}>
                {r.name}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator>
          <View>
            <View style={{ flexDirection: "row", height: 40 }}>
              {SUM_COLS.map((c) => (
                <TouchableOpacity key={c.k} style={[t2.th, { width: c.w }]} onPress={() => setSortBy(c.k)}>
                  <Text style={[t2.thText, sortBy === c.k && { color: PRIMARY }]} numberOfLines={2}>
                    {c.label}
                    {sortBy === c.k ? " ▼" : ""}
                  </Text>
                </TouchableOpacity>
              ))}
              <View style={[t2.th, { width: 96 }]} />
            </View>
            {rows.map((r) => (
              <View key={r.name} style={{ flexDirection: "row", height: ROW_H }}>
                {SUM_COLS.map((c) => (
                  <View key={c.k} style={[t2.td, { width: c.w }]}>
                    {cell(r, c)}
                  </View>
                ))}
                <View style={[t2.td, { width: 96 }]}>
                  {!!r.last && (
                    <TouchableOpacity style={t2.mapBtn} onPress={() => onOpenPerson(r.name, r.last)}>
                      <Ionicons name="git-network-outline" size={13} color="#34506b" />
                      <Text style={t2.mapBtnText}>ดูแผนที่</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      </View>
      {rows.length === 0 && !loading && <Text style={styles.empty}>ไม่มีข้อมูลในช่วงนี้</Text>}
      <Text style={t2.note}>
        <Text style={{ fontWeight: "800" }}>ตรงแผน / นอกแผน</Text> เทียบลูกค้าที่เช็คอินกับสมุดลงแพลนงานการตลาดของวันนั้น ·{" "}
        <Text style={{ fontWeight: "800" }}>ห่างลูกค้า</Text> เช็คอินห่างจากที่ตั้งลูกค้าเกิน 1 กม. ·{" "}
        <Text style={{ fontWeight: "800" }}>เข้าบริษัท</Text> วันที่ส่งรายงานแบบเข้าบริษัทและไม่ได้ออกหน้างาน · กดชื่อพนักงานเพื่อดูเส้นทางบนแผนที่ในวันที่ออกหน้างานล่าสุด
        {seesAll ? "" : " · แสดงเฉพาะข้อมูลของคุณ"}
      </Text>
    </ScrollView>
  );
}

// ═══════════════════════════════════════════════════════════════
//  🏢 ทะเบียนลูกค้า — sv_customers_payload · ชิปสถานะ · ประเภท/เซลส์ · ไม่มีใครไปเกิน 30 วัน · ดูบนแผนที่/นำทาง/ปักหมุด
// ═══════════════════════════════════════════════════════════════
interface CusRow {
  name: string;
  type: string;
  owner: string;
  status: string;
  color: string;
  value: number;
  last: string;
  days: number | null;
  visits: number;
  prov: string;
  pin: boolean;
  loc: { lat: number; lng: number; src: "set" | "checkin"; by: string; at: string } | null;
  people: string[];
  canset: boolean;
}

function CustomersTab({
  userId,
  seesAll,
  onOpenDay,
  onShowOnMap,
}: {
  userId: string | number;
  seesAll: boolean;
  onOpenDay: (day: string) => void;
  onShowOnMap: (c: { name: string; lat: number; lng: number }) => void;
}) {
  const [d, setD] = useState<{
    rows: CusRow[];
    stages: { s: string; n: number }[];
    owners: string[];
    colors: Record<string, string>;
    located: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [stage, setStage] = useState("");
  const [type, setType] = useState("");
  const [owner, setOwner] = useState("");
  const [stale, setStale] = useState(false);
  const [pinBusy, setPinBusy] = useState("");
  const [typeOpen, setTypeOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get(SV_API, { params: { action: "customers", user_id: userId } });
      if (res.data?.status === "success") {
        setD(res.data.customers);
        setErr("");
      } else setErr(res.data?.message || "โหลดรายชื่อลูกค้าไม่สำเร็จ");
    } catch (e: any) {
      console.log("❌ customers:", e.response?.data || e.message);
      setErr("เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  React.useEffect(() => {
    load();
  }, [load]);

  const types = useMemo(() => Array.from(new Set((d?.rows ?? []).map((r) => r.type).filter(Boolean))), [d]);
  const rows = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return (d?.rows ?? []).filter(
      (r) =>
        (!kw || r.name.toLowerCase().includes(kw) || r.prov.toLowerCase().includes(kw) || r.owner.toLowerCase().includes(kw)) &&
        (!stage || (stage === "—" ? !r.status : r.status === stage)) &&
        (!type || r.type === type) &&
        (!owner || r.people.includes(owner)) &&
        (!stale || (r.days !== null && r.days > 30)),
    );
  }, [d, q, stage, type, owner, stale]);

  const pinHere = (r: CusRow) => {
    Alert.alert(
      "ปักหมุดที่ตั้งลูกค้า",
      `ใช้ตำแหน่งปัจจุบันของคุณเป็นที่ตั้งของ "${r.name}"?\n\nปักแล้วย้ายจุดไม่ได้ — ควรกดตอนอยู่ที่หน้างานลูกค้า`,
      [
        { text: "ยกเลิก", style: "cancel" },
        {
          text: "ปักหมุด",
          onPress: async () => {
            setPinBusy(r.name);
            try {
              const perm = await Location.requestForegroundPermissionsAsync();
              if (perm.status !== "granted") return Alert.alert("แจ้งเตือน", "ไม่อนุญาตให้เข้าถึงตำแหน่ง");
              const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
              const out = await svPost(userId, {
                action: "set_cus_loc",
                name: r.name,
                lat: pos.coords.latitude.toFixed(7),
                lng: pos.coords.longitude.toFixed(7),
              });
              if (out?.status === "success") {
                Alert.alert("สำเร็จ", "ปักหมุดที่ตั้งลูกค้าแล้ว");
                load();
              } else Alert.alert("แจ้งเตือน", out?.message || "ปักหมุดไม่สำเร็จ");
            } catch (e: any) {
              console.log("❌ set_cus_loc:", e.response?.data || e.message);
              Alert.alert("Error", "ปักหมุดไม่สำเร็จ");
            } finally {
              setPinBusy("");
            }
          },
        },
      ],
    );
  };

  const header = (
    <View>
      <View style={t2.headCard}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={t2.pill}>
            <Text style={t2.pillStrong}>{fmtNum(d?.rows.length ?? 0)}</Text> ราย
          </Text>
          <Text style={t2.pill}>
            <Text style={t2.pillStrong}>{fmtNum(d?.located ?? 0)}</Text> มีพิกัด
          </Text>
          <TouchableOpacity style={[styles.navBtn, { marginLeft: "auto" }]} onPress={load} disabled={loading}>
            {loading ? <ActivityIndicator size="small" color={PRIMARY} /> : <Ionicons name="refresh" size={18} color="#34506b" />}
          </TouchableOpacity>
        </View>
        {/* ชิปสถานะงานล่าสุด (จุดสีตามสถานะ) */}
        <View style={t2.stageWrap}>
          {[{ s: "", n: d?.rows.length ?? 0 }, ...(d?.stages ?? [])].map((s) => {
            const on = stage === s.s;
            const dot = s.s && s.s !== "—" ? d?.colors?.[s.s] || "#4a6178" : "";
            return (
              <TouchableOpacity key={s.s || "__all"} style={[t2.stage, on && t2.stageOn]} onPress={() => setStage(s.s)}>
                {!!dot && <View style={[t2.stageDot, { backgroundColor: on ? "#fff" : dot }]} />}
                <Text style={[t2.stageText, on && { color: "#fff" }]}>
                  {s.s === "" ? "ทั้งหมด" : s.s === "—" ? "ยังไม่มีสถานะ" : s.s} {fmtNum(s.n)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={[styles.searchBox, { marginTop: 10, flex: 0 }]}>
          <Ionicons name="search" size={16} color="#8796a5" />
          <TextInput
            style={{ flex: 1, paddingVertical: 9, fontSize: 14, color: "#0b2540" }}
            placeholder="ค้นหาชื่อลูกค้า จังหวัด หรือเซลส์"
            placeholderTextColor="#8796a5"
            value={q}
            onChangeText={setQ}
          />
          {!!q && (
            <TouchableOpacity onPress={() => setQ("")} hitSlop={8}>
              <Ionicons name="close-circle" size={16} color="#8796a5" />
            </TouchableOpacity>
          )}
        </View>
        <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
          <TouchableOpacity style={[t2.select, { flex: 1 }]} onPress={() => setTypeOpen(true)}>
            <Text style={t2.selectText} numberOfLines={1}>
              ประเภท: {type || "ทั้งหมด"}
            </Text>
            <Ionicons name="chevron-down" size={16} color="#4a6178" />
          </TouchableOpacity>
          {seesAll && (d?.owners?.length ?? 0) > 0 && (
            <View style={{ flex: 1 }}>
              <PersonPicker
                people={(d?.owners ?? []).map((o) => ({ name: o }))}
                value={owner}
                onChange={setOwner}
                hint="เซลส์"
              />
            </View>
          )}
        </View>
        <TouchableOpacity style={[t2.staleBtn, stale && t2.staleOn]} onPress={() => setStale((v) => !v)}>
          <Text style={[t2.staleText, stale && { color: "#fff" }]}>ไม่มีใครไปเกิน 30 วัน</Text>
        </TouchableOpacity>
      </View>
      {!!err && <Text style={styles.errText}>{err}</Text>}
      <Text style={[styles.meta, { marginVertical: 8 }]}>
        พบ {fmtNum(rows.length)} ราย{seesAll ? "" : " (เฉพาะลูกค้าที่คุณเคยเข้าพบ)"}
      </Text>

      <Modal visible={typeOpen} transparent animationType="fade" onRequestClose={() => setTypeOpen(false)}>
        <View style={styles.sheetOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setTypeOpen(false)} />
          <View style={[styles.sheet, { maxHeight: "60%" }]}>
            <Text style={[styles.sheetTitle, { marginBottom: 8 }]}>ประเภทลูกค้า</Text>
            <ScrollView>
              {["", ...types].map((tp) => (
                <TouchableOpacity
                  key={tp || "__all"}
                  style={[t2.orderRow, type === tp && { backgroundColor: "#e6f1fb" }]}
                  onPress={() => {
                    setType(tp);
                    setTypeOpen(false);
                  }}
                >
                  <Text style={[t2.orderText, type === tp && { color: PRIMARY, fontWeight: "800" }]}>{tp || "ทั้งหมด"}</Text>
                  {type === tp && <Ionicons name="checkmark" size={18} color={PRIMARY} />}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );

  return (
    <FlatList
      data={rows}
      keyExtractor={(r) => r.name}
      ListHeaderComponent={header}
      contentContainerStyle={{ padding: 12, paddingBottom: 40 }}
      initialNumToRender={20}
      windowSize={7}
      keyboardShouldPersistTaps="handled"
      ListEmptyComponent={!loading ? <Text style={styles.empty}>ไม่พบลูกค้า</Text> : undefined}
      renderItem={({ item: r }) => (
        <View style={t2.cusCard}>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={t2.cusName} numberOfLines={2}>
                {r.name}
              </Text>
              <Text style={styles.meta}>
                {r.type || "อื่นๆ"}
                {r.prov ? ` · จ.${r.prov}` : ""}
              </Text>
            </View>
            {!!r.status && (
              <Text style={[t2.statusPill, { backgroundColor: r.color || "#4a6178" }]} numberOfLines={1}>
                {r.status}
              </Text>
            )}
          </View>
          <View style={t2.cusGrid}>
            <View style={t2.cusCell}>
              <Text style={t2.cusLabel}>เซลส์ที่ไปล่าสุด</Text>
              <Text style={t2.cusVal} numberOfLines={2}>
                {r.owner || "—"}
              </Text>
            </View>
            <View style={t2.cusCell}>
              <Text style={t2.cusLabel}>มูลค่าโครงการ</Text>
              <Text style={t2.cusVal}>{r.value > 0 ? fmtNum(r.value) : "—"}</Text>
            </View>
            <View style={t2.cusCell}>
              <Text style={t2.cusLabel}>ไปครั้งล่าสุด</Text>
              {r.last ? (
                <TouchableOpacity onPress={() => onOpenDay(r.last)}>
                  <Text style={[t2.cusVal, { color: PRIMARY, textDecorationLine: "underline" }]}>
                    {r.days === 0 ? "วันนี้" : r.days !== null && r.days > 0 ? `${r.days} วันก่อน` : thDate(r.last)}
                  </Text>
                </TouchableOpacity>
              ) : (
                <Text style={t2.cusVal}>ยังไม่เคยไป</Text>
              )}
            </View>
            <View style={t2.cusCell}>
              <Text style={t2.cusLabel}>เข้าพบ</Text>
              <Text style={t2.cusVal}>{r.visits} ครั้ง</Text>
            </View>
          </View>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
            {r.loc ? (
              <>
                <TouchableOpacity style={t2.mapBtn} onPress={() => onShowOnMap({ name: r.name, lat: r.loc!.lat, lng: r.loc!.lng })}>
                  <Ionicons name="map" size={13} color="#34506b" />
                  <Text style={t2.mapBtnText}>ดูบนแผนที่</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={t2.mapBtn}
                  onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${r.loc!.lat},${r.loc!.lng}`)}
                >
                  <Ionicons name="car" size={13} color="#34506b" />
                  <Text style={t2.mapBtnText}>นำทาง</Text>
                </TouchableOpacity>
                <Text style={t2.locNote}>
                  {r.loc.src === "set" ? `ปักหมุดแล้ว${r.loc.by ? " · " + r.loc.by : ""}` : "จากเช็คอินครั้งแรก · ยังไม่ปักหมุดจริง"}
                </Text>
              </>
            ) : (
              <Text style={t2.locNote}>ยังไม่มีที่ตั้ง</Text>
            )}
            {r.canset && r.loc?.src !== "set" && (
              <TouchableOpacity style={[t2.mapBtn, { borderColor: "#fdba74" }]} onPress={() => pinHere(r)} disabled={!!pinBusy}>
                {pinBusy === r.name ? (
                  <ActivityIndicator size="small" color="#ea580c" />
                ) : (
                  <>
                    <Ionicons name="pin" size={13} color="#ea580c" />
                    <Text style={[t2.mapBtnText, { color: "#ea580c" }]}>ปักหมุดที่ตั้ง</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
    />
  );
}

// ═══════════════════════════════════════════════════════════════
//  📋 จัดการแผนงาน (แบบเว็บ) — แผนงานวันนี้ (ค้นหา · ทั้งหมด/ยังไม่ได้ไป/ลัดคิว/ย้ายมาจากวันอื่น · ลัดคิว · ถังขยะ · รีเซ็ตลัดคิว · ประวัติ)
//    + งานที่ยังไม่ได้ทำ (ค้นหา · ตัวกรอง · ปกติ/เกินกำหนด/เลือกไว้วันอื่น · ทั้งหมด/วัน/สัปดาห์/เดือน/ปี · จัดกลุ่มตามวัน · เพิ่ม)
//  สิทธิ์ตามเว็บ: จัดการได้ = แอดมิน / คนลงแผน / ผู้ปฏิบัติ · เข้าพื้นที่/ยกเลิก/ถ่ายรูป = เจ้าของงานเท่านั้น
// ═══════════════════════════════════════════════════════════════
interface BacklogRow {
  id: number;
  who: string;
  by: string;
  agency: string;
  detail: string;
  plan_date: string;
  pick_date: string;
  in_day: boolean;
  // รายละเอียดเต็ม (ป๊อปอัปแบบเดียวกับแผนงาน)
  detail_full?: string;
  status?: string;
  ptime?: string;
  place?: string;
  lat?: number | null;
  lng?: number | null;
}
interface HistRow {
  k: "rep" | "done";
  id: number;
  who: string;
  at: string;
  title: string;
  sub: string;
  photos?: number;
  plan_date?: string;
}
type QFilter = "all" | "pending" | "jump" | "moved";
type BFilter = "future" | "all" | "normal" | "overdue" | "picked";
type BPeriod = "all" | "day" | "week" | "month" | "year";

function PlansTab({
  userId,
  data,
  team,
  me,
  seesAll,
  focus,
  jumpReasons,
  reload,
  onPhoto,
  onEditReport,
  onPlanDetail,
  onOpenDay,
}: {
  userId: string | number;
  data: MapData;
  team: Team;
  me: string;
  seesAll: boolean;
  focus: string;
  jumpReasons: Record<string, string>;
  reload: () => void;
  onPhoto: (planId: number) => void;
  onEditReport: (plan: Plan) => void;
  onPlanDetail: (plan: Plan) => void;
  onOpenDay: (day: string, who?: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [section, setSection] = useState<"queue" | "backlog">("queue");
  const [qq, setQq] = useState("");
  const [qf, setQf] = useState<QFilter>("all");
  const [backlog, setBacklog] = useState<BacklogRow[]>([]);
  const [blLoading, setBlLoading] = useState(false);
  const [blQ, setBlQ] = useState("");
  // ค่าเริ่มต้น: งานในอนาคตที่แพลนไว้ทั้งหมด เรียงวันใกล้สุดก่อน
  const [bf, setBf] = useState<BFilter>("future");
  const [bp, setBp] = useState<BPeriod>("all");
  const [bWho, setBWho] = useState("");
  const [bSort, setBSort] = useState<"new" | "old">("old");
  // ↔️ ลากการ์ดข้ามคอลัมน์: คอลัมน์ปลายทางที่กำลังจะวาง · ปิดการเลื่อนรายการงานที่ยังไม่ทำระหว่างลาก
  const [dropHint, setDropHint] = useState<"plan" | "backlog" | null>(null);
  const [blDragOn, setBlDragOn] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [blShow, setBlShow] = useState(60);
  // ลัดคิว: from / to = ลำดับ (1-based) ก่อน/หลังย้าย — มาจากปุ่ม "ลัดคิว" หรือการลากขึ้น
  const [jump, setJump] = useState<{ plan: Plan; ids: number[]; from: number; to: number } | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [hist, setHist] = useState<{ days: number; rows: HistRow[]; loading: boolean } | null>(null);
  const [dragOn, setDragOn] = useState(false); // กำลังลากการ์ด → ปิดการเลื่อนหน้า
  // ➕ ฟอร์มเพิ่มแผนงานแบบชุด: 1 วันมีได้หลายหน่วยงาน และเพิ่มวันใหม่ได้ก่อนบันทึก
  const emptyAddRow = (): AddPlanRow => ({ id: `${Date.now()}-${Math.random()}`, time: "", contact: "", place: "", detail: "" });
  const newAddDay = (planDate: string, forWho = ""): AddPlanDay => ({ id: `${Date.now()}-${Math.random()}`, date: planDate, forWho, rows: [emptyAddRow()] });
  const [addOpen, setAddOpen] = useState(false);
  const [addDays, setAddDays] = useState<AddPlanDay[]>([]);
  const [addBusy, setAddBusy] = useState(false);
  // 📍 แถวที่กำลังปักหมุดสถานที่
  const [pinFor, setPinFor] = useState<{ dayId: string; rowId: string; initial: PinPoint | null } | null>(null);
  const openAddPlan = () => {
    setAddDays([newAddDay(data.date, seesAll && focus && focus !== me ? focus : "")]);
    setAddOpen(true);
  };
  const updateAddDay = (dayId: string, patch: Partial<AddPlanDay>) =>
    setAddDays((days) => days.map((day) => (day.id === dayId ? { ...day, ...patch } : day)));
  const updateAddRow = (dayId: string, rowId: string, patch: Partial<AddPlanRow>) =>
    setAddDays((days) => days.map((day) => day.id === dayId ? { ...day, rows: day.rows.map((row) => row.id === rowId ? { ...row, ...patch } : row) } : day));
  const addRowToDay = (dayId: string) =>
    setAddDays((days) => days.map((day) => day.id === dayId ? { ...day, rows: [...day.rows, emptyAddRow()] } : day));
  const removeAddRow = (dayId: string, rowId: string) =>
    setAddDays((days) => days.map((day) => day.id === dayId ? { ...day, rows: day.rows.filter((row) => row.id !== rowId) } : day));
  // เลื่อนช่องที่กำลังพิมพ์ในฟอร์มเพิ่มแผนงานขึ้นมาให้เห็น (หลังแป้นพิมพ์เด้งขึ้น)
  const addScrollRef = useRef<any>(null);
  const revealInput = (e: any) => {
    const input = e?.currentTarget ?? e?.target;
    const sv: any = addScrollRef.current;
    const inner = sv?.getInnerViewRef?.() ?? sv?.getInnerViewNode?.();
    if (!input?.measureLayout || !inner) return;
    setTimeout(() => {
      try {
        input.measureLayout(inner, (_x: number, y: number) => sv.scrollTo({ y: Math.max(0, y - 90), animated: true }), () => {});
      } catch {}
    }, 300);
  };

  const saveAdd = async () => {
    if (!addDays.length) return;
    for (const [dayIndex, day] of addDays.entries()) {
      if (!day.date) return Alert.alert("แจ้งเตือน", `กรุณาเลือกวันที่แผนงาน วันที่ ${dayIndex + 1}`);
      for (const [rowIndex, row] of day.rows.entries()) {
        if (!row.contact.trim()) return Alert.alert("แจ้งเตือน", `กรุณากรอกชื่อหน่วยงาน / ลูกค้า วันที่ ${dayIndex + 1} งานที่ ${rowIndex + 1}`);
        if (!row.pin || !row.place.trim()) return Alert.alert("แจ้งเตือน", `กรุณาปักหมุดสถานที่ วันที่ ${dayIndex + 1} งานที่ ${rowIndex + 1}`);
        if (row.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.time))
          return Alert.alert("แจ้งเตือน", `เวลาไม่ถูกต้อง วันที่ ${dayIndex + 1} งานที่ ${rowIndex + 1}\nพิมพ์แบบ 09:30 (00:00–23:59)`);
      }
    }
    setAddBusy(true);
    try {
      for (const day of addDays) for (const row of day.rows) {
        const out = await svPost(userId, {
          action: "plan_add",
          plan_date: day.date,
          plan_time: row.time,
          contact_person: row.contact.trim(),
          plan_place: row.place.trim(),
          work_detail: row.detail.trim(),
          for: day.forWho,
          ...(row.pin ? { plan_lat: row.pin.lat.toFixed(7), plan_lng: row.pin.lng.toFixed(7) } : {}),
        });
        if (out?.status !== "success") throw new Error(out?.message || "บันทึกแผนงานไม่สำเร็จ");
      }
      reload();
      loadBacklog();
      setAddOpen(false);
      setAddDays([]);
    } catch (e: any) {
      console.log("❌ plan_add:", e.response?.data || e.message);
      Alert.alert("Error", "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
    } finally {
      setAddBusy(false);
    }
  };
  // 🔍 ป๊อปอัปรายละเอียดเต็มของงาน (การ์ดในคอลัมน์แสดงแค่ชื่อ/สถานะ)
  const [detail, setDetail] = useState<{ kind: "plan"; p: Plan; i: number } | { kind: "bl"; r: BacklogRow } | null>(null);
  // ↔️ เส้นแบ่ง 2 คอลัมน์: ลากปรับความกว้างได้ (22%–78%) · จำไว้ในเครื่อง
  const [colsW, setColsW] = useState(0);
  const [ratio, setRatio] = useState(0.5);
  const colsWRef = useRef(0);
  const ratioRef = useRef(0.5);
  const ratioStart = useRef(0.5);
  // ความกว้างคอลัมน์ซ้ายเป็น Animated.Value: ระหว่างลากเปลี่ยนแค่ค่านี้ (ไม่ render ทั้งแท็บใหม่ = ไม่กระตุก)
  //   setRatio (render ใหม่) เฉพาะตอนปล่อยนิ้ว
  const leftW = useRef(new RNAnimated.Value(0)).current;
  const leftOf = (w: number, r: number) => Math.max(0, Math.round(w * r) - 5);
  React.useEffect(() => {
    AsyncStorage.getItem("svPlanColRatio")
      .then((v) => {
        const r = Number(v);
        if (r >= 0.22 && r <= 0.78) {
          ratioRef.current = r;
          setRatio(r);
          if (colsWRef.current) leftW.setValue(leftOf(colsWRef.current, r));
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const divider = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          ratioStart.current = ratioRef.current;
        },
        onPanResponderMove: (_, g) => {
          const w = colsWRef.current;
          if (!w) return;
          const r = Math.min(0.78, Math.max(0.22, ratioStart.current + g.dx / w));
          ratioRef.current = r;
          leftW.setValue(leftOf(w, r)); // อัปเดตความกว้างตรง ๆ ไม่ผ่าน React state
        },
        onPanResponderRelease: () => {
          setRatio(ratioRef.current);
          AsyncStorage.setItem("svPlanColRatio", String(ratioRef.current)).catch(() => {});
        },
        onPanResponderTerminate: () => {
          setRatio(ratioRef.current);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const date = data.date;
  const today = dateToYmd(new Date());
  const canManage = (p: { who: string; by: string }) => seesAll || p.who === me || p.by === me;
  const canArrive = (p: { who: string; by: string }) => !seesAll && (p.who === me || p.by === me);
  const moved = (p: Plan) => p.picked && p.plan_date !== date;

  // ── คิวของวัน (ทั้งหมดก่อนกรอง ใช้คำนวณลำดับ/ลัดคิว) ──
  const allPlans = useMemo(() => data.plans.filter((p) => !focus || p.who === focus), [data.plans, focus]);
  const groups = useMemo(() => {
    const order: string[] = [];
    allPlans.forEach((p) => !order.includes(p.who) && order.push(p.who));
    if (me && order.includes(me)) order.splice(0, 0, ...order.splice(order.indexOf(me), 1));
    return order.map((who) => {
      const list = allPlans.filter((p) => p.who === who);
      return {
        who,
        pend: list.filter((p) => !isDone(p)),
        fin: list.filter(isDone).sort((a, b) => b.arrived.localeCompare(a.arrived)),
      };
    });
  }, [allPlans, me]);
  const qCount = {
    all: allPlans.length,
    pending: allPlans.filter((p) => !isDone(p)).length,
    jump: allPlans.filter((p) => !!p.jump).length,
    moved: allPlans.filter(moved).length,
  };
  const doneAll = allPlans.length - qCount.pending;
  const showPlan = (p: Plan) => {
    const kw = qq.trim().toLowerCase();
    if (kw && !`${p.agency} ${p.detail} ${p.who} ${p.place}`.toLowerCase().includes(kw)) return false;
    if (qf === "pending") return !isDone(p);
    if (qf === "jump") return !!p.jump;
    if (qf === "moved") return moved(p);
    return true;
  };

  const loadBacklog = useCallback(async () => {
    setBlLoading(true);
    try {
      const res = await axios.get(SV_API, { params: { action: "backlog", user_id: userId, date, team } });
      if (res.data?.status === "success") setBacklog(res.data.rows || []);
    } catch (e: any) {
      console.log("❌ backlog:", e.response?.data || e.message);
    } finally {
      setBlLoading(false);
    }
  }, [userId, date, team]);

  React.useEffect(() => {
    loadBacklog();
  }, [loadBacklog]);

  // ลากจากแผนงานไปงานที่ยังไม่ทำ = เอาออกจากแผน (ทำได้เฉพาะงานที่เพิ่มมาจากวันอื่น เหมือนปุ่มถังขยะ)
  const dropToBacklog = (p: Plan) => {
    if (!moved(p))
      return Alert.alert(
        "เอาออกจากแผนไม่ได้",
        `"${p.agency}" ลงแผนไว้วันนี้ตั้งแต่แรก ไม่มีวันเดิมให้ส่งกลับ\nเอาออกได้เฉพาะงานที่เพิ่มมาจากวันอื่น`,
      );
    Alert.alert("เอาออกจากแผน", `ส่ง "${p.agency}" กลับไปแผนวันที่ ${thDate(p.plan_date)}?`, [
      { text: "ไม่", style: "cancel" },
      { text: "เอาออก", style: "destructive", onPress: () => run({ action: "day_pick", plan_id: p.id, date, remove: 1 }) },
    ]);
  };
  // ลากจากงานที่ยังไม่ทำไปแผนงาน = เพิ่มเข้าแผนวันที่ดูอยู่ (เหมือนปุ่ม + เพิ่ม)
  const dropToPlan = (r: BacklogRow) => {
    if (r.in_day) return Alert.alert("อยู่ในแผนแล้ว", `"${r.agency}" อยู่ในแผนของวันนี้แล้ว`);
    if (!canManage(r)) return Alert.alert("เพิ่มไม่ได้", "เพิ่มได้เฉพาะแผนงานของตัวเอง");
    run({ action: "day_pick", plan_id: r.id, date });
  };

  // 🗑️ ลบแผนงานถาวร — ลบได้เฉพาะคนที่ลงแผนเอง (เหมือนเว็บสมุดลงแพลนงาน)
  //   รายงาน/จุดเช็คอินที่บันทึกให้งานนี้ถูกย้ายไปถังขยะรายงานด้วย (กู้คืนได้จากหน้าประวัติรายงาน)
  const canDelete = (p: { by: string }) => !!me && p.by === me;
  const deletePlan = (p: { id: number; agency: string }) =>
    Alert.alert("ลบแผนงาน", `ลบ "${p.agency}" ออกจากแผนงานถาวร?\n(จุดเช็คอิน/รายงานของงานนี้จะถูกย้ายไปถังขยะด้วย กู้คืนได้)`, [
      { text: "ไม่", style: "cancel" },
      { text: "ลบ", style: "destructive", onPress: () => run({ action: "plan_delete", plan_id: p.id }) },
    ]);

  const run = async (fields: Record<string, string | number>, after?: () => void) => {
    setBusy(true);
    try {
      const out = await svPost(userId, fields);
      if (out?.status === "success") {
        after?.();
        reload();
        loadBacklog();
        return true;
      }
      Alert.alert("แจ้งเตือน", out?.message || "ทำรายการไม่สำเร็จ");
    } catch (e: any) {
      console.log("❌ sv action:", e.response?.data || e.message);
      Alert.alert("Error", "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
    return false;
  };

  // ลัดคิว = เลื่อนขึ้น 1 ลำดับ (ต้องมีเหตุผล) · ส่งลำดับเต็ม (ยังไม่ได้ไป + เรียบร้อย) แบบหน้าเว็บ
  const askJump = (g: { pend: Plan[]; fin: Plan[] }, i: number) => {
    if (i <= 0) return;
    const pend = [...g.pend];
    [pend[i - 1], pend[i]] = [pend[i], pend[i - 1]];
    setReason("");
    setNote("");
    setJump({ plan: g.pend[i], ids: [...pend, ...g.fin].map((p) => p.id), from: i + 1, to: i });
  };
  // ✋ ลากเรียงคิว (เหมือนลากบนเว็บ): ลากขึ้น = ลัดคิว (ถามเหตุผลก่อนบันทึก) · ลากลง = บันทึกลำดับเลย
  const dragReorder = (g: { pend: Plan[]; fin: Plan[] }, from: number, to: number) => {
    const pend = [...g.pend];
    const [m] = pend.splice(from, 1);
    pend.splice(to, 0, m);
    const ids = [...pend, ...g.fin].map((p) => p.id);
    if (to < from) {
      setReason("");
      setNote("");
      setJump({ plan: g.pend[from], ids, from: from + 1, to: to + 1 });
    } else {
      run({ action: "plan_order", ids: ids.join(","), date });
    }
  };
  const dragEnabled = qf === "all" && !qq.trim();
  const confirmJump = () => {
    if (!jump) return;
    if (!reason) return Alert.alert("แจ้งเตือน", "กรุณาเลือกเหตุผลที่ลัดคิว");
    if (reason === "other" && !note.trim()) return Alert.alert("แจ้งเตือน", 'เลือก "อื่น ๆ" กรุณาพิมพ์เหตุผล');
    run(
      { action: "plan_order", ids: jump.ids.join(","), date, jump_plan: jump.plan.id, reason, note: note.trim(), from: jump.from },
      () => setJump(null),
    );
  };
  const resetJumps = () => {
    const ids = allPlans.filter((p) => !!p.jump && canManage(p)).map((p) => p.id);
    if (!ids.length) return Alert.alert("แจ้งเตือน", "ไม่มีงานที่ลัดคิวในวันนี้");
    Alert.alert("รีเซ็ตลัดคิว", `ล้างป้ายลัดคิว ${ids.length} งาน? (ประวัติยังเก็บไว้)`, [
      { text: "ไม่", style: "cancel" },
      { text: "รีเซ็ต", onPress: () => run({ action: "plan_reset", ids: ids.join(","), date }) },
    ]);
  };

  const openHistory = async (days: number) => {
    setHist({ days, rows: hist?.rows ?? [], loading: true });
    const to = dateToYmd(new Date());
    const from = dateToYmd(new Date(Date.now() - (days - 1) * 86400000));
    try {
      const res = await axios.get(SV_API, { params: { action: "history", user_id: userId, from, to, who: seesAll ? focus : "" } });
      setHist({ days, rows: res.data?.status === "success" ? res.data.rows : [], loading: false });
    } catch (e: any) {
      console.log("❌ history:", e.response?.data || e.message);
      setHist({ days, rows: [], loading: false });
    }
  };

  // ── งานที่ยังไม่ได้ทำ: กรอง · จัดกลุ่มตามวันที่ลงแผน ──
  const blBase = useMemo(() => {
    const kw = blQ.trim().toLowerCase();
    return backlog.filter(
      (r) =>
        (!focus || r.who === focus) &&
        (!bWho || r.who === bWho) &&
        (!kw || `${r.agency} ${r.detail} ${r.who}`.toLowerCase().includes(kw)),
    );
  }, [backlog, blQ, focus, bWho]);
  const kindOf = (r: BacklogRow): BFilter =>
    r.pick_date && r.pick_date !== date ? "picked" : r.plan_date < today ? "overdue" : "normal";
  const inPeriod = (r: BacklogRow) => {
    if (bp === "all") return true;
    const d0 = new Date(today + "T00:00:00");
    const d1 = new Date(r.plan_date + "T00:00:00");
    if (bp === "day") return r.plan_date === today;
    if (bp === "month") return r.plan_date.slice(0, 7) === today.slice(0, 7);
    if (bp === "year") return r.plan_date.slice(0, 4) === today.slice(0, 4);
    const mon = new Date(d0);
    mon.setDate(d0.getDate() - ((d0.getDay() + 6) % 7));
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    return d1 >= mon && d1 <= sun;
  };
  // งานในอนาคต = วันที่จะทำ (วันที่เลือกไว้ หรือวันที่ลงแผน) อยู่หลังวันนี้
  const isFuture = (r: BacklogRow) => (r.pick_date || r.plan_date) > today;
  const bCount = {
    future: blBase.filter(isFuture).length,
    all: blBase.length,
    normal: blBase.filter((r) => kindOf(r) === "normal").length,
    overdue: blBase.filter((r) => kindOf(r) === "overdue").length,
    picked: blBase.filter((r) => kindOf(r) === "picked").length,
  };
  const blRows = useMemo(
    () =>
      blBase
        .filter((r) => (bf === "all" || (bf === "future" ? isFuture(r) : kindOf(r) === bf)) && inPeriod(r))
        .sort((a, b) => (bSort === "new" ? b.plan_date.localeCompare(a.plan_date) : a.plan_date.localeCompare(b.plan_date)) || b.id - a.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [blBase, bf, bp, bSort, date],
  );
  const blShown = blRows.slice(0, blShow);
  const blWhoList = useMemo(() => Array.from(new Set(backlog.map((r) => r.who))), [backlog]);

  const nowHm = new Date().toTimeString().slice(0, 5);
  const renderQueueCard = (g: { who: string; pend: Plan[]; fin: Plan[] }, p: Plan, i: number, done: boolean) => {
    const manage = canManage(p);
    const entered = !done && isEntered(p);
    const late = !done && !entered && !!p.ptime && !!data.today && p.ptime.slice(0, 5) < nowHm;
    const right: React.ReactNode[] = [];
    if (!done && manage && moved(p))
      right.push(
        <TouchableOpacity
          key="del"
          style={t2.iconBtn}
          disabled={busy}
          onPress={() =>
            Alert.alert("เอาออกจากแผนวันนี้", `ส่ง "${p.agency}" กลับไปแผนวันที่ ${thDate(p.plan_date)}?`, [
              { text: "ไม่", style: "cancel" },
              { text: "เอาออก", style: "destructive", onPress: () => run({ action: "day_pick", plan_id: p.id, date, remove: 1 }) },
            ])
          }
          accessibilityLabel={`เอา ${p.agency} ออกจากแผนวันนี้`}
        >
          {/* เอาออกจากวันนี้ (กลับวันเดิม) — แยกไอคอนจากปุ่มลบถาวร */}
          <Ionicons name="exit-outline" size={17} color="#b4560a" />
        </TouchableOpacity>,
      );
    else if (!done && manage && i > 0)
      right.push(
        <TouchableOpacity key="jump" style={t2.jumpBtn} disabled={busy} onPress={() => askJump(g, i)}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}><Ionicons name="flash" size={12} color="#b4560a" /><Text style={t2.jumpBtnText}>ลัดคิว</Text></View>
        </TouchableOpacity>,
      );
    // 🗑️ ลบแผนงานถาวร: เฉพาะคนที่ลงแผนเอง · งานที่เรียบร้อยแล้วไม่ให้ลบ (เก็บประวัติไว้)
    if (!done && canDelete(p))
      right.push(
        <TouchableOpacity key="trash" style={t2.iconBtn} disabled={busy} onPress={() => deletePlan(p)} accessibilityLabel={`ลบ ${p.agency}`}>
          <Ionicons name="trash" size={17} color="#dc2626" />
        </TouchableOpacity>,
      );
    // ปุ่มมีข้อความเหมือนหน้าแผนที่: มีรายงานแล้ว = แก้ไข · ยังไม่มีรายงาน = ถ่ายรูป
    // งานที่เรียบร้อยแล้วห้ามแก้ไข/ถ่ายรูปเพิ่ม เหลือเฉพาะดูรายละเอียด
    // แก้ไข/ถ่ายรูปได้เฉพาะแผนงาน "วันนี้" — ดูแผนวันอื่น (เช่น งานนัดวันพรุ่งนี้) = ต้องดึงเข้าแผนวันนี้ก่อน
    if (!done && data.today)
      right.push(
        <TouchableOpacity key="cam" style={styles.cardPhotoBtn} onPress={() => (p.src_rid ? onEditReport(p) : onPhoto(p.id))}>
          <Ionicons name={p.src_rid ? "pencil" : "camera"} size={14} color="#34506b" />
          <Text style={styles.cardPhotoText}>{p.src_rid ? "แก้ไข" : "ถ่ายรูป"}</Text>
        </TouchableOpacity>,
      );
    if (done && canArrive(p))
      right.push(
        <TouchableOpacity
          key="undo"
          style={t2.iconBtn}
          disabled={busy}
          onPress={() =>
            Alert.alert("ยกเลิกเข้าพื้นที่", `ยกเลิกสถานะ "เรียบร้อย" ของ ${p.agency}?`, [
              { text: "ไม่", style: "cancel" },
              { text: "ยกเลิกเข้าพื้นที่", style: "destructive", onPress: () => run({ action: "arrive", plan_id: p.id, date, undo: 1 }) },
            ])
          }
        >
          <Ionicons name="arrow-undo" size={16} color="#dc2626" />
        </TouchableOpacity>,
      );
    // การ์ดย่อ: เลขคิว + ชื่อหน่วยงาน + สถานะ 1 บรรทัด · ข้อมูลทั้งหมดอยู่ในปุ่ม "รายละเอียด"
    const jumped = !!p.jump && !done;
    const statusTxt = planStatus(p).text;
    return (
      <View key={p.id} style={[t2.mini, done && t2.miniDone, jumped && t2.miniJump]}>
        <View style={t2.miniRow}>
          <View>
            <View style={[t2.miniQ, done && { backgroundColor: "#16a34a" }, jumped && { backgroundColor: "#dc2626" }]}>
              {done ? (
                <Ionicons name="checkmark" size={13} color="#fff" />
              ) : (
                <Text style={[t2.miniQText, jumped && { color: "#fff" }]}>{i + 1}</Text>
              )}
            </View>
            {jumped && (
              <View style={t2.miniFlame}>
                <Ionicons name="flame" size={10} color="#f97316" />
              </View>
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={t2.miniTitle} numberOfLines={2}>
              {p.agency || "-"}
            </Text>
            <Text
              style={[t2.miniSub, done && { color: "#047857" }, late && { color: "#b42318" }]}
              numberOfLines={1}
            >
              {statusTxt}
              {p.ptime ? ` · นัด ${p.ptime.slice(0, 5)}` : ""}
            </Text>
            {/* งานที่ลงแผนไว้วันอื่นแล้วเพิ่มเข้ามาวันนี้: บอกวันที่มา */}
            {moved(p) && (
              <Text style={[t2.miniSub, { color: "#0369a1", fontWeight: "700" }]} numberOfLines={1}>
                📅 มาจากแผนวันที่ {thDate(p.plan_date)}
              </Text>
            )}
            {jumped && (
              <Text style={[t2.miniSub, { color: "#dc2626", fontWeight: "700" }]} numberOfLines={2}>
                🔥 ลัดคิว{p.jump?.from && p.jump?.to ? ` ${p.jump.from}→${p.jump.to}` : ""}
                {p.jump?.label ? ` · ${p.jump.label}` : ""}
              </Text>
            )}
          </View>
        </View>
        <View style={t2.miniActs}>
          {/* เปิดแบบเดียวกับหน้าแผนที่ (ป๊อปอัปรายงาน หรือข้อมูลงานในแผน) */}
          <TouchableOpacity style={t2.infoBtn} onPress={() => onPlanDetail(p)} accessibilityLabel={`รายละเอียด ${p.agency}`}>
            <Ionicons name="information-circle-outline" size={14} color={PRIMARY} />
            <Text style={t2.infoBtnText}>รายละเอียด</Text>
          </TouchableOpacity>
          {jumped && manage && (
            <TouchableOpacity
              style={t2.unjumpBtn}
              disabled={busy}
              onPress={() =>
                Alert.alert("ยกเลิกลัดคิว", `ล้างป้ายลัดคิวของ "${p.agency}"? (ประวัติยังเก็บไว้)`, [
                  { text: "ไม่", style: "cancel" },
                  { text: "ยกเลิกลัดคิว", style: "destructive", onPress: () => run({ action: "plan_reset", ids: String(p.id), date }) },
                ])
              }
            >
              <Ionicons name="arrow-undo" size={12} color="#dc2626" />
              <Text style={t2.unjumpText}>ยกเลิกลัดคิว</Text>
            </TouchableOpacity>
          )}
          {right}
        </View>
      </View>
    );
  };

  const QF: [QFilter, string][] = [
    ["all", "ทั้งหมด"],
    ["pending", "ยังไม่ได้ไป"],
    ["jump", "ลัดคิว"],
    ["moved", "ย้ายมาจากวันอื่น"],
  ];
  const BF: [BFilter, string, string?][] = [
    ["future", "งานในอนาคต", "#15803d"],
    ["all", "ทั้งหมด"],
    ["normal", "ปกติ"],
    ["overdue", "เกินกำหนด", "#dc2626"],
    ["picked", "เลือกไว้วันอื่น", "#0369a1"],
  ];
  const BP: [BPeriod, string][] = [
    ["all", "ทั้งหมด"],
    ["day", "รายวัน"],
    ["week", "รายสัปดาห์"],
    ["month", "รายเดือน"],
    ["year", "รายปี"],
  ];

  return (
    <View style={{ flex: 1 }}>
      {/* ➕ เพิ่มแผนงานวันนี้ / วันอื่น */}
      <View style={t2.addBar}>
        <TouchableOpacity
          style={t2.addPlanBtn}
          onPress={openAddPlan}
        >
          <Ionicons name="add" size={18} color="#fff" />
          <Text style={t2.addPlanText}>เพิ่มแผนงาน</Text>
        </TouchableOpacity>
      </View>

      {/* 2 คอลัมน์ตามที่ออกแบบ: ซ้าย = แผนงานวันนี้ · ขวา = งานที่ยังไม่ทำ (แต่ละคอลัมน์เลื่อนเอง)
          ตัวกรอง/รีเซ็ตลัดคิว/ประวัติ ย่อเป็นไอคอนบนหัวคอลัมน์ */}
      <View
        style={t2.cols}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          colsWRef.current = w;
          leftW.setValue(leftOf(w, ratioRef.current));
          setColsW(w);
        }}
      >
        {/* ── ซ้าย: แผนงานวันนี้ (กว้างตามที่ลากเส้นแบ่ง · Animated ไม่ render ใหม่ระหว่างลาก) ── */}
        <RNAnimated.View style={[colsW ? { width: leftW, minWidth: 0 } : t2.col, dropHint === "plan" && t2.dropOn]}>
          {dropHint === "plan" && (
            <View style={t2.dropBanner} pointerEvents="none">
              <Text style={t2.dropBannerText}>ปล่อยเพื่อเพิ่มเข้าแผน</Text>
            </View>
          )}
          <View style={t2.colHead}>
            <View style={{ flex: 1 }}>
              <Text style={t2.colTitle}>{date === today ? "แผนงานวันนี้" : `แผนงานวันที่ ${thDate(date)}`}</Text>
              <Text style={t2.colSub}>
                {qCount.all} งาน · ไปแล้ว {doneAll}
              </Text>
            </View>
            <TouchableOpacity style={t2.colIcon} onPress={resetJumps} disabled={busy} accessibilityLabel="รีเซ็ตลัดคิว">
              <Ionicons name="refresh" size={15} color={PRIMARY} />
            </TouchableOpacity>
            <TouchableOpacity style={t2.colIcon} onPress={() => openHistory(7)} accessibilityLabel="ประวัติการเข้างาน">
              <Ionicons name="time-outline" size={16} color={PRIMARY} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={t2.colBody} scrollEnabled={!dragOn}>
            {groups.length === 0 && <Text style={t2.colEmpty}>ไม่มีงานในแผนของวันนี้{"\n"}กด "เพิ่ม" จากงานที่ยังไม่ทำ</Text>}
            {groups.map((g) => (
              <View key={g.who} style={{ marginBottom: 4 }}>
                {(groups.length > 1 || seesAll) && (
                  <Text style={t2.colWho} numberOfLines={1}>
                    {g.who} · {g.fin.length}/{g.pend.length + g.fin.length}
                  </Text>
                )}
                {/* คิวที่ยังไม่ได้ไป: กดค้างแล้วลาก · ลากขึ้น = ลัดคิว (ถามเหตุผล) */}
                <DragList
                  data={g.pend}
                  keyOf={(p) => String(p.id)}
                  canDrag={(p) => canManage(p) && !busy}
                  onDragActive={setDragOn}
                  onReorder={(from, to) => dragReorder(g, from, to)}
                  renderItem={(p, i) => renderQueueCard(g, p, i, false)}
                  sideDrop={{ dir: "right", onDrop: (p) => dropToBacklog(p), onHint: (on) => setDropHint(on ? "backlog" : null) }}
                />
                {g.fin.map((p, i) => renderQueueCard(g, p, g.pend.length + i, true))}
              </View>
            ))}
            {busy && <ActivityIndicator color={PRIMARY} style={{ marginTop: 10 }} />}
            {groups.length > 0 && (
              <Text style={t2.colHint}>กดค้างที่การ์ดแล้วลาก · ขึ้น/ลง = เรียงคิว (ลากขึ้น = ลัดคิว) · ลากไปทางขวา = เอาออกจากแผน</Text>
            )}
          </ScrollView>
        </RNAnimated.View>

        {/* ↔️ เส้นแบ่ง: ลากซ้าย/ขวาเพื่อปรับความกว้าง */}
        <View style={t2.resizer} {...divider.panHandlers} accessibilityLabel="ลากเพื่อปรับความกว้างคอลัมน์">
          <View style={t2.resizerLine} />
          <View style={t2.resizerGrip}>
            <View style={t2.resizerDot} />
            <View style={t2.resizerDot} />
            <View style={t2.resizerDot} />
          </View>
        </View>

        {/* ── ขวา: งานที่ยังไม่ทำ ── */}
        <View style={[t2.col, dropHint === "backlog" && t2.dropOn]}>
          {dropHint === "backlog" && (
            <View style={[t2.dropBanner, { backgroundColor: "#dc2626" }]} pointerEvents="none">
              <Text style={t2.dropBannerText}>ปล่อยเพื่อเอาออกจากแผน</Text>
            </View>
          )}
          <View style={t2.colHead}>
            <View style={{ flex: 1 }}>
              <Text style={t2.colTitle}>งานที่ยังไม่ทำ</Text>
              <Text style={t2.colSub}>
                {fmtNum(blRows.length)}
                {blRows.length !== backlog.length ? `/${fmtNum(backlog.length)}` : ""} งาน
              </Text>
            </View>
            <TouchableOpacity
              style={[t2.colIcon, (bf !== "future" || bp !== "all" || !!blQ || !!bWho || bSort !== "old") && t2.colIconOn]}
              onPress={() => setFilterOpen(true)}
              accessibilityLabel="ตัวกรองงานที่ยังไม่ทำ"
            >
              <Ionicons
                name="options-outline"
                size={16}
                color={bf !== "future" || bp !== "all" || !!blQ || !!bWho || bSort !== "old" ? "#fff" : PRIMARY}
              />
            </TouchableOpacity>
          </View>
          <Text style={[t2.colHint, { marginTop: 0, marginBottom: 2 }]}>กดค้างที่การ์ดแล้วลากไปทางซ้าย = เพิ่มเข้าแผน</Text>
          <FlatList
            data={blShown}
            scrollEnabled={!blDragOn}
            keyExtractor={(r) => String(r.id)}
            contentContainerStyle={t2.colBody}
            refreshing={blLoading}
            onRefresh={loadBacklog}
            ListEmptyComponent={!blLoading ? <Text style={t2.colEmpty}>ไม่มีงานค้าง</Text> : undefined}
            ListFooterComponent={
              blRows.length > blShow ? (
                <TouchableOpacity style={[t2.outBtn, { marginTop: 4 }]} onPress={() => setBlShow((n) => n + 60)}>
                  <Text style={t2.outBtnText}>แสดงเพิ่ม ({fmtNum(blRows.length - blShow)})</Text>
                </TouchableOpacity>
              ) : undefined
            }
            renderItem={({ item: r, index }) => {
              const kind = kindOf(r);
              const head = index === 0 || blShown[index - 1].plan_date !== r.plan_date;
              const past = r.plan_date < today;
              return (
                <View>
                  {head && (
                    <View style={[t2.colDay, past && t2.dayHeadPast]}>
                      <Text style={[t2.colDayText, past && { color: "#b42318" }]} numberOfLines={1}>
                        {thDate(r.plan_date)} · {relDay(r.plan_date)}
                      </Text>
                    </View>
                  )}
                  {/* การ์ดย่อ: ชื่อหน่วยงาน + สถานะ 1 บรรทัด · รายละเอียด / เพิ่ม · กดค้างลากไปซ้าย = เพิ่มเข้าแผน */}
                  <SideDrag
                    enabled={!busy && !r.in_day && canManage(r)}
                    dir="left"
                    onDrop={() => dropToPlan(r)}
                    onHint={(on) => setDropHint(on ? "plan" : null)}
                    onActive={setBlDragOn}
                  >
                  <View style={t2.mini}>
                    {/* เจ้าของงาน (เหมือนหน้าเว็บ) — ดูออกทันทีว่างานค้างนี้เป็นของใคร */}
                    <View style={{ marginBottom: 4 }}>
                      <OwnerTag name={r.who} me={me} />
                    </View>
                    <Text style={t2.miniTitle} numberOfLines={2}>
                      {r.agency}
                    </Text>
                    <Text
                      style={[
                        t2.miniSub,
                        kind === "overdue" && { color: "#b42318" },
                        kind === "picked" && { color: PRIMARY },
                        r.in_day && { color: "#047857" },
                      ]}
                      numberOfLines={1}
                    >
                      {r.in_day
                        ? "✓ อยู่ในแผนวันนี้แล้ว"
                        : kind === "overdue"
                          ? "⚠ เกินกำหนด"
                          : kind === "picked"
                            ? `เลือกไว้ ${thDate(r.pick_date)}`
                            : "ปกติ"}
                    </Text>
                    <View style={t2.miniActs}>
                      <TouchableOpacity style={t2.infoBtn} onPress={() => setDetail({ kind: "bl", r })} accessibilityLabel={`รายละเอียด ${r.agency}`}>
                        <Ionicons name="information-circle-outline" size={14} color={PRIMARY} />
                        <Text style={t2.infoBtnText}>รายละเอียด</Text>
                      </TouchableOpacity>
                      {canDelete(r) && (
                        <TouchableOpacity style={[t2.infoBtn, { backgroundColor: "#fee2e2" }]} disabled={busy} onPress={() => deletePlan(r)} accessibilityLabel={`ลบ ${r.agency}`}>
                          <Ionicons name="trash" size={14} color="#dc2626" />
                          <Text style={[t2.infoBtnText, { color: "#dc2626" }]}>ลบ</Text>
                        </TouchableOpacity>
                      )}
                      {!r.in_day && canManage(r) && (
                        <TouchableOpacity style={[t2.infoBtn, { backgroundColor: PRIMARY }]} disabled={busy} onPress={() => run({ action: "day_pick", plan_id: r.id, date })}>
                          <Ionicons name="add" size={14} color="#fff" />
                          <Text style={[t2.infoBtnText, { color: "#fff" }]}>เพิ่ม</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                  </SideDrag>
                </View>
              );
            }}
          />
        </View>
      </View>

      {/* ── ➕ ฟอร์มเพิ่มแผนงาน ── */}
      <Modal visible={addOpen} transparent animationType="slide" onRequestClose={() => setAddOpen(false)}>
        {/* ดันฟอร์มขึ้นเหนือแป้นพิมพ์ ไม่ให้แป้นพิมพ์บังช่องที่กำลังพิมพ์ */}
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <View style={styles.sheetOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setAddOpen(false)} />
          <View style={[styles.sheet, { maxHeight: "90%" }]}>
            <View style={[styles.sheetHead, { marginBottom: 2 }]}>
              <Text style={[styles.sheetTitle, { flex: 1 }]}>เพิ่มแผนงาน</Text>
              <TouchableOpacity onPress={() => setAddOpen(false)} hitSlop={10} accessibilityLabel="ปิด">
                <Ionicons name="close" size={24} color="#4a6178" />
              </TouchableOpacity>
            </View>
            <ScrollView ref={addScrollRef} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
              {addDays.map((day, dayIndex) => (
                <View key={day.id} style={t2.addDayCard}>
                  <View style={t2.addDayHead}>
                    <View style={{ flex: 1 }}>
                      <Text style={t2.addDayTitle}>วันที่แผนงาน (วันที่ {dayIndex + 1})</Text>
                      <DateField value={day.date} onChange={(date) => updateAddDay(day.id, { date })} />
                    </View>
                    {addDays.length > 1 && (
                      <TouchableOpacity style={t2.removeDayBtn} onPress={() => setAddDays((days) => days.filter((item) => item.id !== day.id))}>
                        <Ionicons name="trash" size={17} color="#dc2626" />
                      </TouchableOpacity>
                    )}
                  </View>
                  {seesAll && (
                    <>
                      <Text style={t2.fLabel}>ลงแผนให้</Text>
                      <PersonPicker
                        people={(data.people ?? []).filter((p) => p.name !== me).map((p) => ({ name: p.name }))}
                        value={day.forWho}
                        onChange={(forWho) => updateAddDay(day.id, { forWho })}
                        hint={day.forWho ? "ผู้ปฏิบัติงาน" : "ไม่เลือก = แผนของฉันเอง"}
                      />
                    </>
                  )}
                  {day.rows.map((row, rowIndex) => (
                    <View key={row.id} style={t2.addPlanRow}>
                      <View style={t2.addRowHead}>
                        <Text style={t2.addRowNumber}>{rowIndex + 1}</Text>
                        <Text style={t2.addRowTitle}>งานที่ {rowIndex + 1}</Text>
                        {day.rows.length > 1 && (
                          <TouchableOpacity onPress={() => removeAddRow(day.id, row.id)} hitSlop={8}>
                            <Ionicons name="close" size={18} color="#dc2626" />
                          </TouchableOpacity>
                        )}
                      </View>
                      <Text style={t2.fLabel}>หน่วยงาน / ลูกค้า *</Text>
                      <TextInput style={t2.fInput} placeholder="ระบุชื่อลูกค้า..." placeholderTextColor="#8796a5" value={row.contact} onFocus={revealInput} onChangeText={(contact) => updateAddRow(day.id, row.id, { contact })} />
                      <Text style={t2.fLabel}>สถานที่ *</Text>
                      {/* 📍 ปักหมุดด้วย Google Maps → ชื่อสถานที่/ที่อยู่จากหมุดเป็น "สถานที่" ของงาน */}
                      <TouchableOpacity
                        style={[t2.pinBtn, row.pin && t2.pinBtnOn]}
                        onPress={() => {
                          Keyboard.dismiss();
                          setPinFor({ dayId: day.id, rowId: row.id, initial: row.pin ?? null });
                        }}
                      >
                        <Ionicons name={row.pin ? "location" : "location-outline"} size={20} color={row.pin ? "#dc2626" : PRIMARY} />
                        <View style={{ flex: 1 }}>
                          <Text style={[t2.pinBtnText, row.pin && { color: "#0b2540" }]} numberOfLines={2}>
                            {row.pin ? row.place || "ปักหมุดแล้ว" : "ปักหมุดบนแผนที่"}
                          </Text>
                          {row.pin && <Text style={t2.pinCoord}>{fmtLatLng(row.pin)} · แตะเพื่อย้ายหมุด</Text>}
                        </View>
                        {row.pin ? (
                          <TouchableOpacity onPress={() => updateAddRow(day.id, row.id, { pin: null, place: "" })} hitSlop={8} accessibilityLabel="ลบหมุด">
                            <Ionicons name="close-circle" size={20} color="#94a3b8" />
                          </TouchableOpacity>
                        ) : (
                          <Ionicons name="chevron-forward" size={18} color={PRIMARY} />
                        )}
                      </TouchableOpacity>
                      <Text style={t2.fLabel}>รายละเอียดงาน</Text>
                      <TextInput style={[t2.fInput, { minHeight: 60, textAlignVertical: "top" }]} placeholder="รายละเอียด..." placeholderTextColor="#8796a5" multiline value={row.detail} onFocus={revealInput} onChangeText={(detail) => updateAddRow(day.id, row.id, { detail })} />
                      <Text style={t2.fLabel}>เวลาไป</Text>
                      {/* พิมพ์เวลาเอง: พิมพ์ตัวเลข 4 หลัก ระบบใส่ ":" ให้ เช่น 0930 → 09:30 */}
                      <TextInput
                        style={t2.fInput}
                        placeholder="เช่น 09:30"
                        placeholderTextColor="#8796a5"
                        keyboardType="number-pad"
                        maxLength={5}
                        value={row.time}
                        onFocus={revealInput}
                        onChangeText={(t) => updateAddRow(day.id, row.id, { time: typeTime(t) })}
                      />
                    </View>
                  ))}
                  <TouchableOpacity style={[t2.outBtn, t2.addNextBtn, { marginTop: 10 }]} onPress={() => addRowToDay(day.id)}>
                    <Ionicons name="add" size={17} color={PRIMARY} />
                    <Text style={t2.outBtnText}>เพิ่มแผนงานในวันนี้</Text>
                  </TouchableOpacity>
                </View>
              ))}
              <TouchableOpacity style={[t2.outBtn, t2.addNextBtn, { marginTop: 10 }]} onPress={() => setAddDays((days) => [...days, newAddDay("", "")])}>
                <Ionicons name="calendar" size={17} color={PRIMARY} />
                <Text style={t2.outBtnText}>เพิ่มแผนงานวันอื่น</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[t2.solidBtn, { marginTop: 12, marginBottom: 4 }]} onPress={saveAdd} disabled={addBusy}>
                {addBusy ? <ActivityIndicator size="small" color="#fff" /> : <Text style={t2.solidBtnText}>บันทึกข้อมูล</Text>}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
        </KeyboardAvoidingView>
        {/* อยู่ใน Modal เพิ่มแผนงาน (iOS เปิด Modal ซ้อนได้เมื่ออยู่ในต้นไม้เดียวกัน) */}
        <PinPickerModal
          visible={!!pinFor}
          userId={userId}
          initial={pinFor?.initial}
          onClose={() => setPinFor(null)}
          onPick={({ lat, lng, address }) => {
            if (!pinFor) return;
            // สถานที่ของงาน = ชื่อสถานที่/ที่อยู่จากหมุด (หาไม่ได้ = พิกัด)
            updateAddRow(pinFor.dayId, pinFor.rowId, { pin: { lat, lng }, place: address || fmtLatLng({ lat, lng }) });
            setPinFor(null);
          }}
        />
      </Modal>

      {/* ── 📋 รายละเอียดงานที่ยังไม่ทำ — หน้าตาเดียวกับป๊อปอัปรายละเอียดแผนงาน (หัวชื่องาน + ชิป + การ์ดตาราง + แผนที่) ── */}
      <Modal visible={detail?.kind === "bl"} transparent animationType="slide" onRequestClose={() => setDetail(null)}>
        <View style={pv.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setDetail(null)} />
          <View style={pv.sheet}>
            {detail?.kind === "bl" &&
              (() => {
                const r = detail.r;
                const kind = kindOf(r);
                const stText = r.in_day ? "อยู่ในแผนวันนี้แล้ว" : kind === "overdue" ? "เกินกำหนด" : kind === "picked" ? "เลือกไว้วันอื่น" : "ยังไม่ได้ทำ";
                const chip =
                  r.in_day
                    ? { bg: "#dbeafe", fg: PRIMARY, icon: "calendar" as const }
                    : kind === "overdue"
                      ? { bg: "#fee2e2", fg: "#b91c1c", icon: "alert-circle" as const }
                      : kind === "picked"
                        ? { bg: "#ede9fe", fg: "#6d28d9", icon: "swap-horizontal" as const }
                        : { bg: "#f1f5f9", fg: "#475569", icon: "time-outline" as const };
                const pin = r.lat != null && r.lng != null ? { lat: Number(r.lat), lng: Number(r.lng) } : null;
                const placeIsCoords = /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(r.place || "");
                const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
                  <View style={pv.row}>
                    <Text style={pv.rowLabel}>{label}</Text>
                    <View style={{ flex: 1 }}>{children}</View>
                  </View>
                );
                return (
                  <>
                    <View style={pv.headRow}>
                      <Text style={pv.title} numberOfLines={2}>
                        {r.agency || "ไม่ระบุ"}
                      </Text>
                      <TouchableOpacity onPress={() => setDetail(null)} hitSlop={12} style={pv.closeBtn} accessibilityLabel="ปิด">
                        <Ionicons name="close" size={22} color="#334155" />
                      </TouchableOpacity>
                    </View>
                    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator>
                      <View style={pv.chipRow}>
                        <View style={[pv.chip, { backgroundColor: chip.bg }]}>
                          <Ionicons name={chip.icon} size={13} color={chip.fg} />
                          <Text style={[pv.chipText, { color: chip.fg }]}>{stText}</Text>
                        </View>
                        {!!r.ptime && (
                          <View style={[pv.chip, { backgroundColor: "#dbeafe" }]}>
                            <Ionicons name="alarm-outline" size={13} color={PRIMARY} />
                            <Text style={[pv.chipText, { color: PRIMARY }]}>นัด {r.ptime} น.</Text>
                          </View>
                        )}
                        <Text style={pv.subText}>
                          แผนวันที่ {thDate(r.plan_date)} · {relDay(r.plan_date)}
                        </Text>
                      </View>

                      <View style={pv.card}>
                        <View style={pv.cardHead}>
                          <Ionicons name="clipboard-outline" size={16} color={PRIMARY} />
                          <Text style={pv.cardTitle}>รายละเอียดงานที่ยังไม่ทำ</Text>
                        </View>
                        <Row label="ผู้ปฏิบัติงาน">
                          <Text style={pv.val}>{r.who || "-"}</Text>
                        </Row>
                        <Row label="ผู้ลงแผน">
                          <Text style={pv.val}>{r.by || "-"}</Text>
                        </Row>
                        <Row label="สถานที่">
                          <Text style={pv.val}>{r.place && !placeIsCoords ? r.place : pin ? "ตามหมุดบนแผนที่ด้านล่าง" : "-"}</Text>
                        </Row>
                        <Row label="เวลานัด">
                          <Text style={pv.val}>{r.ptime ? `${r.ptime} น.` : "ไม่ระบุ"}</Text>
                        </Row>
                        <Row label="เลือกไว้ทำวันที่">
                          <Text style={pv.val}>{r.pick_date ? thDate(r.pick_date) : "-"}</Text>
                        </Row>
                        <Row label="รายละเอียดงาน">
                          <Text style={pv.val}>{r.detail_full || r.detail || "-"}</Text>
                        </Row>
                        <Row label="พิกัด">
                          {pin ? (
                            <TouchableOpacity onPress={() => openInGoogleMaps(pin)}>
                              <Text style={pv.val}>
                                {fmtLatLng(pin)} <Text style={pv.link}>เปิดใน Google Maps</Text>
                              </Text>
                            </TouchableOpacity>
                          ) : (
                            <Text style={pv.val}>ยังไม่ได้ปักหมุด</Text>
                          )}
                        </Row>
                        {pin && (
                          <TouchableOpacity activeOpacity={0.85} onPress={() => openInGoogleMaps(pin)}>
                            <View pointerEvents="none" style={pv.map}>
                              <MapView
                                style={StyleSheet.absoluteFill}
                                provider={Platform.OS === "android" ? PROVIDER_GOOGLE : undefined}
                                initialRegion={{ latitude: pin.lat, longitude: pin.lng, latitudeDelta: 0.01, longitudeDelta: 0.01 }}
                                scrollEnabled={false}
                                zoomEnabled={false}
                                rotateEnabled={false}
                                pitchEnabled={false}
                              >
                                <Marker coordinate={{ latitude: pin.lat, longitude: pin.lng }} />
                              </MapView>
                            </View>
                          </TouchableOpacity>
                        )}
                      </View>

                      {!r.in_day && canManage(r) && (
                        <TouchableOpacity
                          style={[t2.solidBtn, { marginTop: 4, flexDirection: "row", justifyContent: "center", gap: 6 }]}
                          disabled={busy}
                          onPress={() => {
                            setDetail(null);
                            run({ action: "day_pick", plan_id: r.id, date });
                          }}
                        >
                          <Ionicons name="add" size={16} color="#fff" />
                          <Text style={t2.solidBtnText}>เพิ่มเข้าแผน{data.today ? "วันนี้" : ` ${thDate(date)}`}</Text>
                        </TouchableOpacity>
                      )}
                    </ScrollView>
                  </>
                );
              })()}
          </View>
        </View>
      </Modal>

      {/* ── 🔍 รายละเอียดเต็มของงานในแผนวันนี้ (กดปุ่ม "รายละเอียด" ในการ์ดย่อ) ── */}
      <Modal visible={detail?.kind === "plan"} transparent animationType="slide" onRequestClose={() => setDetail(null)}>
        <View style={styles.sheetOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setDetail(null)} />
          <View style={[styles.sheet, { maxHeight: "85%" }]}>
            <View style={[styles.sheetHead, { marginBottom: 8 }]}>
              <Text style={[styles.sheetTitle, { flex: 1 }]}>
                {detail?.kind === "plan" ? "รายละเอียดงานในแผนวันนี้" : "รายละเอียดงานที่ยังไม่ทำ"}
              </Text>
              <TouchableOpacity onPress={() => setDetail(null)} hitSlop={10} accessibilityLabel="ปิด">
                <Ionicons name="close" size={24} color="#4a6178" />
              </TouchableOpacity>
            </View>
            <ScrollView>
              {detail?.kind === "plan" &&
                (() => {
                  const p = detail.p;
                  const done = isDone(p);
                  const entered = !done && isEntered(p);
                  const late = !done && !entered && !!p.ptime && !!data.today && p.ptime.slice(0, 5) < nowHm;
                  const rows: [string, string][] = [
                    ["ผู้ปฏิบัติ", p.who],
                    ["คนลงแผน", p.by],
                    ["วันที่ลงแผน", `${thDate(p.plan_date)}${moved(p) ? ` (ย้ายมาทำ ${thDate(date)})` : ""}`],
                    ["เวลานัด", p.ptime ? `${p.ptime.slice(0, 5)} น.` : "—"],
                    ["สถานที่", p.place || "—"],
                    ["รายละเอียดงาน", (p as any).detail_full || p.detail || "—"],
                    ["สถานะในแผน", p.status || "—"],
                    ["รายงานประจำวัน", p.src_rid > 0 ? "บันทึกแล้ว" : "ยังไม่มี"],
                  ];
                  return (
                    <>
                      <PlanCard
                        q={detail.i + 1}
                        agency={p.agency}
                        sub={p.detail || "--"}
                        place={p.place}
                        ptime={p.ptime}
                        late={late}
                        status={planStatus(p)}
                        fromPlan={moved(p) ? p.plan_date : ""}
                        hasReport={p.src_rid > 0}
                        result={p.result}
                        jump={p.jump as any}
                        missing={p.missing}
                      />
                      {rows.map(([k, v]) => (
                        <View key={k} style={t2.detRow}>
                          <Text style={t2.detLabel}>{k}</Text>
                          <Text style={t2.detVal}>{v}</Text>
                        </View>
                      ))}
                      {/* 🗺️ แผนที่จุดนัด (มีหมุด) · แตะ = เปิด Google Maps */}
                      {p.lat != null && p.lng != null && (
                        <TouchableOpacity
                          activeOpacity={0.85}
                          onPress={() => openInGoogleMaps({ lat: Number(p.lat), lng: Number(p.lng) })}
                        >
                          <View pointerEvents="none" style={styles.planMap}>
                            <MapView
                              style={StyleSheet.absoluteFill}
                              provider={Platform.OS === "android" ? PROVIDER_GOOGLE : undefined}
                              initialRegion={{ latitude: Number(p.lat), longitude: Number(p.lng), latitudeDelta: 0.01, longitudeDelta: 0.01 }}
                              scrollEnabled={false}
                              zoomEnabled={false}
                              rotateEnabled={false}
                              pitchEnabled={false}
                            >
                              <Marker coordinate={{ latitude: Number(p.lat), longitude: Number(p.lng) }} />
                            </MapView>
                          </View>
                          <Text style={{ fontSize: 12, color: PRIMARY, marginTop: 4, textDecorationLine: "underline" }}>
                            {fmtLatLng({ lat: Number(p.lat), lng: Number(p.lng) })} · เปิดใน Google Maps
                          </Text>
                        </TouchableOpacity>
                      )}
                      {!done && canArrive(p) && data.today && (
                        <TouchableOpacity
                          style={[t2.solidBtn, { marginTop: 14, flexDirection: "row", justifyContent: "center", gap: 6 }]}
                          onPress={() => {
                            setDetail(null);
                            p.src_rid ? onEditReport(p) : onPhoto(p.id);
                          }}
                        >
                          <Ionicons name={p.src_rid ? "pencil" : "camera"} size={16} color="#fff" />
                          <Text style={t2.solidBtnText}>{p.src_rid ? "แก้ไขรายงาน / รูปถ่าย" : "ถ่ายรูป / กรอกรายงาน"}</Text>
                        </TouchableOpacity>
                      )}
                    </>
                  );
                })()}
              {detail?.kind === "bl" &&
                (() => {
                  const r = detail.r;
                  const kind = kindOf(r);
                  const rows: [string, string][] = [
                    ["หน่วยงาน", r.agency],
                    ["รายละเอียดงาน", r.detail || "—"],
                    ["ผู้ปฏิบัติ", r.who],
                    ["คนลงแผน", r.by],
                    ["วันที่ลงแผน", `${thDate(r.plan_date)} · ${relDay(r.plan_date)}`],
                    ["เลือกไว้ทำวันที่", r.pick_date ? thDate(r.pick_date) : "—"],
                    ["สถานะ", r.in_day ? "อยู่ในแผนวันนี้แล้ว" : kind === "overdue" ? "เกินกำหนด" : kind === "picked" ? "เลือกไว้วันอื่น" : "ปกติ"],
                  ];
                  return (
                    <>
                      {rows.map(([k, v]) => (
                        <View key={k} style={t2.detRow}>
                          <Text style={t2.detLabel}>{k}</Text>
                          <Text style={t2.detVal}>{v}</Text>
                        </View>
                      ))}
                      {!r.in_day && canManage(r) && (
                        <TouchableOpacity
                          style={[t2.solidBtn, { marginTop: 14, flexDirection: "row", justifyContent: "center", gap: 6 }]}
                          disabled={busy}
                          onPress={() => {
                            setDetail(null);
                            run({ action: "day_pick", plan_id: r.id, date });
                          }}
                        >
                          <Ionicons name="add" size={16} color="#fff" />
                          <Text style={t2.solidBtnText}>เพิ่มเข้าแผน{data.today ? "วันนี้" : ` ${thDate(date)}`}</Text>
                        </TouchableOpacity>
                      )}
                    </>
                  );
                })()}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ── ตัวกรองงานที่ยังไม่ได้ทำ ── */}
      <Modal visible={filterOpen} transparent animationType="fade" onRequestClose={() => setFilterOpen(false)}>
        <View style={styles.sheetOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setFilterOpen(false)} />
          <View style={styles.sheet}>
            <Text style={[styles.sheetTitle, { marginBottom: 10 }]}>ตัวกรองงานที่ยังไม่ทำ</Text>
            <View style={[styles.searchBox, { flex: 0 }]}>
              <Ionicons name="search" size={16} color="#8796a5" />
              <TextInput
                style={{ flex: 1, paddingVertical: 9, fontSize: 14, color: "#0b2540" }}
                placeholder="ค้นหาหน่วยงาน รายละเอียด หรือพนักงาน"
                placeholderTextColor="#8796a5"
                value={blQ}
                onChangeText={(t) => {
                  setBlQ(t);
                  setBlShow(60);
                }}
              />
            </View>
            <View style={t2.stageWrap}>
              {BF.map(([k, label, c]) => (
                <TouchableOpacity key={k} style={[t2.stage, bf === k && t2.stageOn]} onPress={() => setBf(k)}>
                  <Text style={[t2.stageText, !!c && bf !== k && { color: c }, bf === k && { color: "#fff" }]}>
                    {label} <Text style={{ fontWeight: "800" }}>{fmtNum(bCount[k])}</Text>
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={[styles.sheetSub, { marginTop: 12, marginBottom: 6 }]}>ช่วงวันที่ลงแผน</Text>
            <View style={styles.segRow}>
              {BP.map(([k, label]) => (
                <TouchableOpacity key={k} style={[styles.seg, bp === k && styles.segOn]} onPress={() => setBp(k)}>
                  <Text style={[styles.segText, { fontSize: 11 }, bp === k && { color: "#fff" }]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {seesAll && blWhoList.length > 0 && (
              <>
                <Text style={[styles.sheetSub, { marginTop: 12, marginBottom: 6 }]}>พนักงาน</Text>
                <PersonPicker people={blWhoList.map((w) => ({ name: w, count: backlog.filter((r) => r.who === w).length }))} value={bWho} onChange={setBWho} hint="กรองงานตามพนักงาน" />
              </>
            )}
            <Text style={[styles.sheetSub, { marginTop: 12, marginBottom: 6 }]}>เรียงตามวันที่ลงแผน</Text>
            <View style={styles.segRow}>
              {(
                [
                  ["new", "ใหม่ → เก่า"],
                  ["old", "เก่า → ใหม่"],
                ] as const
              ).map(([k, label]) => (
                <TouchableOpacity key={k} style={[styles.seg, bSort === k && styles.segOn]} onPress={() => setBSort(k)}>
                  <Text style={[styles.segText, bSort === k && { color: "#fff" }]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
              <TouchableOpacity
                style={[t2.outBtn, { flex: 1 }]}
                onPress={() => {
                  setBWho("");
                  setBSort("new");
                  setBf("all");
                  setBp("all");
                  setBlQ("");
                }}
              >
                <Text style={t2.outBtnText}>ล้างตัวกรอง</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[t2.solidBtn, { flex: 1 }]} onPress={() => setFilterOpen(false)}>
                <Text style={t2.solidBtnText}>ตกลง</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── เหตุผลลัดคิว ── */}
      <Modal visible={!!jump} transparent animationType="fade" onRequestClose={() => setJump(null)}>
        <View style={styles.sheetOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setJump(null)} />
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>🔥 ลัดคิว: {jump?.plan.agency}</Text>
            <Text style={[styles.sheetSub, { marginBottom: 10 }]}>
              จากคิวที่ {jump?.from} ขึ้นเป็นคิวที่ {jump?.to} · เลือกเหตุผล (หัวหน้าเห็น) · ยกเลิก = คิวเดิม
            </Text>
            {Object.entries(jumpReasons).map(([k, label]) => (
              <TouchableOpacity key={k} style={styles.reasonRow} onPress={() => setReason(k)}>
                <Ionicons name={reason === k ? "radio-button-on" : "radio-button-off"} size={20} color={reason === k ? PRIMARY : "#8796a5"} />
                <Text style={styles.reasonText}>{label}</Text>
              </TouchableOpacity>
            ))}
            {reason === "other" && (
              <TextInput
                style={styles.reasonInput}
                placeholder="พิมพ์เหตุผล..."
                placeholderTextColor="#8796a5"
                value={note}
                onChangeText={setNote}
                maxLength={255}
              />
            )}
            <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
              <TouchableOpacity style={[t2.outBtn, { flex: 1 }]} onPress={() => setJump(null)}>
                <Text style={t2.outBtnText}>ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[t2.solidBtn, { flex: 1 }]} onPress={confirmJump} disabled={busy}>
                {busy ? <ActivityIndicator size="small" color="#fff" /> : <Text style={t2.solidBtnText}>ยืนยันลัดคิว</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── ประวัติการเข้างาน ── */}
      <Modal visible={!!hist} animationType="slide" onRequestClose={() => setHist(null)}>
        {/* SafeAreaView ใน <Modal> วัดระยะได้ 0 บางเครื่อง (iPhone รอยบาก / Android edge-to-edge) → pad เองจากระยะจริง */}
        <SafeAreaView style={{ flex: 1, backgroundColor: "#eef1f4", paddingTop: insets.top, paddingBottom: insets.bottom }} edges={[]}>
          <View style={[styles.sheetHead, { padding: 14, backgroundColor: "#fff", marginBottom: 0 }]}>
            <Text style={[styles.sheetTitle, { flex: 1 }]}>🕘 ประวัติการเข้างาน{seesAll && focus ? ` · ${focus}` : ""}</Text>
            <TouchableOpacity onPress={() => setHist(null)} hitSlop={10}>
              <Ionicons name="close" size={24} color="#4a6178" />
            </TouchableOpacity>
          </View>
          <View style={[styles.segRow, { margin: 12 }]}>
            {[7, 30, 90].map((n) => (
              <TouchableOpacity key={n} style={[styles.seg, hist?.days === n && styles.segOn]} onPress={() => openHistory(n)}>
                <Text style={[styles.segText, hist?.days === n && { color: "#fff" }]}>{n} วัน</Text>
              </TouchableOpacity>
            ))}
          </View>
          {hist?.loading ? (
            <ActivityIndicator color={PRIMARY} style={{ marginTop: 20 }} />
          ) : (
            <FlatList
              data={hist?.rows ?? []}
              keyExtractor={(r) => `${r.k}-${r.id}`}
              contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 40 }}
              ListEmptyComponent={<Text style={styles.empty}>ไม่มีประวัติในช่วงนี้</Text>}
              renderItem={({ item: r }) => (
                <TouchableOpacity
                  style={styles.visitRow}
                  onPress={() => {
                    setHist(null);
                    onOpenDay(r.k === "done" ? r.plan_date || r.at.slice(0, 10) : r.at.slice(0, 10), r.who);
                  }}
                >
                  <Ionicons name={r.k === "rep" ? "location" : "checkmark-circle"} size={18} color={r.k === "rep" ? PRIMARY : "#16a34a"} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.visitCus} numberOfLines={1}>
                      {r.title}
                    </Text>
                    <Text style={styles.visitSub} numberOfLines={1}>
                      {r.k === "rep" ? "เช็คอิน" : "งานในแผนเรียบร้อย"}
                      {r.sub ? ` · ${r.sub}` : ""}
                      {r.photos ? ` · 📷${r.photos}` : ""}
                    </Text>
                    <Text style={styles.visitSub}>
                      {thDate(r.at.slice(0, 10))} {r.at.slice(11, 16)}
                      {seesAll ? ` · ${r.who}` : ""}
                    </Text>
                  </View>
                </TouchableOpacity>
              )}
            />
          )}
        </SafeAreaView>
      </Modal>
    </View>
  );
}

// 📋 ป๊อปอัปรายละเอียดแผนงาน — สไตล์ชุดเดียวกับ components/ReportViewer.tsx
const pv = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(15,23,42,0.45)", justifyContent: "flex-end" },
  sheet: { backgroundColor: "#f1f5f9", borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, height: "85%" },
  headRow: { flexDirection: "row", alignItems: "center", marginBottom: 8 },
  title: { flex: 1, fontSize: 19, fontWeight: "800", color: "#0b2540", marginRight: 8 },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: "#e2e8f0", alignItems: "center", justifyContent: "center" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginBottom: 12 },
  chip: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  chipText: { fontSize: 12, fontWeight: "700" },
  subText: { fontSize: 12, color: "#64748b" },
  card: { backgroundColor: "#fff", borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: "#e2e8f0" },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 10, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: "#e2e8f0" },
  cardTitle: { fontSize: 15, fontWeight: "800", color: PRIMARY },
  row: { flexDirection: "row", gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: "#f1f5f9" },
  rowLabel: { width: 110, fontSize: 13, color: "#475569" },
  val: { fontSize: 13, color: "#0b2540", fontWeight: "600" },
  link: { color: PRIMARY, textDecorationLine: "underline", fontWeight: "600" },
  map: { height: 170, borderRadius: 12, marginTop: 10, overflow: "hidden", backgroundColor: "#e3e9f0" },
});

const t2 = StyleSheet.create({
  // 📍 ปุ่มปักหมุดสถานที่ (ฟอร์มเพิ่มแผนงาน)
  pinBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: "#bfd3f5",
    borderStyle: "dashed",
    borderRadius: 12,
    backgroundColor: "#f3f7fe",
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  pinBtnOn: { borderStyle: "solid", borderColor: "#fecaca", backgroundColor: "#fff7f7" },
  pinBtnText: { fontSize: 14, fontWeight: "700", color: PRIMARY },
  pinCoord: { fontSize: 12, color: "#475569", marginTop: 1 },
  // จัดการแผนงาน 2 คอลัมน์ (แผนงานวันนี้ | งานที่ยังไม่ทำ)
  cols: { flex: 1, flexDirection: "row", backgroundColor: "#eef1f4" },
  col: { flex: 1, minWidth: 0 },
  colDivider: { width: 1, backgroundColor: "#d6e2ee" },
  // เส้นแบ่งที่ลากได้ (แถบกว้างให้นิ้วจับง่าย · เส้นบาง + ด้ามจับตรงกลาง)
  resizer: { width: 16, alignItems: "center", justifyContent: "center", marginHorizontal: -6, zIndex: 5 },
  resizerLine: { position: "absolute", top: 0, bottom: 0, width: 2, backgroundColor: "#d6e2ee" },
  resizerGrip: {
    width: 14,
    height: 44,
    borderRadius: 7,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#bcd3f5",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    elevation: 2,
    shadowColor: "#0b2540",
    shadowOpacity: 0.12,
    shadowRadius: 3,
  },
  resizerDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: PRIMARY },
  // การ์ดย่อ: เลขคิว + ชื่อ + สถานะ 1 บรรทัด · ปุ่มรายละเอียด/การทำงานด้านล่าง
  mini: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#e3e9f0", borderRadius: 12, padding: 8, marginBottom: 6 },
  miniDone: { backgroundColor: "#f1f8f4", borderColor: "#cdebd9" },
  miniJump: { backgroundColor: "#fef2f2", borderColor: "#ef4444", borderWidth: 1.5 },
  miniRow: { flexDirection: "row", alignItems: "flex-start", gap: 7 },
  miniQ: { width: 24, height: 24, borderRadius: 8, backgroundColor: "#eef3f8", alignItems: "center", justifyContent: "center" },
  miniQText: { fontSize: 11.5, fontWeight: "700", color: "#34506b" },
  // 🔥 ลัดคิว = สีแดง (แบบเว็บ): ไอคอนไฟบนเลขคิว · ปุ่มยกเลิกลัดคิว
  miniFlame: {
    position: "absolute",
    top: -5,
    right: -5,
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  unjumpBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 9,
    height: 28,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#fca5a5",
    backgroundColor: "#fff",
  },
  unjumpText: { fontSize: 11.5, fontWeight: "700", color: "#dc2626" },
  // ➕ เพิ่มแผนงาน
  addBar: {
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#e3e9f0",
  },
  addPlanBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 40,
    borderRadius: 12,
    backgroundColor: PRIMARY,
    shadowColor: PRIMARY,
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  addPlanText: { color: "#fff", fontSize: 14, fontWeight: "700" },
  addNextBtn: { flexDirection: "row", justifyContent: "center", gap: 6 },
  addDayCard: { backgroundColor: "#eef2ff", borderWidth: 1, borderColor: "#c7d2fe", borderRadius: 14, padding: 10, marginTop: 10 },
  addDayHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  addDayTitle: { fontSize: 14, fontWeight: "800", color: "#2563eb", marginBottom: 5 },
  removeDayBtn: { width: 34, height: 34, borderRadius: 10, borderWidth: 1, borderColor: "#fecaca", backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  addPlanRow: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#d6e2ee", borderRadius: 12, padding: 10, marginTop: 10 },
  addRowHead: { flexDirection: "row", alignItems: "center", gap: 7 },
  addRowNumber: { width: 22, height: 22, borderRadius: 11, textAlign: "center", textAlignVertical: "center", backgroundColor: "#dbe4ff", color: "#4338ca", fontSize: 12, fontWeight: "800", overflow: "hidden" },
  addRowTitle: { flex: 1, fontSize: 13, fontWeight: "800", color: "#0b2540" },
  fLabel: { fontSize: 12.5, fontWeight: "700", color: "#34506b", marginTop: 12, marginBottom: 5 },
  fInput: {
    borderWidth: 1,
    borderColor: "#d6e2ee",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#0b2540",
    backgroundColor: "#fff",
  },
  miniTitle: { fontSize: 13, fontWeight: "700", color: "#0b2540" },
  miniSub: { fontSize: 11, color: "#4a6178", marginTop: 1 },
  miniActs: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 5, marginTop: 6, justifyContent: "flex-end" },
  infoBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 9,
    height: 28,
    borderRadius: 999,
    backgroundColor: "#eef4fc",
  },
  infoBtnText: { fontSize: 11.5, fontWeight: "700", color: PRIMARY },
  detRow: { flexDirection: "row", gap: 8, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: "#eef2f6" },
  detLabel: { width: 96, fontSize: 12, color: "#4a6178" },
  detVal: { flex: 1, fontSize: 13, color: "#0b2540", fontWeight: "600" },
  colHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 8,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#e3e9f0",
  },
  colTitle: { fontSize: 13.5, fontWeight: "700", color: "#0b2540" },
  colSub: { fontSize: 11, color: "#4a6178" },
  colIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "#d6e2ee",
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  colIconOn: { backgroundColor: PRIMARY, borderColor: PRIMARY },
  colBody: { padding: 6, paddingBottom: 40 },
  colEmpty: { textAlign: "center", color: "#8796a5", fontSize: 12, marginTop: 20 },
  colWho: { fontSize: 11.5, fontWeight: "700", color: "#34506b", marginTop: 4, marginBottom: 4, paddingHorizontal: 2 },
  colHint: { fontSize: 10.5, color: "#8796a5", textAlign: "center", marginTop: 6 },
  // ↔️ คอลัมน์ปลายทางระหว่างลากการ์ดข้ามคอลัมน์
  dropOn: { borderWidth: 2, borderStyle: "dashed", borderColor: "#16a34a", backgroundColor: "#f0fdf4" },
  dropBanner: { position: "absolute", top: 8, left: 8, right: 8, zIndex: 20, paddingVertical: 6, borderRadius: 10, backgroundColor: "#16a34a", alignItems: "center" },
  dropBannerText: { color: "#fff", fontSize: 12, fontWeight: "800" },
  colDay: { backgroundColor: "#e6f1fb", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5, marginTop: 4, marginBottom: 6 },
  colDayText: { fontSize: 11.5, fontWeight: "700", color: "#0b2540" },
  blCardC: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#e3e9f0", borderRadius: 14, padding: 9, marginBottom: 6 },
  addBtnC: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    marginTop: 7,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#bcd3f5",
    backgroundColor: "#fff",
  },
  tabsTrack: { flexDirection: "row", gap: 4, backgroundColor: "#e3e9f0", borderRadius: 14, padding: 4 },
  tab: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  tabOn: { backgroundColor: PRIMARY },
  tabText: { fontSize: 12, fontWeight: "700", color: "#34506b" },
  orderRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, paddingHorizontal: 6, borderRadius: 8 },
  orderText: { flex: 1, fontSize: 14, color: "#0b2540" },
  orderBtn: { width: 34, height: 30, borderRadius: 8, borderWidth: 1, borderColor: "#e3e9f0", alignItems: "center", justifyContent: "center" },
  outBtn: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: "#d6e2ee", alignItems: "center", backgroundColor: "#fff" },
  outBtnText: { fontSize: 13, fontWeight: "700", color: "#34506b" },
  outBtnSm: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10, borderWidth: 1, borderColor: "#d6e2ee", backgroundColor: "#fff" },
  outBtnSmText: { fontSize: 12, fontWeight: "700", color: "#34506b" },
  solidBtn: { paddingVertical: 10, borderRadius: 10, alignItems: "center", backgroundColor: PRIMARY },
  solidBtnText: { fontSize: 13, fontWeight: "800", color: "#fff" },
  headCard: { backgroundColor: "#fff", borderRadius: 16, borderWidth: 1, borderColor: "#e3e9f0", padding: 12, marginBottom: 10 },
  pill: { fontSize: 12, color: "#4a6178", borderWidth: 1, borderColor: "#e3e9f0", backgroundColor: "#eef1f4", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 },
  pillStrong: { fontWeight: "800", color: "#0b2540", fontSize: 14 },
  kpiWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 },
  kpi: { flexGrow: 1, flexBasis: "46%", backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: "#e3e9f0", padding: 12 },
  kpiLabel: { fontSize: 12, fontWeight: "700", color: "#34506b" },
  kpiVal: { fontSize: 22, fontWeight: "800", color: "#0b2540", marginTop: 2 },
  kpiSub: { fontSize: 11, color: "#4a6178" },
  table: { flexDirection: "row", backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: "#e3e9f0", overflow: "hidden" },
  th: { justifyContent: "center", paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: "#e3e9f0", backgroundColor: "#eef1f4" },
  thText: { fontSize: 11, fontWeight: "800", color: "#4a6178", textAlign: "center" },
  td: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: "#eef2f6" },
  cellText: { fontSize: 13, color: "#0b2540" },
  nameText: { flex: 1, fontSize: 12, fontWeight: "700", color: "#0b2540" },
  av: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  avText: { color: "#fff", fontSize: 9, fontWeight: "800" },
  badge: { minWidth: 24, textAlign: "center", fontSize: 11, fontWeight: "800", paddingHorizontal: 6, paddingVertical: 3, borderRadius: 12, overflow: "hidden" },
  badgeDash: { borderWidth: 1, borderStyle: "dashed", borderColor: "#2563eb", color: "#1d5fd6" },
  mapBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: "#d6e2ee", backgroundColor: "#fff" },
  mapBtnText: { fontSize: 12, fontWeight: "700", color: "#34506b" },
  note: { fontSize: 11, color: "#4a6178", marginTop: 10, lineHeight: 17 },
  stageWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
  stage: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: "#e3e9f0", backgroundColor: "#fff" },
  stageOn: { backgroundColor: PRIMARY, borderColor: PRIMARY },
  stageDot: { width: 8, height: 8, borderRadius: 4 },
  stageText: { fontSize: 12, fontWeight: "600", color: "#34506b" },
  select: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: "#d6e2ee", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, backgroundColor: "#fff" },
  selectText: { flex: 1, fontSize: 13, color: "#0b2540" },
  staleBtn: { marginTop: 8, alignItems: "center", paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: "#fde68a", backgroundColor: "#fffbeb" },
  staleOn: { backgroundColor: "#d97706", borderColor: "#d97706" },
  staleText: { fontSize: 13, fontWeight: "800", color: "#92400e" },
  cusCard: { backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: "#e3e9f0", padding: 12, marginBottom: 8 },
  cusName: { fontSize: 15, fontWeight: "800", color: "#0b2540" },
  statusPill: { color: "#fff", fontSize: 11, fontWeight: "800", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, overflow: "hidden", maxWidth: 150 },
  cusGrid: { flexDirection: "row", flexWrap: "wrap", marginTop: 8, borderTopWidth: 1, borderTopColor: "#eef2f6", paddingTop: 8 },
  cusCell: { width: "50%", paddingVertical: 3, paddingRight: 6 },
  cusLabel: { fontSize: 11, color: "#4a6178" },
  cusVal: { fontSize: 13, fontWeight: "600", color: "#0b2540" },
  locNote: { fontSize: 11, color: "#4a6178" },
  secHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 },
  secTitle: { flex: 1, fontSize: 15, fontWeight: "800", color: "#0b2540" },
  secSub: { fontSize: 12, fontWeight: "500", color: "#4a6178" },
  histBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: "#d6e2ee", backgroundColor: "#fff" },
  histBtnText: { fontSize: 12, fontWeight: "700", color: PRIMARY },
  iconBtn: { width: 36, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  jumpBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: "#fff4e5" },
  jumpBtnText: { fontSize: 12, fontWeight: "700", color: "#b4560a" },
  dayHead: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#e6f1fb", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginTop: 4, marginBottom: 8 },
  dayHeadPast: { backgroundColor: "#fef2f2" },
  dayHeadText: { fontSize: 13, fontWeight: "800", color: "#0b2540" },
  dayHeadRel: { fontSize: 12, fontWeight: "700", color: PRIMARY },
  dayHeadN: { marginLeft: "auto", fontSize: 12, fontWeight: "700", color: "#34506b" },
  blCard: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#fff", borderWidth: 1, borderColor: "#e3e9f0", borderRadius: 14, padding: 12, marginBottom: 8 },
  addBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: "#bcd3f5", backgroundColor: "#fff" },
  addBtnText: { fontSize: 13, fontWeight: "800", color: PRIMARY },
});

// ═══════════════════════════════════════════════════════════════
//  🧩 ชิ้นส่วนกลาง (หน้าตาเดียวกับเว็บ) — ใช้ทั้งหน้านี้และกล่องแผนงานของหน้ารายงานฝ่ายขาย
// ═══════════════════════════════════════════════════════════════
const shortThaiYmd = (ymd: string) => {
  const [y, m, d] = String(ymd || "").split("-").map(Number);
  return y ? `${d}/${m}/${String(y + 543).slice(-2)}` : "";
};

export interface PlanCardProps {
  q: number | string;
  agency: string;
  sub?: string;
  place?: string;
  ptime?: string;
  late?: boolean;
  status: { kind: "done" | "entered" | "pending"; text: string };
  fromPlan?: string; // YYYY-MM-DD แผนเดิม (ย้ายมาวันนี้)
  hasReport?: boolean;
  result?: "won" | "lost" | "";
  jump?: { label?: string; note?: string; from?: number; to?: number } | null;
  missing?: string[];
  active?: boolean;
  right?: React.ReactNode; // ปุ่มด้านขวา (👁 / ถ่ายรูป)
  compact?: boolean; // คอลัมน์แคบ (จัดการแผนงานแบบ 2 คอลัมน์): ปุ่มอยู่ใต้การ์ด · ตัวอักษร/ชิปเล็กลง
}

function PcChip({ icon, text, bg, fg }: { icon: any; text: string; bg: string; fg: string }) {
  return (
    <View style={[pc.chip, { backgroundColor: bg }]}>
      <Ionicons name={icon} size={11} color={fg} />
      <Text style={[pc.chipText, { color: fg }]}>{text}</Text>
    </View>
  );
}

/** การ์ดงานในแผน — เลขคิววงกลม · ชื่อหน่วยงาน · รายละเอียด · 📍สถานที่ · ชิปสถานะ/เวลา/จากแผน/บันทึกรายงาน/ผล · ลัดคิว (กรอบแดง) · ยังไม่ได้กรอก */
export function PlanCard(p: PlanCardProps) {
  const done = p.status.kind === "done";
  const jumped = !!p.jump && !done;
  const jumpTxt = p.jump
    ? `ลัดคิว${p.jump.from && p.jump.to ? ` ${p.jump.from}→${p.jump.to}` : ""}${p.jump.label ? ` · ${p.jump.label}` : ""}${p.jump.note ? ` (${p.jump.note})` : ""}`
    : "";
  return (
    <View
      style={[
        pc.card,
        p.compact && pc.cardCompact,
        done && pc.cardDone,
        jumped && pc.cardJump,
        p.active && pc.cardActive,
      ]}
    >
      <View style={p.compact ? { flexDirection: "row", gap: 8, alignItems: "flex-start" } : pc.contents}>
      {/* เลขคิว: สี่เหลี่ยมมุมมน (ธีมดีไซน์) · ลัดคิว = น้ำเงินหลัก · เรียบร้อย = เขียว */}
      <View style={[pc.q, done && { backgroundColor: "#16a34a" }, jumped && { backgroundColor: "#dc2626" }]}>
        {done ? (
          <Ionicons name="checkmark" size={15} color="#fff" />
        ) : (
          <Text style={[pc.qText, jumped && { color: "#fff" }]}>{p.q}</Text>
        )}
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text style={[pc.title, { flexShrink: 1 }]} numberOfLines={2}>
            {p.agency || "-"}
          </Text>
          {jumped && (
            <View style={pc.jumpTag}>
              <Ionicons name="flame" size={11} color="#dc2626" />
              <Text style={pc.jumpTagText}>ลัดคิว</Text>
            </View>
          )}
        </View>
        {!!p.sub && (
          <Text style={pc.sub} numberOfLines={2}>
            {p.sub}
          </Text>
        )}
        {!!p.place && (
          <View style={pc.placeRow}>
            <Ionicons name="location" size={12} color="#1d5fd6" />
            <Text style={pc.place} numberOfLines={1}>
              {p.place}
            </Text>
          </View>
        )}
        <View style={pc.chips}>
          {done ? (
            <PcChip icon="checkmark-circle" text={p.status.text} bg="#e7f7ef" fg="#047857" />
          ) : p.status.kind === "entered" ? (
            <PcChip icon="walk" text={p.status.text} bg="#e6f1fb" fg="#1d5fd6" />
          ) : (
            <PcChip icon="time-outline" text={p.status.text} bg="#eef3f8" fg="#4a6178" />
          )}
          {!!p.ptime && (
            <PcChip
              icon="time-outline"
              text={`นัด ${p.ptime.slice(0, 5)}${p.late ? " · เลยเวลา" : ""}`}
              bg={p.late ? "#fdecea" : "#fff4e5"}
              fg={p.late ? "#b42318" : "#8a4b08"}
            />
          )}
          {!!p.fromPlan && <PcChip icon="arrow-redo" text={`จากแผน ${shortThaiYmd(p.fromPlan)}`} bg="#e6f1fb" fg="#1d5fd6" />}
          {p.hasReport && <PcChip icon="document-text" text="บันทึกรายงานแล้ว" bg="#e6f1fb" fg="#1d5fd6" />}
          {p.result === "won" && <PcChip icon="checkmark" text="ได้งาน" bg="#e7f7ef" fg="#047857" />}
          {p.result === "lost" && <PcChip icon="close" text="ไม่ได้งาน" bg="#fdecea" fg="#b42318" />}
        </View>
        {!!p.jump && (
          <View style={[pc.chips, { marginTop: 5 }]}>
            <View style={[pc.chip, pc.jumpChip]}>
              <Ionicons name="flame" size={11} color="#dc2626" />
              <Text style={[pc.chipText, { color: "#dc2626" }]}>{jumpTxt}</Text>
            </View>
          </View>
        )}
        {!done && (p.missing?.length ?? 0) > 0 && (
          <View style={pc.missRow}>
            <Ionicons name="alert-circle" size={13} color="#b4560a" />
            <Text style={pc.miss}>
              ยังไม่ได้กรอก ({p.missing!.length}): {p.missing!.join(", ")}
            </Text>
          </View>
        )}
      </View>
      {!!p.right && !p.compact && <View style={pc.right}>{p.right}</View>}
      </View>
      {!!p.right && p.compact && <View style={pc.rightBelow}>{p.right}</View>}
    </View>
  );
}

const PERSON_COLORS = ["#c2410c", "#7c3aed", "#0369a1", "#15803d", "#be185d", "#b45309", "#0f766e", "#4338ca"];
const colorFor = (name: string) => {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return PERSON_COLORS[h % PERSON_COLORS.length];
};

/** แถบหัวกลุ่มรายคน — อักษรย่อ · ชื่อ · (ฉัน) · ตัวนับด้านขวา */
export function PersonHead({ name, me, right, color }: { name: string; me?: boolean; right?: string; color?: string }) {
  const c = color || colorFor(name);
  return (
    <View style={pc.head}>
      <View style={[pc.headDot, { backgroundColor: c }]}>
        <Text style={pc.headDotText}>{initials(name)}</Text>
      </View>
      <Text style={pc.headName} numberOfLines={1}>
        {name}
        {me ? <Text style={pc.headMe}> (ฉัน)</Text> : null}
      </Text>
      {!!right && <Text style={pc.headRight}>{right}</Text>}
    </View>
  );
}

/** ดรอปดาวน์เลือกพนักงาน (แอดมิน) — "ทั้งทีม" หรือคนเดียว */
export function PersonPicker({
  people,
  value,
  onChange,
  hint = "เลือกพนักงานเพื่อดูแผนงาน",
}: {
  people: { name: string; count?: number; color?: string }[];
  value: string;
  onChange: (name: string) => void;
  hint?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TouchableOpacity style={pc.picker} onPress={() => setOpen(true)}>
        <View style={[pc.pickerBadge, value ? { backgroundColor: colorFor(value) } : null]}>
          <Text style={pc.pickerBadgeText}>{value ? initials(value) : people.length}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={pc.pickerTitle} numberOfLines={1}>
            {value || "ทั้งทีม"}
          </Text>
          <Text style={pc.pickerHint} numberOfLines={1}>
            {hint}
          </Text>
        </View>
        <Ionicons name="chevron-down" size={18} color="#4a6178" />
      </TouchableOpacity>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.sheetOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <View style={[styles.sheet, { maxHeight: "70%" }]}>
            <Text style={[styles.sheetTitle, { marginBottom: 8 }]}>เลือกพนักงาน</Text>
            <ScrollView>
              {[{ name: "", count: undefined as number | undefined }, ...people].map((p) => {
                const on = value === p.name;
                return (
                  <TouchableOpacity
                    key={p.name || "__all"}
                    style={[pc.pickRow, on && { backgroundColor: "#e6f1fb" }]}
                    onPress={() => {
                      onChange(p.name);
                      setOpen(false);
                    }}
                  >
                    <View style={[pc.pickerBadge, { width: 28, height: 28 }, p.name ? { backgroundColor: colorFor(p.name) } : null]}>
                      <Text style={[pc.pickerBadgeText, { fontSize: 10 }]}>{p.name ? initials(p.name) : people.length}</Text>
                    </View>
                    <Text style={[pc.pickName, on && { color: "#1d5fd6", fontWeight: "800" }]} numberOfLines={1}>
                      {p.name || "ทั้งทีม"}
                    </Text>
                    {p.count !== undefined && <Text style={pc.pickCount}>{p.count}</Text>}
                    {on && <Ionicons name="checkmark" size={18} color="#1d5fd6" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

const pc = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#e3e9f0",
    borderRadius: 18,
    padding: 12,
    marginBottom: 8,
  },
  // ธีมดีไซน์ "ระบบเยี่ยมลูกค้าเซลส์ (ออกแบบใหม่)": น้ำเงิน #1d5fd6 · กรมท่า #0b2540 · เทาอมฟ้า #4a6178
  cardDone: { borderColor: "#cdebd9", backgroundColor: "#f1f8f4" },
  cardJump: { borderColor: "#ef4444", borderWidth: 1.5, backgroundColor: "#fef2f2" },
  cardActive: { borderColor: "#1d5fd6", borderWidth: 2 },
  q: { width: 30, height: 30, borderRadius: 10, backgroundColor: "#eef3f8", alignItems: "center", justifyContent: "center" },
  qText: { color: "#34506b", fontWeight: "700", fontSize: 13 },
  jumpTag: { flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 0 },
  jumpTagText: { fontSize: 11, fontWeight: "700", color: "#dc2626" },
  title: { fontSize: 14.5, fontWeight: "700", color: "#0b2540" },
  sub: { fontSize: 12, color: "#4a6178", marginTop: 1 },
  placeRow: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 2 },
  place: { flex: 1, fontSize: 12, color: "#34506b" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 5, marginTop: 6 },
  chip: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  chipText: { fontSize: 11.5, fontWeight: "600" },
  jumpChip: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#fca5a5" },
  missRow: { flexDirection: "row", alignItems: "flex-start", gap: 4, marginTop: 6 },
  miss: { flex: 1, fontSize: 11.5, color: "#b4560a" },
  right: { gap: 6, alignItems: "stretch" },
  contents: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  cardCompact: { flexDirection: "column", alignItems: "stretch", padding: 9, borderRadius: 14, gap: 0 },
  rightBelow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8, justifyContent: "flex-end" },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#e6f1fb",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 4,
    marginBottom: 8,
  },
  headDot: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  headDotText: { color: "#fff", fontSize: 9, fontWeight: "800" },
  headName: { flex: 1, fontSize: 14, fontWeight: "800", color: "#0b2540" },
  headMe: { fontSize: 12, fontWeight: "500", color: "#4a6178" },
  headRight: { fontSize: 12, color: "#4a6178" },
  picker: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: "#d6e2ee",
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: "#fff",
  },
  pickerBadge: { width: 30, height: 30, borderRadius: 15, backgroundColor: "#0b2540", alignItems: "center", justifyContent: "center" },
  pickerBadgeText: { color: "#fff", fontWeight: "800", fontSize: 11 },
  pickerTitle: { fontSize: 14, fontWeight: "800", color: "#0b2540" },
  pickerHint: { fontSize: 11, color: "#4a6178" },
  pickRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, paddingHorizontal: 6, borderRadius: 8 },
  pickName: { flex: 1, fontSize: 14, color: "#0b2540" },
  pickCount: { fontSize: 12, color: "#4a6178", marginRight: 4 },
});

const styles = StyleSheet.create({
  sumPill: {
    fontSize: 12,
    color: "#4a6178",
    borderWidth: 1,
    borderColor: "#e3e9f0",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  panelSub: { fontSize: 12, color: "#4a6178", marginBottom: 6 },
  planSummaryRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 9 },
  planSummaryText: { flex: 1, fontSize: 12, color: "#4a6178" },
  planSummaryStrong: { color: "#0b2540", fontWeight: "800" },
  allPlansLink: { flexDirection: "row", alignItems: "center", gap: 3 },
  allPlansLinkText: { fontSize: 11, fontWeight: "800", color: "#2563eb" },
  panelHeadRow: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 8 },
  refreshPlanBtn: { width: 30, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 9, borderWidth: 1, borderColor: "#d6e2ee", backgroundColor: "#fff" },
  editPlanBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#d6e2ee",
    backgroundColor: "#e6f1fb",
  },
  editPlanText: { fontSize: 12, fontWeight: "700", color: "#1d5fd6" },
  cardPhotoBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#d6e2ee",
    backgroundColor: "#fff",
  },
  cardPhotoText: { fontSize: 12, fontWeight: "700", color: "#34506b" },
  visitHead: { fontSize: 12, fontWeight: "800", color: "#34506b", marginTop: 4, marginBottom: 8 },
  visitItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#eef2f6",
  },
  visitDot2: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
  visitTitle: { fontSize: 14, fontWeight: "800", color: "#0b2540" },
  visitChips: { flexDirection: "row", flexWrap: "wrap", gap: 5, marginTop: 6 },
  vChip: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8 },
  vChipDash: { borderWidth: 1, borderStyle: "dashed", borderColor: "#3b82f6", backgroundColor: "#fff" },
  vChipText: { fontSize: 11, fontWeight: "700" },
  teamPick: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#d6e2ee",
    backgroundColor: "#fff",
  },
  teamPickText: { fontSize: 12.5, fontWeight: "700", color: "#0b2540", flexShrink: 1 },
  meDot: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  meDotText: { color: "#fff", fontSize: 8.5, fontWeight: "800" },
  cusPin: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: "#7c3aed",
    borderWidth: 2,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  sidePanel: {
    position: "absolute",
    left: 8,
    top: 8,
    bottom: 8,
    backgroundColor: "#fff",
    borderRadius: 16,
    overflow: "hidden",
    elevation: 6,
    shadowColor: "#0b2540",
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
  },
  sideTabs: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    margin: 8,
    padding: 4,
    borderRadius: 12,
    backgroundColor: "#e3e9f0",
  },
  sideTab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 7,
    borderRadius: 9,
  },
  sideTabOn: { backgroundColor: PRIMARY },
  sideTabText: { fontSize: 12, fontWeight: "700", color: "#34506b" },
  sideClose: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  panelOpenBtn: {
    position: "absolute",
    left: 8,
    top: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: PRIMARY,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    elevation: 5,
    shadowOpacity: 0.2,
  },
  panelOpenText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  // คำอธิบายหมุด: อยู่ในการ์ดเส้นเวลา (ใต้เส้น) · เปิด/ปิดได้
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: 10, rowGap: 4, paddingTop: 4 },
  legendToggle: { flexDirection: "row", alignItems: "center", gap: 3, alignSelf: "flex-start", paddingVertical: 2, marginTop: 2 },
  legendToggleText: { fontSize: 11, fontWeight: "700", color: "#4a6178" },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  legendDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  legendText: { fontSize: 10, color: "#34506b" },
  // แถบแท็บแบบเดียวกับกล่องแผนงานของหน้ารายงานฝ่ายขาย (รางเทา + แท็บที่เลือกสีน้ำเงินหลัก)
  mainTabs: {
    flexDirection: "row",
    gap: 4,
    margin: 10,
    marginBottom: 6,
    padding: 4,
    borderRadius: 14,
    backgroundColor: "#e3e9f0",
  },
  mainTab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 8,
    borderRadius: 10,
  },
  mainTabOn: { backgroundColor: PRIMARY },
  mainTabText: { fontSize: 12, fontWeight: "700", color: "#34506b", flexShrink: 1 },
  segRow: { flexDirection: "row", backgroundColor: "#e3e9f0", borderRadius: 10, padding: 3 },
  seg: { flex: 1, paddingVertical: 7, alignItems: "center", borderRadius: 8 },
  segOn: { backgroundColor: PRIMARY },
  segText: { fontSize: 12, fontWeight: "700", color: "#4a6178" },
  kpiWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginVertical: 10 },
  kpi: {
    flexGrow: 1,
    flexBasis: "30%",
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: "#e3e9f0",
  },
  kpiVal: { fontSize: 16, fontWeight: "800", color: "#0b2540", marginTop: 4 },
  kpiLabel: { fontSize: 11, color: "#4a6178" },
  sumCard: {
    backgroundColor: "#fff",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#e3e9f0",
    padding: 12,
    marginBottom: 8,
  },
  sumAvatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#e3e9f0" },
  sumName: { fontSize: 14, fontWeight: "800", color: "#0b2540" },
  sumStats: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 3, marginTop: 8 },
  sumStat: { fontSize: 12, color: "#34506b" },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#e3e9f0",
    borderRadius: 10,
    paddingHorizontal: 10,
  },
  cusCard: {
    backgroundColor: "#fff",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#e3e9f0",
    padding: 12,
    marginBottom: 8,
  },
  cusName: { fontSize: 14, fontWeight: "700", color: "#0b2540" },
  smallBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: PRIMARY,
    backgroundColor: "#fff",
  },
  smallBtnText: { fontSize: 12, fontWeight: "700", color: PRIMARY },
  arrowBtn: {
    width: 32,
    height: 28,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e3e9f0",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
  },
  reasonRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9 },
  reasonText: { fontSize: 14, color: "#0b2540" },
  reasonInput: {
    borderWidth: 1,
    borderColor: "#e3e9f0",
    borderRadius: 10,
    padding: 10,
    fontSize: 14,
    color: "#0b2540",
    marginTop: 6,
  },
  topBar: {
    backgroundColor: "#fff",
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#e3e9f0",
  },
  dateRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  navBtn: {
    minWidth: 36,
    height: 36,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: "#eef2f6",
    alignItems: "center",
    justifyContent: "center",
  },
  dateBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#e3e9f0",
  },
  dateText: { fontSize: 15, fontWeight: "700", color: "#0b2540" },
  todayTag: {
    fontSize: 10,
    fontWeight: "800",
    color: "#fff",
    backgroundColor: PRIMARY,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    overflow: "hidden",
  },
  teamRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8, flexWrap: "wrap" },
  teamChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, borderWidth: 1, borderColor: "#d6e2ee" },
  teamChipOn: { backgroundColor: PRIMARY, borderColor: PRIMARY },
  teamChipText: { fontSize: 12, fontWeight: "600", color: "#34506b" },
  sumText: { fontSize: 12, color: "#4a6178", marginLeft: "auto" },
  whoChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#d6e2ee",
    marginRight: 6,
    maxWidth: 220,
  },
  whoChipText: { fontSize: 12, fontWeight: "600", color: "#34506b", flexShrink: 1 },
  whoDot: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  whoDotText: { fontSize: 9, fontWeight: "800", color: "#fff" },
  errText: { color: "#dc2626", fontSize: 12, marginTop: 6 },

  mapWrap: { height: "40%", minHeight: 240 },
  inlineLoading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#eef1f4" },
  mapBtns: { position: "absolute", right: 10, top: 10, gap: 8 },
  // 🎨 แผงเลือกสีเส้นการเดินทาง (ข้างปุ่มแผนที่)
  colorPanel: {
    position: "absolute",
    right: 58,
    top: 10,
    width: 268,
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 10,
    elevation: 6,
    shadowColor: "#0f172a",
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    zIndex: 20,
  },
  colorPanelTitle: { fontSize: 12, fontWeight: "800", color: "#0b2540", marginBottom: 8 },
  colorRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  colorDot: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  colorAuto: {
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f8fafc",
  },
  colorAutoText: { fontSize: 11, fontWeight: "700", color: "#34506b" },
  colorOn: { borderWidth: 3, borderColor: "#0b2540" },
  colorHint: { fontSize: 12, color: "#64748b" },
  colorGrid: { flexDirection: "row", flexWrap: "wrap", gap: 3 },
  colorCell: { width: 17, height: 17, borderRadius: 4 },
  colorCellOn: { borderWidth: 2, borderColor: "#0b2540", transform: [{ scale: 1.15 }] },
  hexRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 },
  hexSwatch: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: "#cbd5e1" },
  hexInput: {
    flex: 1,
    height: 32,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    paddingHorizontal: 8,
    fontSize: 13,
    color: "#0b2540",
    fontWeight: "700",
  },
  mapBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
    elevation: 3,
    shadowOpacity: 0.15,
  },
  emptyMap: {
    position: "absolute",
    top: 12,
    alignSelf: "center",
    backgroundColor: "rgba(15,23,42,0.75)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  emptyMapText: { color: "#fff", fontSize: 12 },
  checkinTimeline: {
    position: "absolute",
    left: 10,
    right: 10,
    bottom: 10,
    backgroundColor: "rgba(255,255,255,0.96)",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingTop: 9,
    paddingBottom: 7,
    elevation: 4,
    shadowColor: "#0f172a",
    shadowOpacity: 0.14,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 2 },
  },
  timelineHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  timelineName: { fontSize: 12, fontWeight: "800", color: "#0b2540" },
  timelineSub: { fontSize: 10, color: "#64748b", marginTop: 1 },
  timelineCount: { fontSize: 11, color: "#4a6178", fontWeight: "600" },
  // ราง: บน = เวลาเช็คอิน · กลาง = เส้น + เส้นความสำเร็จ (เขียว) + จุดเช็คอินมีเลข · ล่าง = ขีดชั่วโมง
  timelineTrack: { height: 54, marginTop: 4, position: "relative" },
  timelineLine: { position: "absolute", left: 0, right: 0, top: 20, height: 3, borderRadius: 2, backgroundColor: "#dbe5ef" },
  timelineProgress: { position: "absolute", top: 19, height: 5, borderRadius: 3, backgroundColor: "#16a34a", zIndex: 1 },
  timelineTick: { position: "absolute", top: 17, alignItems: "center", transform: [{ translateX: -1 }] },
  timelineTickMark: { width: 2, height: 10, backgroundColor: "#c4d2e2" },
  timelineTickText: { fontSize: 9, color: "#64748b", marginTop: 3, marginLeft: -12, width: 30, textAlign: "center" },
  timelineStop: { position: "absolute", top: 0, width: 34, alignItems: "center", transform: [{ translateX: -17 }], zIndex: 3 },
  timelineStopNo: { fontSize: 9, fontWeight: "900", color: "#fff", lineHeight: 11 },
  timelineStopDot: {
    width: 17,
    height: 17,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: "#fff",
    elevation: 2,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  timelineStopTime: { fontSize: 9, color: "#166534", fontWeight: "800", lineHeight: 12, height: 12 },
  pinWrap: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  pin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  pinText: { color: "#fff", fontWeight: "800", fontSize: 11 },
  pinWarn: {
    position: "absolute",
    top: 0,
    right: 0,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: "#ea580c",
    alignItems: "center",
    justifyContent: "center",
  },
  pinCam: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: "#0b2540",
    alignItems: "center",
    justifyContent: "center",
  },

  panel: { flex: 1, backgroundColor: "#eef1f4" },
  tabRow: { flexDirection: "row", backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#e3e9f0" },
  tab: { flex: 1, paddingVertical: 11, alignItems: "center", borderBottomWidth: 3, borderBottomColor: "transparent" },
  tabOn: { borderBottomColor: PRIMARY },
  tabText: { fontSize: 13, fontWeight: "600", color: "#4a6178" },
  tabTextOn: { color: PRIMARY, fontWeight: "800" },
  empty: { textAlign: "center", color: "#8796a5", marginTop: 20 },
  groupHead: { fontSize: 13, fontWeight: "800", marginTop: 4, marginBottom: 6 },
  finHead: { fontSize: 12, fontWeight: "700", color: "#15803d", marginTop: 4, marginBottom: 6 },

  planCard: {
    backgroundColor: "#fff",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#e3e9f0",
    padding: 12,
    marginBottom: 8,
  },
  planCardDone: { backgroundColor: "#eef1f4", borderColor: "#bbf7d0" },
  qBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "#e6f1fb",
    alignItems: "center",
    justifyContent: "center",
  },
  qText: { fontSize: 12, fontWeight: "800", color: "#0b2540" },
  planAgency: { fontSize: 14, fontWeight: "700", color: "#0b2540" },
  planDetail: { fontSize: 12, color: "#4a6178", marginTop: 2 },
  chip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, maxWidth: 130 },
  chipText: { fontSize: 11, fontWeight: "700" },
  metaRow: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 2, marginTop: 6, marginLeft: 36 },
  meta: { fontSize: 12, color: "#4a6178" },
  missing: { fontSize: 12, color: "#c2410c", marginTop: 6, marginLeft: 36 },
  photoBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: PRIMARY,
    paddingVertical: 9,
    borderRadius: 10,
    marginTop: 10,
  },
  photoBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },

  visitRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 10,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: "#e3e9f0",
  },
  visitTime: { width: 44, fontSize: 13, fontWeight: "800", color: "#34506b" },
  visitDot: { width: 10, height: 10, borderRadius: 5 },
  visitCus: { fontSize: 14, fontWeight: "700", color: "#0b2540" },
  visitSub: { fontSize: 12, color: "#4a6178" },
  tag: {
    fontSize: 11,
    fontWeight: "700",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    overflow: "hidden",
  },

  sheetOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" },
  sheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 16,
    maxHeight: "80%",
  },
  planDetailSheet: { minHeight: 260 },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10 },
  sheetTitle: { fontSize: 16, fontWeight: "800", color: "#0b2540" },
  sheetSub: { fontSize: 12, color: "#4a6178", marginTop: 2 },
  planTag: { fontSize: 12, fontWeight: "600", padding: 8, borderRadius: 10, marginBottom: 6, overflow: "hidden" },
  jobRow: { borderTopWidth: 1, borderTopColor: "#eef2f6", paddingVertical: 8 },
  jobCus: { fontSize: 14, fontWeight: "700", color: "#0b2540" },
  jobProj: { fontSize: 13, color: "#34506b", marginTop: 2 },
  jobVal: { fontSize: 12, color: "#34506b" },
  noteText: { fontSize: 13, color: "#34506b", backgroundColor: "#eef1f4", padding: 10, borderRadius: 10, marginTop: 6 },
  photo: { width: 110, height: 110, borderRadius: 10, backgroundColor: "#e3e9f0" },
  photoLabel: { fontSize: 10, color: "#4a6178", width: 110, marginTop: 2 },
  photoFull: { flex: 1, backgroundColor: "rgba(0,0,0,0.92)", alignItems: "center", justifyContent: "center" },
  planDetailTitle: { fontSize: 17, fontWeight: "800", color: "#0b2540", marginBottom: 12 },
  planDetailLabel: { fontSize: 12, fontWeight: "800", color: "#4a6178", marginTop: 10, marginBottom: 3 },
  planDetailText: { fontSize: 14, color: "#0b2540", lineHeight: 21 },
  planMap: { height: 170, borderRadius: 12, marginTop: 10, overflow: "hidden", backgroundColor: "#e3e9f0" },
  planDetailScroll: { flexGrow: 0, flexShrink: 1 },
  planDetailContent: { paddingBottom: 4 },
});
