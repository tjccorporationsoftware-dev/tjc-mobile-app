/**
 * หน้ายืนยันส่งของของคนขับ (แอป) — ทำให้เหมือนหน้าเว็บ driver_confirm_items.php (ผู้ใช้สั่ง 19 พ.ย. 69 "ปรับฝั่งแอปให้เป็นปัจจุบัน")
 *
 * ข้อมูล: api_mobile.php get_delivery_detail (แต่ละบรรทัดมีช่อง form = กติกาเดียวกับเว็บ · includes/delivery_confirm_save.php)
 * บันทึก: api_mobile.php update_project_items → dci_save_delivery ตัวเดียวกับเว็บ
 *
 * ต่อรายการ: ยอดในใบ = ส่งจริง + ตีกลับ + ขาด
 *   ส่งจริง = กรอก (เริ่มที่ยอดเต็ม) · ตีกลับ = กรอกเอง (กลับคลัง / ส่งซ่อมร้านนอก + ชื่อร้าน) · ขาด = คิดให้อัตโนมัติ แก้ไม่ได้
 *   ติ๊กรายการที่ส่งรอบนี้ (ใบเดียวไปหลายคัน): ไม่ติ๊ก = ยังรอส่ง คันอื่น/รอบหน้าบันทึกต่อได้ · ติ๊กรายการหลัก = รายการย่อยที่ตามมาติ๊กด้วย
 *   รายการที่หน้าเช็คของส่งรับทราบของขาดแล้ว = ล็อกจำนวน (เพิ่มรูปได้)
 * รับของคืน / นำกลับ (เว็บ 23 พ.ย. 69 "เอาไว้บนสุดของบันทึกส่งของ กดหน้าเดียวกัน"): ติ๊กบนสุดของฟอร์ม บันทึกพร้อมส่งของ (returns_data)
 *   รายการห้ามส่งต้องติ๊กนำกลับก่อนบันทึก · ฟอร์มแก้ไขเอาติ๊กออก = ยกเลิกรับคืน · ลืมติ๊กตอนบันทึก ติ๊กย้อนหลังในฟอร์มแก้ไขของใบล่าสุดได้
 * ฟอร์มแก้ไข: เริ่มติ๊กทุกรายการ เอาติ๊กออก = กลับเป็นรอส่ง (unsend_ids) · คลังรับของตีกลับแล้ว/รับทราบของขาดแล้ว = ล็อกติ๊ก
 * รูปรวมต่อหน้างาน: ส่งของ (บังคับอย่างน้อย 1 รูป) · ของตีกลับ (มีตีกลับ ต้องมีตอนบันทึกครั้งแรก) · ของขาด (มีขาด ต้องมีรูปของขาดอย่างน้อย 1 รูป รวม/รายรายการ) · งานเพิ่มเติม
 * หน้ารายการ: แถวไม่มีรูปย่อ ปุ่มเล็ก "รูปจัดของ N / รูปของขาด N" กดดูรูปใหญ่ · หลักฐานการส่ง (รูปรวม) แสดงครั้งเดียวต่อหน้างาน
 * ไม่ใช้ไอคอนประดับ (ตัวอักษร + สีบอกสถานะ)
 */
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ChevronLeft } from "lucide-react-native";
import React, { useEffect, useState } from "react";
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import axios from "axios";
import { API_BASE, IMG_BASE_URL } from "../../constants/config";

// ---------- ชนิดข้อมูล ----------
type ReturnType_ = "warehouse" | "repair";
type Line = {
  id: number;
  name: string;
  is_sub: boolean;
  max_qty: number;
  unit: string;
  actual_qty: number;
  returned_qty: number;
  missing_qty: number;
  return_type: ReturnType_;
  repair_shop: string;
  note: string;
  status: string;
  proof_image: string | null;
  damaged_image: string | null;
  work_image: string | null;
  work_note: string;
  missing_image: string | null;
  missing_group_image: string | null;
  missing_acked: boolean;
  missing_ack_by: string;
  return_received?: number; // คลังรับของตีกลับของบรรทัดนี้แล้ว (ฟอร์มแก้ไขเอาติ๊กออกไม่ได้)
};
/** รับคืน 1 แถวในฟอร์ม (data-returns ของเว็บ) */
type RetState = { id: number; name: string; unit: string; reason: string; must: boolean; late: boolean; max: number; qty: string; on: boolean; wasPicked: boolean; by: string };
type Photo = { src: string; cap: string };
type ExtraPhoto = { src: string; by: string; at: string };
type ExtraSub = { id: number; name: string; qty: number; unit: string; parent: string; photos: ExtraPhoto[] };
type Extras = { project: number; round: number; photos: Record<string, ExtraPhoto[]>; subs: Record<string, ExtraSub[]>; other_subs: ExtraSub[]; sub_photos: Record<string, ExtraPhoto[]> };
type LineState = { on: boolean; a: string; b: string; type: ReturnType_; shop: string; note: string; miss: string[] };
type FormState = {
  edit: boolean;
  ids: number[];
  lines: Record<number, LineState>;
  rets: RetState[];
  proof: string[];
  back: string[];
  miss: string[];
  work: string[];
  workNote: string;
  error: string;
  busy: boolean;
};
type Project = { key: string; rows: any[] };

const PENDING = "กำลังจัดส่ง";
const MAX_NEW_FILES = 20; // php max_file_uploads
const EMPTY_EXTRAS: Extras = { project: 0, round: 0, photos: {}, subs: {}, other_subs: [], sub_photos: {} };

// ---------- ตัวช่วย ----------
const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const fmt = (n: number) => String(round2(n));
function parseNum(text: string): number | null {
  const t = String(text ?? "").replace(/,/g, "").trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? round2(n) : NaN;
}
const splitList = (v: string | null | undefined): string[] =>
  String(v || "").split(",").map((s) => s.trim()).filter((s) => s && s !== "null");
const unitText = (u: string) => (u && u !== "-" ? " " + u : "");
const isKept = (uri: string) => uri.startsWith("http");

/** URL รูป: เซิร์ฟเวอร์ส่ง URL เต็มมาแล้ว · ชื่อไฟล์เปล่า (กันไว้) = โฟลเดอร์ uploads/delivery_proofs (IMG_BASE_URL ลงท้าย /uploads อยู่แล้ว) */
function toUri(v: string): string {
  if (!v) return "";
  if (/^(https?:|file:|data:|content:)/.test(v)) return v;
  const base = IMG_BASE_URL.replace(/\/+$/, "");
  const clean = v.replace(/['"]/g, "").trim().replace(/^\/?(uploads\/)+/, "");
  return `${base}/${clean.includes("/") ? clean : "delivery_proofs/" + clean}`;
}

/** ข้อมูลบรรทัด: ช่อง form จากเซิร์ฟเวอร์ (กติกาเดียวกับเว็บ) · เซิร์ฟเวอร์รุ่นเก่าไม่มี form = คิดจากช่องดิบแบบเดิม */
function lineOf(row: any): Line {
  if (row && row.form) {
    const f = row.form;
    return { ...f, max_qty: Number(f.max_qty) || 0, actual_qty: Number(f.actual_qty) || 0, returned_qty: Number(f.returned_qty) || 0, missing_qty: Number(f.missing_qty) || 0 };
  }
  const isSub = !!row.sub_item_id || !!row.is_check_sub;
  let note = String(row.driver_note || "");
  let shop = "";
  const m = note.match(/^\[ส่งซ่อม:\s*([^\]]*)\]\s*/);
  if (m) {
    shop = m[1].trim();
    note = note.slice(m[0].length);
  } else note = note.replace(/^\[ส่งกลับคลัง\]\s*/, "");
  const max = Number(row.delivery_qty) || 0;
  const actual = Number(row.actual_qty) || 0;
  const repair = row.delivery_status === "ส่งซ่อมร้านนอก";
  return {
    id: Number(row.id),
    name: String(isSub ? row.sub_item_name || String(row.main_item_name || "").replace(/^↳\s*/, "") : row.main_item_name || ""),
    is_sub: isSub,
    max_qty: max,
    unit: isSub ? (row.is_check_sub ? row.unit || "-" : "-") : row.unit || "",
    actual_qty: actual,
    returned_qty: repair ? round2(Math.max(0, max - actual)) : Number(row.damaged_qty) || 0,
    missing_qty: 0,
    return_type: repair ? "repair" : "warehouse",
    repair_shop: shop,
    note: note.trim(),
    status: row.delivery_status || "",
    proof_image: row.proof_image,
    damaged_image: row.damaged_image,
    work_image: row.work_image,
    work_note: row.work_note || "",
    missing_image: null,
    missing_group_image: null,
    missing_acked: false,
    missing_ack_by: "",
  };
}

/** สถานะบรรทัด → [ชื่อสี, ป้าย] (เหมือนเว็บ) */
function stateOf(status: string): [string, string] {
  if (status === PENDING) return ["pending", "รอส่ง"];
  if (status === "ส่งสำเร็จ") return ["done", "ส่งครบ"];
  if (status === "ส่งซ่อมร้านนอก") return ["repair", "ส่งซ่อม"];
  if (status === "มีปัญหา/ส่งไม่ครบ") return ["issue", "ส่งไม่ครบ"];
  return ["other", status || "-"];
}
const ST_COLOR: Record<string, { bar: string; bg: string; ink: string }> = {
  pending: { bar: "#f59e0b", bg: "#fef3c7", ink: "#92400e" },
  done: { bar: "#10b981", bg: "#dcfce7", ink: "#166534" },
  issue: { bar: "#ef4444", bg: "#fee2e2", ink: "#991b1b" },
  repair: { bar: "#f97316", bg: "#ffedd5", ink: "#9a3412" },
  other: { bar: "#94a3b8", bg: "#f1f5f9", ink: "#334155" },
};

const thaiWhen = (at: string) => {
  const m = String(at || "").match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}:\d{2})/);
  return m ? `${m[3]}/${m[2]}/${Number(m[1]) + 543} ${m[4]}` : "";
};
const extraPhotos = (list: ExtraPhoto[] | undefined, cap: string): Photo[] =>
  (list || []).map((p) => ({ src: toUri(p.src), cap: [cap, p.by || p.at ? "ถ่ายโดย " + [p.by, thaiWhen(p.at)].filter(Boolean).join(" ") : ""].filter(Boolean).join(" · ") }));

// ---------- ชิ้นส่วนหน้าจอ (อยู่นอกหน้า: ถ้าประกาศในหน้า ทุกครั้งที่พิมพ์ ช่องกรอกจะถูกสร้างใหม่ คีย์บอร์ดปิดเอง) ----------
type OpenViewer = (list: Photo[], index?: number) => void;

function PicButton({ label, list, onOpen }: { label: string; list: Photo[]; onOpen: OpenViewer }) {
  if (!list.length) return null;
  return (
    <TouchableOpacity style={s.picBtn} onPress={() => onOpen(list)} accessibilityRole="button" accessibilityLabel={`ดู${label} ${list.length} รูป`}>
      <Text style={s.picBtnText}>
        {label} <Text style={s.picBtnNum}>{list.length}</Text>
      </Text>
    </TouchableOpacity>
  );
}

function Thumbs({ list, onOpen, onRemove }: { list: string[]; onOpen: OpenViewer; onRemove?: (i: number) => void }) {
  return (
    <View style={s.thumbRow}>
      {list.map((uri, i) => (
        <View key={uri + i} style={s.thumbWrap}>
          <TouchableOpacity onPress={() => onOpen(list.map((x) => ({ src: x, cap: "" })), i)} activeOpacity={0.8} accessibilityRole="imagebutton" accessibilityLabel={`ดูรูปที่ ${i + 1}`}>
            <Image source={{ uri }} style={s.thumb} />
          </TouchableOpacity>
          {onRemove && (
            <TouchableOpacity style={s.thumbX} onPress={() => onRemove(i)} accessibilityRole="button" accessibilityLabel={`ลบรูปที่ ${i + 1}`}>
              <Text style={s.thumbXText}>×</Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
    </View>
  );
}

function Picker({ title, hint, tone, list, onAdd, onRemove, onOpen, inset }: { title: string; hint?: string; tone: string; list: string[]; onAdd: () => void; onRemove: (i: number) => void; onOpen: OpenViewer; inset?: boolean }) {
  return (
    <View style={[s.picker, { borderColor: tone }, inset && { marginHorizontal: 0 }]}>
      <View style={s.pickerHead}>
        <Text style={s.pickerTitle}>{title}</Text>
        <Text style={s.pickerCount}>{list.length ? list.length + " รูป" : "ยังไม่มีรูป"}</Text>
      </View>
      {!!hint && <Text style={s.pickerHint}>{hint}</Text>}
      <View style={s.thumbRow}>
        <Thumbs list={list} onRemove={onRemove} onOpen={onOpen} />
        <TouchableOpacity style={s.addTile} onPress={onAdd} accessibilityRole="button" accessibilityLabel={"ถ่าย/เลือกรูป " + title}>
          <Text style={s.addPlus}>+</Text>
          <Text style={s.addText}>ถ่าย/เลือกรูป</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function Stepper({ value, onChange, onStep, tone, disabled, label }: { value: string; onChange: (t: string) => void; onStep: (d: number) => void; tone: string; disabled: boolean; label: string }) {
  return (
    <View style={[s.step, { borderColor: tone }, disabled && { opacity: 0.55 }]}>
      <TouchableOpacity style={s.stepBtn} onPress={() => onStep(-1)} disabled={disabled} accessibilityRole="button" accessibilityLabel={"ลด " + label}>
        <Text style={[s.stepBtnText, { color: tone }]}>−</Text>
      </TouchableOpacity>
      <TextInput style={s.stepInput} value={value} onChangeText={onChange} keyboardType="decimal-pad" selectTextOnFocus editable={!disabled} accessibilityLabel={label} />
      <TouchableOpacity style={s.stepBtn} onPress={() => onStep(1)} disabled={disabled} accessibilityRole="button" accessibilityLabel={"เพิ่ม " + label}>
        <Text style={[s.stepBtnText, { color: tone }]}>+</Text>
      </TouchableOpacity>
    </View>
  );
}

export default function DriverConfirmItems() {
  const { do_no } = useLocalSearchParams();
  const router = useRouter();
  const [rows, setRows] = useState<any[]>([]);
  const [extras, setExtras] = useState<Extras>(EMPTY_EXTRAS);
  // ลิงก์แผนที่จากตารางจัดส่ง (GPS ปลายทาง) · ไม่มี = ไม่มีปุ่มเปิดแผนที่ (20 พ.ย. 69 ตามเว็บ)
  const [mapLink, setMapLink] = useState("");
  // ปิดจ๊อบบิลนี้ = งานตารางงานขนส่งของใบนี้ส่งเสร็จแล้ว (เว็บ 21 พ.ย. 69 "ปิดงานจริง") · jobs 0 = ไม่มีปุ่ม
  const [job, setJob] = useState<{ jobs: number; open: number; pending: number; must: number; closed_at: string } | null>(null);
  const [jobBusy, setJobBusy] = useState(false);
  const [forms, setForms] = useState<Record<string, FormState>>({});
  const [viewer, setViewer] = useState<{ list: Photo[]; index: number } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // รับของคืนจากหน้างาน (ขากลับ) ที่ขึ้นในใบนี้ (get_delivery_detail → returns · เว็บ driver_confirm_items.php เหมือนกัน)
  const [doReturns, setDoReturns] = useState<{ project_id?: number; pickable: boolean; list: any[] }>({ pickable: false, list: [] });
  const [pickReturn, setPickReturn] = useState<{ id: number; label: string; max: number; qty: string; busy: boolean; error: string } | null>(null);

  const fetchDeliveryDetail = () => {
    return fetch(`${API_BASE}/api_mobile.php?action=get_delivery_detail&late=1&do_no=${encodeURIComponent(String(do_no))}`)
      .then((res) => res.json())
      .then((json) => {
        setRows(Array.isArray(json.data) ? json.data : []);
        setDoReturns(json.returns && Array.isArray(json.returns.list) ? json.returns : { pickable: false, list: [] });
        setExtras(json.extras && typeof json.extras === "object" ? { ...EMPTY_EXTRAS, ...json.extras } : EMPTY_EXTRAS);
        setMapLink(typeof json.map_link === "string" && /^https?:\/\//i.test(json.map_link) ? json.map_link : "");
        setJob(json.job && typeof json.job === "object" ? json.job : null);
      })
      .catch((err) => {
        Alert.alert("ข้อผิดพลาด", "ไม่สามารถโหลดข้อมูลได้");
        console.error(err);
      });
  };

  useEffect(() => {
    if (do_no) fetchDeliveryDetail();
  }, [do_no]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchDeliveryDetail()?.finally(() => setRefreshing(false));
  };

  // ---------- หน้างานในใบ ----------
  const projects: Project[] = [];
  rows.forEach((row) => {
    const key = String(row.project_id || row.project_name || "ไม่ระบุโครงการ");
    let p = projects.find((x) => x.key === key);
    if (!p) {
      p = { key, rows: [] };
      projects.push(p);
    }
    p.rows.push(row);
  });
  const pendingCount = rows.filter((r) => r.delivery_status === PENDING).length;
  const problemCount = rows.filter((r) => ["issue", "repair"].includes(stateOf(r.delivery_status)[0])).length;
  const displayDoNo = typeof do_no === "string" ? do_no.split("-")[1] || do_no : String(do_no || "");

  // ---------- รับของคืน: ห้ามส่ง/ต้องนำกลับ (must) การ์ดบนสุด · ที่เหลือการ์ดท้ายหน้า ----------
  const mustReturns = doReturns.list.filter((r: any) => r.must);
  const otherReturns = doReturns.list.filter((r: any) => !r.must);
  // หน้างานของรับคืนมีรายการในใบ (มีฟอร์ม) = ติ๊กในฟอร์มบันทึกส่งของ/แก้ไข · ไม่มี (บรรทัดถูกลบหมด) = ปุ่มรับคืนแยกแบบเดิม
  const returnsKey = projects.find((p) => p.rows.some((r) => Number(r.project_id) === Number(doReturns.project_id)))?.key || "";
  const reasonText = (reason: string) => (reason === "deleted" ? "ลบรายการแล้ว" : reason === "cancel" ? "ยกเลิกรายการ" : "แก้จำนวนลด");
  const renderReturnRow = (r: any) => {
    const picked = r.status === "picked";
    const qty = Number(picked ? r.picked_qty : r.qty) || 0;
    const qtyText = String(Math.round(qty * 100) / 100);
    const state = picked ? " · รับคืนแล้ว โดย " + r.picked_by : r.must ? " · นำกลับ" : r.late ? " · ยังไม่ได้รับคืน ติ๊กย้อนหลังได้ที่ปุ่มแก้ไข" : " · รอรับคืน";
    return (
      <View key={r.id} style={[s.returnRow, picked && { opacity: 0.65 }]}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.returnName}>
            {r.name} <Text style={[s.returnQty, picked && { color: "#059669" }]}>{qtyText} {r.unit}</Text>
          </Text>
          <Text style={s.returnMeta}>{reasonText(r.reason) + state}</Text>
        </View>
        {!picked && doReturns.pickable && !returnsKey && (
          <TouchableOpacity
            style={s.returnBtn}
            onPress={() => setPickReturn({ id: Number(r.id), label: r.name + " (" + r.unit + ")", max: qty, qty: qtyText, busy: false, error: "" })}
            accessibilityRole="button"
            accessibilityLabel={"รับคืนแล้ว " + r.name}
          >
            <Text style={s.returnBtnText}>รับคืนแล้ว</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  // ---------- ฟอร์มบันทึกส่งของ (ต่อหน้างาน) ----------
  const openForm = (project: Project, edit: boolean) => {
    // รับคืนของหน้างานนี้ติ๊กในฟอร์ม · มีรับคืนแต่ไม่มีฟอร์มของหน้างานนั้น = กดรับคืนแยกให้ครบก่อน (เซิร์ฟเวอร์ตรวจซ้ำ)
    if (!edit && !returnsKey && doReturns.list.some((r: any) => r.must)) {
      Alert.alert("ยังมีรายการห้ามส่ง", "กด \"รับคืนแล้ว\" รายการที่ถูกลบให้ครบก่อน จึงบันทึกส่งของได้");
      return;
    }
    // รอรับคืนเริ่มไม่ติ๊ก (ต้องติ๊กเอง) · รับคืนแล้วเริ่มติ๊ก (เอาออก = ยกเลิกรับคืน)
    const rets: RetState[] = (project.key === returnsKey ? doReturns.list : []).map((r: any) => {
      const picked = r.status === "picked";
      const max = round2(picked ? r.picked_qty : r.qty);
      return {
        id: Number(r.id), name: String(r.name || ""), unit: String(r.unit || ""), reason: String(r.reason || ""), must: !picked && !!r.must, late: !picked && !!r.late,
        max, qty: fmt(max), on: picked, wasPicked: picked, by: [r.picked_by, thaiWhen(r.picked_at)].filter(Boolean).join(" "),
      };
    });
    const target = project.rows.filter((r) => (edit ? r.delivery_status !== PENDING : r.delivery_status === PENDING));
    const lines: Record<number, LineState> = {};
    target.forEach((r) => {
      const ln = lineOf(r);
      const a = edit ? Math.min(ln.max_qty, ln.actual_qty) : ln.max_qty;
      const b = edit ? Math.min(round2(ln.max_qty - a), ln.returned_qty) : 0;
      lines[ln.id] = {
        on: edit, // บันทึกครั้งแรกเริ่มไม่ติ๊ก (ใบเดียวหลายคัน) · แก้ไขเริ่มติ๊กทุกรายการ เอาติ๊กออก = กลับเป็นรอส่ง
        a: fmt(a),
        b: b ? fmt(b) : "0",
        type: ln.return_type,
        shop: ln.repair_shop,
        note: ln.note,
        miss: edit ? splitList(ln.missing_image).map(toUri) : [],
      };
    });
    // รูปรวม/งานเพิ่มเติม: รวมจากทุกบรรทัด (สองคันบันทึกคนละครั้ง รูปของแต่ละคันอยู่คนละบรรทัด)
    const union = (pick: (ln: Line) => string | null) => Array.from(new Set(target.flatMap((r) => splitList(pick(lineOf(r))).map(toUri))));
    setForms((prev) => ({
      ...prev,
      [project.key]: {
        edit,
        ids: target.map((r) => Number(r.id)),
        lines,
        rets,
        proof: union((ln) => ln.proof_image),
        back: union((ln) => ln.damaged_image),
        miss: union((ln) => ln.missing_group_image),
        work: union((ln) => ln.work_image),
        workNote: Array.from(new Set(target.map((r) => String(lineOf(r).work_note || "").trim()).filter(Boolean))).join("\n"),
        error: "",
        busy: false,
      },
    }));
  };

  const closeForm = (key: string, ask: boolean) => {
    const done = () =>
      setForms((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    if (!ask) return done();
    Alert.alert("ทิ้งข้อมูลที่กรอก?", "จำนวนและรูปที่เลือกไว้ยังไม่ได้บันทึก", [
      { text: "กรอกต่อ", style: "cancel" },
      { text: "ทิ้ง ปิดฟอร์ม", style: "destructive", onPress: done },
    ]);
  };

  const patchForm = (key: string, fn: (f: FormState) => FormState) =>
    setForms((prev) => (prev[key] ? { ...prev, [key]: fn(prev[key]) } : prev));
  const patchLine = (key: string, id: number, change: Partial<LineState>) =>
    patchForm(key, (f) => ({ ...f, error: "", lines: { ...f.lines, [id]: { ...f.lines[id], ...change } } }));

  // ฟอร์มแก้ไข: เอาติ๊กออกไม่ได้เพราะอะไร ('' = เอาออกได้ · เซิร์ฟเวอร์ตรวจซ้ำ dci_unsend_check)
  const lockOf = (f: FormState, ln: Line) => (!f.edit ? "" : ln.missing_acked ? "หน้าเช็คของส่งรับทราบของขาดแล้ว" : Number(ln.return_received) > 0 ? "คลังรับของตีกลับแล้ว" : "");
  const patchRet = (key: string, id: number, change: Partial<RetState>) =>
    patchForm(key, (f) => ({ ...f, error: "", rets: f.rets.map((r) => (r.id === id ? { ...r, ...change } : r)) }));
  const retQty = (r: RetState) => {
    const n = parseNum(r.qty);
    return n == null || Number.isNaN(n) ? 0 : Math.min(n, r.max);
  };

  // ติ๊ก/เอาติ๊กออกทีละรายการ · รายการย่อยระดับเดียวกับรายการหลัก ติ๊กแยกกัน (เว็บ 21 พ.ย. 69 "จัดส่งไม่สนเรื่องย่อย")
  const toggleLine = (_project: Project, key: string, id: number, on: boolean) =>
    patchForm(key, (f) => ({ ...f, lines: { ...f.lines, [id]: { ...f.lines[id], on } }, error: "" }));

  // ส่งจริงไม่เกินที่ต้องส่ง · ตีกลับไม่เกินที่เหลือหลังส่งจริง · ขาดคิดใหม่ทันที
  const missOf = (st: LineState, ln: Line): number | null => {
    const a = parseNum(st.a);
    const b = parseNum(st.b);
    if (a == null || Number.isNaN(a)) return null;
    return Math.max(0, round2(ln.max_qty - a - (b == null || Number.isNaN(b) ? 0 : b)));
  };
  const setQty = (key: string, ln: Line, st: LineState, which: "a" | "b", text: string) => {
    const clean = text.replace(/[^0-9.]/g, "");
    let a = which === "a" ? clean : st.a;
    let b = which === "b" ? clean : st.b;
    const an = parseNum(a);
    if (which === "a" && an != null && !Number.isNaN(an) && an > ln.max_qty) a = fmt(ln.max_qty);
    const room = round2(ln.max_qty - (parseNum(a) || 0));
    const bn = parseNum(b);
    if (bn != null && !Number.isNaN(bn) && bn > room) b = fmt(room);
    patchLine(key, ln.id, { a, b });
  };
  const stepQty = (key: string, ln: Line, st: LineState, which: "a" | "b", delta: number) => {
    let a = parseNum(st.a) || 0;
    let b = parseNum(st.b) || 0;
    if (which === "a") {
      a = Math.min(ln.max_qty, Math.max(0, round2(a + delta)));
      b = Math.min(b, round2(ln.max_qty - a));
    } else b = Math.min(round2(ln.max_qty - a), Math.max(0, round2(b + delta)));
    patchLine(key, ln.id, { a: fmt(a), b: fmt(b) });
  };

  // ถ่าย/เลือกรูป → เพิ่มเข้า list ที่กำหนด
  const pickImage = (add: (uris: string[]) => void) => {
    Alert.alert("เลือกรูปภาพ", "ต้องการเพิ่มรูปด้วยวิธีใด?", [
      {
        text: "ถ่ายรูปใหม่",
        onPress: async () => {
          const perm = await ImagePicker.requestCameraPermissionsAsync();
          if (!perm.granted) return Alert.alert("แจ้งเตือน", "กรุณาอนุญาตให้แอปเข้าถึงกล้อง");
          const result = await ImagePicker.launchCameraAsync({ quality: 0.5 });
          if (!result.canceled) add([result.assets[0].uri]);
        },
      },
      {
        text: "เลือกจากคลังรูปภาพ",
        onPress: async () => {
          const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!perm.granted) return Alert.alert("แจ้งเตือน", "กรุณาอนุญาตให้แอปเข้าถึงคลังรูปภาพ");
          const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.5, allowsMultipleSelection: true });
          if (!result.canceled) add(result.assets.map((x) => x.uri));
        },
      },
      { text: "ยกเลิก", style: "cancel" },
    ]);
  };

  // ปิดจ๊อบ / ยกเลิกปิดจ๊อบ (api_mobile.php close_delivery_job · เหมือนเว็บ close_job/reopen_job)
  const runJob = (reopen: boolean) => {
    Alert.alert(reopen ? "ยกเลิกปิดจ๊อบ?" : "ปิดจ๊อบบิลนี้?", reopen ? 'งานในตารางงานขนส่งของใบนี้จะกลับเป็น "กำลังส่ง"' : 'งานในตารางงานขนส่งของใบนี้จะเป็น "ส่งเสร็จแล้ว"', [
      { text: "ไม่ใช่", style: "cancel" },
      {
        text: reopen ? "ยกเลิกปิดจ๊อบ" : "ปิดจ๊อบ",
        onPress: async () => {
          setJobBusy(true);
          try {
            const form = new FormData();
            form.append("do_no", String(do_no));
            form.append("reopen", reopen ? "1" : "0");
            const res = await axios.post(`${API_BASE}/api_mobile.php?action=close_delivery_job`, form, { headers: { "Content-Type": "multipart/form-data" } });
            if (res.data?.status !== "success") throw new Error(res.data?.message || "บันทึกไม่สำเร็จ");
            if (res.data.job) setJob(res.data.job);
            Alert.alert(reopen ? "ยกเลิกปิดจ๊อบแล้ว" : "ปิดจ๊อบแล้ว", reopen ? "" : "งานในตารางงานขนส่งส่งเสร็จแล้ว");
          } catch (err: any) {
            Alert.alert("ปิดจ๊อบไม่สำเร็จ", err?.message || "บันทึกไม่สำเร็จ");
          } finally {
            setJobBusy(false);
          }
        },
      },
    ]);
  };

  const getUser = async (): Promise<{ fullname: string; role: string }> => {
    try {
      const AsyncStorage = require("@react-native-async-storage/async-storage").default;
      const json = (await AsyncStorage.getItem("user")) || (await AsyncStorage.getItem("user_data")) || (await AsyncStorage.getItem("userInfo"));
      if (json) {
        const u = JSON.parse(json);
        return { fullname: u.fullname || u.name || u.username || "", role: u.role || "staff" };
      }
    } catch (e) {
      console.log("Error loading user data from AsyncStorage:", e);
    }
    return { fullname: "", role: "staff" };
  };

  // ตรวจก่อนบันทึก (เหมือนเว็บ) → ข้อความผิด หรือ "" = ผ่าน
  const checkForm = (project: Project, f: FormState): string => {
    for (const r of f.rets) {
      if (r.must && !r.on) return "รายการห้ามส่ง ติ๊กนำกลับก่อนจึงบันทึกได้: " + r.name;
      if (r.on && !r.wasPicked && !(retQty(r) > 0)) return "ใส่จำนวนรับคืนให้ถูกต้อง: " + r.name;
    }
    const on = f.ids.filter((id) => f.lines[id].on);
    // ฟอร์มแก้ไขเอาติ๊กออกหมดได้ (ทุกรายการกลับเป็นรอส่ง)
    if (!on.length && !f.edit) return "ติ๊กรายการที่ส่งรอบนี้อย่างน้อย 1 รายการ";
    let anyBack = false;
    const missIds: number[] = [];
    for (const id of on) {
      const ln = lineOf(project.rows.find((r) => Number(r.id) === id));
      const st = f.lines[id];
      if (ln.missing_acked) continue;
      const a = parseNum(st.a);
      const b = parseNum(st.b);
      if (a == null || Number.isNaN(a)) return "กรอกจำนวนส่งจริงให้ถูกต้อง: " + ln.name;
      if (b != null && Number.isNaN(b)) return "จำนวนตีกลับไม่ถูกต้อง: " + ln.name;
      if ((b || 0) > 0) {
        anyBack = true;
        if (st.type === "repair" && !st.shop.trim()) return "ใส่ชื่อร้านซ่อม: " + ln.name;
      }
      if ((missOf(st, ln) || 0) > 0) missIds.push(id);
    }
    if (on.length && !f.proof.length) return "ถ่ายรูปรวมส่งของสำเร็จอย่างน้อย 1 รูป";
    if (anyBack && !f.edit && !f.back.length) return "มีของตีกลับ ถ่ายรูปรวมของตีกลับอย่างน้อย 1 รูป";
    if (missIds.length && !f.miss.length && !missIds.some((id) => f.lines[id].miss.length)) return "มีของขาด ถ่ายรูปของขาดในรายการที่ขาดอย่างน้อย 1 รูป";
    const newFiles = [f.proof, f.back, f.miss, f.work, ...missIds.map((id) => f.lines[id].miss)].reduce((n, list) => n + list.filter((u) => !isKept(u)).length, 0);
    if (newFiles > MAX_NEW_FILES) return `รูปใหม่ส่งได้ครั้งละไม่เกิน ${MAX_NEW_FILES} รูป (ตอนนี้ ${newFiles} รูป) ลบบางรูป แล้วกดแก้ไขเพิ่มรูปทีหลัง`;
    return "";
  };

  const save = (project: Project) => {
    const f = forms[project.key];
    if (!f || f.busy) return;
    const err = checkForm(project, f);
    if (err) return patchForm(project.key, (x) => ({ ...x, error: err }));
    const on = f.ids.filter((id) => f.lines[id].on);
    const offLines = f.ids.length - on.length;
    const go = () => {
      const off = f.ids.filter((id) => !f.lines[id].on);
      if (off.length && f.edit) {
        Alert.alert(`เอาติ๊กออก ${off.length} รายการ`, off.map((id) => lineOf(project.rows.find((r) => Number(r.id) === id)).name).join(", ") + " · กลับเป็นรอส่ง (ยังไม่ได้ส่ง)", [
          { text: "กลับไปแก้", style: "cancel" },
          { text: "บันทึก", style: "destructive", onPress: () => send(project, f, on) },
        ]);
        return;
      }
      Alert.alert(
        offLines > 0 ? `บันทึก ${on.length} รายการที่ติ๊ก` : f.edit ? "บันทึกการแก้ไข?" : "บันทึกส่งของหน้างานนี้?",
        offLines > 0 ? `อีก ${offLines} รายการที่ไม่ติ๊กยังเป็นรอส่ง (คันอื่น/รอบหน้าบันทึกต่อได้)` : "ตรวจจำนวนและรูปครบแล้วกดบันทึก",
        [{ text: offLines > 0 ? "กลับไปติ๊ก" : "ยกเลิก", style: "cancel" }, { text: "บันทึก", onPress: () => send(project, f, on) }]
      );
    };
    // เอาติ๊กรับคืนออก = ยกเลิกรับคืน · ถามก่อน
    const undo = f.rets.filter((r) => r.wasPicked && !r.on);
    if (undo.length) {
      Alert.alert(`ยกเลิกรับคืน ${undo.length} รายการ`, undo.map((r) => r.name).join(", ") + " · ของกลับไปรอรับรอบถัดไป", [
        { text: "กลับไปแก้", style: "cancel" },
        { text: "ยกเลิกรับคืน", style: "destructive", onPress: go },
      ]);
      return;
    }
    go();
  };

  const send = async (project: Project, f: FormState, on: number[]) => {
    const user = await getUser();
    if (!user.fullname.trim()) {
      Alert.alert("ไม่พบข้อมูลผู้ใช้", "แอปไม่สามารถระบุตัวตนของคุณได้ กรุณาออกจากระบบแล้วเข้าสู่ระบบใหม่");
      return;
    }
    patchForm(project.key, (x) => ({ ...x, busy: true, error: "" }));
    const lineById = (id: number) => lineOf(project.rows.find((r) => Number(r.id) === id));
    const missIds = on.filter((id) => (missOf(f.lines[id], lineById(id)) || 0) > 0);
    const form = new FormData();
    form.append(
      "items_data",
      JSON.stringify(
        on.map((id) => {
          const ln = lineById(id);
          const st = f.lines[id];
          const b = parseNum(st.b) || 0;
          return {
            log_id: id,
            max_qty: ln.max_qty,
            actual_qty: parseNum(st.a) || 0,
            damaged_qty: b, // ตีกลับ (ขาดเซิร์ฟเวอร์คิดเอง)
            missing_qty: missOf(st, ln) || 0,
            note: st.note.trim(),
            return_type: b > 0 ? st.type : "warehouse",
            repair_shop: b > 0 && st.type === "repair" ? st.shop.trim() : "",
          };
        })
      )
    );
    // ทุกรายการที่ฟอร์มเห็น (รวมที่ไม่ติ๊ก) ให้เซิร์ฟเวอร์เช็คว่าใบไม่ถูกแก้/เพิ่มบรรทัดหลังเปิดหน้า
    form.append("items_seen", JSON.stringify(f.ids.map((id) => ({ log_id: id, max_qty: lineById(id).max_qty }))));
    form.append("require_proof", "1"); // บังคับรูปรวมส่งของสำเร็จ (เหมือนเว็บ)
    // ฟอร์มแก้ไข: เอาติ๊กออก = บรรทัดกลับเป็นรอส่ง
    if (f.edit) form.append("unsend_ids", JSON.stringify(f.ids.filter((id) => !f.lines[id].on)));
    // รับคืนที่ฟอร์มเห็นทั้งหมด (ติ๊ก/ไม่ติ๊ก) · เซิร์ฟเวอร์ตรวจรายการห้ามส่งครบ + รับคืน/ยกเลิกรับคืนพร้อมบันทึกส่งของ
    if (f.rets.length) form.append("returns_data", JSON.stringify(f.rets.map((r) => ({ id: r.id, on: r.on, qty: r.wasPicked ? r.max : retQty(r) }))));
    form.append("work_note", f.workNote.trim());
    form.append("custom_time", "");
    form.append("role", user.role);
    form.append("fullname", user.fullname);
    const appendFiles = (uris: string[], field: string) =>
      uris.filter((u) => !isKept(u)).forEach((uri, i) => {
        const ext = (uri.split(".").pop() || "jpg").toLowerCase().replace(/\?.*$/, "");
        form.append(field, { uri, name: `img_${Date.now()}_${i}.${ext}`, type: `image/${ext === "jpg" ? "jpeg" : ext}` } as any);
      });
    // ไม่มีของขาดแล้ว (แก้ไข) = ล้างรูปรวมของขาด · กลุ่มอื่นคงรูปเดิมตามที่เห็นในฟอร์ม
    const groups: [string[], string, string][] = [
      [f.proof, "kept_proof_images", "proof_image[]"],
      [f.back, "kept_damaged_images", "damaged_image_group[]"],
      [missIds.length ? f.miss : [], "kept_missing_group_images", "missing_image_group[]"],
      [f.work, "kept_work_images", "work_image_group[]"],
    ];
    groups.forEach(([list, kept, field]) => {
      form.append(kept, JSON.stringify(list.filter(isKept)));
      appendFiles(list, field);
    });
    const keptMiss: Record<number, string[]> = {};
    missIds.forEach((id) => {
      keptMiss[id] = f.lines[id].miss.filter(isKept);
      appendFiles(f.lines[id].miss, `missing_item_image_${id}[]`);
    });
    form.append("kept_missing_item_images", JSON.stringify(keptMiss));
    try {
      // axios (XHR) — fetch ของ Expo ไม่รองรับไฟล์แบบ { uri, name, type } ใน FormData
      const response = await axios.post(`${API_BASE}/api_mobile.php?action=update_project_items`, form, {
        headers: { Accept: "application/json", "Content-Type": "multipart/form-data" },
        responseType: "text",
        transformResponse: (d) => d,
        validateStatus: () => true,
      });
      let result: any = null;
      try {
        result = JSON.parse(String(response.data ?? ""));
      } catch (e) {
        result = null;
      }
      if (result && result.status === "success") {
        closeForm(project.key, false);
        Alert.alert("บันทึกแล้ว", left(f, on) > 0 ? `ที่ไม่ติ๊ก ${left(f, on)} รายการ${f.edit ? "กลับเป็นรอส่ง" : "ยังรอส่ง"}` : "บันทึกส่งของหน้างานเรียบร้อย");
        fetchDeliveryDetail();
        return;
      }
      patchForm(project.key, (x) => ({ ...x, busy: false, error: (result && result.message) || "เซิร์ฟเวอร์ตอบกลับไม่ถูกต้อง ลองใหม่อีกครั้ง" }));
    } catch (e) {
      patchForm(project.key, (x) => ({ ...x, busy: false, error: "เน็ตเวิร์คหรือเซิร์ฟเวอร์ขัดข้อง ลองใหม่อีกครั้ง" }));
    }
  };
  const left = (f: FormState, on: number[]) => f.ids.length - on.length;

  // ---------- ส่วนแสดงผล ----------
  const openViewer = (list: Photo[], index = 0) => {
    if (list.length) setViewer({ list, index });
  };

  const renderForm = (project: Project, f: FormState) => {
    const lineById = (id: number) => lineOf(project.rows.find((r) => Number(r.id) === id));
    const on = f.ids.filter((id) => f.lines[id].on);
    const stat = { full: 0, back: 0, miss: 0 };
    on.forEach((id) => {
      const ln = lineById(id);
      const st = f.lines[id];
      const a = parseNum(st.a);
      if (a != null && !Number.isNaN(a) && a >= ln.max_qty) stat.full++;
      if ((parseNum(st.b) || 0) > 0) stat.back++;
      if ((missOf(st, ln) || 0) > 0) stat.miss++;
    });
    const allOn = on.length === f.ids.length;
    const key = project.key;
    const mustCount = f.rets.filter((r) => r.must).length;
    const retsBox = f.rets.length > 0 && (
      <View style={[s.retBox, mustCount > 0 && s.mustCard]}>
        <Text style={s.returnTitle}>รับของคืน / นำกลับ · {f.rets.length} รายการ</Text>
        <Text style={s.mustHint}>{"ติ๊ก = ขึ้นรถกลับแล้ว · ไม่ติ๊ก = รอรอบถัดไป" + (mustCount ? " · แถวแดงห้ามลงหน้างาน ต้องติ๊ก" : "")}</Text>
        {f.rets.map((r) => {
          const n = retQty(r);
          const note =
            r.wasPicked && !r.on
              ? "เอาติ๊กออก = ยกเลิกรับคืน ของกลับไปรอรับรอบถัดไป"
              : r.on && !r.wasPicked && n > 0 && n < r.max
                ? "รับ " + fmt(n) + " ที่เหลือ " + fmt(r.max - n) + " รอรอบถัดไป"
                : r.must && !r.on
                  ? "ห้ามลงหน้างาน ต้องติ๊กนำกลับก่อนจึงบันทึกได้"
                  : "";
          const state = r.wasPicked
            ? " · รับคืนแล้ว" + (r.by ? " โดย " + r.by : "")
            : r.must
              ? " · ห้ามลงหน้างาน ต้องนำกลับ"
              : r.late
                ? " · ยังไม่ได้รับคืน รับมาแล้วติ๊กย้อนหลังได้"
                : " · รับของคืนจากหน้างาน";
          return (
            <View key={r.id} style={[s.retRow, r.must && !r.on && s.retRowMust]}>
              <TouchableOpacity
                style={s.retTop}
                onPress={() => patchRet(key, r.id, { on: !r.on })}
                disabled={f.busy}
                accessibilityRole="checkbox"
                aria-checked={r.on}
                accessibilityLabel={(r.wasPicked ? "รับคืนแล้ว " : "รับคืน ") + r.name}
              >
                <View style={[s.tick, r.on && s.tickOn]}>
                  <Text style={s.tickMark}>{r.on ? "✓" : ""}</Text>
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.returnName}>{r.name || "-"}</Text>
                  <Text style={s.returnMeta}>{reasonText(r.reason) + state}</Text>
                </View>
              </TouchableOpacity>
              <View style={s.retQtyRow}>
                {r.wasPicked ? (
                  <Text style={s.returnQty}>
                    {fmt(r.max)} {r.unit}
                  </Text>
                ) : (
                  <>
                    <TextInput
                      style={[s.retInput, !r.on && { opacity: 0.5 }]}
                      value={r.qty}
                      onChangeText={(t) => patchRet(key, r.id, { qty: t.replace(/[^0-9.]/g, "") })}
                      editable={r.on && !f.busy}
                      keyboardType="decimal-pad"
                      selectTextOnFocus
                      accessibilityLabel={"จำนวนรับคืน " + r.name}
                    />
                    <Text style={s.muted}>
                      / {fmt(r.max)} {r.unit}
                    </Text>
                  </>
                )}
              </View>
              {!!note && <Text style={s.retNote}>{note}</Text>}
            </View>
          );
        })}
      </View>
    );
    return (
      <View style={s.form}>
        <View style={s.formHead}>
          <Text style={s.formTitle}>{f.edit ? "แก้ไขส่งของหน้างาน" : "บันทึกส่งของหน้างาน"}</Text>
          <TouchableOpacity style={s.formClose} onPress={() => closeForm(key, true)} disabled={f.busy}>
            <Text style={s.formCloseText}>ปิด</Text>
          </TouchableOpacity>
        </View>
        <View style={s.stats}>
          {[
            [`${on.length}/${f.ids.length}`, "ติ๊กส่ง", "#0f172a"],
            [String(stat.full), "ส่งครบ", "#059669"],
            [String(stat.back), "มีตีกลับ", stat.back ? "#ea580c" : "#94a3b8"],
            [String(stat.miss), "มีขาด", stat.miss ? "#dc2626" : "#94a3b8"],
          ].map(([v, l, c]) => (
            <View key={l} style={s.stat}>
              <Text style={[s.statNum, { color: c }]}>{v}</Text>
              <Text style={s.statLabel}>{l}</Text>
            </View>
          ))}
        </View>
        {retsBox}
        {f.edit ? (
          <View style={s.pickBar}>
            <Text style={s.pickBarText}>เอาติ๊กออก = กลับเป็นรอส่ง (ยังไม่ได้ส่ง)</Text>
          </View>
        ) : (
          <View style={s.pickBar}>
            <Text style={s.pickBarText}>ติ๊กรายการที่ส่งรอบนี้ แล้วกรอกส่งจริง · ไม่ติ๊ก = ยังไม่ส่ง</Text>
            <TouchableOpacity
              style={s.pickAll}
              onPress={() => patchForm(key, (x) => ({ ...x, error: "", lines: Object.fromEntries(x.ids.map((id) => [id, { ...x.lines[id], on: !allOn }])) }))}
            >
              <Text style={s.pickAllText}>{allOn ? "เอาติ๊กออกทั้งหมด" : "ติ๊กทุกรายการ"}</Text>
            </TouchableOpacity>
          </View>
        )}
        {on.some((id) => !lineById(id).missing_acked && parseNum(f.lines[id].a) !== lineById(id).max_qty) && (
          <TouchableOpacity
            style={s.fillAll}
            onPress={() => patchForm(key, (x) => ({ ...x, lines: Object.fromEntries(x.ids.map((id) => [id, x.lines[id].on && !lineById(id).missing_acked ? { ...x.lines[id], a: fmt(lineById(id).max_qty), b: "0" } : x.lines[id]])) }))}
          >
            <Text style={s.fillAllText}>{f.edit ? "ส่งครบทุกรายการ" : "ส่งครบทุกรายการที่ติ๊ก"}</Text>
          </TouchableOpacity>
        )}

        {f.ids.map((id) => {
          const ln = lineById(id);
          const st = f.lines[id];
          const miss = missOf(st, ln);
          const b = parseNum(st.b) || 0;
          const a = parseNum(st.a);
          const tone = !st.on ? "#cbd5e1" : miss == null ? "#94a3b8" : miss > 0 ? "#ef4444" : b > 0 ? "#f97316" : "#10b981";
          const pct = (n: number) => (ln.max_qty > 0 ? Math.max(0, Math.min(100, (n / ln.max_qty) * 100)) : 0);
          const msg = miss == null ? "กรอกจำนวนส่งจริง" : miss === 0 && b === 0 ? "ส่งครบ" : ["ส่งจริง " + fmt(a || 0), b > 0 ? "ตีกลับ " + fmt(b) : "", miss > 0 ? "ขาด " + fmt(miss) : ""].filter(Boolean).join(" · ") + unitText(ln.unit);
          const locked = ln.missing_acked;
          const tickLock = lockOf(f, ln);
          return (
            <View key={id} style={[s.fItem, !st.on && s.fItemOff, { borderLeftColor: tone }]}>
              <TouchableOpacity
                style={s.fTop}
                activeOpacity={tickLock ? 1 : 0.6}
                disabled={!!tickLock || f.busy}
                onPress={() => toggleLine(project, key, id, !st.on)}
                accessibilityRole="checkbox"
                aria-checked={st.on}
                accessibilityLabel={"ส่งรายการนี้ " + ln.name}
              >
                <View style={[s.tick, st.on && s.tickOn, !!tickLock && { opacity: 0.5 }]}>
                  <Text style={s.tickMark}>{st.on ? "✓" : ""}</Text>
                </View>
                <Text style={[s.fName, !st.on && { color: "#64748b", fontWeight: "500" }]}>
                  {ln.name || "-"}
                </Text>
                <View style={s.need}>
                  <Text style={s.needLabel}>ต้องส่ง </Text>
                  <Text style={s.needNum}>{fmt(ln.max_qty)}</Text>
                  {!!unitText(ln.unit) && <Text style={s.needUnit}>{unitText(ln.unit)}</Text>}
                </View>
              </TouchableOpacity>
              {!!tickLock && <Text style={s.ackNote}>{tickLock} · เอาติ๊กออกไม่ได้</Text>}
              {f.edit && !st.on && <Text style={s.retNote}>เอาติ๊กออก = กลับเป็นรอส่ง (ยังไม่ได้ส่ง)</Text>}
              {st.on && (
                <View style={{ marginTop: 10 }}>
                  {locked && <Text style={s.ackNote}>หน้าเช็คของส่งรับทราบของขาดแล้ว{ln.missing_ack_by ? ` (${ln.missing_ack_by})` : ""} · แก้จำนวนไม่ได้ เพิ่มรูปได้</Text>}
                  <View style={s.qtys}>
                    <View style={s.qty}>
                      <Text style={[s.qtyLabel, { color: "#047857" }]}>ส่งจริง</Text>
                      <Stepper value={st.a} tone="#86efac" disabled={locked} label={"ส่งจริง " + ln.name} onChange={(t) => setQty(key, ln, st, "a", t)} onStep={(d) => stepQty(key, ln, st, "a", d)} />
                    </View>
                    <View style={s.qty}>
                      <Text style={[s.qtyLabel, { color: "#c2410c" }]}>ตีกลับ</Text>
                      <Stepper value={st.b} tone="#fdba74" disabled={locked} label={"ตีกลับ " + ln.name} onChange={(t) => setQty(key, ln, st, "b", t)} onStep={(d) => stepQty(key, ln, st, "b", d)} />
                    </View>
                    <View style={s.qtyMiss}>
                      <Text style={[s.qtyLabel, { color: "#b91c1c" }]}>ขาด</Text>
                      <View style={[s.missOut, (miss || 0) > 0 && s.missOutOn]}>
                        <Text style={[s.missOutText, !(miss || 0) && { color: "#94a3b8" }]} accessibilityLabel={`ขาด ${ln.name} ${miss == null ? "-" : fmt(miss)}`}>
                          {miss == null ? "–" : fmt(miss)}
                        </Text>
                      </View>
                    </View>
                  </View>
                  <View style={s.meter}>
                    <View style={{ width: `${pct(a || 0)}%`, backgroundColor: "#10b981" }} />
                    <View style={{ width: `${pct(b)}%`, backgroundColor: "#f97316" }} />
                    <View style={{ width: `${pct(miss || 0)}%`, backgroundColor: "#ef4444" }} />
                  </View>
                  <View style={s.msgRow}>
                    <Text style={[s.msg, { color: miss == null ? "#64748b" : (miss || 0) > 0 ? "#b91c1c" : b > 0 ? "#c2410c" : "#047857" }]}>{msg}</Text>
                    {!locked && !(miss === 0 && b === 0) && (
                      <TouchableOpacity style={s.fill} onPress={() => patchLine(key, id, { a: fmt(ln.max_qty), b: "0" })}>
                        <Text style={s.fillText}>ส่งครบ {fmt(ln.max_qty) + unitText(ln.unit)}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  {b > 0 && (
                    <View style={s.backBox}>
                      <Text style={s.backTitle}>ของตีกลับ</Text>
                      <View style={s.seg}>
                        {(
                          [
                            ["warehouse", "กลับคลัง"],
                            ["repair", "ส่งซ่อมร้านนอก"],
                          ] as [ReturnType_, string][]
                        ).map(([t, label]) => (
                          <TouchableOpacity key={t} style={[s.segBtn, st.type === t && s.segOn]} onPress={() => patchLine(key, id, { type: t })} disabled={locked} accessibilityRole="radio" aria-checked={st.type === t}>
                            <Text style={[s.segText, st.type === t && s.segTextOn]}>{label}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                      {st.type === "repair" && (
                        <TextInput style={s.input} placeholder="ชื่อร้านซ่อม" placeholderTextColor="#94a3b8" value={st.shop} onChangeText={(t) => patchLine(key, id, { shop: t })} editable={!locked} />
                      )}
                    </View>
                  )}
                  {(miss || 0) > 0 && (
                    <Picker
                      onOpen={openViewer}
                      inset
                      title="รูปของขาดรายการนี้"
                      tone="#fca5a5"
                      list={st.miss}
                      onAdd={() => pickImage((uris) => patchLine(key, id, { miss: [...f.lines[id].miss, ...uris] }))}
                      onRemove={(i) => patchLine(key, id, { miss: st.miss.filter((_, x) => x !== i) })}
                    />
                  )}
                  <TextInput style={[s.input, { marginTop: 8 }]} placeholder="หมายเหตุ / สาเหตุ (ถ้ามี)" placeholderTextColor="#94a3b8" value={st.note} onChangeText={(t) => patchLine(key, id, { note: t })} editable={!locked} />
                </View>
              )}
            </View>
          );
        })}

        <Text style={s.secTitle}>รูปถ่าย</Text>
        <Picker onOpen={openViewer} title="รูปรวมส่งของสำเร็จ (ต้องมี)" hint="ถ่ายของที่ส่งถึงหน้างาน" tone="#a7f3d0" list={f.proof} onAdd={() => pickImage((u) => patchForm(key, (x) => ({ ...x, proof: [...x.proof, ...u] })))} onRemove={(i) => patchForm(key, (x) => ({ ...x, proof: x.proof.filter((_, j) => j !== i) }))} />
        {stat.back > 0 && (
          <Picker onOpen={openViewer} title={"รูปรวมของตีกลับ" + (f.edit ? "" : " (ต้องมี)")} hint="ถ่ายของที่เอากลับ (เสียหาย/ไม่รับ)" tone="#fdba74" list={f.back} onAdd={() => pickImage((u) => patchForm(key, (x) => ({ ...x, back: [...x.back, ...u] })))} onRemove={(i) => patchForm(key, (x) => ({ ...x, back: x.back.filter((_, j) => j !== i) }))} />
        )}
        {/* รูปรวมของขาด: เอาออก (ผู้ใช้สั่ง 20 พ.ย. 69 ตามเว็บ) · ถ่ายรูปของขาดในรายการที่ขาดแทน · รูปรวมเดิมไม่ลบ (ส่ง kept กลับตอนบันทึก) */}
        <Text style={s.secTitle}>งานเพิ่มเติมที่ทำ (ถ้ามี)</Text>
        <TextInput style={[s.input, s.workNote]} multiline placeholder="เช่น เก็บเงินมัดจำมาแล้ว, ติดตั้งบัวเพิ่ม 2 จุด" placeholderTextColor="#94a3b8" value={f.workNote} onChangeText={(t) => patchForm(key, (x) => ({ ...x, workNote: t }))} />
        <Picker onOpen={openViewer} title="รูปงานเพิ่มเติม" tone="#bfdbfe" list={f.work} onAdd={() => pickImage((u) => patchForm(key, (x) => ({ ...x, work: [...x.work, ...u] })))} onRemove={(i) => patchForm(key, (x) => ({ ...x, work: x.work.filter((_, j) => j !== i) }))} />

        {!!f.error && (
          <Text style={s.formError} accessibilityRole="alert">
            {f.error}
          </Text>
        )}
        <View style={s.formBtns}>
          <TouchableOpacity style={[s.btn, s.btnGhost]} onPress={() => closeForm(key, true)} disabled={f.busy}>
            <Text style={s.btnGhostText}>ยกเลิก</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.btn, s.btnPrimary, f.busy && { opacity: 0.6 }]} onPress={() => save(project)} disabled={f.busy}>
            <Text style={s.btnPrimaryText}>{f.busy ? "กำลังบันทึก..." : f.edit ? "บันทึกการแก้ไข" : "บันทึกส่งของ"}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderItems = (project: Project) => {
    const shownPack = new Set<number>(); // รายการเดียวกันหลายบรรทัดในใบ แสดงรูปจัดของที่บรรทัดแรก
    const tally: Record<string, number> = {};
    project.rows.forEach((r) => (tally[stateOf(r.delivery_status)[0]] = (tally[stateOf(r.delivery_status)[0]] || 0) + 1));
    return (
      <View>
        <View style={s.listHead}>
          <Text style={s.listTitle}>
            รายการในใบ <Text style={s.muted}>{project.rows.length} รายการ</Text>
          </Text>
          <Text style={s.tally}>
            {(["done", "issue", "repair", "pending", "other"] as const)
              .filter((k) => tally[k])
              .map((k) => ({ done: "ส่งครบ", issue: "ส่งไม่ครบ", repair: "ส่งซ่อม", pending: "รอส่ง", other: "อื่น ๆ" })[k] + " " + tally[k])
              .join(" · ")}
          </Text>
        </View>
        <View style={s.items}>
          {project.rows.map((row, idx) => {
            const ln = lineOf(row);
            const [stKey, stName] = stateOf(row.delivery_status);
            const col = ST_COLOR[stKey];
            const pid = Number(row.project_item_id);
            let pack: Photo[] = [];
            let xsubs: ExtraSub[] = [];
            if (row.is_check_sub) pack = extraPhotos(extras.sub_photos[String(row.check_sub_id)], "จัดของรอบ " + extras.round + " · " + ln.name);
            else if (!ln.is_sub && !shownPack.has(pid)) {
              shownPack.add(pid);
              pack = extraPhotos(extras.photos[String(pid)], "จัดของรอบ " + extras.round + " · " + ln.name);
              xsubs = extras.subs[String(pid)] || [];
            }
            const missPhotos: Photo[] = ln.missing_qty > 0 ? splitList(ln.missing_image).map((x) => ({ src: toUri(x), cap: "ของขาด · " + ln.name })) : [];
            const chips = stKey !== "pending" && stKey !== "done";
            return (
              <View key={row.id} style={[s.item, idx > 0 && s.itemSep]}>
                <View style={[s.itemBar, { backgroundColor: col.bar }]} />
                <View style={s.itemRow}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.itemName}>
                      {ln.name || "-"}
                    </Text>
                    {!ln.is_sub && !!row.model_name && <Text style={s.model}>รุ่น {row.model_name}</Text>}
                    {(pack.length > 0 || missPhotos.length > 0) && (
                      <View style={s.picRow}>
                        <PicButton onOpen={openViewer} label="รูปจัดของ" list={pack} />
                        <PicButton onOpen={openViewer} label="รูปของขาด" list={missPhotos} />
                      </View>
                    )}
                  </View>
                  <View style={{ alignItems: "flex-end", gap: 4 }}>
                    <Text style={s.itemQty}>
                      {fmt(ln.max_qty)}
                      <Text style={s.itemUnit}>{unitText(ln.unit)}</Text>
                    </Text>
                    <View style={[s.badge, { backgroundColor: col.bg }]}>
                      <Text style={[s.badgeText, { color: col.ink }]}>{stName}</Text>
                    </View>
                  </View>
                </View>
                {stKey !== "pending" && (chips || !!ln.repair_shop || !!ln.note) && (
                  <View style={{ marginTop: 6, gap: 4 }}>
                    {chips && (
                      <View style={s.chips}>
                        <Text style={[s.chip, s.chipOk]}>ส่งจริง {fmt(ln.actual_qty)}</Text>
                        {ln.returned_qty > 0 && <Text style={[s.chip, s.chipBack]}>ตีกลับ {fmt(ln.returned_qty)} · {ln.return_type === "repair" ? "ส่งซ่อม" : "กลับคลัง"}</Text>}
                        {ln.missing_qty > 0 && <Text style={[s.chip, s.chipMiss]}>ขาด {fmt(ln.missing_qty)}{ln.missing_acked ? " · รับทราบแล้ว" : ""}</Text>}
                      </View>
                    )}
                    {!!ln.repair_shop && (
                      <Text style={s.note}>
                        <Text style={s.muted}>ร้านซ่อม </Text>
                        {ln.repair_shop}
                      </Text>
                    )}
                    {!!ln.note && (
                      <Text style={s.note}>
                        <Text style={s.muted}>หมายเหตุ </Text>
                        {ln.note}
                      </Text>
                    )}
                  </View>
                )}
                {xsubs.map((sub) => (
                  <View key={sub.id} style={s.xsub}>
                    <Text style={s.xsubName}>└ {sub.name}</Text>
                    <PicButton onOpen={openViewer} label="รูป" list={extraPhotos(sub.photos, "จัดของรอบ " + extras.round + " · " + sub.name)} />
                    <Text style={s.xsubQty}>
                      {fmt(sub.qty)} {sub.unit}
                    </Text>
                  </View>
                ))}
              </View>
            );
          })}
        </View>
      </View>
    );
  };

  // หลักฐานการส่ง: รูปรวม/งานเพิ่มเติม บันทึกครั้งเดียวต่อหน้างาน (เก็บซ้ำทุกบรรทัด) → แสดงครั้งเดียว
  const renderEvidence = (project: Project) => {
    const saved = project.rows.filter((r) => r.delivery_status !== PENDING).map(lineOf);
    if (!saved.length) return null;
    const union = (pick: (ln: Line) => string | null) => Array.from(new Set(saved.flatMap((ln) => splitList(pick(ln)).map(toUri))));
    const proof = union((ln) => ln.proof_image);
    const back = saved.some((ln) => ln.returned_qty > 0) ? union((ln) => ln.damaged_image) : [];
    const miss = saved.some((ln) => ln.missing_qty > 0) ? union((ln) => ln.missing_group_image) : [];
    const work = union((ln) => ln.work_image);
    const notes = Array.from(new Set(saved.map((ln) => String(ln.work_note || "").trim()).filter(Boolean)));
    if (!proof.length && !back.length && !miss.length && !work.length && !notes.length) return null;
    const block = (label: string, list: string[]) =>
      list.length ? (
        <View style={s.evBlock} key={label}>
          <Text style={s.evLabel}>
            {label} <Text style={s.muted}>{list.length} รูป</Text>
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <Thumbs onOpen={openViewer} list={list} />
          </ScrollView>
        </View>
      ) : null;
    return (
      <View style={[s.card, { marginTop: 12 }]}>
        <Text style={s.secTitleCard}>หลักฐานการส่ง</Text>
        <Text style={s.muted}>รูปรวมของหน้างานนี้ที่ถ่ายตอนบันทึกส่ง · กดรูปเพื่อดูรูปใหญ่</Text>
        {block("รูปส่งของ", proof)}
        {block("รูปของตีกลับ", back)}
        {block("รูปของขาด (รวม)", miss)}
        {(notes.length > 0 || work.length > 0) && (
          <View style={s.evBlock}>
            <Text style={s.evLabel}>งานเพิ่มเติม</Text>
            {notes.length > 0 && <Text style={s.workText}>{notes.join("\n")}</Text>}
            {work.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <Thumbs onOpen={openViewer} list={work} />
              </ScrollView>
            )}
          </View>
        )}
      </View>
    );
  };

  const formatThaiDate = (dateStr: string, deliveredAt?: string) => {
    const v = deliveredAt && !String(deliveredAt).startsWith("0000") ? deliveredAt : dateStr;
    const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}:\d{2}))?/);
    if (!m) return "ไม่ระบุ";
    let y = Number(m[1]);
    if (y > 2500) y -= 543; // แสดงปี ค.ศ. ทั้งแอป
    return `${m[3]}/${m[2]}/${y}${m[4] ? " เวลา " + m[4] + " น." : ""}`;
  };

  const renderProject = (project: Project, pIndex: number) => {
    const first = project.rows[0] || {};
    const f = forms[project.key];
    const pending = project.rows.filter((r) => r.delivery_status === PENDING);
    const saved = project.rows.filter((r) => r.delivery_status !== PENDING);
    // ช่องทางติดต่อ: เบอร์หน้างาน/ผู้ติดต่อ/ลูกค้า แยกด้วย , / | · ตัดซ้ำ
    const phones: { label: string; phone: string }[] = [];
    const seen = new Set<string>();
    [
      ["ผู้ติดต่อ", first.contact_phone],
      ["เบอร์หน้างาน", first.p_phone],
      ["เบอร์ลูกค้า", first.phone_number],
    ].forEach(([label, v]) =>
      String(v || "")
        .split(/[,/|]/)
        .map((p) => p.trim())
        .filter((p) => p.replace(/[^0-9]/g, "").length >= 8)
        .forEach((p) => {
          const num = p.replace(/[^0-9]/g, "");
          if (!seen.has(num)) {
            seen.add(num);
            phones.push({ label: String(label), phone: p });
          }
        })
    );
    const addr = String(first.p_address || [first.address, first.sub_district, first.district, first.province, first.zip_code].filter(Boolean).join(" ")).replace(/^[\s-]+/, "").trim();
    const contact = String(first.contact_person || "").trim();
    return (
      <View key={project.key} style={[s.site, pIndex > 0 && s.siteSep]}>
        <View style={s.card}>
          <Text style={s.label}>หน้างาน / โครงการ</Text>
          <Text style={s.siteName}>{first.project_name || "ไม่ระบุโครงการ"}</Text>
          <View style={s.info}>
            <View style={s.infoRow}>
              <Text style={s.infoKey}>หน่วยงาน</Text>
              <Text style={s.infoVal}>{first.customer_name || "ไม่ระบุลูกค้า"}</Text>
            </View>
            <View style={s.infoRow}>
              <Text style={s.infoKey}>ผู้ติดต่อ</Text>
              <Text style={[s.infoVal, !contact || contact === "-" ? s.muted : null]}>{contact && contact !== "-" ? contact : "ไม่ระบุ"}</Text>
            </View>
            <View style={s.infoRow}>
              <Text style={s.infoKey}>โทร / ติดต่อ</Text>
              <View style={[s.infoVal, s.chipsWrap]}>
                {phones.length ? (
                  phones.map((p) => (
                    <TouchableOpacity key={p.phone} style={s.tel} onPress={() => Linking.openURL("tel:" + p.phone.replace(/[^0-9]/g, ""))} accessibilityRole="button" accessibilityLabel={"โทร " + p.phone}>
                      <Text style={s.telText}>
                        {p.phone} <Text style={s.telSmall}>กดโทร</Text>
                      </Text>
                    </TouchableOpacity>
                  ))
                ) : (
                  <Text style={s.muted}>ไม่ระบุ</Text>
                )}
              </View>
            </View>
            <View style={s.infoRow}>
              <Text style={s.infoKey}>ที่อยู่</Text>
              <Text style={s.infoVal}>
                {addr || <Text style={s.muted}>ไม่ระบุที่อยู่</Text>}
                {mapLink ? (
                  <Text style={s.mapLink} onPress={() => Linking.openURL(mapLink)}>
                    {"  "}เปิดแผนที่
                  </Text>
                ) : (
                  <Text style={s.muted}>{"  "}ยังไม่มีลิงก์แผนที่ (แนบที่ตารางจัดส่ง)</Text>
                )}
              </Text>
            </View>
            {!!first.delivery_date && (
              <View style={s.infoRow}>
                <Text style={s.infoKey}>{pending.length ? "วันที่ส่ง" : "ส่งเมื่อ"}</Text>
                <Text style={s.infoVal}>{formatThaiDate(first.delivery_date, first.delivered_at)}</Text>
              </View>
            )}
          </View>
          {!f && pending.length > 0 && (
            <TouchableOpacity style={s.mainBtn} onPress={() => openForm(project, false)} accessibilityRole="button">
              <Text style={s.mainBtnText}>
                บันทึกส่งของหน้างานนี้ <Text style={s.mainBtnSub}>· {pending.length} รายการ{saved.length ? "ที่ยังไม่ส่ง" : ""}</Text>
              </Text>
            </TouchableOpacity>
          )}
          {!f && saved.length > 0 && (
            <TouchableOpacity style={[s.mainBtn, s.mainBtnEdit, pending.length > 0 && s.mainBtnSmall]} onPress={() => openForm(project, true)} accessibilityRole="button">
              <Text style={s.mainBtnEditText}>
                {pending.length ? "แก้ไขที่บันทึกแล้ว" : "แก้ไขข้อมูลที่บันทึกส่ง"} <Text style={s.mainBtnSub}>· {saved.length} รายการ</Text>
              </Text>
            </TouchableOpacity>
          )}
        </View>
        {f ? (
          renderForm(project, f)
        ) : (
          <>
            {renderItems(project)}
            {Number(first.project_id) === Number(extras.project) && extras.other_subs.length > 0 && (
              <View style={[s.card, { marginTop: 12 }]}>
                <Text style={s.evLabel}>
                  รายการย่อยอื่นที่ขึ้นรถรอบ {extras.round} <Text style={s.muted}>จากหน้าเช็คของส่ง ไม่อยู่ในใบส่ง</Text>
                </Text>
                {extras.other_subs.map((sub) => (
                  <View key={sub.id} style={[s.xsub, { paddingLeft: 0 }]}>
                    <Text style={s.xsubName}>
                      └ {sub.name}
                      {sub.parent ? <Text style={s.muted}> ส่วนของ {sub.parent}</Text> : null}
                    </Text>
                    <PicButton onOpen={openViewer} label="รูป" list={extraPhotos(sub.photos, "จัดของรอบ " + extras.round + " · " + sub.name)} />
                    <Text style={s.xsubQty}>
                      {fmt(sub.qty)} {sub.unit}
                    </Text>
                  </View>
                ))}
              </View>
            )}
            {renderEvidence(project)}
          </>
        )}
      </View>
    );
  };

  const v = viewer ? viewer.list[viewer.index] : null;
  return (
    <View style={{ flex: 1 }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={s.container}>
          <ScrollView contentContainerStyle={{ paddingBottom: 60 }} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={["#2563eb"]} />}>
            <LinearGradient colors={["#1e3a8a", "#2563eb", "#3b82f6"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.head}>
              <View style={s.headTop}>
                <TouchableOpacity onPress={() => router.push("/DriverTasks")} style={s.back} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="ย้อนกลับไปหน้าใบงาน">
                  <ChevronLeft size={18} color="#ffffff" />
                  <Text style={s.backText}>ย้อนกลับ</Text>
                </TouchableOpacity>
                {rows.length > 0 && (
                  <View style={[s.pill, pendingCount ? s.pillPending : problemCount ? s.pillIssue : s.pillDone]}>
                    <Text style={[s.pillText, { color: pendingCount ? "#92400e" : problemCount ? "#991b1b" : "#166534" }]}>
                      {pendingCount ? `รอส่ง ${pendingCount} รายการ` : problemCount ? `ส่งแล้ว · มีปัญหา ${problemCount} รายการ` : "ส่งครบแล้ว"}
                    </Text>
                  </View>
                )}
              </View>
              <Text style={s.kicker}>ใบส่งของ {String(do_no || "")}</Text>
              <Text style={s.title}>หน้างาน {displayDoNo}</Text>
              {rows.length > 0 && (
                <View style={s.meta}>
                  <Text style={s.metaKey}>รถ / คนส่ง</Text>
                  <Text style={s.metaVal}>{String(rows[0].sender_name || "").trim() || "ไม่ระบุ"}</Text>
                </View>
              )}
            </LinearGradient>

            <View style={s.body}>
              {/* ห้ามส่ง · ต้องนำกลับ: รายการถูกลบหลังขึ้นรถไปกับใบนี้ (เว็บ 21 พ.ย. 69) บนสุด · กดรับคืนครบก่อนจึงบันทึกส่งของได้ */}
              {mustReturns.length > 0 && (
                <View style={[s.returnCard, s.mustCard]}>
                  <Text style={s.returnTitle}>ห้ามส่ง · ต้องนำกลับ {mustReturns.length} รายการ</Text>
                  <Text style={s.mustHint}>
                    {"รายการเหล่านี้ถูกลบหรือยกเลิกหลังขึ้นรถแล้ว ห้ามลงที่หน้างาน " + (returnsKey ? "ติ๊กนำกลับในฟอร์มบันทึกส่งของ" : 'กด "รับคืนแล้ว" ให้ครบก่อน จึงบันทึกส่งของได้')}
                  </Text>
                  {mustReturns.map(renderReturnRow)}
                </View>
              )}

              {/* รับของคืนจากหน้างาน (ขากลับ): ของที่ส่งเกินจำนวน/รายการถูกลบ ไม่เข้าคลัง · สรุปบนสุด ติ๊กในฟอร์มบันทึกส่งของ/แก้ไข */}
              {otherReturns.length > 0 && (
                <View style={s.returnCard}>
                  <Text style={s.returnTitle}>รับของคืนจากหน้างาน (ขากลับ) {otherReturns.length} รายการ</Text>
                  {!!returnsKey && <Text style={s.mustHint}>ติ๊กรับคืนในฟอร์มบันทึกส่งของ</Text>}
                  {otherReturns.map(renderReturnRow)}
                </View>
              )}

              {projects.map(renderProject)}

              {/* ปิดจ๊อบบิลนี้: งานในตารางงานขนส่งของใบนี้ = ส่งเสร็จแล้ว · บันทึกส่งครบ + รับคืนครบก่อน · ยกเลิก = กลับเป็นกำลังส่ง */}
              {!!job && job.jobs > 0 && (() => {
                const closed = job.open === 0;
                const block = job.pending > 0 ? "บันทึกส่งครบทุกรายการก่อน จึงปิดจ๊อบได้" : job.must > 0 ? "กดรับคืนรายการห้ามส่งให้ครบก่อน จึงปิดจ๊อบได้" : "";
                return (
                  <View style={s.jobCard}>
                    <Text style={s.jobTitle}>ปิดจ๊อบ</Text>
                    <Text style={s.muted}>
                      {closed ? "งานในตารางงานขนส่งส่งเสร็จแล้ว" + (job.closed_at ? " " + job.closed_at.slice(8, 10) + "/" + job.closed_at.slice(5, 7) + "/" + job.closed_at.slice(0, 4) + " " + job.closed_at.slice(11, 16) : "") : block || "กดแล้วงานในตารางงานขนส่งของใบนี้ = ส่งเสร็จแล้ว"}
                    </Text>
                    <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
                      <TouchableOpacity
                        style={[s.jobBtn, (closed || !!block || jobBusy) && { opacity: 0.5 }]}
                        disabled={closed || !!block || jobBusy}
                        onPress={() => runJob(false)}
                        accessibilityRole="button"
                        accessibilityLabel="ปิดจ๊อบบิลนี้"
                      >
                        <Text style={s.jobBtnText}>{closed ? "ปิดจ๊อบแล้ว" : "ปิดจ๊อบบิลนี้"}</Text>
                      </TouchableOpacity>
                      {closed && (
                        <TouchableOpacity style={[s.jobUndo, jobBusy && { opacity: 0.5 }]} disabled={jobBusy} onPress={() => runJob(true)} accessibilityRole="button" accessibilityLabel="ยกเลิกปิดจ๊อบ">
                          <Text style={s.jobUndoText}>ยกเลิกปิดจ๊อบ</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })()}
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>

      {/* ยืนยันรับคืน: แก้จำนวนได้ (รับไม่ครบ ส่วนที่เหลือรอรอบถัดไป) */}
      <Modal visible={!!pickReturn} transparent animationType="fade" onRequestClose={() => setPickReturn(null)}>
        <View style={s.modalDim}>
          {pickReturn && (
            <View style={s.returnModal}>
              <Text style={s.returnModalTitle}>รับของคืนแล้ว</Text>
              <Text style={s.returnMeta}>{pickReturn.label}</Text>
              <TextInput style={s.returnInput} value={pickReturn.qty} onChangeText={(t) => setPickReturn({ ...pickReturn, qty: t, error: "" })} keyboardType="decimal-pad" accessibilityLabel="จำนวนที่รับคืน" />
              {!!pickReturn.error && <Text style={s.returnError}>{pickReturn.error}</Text>}
              <View style={{ flexDirection: "row", gap: 10 }}>
                <TouchableOpacity style={[s.returnModalBtn, { backgroundColor: "#e2e8f0" }]} onPress={() => setPickReturn(null)} disabled={pickReturn.busy}>
                  <Text style={{ fontWeight: "700", color: "#334155" }}>ยกเลิก</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.returnModalBtn, { backgroundColor: "#ef4444" }, pickReturn.busy && { opacity: 0.6 }]}
                  disabled={pickReturn.busy}
                  onPress={async () => {
                    const qty = Number(pickReturn.qty);
                    if (!(qty > 0)) return setPickReturn({ ...pickReturn, error: "ใส่จำนวนที่รับคืน" });
                    if (qty > pickReturn.max + 0.001) return setPickReturn({ ...pickReturn, error: "รับคืนได้ไม่เกิน " + pickReturn.max });
                    setPickReturn({ ...pickReturn, busy: true, error: "" });
                    try {
                      const user = await getUser();
                      const form = new FormData();
                      form.append("do_no", String(do_no));
                      form.append("return_id", String(pickReturn.id));
                      form.append("qty", String(qty));
                      form.append("fullname", user.fullname);
                      const res = await axios.post(`${API_BASE}/api_mobile.php?action=pick_delivery_return`, form, { headers: { "Content-Type": "multipart/form-data" } });
                      if (res.data?.status !== "success") throw new Error(res.data?.message || "บันทึกไม่สำเร็จ");
                      setPickReturn(null);
                      const left = Number(res.data.left) || 0;
                      Alert.alert("บันทึกรับคืนแล้ว", left > 0 ? "ที่เหลือ " + left + " รอรอบถัดไป" : "");
                      fetchDeliveryDetail();
                    } catch (err: any) {
                      setPickReturn({ ...pickReturn, busy: false, error: err?.message || "บันทึกไม่สำเร็จ" });
                    }
                  }}
                >
                  <Text style={{ fontWeight: "800", color: "#fff" }}>{pickReturn.busy ? "กำลังบันทึก..." : "ยืนยันรับคืน"}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </Modal>

      {/* ดูรูปใหญ่ เลื่อนรูปก่อนหน้า/ถัดไปได้ */}
      <Modal visible={!!viewer} transparent animationType="fade" onRequestClose={() => setViewer(null)}>
        <View style={s.viewer}>
          <TouchableOpacity style={s.viewerClose} onPress={() => setViewer(null)} accessibilityRole="button" accessibilityLabel="ปิดรูป">
            <Text style={s.viewerCloseText}>ปิด</Text>
          </TouchableOpacity>
          {v && <Image source={{ uri: v.src }} style={s.viewerImg} resizeMode="contain" />}
          {!!v && (!!v.cap || (viewer?.list.length || 0) > 1) && (
            <Text style={s.viewerCap}>
              {v.cap}
              {(viewer?.list.length || 0) > 1 ? ` (${(viewer?.index || 0) + 1}/${viewer?.list.length})` : ""}
            </Text>
          )}
          {viewer && viewer.list.length > 1 && (
            <View style={s.viewerNav}>
              <TouchableOpacity style={s.viewerBtn} onPress={() => setViewer({ ...viewer, index: (viewer.index - 1 + viewer.list.length) % viewer.list.length })}>
                <Text style={s.viewerBtnText}>ก่อนหน้า</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.viewerBtn} onPress={() => setViewer({ ...viewer, index: (viewer.index + 1) % viewer.list.length })}>
                <Text style={s.viewerBtnText}>ถัดไป</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#eef2f7" },
  muted: { color: "#94a3b8", fontWeight: "400" },

  // หัวหน้า
  head: { paddingTop: Platform.OS === "ios" ? 56 : 36, paddingBottom: 18, paddingHorizontal: 16, borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  headTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  back: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 6, paddingLeft: 8, paddingRight: 14, borderRadius: 999, borderWidth: 1, borderColor: "rgba(255,255,255,0.3)", backgroundColor: "rgba(255,255,255,0.12)" },
  backText: { color: "#fff", fontSize: 14, fontWeight: "600" },
  pill: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999 },
  pillPending: { backgroundColor: "#fef3c7" },
  pillIssue: { backgroundColor: "#fee2e2" },
  pillDone: { backgroundColor: "#dcfce7" },
  pillText: { fontSize: 12.5, fontWeight: "700" },
  kicker: { color: "#bfdbfe", fontSize: 13 },
  title: { color: "#fff", fontSize: 22, fontWeight: "800", marginTop: 2 },
  meta: { marginTop: 12, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: "rgba(255,255,255,0.18)", backgroundColor: "rgba(15,23,42,0.16)" },
  metaKey: { color: "#bfdbfe", fontSize: 12 },
  metaVal: { color: "#fff", fontSize: 15, fontWeight: "700", marginTop: 2 },

  body: { paddingHorizontal: 12, paddingTop: 14 },
  site: {},
  siteSep: { marginTop: 24, paddingTop: 18, borderTopWidth: 1, borderTopColor: "#cbd5e1", borderStyle: "dashed" },
  card: { backgroundColor: "#fff", borderRadius: 16, borderWidth: 1, borderColor: "#e2e8f0", padding: 14, shadowColor: "#0f172a", shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.08, shadowRadius: 14, elevation: 2 },
  label: { color: "#64748b", fontSize: 12.5 },
  siteName: { fontSize: 18, fontWeight: "800", color: "#0f172a", marginTop: 2, marginBottom: 8 },
  info: { borderTopWidth: 1, borderTopColor: "#eef2f6" },
  infoRow: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: "#eef2f6" },
  infoKey: { color: "#64748b", fontSize: 12.5 },
  infoVal: { color: "#0f172a", fontSize: 15, fontWeight: "500", marginTop: 1 },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  tel: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: "#bfdbfe", backgroundColor: "#eff6ff" },
  telText: { color: "#1e40af", fontWeight: "700", fontSize: 14.5 },
  telSmall: { color: "#2563eb", fontWeight: "500", fontSize: 12 },
  mapLink: { color: "#2563eb", fontWeight: "700", fontSize: 13.5, textDecorationLine: "underline" },
  mainBtn: { marginTop: 14, paddingVertical: 14, borderRadius: 14, backgroundColor: "#2563eb", alignItems: "center", shadowColor: "#1d4ed8", shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.3, shadowRadius: 10, elevation: 3 },
  mainBtnText: { color: "#fff", fontSize: 16, fontWeight: "700" },
  mainBtnSub: { fontWeight: "400" },
  mainBtnEdit: { backgroundColor: "#fff", borderWidth: 1.5, borderColor: "#93c5fd", shadowOpacity: 0.08 },
  mainBtnEditText: { color: "#1e40af", fontSize: 16, fontWeight: "700" },
  mainBtnSmall: { marginTop: 8, paddingVertical: 10 },

  // รายการในใบ
  listHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: 4, marginTop: 18, marginBottom: 8, marginHorizontal: 4 },
  listTitle: { fontSize: 15.5, fontWeight: "800", color: "#0f172a" },
  tally: { fontSize: 12.5, color: "#64748b" },
  items: { backgroundColor: "#fff", borderRadius: 16, borderWidth: 1, borderColor: "#e2e8f0", overflow: "hidden" },
  item: { paddingVertical: 11, paddingRight: 12, paddingLeft: 16 },
  itemSep: { borderTopWidth: 1, borderTopColor: "#eef2f6" },
  itemBar: { position: "absolute", left: 0, top: 10, bottom: 10, width: 3, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  itemRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  itemName: { fontSize: 15, fontWeight: "700", color: "#0f172a", lineHeight: 21 },
  model: { fontSize: 12.5, color: "#64748b", marginTop: 1 },
  itemQty: { fontSize: 17, fontWeight: "800", color: "#0f172a" },
  itemUnit: { fontSize: 13, color: "#64748b", fontWeight: "500" },
  badge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  badgeText: { fontSize: 12, fontWeight: "700" },
  picRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  picBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: "#cbd5e1", backgroundColor: "#fff" },
  picBtnText: { fontSize: 12, color: "#334155", fontWeight: "500" },
  picBtnNum: { color: "#2563eb", fontWeight: "800" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { fontSize: 12, fontWeight: "700", paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, borderWidth: 1, overflow: "hidden" },
  chipOk: { borderColor: "#86efac", backgroundColor: "#f0fdf4", color: "#047857" },
  chipBack: { borderColor: "#fdba74", backgroundColor: "#fff7ed", color: "#c2410c" },
  chipMiss: { borderColor: "#fca5a5", backgroundColor: "#fef2f2", color: "#b91c1c" },
  note: { fontSize: 13.5, color: "#0f172a" },
  xsub: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 6, paddingLeft: 14 },
  xsubName: { flex: 1, fontSize: 13.5, color: "#334155" },
  xsubQty: { fontSize: 13.5, fontWeight: "700", color: "#0f172a" },

  // หลักฐานการส่ง
  secTitleCard: { fontSize: 15.5, fontWeight: "800", color: "#0f172a" },
  evBlock: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: "#eef2f6", gap: 6 },
  evLabel: { fontSize: 13.5, fontWeight: "700", color: "#334155" },
  workText: { fontSize: 14, color: "#0f172a", backgroundColor: "#f8fafc", borderLeftWidth: 3, borderLeftColor: "#93c5fd", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  thumbRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  thumbWrap: { position: "relative" },
  thumb: { width: 64, height: 64, borderRadius: 10, backgroundColor: "#e2e8f0", borderWidth: 1, borderColor: "#cbd5e1" },
  thumbX: { position: "absolute", top: -6, right: -6, width: 22, height: 22, borderRadius: 11, backgroundColor: "#ef4444", alignItems: "center", justifyContent: "center" },
  thumbXText: { color: "#fff", fontWeight: "800", fontSize: 14, lineHeight: 16 },

  // ฟอร์ม
  form: { marginTop: 12, backgroundColor: "#f1f5f9", borderRadius: 18, borderWidth: 1, borderColor: "#dbe3ee", overflow: "hidden" },
  formHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingVertical: 12, backgroundColor: "#1e40af" },
  formTitle: { color: "#fff", fontSize: 17, fontWeight: "800" },
  formClose: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: "rgba(255,255,255,0.35)", backgroundColor: "rgba(255,255,255,0.16)" },
  formCloseText: { color: "#fff", fontWeight: "700" },
  stats: { flexDirection: "row", gap: 6, padding: 10, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#e2e8f0" },
  stat: { flex: 1, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 10, borderWidth: 1, borderColor: "#e2e8f0", backgroundColor: "#f8fafc" },
  statNum: { fontSize: 17, fontWeight: "800" },
  statLabel: { fontSize: 11.5, color: "#64748b" },
  pickBar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6, paddingHorizontal: 12, paddingTop: 12 },
  pickBarText: { flex: 1, minWidth: 180, fontSize: 12.5, color: "#475569", fontWeight: "600" },
  pickAll: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: "#93c5fd", backgroundColor: "#eff6ff" },
  pickAllText: { fontSize: 12.5, color: "#1d4ed8", fontWeight: "700" },
  fillAll: { marginHorizontal: 12, marginTop: 10, paddingVertical: 9, borderRadius: 12, borderWidth: 1, borderColor: "#86efac", backgroundColor: "#f0fdf4", alignItems: "center" },
  fillAllText: { color: "#047857", fontWeight: "700", fontSize: 13.5 },
  fItem: { marginHorizontal: 12, marginTop: 10, padding: 12, paddingLeft: 14, borderRadius: 14, borderWidth: 1, borderColor: "#e2e8f0", borderLeftWidth: 4, backgroundColor: "#fff" },
  fItemOff: { backgroundColor: "#f8fafc", paddingVertical: 10 },
  fTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  tick: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: "#94a3b8", backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  tickOn: { borderColor: "#2563eb", backgroundColor: "#2563eb" },
  tickMark: { color: "#fff", fontWeight: "900", fontSize: 14, lineHeight: 16 },
  fName: { flex: 1, fontSize: 15, fontWeight: "700", color: "#0f172a", lineHeight: 21 },
  need: { flexDirection: "row", alignItems: "baseline", paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, borderWidth: 1, borderColor: "#bfdbfe", backgroundColor: "#eff6ff" },
  needLabel: { fontSize: 11, color: "#3b82f6" },
  needNum: { fontSize: 15, fontWeight: "800", color: "#1d4ed8" },
  needUnit: { fontSize: 11.5, color: "#64748b" },
  ackNote: { fontSize: 12.5, color: "#475569", backgroundColor: "#f8fafc", borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 10, padding: 8, marginBottom: 8 },
  qtys: { flexDirection: "row", gap: 8 },
  qty: { flex: 1, minWidth: 0 },
  qtyMiss: { width: 62 },
  qtyLabel: { fontSize: 12, fontWeight: "700", marginBottom: 3, marginLeft: 2 },
  step: { flexDirection: "row", alignItems: "stretch", height: 36, borderWidth: 1, borderRadius: 9, backgroundColor: "#fff", overflow: "hidden" },
  stepBtn: { width: 30, alignItems: "center", justifyContent: "center", backgroundColor: "#f8fafc" },
  stepBtnText: { fontSize: 18, fontWeight: "700" },
  stepInput: { flex: 1, minWidth: 0, textAlign: "center", fontSize: 15.5, fontWeight: "700", color: "#0f172a", paddingVertical: 0 },
  missOut: { height: 36, borderRadius: 9, borderWidth: 1, borderStyle: "dashed", borderColor: "#fca5a5", alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.75)" },
  missOutOn: { backgroundColor: "#fff", borderStyle: "solid" },
  missOutText: { fontSize: 15.5, fontWeight: "800", color: "#b91c1c" },
  meter: { flexDirection: "row", height: 5, marginTop: 10, borderRadius: 999, overflow: "hidden", backgroundColor: "#e2e8f0" },
  msgRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 6, minHeight: 26 },
  msg: { flex: 1, fontSize: 12.5, fontWeight: "700" },
  fill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: "#86efac", backgroundColor: "#f0fdf4" },
  fillText: { fontSize: 12, color: "#047857", fontWeight: "700" },
  backBox: { marginTop: 8, padding: 10, borderRadius: 12, borderWidth: 1, borderStyle: "dashed", borderColor: "#fdba74", gap: 8 },
  backTitle: { fontSize: 12.5, fontWeight: "700", color: "#c2410c" },
  seg: { flexDirection: "row", gap: 6 },
  segBtn: { flex: 1, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: "#e2e8f0", backgroundColor: "#fff", alignItems: "center" },
  segOn: { borderColor: "#f97316", backgroundColor: "#fff7ed" },
  segText: { fontSize: 13, fontWeight: "600", color: "#64748b" },
  segTextOn: { color: "#c2410c", fontWeight: "800" },
  input: { borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, color: "#0f172a", backgroundColor: "#fff" },
  workNote: { marginHorizontal: 12, minHeight: 72, textAlignVertical: "top" },
  secTitle: { marginHorizontal: 14, marginTop: 16, marginBottom: 2, fontSize: 13, fontWeight: "700", color: "#475569" },
  picker: { marginHorizontal: 12, marginTop: 8, padding: 10, borderRadius: 12, borderWidth: 1, borderStyle: "dashed", backgroundColor: "#fff", gap: 6 },
  pickerHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  pickerTitle: { fontSize: 13.5, fontWeight: "700", color: "#0f172a" },
  pickerCount: { fontSize: 12, color: "#64748b" },
  pickerHint: { fontSize: 12, color: "#64748b" },
  addTile: { width: 64, height: 64, borderRadius: 10, borderWidth: 1, borderStyle: "dashed", borderColor: "#94a3b8", alignItems: "center", justifyContent: "center" },
  addPlus: { fontSize: 18, fontWeight: "800", color: "#475569" },
  addText: { fontSize: 10, color: "#475569" },
  formError: { marginHorizontal: 12, marginTop: 12, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: "#fecaca", backgroundColor: "#fef2f2", color: "#b91c1c", fontWeight: "600" },
  formBtns: { flexDirection: "row", gap: 10, padding: 12, marginTop: 6 },
  btn: { flex: 1, height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  btnGhost: { borderWidth: 1, borderColor: "#cbd5e1", backgroundColor: "#fff" },
  btnGhostText: { color: "#334155", fontWeight: "700", fontSize: 15 },
  btnPrimary: { flex: 2, backgroundColor: "#2563eb" },
  btnPrimaryText: { color: "#fff", fontWeight: "800", fontSize: 15.5 },

  // รับของคืนจากหน้างาน (ขากลับ)
  retBox: { backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: "#fecaca", padding: 12, gap: 8, marginBottom: 12, marginHorizontal: 14 },
  retRow: { borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 12, padding: 10, gap: 6 },
  retRowMust: { borderColor: "#ef4444", backgroundColor: "#fef2f2" },
  retTop: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  retQtyRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 36 },
  retInput: { width: 84, minHeight: 40, borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 10, paddingHorizontal: 8, fontSize: 15, fontWeight: "700", textAlign: "center", color: "#0f172a", backgroundColor: "#fff" },
  retNote: { fontSize: 12, color: "#b45309", fontWeight: "600" },
  returnCard: { marginTop: 20, marginBottom: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: "#fecaca", backgroundColor: "#fff", gap: 4 },
  jobCard: { marginTop: 16, marginBottom: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: "#e2e8f0", backgroundColor: "#fff", gap: 4 },
  jobTitle: { fontSize: 15.5, fontWeight: "800", color: "#0f172a" },
  jobBtn: { paddingHorizontal: 16, paddingVertical: 11, borderRadius: 12, backgroundColor: "#16a34a" },
  jobBtnText: { color: "#fff", fontWeight: "800" },
  jobUndo: { paddingHorizontal: 14, paddingVertical: 11, borderRadius: 12, borderWidth: 1, borderColor: "#cbd5e1", backgroundColor: "#fff" },
  jobUndoText: { color: "#334155", fontWeight: "700" },
  returnTitle: { fontSize: 15.5, fontWeight: "800", color: "#b91c1c", marginBottom: 4 },
  returnRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: "#fee2e2" },
  returnName: { fontSize: 15, fontWeight: "700", color: "#0f172a" },
  returnQty: { color: "#b91c1c", fontWeight: "800" },
  returnMeta: { fontSize: 12.5, color: "#64748b" },
  returnBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: "#ef4444" },
  returnBtnText: { color: "#fff", fontWeight: "800" },
  mustCard: { marginTop: 0, borderWidth: 2, borderColor: "#ef4444" },
  mustHint: { fontSize: 13, color: "#7f1d1d", marginBottom: 2 },
  modalDim: { flex: 1, backgroundColor: "rgba(15,23,42,0.55)", justifyContent: "center", alignItems: "center" },
  returnModal: { width: "86%", maxWidth: 380, backgroundColor: "#fff", borderRadius: 18, padding: 18, gap: 10 },
  returnModalTitle: { fontSize: 18, fontWeight: "800", color: "#b91c1c" },
  returnInput: { borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 18, fontWeight: "700", color: "#0f172a" },
  returnError: { color: "#b91c1c", fontSize: 13 },
  returnModalBtn: { flex: 1, alignItems: "center", paddingVertical: 12, borderRadius: 12 },

  // ดูรูปใหญ่
  viewer: { flex: 1, backgroundColor: "rgba(0,0,0,0.95)", justifyContent: "center", alignItems: "center", paddingHorizontal: 12 },
  viewerClose: { position: "absolute", top: Platform.OS === "ios" ? 56 : 32, right: 16, zIndex: 2, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: "rgba(255,255,255,0.4)" },
  viewerCloseText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  viewerImg: { width: "100%", height: "70%" },
  viewerCap: { color: "#e2e8f0", fontSize: 13.5, textAlign: "center", marginTop: 12 },
  viewerNav: { flexDirection: "row", gap: 12, marginTop: 14 },
  viewerBtn: { paddingHorizontal: 22, paddingVertical: 10, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.14)", borderWidth: 1, borderColor: "rgba(255,255,255,0.3)" },
  viewerBtnText: { color: "#fff", fontWeight: "700" },
});
