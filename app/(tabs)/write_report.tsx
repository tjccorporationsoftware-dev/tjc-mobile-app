import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import axios from "axios";
import * as DocumentPicker from "expo-document-picker";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import * as Location from "expo-location";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  DeviceEventEmitter,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { DateField, dateToYmd } from "../../components/DateTimeField";
import { PinPickerModal } from "../../components/PinPickerModal";
import { ReportViewer } from "../../components/ReportViewer";
import {
  PersonHead,
  PersonPicker,
  PlanCard,
  ReorderTabs,
  SalesVisitBoard,
  SALES_VISIT_REFRESH_EVENT,
  SalesVisitTab,
  TabDef,
} from "../../components/SalesVisitBoard";
import { API_BASE, API_MODULES, IMG_BASE_URL } from "../../constants/config";
import { useAuth } from "../_layout";
import { withPass } from "../../service/salesFiles";

// 📋 ระบบเยี่ยมลูกค้าเซลส์ (เว็บ Report.php 2–3 ธ.ค. 69) — แผนงานวันนี้ / รูปถ่ายหน้างาน / ได้งาน-ไม่ได้งาน
const SV_API = `${API_MODULES}/sales_visit_API_mobile.php`;
const LOST_STATUS = "ไม่ได้งาน";

// 📅 วันนัดหมาย — เลือกจากปฏิทิน เก็บใน box.next เป็น YYYY-MM-DD
/** แปลงเป็น YYYY-MM-DD ก่อนส่ง (รับ วว/ดด/ปปปป จากรายงานเก่าได้ด้วย) · ว่าง = "" · รูปแบบ/วันที่ไม่ถูกต้อง = null */
const parseNext = (v: string): string | null => {
  const s = (v || "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  let y = Number(m[3]);
  if (y > 2400) y -= 543; // พ.ศ. → ค.ศ.
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};
interface DayPlan {
  who: string;
  id: number;
  agency: string;
  detail: string;
  status: string;
  note: string;
  done: boolean;
  entered: string;
  rid: number;
  mine: boolean;
  time: string;
  picked: boolean;
  plan_date: string;
  ptime: string;
  place: string;
  jump: { label?: string; note?: string } | null;
  q: number;
  own: boolean;
  missing: string[];
  result: "won" | "lost" | "";
  // 📍 หมุดสถานที่ (จาก plan_prefill) · ต้องอยู่ในรัศมีจึงบันทึกเข้างานได้
  pin?: { lat: number; lng: number; radius: number } | null;
  at_site?: boolean; // เช็คอินอยู่ในรัศมีหมุด = ถึงจุดหน้างานแล้ว
  site_dist?: number | null; // ระยะเช็คอินที่ใกล้หมุดสุด (ม.)
}
// ระยะห่าง 2 พิกัด (เมตร)
const distM = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(r(b.lat - a.lat) / 2) ** 2 +
    Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
};
// รูปถ่ายหน้างาน: รูปใหม่ (uri) หรือรูปเดิมของรายงาน (file)
interface SitePhoto {
  key: string;
  uri?: string;
  file?: string;
  lat?: number;
  lng?: number;
  at: string; // YYYY-MM-DD HH:MM
}
const nowStamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${dateToYmd(d)} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const REGIONS = [
  "อุบล",
  "ภาคอีสาน",
  "ภาคเหนือ",
  "ภาคกลาง",
  "ภาคใต้",
  "ภาคตะวันออก",
  "ภาคตะวันตก",
];
// ประเภทลูกค้า (ค่าเดียวกับ customer_type บนเว็บ Report.php)
const CUSTOMER_TYPES = ["ลูกค้าเก่า", "ลูกค้าใหม่"];
const PRIMARY_COLOR = "#1d5fd6";
// สี/ไอคอนของแต่ละประเภท (ธีมเดิมของช่องประเภท: เก่า = เขียว ✅ · ใหม่ = น้ำเงิน 🆕)
const CUSTOMER_TYPE_STYLE: Record<string, { color: string; emoji: string }> = {
  ลูกค้าเก่า: { color: "#10b981", emoji: "✅" },
  ลูกค้าใหม่: { color: "#3b82f6", emoji: "🆕" },
};
const SECONDARY_COLOR = "#3b82f6";
const COLORS = {
  primary: "#1d5fd6",
  blue: "#3b82f6",
  emerald: "#10b981",
  red: "#ef4444",
  slate: "#4a6178",
  orange: "#f59e0b",
};

// 📎 เอกสารแนบค่าใช้จ่าย — ตรงกับ report_docs_lib.php ฝั่งเว็บ (คอลัมน์ reports.expense_docs)
type ExpenseCat = "fuel" | "hotel" | "other";
type DocType = "slip" | "tax_invoice" | "receipt" | "other";
const EXPENSE_CATS: ExpenseCat[] = ["fuel", "hotel", "other"];
const DOC_TYPES: { key: DocType; label: string }[] = [
  { key: "slip", label: "สลิปโอนเงิน" },
  { key: "tax_invoice", label: "ใบกำกับภาษี" },
  { key: "receipt", label: "ใบเสร็จรับเงิน" },
  { key: "other", label: "เอกสารอื่นๆ" },
];
const DOC_TYPE_LABEL = Object.fromEntries(
  DOC_TYPES.map((d) => [d.key, d.label]),
) as Record<DocType, string>;

interface PickedFile {
  uri: string;
  name: string;
  mimeType: string;
}
interface DocRow {
  key: number;
  type: DocType;
  files: PickedFile[];
}
interface ExistingDoc {
  cat: ExpenseCat;
  type: DocType;
  file: string;
  name: string;
  entry: number | null; // ลำดับรอบ/รายการที่เอกสารผูกอยู่ (0, 1, 2 …) · null = ข้อมูลเก่าที่ไม่ได้ผูก
}

let docRowSeq = 0;
const newDocRow = (type: DocType = "slip"): DocRow => ({
  key: ++docRowSeq,
  type,
  files: [],
});

// 🔁 รอบ/รายการของหมวดค่าใช้จ่าย (เหมือนกล่องในฟอร์มเว็บ Report.php)
//   ค่าน้ำมัน = "รอบ N" · ที่พัก / อื่นๆ = "รายการที่ N" — แต่ละกล่องมียอด + สลิป + เอกสารของตัวเอง
type RowList = "slipRows" | "docRows";
interface ExpenseEntry {
  key: number;
  amount: string;
  detail: string; // ใช้เฉพาะหมวดอื่นๆ
  slipRows: DocRow[];
  docRows: DocRow[];
  existing: ExistingDoc[]; // เอกสารเดิมบนเซิร์ฟเวอร์ของกล่องนี้
  legacy: string[]; // สลิปรูปแบบเดิม (คอลัมน์ fuel_receipt / accommodation_receipt / other_receipt)
}
interface ExpenseCatState {
  enabled: boolean;
  entries: ExpenseEntry[];
}
let entrySeq = 0;
// กล่องใหม่มาพร้อมช่องสลิป 1 ช่อง และช่องแนบเอกสาร 1 ช่อง (เหมือนเว็บ)
const newEntry = (init: Partial<ExpenseEntry> = {}): ExpenseEntry => ({
  key: ++entrySeq,
  amount: "",
  detail: "",
  slipRows: [newDocRow()],
  docRows: [newDocRow()],
  existing: [],
  legacy: [],
  ...init,
});
const emptyExpenses = (): Record<ExpenseCat, ExpenseCatState> => ({
  fuel: { enabled: false, entries: [newEntry()] },
  hotel: { enabled: false, entries: [newEntry()] },
  other: { enabled: false, entries: [newEntry()] },
});
const ENTRY_LABEL: Record<ExpenseCat, string> = {
  fuel: "รอบ",
  hotel: "รายการที่",
  other: "รายการที่",
};
const isImageFile = (name: string) => /\.(jpe?g|png|gif|webp|heic|heif)$/i.test(name);
const fileExt = (name: string) => (name.split(".").pop() || "").toUpperCase();
const csvFiles = (v: any) =>
  String(v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const toNum = (v: any) => {
  const n = parseFloat(String(v ?? "").replace(/,/g, ""));
  return isNaN(n) ? 0 : n;
};

// ✅ เพิ่ม type นี้ก่อน export default WriteReportScreen
interface WorkBox {
  id: number;
  customer: string;
  project: string;
  value: string;
  type: string;
  status: string;
  summary: string;
  notes: string;
  filteredCustomers: string[];
  showSuggestions: boolean;
  biddingMembers: string[]; // ✅ NEW
  lost: boolean; // ไม่ได้งาน → ซ่อนรายละเอียดงาน · สถานะ = "ไม่ได้งาน" (เหมือนสวิตช์บนเว็บ)
  next: string; // นัดหมายครั้งถัดไป YYYY-MM-DD (เฉพาะงานที่ได้งาน)
  nextTime: string; // ⏰ เวลานัด HH:MM (ไม่บังคับ)
  // 📍 สถานที่นัด: same = สถานที่เดิม (หมุดของงานนี้) · new = ปักหมุดใหม่ · "" = ยังไม่เลือก
  nextPlaceMode: "" | "same" | "new";
  nextPin: { lat: number; lng: number } | null;
  nextPlace: string;
}
const newWorkBox = (init: Partial<WorkBox> = {}): WorkBox => ({
  id: Date.now() + Math.random(),
  customer: "",
  project: "",
  value: "",
  type: "ลูกค้าใหม่",
  status: "",
  summary: "",
  notes: "",
  filteredCustomers: [],
  showSuggestions: false,
  biddingMembers: [],
  lost: false,
  next: "",
  nextTime: "",
  nextPlaceMode: "",
  nextPin: null,
  nextPlace: "",
  ...init,
});
/** พิมพ์เวลา: ตัวเลข 4 หลัก ระบบใส่ ":" ให้ (0930 → 09:30) */
const typeTime = (t: string) => {
  const d = t.replace(/\D/g, "").slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
};

// เปิดได้ 2 แบบ:
//  1) เป็นหน้าในเมนู (route) — รับ edit_id / edit_data ทาง route params เหมือนเดิม
//  2) ฝังเป็นป๊อปอัปเต็มจอในหน้าประวัติ (history/sales) — ส่ง editId / editData / onClose มาเป็น props
//     บันทึกเสร็จเรียก onClose(true) แทนการเด้งไปหน้า Profile ผู้ใช้จึงอยู่หน้าประวัติต่อได้
type WriteReportProps = {
  editId?: string | number;
  editData?: string;
  planId?: number;
  initialPlanId?: number;
  onClose?: (saved: boolean) => void;
};

export default function WriteReportScreen({
  editId,
  editData,
  planId,
  initialPlanId,
  onClose,
}: WriteReportProps = {}) {
  const router = useRouter();
  const routeParams = useLocalSearchParams();
  const params: any =
    editData !== undefined
      ? { edit_id: String(editId ?? ""), edit_data: editData }
      : initialPlanId
        ? { ...routeParams, plan_id: String(initialPlanId) }
        : routeParams;
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  // ✅ เพิ่มต่อจาก const [loading, setLoading] = useState(false);
  const [teamType, setTeamType] = useState<"marketing" | "bidding">(
    "marketing",
  );
  const [biddingTeamName, setBiddingTeamName] = useState("");
  const [employeesList, setEmployeesList] = useState<string[]>([]);
  const [biddingModalVisible, setBiddingModalVisible] = useState(false);
  const [biddingModalBoxId, setBiddingModalBoxId] = useState<number | null>(
    null,
  );
  const [biddingSearch, setBiddingSearch] = useState("");
  const [biddingTeamsList, setBiddingTeamsList] = useState<string[]>([]);
  const [lastBiddingTeam, setLastBiddingTeam] = useState("");
  const [teamPickerVisible, setTeamPickerVisible] = useState(false);
  const [newTeamInput, setNewTeamInput] = useState("");

  // --- Data Lists ---
  const [statusList, setStatusList] = useState<string[]>([]);
  const [customerList, setCustomerList] = useState<string[]>([]);
  const [masterCustomerList, setMasterCustomerList] = useState<string[]>([]);

  // --- Form Header Data ---
  const [reportDate, setReportDate] = useState(new Date());
  const [workType, setWorkType] = useState("outside");
  const [locationInfo, setLocationInfo] = useState({
    area: "",
    province: "",
    gps: "",
    address: "",
  });

  // ✅ แก้ useState ของ workBoxes เดิม เพิ่มแค่บรรทัด biddingMembers: []
  const [workBoxes, setWorkBoxes] = useState<WorkBox[]>(() => [newWorkBox()]);

  // 📋 แผนงานวันนี้ (สมุดลงแพลนงาน) · กรอกรายงานจากการ์ดงาน = ผูกรายงานกับงานนั้น (dp_plan_id)
  const isEditMode = !!params?.edit_id;
  const [dayPlans, setDayPlans] = useState<DayPlan[]>([]);
  // รหัสรายงานที่บันทึกในวันที่ทำงานอยู่ (ใช้กำหนดว่าการ์ดไหนเรียบร้อยในวันนี้)
  const [dayRids, setDayRids] = useState<Set<number>>(new Set());
  const [dayRidsFor, setDayRidsFor] = useState<string | null>(null);
  useEffect(() => {
    if (!user?.fullname) return;
    const ymd = dateToYmd(reportDate);
    let cancelled = false;
    axios
      .get(`${API_BASE}/api_mobile.php?action=get_history`, {
        params: { reporter_name: user.fullname, start_date: ymd, end_date: ymd },
      })
      .then((res) => {
        if (cancelled) return;
        const rows: any[] = Array.isArray(res.data?.history) ? res.data.history : [];
        setDayRids(
          new Set(
            rows
              .filter((r) => String(r.report_date || "").slice(0, 10) === ymd && r.source_type === "sales")
              .map((r) => Number(r.id)),
          ),
        );
        setDayRidsFor(ymd);
      })
      .catch(() => {
        if (cancelled) return;
        setDayRids(new Set());
        setDayRidsFor(ymd);
      });
    return () => {
      cancelled = true;
    };
  }, [reportDate, user?.fullname]);
  const [dayPlansLoading, setDayPlansLoading] = useState(false);
  const [dayPlansErr, setDayPlansErr] = useState("");
  const [svSeesAll, setSvSeesAll] = useState(false);
  const [svMe, setSvMe] = useState("");
  const [planWho, setPlanWho] = useState(""); // แอดมินเลือกดูแผนของใคร ("" = ทุกคน)
  const [dpPlan, setDpPlan] = useState<DayPlan | null>(null);
  const [prefillLoading, setPrefillLoading] = useState<number | null>(null);
  // 📷 รูปถ่ายหน้างาน + 📝 สรุปการเข้าพบรายวัน
  const [sitePhotos, setSitePhotos] = useState<SitePhoto[]>([]);
  const [daySummary, setDaySummary] = useState("");
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  // แป้นพิมพ์เด้งขึ้น → เลื่อนช่องที่กำลังพิมพ์ขึ้นมาให้เห็น (ทุกช่องในฟอร์ม ไม่ต้องใส่ทีละช่อง)
  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidShow", () => {
      const input: any = (TextInput as any).State?.currentlyFocusedInput?.();
      const sv: any = scrollRef.current;
      const inner = sv?.getInnerViewRef?.() ?? sv?.getInnerViewNode?.();
      if (!input?.measureLayout || !inner) return;
      try {
        input.measureLayout(inner, (_x: number, y: number) => sv.scrollTo({ y: Math.max(0, y - 120), animated: true }), () => {});
      } catch {}
    });
    return () => sub.remove();
  }, []);
  const formY = useRef(0);
  // หน้ารายงานใหม่: ฟอร์มซ่อนไว้จนกว่าจะกด "ถ่ายรูป" ในการ์ดงาน หรือ "กรอกรายงานงานนอกแผน" (เหมือนเว็บ)
  const showPlansBox = !onClose && !isEditMode;
  const safeTop = useSafeAreaInsets().top;
  const modalIOS = !!onClose; // เปิดเป็นป๊อปอัปเต็มจอ (Modal) → pad ระยะบนเอง ทั้ง iOS และ Android
  const [formOpen, setFormOpen] = useState(false);
  const formVisible = !showPlansBox || formOpen;
  // แท็บในกล่องแผนงาน: แผนงาน (หน้านี้) · แผนที่ / จัดการแผนงาน / สรุปรายคน / ลูกค้า (สลับในหน้าเดิม)
  const [boxTab, setBoxTab] = useState<"plan" | SalesVisitTab>("plan");

  // 💰 2. ส่วนค่าใช้จ่าย
  const [expenses, setExpenses] =
    useState<Record<ExpenseCat, ExpenseCatState>>(emptyExpenses);
  const [legacyExpense, setLegacyExpense] = useState(false); // แก้รายงานเก่าที่มีค่าใช้จ่ายอยู่แล้ว
  const [problem, setProblem] = useState("");
  const [suggestion, setSuggestion] = useState("");

  // 📎 ป๊อปอัปเลือกประเภทบิล/เอกสารของช่องที่กด
  const [docTypePicker, setDocTypePicker] = useState<{
    cat: ExpenseCat;
    entryKey: number;
    list: RowList;
    rowKey: number;
  } | null>(null);

  // --- UI States ---
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [selectorVisible, setSelectorVisible] = useState(false);
  // กล่องงานที่เปิดดรอปดาวน์ประเภทลูกค้าอยู่ (null = ปิด)
  const [typeDropdownBox, setTypeDropdownBox] = useState<number | null>(null);
  const [selectorConfig, setSelectorConfig] = useState({
    title: "",
    data: [] as string[],
    field: "" as any,
    boxId: 0,
  });

  useEffect(() => {
    const loadInitialData = async () => {
      // 1. ดึงสถานะงาน
      try {
        const statRes = await axios.get(`${API_BASE}/api_mobile.php?action=get_job_status`);
        let statusArray = statRes.data?.data || statRes.data?.result || statRes.data;

        if (!Array.isArray(statusArray) || statusArray.length === 0) {
          statusArray = ["เสนอราคา", "กำลังติดตาม", "ได้งาน/เซ็นสัญญา", "เสียงาน", "เข้าพบครั้งแรก"];
        }
        const formattedStatusList = statusArray.map((item: any) =>
          typeof item === "object" && item !== null ? (item.status_name || item.name || item.status) : String(item)
        );
        setStatusList(formattedStatusList);
      } catch (e: any) {
        console.log("❌ Error get_job_status:", e.response?.data || e.message);
        setStatusList(["เสนอราคา", "กำลังติดตาม", "ได้งาน/เซ็นสัญญา", "เสียงาน", "เข้าพบครั้งแรก"]); // ใส่ค่า Default กันเหนียว
      }

      // 2. ดึงลูกค้า
      try {
        const custRes = await axios.get(`${API_BASE}/api_mobile.php?action=get_customers&fullname=${user?.fullname}`);
        if (custRes.data.status === "success") {
          const planCus = custRes.data.plan_customers || [];
          setCustomerList(planCus);
          setMasterCustomerList(custRes.data.master_customers || []);
          setWorkBoxes((prev) => prev.map((b, i) => i === 0 ? { ...b, filteredCustomers: planCus } : b));
        }
      } catch (e: any) {
        console.log("❌ Error get_customers:", e.response?.data || e.message);
      }

      // 3. ดึงข้อมูลพนักงาน
      try {
        const empRes = await axios.get(`${API_BASE}/api_mobile.php?action=get_service_initial_data`);
        if (empRes.data?.status === "success" && empRes.data?.data?.users) {
          setEmployeesList(empRes.data.data.users);
        }
      } catch (e: any) {
        console.log("❌ Error get_service_initial_data:", e.response?.data || e.message);
      }

      // 4. ดึงทีมประมูล
      try {
        const teamsRes = await axios.get(`${API_BASE}/api_mobile.php?action=get_bidding_teams&fullname=${user?.fullname}`);
        if (teamsRes.data?.status === "success") {
          setBiddingTeamsList(teamsRes.data.teams || []);
          const last = teamsRes.data.last_team || "";
          setLastBiddingTeam(last);
          if (last) setBiddingTeamName(last);
        }
      } catch (e: any) {
        console.log("❌ Error get_bidding_teams:", e.response?.data || e.message);
      }
    };

    loadInitialData();
  }, [user]);

  // ➕ [เพิ่มใหม่] useEffect สำหรับจับข้อมูลเมื่อมีการแก้ไข (Edit Mode)
  useEffect(() => {
    if (params?.edit_data) {
      try {
        const editData = JSON.parse(params.edit_data as string);

        // 1. เซ็ตข้อมูล Header
        setReportDate(new Date(editData.report_date));
        if (editData.gps === "Office" || editData.area === "เข้าบริษัท (สำนักงาน)") {
          setWorkType("company");
        } else {
          setWorkType("outside");
          setLocationInfo({
            area: editData.area || "",
            province: editData.province || "",
            gps: editData.gps || "",
            address: editData.gps_address || "",
          });
        }

        // 2. เซ็ตข้อมูลทีม
        setTeamType(editData.team_type === "bidding" ? "bidding" : "marketing");
        if (editData.bidding_team_name) {
          setBiddingTeamName(editData.bidding_team_name);
        }

        // 3. แกะข้อมูล WorkBoxes (Array)
        const customers = (editData.work_result || "")
          .split(",")
          .map((s: string) => s.trim());
        const projects = (editData.project_name || "")
          .split(",")
          .map((s: string) => s.trim());
        const statuses = (editData.job_status || "")
          .split(",")
          .map((s: string) => s.trim());
        const rawSummaries = (editData.activity_detail || "").split("\n");
        const rawNotes = (editData.additional_notes || "").split("\n");

        // นัดหมายครั้งถัดไป: DB เก็บรวมเฉพาะงานที่มีนัด (คั่นด้วย ",") → ผูกกลับตามลำดับได้เมื่อจำนวนตรงกับงาน
        const nextList = String(editData.next_appointment || "")
          .split(",")
          .map((s: string) => s.trim().slice(0, 10))
          .filter((s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && s !== "0000-00-00");
        const custCount = customers.filter((c: string) => !!c).length;

        const parsedBoxes: WorkBox[] = [];
        for (let i = 0; i < customers.length; i++) {
          if (!customers[i]) continue;

          // แยกมูลค่าและชื่อโครงการ
          const match = projects[i]?.match(/มูลค่า\s*[:\s]?\s*([\d,.]+)/i);
          const pjVal = match ? match[1] : "";
          let pjName =
            projects[i]
              ?.replace(/[\(-]?\s*มูลค่า\s*[:\s]?\s*[\d,.]+(\s*บาท)?\)?/gi, "")
              .trim() || "";
          if (pjName === "-") pjName = "";

          // แยกข้อมูลลูกทีมออกจาก Summary (Pattern: • ลูกค้า [ทีม: A, B]: รายละเอียด)
          let sumLine = rawSummaries[i] || "";
          const teamMatch = sumLine.match(/\[ทีม:\s*(.+?)\]/);
          const bMembers = teamMatch
            ? teamMatch[1].split(",").map((m: any) => m.trim())
            : [];
          let cleanSum = sumLine
            .replace(/\[ทีม:\s*(.+?)\]/, "")
            .replace(/^[•\-\d].*?:\s*/, "")
            .trim();

          let noteLine = rawNotes[i] || "";
          let cleanNote = noteLine.replace(/^\(.*\):\s*/, "").trim();

          const boxIdx = parsedBoxes.length;
          parsedBoxes.push({
            id: Date.now() + i,
            lost: statuses[i] === LOST_STATUS,
            next: nextList.length === custCount ? nextList[boxIdx] || "" : "",
            // เวลา/สถานที่นัดอยู่ในงานของวันนัดแล้ว · แก้ไขรายงาน = เลือกใหม่ได้ (ไม่เลือก = งานวันนัดคงค่าเดิม)
            nextTime: "",
            nextPlaceMode: "",
            nextPin: null,
            nextPlace: "",
            customer: customers[i],
            project: pjName,
            value: pjVal,
            // ฐานข้อมูลเก็บประเภทไว้ช่องเดียว (customer_type = ของงานแรก) · งานอื่นถือเป็นลูกค้าเก่า
            type:
              parsedBoxes.length === 0 && editData.customer_type === "ลูกค้าใหม่"
                ? "ลูกค้าใหม่"
                : "ลูกค้าเก่า",
            status: statuses[i] || "",
            summary: cleanSum,
            notes: cleanNote,
            filteredCustomers: [],
            showSuggestions: false,
            biddingMembers: bMembers,
          });
        }
        if (parsedBoxes.length > 0) setWorkBoxes(parsedBoxes);

        // 4. ค่าใช้จ่าย → กล่องรอบ/รายการ (กติกาเดียวกับ Report.php ตอนแก้ไข)
        // 📎 เอกสารแนบเดิม (expense_docs เป็น JSON string จาก get_history)
        let parsedDocs: ExistingDoc[] = [];
        try {
          const rawDocs =
            typeof editData.expense_docs === "string"
              ? JSON.parse(editData.expense_docs || "[]")
              : editData.expense_docs;
          if (Array.isArray(rawDocs)) {
            parsedDocs = rawDocs
              .filter((d: any) => d && d.file)
              .map((d: any) => ({
                cat: EXPENSE_CATS.includes(d.cat) ? d.cat : "other",
                type: DOC_TYPE_LABEL[d.type as DocType] ? d.type : "other",
                file: String(d.file),
                name: String(d.name || ""),
                entry:
                  d.entry !== null && d.entry !== undefined && !isNaN(Number(d.entry))
                    ? Number(d.entry)
                    : null,
              }));
          }
        } catch {
          parsedDocs = [];
        }

        // ยอดแยกรายการของที่พัก/อื่นๆ อยู่ใน expense_rounds · รายงานเก่าที่ไม่มี = 1 รายการรวม
        let roundAmounts: any[] = [];
        try {
          const rx =
            typeof editData.expense_rounds === "string"
              ? JSON.parse(editData.expense_rounds || "{}")
              : editData.expense_rounds;
          if (rx && Array.isArray(rx.amounts)) roundAmounts = rx.amounts;
        } catch {
          roundAmounts = [];
        }
        const amountsOf = (cat: ExpenseCat) =>
          roundAmounts
            .filter((a) => a && a.cat === cat)
            .map((a) => ({
              amount: String(a.amount ?? ""),
              detail: String(a.detail ?? ""),
            }));

        const fuelSeed = csvFiles(editData.fuel_cost).map((a) => ({
          amount: a,
          detail: "",
        }));
        let hotelSeed = amountsOf("hotel");
        if (hotelSeed.length === 0 && toNum(editData.accommodation_cost) > 0)
          hotelSeed = [{ amount: String(editData.accommodation_cost), detail: "" }];
        let otherSeed = amountsOf("other");
        if (otherSeed.length === 0 && toNum(editData.other_cost) > 0)
          otherSeed = [
            {
              amount: String(editData.other_cost),
              detail: String(editData.other_cost_detail || ""),
            },
          ];

        const legacyOf: Record<ExpenseCat, string[]> = {
          fuel: csvFiles(editData.fuel_receipt),
          hotel: csvFiles(editData.accommodation_receipt),
          other: csvFiles(editData.other_receipt),
        };

        const buildCat = (
          cat: ExpenseCat,
          seed: { amount: string; detail: string }[],
        ): ExpenseCatState => {
          const docs = parsedDocs.filter((d) => d.cat === cat);
          const legacy = legacyOf[cat];
          const entries = (seed.length > 0 ? seed : [{ amount: "", detail: "" }]).map(
            (s) => newEntry({ amount: s.amount, detail: s.detail }),
          );
          const last = entries.length - 1;
          docs.forEach((d) => {
            // ค่าน้ำมันที่ไม่ระบุรอบ → รอบล่าสุด · ที่พัก/อื่นๆ ที่ไม่ระบุ → รายการแรก (เหมือนเว็บ)
            const ok = d.entry !== null && d.entry >= 0 && d.entry <= last;
            const at = ok ? (d.entry as number) : cat === "fuel" ? last : 0;
            entries[at].existing.push(d);
          });
          // สลิปรูปแบบเดิม: ค่าน้ำมันเรียงตามรอบ (เกินจำนวนรอบ → รอบสุดท้าย) · ที่พัก/อื่นๆ อยู่รายการแรก
          legacy.forEach((f, i) => {
            const at = cat === "fuel" ? Math.min(i, last) : 0;
            entries[at].legacy.push(f);
          });
          return {
            enabled: seed.length > 0 || docs.length > 0 || legacy.length > 0,
            entries,
          };
        };

        const loadedExp = {
          fuel: buildCat("fuel", fuelSeed),
          hotel: buildCat("hotel", hotelSeed),
          other: buildCat("other", otherSeed),
        };
        setExpenses(loadedExp);
        // รายงานเก่าที่มีค่าใช้จ่ายอยู่แล้ว → แสดงกล่องเบิกในฟอร์มให้แก้/ลบได้ (เบิกใหม่ไปที่แท็บ "เบิกค่าใช้จ่าย")
        setLegacyExpense(EXPENSE_CATS.some((c) => loadedExp[c].enabled));

        setProblem(editData.problem || "");
        setSuggestion(editData.suggestion || "");
        setDaySummary(editData.day_summary || "");
        // 📷 รูปถ่ายหน้างานเดิม (reports.site_photos JSON [{file,at,lat,lng}])
        try {
          const raw =
            typeof editData.site_photos === "string"
              ? JSON.parse(editData.site_photos || "[]")
              : editData.site_photos;
          setSitePhotos(
            Array.isArray(raw)
              ? raw
                  .filter((p: any) => p && p.file)
                  .map((p: any) => ({
                    key: `old-${p.file}`,
                    file: String(p.file),
                    at: String(p.at || ""),
                    lat: p.lat !== undefined ? Number(p.lat) : undefined,
                    lng: p.lng !== undefined ? Number(p.lng) : undefined,
                  }))
              : [],
          );
        } catch {
          setSitePhotos([]);
        }
      } catch (e) {
        console.log("Parse Edit Data Error", e);
      }
    }
  }, [params?.edit_data]);

  // --- 🔢 Helper: ฟังก์ชันใส่ลูกน้ำ (Comma) ---
  const formatCurrency = (amount: string) => {
    // 1. ลบทุกอย่างที่ไม่ใช่ตัวเลขและจุด
    let value = amount.replace(/[^0-9.]/g, "");

    // 2. ป้องกันการใส่จุดเกิน 1 ตัว
    const parts = value.split(".");
    if (parts.length > 2) {
      value = parts[0] + "." + parts.slice(1).join("");
    }

    // 3. ใส่คอมม่าที่หลักพัน (เฉพาะส่วนจำนวนเต็ม)
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");

    return parts.join(".");
  };

  // ✅ ใน addWorkBox เพิ่มแค่บรรทัด biddingMembers: []
  const addWorkBox = () => {
    // กล่องใหม่ตามสวิตช์ได้งาน/ไม่ได้งานที่เลือกอยู่
    setWorkBoxes([
      ...workBoxes,
      newWorkBox({ filteredCustomers: customerList, lost: allLost, status: allLost ? LOST_STATUS : "" }),
    ]);
  };

  const removeWorkBox = (id: number) => {
    if (workBoxes.length > 1)
      setWorkBoxes(workBoxes.filter((b) => b.id !== id));
  };

  // อัปเดตจากค่าล่าสุดเสมอ (functional update) — Android ส่ง onChangeText ถี่ๆ ระหว่างพิมพ์ (โดยเฉพาะคีย์บอร์ดไทย)
  // ถ้าอ้าง workBoxes ตอน render ตัวอักษรที่พิมพ์ติดกันจะทับกันจนพิมพ์ไม่ติด
  const updateWorkBox = (id: number, field: string, value: any) => {
    setWorkBoxes((prev) =>
      prev.map((b) => (b.id === id ? { ...b, [field]: value } : b)),
    );
  };

  const selectCustomer = (boxId: number, name: string) => {
    const isExisting = masterCustomerList.some(
      (c) => c.trim().toLowerCase() === name.trim().toLowerCase(),
    );
    setWorkBoxes((prev) =>
      prev.map((b) =>
        b.id === boxId
          ? {
            ...b,
            customer: name,
            showSuggestions: false,
            type: isExisting ? "ลูกค้าเก่า" : "ลูกค้าใหม่",
          }
          : b,
      ),
    );
    Keyboard.dismiss();
  };

  const handleCustomerInput = (id: number, text: string) => {
    const filtered =
      text.trim() === ""
        ? customerList
        : customerList.filter((c) =>
          c.toLowerCase().includes(text.toLowerCase()),
        );

    const isExisting = masterCustomerList.some(
      (c) => c.trim().toLowerCase() === text.trim().toLowerCase(),
    );

    setWorkBoxes((prev) =>
      prev.map((b) =>
        b.id === id
          ? {
            ...b,
            customer: text,
            filteredCustomers: filtered,
            showSuggestions: true,
            type: isExisting ? "ลูกค้าเก่า" : "ลูกค้าใหม่",
          }
          : b,
      ),
    );
  };

  // ✅ เพิ่มต่อจาก handleCustomerInput

  const openBiddingModal = (boxId: number) => {
    setBiddingModalBoxId(boxId);
    setBiddingSearch("");
    setBiddingModalVisible(true);
  };

  const toggleBiddingMember = (boxId: number, name: string) => {
    setWorkBoxes(
      workBoxes.map((b) => {
        if (b.id !== boxId) return b;
        const already = b.biddingMembers.includes(name);
        return {
          ...b,
          biddingMembers: already
            ? b.biddingMembers.filter((m) => m !== name)
            : [...b.biddingMembers, name],
        };
      }),
    );
  };

  const removeBiddingMember = (boxId: number, name: string) => {
    setWorkBoxes(
      workBoxes.map((b) =>
        b.id === boxId
          ? { ...b, biddingMembers: b.biddingMembers.filter((m) => m !== name) }
          : b,
      ),
    );
  };

  const toggleExpense = (cat: ExpenseCat) => {
    setExpenses((prev) => ({
      ...prev,
      [cat]: { ...prev[cat], enabled: !prev[cat].enabled },
    }));
  };

  // 🔁 จัดการกล่องรอบ/รายการ
  const updateEntry = (
    cat: ExpenseCat,
    entryKey: number,
    fn: (e: ExpenseEntry) => ExpenseEntry,
  ) =>
    setExpenses((prev) => ({
      ...prev,
      [cat]: {
        ...prev[cat],
        entries: prev[cat].entries.map((e) => (e.key === entryKey ? fn(e) : e)),
      },
    }));

  const addEntry = (cat: ExpenseCat) =>
    setExpenses((prev) => ({
      ...prev,
      [cat]: { ...prev[cat], entries: [...prev[cat].entries, newEntry()] },
    }));

  const removeEntry = (cat: ExpenseCat, entryKey: number) =>
    setExpenses((prev) => ({
      ...prev,
      [cat]: {
        ...prev[cat],
        entries: prev[cat].entries.filter((e) => e.key !== entryKey),
      },
    }));

  // 📎 ช่องสลิป / ช่องแนบเอกสารในกล่อง
  const addRow = (cat: ExpenseCat, entryKey: number, list: RowList) =>
    updateEntry(cat, entryKey, (e) => ({ ...e, [list]: [...e[list], newDocRow()] }));

  const removeRow = (cat: ExpenseCat, entryKey: number, list: RowList, rowKey: number) =>
    updateEntry(cat, entryKey, (e) => ({
      ...e,
      [list]: e[list].filter((r) => r.key !== rowKey),
    }));

  const setRowType = (
    cat: ExpenseCat,
    entryKey: number,
    list: RowList,
    rowKey: number,
    type: DocType,
  ) =>
    updateEntry(cat, entryKey, (e) => ({
      ...e,
      [list]: e[list].map((r) => (r.key === rowKey ? { ...r, type } : r)),
    }));

  const removePickedFile = (
    cat: ExpenseCat,
    entryKey: number,
    list: RowList,
    rowKey: number,
    idx: number,
  ) =>
    updateEntry(cat, entryKey, (e) => ({
      ...e,
      [list]: e[list].map((r) =>
        r.key === rowKey ? { ...r, files: r.files.filter((_, i) => i !== idx) } : r,
      ),
    }));

  const removeExistingDoc = (cat: ExpenseCat, entryKey: number, file: string) =>
    updateEntry(cat, entryKey, (e) => ({
      ...e,
      existing: e.existing.filter((d) => d.file !== file),
    }));

  // สลิปรูปแบบเดิมลบได้เฉพาะค่าน้ำมัน (ที่พัก/อื่นๆ API เก็บไฟล์เดิมไว้เสมอ)
  const removeLegacy = (cat: ExpenseCat, entryKey: number, file: string) =>
    updateEntry(cat, entryKey, (e) => ({
      ...e,
      legacy: e.legacy.filter((f) => f !== file),
    }));

  // เลือกไฟล์แบบสะสม: กดเลือกเพิ่มได้เรื่อยๆ ไม่ทับไฟล์เดิมในช่อง
  //   ช่องสลิป = รูปจากคลังภาพ (บีบอัด) · ช่องแนบเอกสาร = รูปหรือ PDF
  const pickRowFiles = async (
    cat: ExpenseCat,
    entryKey: number,
    list: RowList,
    rowKey: number,
  ) => {
    let added: PickedFile[] = [];
    try {
      if (list === "slipRows") {
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          quality: 0.2, // 📉 บีบอัดให้เล็กลงเหลือ 20% (ลดภาระเซิร์ฟเวอร์)
          allowsMultipleSelection: true,
          selectionLimit: 0, // 0 = ไม่จำกัด
        });
        if (result.canceled || !result.assets?.length) return;
        added = result.assets.map((a, i) => ({
          uri: a.uri,
          name: a.fileName || `slip_${Date.now()}_${i}.jpg`,
          mimeType: a.mimeType || "image/jpeg",
        }));
      } else {
        const res = await DocumentPicker.getDocumentAsync({
          type: ["image/*", "application/pdf"],
          multiple: true,
          copyToCacheDirectory: true,
        });
        if (res.canceled || !res.assets?.length) return;
        added = res.assets.map((a) => {
          const name = a.name || `file_${Date.now()}.jpg`;
          return {
            uri: a.uri,
            name,
            mimeType:
              a.mimeType ||
              (name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/jpeg"),
          };
        });
      }
    } catch (error) {
      console.log("File picker Error: ", error);
      Alert.alert(
        "เกิดข้อผิดพลาด",
        "ไม่สามารถเลือกไฟล์นี้ได้ อาจเป็นไฟล์ที่ถูกสำรองไว้ใน iCloud หรือไฟล์ไม่สมบูรณ์ กรุณาลองใหม่",
      );
      return;
    }
    updateEntry(cat, entryKey, (e) => ({
      ...e,
      [list]: e[list].map((r) =>
        r.key === rowKey ? { ...r, files: [...r.files, ...added] } : r,
      ),
    }));
  };

  const expenseTotal = EXPENSE_CATS.reduce(
    (sum, cat) =>
      expenses[cat].enabled
        ? sum + expenses[cat].entries.reduce((s, e) => s + toNum(e.amount), 0)
        : sum,
    0,
  );

  // ─────────────────────────────────────────────────────────────
  // 📋 แผนงานวันนี้ — sales_visit_API_mobile.php?action=day_plans (= Report.php?ajax=day_plans)
  // ─────────────────────────────────────────────────────────────
  const reportYmd = dateToYmd(reportDate); // วันที่ตามเวลาเครื่อง (toISOString เป็น UTC → ก่อน 7 โมงเช้าได้วันก่อน)
  const loadDayPlans = useCallback(async () => {
    if (isEditMode || !user?.id) return;
    setDayPlansLoading(true);
    try {
      const res = await axios.get(SV_API, {
        params: { action: "day_plans", user_id: user.id, date: reportYmd },
      });
      if (res.data?.status === "success") {
        setDayPlans(Array.isArray(res.data.rows) ? res.data.rows : []);
        setSvSeesAll(!!res.data.sees_all);
        setSvMe(String(res.data.me || ""));
        setDayPlansErr("");
      } else {
        setDayPlans([]);
        setDayPlansErr(res.data?.message || "โหลดแผนงานไม่สำเร็จ");
      }
    } catch (e: any) {
      console.log("❌ day_plans:", e.response?.data || e.message);
      setDayPlansErr("เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
    } finally {
      setDayPlansLoading(false);
      setDayPlansReady(true); // โหลดรอบแรกเสร็จแล้ว (รู้แล้วว่างานไหนมีรายงาน → เปิดแก้ไขแทนสร้างใหม่)
    }
  }, [isEditMode, user?.id, reportYmd]);
  const [dayPlansReady, setDayPlansReady] = useState(false);

  useFocusEffect(
    useCallback(() => {
      loadDayPlans();
    }, [loadDayPlans]),
  );

  // กลับมาแท็บ "แผนงาน" จากจัดการแผนงาน/สรุปรายคน/ลูกค้า → โหลดใหม่ ให้เห็นลำดับคิว/ลัดคิว/งานที่เพิ่ม-เอาออกล่าสุด
  //   (แท็บแผนงานดูอย่างเดียว · แก้ลำดับ/ลัดคิวได้ที่แท็บจัดการแผนงานเท่านั้น)
  const prevBoxTab = useRef(boxTab);
  useEffect(() => {
    if (boxTab === "plan" && prevBoxTab.current !== "plan") loadDayPlans();
    prevBoxTab.current = boxTab;
  }, [boxTab, loadDayPlans]);

  // มาจากปุ่ม "ถ่ายรูป" ในหน้าแผนที่เยี่ยมลูกค้า (?plan_id=) → เติมฟอร์มจากงานนั้นครั้งเดียว แล้วล้างพารามิเตอร์
  const planParam = String(params?.plan_id ?? "");
  // เติมฟอร์มจากงานในแผนด้วย id (มาจากหน้าแผนที่ / แท็บจัดการแผนงาน) · มีรายงานแล้ว = เปิดรายงานเดิมมาแก้
  const fillFromPlanId = (pid: number) => {
    const found = dayPlans.find((p) => p.id === pid);
    if (found?.rid) return editPlanReport(found);
    fillFromPlan(
      found ||
        ({ id: pid, agency: "", q: 0, place: "", who: "", detail: "", status: "", note: "", done: false, entered: "",
          rid: 0, mine: false, time: "", picked: false, plan_date: reportYmd, ptime: "", jump: null, own: true,
          missing: [], result: "" } as DayPlan),
    );
  };
  // เติมฟอร์มครั้งเดียวต่องานที่เปิดมา (หลังโหลดแผนงานของวันเสร็จรอบแรก)
  //   เดิมผูกกับ dayPlansLoading → ทุกครั้งที่โหลดแผนงานใหม่ (เช่น หลังกดบันทึก) ฟอร์มถูกล้างแล้วเติมใหม่
  //   ดูเหมือนบันทึกไม่สำเร็จ ผู้ใช้กดซ้ำจนได้รายงานซ้ำ → จำไว้ว่าเติมงานนี้ไปแล้ว ไม่เติมซ้ำ
  const filledPlanRef = useRef("");
  useEffect(() => {
    const pid = Number(planParam);
    if (!pid || dayPlansLoading || !dayPlansReady) return;
    if (filledPlanRef.current === planParam) return;
    filledPlanRef.current = planParam;
    // ถ้าเปิดฟอร์มแบบซ้อนจากระบบเยี่ยมลูกค้า ไม่แก้ route ของหน้าหลัก
    // เพื่อให้ปิดฟอร์มแล้วกลับมายังระบบเยี่ยมลูกค้าเดิมเสมอ
    if (!initialPlanId) router.setParams({ plan_id: undefined } as any);
    setBoxTab("plan");
    fillFromPlanId(pid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planParam, dayPlansLoading, dayPlansReady]);
  // พารามิเตอร์ถูกล้าง (หน้าหลัก) → เปิดงานเดิมซ้ำจากหน้าแผนที่ได้อีกครั้ง
  useEffect(() => {
    if (!planParam) filledPlanRef.current = "";
  }, [planParam]);

  // กดการ์ดงานในแผน → เติมฟอร์มจากแผน/รายงานที่ผูกไว้ (sv_plan_prefill) แล้วเลื่อนลงไปที่ฟอร์ม
  const fillFromPlan = async (p: DayPlan) => {
    if (!user?.id) return;
    setPrefillLoading(p.id);
    try {
      const res = await axios.get(SV_API, {
        params: { action: "plan_prefill", user_id: user.id, plan_id: p.id },
      });
      if (res.data?.status !== "success") {
        Alert.alert("แจ้งเตือน", res.data?.message || "ดึงข้อมูลงานในแผนไม่สำเร็จ");
        return;
      }
      const pre = res.data.prefill || {};
      const head = pre.head || {};
      const job = pre.job || {};
      resetForm();
      setTeamType(head.team_type === "bidding" ? "bidding" : "marketing");
      if (head.bidding_team_name) setBiddingTeamName(head.bidding_team_name);
      setWorkType(head.work_type === "company" ? "company" : "outside");
      setLocationInfo({
        area: head.area || "",
        province: head.province || "",
        gps: head.gps || "",
        address: "",
      });
      if (head.problem) setProblem(head.problem);
      if (head.suggestion) setSuggestion(head.suggestion);

      // โครงการ "ชื่อ (มูลค่า: 1,000 บาท)" → แยกชื่อ/มูลค่า แบบโหมดแก้ไข
      const pj = String(job.project || "");
      const vm = pj.match(/มูลค่า\s*[:\s]?\s*([\d,.]+)/i);
      let pjName = pj.replace(/[\(-]?\s*มูลค่า\s*[:\s]?\s*[\d,.]+(\s*บาท)?\)?/gi, "").trim();
      if (pjName === "-") pjName = "";
      const cust = String(job.customer || p.agency || "");
      const status = String(job.status || "");
      const known = masterCustomerList.some((c) => c.trim().toLowerCase() === cust.trim().toLowerCase());
      setWorkBoxes([
        newWorkBox({
          customer: cust,
          project: pjName,
          value: vm ? vm[1] : "",
          type: known ? "ลูกค้าเก่า" : "ลูกค้าใหม่",
          // สถานะจากแผน (เช่น Plan) ไม่ใช่สถานะงานในรายการ → ให้เลือกใหม่
          status: statusList.includes(status) || status === LOST_STATUS ? status : "",
          lost: status === LOST_STATUS,
          summary: String(job.summary || ""),
          notes: String(job.note || ""),
          biddingMembers: Array.isArray(job.members) ? job.members : [],
          filteredCustomers: customerList,
        }),
      ]);
      setDpPlan({ ...p, agency: p.agency || cust, pin: res.data.pin || null });
      // เคยกรอกงานนี้ไว้แต่ยังบันทึกไม่ได้ (เช่น ยังไม่ถึงหน้างาน) → กู้ข้อมูลที่กรอกไว้กลับมาเงียบ ๆ
      await restoreDraft(p.id);
      setFormOpen(true);
      setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(formY.current - 10, 0), animated: true }), 250);
    } catch (e: any) {
      console.log("❌ plan_prefill:", e.response?.data || e.message);
      Alert.alert("Error", "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
    } finally {
      setPrefillLoading(null);
    }
  };

  // ✏️ แก้ไขรายงานที่ผูกกับงานในแผนแล้ว → เปิดฟอร์มโหมดแก้ไขเต็มจอ (แถวรายงานรูปแบบเดียวกับ get_history)
  const [editPopup, setEditPopup] = useState<{ id: string; data: string; planId: number } | null>(null);
  const editPlanReport = async (p: DayPlan) => {
    if (!user?.id) return;
    setPrefillLoading(p.id);
    try {
      const res = await axios.get(SV_API, { params: { action: "report", user_id: user.id, id: p.rid } });
      if (res.data?.status !== "success") {
        Alert.alert("แจ้งเตือน", res.data?.message || "ไม่พบรายงาน");
        return;
      }
      setEditPopup({ id: String(p.rid), data: JSON.stringify(res.data.report), planId: p.id });
    } catch (e: any) {
      console.log("❌ report:", e.response?.data || e.message);
      Alert.alert("Error", "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
    } finally {
      setPrefillLoading(null);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // 📍 จับตำแหน่งปัจจุบันเฉพาะตอนส่งรายงาน
  // ─────────────────────────────────────────────────────────────
  // รอไม่เกิน ms มิลลิวินาที (กันแอปค้างตอน GPS อ่อน/ปิด) — คืน null ถ้าหมดเวลาหรือ error
  const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | null> =>
    Promise.race([p.catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);

  // อ่านพิกัด: ใช้ตำแหน่งล่าสุดที่มีอยู่ก่อน (เร็ว) ถ้าไม่มีค่อยจับใหม่โดยจำกัดเวลา
  const currentCoords = async (): Promise<{ lat: number; lng: number } | null> => {
    const last = await withTimeout(Location.getLastKnownPositionAsync({ maxAge: 120000 }), 1500);
    const loc =
      last ??
      (await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 6000));
    return loc ? { lat: loc.coords.latitude, lng: loc.coords.longitude } : null;
  };

  // เปิดหน้าตั้งค่าตำแหน่งที่ตั้ง (Android) หรือหน้าตั้งค่าแอป (iOS)
  const openLocationSettings = () =>
    Platform.OS === "android"
      ? Linking.sendIntent("android.settings.LOCATION_SOURCE_SETTINGS").catch(() => Linking.openSettings())
      : Linking.openSettings();

  // ก่อนบันทึกงานนอกสถานที่: ต้องได้สิทธิ์ตำแหน่ง และเปิด GPS ก่อน ถ้ายังไม่เปิดจะแจ้งให้ไปเปิดก่อนบันทึก
  const getCoordsOrPrompt = async (): Promise<{ lat: number; lng: number } | null> => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== "granted") {
      Alert.alert("ต้องอนุญาตตำแหน่ง", "กรุณาอนุญาตตำแหน่งให้ TJC GROUP ก่อนบันทึกรายงานหน้างาน", [
        { text: "ยกเลิก", style: "cancel" },
        { text: "เปิดการตั้งค่า", onPress: () => Linking.openSettings() },
      ]);
      return null;
    }
    if (!(await Location.hasServicesEnabledAsync())) {
      try {
        await Location.enableNetworkProviderAsync(); // Android: เด้งหน้าต่างให้เปิด GPS
      } catch {}
      if (!(await Location.hasServicesEnabledAsync())) {
        Alert.alert("กรุณาเปิด GPS ก่อน", "ต้องเปิดตำแหน่ง (GPS) เพื่อบันทึกรายงานหน้างาน", [
          { text: "ยกเลิก", style: "cancel" },
          { text: "ไปเปิดตำแหน่ง", onPress: () => openLocationSettings() },
        ]);
        return null;
      }
    }
    const pos = await currentCoords();
    if (!pos) Alert.alert("ยังจับตำแหน่งไม่ได้", "ลองใหม่อีกครั้ง หรือไปยังจุดที่สัญญาณ GPS ดีกว่านี้");
    return pos;
  };

  const addSitePhotos = async (fromCamera: boolean) => {
    let assets: ImagePicker.ImagePickerAsset[] = [];
    try {
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          return Alert.alert(
            "ต้องอนุญาตให้ใช้กล้อง",
            "เปิดสิทธิ์กล้องสำหรับ TJC GROUP เพื่อถ่ายรูปหน้างาน",
            perm.canAskAgain
              ? [{ text: "ตกลง" }]
              : [
                  { text: "ยกเลิก", style: "cancel" },
                  { text: "เปิดการตั้งค่า", onPress: () => Linking.openSettings() },
                ],
          );
        }
        const r = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.5 });
        if (r.canceled) return;
        assets = r.assets || [];
      } else {
        const r = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          quality: 0.5,
          allowsMultipleSelection: true,
          selectionLimit: 0,
        });
        if (r.canceled) return;
        assets = r.assets || [];
      }
    } catch (e) {
      console.log("Site photo picker error", e);
      return Alert.alert("เกิดข้อผิดพลาด", "ไม่สามารถเลือกรูปนี้ได้ กรุณาลองใหม่");
    }
    if (!assets.length) return;
    const at = nowStamp();
    setSitePhotos((prev) => [
      ...prev,
      ...assets.map((a, i) => ({
        key: `new-${Date.now()}-${i}`,
        uri: a.uri,
        at,
      })),
    ]);
  };

  const removeSitePhoto = (key: string) =>
    setSitePhotos((prev) => prev.filter((p) => p.key !== key));

  // 🔀 ได้งาน / ไม่ได้งาน — ไม่ได้งาน: สถานะ = "ไม่ได้งาน" และไม่ต้องกรอกรายละเอียดงาน
  const setBoxLost = (id: number, lost: boolean) =>
    setWorkBoxes((prev) =>
      prev.map((b) =>
        b.id === id
          ? { ...b, lost, status: lost ? LOST_STATUS : b.status === LOST_STATUS ? "" : b.status }
          : b,
      ),
    );

  // สวิตช์เดียวของทั้งรายงาน (หัว "รายละเอียดงาน" บนเว็บ) → ทุกกล่องงานเป็นได้งาน / ไม่ได้งาน พร้อมกัน
  const allLost = workBoxes.length > 0 && workBoxes.every((b) => b.lost);
  const setAllLost = (lost: boolean) =>
    setWorkBoxes((prev) =>
      prev.map((b) => ({ ...b, lost, status: lost ? LOST_STATUS : b.status === LOST_STATUS ? "" : b.status })),
    );

  // หัวข้อที่ยังไม่ได้กรอก (ชุดเดียวกับ reportOptionalMissing บนเว็บ / sv_report_missing ฝั่งเซิร์ฟเวอร์)
  const optionalMissing = (): string[] => {
    const out: string[] = [];
    const blank = (v: string) => !v.trim() || /^-+$/.test(v.trim());
    workBoxes
      .filter((b) => b.customer.trim())
      .forEach((b) => {
        if (b.lost) return;
        const m: string[] = [];
        if (blank(b.project)) m.push("ชื่อโครงการ");
        else if (!toNum(b.value)) m.push("มูลค่าโครงการ");
        if (blank(b.status)) m.push("สถานะงาน");
        if (blank(b.summary)) m.push("สรุปการเข้าพบ");
        if (!b.next) m.push("นัดหมายครั้งถัดไป");
        if (m.length) out.push(`• ${b.customer.trim()}: ${m.join(", ")}`);
      });
    // รูปถ่ายหน้างานเป็นข้อบังคับแล้ว (เช็คใน handleSubmit) — ไม่อยู่ในรายการ "บันทึกไว้ก่อนได้"
    return out;
  };

  // 💾 ร่างรายงานต่องานในแผน (เก็บในเครื่อง) — ยังไม่อยู่ในพื้นที่/ปิดฟอร์มไปก่อน ข้อมูลที่กรอกไว้ไม่หาย
  //   บันทึกอัตโนมัติระหว่างกรอก (รายงานใหม่จากการ์ดงาน) · เปิดการ์ดเดิมอีกครั้ง = กู้คืน · บันทึกสำเร็จ = ลบร่าง
  const draftKey = (pid: number) => `svReportDraft:${user?.id ?? ""}:${pid}`;
  const draftPid = !isEditMode ? dpPlan?.id ?? 0 : 0;
  useEffect(() => {
    if (!draftPid) return;
    const t = setTimeout(() => {
      const draft = {
        at: Date.now(),
        teamType,
        biddingTeamName,
        workType,
        area: locationInfo.area,
        province: locationInfo.province,
        boxes: workBoxes.map(({ filteredCustomers, showSuggestions, ...b }) => b),
        photos: sitePhotos.filter((p) => p.uri),
        daySummary,
        problem,
        suggestion,
      };
      AsyncStorage.setItem(draftKey(draftPid), JSON.stringify(draft)).catch(() => {});
    }, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftPid, teamType, biddingTeamName, workType, locationInfo.area, locationInfo.province, workBoxes, sitePhotos, daySummary, problem, suggestion]);
  /** กู้ร่างของงานนี้ (ถ้ามี · เก่ากว่า 3 วัน = ทิ้ง) → true ถ้ากู้แล้ว */
  const restoreDraft = async (pid: number) => {
    try {
      const raw = await AsyncStorage.getItem(draftKey(pid));
      if (!raw) return false;
      const d = JSON.parse(raw);
      if (!d?.at || Date.now() - d.at > 3 * 86400000) {
        AsyncStorage.removeItem(draftKey(pid)).catch(() => {});
        return false;
      }
      if (d.teamType) setTeamType(d.teamType);
      setBiddingTeamName(d.biddingTeamName || "");
      if (d.workType) setWorkType(d.workType);
      setLocationInfo((prev) => ({ ...prev, area: d.area || prev.area, province: d.province || prev.province }));
      if (Array.isArray(d.boxes) && d.boxes.length)
        setWorkBoxes(d.boxes.map((b: any) => newWorkBox({ ...b, filteredCustomers: customerList, showSuggestions: false })));
      if (Array.isArray(d.photos)) setSitePhotos(d.photos);
      setDaySummary(d.daySummary || "");
      setProblem(d.problem || "");
      setSuggestion(d.suggestion || "");
      return true;
    } catch {
      return false;
    }
  };

  // 📍 สถานที่เดิม (ของงานที่กำลังบันทึก) สำหรับปุ่ม "สถานที่เดิม" ของนัดครั้งถัดไป
  //   กรอกจากการ์ดงาน = dpPlan · แก้ไขรายงานจากการ์ด (planId) = ดึงหมุดจาก plan_prefill
  const [editBase, setEditBase] = useState<{ pin: { lat: number; lng: number } | null; place: string } | null>(null);
  useEffect(() => {
    if (dpPlan || !planId || !user?.id) return;
    let off = false;
    axios
      .get(SV_API, { params: { action: "plan_prefill", user_id: user.id, plan_id: planId } })
      .then((res) => {
        if (off || res.data?.status !== "success") return;
        const head = res.data.prefill?.head || {};
        setEditBase({ pin: res.data.pin || null, place: String(head.plan_place || head.place || "") });
      })
      .catch(() => {});
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dpPlan, planId, user?.id]);
  const basePlace = dpPlan ? { pin: dpPlan.pin ? { lat: dpPlan.pin.lat, lng: dpPlan.pin.lng } : null, place: dpPlan.place || "" } : editBase;
  const [nextPinFor, setNextPinFor] = useState<number | null>(null); // id กล่องงานที่กำลังปักหมุดสถานที่นัดใหม่
  const useSamePlace = (boxId: number) => {
    if (!basePlace || (!basePlace.pin && !basePlace.place))
      return Alert.alert("ไม่มีสถานที่เดิม", 'งานนี้ยังไม่มีสถานที่/หมุดเดิม กด "สถานที่ใหม่" เพื่อปักหมุด');
    setWorkBoxes((prev) =>
      prev.map((b) =>
        b.id === boxId ? { ...b, nextPlaceMode: "same", nextPin: basePlace.pin, nextPlace: basePlace.place || (basePlace.pin ? `${basePlace.pin.lat.toFixed(6)}, ${basePlace.pin.lng.toFixed(6)}` : "") } : b,
      ),
    );
  };

  // 📍 รีเซ็ตตำแหน่งที่จะไป: ปักหมุดของงานใหม่ (หมุดเดิมเพี้ยน) → บันทึกที่เซิร์ฟเวอร์ แล้วใช้เทียบรัศมีหน้างานทันที
  const [repinOpen, setRepinOpen] = useState(false);
  const [repinBusy, setRepinBusy] = useState(false);
  const savePlanPin = async ({ lat, lng, address }: { lat: number; lng: number; address: string }) => {
    setRepinOpen(false);
    if (!dpPlan || !user?.id) return;
    setRepinBusy(true);
    try {
      const fd = new FormData();
      fd.append("user_id", String(user.id));
      fd.append("action", "plan_set_pin");
      fd.append("plan_id", String(dpPlan.id));
      fd.append("lat", lat.toFixed(7));
      fd.append("lng", lng.toFixed(7));
      if (address) fd.append("place", address);
      const res = await axios.post(SV_API, fd, { headers: { "Content-Type": "multipart/form-data" } });
      if (res.data?.status !== "success") return Alert.alert("แจ้งเตือน", res.data?.message || "บันทึกหมุดใหม่ไม่สำเร็จ");
      setDpPlan((p) => (p ? { ...p, pin: res.data.pin, place: res.data.place || p.place } : p));
      Alert.alert("รีเซ็ตตำแหน่งแล้ว", "ใช้หมุดสถานที่ใหม่นี้แล้ว");
    } catch (e: any) {
      Alert.alert("แจ้งเตือน", e?.message || "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
    } finally {
      setRepinBusy(false);
    }
  };

  const resetForm = () => {
    setReportDate(new Date());
    setWorkType("outside");
    setLocationInfo({ area: "", province: "", gps: "", address: "" });
    setTeamType("marketing");
    setBiddingTeamName("");
    setWorkBoxes([newWorkBox({ filteredCustomers: customerList })]); // โหลดรายชื่อลูกค้าไว้เหมือนเดิม
    setExpenses(emptyExpenses());
    setLegacyExpense(false);
    setProblem("");
    setSuggestion("");
    setSitePhotos([]);
    setDaySummary("");
    setDpPlan(null);
  };

  // บันทึกได้แม้กรอกไม่ครบ (เหมือนเว็บ 2 ธ.ค. 69) — บังคับแค่ลูกค้าอย่างน้อย 1 ราย · ขาดอะไรบอกก่อนให้เลือกบันทึกเลย/กรอกต่อ
  const handleSubmit = () => {
    if (loading) return;
    if (!allLost && !workBoxes.some((b) => b.customer.trim()))
      return Alert.alert("แจ้งเตือน", "กรุณากรอกชื่อลูกค้า / หน่วยงานอย่างน้อย 1 ราย");
    if (teamType === "bidding" && !biddingTeamName.trim())
      return Alert.alert("แจ้งเตือน", "กรุณาระบุชื่อทีมประมูล");
    if (!daySummary.trim())
      return Alert.alert("แจ้งเตือน", "กรุณากรอกสรุปผลรายวันก่อนบันทึกรายงาน");
    const badNext = workBoxes.find((b) => parseNext(b.next) === null);
    if (badNext)
      return Alert.alert(
        "วันนัดหมายไม่ถูกต้อง",
        `${badNext.customer.trim() || "งาน"}: กรุณาเลือกวันนัดหมายใหม่จากปฏิทิน`,
      );
    // 📷 นอกสถานที่ = ต้องถ่ายรูปหน้างานอย่างน้อย 1 รูปก่อนบันทึก (บันทึก = เช็คอิน) · ไม่ใช่หัวข้อที่ "บันทึกไว้ก่อนได้"
    if (workType === "outside" && sitePhotos.length === 0)
      return Alert.alert("ยังไม่ได้ถ่ายรูปหน้างาน", 'กด "ถ่ายรูป" หรือ "เลือกจากคลังภาพ" ในส่วนรูปถ่ายหน้างานอย่างน้อย 1 รูปก่อนบันทึก');
    // ⏰📍 นัดครั้งถัดไป: ต้องเลือกสถานที่ (เดิม/ใหม่) · เวลาไม่บังคับ แต่ถ้ากรอกต้องถูกรูปแบบ
    //   แก้ไขรายงานเดิม = ไม่บังคับ (งานวันนัดมีสถานที่อยู่แล้ว · เลือกใหม่ = แก้ของวันนัด)
    const noPlace = !isEditMode && workBoxes.find((b) => b.next && !b.nextPlaceMode);
    if (noPlace)
      return Alert.alert("สถานที่นัดครั้งถัดไป", `${noPlace.customer.trim() || "งาน"}: กด "สถานที่เดิม" หรือ "สถานที่ใหม่" ก่อนบันทึก`);
    const badTime = workBoxes.find((b) => b.next && b.nextTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.nextTime));
    if (badTime)
      return Alert.alert("เวลานัดไม่ถูกต้อง", `${badTime.customer.trim() || "งาน"}: พิมพ์แบบ 09:30 (00:00–23:59)`);
    const missing = optionalMissing();
    if (missing.length === 0) return doSubmit();
    Alert.alert(
      "ยังกรอกไม่ครบ",
      `หัวข้อที่ยังว่าง:\n${missing.join("\n")}\n\nบันทึกไว้ก่อนได้ แล้วกลับมาแก้ไขทีหลัง`,
      [
        { text: "กรอกต่อ", style: "cancel" },
        { text: "บันทึกเลย", onPress: () => doSubmit() },
      ],
    );
  };

  const doSubmit = async () => {
    // งานนอกสถานที่ต้องมีพิกัด → ตรวจ GPS ก่อนเริ่มบันทึก (ถ้ายังไม่เปิดจะแจ้งให้เปิดก่อน)
    const outsidePos = workType === "outside" ? await getCoordsOrPrompt() : null;
    if (workType === "outside" && !outsidePos) return;
    // 📍 งานที่ปักหมุดสถานที่ไว้: ต้องอยู่ในบริเวณหน้างานจึงบันทึก (ติ๊กเข้างาน/เรียบร้อย) ได้ · แก้รายงานเดิมไม่ตรวจซ้ำ
    const pin = dpPlan?.pin;
    if (pin && !params?.edit_id) {
      if (workType !== "outside" || !outsidePos)
        return Alert.alert(
          "ต้องอยู่ที่หน้างาน",
          'งานนี้ปักหมุดสถานที่ไว้ เลือก "นอกสถานที่" และเปิดตำแหน่งที่ตั้งที่หน้างานก่อนบันทึก\n\nข้อมูลที่กรอกไว้ยังอยู่ ไม่ต้องกรอกใหม่',
        );
      const d = distM(outsidePos, pin);
      if (d > pin.radius)
        return Alert.alert(
          "ยังไม่อยู่ในบริเวณหน้างาน",
          `ตอนนี้ห่างจากหมุดสถานที่ ${d >= 1000 ? (d / 1000).toFixed(1) + " กม." : Math.round(d) + " ม."}\n` +
            `ต้องอยู่ห่างไม่เกิน ${pin.radius} ม. ไปถึงหน้างานก่อนแล้วค่อยบันทึก\n\n` +
            `ข้อมูลที่กรอกไว้ยังอยู่ ไม่ต้องกรอกใหม่ (ปิดฟอร์มแล้วเปิดงานนี้อีกครั้งก็กู้กลับมาให้)`,
        );
    }
    setLoading(true);
    const postData = new FormData();
    let submittedCoords: { lat: number; lng: number } | null = null;
    if (user?.id) postData.append("user_id", String(user.id));

    // 1. ถ้าเป็นการแก้ไข ให้ส่ง edit_id ไปด้วย
    if (params?.edit_id) {
      postData.append("edit_id", params.edit_id as string);
    }

    // 2. ส่งแค่ชื่อผู้รายงานคนเดียวตามที่ต้องการ
    postData.append("reporter_name", user?.fullname || "");

    // 3. คงค่า team_type และ bidding_team_name ไว้เพื่อให้ backend ทำงานต่อได้
    postData.append("team_type", teamType);
    if (teamType === "bidding") {
      postData.append("bidding_team_name", biddingTeamName.trim());
    }

    postData.append("report_date", reportYmd);
    postData.append("work_type", workType);
    // แผนงานฝ่ายขายอ่านผลลัพธ์จาก result (won/lost) แยกจาก job_status[]
    // หากไม่ส่งฟิลด์นี้ เซิร์ฟเวอร์จะใช้ค่าเริ่มต้นเป็น won
    postData.append("result", allLost ? "lost" : "won");

    if (workType === "company") {
      postData.append("area_zone", "เข้าบริษัท (สำนักงาน)");
      postData.append("province", "กรุงเทพมหานคร");
      postData.append("gps", "Office");
      postData.append("gps_address", "สำนักงานใหญ่");
    } else {
      // จับพิกัดปัจจุบันเมื่อกดส่ง ไม่ต้องให้ผู้ใช้กรอกพิกัดหรือที่อยู่เอง
      const pos = outsidePos;
      submittedCoords = pos;
      const gps = pos ? `${pos.lat.toFixed(6)}, ${pos.lng.toFixed(6)}` : "";
      let address = "";
      if (pos) {
        // แปลงพิกัดเป็นที่อยู่แบบจำกัดเวลา ถ้าช้าหรือพลาดก็บันทึกต่อได้โดยไม่มีที่อยู่
        const places = await withTimeout(
          Location.reverseGeocodeAsync({ latitude: pos.lat, longitude: pos.lng }),
          4000,
        );
        if (places && places.length > 0)
          address = `${places[0].name || ""} ${places[0].street || ""} ${places[0].subregion || ""}`.replace(/\s+/g, " ").trim();
      }
      setLocationInfo((prev) => ({ ...prev, gps, address }));
      postData.append("area_zone", locationInfo.area);
      postData.append("province", locationInfo.province);
      postData.append("gps", gps);
      postData.append("gps_address", address);
    }

    // 📍 สถานที่นัดที่เป็นแค่ตัวเลขพิกัด → หาชื่อสถานที่จากหมุดก่อนบันทึก (เว็บ/แอปจะแสดงเป็นชื่อสถานที่)
    const nextPlaces = await Promise.all(
      workBoxes.map(async (box) => {
        const p = box.nextPlace;
        // สถานที่เดิม = ให้เซิร์ฟเวอร์ใช้ชื่อสถานที่ของงานเดิม (หมุดจุดเดียวกัน) · หาเองเฉพาะสถานที่ใหม่
        if (box.nextPlaceMode === "same" || !box.nextPin || !/^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(p || "")) return p;
        try {
          const a = (await Location.reverseGeocodeAsync({ latitude: box.nextPin.lat, longitude: box.nextPin.lng }))?.[0];
          const parts = a
            ? [a.name, a.street && a.street !== a.name ? a.street : "", a.district, a.subregion, a.city, a.region]
                .map((x) => String(x || "").trim())
                .filter(Boolean)
            : [];
          return Array.from(new Set(parts)).join(" ") || p;
        } catch {
          return p;
        }
      }),
    );

    workBoxes.forEach((box, i) => {
      // ไม่ได้งาน = สถานะ "ไม่ได้งาน" และไม่ส่งรายละเอียดงาน (ช่องถูกซ่อน เหมือนเว็บ)
      // ฝั่งเซิร์ฟเวอร์ใช้ชื่อลูกค้าเป็นตัวจับคู่กับ job_status[]
      // จึงต้องส่งชื่อเดิมไว้แม้เลือก "ไม่ได้งาน" เพื่อไม่ให้ผลถูกตีความเป็น "ได้งาน"
      postData.append("work_result[]", box.customer);
      // ไม่ได้งาน = ส่งรายละเอียดงานครบเหมือนได้งาน ต่างกันแค่สถานะงาน
      postData.append("project_name[]", box.project);
      postData.append("project_value[]", box.value);
      postData.append("job_status[]", box.lost ? LOST_STATUS : box.status);
      postData.append("visit_summary[]", box.summary);
      postData.append("additional_notes[]", "");
      postData.append("next_appointment[]", parseNext(box.next) || "");
      // ⏰📍 เวลา + สถานที่นัดครั้งถัดไป → งานในแผนวันนัด (ลำดับเดียวกับ next_appointment[])
      const nx = !!box.next;
      postData.append("next_time[]", nx ? box.nextTime : "");
      postData.append("next_place[]", nx ? nextPlaces[i] : "");
      postData.append("next_lat[]", nx && box.nextPin ? box.nextPin.lat.toFixed(7) : "");
      postData.append("next_lng[]", nx && box.nextPin ? box.nextPin.lng.toFixed(7) : "");
      postData.append(`customer_type_${i + 1}`, box.type);

      if (teamType === "bidding") {
        box.biddingMembers.forEach((m) => {
          postData.append(`bidding_members[${i}][]`, m);
        });
      }
    });

    // 💰 ค่าใช้จ่าย — แต่ละรอบ/รายการ = 1 กล่อง (รูปแบบเดียวกับ Report.php)
    //   ยอด: fuel_cost[] / accommodation_cost[] / other_cost[] + other_cost_detail[] เรียงตามกล่อง
    //   ไฟล์: doc_cat[i] / doc_type[i] / doc_entry[i] / doc_files[i][] · ไฟล์เดิม: existing_doc[] + existing_doc_entry[]
    //   doc_entry = ลำดับกล่องที่ส่ง → เซิร์ฟเวอร์ผูกเป็นรอบของเอกสาร
    // expense_docs_sent บอกเซิร์ฟเวอร์ว่าแอปรุ่นนี้ส่งรายการเอกสารครบ — แอปรุ่นเก่าไม่ส่ง จึงไม่ไปลบเอกสารเดิม
    postData.append("expense_docs_sent", "1");
    const AMOUNT_FIELD: Record<ExpenseCat, string> = {
      fuel: "fuel_cost[]",
      hotel: "accommodation_cost[]",
      other: "other_cost[]",
    };
    const keptFuelLegacy: string[] = [];
    let docIdx = 0;
    EXPENSE_CATS.forEach((cat) => {
      if (!expenses[cat].enabled) return;
      // กล่องที่ว่างทั้งหมด (ไม่มียอด รายละเอียด หรือไฟล์) ไม่ต้องส่ง
      const sent = expenses[cat].entries.filter(
        (e) =>
          e.amount.trim() !== "" ||
          e.detail.trim() !== "" ||
          e.existing.length > 0 ||
          e.legacy.length > 0 ||
          [...e.slipRows, ...e.docRows].some((r) => r.files.length > 0),
      );
      sent.forEach((e, entryIdx) => {
        postData.append(AMOUNT_FIELD[cat], e.amount.replace(/,/g, "").trim() || "0");
        if (cat === "other") postData.append("other_cost_detail[]", e.detail.trim());
        if (cat === "fuel") keptFuelLegacy.push(...e.legacy);
        e.existing.forEach((d) => {
          postData.append("existing_doc[]", d.file);
          postData.append("existing_doc_entry[]", String(entryIdx));
        });
        [...e.slipRows, ...e.docRows].forEach((row) => {
          if (row.files.length === 0) return;
          const i = docIdx++;
          postData.append(`doc_cat[${i}]`, cat);
          postData.append(`doc_type[${i}]`, row.type);
          postData.append(`doc_entry[${i}]`, String(entryIdx));
          row.files.forEach((f) =>
            postData.append(`doc_files[${i}][]`, {
              uri: f.uri,
              name: f.name,
              type: f.mimeType,
            } as any),
          );
        });
      });
    });
    // สลิปค่าน้ำมันรูปแบบเดิม (คอลัมน์ fuel_receipt) ที่ยังเก็บไว้
    if (expenses.fuel.enabled) {
      postData.append("kept_fuel_receipts", JSON.stringify(keptFuelLegacy));
    }

    postData.append("problem", problem);
    postData.append("suggestion", suggestion);

    // 📝 สรุปการเข้าพบรายวัน · 📷 รูปถ่ายหน้างาน (รูปเดิมที่เก็บไว้ + รูปใหม่พร้อมพิกัด) · 📋 งานในแผนที่กรอก
    postData.append("day_summary", daySummary);
    postData.append("site_photos_sent", "1");
    sitePhotos.forEach((p, i) => {
      if (p.file) {
        postData.append("keep_site_photo[]", p.file);
        return;
      }
      postData.append("site_photo_file[]", {
        uri: p.uri,
        name: `site_${Date.now()}_${i}.jpg`,
        type: "image/jpeg",
      } as any);
      postData.append("site_photo_lat[]", p.lat !== undefined ? String(p.lat) : submittedCoords ? String(submittedCoords.lat) : "");
      postData.append("site_photo_lng[]", p.lng !== undefined ? String(p.lng) : submittedCoords ? String(submittedCoords.lng) : "");
      postData.append("site_photo_at[]", p.at);
    });
    // ตอนแก้ไขรายงานจากการ์ดแผนงาน dpPlan จะไม่ได้ถูกสร้างใหม่
    // จึงใช้ planId ที่ส่งมาจากการ์ดเดิม เพื่อให้เซิร์ฟเวอร์อัปเดตผล won/lost ของแผนนั้น
    const linkedPlanId = dpPlan?.id ?? planId;
    if (linkedPlanId) postData.append("dp_plan_id", String(linkedPlanId));

    try {
      const res = await axios.post(
        `${API_BASE}/api_mobile.php?action=submit_report`,
        postData,
        { headers: { "Content-Type": "multipart/form-data" } },
      );
      if (res.data.status === "success") {
        DeviceEventEmitter.emit(SALES_VISIT_REFRESH_EVENT);
        if (linkedPlanId) AsyncStorage.removeItem(draftKey(linkedPlanId)).catch(() => {}); // บันทึกแล้ว = ไม่ต้องเก็บร่าง
        Alert.alert("สำเร็จ", "บันทึกเรียบร้อย", [
          {
            text: "ตกลง",
            onPress: () => {
              resetForm();
              if (onClose) onClose(true); // แก้ไขจากหน้าประวัติ → ปิดป๊อปอัป กลับหน้าประวัติ
              else if (isEditMode) router.replace("/(tabs)/Profile");
              else {
                // รายงานใหม่ → อยู่หน้ารายงานต่อ (เหมือนเว็บ) · ปิดฟอร์ม แล้วโหลดแผนงานวันนี้ใหม่ให้เห็นสถานะล่าสุด
                setFormOpen(false);
                loadDayPlans();
                scrollRef.current?.scrollTo({ y: 0, animated: true });
              }
            },
          },
        ]);
      } else if (res.data.code === "out_of_area") {
        // ยังไม่ถึงหน้างาน: ข้อมูลในฟอร์มยังอยู่ + เก็บร่างไว้แล้ว → ไปถึงหน้างานแล้วกดบันทึกใหม่ได้เลย
        Alert.alert("ยังไม่อยู่ในบริเวณหน้างาน", `${res.data.message}\n\nข้อมูลที่กรอกไว้ยังอยู่ ไม่ต้องกรอกใหม่`);
      } else {
        // เพิ่มบรรทัดนี้ เพื่อโชว์ข้อความจาก PHP แบบเต็มๆ
        Alert.alert("เซิร์ฟเวอร์แจ้งเตือน", res.data.message || "เกิดข้อผิดพลาดจากฐานข้อมูล");
      }
    } catch (e: any) {
      console.log("🔥 PHP Error Details:", e.response?.data || e.message);
      Alert.alert("Error", "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  };

  // 🖼️ รูปย่อของไฟล์ (รูป = ภาพจริง · ไฟล์อื่น = ไอคอน + นามสกุล) พร้อมปุ่ม ✕ (ถ้าลบได้)
  const renderThumb = (
    key: string,
    opts: { uri?: string; name: string; onOpen?: () => void; onRemove?: () => void },
  ) => (
    <View key={key} style={styles.slipThumbWrap}>
      <TouchableOpacity activeOpacity={0.8} onPress={opts.onOpen} disabled={!opts.onOpen}>
        {opts.uri && isImageFile(opts.name) ? (
          <Image source={{ uri: opts.uri }} style={styles.slipThumb} />
        ) : (
          <View style={[styles.slipThumb, styles.fileThumb]}>
            <Ionicons name="document-text" size={22} color="#dc2626" />
            <Text style={styles.fileThumbExt} numberOfLines={1}>
              {fileExt(opts.name)}
            </Text>
          </View>
        )}
      </TouchableOpacity>
      {opts.onRemove && (
        <TouchableOpacity style={styles.slipThumbDel} onPress={opts.onRemove} hitSlop={8}>
          <Ionicons name="close" size={12} color="#fff" />
        </TouchableOpacity>
      )}
    </View>
  );

  const openUpload = (file: string) =>
    Linking.openURL(withPass(`${IMG_BASE_URL}/${encodeURIComponent(file)}`));

  // 📎 ส่วน "สลิป" หรือ "แนบเอกสาร" ในกล่องรอบ (หน้าตาเหมือนฟอร์มเว็บ Report.php)
  const renderRowSection = (cat: ExpenseCat, entry: ExpenseEntry, list: RowList) => {
    const isSlip = list === "slipRows";
    const rows = entry[list];
    // ไฟล์เดิมของกล่อง: ประเภทสลิปโอนเงินแสดงในส่วนสลิป · ประเภทอื่นแสดงในส่วนแนบเอกสาร
    const existing = entry.existing.filter((d) => (d.type === "slip") === isSlip);
    const legacy = isSlip ? entry.legacy : [];
    const pickLabel = isSlip ? "เลือกสลิป" : "เลือกไฟล์";
    return (
      <View style={styles.secWrap}>
        <View style={styles.secHead}>
          <View style={styles.docBoxTitleRow}>
            <Ionicons
              name={isSlip ? "receipt" : "attach"}
              size={15}
              color="#34506b"
            />
            <Text style={styles.docBoxTitle}>{isSlip ? "สลิป" : "แนบเอกสาร"}</Text>
          </View>
          <TouchableOpacity
            style={styles.secAddBtn}
            onPress={() => addRow(cat, entry.key, list)}
          >
            <Text style={styles.secAddBtnText}>
              {isSlip ? "+ เพิ่มสลิป" : "+ เพิ่มเอกสาร"}
            </Text>
          </TouchableOpacity>
        </View>

        {(existing.length > 0 || legacy.length > 0) && (
          <View style={styles.thumbWrap}>
            {legacy.map((f, i) =>
              renderThumb(`legacy-${f}-${i}`, {
                uri: withPass(`${IMG_BASE_URL}/${encodeURIComponent(f)}`),
                name: f,
                onOpen: () => openUpload(f),
                onRemove:
                  cat === "fuel" ? () => removeLegacy(cat, entry.key, f) : undefined,
              }),
            )}
            {existing.map((d) =>
              renderThumb(`doc-${d.file}`, {
                uri: withPass(`${IMG_BASE_URL}/${encodeURIComponent(d.file)}`),
                name: d.file,
                onOpen: () => openUpload(d.file),
                onRemove: () => removeExistingDoc(cat, entry.key, d.file),
              }),
            )}
          </View>
        )}

        {rows.length > 0 && (
          <View style={styles.docRowsWrap}>
            {rows.map((row) => {
              const n = row.files.length;
              return (
                <View key={row.key} style={{ gap: 8 }}>
                  <View style={styles.docRow}>
                    <TouchableOpacity
                      style={styles.docTypeSelect}
                      onPress={() =>
                        setDocTypePicker({ cat, entryKey: entry.key, list, rowKey: row.key })
                      }
                    >
                      <Text style={styles.docTypeText} numberOfLines={1}>
                        {DOC_TYPE_LABEL[row.type]}
                      </Text>
                      <Ionicons name="chevron-down" size={16} color="#34506b" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.docPick, n > 0 && styles.docPickActive]}
                      onPress={() => pickRowFiles(cat, entry.key, list, row.key)}
                    >
                      <Ionicons
                        name={n > 0 ? "add-circle" : "cloud-upload-outline"}
                        size={16}
                        color={n > 0 ? "#166534" : "#34506b"}
                      />
                      <Text
                        style={[styles.docPickText, n > 0 && { color: "#166534" }]}
                        numberOfLines={1}
                      >
                        {n === 0 ? pickLabel : `เลือกแล้ว ${n} ไฟล์ · กดเพื่อเพิ่ม`}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.docDelBtn}
                      onPress={() => removeRow(cat, entry.key, list, row.key)}
                    >
                      <Ionicons name="trash" size={16} color="#dc2626" />
                    </TouchableOpacity>
                  </View>
                  {n > 0 && (
                    <View style={styles.thumbWrap}>
                      {row.files.map((f, i) =>
                        renderThumb(`${row.key}-${i}`, {
                          uri: f.uri,
                          name: f.name,
                          onRemove: () =>
                            removePickedFile(cat, entry.key, list, row.key, i),
                        }),
                      )}
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </View>
    );
  };

  // 📦 กล่องรอบ/รายการ 1 กล่อง: หัว "รอบ N" + ปุ่มลบ · ยอดเงิน · สลิป · แนบเอกสาร
  const renderEntry = (cat: ExpenseCat, entry: ExpenseEntry, idx: number) => (
    <View key={entry.key} style={styles.entryBox}>
      <View style={styles.entryHead}>
        <Text style={styles.entryTitle}>
          {ENTRY_LABEL[cat]} {idx + 1}
        </Text>
        <TouchableOpacity
          style={styles.entryDelBtn}
          onPress={() => removeEntry(cat, entry.key)}
          hitSlop={6}
        >
          <Ionicons name="trash" size={15} color="#0b2540" />
        </TouchableOpacity>
      </View>
      {cat === "other" && (
        <TextInput
          style={styles.expInput}
          placeholder="รายละเอียด"
          placeholderTextColor="#8796a5"
          value={entry.detail}
          onChangeText={(t) => updateEntry(cat, entry.key, (e) => ({ ...e, detail: t }))}
        />
      )}
      <TextInput
        style={styles.expInput}
        placeholder="บาท"
        placeholderTextColor="#8796a5"
        keyboardType="decimal-pad"
        value={entry.amount}
        onChangeText={(t) => updateEntry(cat, entry.key, (e) => ({ ...e, amount: t }))}
      />
      {renderRowSection(cat, entry, "slipRows")}
      {renderRowSection(cat, entry, "docRows")}
    </View>
  );

  const renderEntries = (cat: ExpenseCat) => (
    <>
      {expenses[cat].entries.map((e, i) => renderEntry(cat, e, i))}
      <TouchableOpacity
        style={styles.addEntryBtn}
        onPress={() => addEntry(cat)}
        activeOpacity={0.7}
      >
        <Ionicons name="add-circle" size={22} color="#2563eb" />
        <Text style={styles.addEntryBtnText}>
          {cat === "fuel" ? "เพิ่มรอบ" : "เพิ่มรายการ"}
        </Text>
      </TouchableOpacity>
    </>
  );


  // 📋 แผงแผนงานวันนี้ — หน้าตาเดียวกับกล่องบนเว็บ Report.php
  //   แท็บ (แผนงาน / จัดการแผนงาน / สรุปรายคน / ลูกค้า) · หัว "x งาน · เรียบร้อย · เหลือ" · การ์ดเลขคิววงกลมส้ม
  //   ชิป: สถานะ · จากแผน d/m/yy · บันทึกรายงานแล้ว · ได้งาน/ไม่ได้งาน · ลัดคิว · ยังไม่ได้กรอก (n) · 👁 ดูรายงาน · ถ่ายรูป
  // แผนของวันนี้: เรียบร้อย/มีรายงาน เฉพาะรายงานที่บันทึกในวันนี้ นัดหมายวันถัดไปจะเป็นฟอร์มว่าง
  const dayPlansView = useMemo(
    () =>
      dayPlans.map((p) => {
        // รายการที่ย้ายมาจากวันอื่น: สถานะเรียบร้อยของวันเดิมไม่ติดมาที่วันนี้
        if (p.plan_date && p.plan_date !== reportYmd) return { ...p, rid: 0, done: false, entered: "" };
        if (dayRidsFor !== reportYmd) return p; // ยังโหลดรายงานของวันนี้ไม่เสร็จ
        const linked = p.rid > 0 && dayRids.has(p.rid);
        return { ...p, rid: linked ? p.rid : 0, done: p.done || linked };
      }),
    [dayPlans, dayRids, dayRidsFor, reportYmd],
  );
  const planWhoList = Array.from(new Set(dayPlansView.map((p) => p.who)));
  const shownPlans = dayPlansView.filter((p) => !svSeesAll || !planWho || p.who === planWho);
  const nowHm = (() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  })();
  const isToday = reportYmd === dateToYmd(new Date());
  const shortThai = (ymd: string) => {
    const [y, m, d] = String(ymd || "").split("-").map(Number);
    return y ? `${d}/${m}/${String(y + 543).slice(-2)}` : "";
  };
  // แผนที่ = เมนูย่อย "แผนที่เยี่ยมลูกค้า" แยกต่างหาก (เหมือนเว็บ: ลิงก์ "ไปหน้าแผนงาน") · แท็บอื่นสลับในหน้านี้
  const openVisitTab = (tab: SalesVisitTab) =>
    tab === "map" ? router.push("/(tabs)/sales_visit_map" as any) : setBoxTab(tab);
  const BOX_TABS: TabDef<"plan" | SalesVisitTab>[] = [
    { k: "plan", icon: "clipboard", label: "แผนงาน" },
    { k: "plans", icon: "list", label: "จัดการแผนงาน" },
    { k: "expense", icon: "receipt", label: "เบิกค่าใช้จ่าย" },
    { k: "summary", icon: "stats-chart", label: "สรุปรายคน" },
    { k: "customers", icon: "person", label: "ลูกค้า" },
  ];
  // กดค้างที่แท็บ = จัดลำดับ (จำไว้ในเครื่อง เหมือนเว็บ) · แถบเลื่อนแนวนอนได้ ชื่อแท็บไม่ถูกตัด
  const renderBoxTabs = () => (
    <View style={{ marginBottom: 12 }}>
      <ReorderTabs storageKey="svTabOrder:report" tabs={BOX_TABS} value={boxTab} onChange={setBoxTab} />
    </View>
  );

  // 👁 ดูรายงานที่บันทึกแล้ว (เหมือนป๊อปอัป report_view บนเว็บ)
  const [viewRep, setViewRep] = useState<any | null>(null);
  const [viewPlan, setViewPlan] = useState<DayPlan | null>(null);
  const [viewOpen, setViewOpen] = useState(false);
  const openReportView = async (p: DayPlan) => {
    if (!user?.id || !p.rid) return;
    setViewPlan(p);
    setViewRep(null);
    setViewOpen(true); // เปิดป๊อปอัปทันที (มีสปินเนอร์ระหว่างโหลด)
    setPrefillLoading(p.id);
    try {
      const res = await axios.get(SV_API, { params: { action: "report", user_id: user.id, id: p.rid } });
      if (res.data?.status === "success") setViewRep(res.data.report);
      else {
        setViewOpen(false);
        Alert.alert("แจ้งเตือน", res.data?.message || "ไม่พบรายงาน");
      }
    } catch (e: any) {
      console.log("❌ report view:", e.response?.data || e.message);
      setViewOpen(false);
      Alert.alert("Error", "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
    } finally {
      setPrefillLoading(null);
    }
  };

  // การ์ดงานในแผน — ใช้ PlanCard ตัวเดียวกับหน้าแผนที่เยี่ยมลูกค้า (หน้าตาเหมือนเว็บ)
  const renderPlanCard = (p: DayPlan, idx: number) => {
    const late = !p.done && !p.entered && !!p.ptime && isToday && p.ptime.slice(0, 5) < nowHm;
    // ทุกการ์ดแสดงปุ่มถ่ายรูปและดูรายละเอียด (รวมโหมดดูอย่างเดียว) · มีรายงานแล้ว = ถ่ายรูปเปิดรายงานเดิมมาแก้ (เหมือนเว็บ edit_id)
    const busy = prefillLoading === p.id;
    // ป้ายสถานะ · งานที่ปักหมุด: เช็คอินในรัศมี = "ถึงจุดหน้างานแล้ว" · ยังไม่ถึง = บอกระยะเช็คอินที่ใกล้สุด
    const enteredAt = p.entered && p.entered !== "-" ? " " + p.entered : "";
    const st: { kind: "done" | "entered" | "pending"; text: string } = p.done
      ? { kind: "done", text: `เรียบร้อย${p.time ? " " + p.time : ""}` }
      : p.entered && p.at_site
        ? { kind: "entered", text: `ถึงจุดหน้างานแล้ว${enteredAt}` }
        : p.entered
          ? { kind: "entered", text: `เข้าหน้างานแล้ว${enteredAt}` }
          : p.site_dist != null
            ? {
                kind: "pending",
                text: `ยังไม่ถึงหน้างาน (ห่าง ${p.site_dist >= 1000 ? (p.site_dist / 1000).toFixed(1) + " กม." : p.site_dist + " ม."})`,
              }
            : { kind: "pending", text: "ยังไม่ได้ไป" };
    const showDetail = () => {
      if (p.rid > 0) return openReportView(p);
      const lines = [
        p.agency && `หน่วยงาน: ${p.agency}`,
        p.place && `สถานที่: ${p.place}`,
        p.ptime && `เวลานัด: ${p.ptime.slice(0, 5)}`,
        (p.note || p.detail) && `รายละเอียด: ${p.note || p.detail}`,
        `สถานะ: ${st.text}`,
      ].filter(Boolean);
      Alert.alert("รายละเอียดงาน", lines.join("\n"));
    };
    return (
      <PlanCard
        key={p.id}
        q={p.q || idx + 1}
        agency={p.agency}
        sub={p.note || p.detail || "--"}
        place={p.place}
        ptime={p.ptime}
        late={late}
        status={st}
        fromPlan={p.picked && p.plan_date !== reportYmd ? p.plan_date : ""}
        hasReport={p.rid > 0}
        result={p.result}
        jump={p.jump as any}
        missing={p.missing}
        active={dpPlan?.id === p.id}
        right={
          <>
            <TouchableOpacity style={styles.wEye} onPress={showDetail} disabled={prefillLoading !== null}>
              <Ionicons name="eye" size={17} color="#34506b" />
            </TouchableOpacity>
            {/* งานที่เรียบร้อยแล้วห้ามแก้ไข/ถ่ายรูปเพิ่ม */}
            {!p.done && (
              <TouchableOpacity
                style={styles.wPhoto}
                onPress={() => (p.rid > 0 ? editPlanReport(p) : fillFromPlan(p))}
                disabled={prefillLoading !== null}
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#34506b" />
                ) : (
                  <>
                    <Ionicons name="camera" size={14} color="#34506b" />
                    <Text style={styles.wPhotoText}>{p.rid > 0 ? "แก้ไข" : "ถ่ายรูป"}</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </>
        }
      />
    );
  };

  const doneN = shownPlans.filter((p) => p.done).length;
  const renderDayPlans = () => (
    <View style={[styles.card, styles.wBox]}>
      {/* แท็บเหมือนเว็บ — สลับในหน้านี้ ไม่เปลี่ยนเมนู */}
      {renderBoxTabs()}

      <View style={styles.wHead}>
        <Text style={styles.wHeadTitle}>
          แผนงานวันนี้{" "}
          <Text style={styles.wHeadSub}>
            {shownPlans.length} งาน · เรียบร้อย {doneN} · เหลือ {shownPlans.length - doneN}
          </Text>
        </Text>
        <TouchableOpacity onPress={() => openVisitTab("map")} hitSlop={6}>
          <Text style={styles.wLink}>🗺️ ไปหน้าแผนงาน</Text>
        </TouchableOpacity>
      </View>

      {/* แอดมิน: ดรอปดาวน์ "ทั้งทีม" / เลือกพนักงานเพื่อดูแผนงาน */}
      {svSeesAll && planWhoList.length > 0 && (
        <View style={{ marginTop: 6, marginBottom: 4 }}>
          <PersonPicker
            people={planWhoList.map((w) => ({ name: w, count: dayPlans.filter((p) => p.who === w).length }))}
            value={planWho}
            onChange={setPlanWho}
          />
        </View>
      )}

      <View style={[styles.wHead, { marginTop: 6, marginBottom: 10 }]}>
        <Text style={styles.wHeadSub}>👁 ดูอย่างเดียว · ลำดับตามแผน</Text>
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <TouchableOpacity onPress={loadDayPlans} hitSlop={8} disabled={dayPlansLoading}>
            {dayPlansLoading ? (
              <ActivityIndicator size="small" color={PRIMARY_COLOR} />
            ) : (
              <Ionicons name="refresh" size={18} color={COLORS.slate} />
            )}
          </TouchableOpacity>
          <TouchableOpacity style={styles.wEditBtn} onPress={() => openVisitTab("plans")}>
            <Ionicons name="pencil" size={13} color="#1d5fd6" />
            <Text style={styles.wEditText}>แก้ไขแผนงาน</Text>
          </TouchableOpacity>
        </View>
      </View>

      {!!dayPlansErr && <Text style={[styles.planHint, { color: COLORS.red }]}>{dayPlansErr}</Text>}
      {!dayPlansErr && !dayPlansLoading && shownPlans.length === 0 && (
        <Text style={styles.planHint}>ไม่มีงานในแผนของวันนี้</Text>
      )}

      {shownPlans.map((p, i) => {
        // หัวกลุ่มรายคน (แอดมินเห็นหลายคน) — "x งาน · เรียบร้อย y"
        const head = svSeesAll && (i === 0 || shownPlans[i - 1].who !== p.who);
        const mine = shownPlans.filter((x) => x.who === p.who);
        return (
          <React.Fragment key={p.id}>
            {head && (
              <PersonHead
                name={p.who}
                me={p.who === svMe}
                right={`${mine.length} งาน · เรียบร้อย ${mine.filter((x) => x.done).length}`}
              />
            )}
            {renderPlanCard(p, i)}
          </React.Fragment>
        );
      })}

      <TouchableOpacity
        style={[styles.wOffPlan, formOpen && !dpPlan && { borderColor: PRIMARY_COLOR, backgroundColor: "#e6f1fb" }]}
        onPress={() => {
          resetForm();
          setFormOpen(true);
          setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(formY.current - 10, 0), animated: true }), 200);
        }}
      >
        <Ionicons name="add" size={16} color="#0b2540" />
        <Text style={styles.wOffPlanText}>กรอกรายงานงานนอกแผน</Text>
      </TouchableOpacity>

      {/* 👁 รายงานที่บันทึกแล้ว */}
      <ReportViewer
        visible={viewOpen}
        report={viewRep}
        loading={viewOpen && !viewRep}
        planTitle={viewPlan?.agency}
        planPlace={viewPlan?.place}
        planDetail={viewPlan?.note || viewPlan?.detail}
        done={!!viewPlan?.done}
        onClose={() => setViewOpen(false)}
      />
    </View>
  );

  const currentPickerType = docTypePicker
    ? expenses[docTypePicker.cat].entries
        .find((e) => e.key === docTypePicker.entryKey)
        ?.[docTypePicker.list].find((r) => r.key === docTypePicker.rowKey)?.type
    : undefined;

  // 💰 กล่องเบิกค่าใช้จ่าย (ชุดเดิมทุกอย่าง) — ใช้ทั้งในแท็บ "เบิกค่าใช้จ่าย" และในฟอร์มแก้ไขรายงาน
  const renderExpenseSection = () => (
    <>
    {/* --- 3. ค่าใช้จ่าย --- */}
    <View style={[styles.card, { marginTop: 15, zIndex: 0 }]}>
      <SectionHeader
        icon="receipt-outline"
        title="เบิกค่าใช้จ่าย"
        color="#e17055"
      />

      {/* ⛽ ค่าน้ำมัน — แยกเป็นรอบ */}
      <ExpenseCard
        icon="gas-station"
        title="ค่าน้ำมัน"
        enabled={expenses.fuel.enabled}
        onToggle={() => toggleExpense("fuel")}
      >
        {renderEntries("fuel")}
      </ExpenseCard>

      {/* 🏨 ค่าที่พัก */}
      <ExpenseCard
        icon="office-building"
        title="ค่าที่พัก"
        enabled={expenses.hotel.enabled}
        onToggle={() => toggleExpense("hotel")}
      >
        {renderEntries("hotel")}
      </ExpenseCard>

      {/* 🧩 อื่นๆ */}
      <ExpenseCard
        icon="dots-horizontal"
        title="อื่นๆ"
        enabled={expenses.other.enabled}
        onToggle={() => toggleExpense("other")}
      >
        {renderEntries("other")}
      </ExpenseCard>

      {/* 💰 รวม */}
      <LinearGradient
        colors={["#0047b3", "#0a84ff"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.totalBar}
      >
        <Text style={styles.totalBarText}>รวม:</Text>
        <Text style={styles.totalBarAmount}>
          {expenseTotal.toLocaleString("en-US", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
        </Text>
        <Text style={styles.totalBarText}>บาท</Text>
      </LinearGradient>
    </View>

    {/* 📎 เลือกประเภทเอกสาร */}
    <Modal
      visible={!!docTypePicker}
      transparent
      animationType="fade"
      onRequestClose={() => setDocTypePicker(null)}
    >
      <Pressable
        style={styles.docTypeOverlay}
        onPress={() => setDocTypePicker(null)}
      >
        <View style={styles.docTypeSheet}>
          <Text style={styles.docTypeSheetTitle}>ประเภทเอกสาร</Text>
          {DOC_TYPES.map((opt) => {
            const active = currentPickerType === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                style={styles.docTypeOption}
                onPress={() => {
                  if (docTypePicker)
                    setRowType(
                      docTypePicker.cat,
                      docTypePicker.entryKey,
                      docTypePicker.list,
                      docTypePicker.rowKey,
                      opt.key,
                    );
                  setDocTypePicker(null);
                }}
              >
                <Text
                  style={[
                    styles.docTypeOptionText,
                    active && { color: "#2563eb", fontWeight: "700" },
                  ]}
                >
                  {opt.label}
                </Text>
                {active && (
                  <Ionicons name="checkmark" size={18} color="#2563eb" />
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      </Pressable>
    </Modal>
    </>
  );

  // ฟอร์มนี้เปิดเป็นป๊อปอัป (จากปุ่มถ่ายรูปในหน้าระบบเยี่ยมลูกค้า) แต่งานมีรายงานแล้ว → แสดงฟอร์มแก้ไขรายงาน "แทนที่" ฟอร์มนี้
  //   (iOS: ป๊อปอัปแก้ไขซ้อนบนฟอร์มกรอกรายงาน 2 ชั้น → บันทึกสับสนจนบันทึกไม่ได้) · ปิด/บันทึก = ปิดป๊อปอัปทั้งชุด
  if (onClose && editPopup) {
    return (
      <WriteReportScreen
        key={`edit-${editPopup.id}`}
        editId={editPopup.id}
        editData={editPopup.data}
        planId={editPopup.planId}
        onClose={(saved) => {
          setEditPopup(null);
          onClose(saved);
        }}
      />
    );
  }

  return (
    // ป๊อปอัปเต็มจอ (Modal): SafeAreaView ใน Modal ได้ระยะรอยบาก/แถบสถานะเป็น 0 บางเครื่อง (เช่น iPhone 11 / Android edge-to-edge)
    //   → ปุ่มปิดไปทับเวลา · ใช้ระยะจริงของเครื่องจาก useSafeAreaInsets แทน (ใช้ได้ทุกรุ่น)
    <SafeAreaView
      style={{ flex: 1, backgroundColor: "#eef1f4", paddingTop: modalIOS ? safeTop : 0 }}
      edges={modalIOS ? [] : ["top"]}
    >
      {/* แถบหัวเมื่อเปิดเป็นป๊อปอัปจากหน้าประวัติ: ปุ่มปิดกลับหน้าประวัติ */}
      {onClose && (
        <View style={styles.embedBar}>
          <TouchableOpacity
            onPress={() =>
              Alert.alert(
                isEditMode ? "ปิดหน้าแก้ไข" : "ปิดหน้ากรอกรายงาน",
                isEditMode ? "ข้อมูลที่แก้ไขยังไม่ได้บันทึก ต้องการปิดใช่หรือไม่?" : "ข้อมูลที่กรอกยังไม่ได้บันทึก ต้องการปิดใช่หรือไม่?",
                [
                { text: isEditMode ? "แก้ไขต่อ" : "กรอกต่อ", style: "cancel" },
                { text: "ปิด", style: "destructive", onPress: () => onClose(false) },
              ])
            }
            style={styles.embedCloseBtn}
            hitSlop={8}
          >
            <Ionicons name="close" size={22} color="#34506b" />
          </TouchableOpacity>
          {/* เปิดจากปุ่มถ่ายรูป (รายงานใหม่) = กรอกรายงาน · เปิดจากรายงานเดิม = แก้ไขรายงาน */}
          <Text style={styles.embedTitle}>{isEditMode ? "แก้ไขรายงาน" : "กรอกรายงาน"}</Text>
          <View style={{ width: 40 }} />
        </View>
      )}
      {/* Android (RN 0.88) เป็น edge-to-edge: หน้าจอไม่หดหนีคีย์บอร์ดเองแล้ว ช่องด้านล่างจึงโดนคีย์บอร์ดบังจนพิมพ์ไม่ได้
          → ดันเนื้อหาขึ้นเองทั้ง iOS และ Android */}
      {showPlansBox && boxTab !== "plan" ? (
        // แท็บอื่นของกล่องแผนงาน — สลับในหน้านี้ (ไม่เปลี่ยนเมนู) · เนื้อหาชุดเดียวกับเมนูแผนที่เยี่ยมลูกค้า
        <View style={{ flex: 1 }}>
          <View style={{ paddingHorizontal: 12, paddingTop: 10, backgroundColor: "#eef1f4" }}>{renderBoxTabs()}</View>
          <SalesVisitBoard
            tab={boxTab}
            onTabChange={setBoxTab}
            hideTabBar
            onPhoto={(pid) => {
              setBoxTab("plan");
              fillFromPlanId(pid);
            }}
          />
        </View>
      ) : (
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.container, { paddingBottom: 140 }]}
        keyboardShouldPersistTaps="handled"
      >
        {/* --- 📋 แผนงานวันนี้ (เฉพาะรายงานใหม่) --- */}
        {!onClose && !isEditMode && renderDayPlans()}

        <View onLayout={(e) => (formY.current = e.nativeEvent.layout.y)}>
          {dpPlan ? (
            <View style={styles.dpBanner}>
              <Ionicons name="clipboard" size={18} color="#1d5fd6" />
              <View style={{ flex: 1 }}>
                <Text style={styles.dpBannerTitle}>กรอกรายงานของงานในแผน</Text>
                <Text style={styles.dpBannerText} numberOfLines={2}>
                  คิว {dpPlan.q || "-"} · {dpPlan.agency}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() =>
                  Alert.alert("ยกเลิกการกรอก", "ปิดฟอร์มและล้างข้อมูลที่กรอกไว้?", [
                    { text: "ไม่", style: "cancel" },
                    {
                      text: "ปิดฟอร์ม",
                      style: "destructive",
                      onPress: () => {
                        resetForm();
                        setFormOpen(false);
                      },
                    },
                  ])
                }
                hitSlop={8}
              >
                <Ionicons name="close-circle" size={22} color="#4a6178" />
              </TouchableOpacity>
            </View>
          ) : showPlansBox && formOpen ? (
            <View style={styles.dpBanner}>
              <Ionicons name="create" size={18} color="#1d5fd6" />
              <View style={{ flex: 1 }}>
                <Text style={styles.dpBannerTitle}>กรอกรายงานงานนอกแผน</Text>
                <Text style={styles.dpBannerText}>ลูกค้าที่ไม่ได้อยู่ในแผนงานวันนี้</Text>
              </View>
              <TouchableOpacity
                onPress={() =>
                  Alert.alert("ยกเลิกการกรอก", "ปิดฟอร์มและล้างข้อมูลที่กรอกไว้?", [
                    { text: "ไม่", style: "cancel" },
                    {
                      text: "ปิดฟอร์ม",
                      style: "destructive",
                      onPress: () => {
                        resetForm();
                        setFormOpen(false);
                      },
                    },
                  ])
                }
                hitSlop={8}
              >
                <Ionicons name="close-circle" size={22} color="#4a6178" />
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {formVisible && (
        <>
        {/* --- 0. ประเภทการรายงาน --- */}
        <View style={[styles.card, { marginBottom: 15 }]}>
          <SectionHeader icon="people-outline" title="ประเภทการรายงาน" />

          <View style={{ flexDirection: "row", gap: 10, marginTop: 5 }}>
            <TouchableOpacity
              onPress={() => setTeamType("marketing")}
              style={[
                styles.teamTypeBtn,
                {
                  borderColor:
                    teamType === "marketing" ? PRIMARY_COLOR : "#e3e9f0",
                  backgroundColor:
                    teamType === "marketing" ? PRIMARY_COLOR : "#fff",
                },
              ]}
              activeOpacity={0.8}
            >
              <Ionicons
                name="person"
                size={18}
                color={teamType === "marketing" ? "#fff" : COLORS.slate}
              />
              <View style={{ marginLeft: 8, flex: 1 }}>
                <Text
                  style={{
                    fontWeight: "700",
                    fontSize: 13,
                    color: teamType === "marketing" ? "#fff" : "#0b2540",
                  }}
                >
                  ทีมการตลาด
                </Text>
                <Text
                  style={{
                    fontSize: 11,
                    color:
                      teamType === "marketing"
                        ? "rgba(255,255,255,0.75)"
                        : COLORS.slate,
                  }}
                >
                  รายบุคคล
                </Text>
              </View>
              {teamType === "marketing" && (
                <Ionicons name="checkmark-circle" size={18} color="#fff" />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setTeamType("bidding")}
              style={[
                styles.teamTypeBtn,
                {
                  borderColor:
                    teamType === "bidding" ? COLORS.emerald : "#e3e9f0",
                  backgroundColor:
                    teamType === "bidding" ? COLORS.emerald : "#fff",
                },
              ]}
              activeOpacity={0.8}
            >
              <Ionicons
                name="people"
                size={18}
                color={teamType === "bidding" ? "#fff" : COLORS.slate}
              />
              <View style={{ marginLeft: 8, flex: 1 }}>
                <Text
                  style={{
                    fontWeight: "700",
                    fontSize: 13,
                    color: teamType === "bidding" ? "#fff" : "#0b2540",
                  }}
                >
                  ทีมประมูล
                </Text>
                <Text
                  style={{
                    fontSize: 11,
                    color:
                      teamType === "bidding"
                        ? "rgba(255,255,255,0.75)"
                        : COLORS.slate,
                  }}
                >
                  กลุ่ม
                </Text>
              </View>
              {teamType === "bidding" && (
                <Ionicons name="checkmark-circle" size={18} color="#fff" />
              )}
            </TouchableOpacity>
          </View>

          {teamType === "bidding" && (
            <Animated.View
              entering={FadeInDown.duration(250)}
              style={{
                marginTop: 12,
                padding: 12,
                backgroundColor: "#f0f9ff",
                borderRadius: 12,
                borderWidth: 1,
                borderColor: "#7dd3fc",
              }}
            >
              <Text
                style={[styles.subLabel, { color: "#0369a1", marginTop: 0 }]}
              >
                🏷️ ชื่อทีมประมูล <Text style={{ color: COLORS.red }}>*</Text>
              </Text>

              {/* ปุ่มเปิด Dropdown */}
              <TouchableOpacity
                onPress={() => {
                  setNewTeamInput("");
                  setTeamPickerVisible(true);
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: 12,
                  borderRadius: 10,
                  borderWidth: 1.5,
                  borderColor: "#7dd3fc",
                  backgroundColor: "#fff",
                }}
                activeOpacity={0.8}
              >
                <View
                  style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                >
                  <Ionicons name="people" size={16} color="#0ea5e9" />
                  <Text
                    style={{
                      fontWeight: "600",
                      color: biddingTeamName ? "#0369a1" : "#8796a5",
                      fontSize: 14,
                    }}
                  >
                    {biddingTeamName || "-- เลือกหรือพิมพ์ชื่อทีม --"}
                  </Text>
                </View>
                <Ionicons name="chevron-down" size={18} color="#7dd3fc" />
              </TouchableOpacity>

              <Text style={{ fontSize: 11, color: COLORS.slate, marginTop: 6 }}>
                <Ionicons
                  name="information-circle-outline"
                  size={11}
                  color={COLORS.slate}
                />{" "}
                เลือกทีมเดิมหรือสร้างทีมใหม่ได้
              </Text>
            </Animated.View>
          )}
        </View>

        {/* --- 1. สถานที่ --- */}
        <View style={[styles.card, { zIndex: 100 }]}>
          <SectionHeader icon="location-outline" title="ประเภทงานและสถานที่" />
          <View style={styles.radioGroup}>
            <Pressable
              onPress={() => setWorkType("company")}
              style={[
                styles.radioBtn,
                workType === "company" && styles.radioBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.radioText,
                  workType === "company" && { color: "white" },
                ]}
              >
                🏢 เข้าบริษัท
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setWorkType("outside")}
              style={[
                styles.radioBtn,
                workType === "outside" && styles.radioBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.radioText,
                  workType === "outside" && { color: "white" },
                ]}
              >
                📍 นอกสถานที่
              </Text>
            </Pressable>
          </View>
          {workType === "outside" && (
            <View style={styles.subBox}>
              <TouchableOpacity
                style={styles.selectorBtn}
                onPress={() => {
                  setSelectorConfig({
                    title: "เลือกโซน",
                    data: REGIONS,
                    field: "area",
                    boxId: 0,
                  });
                  setSelectorVisible(true);
                }}
              >
                <Text
                  style={
                    locationInfo.area
                      ? styles.selectorText
                      : styles.placeholderText
                  }
                >
                  {locationInfo.area || "เลือกภาค/โซน"}
                </Text>
                <Ionicons name="chevron-down" size={20} color="#aaa" />
              </TouchableOpacity>
              {!!dpPlan && (!!dpPlan.place || !!dpPlan.pin) && (
                <View style={styles.planPlaceRow}>
                  <Text style={[styles.planHint, { flex: 1 }]}>📍 สถานที่ตามแผน: {dpPlan.place || "-"}</Text>
                  {/* หมุดเพี้ยน → ปักหมุดใหม่ด้วย Google Maps (ใช้เทียบรัศมีหน้างานทันที) */}
                  <TouchableOpacity style={styles.resetPinBtn} onPress={() => setRepinOpen(true)} disabled={repinBusy}>
                    {repinBusy ? (
                      <ActivityIndicator size="small" color="#1d5fd6" />
                    ) : (
                      <Ionicons name="refresh" size={14} color="#1d5fd6" />
                    )}
                    <Text style={styles.resetPinText}>รีเซ็ตตำแหน่ง</Text>
                  </TouchableOpacity>
                </View>
              )}
              <PinPickerModal
                visible={repinOpen}
                initial={dpPlan?.pin ?? null}
                title="ปักหมุดสถานที่ใหม่"
                onClose={() => setRepinOpen(false)}
                onPick={savePlanPin}
              />

              {/* 📷 รูปถ่ายหน้างาน — แนบพิกัดปัจจุบันให้รูปใหม่ตอนส่งรายงาน */}
              <View style={styles.photoSection}>
                <View style={[styles.docBoxTitleRow, { marginBottom: 8 }]}>
                  <Ionicons name="images" size={16} color="#34506b" />
                  <Text style={styles.docBoxTitle}>
                    รูปถ่ายหน้างาน {sitePhotos.length > 0 ? `(${sitePhotos.length})` : ""}
                  </Text>
                </View>
                {sitePhotos.length > 0 && (
                  <View style={[styles.thumbWrap, { marginBottom: 8 }]}>
                    {sitePhotos.map((p) => (
                      <View key={p.key} style={styles.slipThumbWrap}>
                        <TouchableOpacity
                          activeOpacity={0.8}
                          disabled={!p.file}
                          onPress={() => p.file && openUpload(p.file)}
                        >
                          <Image
                            source={{ uri: p.uri || withPass(`${IMG_BASE_URL}/${encodeURIComponent(p.file || "")}`) }}
                            style={styles.slipThumb}
                          />
                          {p.lat !== undefined && (
                            <View style={styles.photoGpsBadge}>
                              <Ionicons name="location" size={9} color="#fff" />
                            </View>
                          )}
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.slipThumbDel}
                          onPress={() => removeSitePhoto(p.key)}
                          hitSlop={8}
                        >
                          <Ionicons name="close" size={12} color="#fff" />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                )}
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TouchableOpacity
                    style={[styles.photoBtn, { backgroundColor: PRIMARY_COLOR }]}
                    onPress={() => addSitePhotos(true)}
                  >
                    <Ionicons name="camera" size={17} color="#fff" />
                    <Text style={[styles.photoBtnText, { color: "#fff" }]}>ถ่ายรูป</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.photoBtn, styles.planBtnOutline]}
                    onPress={() => addSitePhotos(false)}
                  >
                    <Ionicons name="image-outline" size={17} color={PRIMARY_COLOR} />
                    <Text style={[styles.photoBtnText, { color: PRIMARY_COLOR }]}>เลือกจากคลังภาพ</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}
          <View style={{ marginTop: workType === "outside" ? 12 : 0 }}>
            <SectionHeader icon="document-text-outline" title="สรุปผลรายวัน *" />
            <TextInput
              style={[styles.input, { height: 80, textAlignVertical: "top" }]}
              multiline
              placeholder="สรุปภาพรวมการเข้าพบลูกค้าวันนี้..."
              value={daySummary}
              onChangeText={setDaySummary}
            />
          </View>
        </View>

        {/* --- 2. ผลงาน: ได้งาน / ไม่ได้งาน ต่อจากสรุปผลรายวัน (ทั้งรายงาน เหมือนหัว "รายละเอียดงาน" บนเว็บ) --- */}
        <View style={[styles.card, styles.jobHead, { marginTop: 15 }]}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <SectionHeader icon="briefcase-outline" title="รายละเอียดงาน" />
            <View style={styles.wonSwitch}>
              <TouchableOpacity
                style={[styles.wonOpt, !allLost && { backgroundColor: COLORS.emerald }]}
                onPress={() => setAllLost(false)}
              >
                <Text style={[styles.wonOptText, !allLost && { color: "#fff" }]}>ได้งาน</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.wonOpt, allLost && { backgroundColor: COLORS.red }]}
                onPress={() => setAllLost(true)}
              >
                <Text style={[styles.wonOptText, allLost && { color: "#fff" }]}>ไม่ได้งาน</Text>
              </TouchableOpacity>
            </View>
          </View>
          {allLost && (
            <View style={[styles.lostNote, { marginTop: 0 }]}>
              <Ionicons name="close-circle" size={16} color={COLORS.red} />
              <Text style={styles.lostNoteText}>
                ไม่ได้งาน — ไม่ต้องกรอกรายละเอียดงานเพิ่มเติม
              </Text>
            </View>
          )}
        </View>

        {!allLost && (<View style={{ marginTop: 15 }}>
          {workBoxes.map((box, index) => (
            <Animated.View
              key={box.id}
              entering={FadeInDown}
              style={[
                styles.card,
                {
                  marginBottom: 15,
                  zIndex: workBoxes.length - index,
                  elevation: workBoxes.length - index,
                },
              ]}
            >
              {/* หัว "งานที่ N" · สวิตช์ ได้งาน/ไม่ได้งาน อยู่ที่กล่อง "รายละเอียดงาน" ด้านบนที่เดียว */}
              <View style={styles.workBoxHeader}>
                <Text style={styles.workBoxTitle}>💼 งานที่ {index + 1}</Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  {workBoxes.length > 1 && (
                    <TouchableOpacity onPress={() => removeWorkBox(box.id)} hitSlop={8}>
                      <Ionicons name="trash" size={20} color={COLORS.red} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {teamType === "bidding" && (
                <View
                  style={{
                    backgroundColor: "#f0f9ff",
                    padding: 12,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: "#7dd3fc",
                    borderStyle: "dashed",
                    marginBottom: 12,
                  }}
                >
                  <Text
                    style={{
                      color: "#0284c7",
                      fontWeight: "700",
                      fontSize: 13,
                      marginBottom: 8,
                    }}
                  >
                    👥 ผู้ร่วมทีมประมูล (เฉพาะงานนี้)
                  </Text>

                  {box.biddingMembers.length > 0 && (
                    <View
                      style={{
                        flexDirection: "row",
                        flexWrap: "wrap",
                        gap: 6,
                        marginBottom: 8,
                      }}
                    >
                      {box.biddingMembers.map((m) => (
                        <View
                          key={m}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            backgroundColor: "#e6f1fb",
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 20,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 13,
                              color: "#1d5fd6",
                              fontWeight: "600",
                            }}
                          >
                            {m}
                          </Text>
                          <TouchableOpacity
                            onPress={() => removeBiddingMember(box.id, m)}
                            style={{ marginLeft: 6 }}
                          >
                            <Ionicons
                              name="close-circle"
                              size={16}
                              color="#3b82f6"
                            />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  )}

                  <TouchableOpacity
                    onPress={() => openBiddingModal(box.id)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      borderWidth: 1,
                      borderColor: "#0ea5e9",
                      borderRadius: 8,
                      paddingVertical: 7,
                      backgroundColor: "#fff",
                    }}
                  >
                    <Ionicons name="person-add" size={16} color="#0ea5e9" />
                    <Text
                      style={{
                        color: "#0ea5e9",
                        fontWeight: "600",
                        marginLeft: 6,
                        fontSize: 13,
                      }}
                    >
                      เพิ่มรายชื่อลูกทีม
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              <Text style={styles.subLabel}>ลูกค้า / หน่วยงาน *</Text>
              <View style={{ position: "relative", zIndex: 1000 }}>
                <TextInput
                  style={styles.input}
                  placeholder="ค้นหาชื่อลูกค้า..."
                  value={box.customer}
                  onChangeText={(t) => handleCustomerInput(box.id, t)}
                  onFocus={() => updateWorkBox(box.id, "showSuggestions", true)}
                  // ออกจากช่องแล้วปิดรายการค้นหา ไม่ให้ค้างทับช่องด้านล่าง (ประเภท / มูลค่า / ชื่อโครงการ)
                  // หน่วงไว้เล็กน้อยให้การแตะเลือกชื่อลูกค้าทำงานก่อน
                  onBlur={() =>
                    setTimeout(() => updateWorkBox(box.id, "showSuggestions", false), 200)
                  }
                />
                {box.showSuggestions && box.filteredCustomers.length > 0 && (
                  <View style={styles.suggestionBox}>
                    <ScrollView
                      keyboardShouldPersistTaps="always"
                      nestedScrollEnabled={true}
                      style={{ maxHeight: 180 }}
                    >
                      {box.filteredCustomers.slice(0, 50).map((c, i) => (
                        <TouchableOpacity
                          key={i}
                          style={styles.suggestionItem}
                          onPress={() => selectCustomer(box.id, c)}
                        >
                          <Text style={{ fontSize: 14, color: "#333" }}>
                            <Ionicons
                              name="business"
                              size={14}
                              color={COLORS.slate}
                            />{" "}
                            {c}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}
              </View>

              <View
                style={[
                  styles.row,
                  // รายการดรอปดาวน์ต้องอยู่เหนือช่องถัดไป (Android เรียงชั้นตาม zIndex/elevation ของแถว)
                  typeDropdownBox === box.id && { zIndex: 999, elevation: 10 },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.subLabel}>ประเภท</Text>
                  {/* ดรอปดาวน์ประเภทลูกค้า: กดแล้วรายการเลื่อนลงมาจากกรอบ (ธีมเดิม: ขอบ/ตัวอักษรสีตามประเภท)
                      ระบบยังเลือกให้อัตโนมัติตามชื่อลูกค้าใน master */}
                  <View style={{ position: "relative", zIndex: 10 }}>
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() =>
                      setTypeDropdownBox((cur) => (cur === box.id ? null : box.id))
                    }
                    style={[
                      styles.miniSelector,
                      styles.custTypeSelector,
                      { borderColor: CUSTOMER_TYPE_STYLE[box.type]?.color || COLORS.slate },
                    ]}
                  >
                    <Text
                      style={[
                        styles.custTypeText,
                        { color: CUSTOMER_TYPE_STYLE[box.type]?.color || COLORS.slate },
                      ]}
                      numberOfLines={1}
                    >
                      {CUSTOMER_TYPE_STYLE[box.type]
                        ? `${CUSTOMER_TYPE_STYLE[box.type].emoji} ${box.type}`
                        : "เลือกประเภท"}
                    </Text>
                    <Ionicons
                      name={typeDropdownBox === box.id ? "chevron-up" : "chevron-down"}
                      size={14}
                      color={CUSTOMER_TYPE_STYLE[box.type]?.color || COLORS.slate}
                    />
                  </TouchableOpacity>
                  {typeDropdownBox === box.id && (
                    <Animated.View
                      entering={FadeInDown.duration(160)}
                      style={styles.custTypeDropdown}
                    >
                      {CUSTOMER_TYPES.map((t, i) => {
                        const on = box.type === t;
                        const c = CUSTOMER_TYPE_STYLE[t].color;
                        return (
                          <TouchableOpacity
                            key={t}
                            onPress={() => {
                              updateWorkBox(box.id, "type", t);
                              setTypeDropdownBox(null);
                            }}
                            style={[
                              styles.custTypeOption,
                              i === CUSTOMER_TYPES.length - 1 && { borderBottomWidth: 0 },
                              on && { backgroundColor: c + "14" },
                            ]}
                          >
                            <Text
                              style={[
                                styles.custTypeOptionText,
                                on && { color: c, fontWeight: "700" },
                              ]}
                            >
                              {CUSTOMER_TYPE_STYLE[t].emoji} {t}
                            </Text>
                            {on && <Ionicons name="checkmark" size={16} color={c} />}
                          </TouchableOpacity>
                        );
                      })}
                    </Animated.View>
                  )}
                  </View>
                </View>
                {(
                <View style={{ flex: 1.5, marginLeft: 10 }}>
                  <Text style={styles.subLabel}>มูลค่าโครงการ</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="0.00"
                    keyboardType="decimal-pad" // ✅ ใช้ปุ่มตัวเลขที่มีจุด
                    value={box.value}
                    onChangeText={(t) =>
                      updateWorkBox(box.id, "value", formatCurrency(t))
                    } // ✅ ใส่ Comma อัตโนมัติ
                  />
                </View>
                )}
              </View>

              {(
              <>
              <Text style={styles.subLabel}>ชื่อโครงการ</Text>
              <TextInput
                style={styles.input}
                placeholder="ระบุโครงการ..."
                value={box.project}
                onChangeText={(t) => updateWorkBox(box.id, "project", t)}
              />

              <Text style={styles.subLabel}>สถานะงาน</Text>
              <TouchableOpacity
                style={[styles.selectorBtn, box.lost && { opacity: 0.7 }]}
                disabled={box.lost} // ไม่ได้งาน = สถานะงานล็อกเป็น "ไม่ได้งาน"
                onPress={() => {
                  setSelectorConfig({
                    title: "สถานะงาน",
                    data: statusList,
                    field: "status",
                    boxId: box.id,
                  });
                  setSelectorVisible(true);
                }}
              >
                <Text
                  style={
                    box.status ? styles.selectorText : styles.placeholderText
                  }
                >
                  {box.status || "เลือกสถานะ..."}
                </Text>
                <Ionicons name="chevron-down" size={20} color="#aaa" />
              </TouchableOpacity>

              <Text style={styles.subLabel}>สรุปการเข้าพบของงาน</Text>
              <TextInput
                style={[styles.input, { height: 70 }]}
                multiline
                placeholder="สรุปการเข้าพบ..."
                value={box.summary}
                onChangeText={(t) => updateWorkBox(box.id, "summary", t)}
              />

              <Text style={styles.subLabel}>นัดหมายครั้งถัดไป</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  {/* 📅 เลือกวันนัดจากปฏิทิน (เก็บเป็น YYYY-MM-DD) */}
                  <DateField
                    value={box.next}
                    onChange={(d) => updateWorkBox(box.id, "next", d)}
                    placeholder="เลือกวันนัดหมาย"
                    minimumDate={new Date()}
                  />
                </View>
                {!!box.next && (
                  <TouchableOpacity onPress={() => updateWorkBox(box.id, "next", "")} hitSlop={8}>
                    <Ionicons name="close-circle" size={22} color="#8796a5" />
                  </TouchableOpacity>
                )}
              </View>
              {/* ปุ่มลัดวันนัด: กดครั้งเดียวได้วันที่ ไม่ต้องเลื่อนปฏิทิน */}
              <View style={styles.quickRow}>
                {[
                  { label: "พรุ่งนี้", add: (d: Date) => d.setDate(d.getDate() + 1) },
                  { label: "+3 วัน", add: (d: Date) => d.setDate(d.getDate() + 3) },
                  { label: "+7 วัน", add: (d: Date) => d.setDate(d.getDate() + 7) },
                  { label: "+1 เดือน", add: (d: Date) => d.setMonth(d.getMonth() + 1) },
                ].map((q) => (
                  <TouchableOpacity
                    key={q.label}
                    style={styles.quickChip}
                    onPress={() => {
                      const d = new Date();
                      q.add(d);
                      updateWorkBox(box.id, "next", dateToYmd(d));
                    }}
                  >
                    <Text style={styles.quickChipText}>{q.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {/* ⏰📍 เวลา + สถานที่นัด (เหมือนตอนเพิ่มแผนงาน) → ไปเป็นงานในแผนของวันนัด */}
              {!!box.next && (
                <View style={styles.nextBox}>
                  <Text style={styles.nextLabel}>เวลานัด</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="เช่น 09:30"
                    placeholderTextColor="#8796a5"
                    keyboardType="number-pad"
                    maxLength={5}
                    value={box.nextTime}
                    onChangeText={(t) =>
                      setWorkBoxes((prev) => prev.map((b) => (b.id === box.id ? { ...b, nextTime: typeTime(t) } : b)))
                    }
                  />
                  <Text style={styles.nextLabel}>สถานที่นัด *</Text>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <TouchableOpacity
                      style={[styles.nextPlaceBtn, box.nextPlaceMode === "same" && styles.nextPlaceBtnOn]}
                      onPress={() => useSamePlace(box.id)}
                    >
                      <Ionicons name="repeat" size={16} color={box.nextPlaceMode === "same" ? "#fff" : PRIMARY_COLOR} />
                      <Text style={[styles.nextPlaceText, box.nextPlaceMode === "same" && { color: "#fff" }]}>สถานที่เดิม</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.nextPlaceBtn, box.nextPlaceMode === "new" && styles.nextPlaceBtnOn]}
                      onPress={() => setNextPinFor(box.id)}
                    >
                      <Ionicons name="location" size={16} color={box.nextPlaceMode === "new" ? "#fff" : PRIMARY_COLOR} />
                      <Text style={[styles.nextPlaceText, box.nextPlaceMode === "new" && { color: "#fff" }]}>สถานที่ใหม่</Text>
                    </TouchableOpacity>
                  </View>
                  {!!box.nextPlaceMode && (
                    <View style={styles.nextPlaceInfo}>
                      <Ionicons name="location" size={15} color="#dc2626" />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.nextPlaceInfoText} numberOfLines={2}>
                          {box.nextPlace || "-"}
                        </Text>
                        {!!box.nextPin && (
                          <Text style={styles.nextPlaceCoord}>
                            {box.nextPin.lat.toFixed(6)}, {box.nextPin.lng.toFixed(6)}
                            {box.nextPlaceMode === "new" ? " · แตะ สถานที่ใหม่ เพื่อย้ายหมุด" : ""}
                          </Text>
                        )}
                      </View>
                    </View>
                  )}
                </View>
              )}
              </>
              )}
            </Animated.View>
          ))}

          <TouchableOpacity
            style={styles.addWorkBtn}
            onPress={addWorkBox}
            activeOpacity={0.7}
          >
            <Ionicons name="add-circle" size={24} color="white" />
            <Text style={styles.addWorkBtnText}> เพิ่มงาน/ลูกค้าถัดไป</Text>
          </TouchableOpacity>
        </View>)}

        {/* 📍 สถานที่ใหม่ของนัดครั้งถัดไป (อยู่นอกส่วน "นอกสถานที่" — เปิดได้ทุกประเภทงาน) */}
        <PinPickerModal
          visible={nextPinFor !== null}
          initial={workBoxes.find((b) => b.id === nextPinFor)?.nextPin ?? null}
          title="ปักหมุดสถานที่นัดครั้งถัดไป"
          onClose={() => setNextPinFor(null)}
          onPick={({ lat, lng, address }) => {
            const id = nextPinFor;
            setNextPinFor(null);
            setWorkBoxes((prev) =>
              prev.map((b) =>
                b.id === id
                  ? { ...b, nextPlaceMode: "new", nextPin: { lat, lng }, nextPlace: address || `${lat.toFixed(6)}, ${lng.toFixed(6)}` }
                  : b,
              ),
            );
          }}
        />

        {/* --- 3. ค่าใช้จ่าย --- เบิกใหม่ = แท็บ "เบิกค่าใช้จ่าย" (ใบเบิก ติ๊กเลือกงานได้)
            ฟอร์มนี้แสดงกล่องเบิกเฉพาะตอนแก้รายงานเก่าที่มีค่าใช้จ่ายบันทึกไว้แล้ว (แก้/ลบของเดิมได้ ข้อมูลไม่หาย) */}
        {legacyExpense && renderExpenseSection()}

        <View style={[styles.card, { marginTop: 15 }]}>
          <SectionHeader
            icon="alert-circle-outline"
            title="ปัญหา / ข้อเสนอแนะ"
          />
          <TextInput
            style={[styles.input, { height: 60, marginBottom: 10 }]}
            multiline
            placeholder="ปัญหาที่พบ..."
            value={problem}
            onChangeText={setProblem}
          />
          <TextInput
            style={[styles.input, { height: 60 }]}
            multiline
            placeholder="ข้อเสนอแนะ..."
            value={suggestion}
            onChangeText={setSuggestion}
          />
        </View>

        <TouchableOpacity
          onPress={handleSubmit}
          style={styles.submitBtnContainer}
        >
          <LinearGradient
            colors={[PRIMARY_COLOR, SECONDARY_COLOR]}
            style={styles.submitBtn}
          >
            {loading ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text style={styles.submitBtnText}>ส่งรายงานประจำวัน</Text>
            )}
          </LinearGradient>
        </TouchableOpacity>

        </>
        )}

        <View style={{ height: 40 }} />

        {/* ✅ NEW: Modal เลือก/สร้างทีมประมูล */}
        <Modal visible={teamPickerVisible} transparent animationType="slide">
          <Pressable
            style={styles.modalOverlay}
            onPress={() => setTeamPickerVisible(false)}
          >
            <View style={[styles.modalContent, { maxHeight: "75%" }]}>
              <Text style={styles.modalHeaderTitle}>🏷️ ชื่อทีมประมูล</Text>

              {/* ── สร้างทีมใหม่ ── */}
              <View
                style={{
                  backgroundColor: "#f0f9ff",
                  padding: 12,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: "#bae6fd",
                  marginBottom: 12,
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "700",
                    color: "#0369a1",
                    marginBottom: 8,
                  }}
                >
                  ＋ สร้างทีมใหม่
                </Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TextInput
                    style={[styles.input, { flex: 1, fontSize: 14 }]}
                    placeholder="พิมพ์ชื่อทีมใหม่..."
                    value={newTeamInput}
                    onChangeText={setNewTeamInput}
                    onSubmitEditing={() => {
                      if (newTeamInput.trim()) {
                        setBiddingTeamName(newTeamInput.trim());
                        setNewTeamInput("");
                        setTeamPickerVisible(false);
                      }
                    }}
                  />
                  <TouchableOpacity
                    onPress={() => {
                      if (!newTeamInput.trim()) return;
                      setBiddingTeamName(newTeamInput.trim());
                      setNewTeamInput("");
                      setTeamPickerVisible(false);
                    }}
                    style={{
                      backgroundColor: "#0ea5e9",
                      paddingHorizontal: 14,
                      borderRadius: 10,
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{ color: "#fff", fontWeight: "700", fontSize: 13 }}
                    >
                      ✓ ใช้ชื่อนี้
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* ── ทีมที่มีในระบบ ── */}
              {biddingTeamsList.length > 0 && (
                <>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: "700",
                      color: "#8796a5",
                      textTransform: "uppercase",
                      letterSpacing: 0.5,
                      marginBottom: 6,
                    }}
                  >
                    ทีมที่มีอยู่ในระบบ
                  </Text>
                  <FlatList
                    data={biddingTeamsList}
                    keyExtractor={(item, index) => `team-${index}-${item}`}
                    renderItem={({ item }) => {
                      const isSelected = biddingTeamName === item;
                      const isLast = lastBiddingTeam === item;
                      return (
                        <TouchableOpacity
                          onPress={() => {
                            setBiddingTeamName(item);
                            setTeamPickerVisible(false);
                          }}
                          style={[
                            styles.modalItem,
                            {
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 10,
                              backgroundColor: isSelected
                                ? "#e6f1fb"
                                : "transparent",
                              borderRadius: 10,
                              paddingHorizontal: 8,
                            },
                          ]}
                        >
                          {/* Avatar icon */}
                          <View
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: 16,
                              backgroundColor: isSelected
                                ? PRIMARY_COLOR
                                : "#e3e9f0",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <Ionicons
                              name="people"
                              size={14}
                              color={isSelected ? "#fff" : COLORS.slate}
                            />
                          </View>

                          <Text
                            style={[
                              styles.modalItemText,
                              { flex: 1 },
                              isSelected && {
                                color: PRIMARY_COLOR,
                                fontWeight: "700",
                              },
                            ]}
                          >
                            {item}
                          </Text>

                          {/* Badge ล่าสุด */}
                          {isLast && !isSelected && (
                            <View
                              style={{
                                backgroundColor: "#e6f1fb",
                                paddingHorizontal: 8,
                                paddingVertical: 2,
                                borderRadius: 20,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  color: "#1d5fd6",
                                  fontWeight: "600",
                                }}
                              >
                                ✓ ล่าสุด
                              </Text>
                            </View>
                          )}

                          {isSelected && (
                            <Ionicons
                              name="checkmark-circle"
                              size={20}
                              color={PRIMARY_COLOR}
                            />
                          )}
                        </TouchableOpacity>
                      );
                    }}
                  />
                </>
              )}

              {biddingTeamsList.length === 0 && (
                <View style={{ alignItems: "center", paddingVertical: 20 }}>
                  <Ionicons
                    name="folder-open-outline"
                    size={36}
                    color="#d6e2ee"
                  />
                  <Text
                    style={{ color: "#8796a5", marginTop: 8, fontSize: 14 }}
                  >
                    ยังไม่มีทีมในระบบ{"\n"}พิมพ์ชื่อทีมใหม่ด้านบนได้เลย
                  </Text>
                </View>
              )}
            </View>
          </Pressable>
        </Modal>

        <Modal visible={biddingModalVisible} transparent animationType="slide">
          <Pressable
            style={styles.modalOverlay}
            onPress={() => setBiddingModalVisible(false)}
          >
            <View style={[styles.modalContent, { maxHeight: "70%" }]}>
              <Text style={styles.modalHeaderTitle}>เลือกผู้ร่วมทีมประมูล</Text>

              <TextInput
                style={[styles.input, { marginBottom: 10 }]}
                placeholder="🔍 ค้นหาชื่อพนักงาน..."
                value={biddingSearch}
                onChangeText={setBiddingSearch}
              />

              <FlatList
                data={employeesList
                  .filter((e) => e !== user?.fullname)
                  .filter((e) =>
                    biddingSearch.trim() === ""
                      ? true
                      : e.toLowerCase().includes(biddingSearch.toLowerCase()),
                  )}
                keyExtractor={(item, index) => `member-${index}-${item}`}
                renderItem={({ item }) => {
                  const box = workBoxes.find((b) => b.id === biddingModalBoxId);
                  const selected = box?.biddingMembers.includes(item) ?? false;
                  return (
                    <TouchableOpacity
                      style={[
                        styles.modalItem,
                        {
                          flexDirection: "row",
                          justifyContent: "space-between",
                          alignItems: "center",
                          backgroundColor: selected ? "#e6f1fb" : "transparent",
                        },
                      ]}
                      onPress={() => {
                        if (biddingModalBoxId !== null)
                          toggleBiddingMember(biddingModalBoxId, item);
                      }}
                    >
                      <Text
                        style={[
                          styles.modalItemText,
                          selected && {
                            color: PRIMARY_COLOR,
                            fontWeight: "700",
                          },
                        ]}
                      >
                        {item}
                      </Text>
                      {selected && (
                        <Ionicons
                          name="checkmark-circle"
                          size={20}
                          color={PRIMARY_COLOR}
                        />
                      )}
                    </TouchableOpacity>
                  );
                }}
              />

              <TouchableOpacity
                onPress={() => setBiddingModalVisible(false)}
                style={{
                  marginTop: 10,
                  backgroundColor: PRIMARY_COLOR,
                  padding: 13,
                  borderRadius: 12,
                  alignItems: "center",
                }}
              >
                <Text
                  style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}
                >
                  ✓ เสร็จสิ้น (
                  {workBoxes.find((b) => b.id === biddingModalBoxId)
                    ?.biddingMembers.length ?? 0}{" "}
                  คน)
                </Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Modal>

        <Modal visible={selectorVisible} transparent animationType="slide">
          <Pressable
            style={styles.modalOverlay}
            onPress={() => setSelectorVisible(false)}
          >
            <View style={styles.modalContent}>
              <Text style={styles.modalHeaderTitle}>
                {selectorConfig.title}
              </Text>
              <FlatList
                data={selectorConfig.data}
                keyExtractor={(item, index) => index.toString()}
                renderItem={({ item }) => {
                  // สกัดค่า text ออกมาเผื่อกรณีที่เป็น Object
                  const displayValue =
                    typeof item === "object" && item !== null
                      ? (item as any).status_name ||
                      (item as any).name ||
                      (item as any).status
                      : String(item);

                  return (
                    <TouchableOpacity
                      style={styles.modalItem}
                      onPress={() => {
                        if (selectorConfig.field === "area")
                          setLocationInfo({
                            ...locationInfo,
                            area: displayValue,
                          });
                        else if (selectorConfig.field === "status" && displayValue === LOST_STATUS)
                          setBoxLost(selectorConfig.boxId, true); // เลือกสถานะ "ไม่ได้งาน" = สวิตช์ไม่ได้งาน
                        else
                          updateWorkBox(
                            selectorConfig.boxId,
                            selectorConfig.field,
                            displayValue,
                          );
                        setSelectorVisible(false);
                      }}
                    >
                      <Text style={styles.modalItemText}>{displayValue}</Text>
                    </TouchableOpacity>
                  );
                }}
              />
            </View>
          </Pressable>
        </Modal>
      </ScrollView>
      </KeyboardAvoidingView>
      )}

      {/* ✏️ แก้ไขรายงานของงานในแผน — ฟอร์มเดียวกันแบบป๊อปอัปเต็มจอ (เหมือนหน้าประวัติ)
          ฟอร์มนี้เป็นป๊อปอัปอยู่แล้ว (onClose) = แสดงแทนที่ด้านบน ไม่เปิดป๊อปอัปซ้อน */}
      <Modal
        visible={!!editPopup && !onClose}
        animationType="slide"
        onRequestClose={() => setEditPopup(null)}
      >
        {editPopup && (
          <WriteReportScreen
            editId={editPopup.id}
            editData={editPopup.data}
            planId={editPopup.planId}
            onClose={(saved) => {
              setEditPopup(null);
              if (saved) loadDayPlans();
            }}
          />
        )}
      </Modal>
    </SafeAreaView>
  );
}

const SectionHeader = ({ icon, title, color }: any) => (
  <View style={styles.sectionHeader}>
    <Ionicons name={icon} size={20} color={color || PRIMARY_COLOR} />
    <Text style={styles.sectionTitle}> {title}</Text>
  </View>
);

// การ์ดหมวดค่าใช้จ่าย: ติ๊กเปิด/ปิด แล้วขอบซ้ายเป็นสีน้ำเงินแบบฟอร์มเว็บ
const ExpenseCard = ({ icon, title, enabled, onToggle, children }: any) => (
  <View style={[styles.expCard, enabled && styles.expCardActive]}>
    <TouchableOpacity
      style={styles.expCardHeader}
      onPress={onToggle}
      activeOpacity={0.7}
    >
      <Ionicons
        name={enabled ? "checkbox" : "square-outline"}
        size={22}
        color={enabled ? "#2563eb" : "#4a6178"}
      />
      <MaterialCommunityIcons name={icon} size={18} color="#0b2540" />
      <Text style={styles.expCardTitle}>{title}</Text>
    </TouchableOpacity>
    {enabled && <View style={styles.expCardBody}>{children}</View>}
  </View>
);

const styles = StyleSheet.create({
  container: { padding: 15 },
  embedBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#e3e9f0",
  },
  embedCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: "#eef2f6",
    alignItems: "center",
    justifyContent: "center",
  },
  embedTitle: { fontSize: 17, fontWeight: "800", color: "#0b2540" },
  mainHeader: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#0b2540",
    marginBottom: 15,
    textAlign: "center",
  },
  card: {
    backgroundColor: "white",
    padding: 15,
    borderRadius: 20,
    elevation: 3,
    shadowOpacity: 0.1,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  sectionTitle: { fontWeight: "bold", fontSize: 16, color: "#34506b" },
  subLabel: {
    fontSize: 13,
    color: "#4a6178",
    marginBottom: 5,
    marginTop: 10,
    fontWeight: "600",
  },
  input: {
    borderWidth: 1,
    borderColor: "#e3e9f0",
    borderRadius: 12,
    padding: 10,
    fontSize: 15,
    backgroundColor: "#fff",
    color: "#333",
  },
  selectorBtn: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 12,
    borderWidth: 1,
    borderColor: "#e3e9f0",
    borderRadius: 12,
    backgroundColor: "#fff",
  },
  selectorText: { fontSize: 15, color: "#0b2540" },
  placeholderText: { fontSize: 15, color: "#8796a5" },
  radioGroup: { flexDirection: "row", gap: 10 },
  radioBtn: {
    flex: 1,
    padding: 12,
    borderWidth: 1,
    borderColor: "#e3e9f0",
    alignItems: "center",
    borderRadius: 12,
  },
  radioBtnActive: {
    backgroundColor: PRIMARY_COLOR,
    borderColor: PRIMARY_COLOR,
  },
  radioText: { fontWeight: "bold", color: "#4a6178" },
  subBox: { marginTop: 10, gap: 10 },
  gpsBtn: { marginTop: 5 },
  gradientBtn: { padding: 12, borderRadius: 10, alignItems: "center" },
  workBoxHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#eef2f6",
    paddingBottom: 10,
    marginBottom: 5,
  },
  workBoxTitle: { fontWeight: "800", color: PRIMARY_COLOR, fontSize: 15 },
  // ช่องประเภทลูกค้า + รายการที่เลื่อนลงมาทับเนื้อหาด้านล่าง (แบบ select บนเว็บ)
  custTypeSelector: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 6,
    minHeight: 44,
  },
  custTypeText: { fontWeight: "700", fontSize: 12, flexShrink: 1 },
  custTypeDropdown: {
    position: "absolute",
    top: 48,
    left: 0,
    right: 0,
    backgroundColor: "#fff",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#d6e2ee",
    overflow: "hidden",
    zIndex: 9999,
    elevation: 10,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  custTypeOption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6",
  },
  custTypeOptionText: { fontSize: 13, color: "#34506b" },
  miniSelector: {
    padding: 10,
    borderWidth: 1,
    borderColor: "#e3e9f0",
    borderRadius: 10,
    alignItems: "center",
    backgroundColor: "#fafafa",
  },
  addWorkBtn: {
    backgroundColor: "#0b2540",
    flexDirection: "row",
    padding: 15,
    borderRadius: 15,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 10,
    elevation: 4,
  },
  addWorkBtnText: { color: "white", fontWeight: "bold", fontSize: 16 },
  // --- เบิกค่าใช้จ่าย (แบบฟอร์มเว็บ) ---
  expCard: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#e3e9f0",
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  expCardActive: {
    backgroundColor: "#eef1f4",
    borderColor: "#2563eb",
    borderLeftWidth: 4,
  },
  expCardHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  expCardTitle: { fontWeight: "bold", fontSize: 15, color: "#0b2540" },
  expCardBody: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#e8edf3",
    gap: 10,
  },
  expRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  expInput: {
    borderWidth: 1,
    borderColor: "#e3e9f0",
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 46,
    fontSize: 15,
    backgroundColor: "#fff",
    color: "#0b2540",
  },
  // กล่องรอบ/รายการ (เส้นประแบบฟอร์มเว็บ)
  entryBox: {
    borderWidth: 1,
    borderColor: "#d6e2ee",
    borderStyle: "dashed",
    borderRadius: 12,
    padding: 12,
    gap: 10,
    backgroundColor: "#fff",
  },
  entryHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  entryTitle: { fontWeight: "800", color: "#1d5fd6", fontSize: 14 },
  entryDelBtn: {
    width: 32,
    height: 28,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "#4a6178",
    backgroundColor: "#eef2f6",
    alignItems: "center",
    justifyContent: "center",
  },
  secWrap: { gap: 8 },
  secHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  secAddBtn: {
    borderWidth: 1,
    borderColor: "#8796a5",
    borderStyle: "dashed",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: "#fff",
  },
  secAddBtnText: { fontSize: 12, fontWeight: "700", color: "#1d5fd6" },
  addEntryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 16,
    borderWidth: 2,
    borderColor: "#3b82f6",
    borderStyle: "dashed",
    borderRadius: 14,
    backgroundColor: "#eef1f4",
  },
  addEntryBtnText: { fontSize: 16, fontWeight: "700", color: "#2563eb" },
  thumbWrap: { flexDirection: "row", flexWrap: "wrap", gap: 10, paddingTop: 4 },
  fileThumb: { alignItems: "center", justifyContent: "center", backgroundColor: "#fef2f2" },
  fileThumbExt: { fontSize: 9, fontWeight: "700", color: "#dc2626" },
  slipThumbWrap: { width: 64, height: 64 },
  slipThumb: {
    width: 64,
    height: 64,
    borderRadius: 10,
    backgroundColor: "#e3e9f0",
    borderWidth: 1,
    borderColor: "#d6e2ee",
  },
  slipThumbDel: {
    position: "absolute",
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#dc2626",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#fff",
  },
  docBox: {
    marginTop: 2,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#e8edf3",
    gap: 8,
  },
  docBoxTitleRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  docBoxTitle: { fontSize: 13, fontWeight: "600", color: "#4a6178" },
  docRowsWrap: {
    borderWidth: 1,
    borderColor: "#d6e2ee",
    borderStyle: "dashed",
    borderRadius: 10,
    padding: 8,
    gap: 8,
  },
  docRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  docTypeSelect: {
    width: 122,
    height: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: "#e3e9f0",
    borderRadius: 10,
    backgroundColor: "#fff",
  },
  docTypeText: { fontSize: 13, color: "#0b2540", flex: 1 },
  docPick: {
    flex: 1,
    height: 42,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: "#eef2f6",
  },
  docPickActive: { backgroundColor: "#dcfce7" },
  docPickText: { fontSize: 13, color: "#34506b", flex: 1, fontWeight: "600" },
  docDelBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: "#fee2e2",
    alignItems: "center",
    justifyContent: "center",
  },
  docAddBtn: {
    borderWidth: 1,
    borderColor: "#8796a5",
    borderRadius: 6,
    backgroundColor: "#eef2f6",
    paddingVertical: 6,
    alignItems: "center",
  },
  docAddBtnText: { fontSize: 13, color: "#0b2540" },
  docChipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  docChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 10,
    paddingRight: 4,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "#e6f1fb",
    maxWidth: "100%",
  },
  docChipText: { fontSize: 12, color: "#1d5fd6", flexShrink: 1 },
  docChipDel: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#fee2e2",
    alignItems: "center",
    justifyContent: "center",
  },
  totalBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 16,
    borderRadius: 14,
    marginTop: 4,
  },
  totalBarText: { color: "#fff", fontWeight: "800", fontSize: 16 },
  totalBarAmount: { color: "#fff", fontWeight: "800", fontSize: 18 },
  docTypeOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    padding: 30,
  },
  docTypeSheet: { backgroundColor: "#fff", borderRadius: 16, paddingVertical: 8 },
  docTypeSheetTitle: {
    fontWeight: "bold",
    fontSize: 15,
    color: "#34506b",
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  docTypeOption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderTopWidth: 1,
    borderTopColor: "#eef2f6",
  },
  docTypeOptionText: { fontSize: 15, color: "#0b2540" },
  submitBtnContainer: { marginTop: 20 },
  submitBtn: { padding: 16, borderRadius: 15, alignItems: "center" },
  submitBtnText: { color: "white", fontWeight: "bold", fontSize: 18 },
  row: { flexDirection: "row" },

  // 📋 กล่องแผนงานวันนี้แบบเว็บ (Report.php)
  wBox: { marginBottom: 15, padding: 12, backgroundColor: "#eef1f4", borderWidth: 1, borderColor: "#e3e9f0" },
  wTabs: { flexDirection: "row", gap: 4, backgroundColor: "#e3e9f0", borderRadius: 14, padding: 4, marginBottom: 12 },
  wTab: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  wTabOn: { backgroundColor: PRIMARY_COLOR },
  wTabText: { fontSize: 12, fontWeight: "700", color: "#34506b" },
  wHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 4 },
  wHeadTitle: { flex: 1, fontSize: 15, fontWeight: "800", color: "#0b2540" },
  wHeadSub: { fontSize: 12, fontWeight: "500", color: "#4a6178" },
  wLink: { fontSize: 12, fontWeight: "700", color: "#1d5fd6" },
  wEditBtn: {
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
  wEditText: { fontSize: 12, fontWeight: "700", color: "#1d5fd6" },
  wCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#e3e9f0",
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
  },
  wCardDone: { borderColor: "#bbf7d0", backgroundColor: "#f0fdf4" },
  wQ: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#d97706",
    alignItems: "center",
    justifyContent: "center",
  },
  wQText: { color: "#fff", fontWeight: "800", fontSize: 13 },
  wTitle: { fontSize: 15, fontWeight: "800", color: "#0b2540" },
  wSub: { fontSize: 12, color: "#4a6178", marginTop: 2 },
  wChips: { flexDirection: "row", flexWrap: "wrap", gap: 5, marginTop: 6 },
  wChip: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 10 },
  wChipText: { fontSize: 11, fontWeight: "700" },
  wMissRow: { flexDirection: "row", alignItems: "flex-start", gap: 4, marginTop: 6 },
  wMiss: { flex: 1, fontSize: 11, color: "#c2410c" },
  wBtns: { gap: 6, alignItems: "stretch" },
  wEye: {
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#d6e2ee",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
  },
  wPhoto: {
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
  wPhotoText: { fontSize: 12, fontWeight: "700", color: "#34506b" },
  wOffPlan: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "#8796a5",
    marginTop: 4,
  },
  wOffPlanText: { fontSize: 13, fontWeight: "700", color: "#0b2540" },
  wViewHead: { fontSize: 13, fontWeight: "800", color: "#0b2540", marginTop: 12, marginBottom: 4 },
  wViewJob: { borderTopWidth: 1, borderTopColor: "#eef2f6", paddingVertical: 6 },

  // 📋 แผนงานวันนี้
  planCount:{ fontSize: 13, fontWeight: "700", color: COLORS.slate },
  planHint: { fontSize: 12, color: COLORS.slate, marginBottom: 8 },
  planPlaceRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  resetPinBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#b9d6f5",
    backgroundColor: "#eef5ff",
  },
  resetPinText: { fontSize: 12, fontWeight: "800", color: "#1d5fd6" },
  planWhoHead: { fontSize: 13, fontWeight: "800", color: "#34506b", marginTop: 6, marginBottom: 6 },
  planCard: {
    borderWidth: 1,
    borderColor: "#e3e9f0",
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    backgroundColor: "#fff",
  },
  planCardDone: { backgroundColor: "#eef1f4", borderColor: "#bbf7d0" },
  planCardActive: { borderColor: PRIMARY_COLOR, borderWidth: 2 },
  planCardTop: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  planQ: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#e0e7ff",
    alignItems: "center",
    justifyContent: "center",
  },
  planQText: { fontWeight: "800", color: "#3730a3", fontSize: 13 },
  planAgency: { fontSize: 15, fontWeight: "700", color: "#0b2540" },
  planNote: { fontSize: 12, color: COLORS.slate, marginTop: 2 },
  planChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    maxWidth: 130,
  },
  planChipText: { fontSize: 11, fontWeight: "700" },
  planMetaRow: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 2, marginTop: 6, marginLeft: 38 },
  planMeta: { fontSize: 12, color: "#4a6178" },
  planMissing: { fontSize: 12, color: "#c2410c", marginTop: 6, marginLeft: 38 },
  planBtnRow: { flexDirection: "row", gap: 8, marginTop: 10, marginLeft: 38 },
  planBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    minHeight: 36,
  },
  planBtnOutline: { backgroundColor: "#fff", borderWidth: 1, borderColor: PRIMARY_COLOR },
  planBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  whoChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#d6e2ee",
    marginRight: 6,
    maxWidth: 200,
  },
  whoChipActive: { backgroundColor: PRIMARY_COLOR, borderColor: PRIMARY_COLOR },
  whoChipText: { fontSize: 12, fontWeight: "600", color: "#34506b" },
  quickRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  // ⏰📍 เวลา + สถานที่นัดครั้งถัดไป
  nextBox: { marginTop: 10, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: "#d6e2ee", backgroundColor: "#f8fbff", gap: 6 },
  nextLabel: { fontSize: 13, fontWeight: "700", color: "#34506b" },
  nextPlaceBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#1d5fd6",
    backgroundColor: "#fff",
  },
  nextPlaceBtnOn: { backgroundColor: "#1d5fd6" },
  nextPlaceText: { fontSize: 14, fontWeight: "800", color: "#1d5fd6" },
  nextPlaceInfo: { flexDirection: "row", alignItems: "flex-start", gap: 6, padding: 8, borderRadius: 10, backgroundColor: "#fff", borderWidth: 1, borderColor: "#fecaca" },
  nextPlaceInfoText: { fontSize: 13, fontWeight: "700", color: "#0b2540" },
  nextPlaceCoord: { fontSize: 12, color: "#64748b", marginTop: 1 },
  quickChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: "#e6f1fb", borderWidth: 1, borderColor: "#b9d6f5" },
  quickChipText: { fontSize: 13, fontWeight: "700", color: "#1d5fd6" },
  dpBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#e6f1fb",
    borderWidth: 1,
    borderColor: "#bcd3f5",
    borderRadius: 14,
    padding: 12,
    marginBottom: 15,
  },
  dpBannerTitle: { fontSize: 12, fontWeight: "700", color: "#1d5fd6" },
  dpBannerText: { fontSize: 14, fontWeight: "700", color: "#0b2540" },
  offPlanHint: { fontSize: 13, color: COLORS.slate, marginBottom: 10, textAlign: "center" },

  // 📷 รูปถ่ายหน้างาน
  photoSection: {
    borderWidth: 1,
    borderColor: "#e3e9f0",
    borderStyle: "dashed",
    borderRadius: 12,
    padding: 10,
  },
  photoGpsBadge: {
    position: "absolute",
    left: 3,
    bottom: 3,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: "#16a34a",
    alignItems: "center",
    justifyContent: "center",
  },
  photoBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
  },
  photoBtnText: { fontWeight: "700", fontSize: 13 },

  // 🔀 ได้งาน / ไม่ได้งาน
  jobHead: { marginTop: 15, gap: 8 },
  wonSwitch: {
    flexDirection: "row",
    borderWidth: 1,
    borderColor: "#e3e9f0",
    borderRadius: 10,
    overflow: "hidden",
  },
  wonOpt: { paddingHorizontal: 10, paddingVertical: 5, backgroundColor: "#fff" },
  wonOptText: { fontSize: 12, fontWeight: "700", color: "#4a6178" },
  lostNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#fef2f2",
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  lostNoteText: { flex: 1, fontSize: 12, color: "#b91c1c" },
  suggestionBox: {
    position: "absolute",
    top: 52,
    left: 0,
    right: 0,
    backgroundColor: "white",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#d6e2ee",
    maxHeight: 180,
    zIndex: 9999,
    elevation: 10,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 10,
  },
  suggestionItem: {
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalContent: {
    backgroundColor: "white",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: "60%",
  },
  modalHeaderTitle: {
    fontSize: 18,
    fontWeight: "bold",
    marginBottom: 15,
    color: PRIMARY_COLOR,
  },
  modalItem: {
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: "#eef2f6",
  },
  modalItemText: { fontSize: 16 },
  teamTypeBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 12,
    borderWidth: 1.5,
  },
});
