/**
 * site_job_board.tsx — แจ้งจัดงาน (พอร์ตจากหน้าเว็บ site_job_board.php ครบทุกปุ่ม)
 * ------------------------------------------------------------------
 * หน้างาน-รอบที่แจ้งจัดงานแล้ว (แจ้งที่หน้าเช็คของส่งบนเว็บ) รอทีมจัดของขึ้นรถ · ยืนยันจบรอบที่หน้าเช็คของส่งแล้วหายจากรายการเอง
 *   (13 พ.ย. 69 เดิมบันทึกขึ้นรถแล้วหาย · ตอนนี้บันทึกขึ้นรถแล้ว = กำลังขึ้นรถ จนกดจบ · เซิร์ฟเวอร์ sjb_fetch)
 *  - ข้อมูลจาก tjc-api-server/mobile_api/modules/site_job_board_API_mobile.php (ฟังก์ชันชุดเดียวกับหน้าเว็บ ผลตรงกัน)
 *    list = รายการ (init=1 ตอนเปิดหน้าครั้งแรก) · sheet = ใบงาน · accept / release = รับงาน / ยกเลิกรับงาน
 *  - สถานะ: ยังไม่รับงาน → รับงานแล้ว → กำลังจัด (ยังไม่กดบันทึก) → รอขึ้น (บันทึกจัดแล้ว) → กำลังขึ้นรถ
 *    แท็บกรอง (เปิดหน้ามาที่ "ยังไม่รับงาน" แบบเว็บ) + เลือกรอบ + ค้นหา + เรียง · ตัวเลขบนแท็บตามรอบ/คำค้นที่เลือก
 *  - ถามรายการใหม่ทุก 30 วินาทีตอนเปิดหน้านี้อยู่ (เน็ตหลุดถามห่างขึ้น) · ดึงลงเพื่อโหลดใหม่ · การ์ดที่เพิ่งแจ้งเข้ามามีป้าย "ใหม่"
 *  - ดูใบงาน = รายการที่ยังต้องจัดในรอบที่กด (ค้าง − ที่บันทึกจัดในรอบนั้นแล้ว คิดแบบ packLeft ใน js/site_job_board.js)
 *  - รับงาน = บันทึกชื่อคนรับ แล้วเปิดหน้าเช็คของส่งในแอป (site_item_check.tsx พร้อม project_id)
 *    มีคนรับแล้ว = ปุ่ม "เปิดงาน" (เปิดหน้าเช็คของส่งเฉย ๆ) · ยกเลิกรับงานได้เฉพาะคนที่รับไว้ (เซิร์ฟเวอร์เช็คซ้ำ)
 *  - สิทธิ์เมนู: site_job_board.php ชุดเดียวกับเว็บ (master_pages)
 *  - ตามเว็บ 19 พ.ย. 69 (list ส่ง v=2): ไม่มีสถานะรอวันขึ้นแล้ว · จบงาน → ปุ่มออกบิลแล้ว → สถานะออกบิลแล้ว (ยกเลิกได้เฉพาะคนกด)
 *    แพลนจัดส่ง = งานตารางเดินรถที่ผูกหน้างาน (การ์ดแยก ไม่มีรอบ/รับงาน · เที่ยวหลายคัน = การ์ดเดียว รถเรียงในการ์ด · ปุ่มหน้างานของรถคันนี้)
 *    ของขาด = รอบที่คนขับบันทึกส่งไม่ครบ ยังไม่รับทราบ (กล่องแดงในการ์ด + แท็บ · ไม่มี = ซ่อนแท็บ)
 *    เรียงตามเวลาแจ้ง = แถบคั่นวันที่ (วันนี้/เมื่อวาน/ส. 14 พ.ย.) การ์ดบอกแค่เวลา · ค่าเริ่ม "แจ้งล่าสุดอยู่บน"
 *    แถบสถานะหลัก 7 ช่อง + แถวรอง แพลนจัดส่ง / ออกบิลแล้ว / ของขาด (จอมือถือใส่ 10 ช่องแถวเดียวไม่พอ)
 *  - หน้าตา: แถบสถานะ 6 ช่องแบ่งเท่ากันพอดีความกว้างจอ (ไม่มีเลื่อนข้าง) · ตัวเลือกเป็นก้อนขาวลอยเลื่อนเรียบ ๆ
 *    เลือกรอบใช้สวิตช์แบบเดียวกัน · หลอดจัดแล้วเป็นไล่สีมีแสงวิ่ง · การ์ดจางเข้าทีละใบ/ขยับตำแหน่งตอนกรอง
 *    ใบงาน/เรียงลำดับเป็น bottom sheet · โหลดครั้งแรกเป็นโครงการ์ดมีแสงวิ่ง (react-native-reanimated)
 *    แอนิเมชันทั้งหมดเป็น ease-out ไม่มีสปริง/เด้ง/ยืดหด/เต้น · ธีมสว่างอย่างเดียวให้ตรงกับหน้าเช็คของส่ง
 * ------------------------------------------------------------------
 */

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter, useLocalSearchParams } from 'expo-router';
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  DeviceEventEmitter,
  Modal,
  Pressable,
  PressableProps,
  RefreshControl,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  LinearTransition,
  type SharedValue,
  cancelAnimation,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useScreenInsets } from '../../components/useScreenInsets';
import { API_MODULES } from '../../constants/config';
import { apiMobileGet, apiMobilePost } from '../../service/api_mobile';
import { JOB_REFRESH_EVENT, syncJobBadge } from '../../service/push';
import { useAuth } from '../_layout';

const SJB_API_URL = `${API_MODULES}/site_job_board_API_mobile.php`;
const POLL_MS = 30000;
const POLL_MAX_MS = 300000;

type IonName = keyof typeof Ionicons.glyphMap;
// done = จบงาน (ยืนยันจบรอบ/คนขับยืนยันใบส่งแล้ว) แสดงจนกว่าจะกดออกบิลแล้ว · billed = ออกบิลแล้ว แสดงต่อ done_days วัน
// plan = แพลนจัดส่ง (งานตารางเดินรถผูกหน้างาน ยังไม่เสร็จ) · ไม่มี ready (รอวันขึ้น) แล้ว — เว็บเอาออก 17 พ.ย. 69
type Status = 'plan' | 'open' | 'taken' | 'packing' | 'packed' | 'loading' | 'done' | 'billed';
type Tab = 'all' | 'short' | Status;
type Sort = 'new' | 'at' | 'site';
type Grad = [string, string];

// โทนหน้า: พื้นขาวอมฟ้า การ์ดขาว เงานุ่มอมน้ำเงิน · สีหลักน้ำเงินสดเข้ากับแถบหัวแอป (THEME_GRADIENT ใน (tabs)/_layout.tsx)
const C = {
  bg: '#F4F6FB',
  surface: '#FFFFFF',
  surface2: '#F6F8FC',
  track: '#EDF1F7',
  line: '#E4E9F2',
  lineSoft: '#EEF1F7',
  ink: '#0A1222',
  text: '#1C2536',
  soft: '#5A667D',
  muted: '#8A95AA',
  faint: '#BCC4D2',
  brand: '#2459EA',
  brandSoft: '#EEF3FF',
  brandLine: '#D3E0FF',
  ok: '#0E9F6E',
  okSoft: '#E9FBF3',
  warn: '#D97706',
  warnSoft: '#FFF6E5',
  bad: '#E8335A',
  badSoft: '#FFF0F3',
};
const BRAND_GRAD: Grad = ['#4F86FF', '#2459EA'];
const NEW_GRAD: Grad = ['#FF8A5B', '#FF3D7F'];
const BG_GRAD = ['#E8EFFF', '#F2F5FC', '#F4F6FB'] as const;

/** color = สีตัวอักษร/ไอคอน (เข้มพออ่านบนขาว) · grad = ไล่สีสด (ไอคอนสถานะ/หลอด) · soft = พื้นอ่อน */
interface Tone { label: string; short: string; color: string; grad: Grad; soft: string; icon: IonName }

// สีสถานะ — คนละเฉดชัด ๆ ทุกสถานะ · label = ชื่อเต็มบนการ์ด · short = ชื่อสั้นบนแถบ 6 ช่อง (ให้พอดีจอ)
const STATUS: Record<Status, Tone> = {
  plan: { label: 'แพลนจัดส่ง', short: 'แพลน', color: '#0F9488', grad: ['#5EEAD4', '#14B8A6'], soft: '#E6FBF7', icon: 'navigate' },
  open: { label: 'ยังไม่รับงาน', short: 'ยังไม่รับ', color: '#E8335A', grad: ['#FF8FA3', '#F43F5E'], soft: '#FFF0F3', icon: 'hourglass-outline' },
  taken: { label: 'รับงานแล้ว', short: 'รับแล้ว', color: '#0E9F6E', grad: ['#4ADE9F', '#10B981'], soft: '#E9FBF3', icon: 'person' },
  packing: { label: 'กำลังจัด', short: 'กำลังจัด', color: '#DB7A00', grad: ['#FFCB52', '#F59E0B'], soft: '#FFF7E6', icon: 'cube' },
  packed: { label: 'รอขึ้น', short: 'รอขึ้น', color: '#0A8BD6', grad: ['#5CCBFF', '#0EA5E9'], soft: '#EAF7FF', icon: 'albums' },
  loading: { label: 'กำลังขึ้นรถ', short: 'ขึ้นรถ', color: '#7446F5', grad: ['#B79CFF', '#8B5CF6'], soft: '#F4F0FF', icon: 'bus' },
  done: { label: 'จบงาน', short: 'จบงาน', color: '#5A667D', grad: ['#A9B3C6', '#64748B'], soft: '#F1F4F9', icon: 'flag' },
  billed: { label: 'ออกบิลแล้ว', short: 'ออกบิล', color: '#6D4BC4', grad: ['#B9A2F0', '#7C5AD6'], soft: '#F3EFFC', icon: 'receipt' },
};
const ALL_TONE: Tone = { label: 'ทั้งหมด', short: 'ทั้งหมด', color: '#2459EA', grad: BRAND_GRAD, soft: '#EEF3FF', icon: 'layers' };
const SHORT_TONE: Tone = { label: 'ของขาด', short: 'ของขาด', color: '#E8335A', grad: ['#FF8FA3', '#E11D48'], soft: '#FFF0F3', icon: 'alert-circle' };
const FALLBACK_TONE: Tone = { label: '', short: '', color: C.soft, grad: ['#A9B3C6', '#6B778E'], soft: C.track, icon: 'ellipse' };
// แถบหลัก = ขั้นงานจัดของ 7 ช่องพอดีจอ · แถวรอง = แพลนจัดส่ง / ออกบิลแล้ว / ของขาด (ของขาดซ่อนเมื่อไม่มี)
const TABS: Tab[] = ['all', 'open', 'taken', 'packing', 'packed', 'loading', 'done'];
const EXTRA_TABS: Tab[] = ['plan', 'billed', 'short'];
const toneOf = (tab: Tab) => (tab === 'all' ? ALL_TONE : tab === 'short' ? SHORT_TONE : STATUS[tab]);
// สถานะในตารางเดินรถ (การ์ดแพลน · ป๊อปอัปหน้างานของรถคันนี้)
const FM_STATUS: Record<string, { text: string; color: string; soft: string }> = {
  pending: { text: 'รอดำเนินการ', color: C.warn, soft: C.warnSoft },
  in_progress: { text: 'กำลังส่ง', color: C.brand, soft: C.brandSoft },
  completed: { text: 'เสร็จสิ้น', color: C.ok, soft: C.okSoft },
  failed: { text: 'ส่งพลาด', color: C.bad, soft: C.badSoft },
};
// สถานะรอบที่ผูกกับแพลน (แถว "รอบ" ในการ์ดแพลน) · จบงาน/ออกบิลแล้ว = ส่งไปแล้ว
const LINKED_TEXT: Record<string, string> = { open: 'ยังไม่ได้จัด', taken: 'ยังไม่ได้จัด', packing: 'กำลังจัด', packed: 'จัดแล้ว รอขึ้นรถ', loading: 'กำลังขึ้นรถ' };
const TAB_INDEX = TABS.map((_, i) => i);
const TAB_COLORS = TABS.map((t) => toneOf(t).grad[1]);

// สีรอบ (.r1/.r2/.r3 ของหน้าเช็คของส่ง — ฟ้าน้ำทะเล / ส้ม / เขียว) เป็นไล่สีสด
const ROUND_COLOR: Record<number, { color: string; grad: Grad }> = {
  1: { color: '#0891B2', grad: ['#3DD5F3', '#0891B2'] },
  2: { color: '#EA580C', grad: ['#FFB067', '#F2620F'] },
  3: { color: '#16A34A', grad: ['#5EE38E', '#16A34A'] },
};
// รอบ 4 ขึ้นไป (เพิ่มรอบได้เรื่อย ๆ · 13 พ.ย. 69) วนชุดสีเดียวกับหน้าเว็บ ม่วง / ชมพู / น้ำเงิน / น้ำตาลทอง / เทาฟ้า / บานเย็น
const ROUND_PALETTE: { color: string; grad: Grad }[] = [
  { color: '#7C3AED', grad: ['#B69CFF', '#7C3AED'] },
  { color: '#DB2777', grad: ['#F58BB8', '#DB2777'] },
  { color: '#2563EB', grad: ['#8FB0FF', '#2563EB'] },
  { color: '#A16207', grad: ['#E6B85C', '#A16207'] },
  { color: '#475569', grad: ['#A3B1C4', '#475569'] },
  { color: '#C026D3', grad: ['#E58AF0', '#C026D3'] },
];
const roundColor = (round: number) => ROUND_COLOR[round] ?? ROUND_PALETTE[Math.max(0, round - 4) % ROUND_PALETTE.length];

// ค่าเริ่ม "แจ้งล่าสุดอยู่บน" = วันนี้อยู่บนสุด (เว็บ 16 พ.ย. 69) · เรียงตามเวลาแจ้งมีแถบคั่นวันที่ · เลขหน้างานไม่คั่น
const SORTS: { key: Sort; label: string; hint: string; icon: IonName }[] = [
  { key: 'new', label: 'แจ้งล่าสุดอยู่บน', hint: 'วันนี้อยู่บนสุด คั่นตามวันที่แจ้ง', icon: 'flash-outline' },
  { key: 'at', label: 'แจ้งก่อนอยู่บน', hint: 'งานที่รอนานที่สุดขึ้นก่อน คั่นตามวันที่แจ้ง', icon: 'time-outline' },
  { key: 'site', label: 'เลขหน้างาน', hint: 'เรียงตามเลขหน้างาน แล้วตามรอบ', icon: 'reorder-four-outline' },
];
const DEFAULT_SORT: Sort = 'new';

// จังหวะแอนิเมชันทั้งหน้า: เลื่อนนุ่มแบบ ease-out ไม่มีสปริง/เด้ง/ยืดหด (ผู้ใช้สั่งเอาเด้งดึ๋งออก 11 พ.ย. 69)
const SLIDE = { duration: 280, easing: Easing.out(Easing.cubic) };
const PRESS_IN = { duration: 90, easing: Easing.out(Easing.quad) };
const PRESS_OUT = { duration: 160, easing: Easing.out(Easing.quad) };
const ENTER = { duration: 320, easing: Easing.out(Easing.cubic) };
const RAIL_PAD = 4;
const SEG_PAD = 3;
const SHEET_EXTRA = 48; // ส่วนเกินใต้ขอบจอของ bottom sheet (กันขอบล่างโผล่ช่องว่างระหว่างเลื่อน)

// -------------------- Types --------------------

interface Company { name: string; short: string; color: string; ink: string; stops: string[] }

interface Job {
  project: number;
  round: number;
  site: string;
  name: string;
  customer: string;
  company: Company | null;
  stock: boolean;
  by: string;
  at: string;
  atText: string;
  deliver: string;
  load: string; // วันที่ขึ้นของ (ข้อมูลใบส่งของรอบในหน้าเช็คของส่ง)
  jobNote: string; // หมายเหตุจัดงาน (กล่องสถานะจัดงาน หน้าเช็คของส่ง · ไม่อยู่ในใบส่ง)
  organizer: string;
  truck: string;
  printed: string;
  taker: string;
  takenText: string;
  mine: boolean;
  status: string;
  total: number;
  done: number;
  doneAt: string; // เวลาจบงาน (ว่าง = ยังไม่จบ)
  doneText: string; // ใครจบ เมื่อไร
  billAt: string; // ออกบิลแล้ว: เมื่อไร · ใคร (billText) · ยกเลิกได้เฉพาะคนกด (billMine)
  billText: string;
  billMine: boolean;
  shorts: Short[]; // ของขาดรอรับทราบของรอบนี้
  progress: Pct | null; // % จัด / % ขึ้น ของทั้งรอบ (เว็บ 25 พ.ย. 69)
  fm: string; // มีงานขนส่งหรือยัง: none ยังไม่มี · wait มีแล้วยังไม่มีรถ/คนขับ · อื่น ๆ = มีแล้ว (sjb_mark_transport)
  notice: Notice | null; // แพลน: หน้างานแจ้งจัดรอบไหนแล้ว (null = ยังไม่แจ้งจัด)
  returns: { n: number; names: string[] }; // รอบนี้ต้องไปรับของคืน (sjb_round_returns · เว็บ 7 ธ.ค. 69) · แพลนอ่านจากการ์ดรอบที่แจ้งจัด
  // แพลนจัดส่ง (status = plan · round 0)
  planId: number;
  planAt: string;
  planText: string;
  fmStatus: string;
  linkedRound: number;
  destination: string;
  jobDesc: string;
  vehicles: Car[]; // รถทุกคันของเที่ยว (คันเดียว = 1 รายการ) · ช่องรถระดับบน = คันแรก
  car: Car;
}
/** รถ 1 คันของแพลนจัดส่ง (งานตารางเดินรถ 1 งาน) */
interface Car { planId: number; vehicle: string; plate: string; carNo: string; partner: boolean; driver: string; assistant: string; fmStatus: string }
/** % จัด / % ขึ้น ของรอบ (นับเป็นรายการ · sjb_progress) */
interface Pct { total: number; packed: number; loaded: number; pack: number; load: number }
/** แจ้งจัดแล้วของแพลน (sjb_notice_of) · taken = รอบนี้เชื่อมกับงานขนส่งอื่น */
interface Notice { round: number; linked: boolean; taken: boolean; by: string; atText: string; progress: Pct | null }
interface Short { name: string; sub: boolean; actual: number; missing: number; unit: string }
/** งานในป๊อปอัปหน้างานของรถคันนี้ (sjb_vehicle_day) */
interface DayJob { id: number; day: string; date: string; time: string; site: string; project: number; name: string; customer: string; destination: string; desc: string; status: string; driver: string; isThis: boolean; other: boolean; notice: Notice | null }

// จบงานแล้ว (ทั้งรอออกบิลและออกบิลแล้ว): ไม่นับเป็นงานค้าง ไม่มีรับงาน/ใบงาน
const isDone = (job: Job) => job.status === 'done' || job.status === 'billed';
const isBilled = (job: Job) => job.status === 'billed';
const isPlan = (job: Job) => job.status === 'plan';
const hasShort = (job: Job) => job.shorts.length > 0;

interface SheetItem { name: string; unit: string; left: number | null; packs: Record<string, number>; pd: number }
interface SheetBlock extends SheetItem { sec: string; subs: SheetItem[] }
type SheetLine =
  | { kind: 'sec'; key: string; label: string }
  | { kind: 'row'; key: string; no: number; name: string; left: number; unit: string; sub: boolean; parent: string };

const str = (v: any) => (v === null || v === undefined ? '' : String(v));
const num = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function mapPct(r: any): Pct | null {
  return r && num(r.total) > 0 ? { total: num(r.total), packed: num(r.packed), loaded: num(r.loaded), pack: num(r.pack), load: num(r.load) } : null;
}

function mapNotice(r: any): Notice | null {
  return r && num(r.round) > 0
    ? { round: num(r.round), linked: !!r.linked, taken: !!r.taken, by: str(r.by).trim(), atText: str(r.at_text), progress: mapPct(r.progress) }
    : null;
}

function mapCar(r: any): Car {
  return {
    planId: num(r?.plan_id),
    vehicle: str(r?.vehicle).trim(),
    plate: str(r?.plate).trim(),
    carNo: str(r?.car_no).trim(),
    partner: !!r?.partner,
    driver: str(r?.driver).trim(),
    assistant: str(r?.assistant).trim(),
    fmStatus: str(r?.fm_status),
  };
}

function mapJob(r: any): Job {
  const c = r?.company;
  const car = mapCar(r);
  const vehicles = Array.isArray(r?.vehicles) && r.vehicles.length ? r.vehicles.map(mapCar) : [car];
  return {
    project: num(r.project),
    round: num(r.round),
    site: str(r.site),
    name: str(r.name),
    customer: str(r.customer),
    company: c && str(c.name)
      ? { name: str(c.name), short: str(c.short), color: str(c.color) || C.soft, ink: str(c.ink) || '#ffffff', stops: Array.isArray(c.stops) ? c.stops.map(String) : [] }
      : null,
    stock: !!r.stock,
    by: str(r.by),
    at: str(r.at),
    atText: str(r.at_text),
    deliver: str(r.deliver),
    load: str(r.load),
    jobNote: str(r.job_note).trim(),
    organizer: str(r.organizer),
    truck: str(r.truck),
    printed: str(r.printed),
    taker: str(r.taker).trim(),
    takenText: str(r.taken_text),
    mine: !!r.mine,
    status: str(r.status),
    total: num(r.total),
    done: num(r.done),
    doneAt: str(r.done_at),
    doneText: str(r.done_text),
    billAt: str(r.bill_at),
    billText: str(r.bill_text),
    billMine: !!r.bill_mine,
    shorts: (Array.isArray(r.shorts) ? r.shorts : []).map((x: any) => ({ name: str(x?.name), sub: !!x?.sub, actual: num(x?.actual), missing: num(x?.missing), unit: str(x?.unit) })),
    progress: mapPct(r.progress),
    fm: str(r.fm),
    notice: mapNotice(r.notice),
    returns: { n: num(r.returns?.n), names: Array.isArray(r.returns?.names) ? r.returns.names.map(str) : [] },
    planId: num(r.plan_id),
    planAt: str(r.plan_at),
    planText: str(r.plan_text),
    fmStatus: str(r.fm_status),
    linkedRound: num(r.linked_round),
    destination: str(r.destination).trim(),
    jobDesc: str(r.job_desc).trim(),
    vehicles,
    car,
  };
}

function mapSheetItem(r: any): SheetItem {
  return {
    name: str(r?.name),
    unit: str(r?.unit),
    left: r?.left === null || r?.left === undefined ? null : num(r.left),
    packs: r?.packs && typeof r.packs === 'object' ? r.packs : {},
    pd: num(r?.pd),
  };
}

const keyOf = (j: Job) => (isPlan(j) ? `plan-${j.planId}` : `${j.project}-${j.round}`);
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

// ---------- แถบวันที่แบบไลน์ (วันที่แจ้งจัดงาน · เหมือน dayLabel ใน js/site_job_board.js) ----------
const TH_DAY = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
const TH_MONTH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayOf = (j: Job) => (/^\d{4}-\d{2}-\d{2}/.test(j.at) ? j.at.slice(0, 10) : '');
/** วันนี้/เมื่อวาน นับจากเวลาเซิร์ฟเวอร์ (now) · วันอื่น "ส. 14 พ.ย." (คนละปีเติมปี พ.ศ.) */
function dayLabel(d: string, now: number): string {
  if (!d) return 'ไม่ระบุวันที่แจ้ง';
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(today.getDate() - 1);
  if (d === ymd(today)) return 'วันนี้';
  if (d === ymd(yesterday)) return 'เมื่อวาน';
  const [y, m, dd] = d.split('-').map(Number);
  const date = new Date(y, m - 1, dd);
  return `${TH_DAY[date.getDay()]} ${dd} ${TH_MONTH[m - 1]}${y !== today.getFullYear() ? ' ' + (y + 543) : ''}`;
}
/** ป้ายผู้แจ้ง: มีแถบวันที่คั่นแล้ว = บอกแค่เวลา "13:57 น." */
const atLabel = (j: Job, timeOnly: boolean) => (timeOnly && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(j.at) ? j.at.slice(11, 16) + ' น.' : j.atText);
const crewText = (car: Car) => 'คนขับ ' + (car.driver || 'ยังไม่มอบหมาย') + (car.assistant ? ' · ผู้ช่วย ' + car.assistant : '');

// อักษรตัวแรกของชื่อ (ตัดคำนำหน้า) + สีประจำชื่อ — ใช้วงกลมผู้รับงาน แบบเดียวกับหน้าเช็คของส่ง
const NAME_PREFIX = /^(นางสาว|นาง|นาย|น\.ส\.|mrs?\.?|ms\.?)\s*/i;
const initialOf = (name: string) => (name.replace(NAME_PREFIX, '').match(/[ก-ฮa-z0-9]/i) || ['?'])[0].toUpperCase();
const hueOf = (name: string) => Array.from(name).reduce((hash, ch) => (hash * 31 + ch.charCodeAt(0)) % 360, 7);
const avatarGrad = (name: string): Grad => {
  const h = hueOf(name);
  return [`hsl(${h}, 85%, 66%)`, `hsl(${(h + 28) % 360}, 70%, 48%)`];
};

/** "YYYY-MM-DD HH:MM:SS" → เวลาเครื่อง (เทียบกับเวลาเซิร์ฟเวอร์ที่แปลงแบบเดียวกัน เขตเวลาจึงหักล้างกัน) */
function toTime(text: string): number {
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return Date.now();
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)).getTime();
}

/** แจ้งเมื่อกี่นาที/ชั่วโมง/วันก่อน — เกิน 1 วัน = old (ป้ายส้ม) แบบหน้าเว็บ */
function ago(at: string, now: number): { text: string; old: boolean } {
  const mins = Math.max(0, Math.floor((now - toTime(at)) / 60000));
  if (mins < 1) return { text: 'เมื่อสักครู่', old: false };
  if (mins < 60) return { text: `${mins} นาทีที่แล้ว`, old: false };
  const hours = Math.floor(mins / 60);
  if (hours < 24) return { text: `${hours} ชม.ที่แล้ว`, old: false };
  return { text: `${Math.floor(hours / 24)} วันที่แล้ว`, old: true };
}

/**
 * ยอดที่ยังต้องจัดในรอบนี้ = ค้าง − ที่บันทึกจัดในรอบนี้แล้ว · ติ๊กจัดครบรอบนี้ = 0
 * (packLeft ใน js/site_job_board.js — จำนวนรายการในใบงานจึง = y − x ของ "จัดแล้ว x/y" บนการ์ด)
 */
function packLeft(item: SheetItem, round: number): number {
  if (item.left === null || item.pd === round) return 0;
  const rest = Math.round((item.left - num(item.packs[String(round)])) * 100) / 100;
  return rest > 0.005 ? rest : 0;
}

/** แถวใบงาน: เรียงชื่อ ก-ฮ ในแต่ละหมวด · รายการย่อยอยู่ใต้รายการหลัก · นอก ปร. แยกหัวข้อ */
function sheetLines(blocks: SheetBlock[], round: number): { lines: SheetLine[]; count: number } {
  const lines: SheetLine[] = [];
  let no = 0;
  ([['goods', ''], ['extra', 'นอก ปร.']] as const).forEach(([sec, label]) => {
    const list = blocks.filter((b) => b.sec === sec).sort((a, b) => a.name.localeCompare(b.name, 'th', { numeric: true }));
    const rows: SheetLine[] = [];
    list.forEach((b, bi) => {
      const main = packLeft(b, round);
      if (main) rows.push({ kind: 'row', key: `${sec}-${bi}`, no: ++no, name: b.name, left: main, unit: b.unit, sub: false, parent: '' });
      b.subs.forEach((s, si) => {
        const rest = packLeft(s, round);
        if (rest) rows.push({ kind: 'row', key: `${sec}-${bi}-${si}`, no: ++no, name: s.name, left: rest, unit: s.unit, sub: true, parent: main ? '' : b.name });
      });
    });
    if (!rows.length) return;
    if (label) lines.push({ kind: 'sec', key: `sec-${sec}`, label });
    lines.push(...rows);
  });
  return { lines, count: no };
}

/** ข้อความแจ้งเมื่อยิงไม่สำเร็จ: เน็ตหลุด / เซิร์ฟเวอร์ยังไม่มี API / ข้อความจากเซิร์ฟเวอร์ */
function errorText(e: any, fallback: string): string {
  if (e?.response?.status === 404) return 'เซิร์ฟเวอร์ยังไม่มี API ของหน้านี้';
  if (e?.isAxiosError) return 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง';
  return e?.message || fallback;
}

// -------------------- ชิ้นส่วน UI (อยู่นอกตัวหน้า ไม่ให้ animation รีเซ็ตทุกครั้งที่ re-render) --------------------

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type PressProps = Omit<PressableProps, 'style' | 'children'> & { style?: StyleProp<ViewStyle>; children?: ReactNode; scaleTo?: number };

/** ปุ่มกดแล้วยุบลงนิดแล้วคืนรูปเรียบ ๆ (ไม่เด้ง) — ใช้แทน TouchableOpacity ทั้งหน้า */
function Press({ style, children, scaleTo = 0.97, onPressIn, onPressOut, ...rest }: PressProps) {
  const scale = useSharedValue(1);
  const aStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => {
        scale.value = withTiming(scaleTo, PRESS_IN);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.value = withTiming(1, PRESS_OUT);
        onPressOut?.(e);
      }}
      style={[style, aStyle]}
    >
      {children}
    </AnimatedPressable>
  );
}

/** ตำแหน่งก้อนตัวเลือก (หน่วยเป็นช่อง) — เลื่อนไปช่องใหม่แบบ ease-out เรียบ ๆ ไม่ยืด ไม่เด้ง */
function useSlide(index: number) {
  const pos = useSharedValue(index);
  useEffect(() => {
    pos.value = withTiming(index, SLIDE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);
  return pos;
}

/** ป้ายสถานะการเชื่อมต่อ — จุดเขียวมีวงคลื่นกระจายตอนอัปเดตอัตโนมัติ · แดงนิ่งตอนขาดการเชื่อมต่อ · กดเพื่อโหลดทันที */
function LivePill({ live, running, onPress }: { live: boolean; running: boolean; onPress: () => void }) {
  const wave = useSharedValue(0);
  useEffect(() => {
    if (live && running) wave.value = withRepeat(withTiming(1, { duration: 1700, easing: Easing.out(Easing.quad) }), -1, false);
    else {
      cancelAnimation(wave);
      wave.value = 0;
    }
    return () => cancelAnimation(wave);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, running]);
  const ring = useAnimatedStyle(() => ({ opacity: 0.5 * (1 - wave.value), transform: [{ scale: 1 + wave.value * 1.8 }] }));
  const color = live ? '#10B981' : C.bad;
  return (
    <Press
      style={[s.live, !live && s.liveOff]}
      onPress={onPress}
     
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={live ? 'อัปเดตอัตโนมัติทุก 30 วินาที กดเพื่อโหลดทันที' : 'ขาดการเชื่อมต่อ กดเพื่อลองใหม่'}
    >
      <View style={s.liveDotBox}>
        {live && <Animated.View style={[s.liveRing, { backgroundColor: color }, ring]} />}
        <View style={[s.liveDot, { backgroundColor: color }]} />
      </View>
      <Text style={[s.liveText, !live && { color: C.bad }]}>{live ? 'อัปเดตสด' : 'ออฟไลน์'}</Text>
    </Press>
  );
}

/** 1 ช่องของแถบสถานะ — ก้อนขาวมาถึงช่องไหน ตัวเลขช่องนั้นค่อย ๆ เปลี่ยนเป็นสีสถานะ · ตัวเลขเปลี่ยน = ค่อย ๆ จางเข้า */
function RailTab({ index, tab, pos, count, active, onPress }: {
  index: number;
  tab: Tab;
  pos: SharedValue<number>;
  count: number;
  active: boolean;
  onPress: () => void;
}) {
  const tone = toneOf(tab);
  const numBase = count ? C.text : C.faint;
  const numStyle = useAnimatedStyle(() => {
    const t = Math.max(0, 1 - Math.abs(pos.value - index));
    return { color: interpolateColor(t, [0, 1], [numBase, tone.color]) };
  });
  const lblStyle = useAnimatedStyle(() => {
    const t = Math.max(0, 1 - Math.abs(pos.value - index));
    return { color: interpolateColor(t, [0, 1], [C.muted, C.ink]) };
  });
  return (
    <Press
      style={s.railTab}
      onPress={onPress}
      accessibilityRole="tab"
      aria-selected={active}
      accessibilityLabel={`${tone.label} ${count} รอบ`}
    >
      <View style={s.railTop}>
        <View style={[s.railDot, { backgroundColor: tone.grad[1] }, !count && { opacity: 0.35 }]} />
        <Animated.Text key={count} entering={FadeIn.duration(220)} style={[s.railNum, numStyle]} maxFontSizeMultiplier={1.2}>
          {count}
        </Animated.Text>
      </View>
      <Animated.Text style={[s.railLbl, lblStyle]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.15}>
        {tone.short}
      </Animated.Text>
    </Press>
  );
}

/**
 * แถบสถานะ 7 ช่องแบ่งเท่ากันเต็มความกว้าง (ไม่มีเลื่อนข้าง) · ป้าย short ต้องสั้น
 * ตัวเลือก = ก้อนขาวลอยมีเงา เลื่อนเรียบ ๆ ไปช่องที่กด · ขีดใต้ก้อนเปลี่ยนสีตามสถานะระหว่างทาง
 */
function StatusRail({ value, counts, onChange }: { value: Tab; counts: Record<string, number>; onChange: (t: Tab) => void }) {
  const index = TABS.indexOf(value);
  const pos = useSlide(Math.max(0, index));
  const colW = useSharedValue(0);
  // แท็บที่เลือกอยู่แถวรอง (แพลน/ออกบิล/ของขาด) = ก้อนขาวในแถบหลักจางหาย
  const shown = useSharedValue(index >= 0 ? 1 : 0);
  useEffect(() => {
    shown.value = withTiming(index >= 0 ? 1 : 0, { duration: 180 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index >= 0]);
  const pill = useAnimatedStyle(() => ({
    width: colW.value,
    opacity: colW.value > 0 ? shown.value : 0,
    transform: [{ translateX: pos.value * colW.value }],
  }));
  const glow = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(pos.value, TAB_INDEX, TAB_COLORS) }));
  return (
    <View
      style={s.rail}
      accessibilityRole="tablist"
      onLayout={(e) => {
        colW.value = (e.nativeEvent.layout.width - RAIL_PAD * 2) / TABS.length;
      }}
    >
      <Animated.View style={[s.railPill, pill]}>
        <Animated.View style={[s.railGlow, glow]} />
      </Animated.View>
      {TABS.map((tab, i) => (
        <RailTab key={tab} index={i} tab={tab} pos={pos} count={counts[tab] ?? 0} active={tab === value} onPress={() => onChange(tab)} />
      ))}
    </View>
  );
}

/** แถวรอง: แพลนจัดส่ง / ออกบิลแล้ว / ของขาด (ของขาดแสดงเฉพาะเมื่อมีรอบที่มีของขาดรอรับทราบ) · กดซ้ำ = กลับแท็บเริ่มต้น */
function ExtraTabs({ value, counts, showShort, onChange }: { value: Tab; counts: Record<string, number>; showShort: boolean; onChange: (t: Tab) => void }) {
  const tabs = EXTRA_TABS.filter((t) => t !== 'short' || showShort);
  return (
    <View style={s.extraRow} accessibilityRole="tablist">
      {tabs.map((tab) => {
        const tone = toneOf(tab);
        const active = tab === value;
        const count = counts[tab] ?? 0;
        return (
          <Press
            key={tab}
            style={[s.extraTab, active && { backgroundColor: tone.soft, borderColor: tone.color }, tab === 'short' && !active && count > 0 && { borderColor: '#FBC4CF' }]}
            onPress={() => onChange(active ? 'open' : tab)}
            accessibilityRole="tab"
            aria-selected={active}
            accessibilityLabel={`${tone.label} ${count}`}
          >
            <View style={[s.railDot, { backgroundColor: tone.grad[1] }, !count && { opacity: 0.35 }]} />
            <Text style={[s.extraText, active && { color: tone.color }]} numberOfLines={1}>
              {tone.label}
            </Text>
            <Text style={[s.extraNum, { color: count ? (active || tab === 'short' ? tone.color : C.text) : C.faint }]}>{count}</Text>
          </Press>
        );
      })}
    </View>
  );
}

/** สวิตช์เลือกรอบ (ทุกรอบ / รอบ 1-3) แบ่งช่องเท่ากันพอดีจอ · ก้อนขาวเลื่อนเรียบ ๆ แบบเดียวกับแถบสถานะ */
function RoundSwitch({ rounds, value, onChange }: { rounds: number[]; value: number; onChange: (r: number) => void }) {
  const options = useMemo(() => [0, ...rounds], [rounds]);
  const pos = useSlide(Math.max(0, options.indexOf(value)));
  const [width, setWidth] = useState(0);
  const segW = useSharedValue(0);
  useEffect(() => {
    segW.value = width ? (width - SEG_PAD * 2) / options.length : 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, options.length]);
  const pill = useAnimatedStyle(() => ({ width: segW.value, opacity: segW.value > 0 ? 1 : 0, transform: [{ translateX: pos.value * segW.value }] }));
  return (
    <View style={s.seg} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityRole="tablist">
      <Animated.View style={[s.segPill, pill]} />
      {options.map((r, i) => (
        <RoundSeg key={r} index={i} round={r} pos={pos} active={r === value} onPress={() => onChange(r)} />
      ))}
    </View>
  );
}

function RoundSeg({ index, round, pos, active, onPress }: {
  index: number;
  round: number;
  pos: SharedValue<number>;
  active: boolean;
  onPress: () => void;
}) {
  const color = round ? roundColor(round).color : C.ink;
  const txt = useAnimatedStyle(() => {
    const t = Math.max(0, 1 - Math.abs(pos.value - index));
    return { color: interpolateColor(t, [0, 1], [C.muted, color]) };
  });
  return (
    <Press style={s.segItem} onPress={onPress} accessibilityRole="tab" aria-selected={active}>
      {!!round && <LinearGradient colors={roundColor(round).grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.segDot} />}
      <Animated.Text style={[s.segText, txt]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {round ? `รอบ ${round}` : 'ทุกรอบ'}
      </Animated.Text>
    </Press>
  );
}

/**
 * หลอดจัดแล้ว — ไส้ไล่สีตามสถานะ ค่อย ๆ วิ่งขึ้น (ease-out ไม่เด้ง) ตอนการ์ดโผล่/ยอดเปลี่ยน
 * งานที่ยังจัดไม่ครบมีแสงวาบวิ่งผ่านเป็นระยะ (หยุดเมื่อออกจากหน้า)
 */
function Progress({ pct, grad, run }: { pct: number; grad: Grad; run: boolean }) {
  const w = useSharedValue(0);
  const trackW = useSharedValue(0);
  const shine = useSharedValue(0);
  const moving = run && pct > 0 && pct < 100;
  useEffect(() => {
    w.value = withDelay(180, withTiming(pct, { duration: 750, easing: Easing.out(Easing.cubic) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pct]);
  useEffect(() => {
    if (moving)
      shine.value = withDelay(
        1000,
        withRepeat(withSequence(withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.quad) }), withDelay(2200, withTiming(0, { duration: 0 }))), -1, false)
      );
    else {
      cancelAnimation(shine);
      shine.value = 0;
    }
    return () => cancelAnimation(shine);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moving]);
  const fill = useAnimatedStyle(() => ({ width: `${Math.min(100, Math.max(0, w.value))}%` }));
  const sweep = useAnimatedStyle(() => {
    const fw = (trackW.value * Math.min(100, Math.max(0, w.value))) / 100;
    return { transform: [{ translateX: -48 + shine.value * (fw + 48) }] };
  });
  return (
    <View style={s.track} onLayout={(e) => (trackW.value = e.nativeEvent.layout.width)}>
      <Animated.View style={[s.trackFill, fill]}>
        <LinearGradient colors={grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        <Animated.View style={[s.trackShine, sweep]}>
          <LinearGradient
            colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.7)', 'rgba(255,255,255,0)']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

/** ป้าย "ใหม่" ไล่สีส้ม-ชมพู (นิ่ง ไม่เต้น) */
function NewBadge() {
  return (
    <View style={s.newBadge}>
      <LinearGradient colors={NEW_GRAD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 50 }]} />
      <Text style={s.newBadgeText}>ใหม่</Text>
    </View>
  );
}

/** ก้อนเลขรอบ — ไล่สีสดตามรอบ ตัวเลขขาว มีเงาสีเดียวกัน */
function RoundBadge({ round, size = 50 }: { round: number; size?: number }) {
  const rc = roundColor(round);
  return (
    <LinearGradient
      colors={rc.grad}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[s.round, { width: size, height: size, borderRadius: Math.round(size * 0.32), boxShadow: `0 6px 14px ${rc.color}45` }]}
    >
      <Text style={s.roundSmall}>รอบ</Text>
      <Text style={[s.roundNo, { fontSize: Math.round(size * 0.42), lineHeight: Math.round(size * 0.48) }]}>{round}</Text>
    </LinearGradient>
  );
}

/** ป้ายซ้ายการ์ดแพลนจัดส่ง: "ส่ง" + วันที่จะส่ง (เหมือนก้อนรอบ สีแพลน) */
function PlanBadge({ job, size = 50 }: { job: Job; size?: number }) {
  const day = /^\d{4}-\d{2}-(\d{2})/.exec(job.planAt);
  return (
    <LinearGradient
      colors={STATUS.plan.grad}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[s.round, { width: size, height: size, borderRadius: Math.round(size * 0.32), boxShadow: `0 6px 14px ${STATUS.plan.color}45` }]}
      accessibilityLabel={'ส่ง ' + (job.planText || '-')}
    >
      <Text style={s.roundSmall}>ส่ง</Text>
      <Text style={[s.roundNo, { fontSize: Math.round(size * 0.42), lineHeight: Math.round(size * 0.48) }]}>{day ? String(Number(day[1])) : '-'}</Text>
    </LinearGradient>
  );
}

/** ทะเบียนตัวใหญ่ + เบอร์รถ / รถร่วม (หัวการ์ดแพลน + หัวป๊อปอัปหน้างานของรถคันนี้) */
function PlateLine({ car, big = true }: { car: Car; big?: boolean }) {
  return (
    <Text style={[s.plate, !big && { fontSize: 15 }]} numberOfLines={2}>
      {car.plate || car.vehicle || 'ยังไม่ระบุรถ'}
      {!!car.plate && !!car.carNo && <Text style={s.plateNo}>{'  '}เบอร์ {car.carNo}</Text>}
      {!car.plate && car.partner && <Text style={s.plateNo}>{'  '}รถร่วม</Text>}
    </Text>
  );
}

function FmPill({ status }: { status: string }) {
  const st = FM_STATUS[status] ?? { text: status || 'แพลนจัดส่ง', color: C.soft, soft: C.track };
  return (
    <View style={[s.fmPill, { backgroundColor: st.soft }]}>
      <Text style={[s.fmPillText, { color: st.color }]}>{st.text}</Text>
    </View>
  );
}

/** % จัด / % ขึ้น ของรอบ · ครบ 100 = เขียว · ไม่มีรายการ = ไม่แสดง (เหมือน pctTag ของเว็บ) */
function PctTag({ p }: { p: Pct | null }) {
  if (!p) return null;
  return (
    <View style={s.pctRow} accessibilityLabel={`จัดแล้ว ${p.packed} จาก ${p.total} รายการ ขึ้นแล้ว ${p.loaded} จาก ${p.total} รายการ`}>
      {([['จัด', p.pack], ['ขึ้น', p.load]] as [string, number][]).map(([label, value]) => (
        <Text key={label} style={s.pctOne}>
          {label} <Text style={[s.pctNum, value >= 100 && { color: C.ok }]}>{value}%</Text>
        </Text>
      ))}
    </View>
  );
}

/** ป้ายแจ้งจัดแล้ว รอบ N / ยังไม่แจ้งจัด */
function NoticeTag({ notice }: { notice: Notice | null }) {
  return (
    <View style={[s.fmPill, { backgroundColor: notice ? C.okSoft : C.badSoft }]}>
      <Text style={[s.fmPillText, { color: notice ? C.ok : C.bad }]}>{notice ? 'แจ้งจัดแล้ว รอบ ' + notice.round : 'ยังไม่แจ้งจัด'}</Text>
    </View>
  );
}

/** ของขาดของรอบ: คนขับบันทึกว่าถึงหน้างานไม่ครบ ยังไม่รับทราบที่หน้าเช็คของส่ง · เกิน 5 รายการย่อ */
function ShortBox({ shorts }: { shorts: Short[] }) {
  return (
    <View style={s.shorts} accessibilityLabel={`ของขาด ${shorts.length} รายการ รอรับทราบที่หน้าเช็คของส่ง`}>
      <Text style={s.shortsHead}>ของขาด {shorts.length} รายการ · รอรับทราบที่หน้าเช็คของส่ง</Text>
      {shorts.slice(0, 5).map((x, i) => (
        <View key={i} style={s.shortsRow}>
          <Text style={s.shortsName} numberOfLines={2}>
            {x.sub ? '↳ ' : ''}
            {x.name}
          </Text>
          <Text style={s.shortsNum}>
            ส่งจริง {fmt(x.actual)} · ขาด {fmt(x.missing)}
            {x.unit && x.unit !== '-' ? ' ' + x.unit : ''}
          </Text>
        </View>
      ))}
      {shorts.length > 5 && <Text style={s.shortsMore}>และอีก {shorts.length - 5} รายการ</Text>}
    </View>
  );
}

/** แถบคั่นวันที่ (เรียงตามเวลาแจ้ง): ชื่อวัน + จำนวนรอบที่แจ้งวันนั้น */
function DayBar({ label, count }: { label: string; count: number }) {
  return (
    <View style={s.dayBar} accessibilityRole="header">
      <View style={s.dayLine} />
      <View style={s.dayPill}>
        <Text style={s.dayText}>{label}</Text>
        <Text style={s.dayCount}>{count} รอบ</Text>
      </View>
      <View style={s.dayLine} />
    </View>
  );
}

function Avatar({ name, size = 34 }: { name: string; size?: number }) {
  return (
    <LinearGradient colors={avatarGrad(name)} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={[s.avatarText, { fontSize: size * 0.42 }]}>{initialOf(name)}</Text>
    </LinearGradient>
  );
}

function CompanyBadge({ company }: { company: Company }) {
  const label = (
    <Text style={[s.companyMark, { color: company.ink }]} numberOfLines={1}>
      {company.short || company.name}
    </Text>
  );
  return company.stops.length >= 2 ? (
    <LinearGradient colors={company.stops as [string, string, ...string[]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.company}>
      {label}
    </LinearGradient>
  ) : (
    <View style={[s.company, { backgroundColor: company.color }]}>{label}</View>
  );
}

function InfoRow({ icon, label, value, sub, color, right, lines }: { icon: IonName; label: string; value: string; sub?: string; color?: string; right?: ReactNode; lines?: number }) {
  return (
    <View style={s.info}>
      <View style={s.infoIcon}>
        <Ionicons name={icon} size={13} color={color ?? C.muted} />
      </View>
      <Text style={s.infoLabel}>{label}</Text>
      <Text style={[s.infoValue, !!color && { color }]} numberOfLines={lines}>
        {value}
        {!!sub && <Text style={s.infoSub}>{'  '}{sub}</Text>}
      </Text>
      {right}
    </View>
  );
}

/** ปุ่มหลักของงาน: ยังไม่มีคนรับ = รับงาน · รับแล้ว (ใครก็ได้) = เปิดงาน (ของเรา = ปุ่มไล่สี / ของคนอื่น = ปุ่มขอบ) */
function GoButton({ job, busy, onPress }: { job: Job; busy: string | null; onPress: () => void }) {
  const taken = !!job.taker || isDone(job) || isPlan(job); // จบงานแล้ว / แพลนจัดส่ง (ไม่มีรอบ) = เปิดดูได้อย่างเดียว ไม่มีรับงาน
  const primary = !isDone(job) && !isPlan(job) && (!taken || job.mine);
  const working = busy === keyOf(job);
  const fg = primary ? '#FFFFFF' : C.brand;
  return (
    <Press
      style={[s.btn, primary ? s.btnPrimary : s.btnOutline, !!busy && !working && s.btnDim]}
      disabled={!!busy}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={taken ? 'เปิดงาน' : 'รับงาน'}
    >
      {primary && <LinearGradient colors={BRAND_GRAD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 14 }]} />}
      {working ? <ActivityIndicator size="small" color={fg} /> : <Ionicons name={taken ? 'enter-outline' : 'hand-left-outline'} size={17} color={fg} />}
      <Text style={[s.btnText, { color: fg }]}>{taken ? 'เปิดงาน' : 'รับงาน'}</Text>
    </Press>
  );
}

function JobCard({ job, isNew, now, busy, run, timeOnly, onSheet, onGo, onRelease, onBill }: {
  job: Job;
  isNew: boolean;
  now: number;
  busy: string | null;
  run: boolean;
  timeOnly: boolean;
  onSheet: () => void;
  onGo: () => void;
  onRelease: () => void;
  onBill: (on: boolean) => void;
}) {
  const st = STATUS[job.status as Status] ?? { ...FALLBACK_TONE, label: job.status, short: job.status };
  const age = ago(job.at, now);
  const pct = job.total > 0 ? Math.round((job.done / job.total) * 100) : 0;
  const working = busy === keyOf(job);

  // การ์ดจาง = ออกบิลแล้ว (จบทุกขั้น) · จบงานที่รอออกบิลยังมีปุ่มให้กด ไม่จาง
  return (
    <View style={[s.card, isNew && s.cardNew, isBilled(job) && s.cardDone]} accessibilityLabel={`หน้างาน ${job.site} รอบ ${job.round}`}>
      {/* หัวการ์ด: รอบ + เลขหน้างาน + ชื่อโครงการ */}
      <View style={s.head}>
        <RoundBadge round={job.round} />
        <View style={s.headMain}>
          <View style={s.siteLine}>
            <Text style={s.site} numberOfLines={1}>
              <Text style={s.siteKicker}>หน้างาน </Text>
              {job.site}
            </Text>
            {isNew && <NewBadge />}
            {job.stock && (
              <View style={s.tag}>
                <Ionicons name="file-tray-stacked-outline" size={11} color={C.soft} />
                <Text style={s.tagText}>หน้างานสต๊อก</Text>
              </View>
            )}
          </View>
          {/* ชื่อหน่วยงานเด่น · ชื่อโครงการรอง (เว็บ 20 พ.ย. 69 "สลับตำแหน่ง เน้นชื่อหน่วยงาน") */}
          <Text style={s.name}>{job.customer || job.name || '-'}</Text>
        </View>
      </View>

      {/* สถานะจัดของ + หลอดจัดแล้ว x/y (รายการค้างของรอบนี้) */}
      <View style={s.state}>
        <View style={s.stateTop}>
          <View style={s.stateLabel}>
            <LinearGradient colors={st.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.stateIcon}>
              <Ionicons name={st.icon} size={12} color="#fff" />
            </LinearGradient>
            <Text style={[s.stateText, { color: st.color }]}>{st.label}</Text>
          </View>
          {isBilled(job) ? (
            <Text style={s.stateDone} numberOfLines={2}>
              {job.billText || 'ออกบิลแล้ว'}
            </Text>
          ) : isDone(job) ? (
            <Text style={s.stateDone} numberOfLines={2}>
              {job.doneText || 'จบงานแล้ว'}
            </Text>
          ) : job.total > 0 ? (
            <Text style={s.stateCount} accessibilityLabel={`จัดแล้ว ${job.done} จาก ${job.total} รายการ`}>
              จัดแล้ว <Text style={s.stateNum}>{job.done}</Text>
              <Text style={s.stateOf}>/{job.total}</Text> ที่ค้าง
            </Text>
          ) : (
            <Text style={s.stateEmpty}>ไม่มีรายการค้าง</Text>
          )}
        </View>
        {job.total > 0 && (
          <View style={s.trackRow}>
            <Progress pct={pct} grad={st.grad} run={run} />
            <Text style={[s.pct, { color: pct > 0 ? st.color : C.faint }]}>{pct}%</Text>
          </View>
        )}
        {!isDone(job) && <PctTag p={job.progress} />}
      </View>

      {(job.company || (!!job.customer && !!job.name)) && (
        <View style={s.who}>
          {job.company && <CompanyBadge company={job.company} />}
          {!!job.customer && !!job.name && <Text style={s.customer}>{job.name}</Text>}
        </View>
      )}

      {/* รายละเอียดเป็นแถว ป้าย-ค่า ตรงแนวกัน */}
      <View style={s.infoBox}>
        <InfoRow
          icon="megaphone-outline"
          label="ผู้แจ้ง"
          value={job.by || '-'}
          sub={atLabel(job, timeOnly)}
          right={
            <View style={[s.age, age.old && { backgroundColor: C.warnSoft }]}>
              <Text style={[s.ageText, age.old && { color: C.warn }]}>{age.text}</Text>
            </View>
          }
        />
        {/* ออกบิลแล้ว: บอกเวลาจบงานด้วย · ติ๊กออกบิลเก่า (ก่อนย้ายปุ่มมาหน้านี้) ที่รอบยังไม่จบ บอกเป็นแถว */}
        {isBilled(job) && !!job.doneText && <InfoRow icon="flag-outline" label="จบงาน" value={job.doneText} />}
        {!isDone(job) && !!job.billText && <InfoRow icon="receipt-outline" label="ออกบิลแล้ว" value={job.billText} color={C.ok} />}
        {!!job.load && <InfoRow icon="cube-outline" label="วันที่ขึ้นของ" value={job.load} color={C.brand} />}
        {!!job.deliver && <InfoRow icon="calendar-outline" label="กำหนดส่ง" value={job.deliver} />}
        {!!job.organizer && <InfoRow icon="person-outline" label="ผู้จัดงาน" value={job.organizer} />}
        {!!job.truck && <InfoRow icon="car-outline" label="รถ" value={job.truck} />}
        {!!job.printed && <InfoRow icon="print-outline" label="ใบเช็ค" value={`พิมพ์แล้ว ${job.printed}`} color={C.ok} />}
        {/* หมายเหตุจัดงาน (กรอกที่กล่องสถานะจัดงาน หน้าเช็คของส่ง) */}
        {/* ยาวแสดง 2 บรรทัด กดดูเต็ม */}
        {!!job.jobNote && (
          <Press onPress={() => Alert.alert('หมายเหตุจัดงาน รอบ ' + job.round, job.jobNote)} accessibilityRole="button" accessibilityLabel="ดูหมายเหตุจัดงานทั้งหมด">
            <InfoRow icon="document-text-outline" label="หมายเหตุ" value={job.jobNote} color={C.warn} lines={2} right={<Ionicons name="open-outline" size={14} color={C.muted} />} />
          </Press>
        )}
      </View>

      {/* ผู้รับงาน — ของเรามีปุ่มยกเลิกรับงาน */}
      {!!job.taker && (
        <View style={s.taker}>
          <Avatar name={job.taker} />
          <View style={{ flex: 1 }}>
            <Text style={[s.takerKicker, job.mine && { color: C.brand }]}>{job.mine ? 'คุณรับงานนี้' : 'รับงานแล้วโดย'}</Text>
            <Text style={s.takerName}>
              {job.taker}
              {!!job.takenText && <Text style={s.takerAt}>  {job.takenText}</Text>}
            </Text>
          </View>
          {job.mine && !isDone(job) && (
            <Press style={[s.release, !!busy && s.btnDim]} disabled={!!busy} onPress={onRelease} accessibilityRole="button" accessibilityLabel="ยกเลิกรับงาน">
              <Ionicons name="arrow-undo" size={13} color={C.bad} />
              <Text style={s.releaseText}>ยกเลิกรับ</Text>
            </Press>
          )}
        </View>
      )}

      {hasShort(job) && <ShortBox shorts={job.shorts} />}

      {/* จบงานแล้ว: ใบงาน (รายการค้าง) ไม่ใช่ของรอบนี้แล้ว · จบงาน = ปุ่มออกบิลแล้ว (ปุ่มหลัก) + เปิดงาน */}
      <View style={s.actions}>
        {job.status === 'done' && (
          <Press
            style={[s.btn, s.btnPrimary, !!busy && !working && s.btnDim]}
            disabled={!!busy}
            onPress={() => onBill(true)}
            accessibilityRole="button"
            accessibilityLabel="ออกบิลแล้ว"
          >
            <LinearGradient colors={STATUS.billed.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 14 }]} />
            {working ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="receipt-outline" size={17} color="#fff" />}
            <Text style={[s.btnText, { color: '#fff' }]}>ออกบิลแล้ว</Text>
          </Press>
        )}
        {!isDone(job) && (
          <Press style={[s.btn, s.btnSoft]} onPress={onSheet} accessibilityRole="button" accessibilityLabel="ดูใบงาน">
            <Ionicons name="document-text-outline" size={17} color={C.brand} />
            <Text style={[s.btnText, { color: C.brand }]}>ดูใบงาน</Text>
          </Press>
        )}
        <GoButton job={job} busy={job.status === 'done' ? null : busy} onPress={onGo} />
      </View>
      {isBilled(job) && job.billMine && (
        <Press style={[s.release, s.unbill, !!busy && s.btnDim]} disabled={!!busy} onPress={() => onBill(false)} accessibilityRole="button" accessibilityLabel="ยกเลิกออกบิล">
          {working ? <ActivityIndicator size="small" color={C.bad} /> : <Ionicons name="arrow-undo" size={13} color={C.bad} />}
          <Text style={s.releaseText}>ยกเลิกออกบิล</Text>
        </Press>
      )}
    </View>
  );
}

/**
 * การ์ดแพลนจัดส่ง (งานตารางเดินรถที่ผูกหน้างาน · เหมือน planBody ใน js/site_job_board.js)
 *   หัว = รถ (ทะเบียนตัวใหญ่ + เบอร์รถ/รถร่วม) + คนขับ ผู้ช่วย · ขวา = สถานะในตารางเดินรถ · เที่ยวหลายคัน = รถทุกคันเรียงในหัว
 *   ใต้เส้น = หัวข้อ/ค่า เรียงตายตัว: หน้างาน · ลูกค้า · ส่ง · ภารกิจ · ขึ้นของ · แจ้งจัด · ผู้แจ้ง · หมายเหตุ (ไม่มีค่า = ไม่แสดง)
 */
function PlanCard({ job, items, isNew, now, timeOnly, onSheet, onGo, onVehicle, onFleet, onPickRound }: {
  job: Job;
  items: Job[];
  isNew: boolean;
  now: number;
  timeOnly: boolean;
  onSheet: () => void;
  onGo: () => void;
  onVehicle: (car: Car) => void;
  onFleet: () => void;
  /** กดป้ายแจ้งจัดแล้ว = เลือกรอบอื่นของหน้างานเดียวกันให้งานขนส่งนี้ (สิทธิ์ btn_sic_cancel_job · ไม่มีสิทธิ์ = ไม่ส่ง) */
  onPickRound?: () => void;
}) {
  const multi = job.vehicles.length > 1;
  const age = ago(job.at, now);
  // แจ้งจัดแล้วรอบไหน + สถานะของรอบ: จบงาน/ออกบิล = ส่งไปแล้ว · ยังไม่จบ = สถานะจริง · หาการ์ดรอบไม่เจอ = บอกแค่เลขรอบ
  const notice = job.notice;
  const linked = notice ? items.find((x) => !isPlan(x) && x.project === job.project && x.round === notice.round) : undefined;
  const sent = !!linked && isDone(linked);
  const linkedText = !linked ? '' : sent ? 'ส่งไปแล้ว' : LINKED_TEXT[linked.status] ?? STATUS[linked.status as Status]?.label ?? '';
  const Row = ({ label, children }: { label: string; children: ReactNode }) => (
    <View style={s.pRow}>
      <Text style={s.pKey}>{label}</Text>
      <View style={s.pVal}>{children}</View>
    </View>
  );
  return (
    <View style={[s.card, isNew && s.cardNew]} accessibilityLabel={`แพลนจัดส่ง หน้างาน ${job.site}`}>
      <View style={s.head}>
        <PlanBadge job={job} />
        <View style={s.headMain}>
          {multi ? (
            <View>
              <Text style={s.plate}>รถ {job.vehicles.length} คัน</Text>
              <Text style={s.crew}>เที่ยวเดียวกัน หน้างานเดียวกัน</Text>
            </View>
          ) : (
            <View>
              <PlateLine car={job.car} />
              <Text style={s.crew}>{crewText(job.car)}</Text>
            </View>
          )}
        </View>
        <View style={s.planSide}>
          {onPickRound ? (
            <Press onPress={onPickRound} hitSlop={6} accessibilityRole="button" accessibilityLabel="เลือกรอบของหน้างานนี้ให้งานขนส่งนี้" style={s.pickWrap}>
              <NoticeTag notice={notice} />
              <Ionicons name="chevron-down" size={13} color={notice ? C.ok : C.bad} />
            </Press>
          ) : (
            <NoticeTag notice={notice} />
          )}
          <FmPill status={job.fmStatus} />
          {isNew && <NewBadge />}
        </View>
      </View>
      {/* เที่ยวหลายคัน: รถทุกคันเรียงเต็มความกว้างการ์ด (ทะเบียนไม่ถูกตัด) · สถานะของคันแสดงเมื่อต่างจากสถานะรวม */}
      {multi && (
        <View style={{ gap: 8 }}>
          {job.vehicles.map((car, i) => (
            <View key={car.planId || i} style={s.carRow}>
              <View style={s.carTop}>
                <Text style={s.carNo}>คัน {i + 1}</Text>
                <View style={{ flex: 1 }}>
                  <PlateLine car={car} big={false} />
                </View>
                {car.fmStatus !== job.fmStatus && <FmPill status={car.fmStatus} />}
              </View>
              <View style={s.carBottom}>
                <Text style={[s.crew, { flex: 1 }]}>{crewText(car)}</Text>
                <Press
                  style={[s.carDay, !car.vehicle && s.btnDim]}
                  disabled={!car.vehicle}
                  onPress={() => onVehicle(car)}
                  accessibilityRole="button"
                  accessibilityLabel={`หน้างานของรถคันนี้ คัน ${i + 1}`}
                >
                  <Text style={s.carDayText}>{car.vehicle ? 'หน้างานของรถคันนี้' : 'ยังไม่ระบุรถ'}</Text>
                </Press>
              </View>
            </View>
          ))}
        </View>
      )}

      <View style={s.pInfo}>
        <Row label="หน้างาน">
          <Text style={s.pText}>
            <Text style={s.pSite}>{job.site}</Text> {job.customer || job.name || '-'}
            {job.stock && <Text style={s.pTag}>{'  '}หน้างานสต๊อก</Text>}
          </Text>
        </Row>
        {((!!job.customer && !!job.name) || !!job.company) && (
          <Row label="โครงการ">
            <View style={s.pWho}>
              {!!job.customer && !!job.name && <Text style={[s.pText, { flexShrink: 1 }]}>{job.name}</Text>}
              {job.company && <CompanyBadge company={job.company} />}
            </View>
          </Row>
        )}
        <Row label="ส่ง">
          <Text style={s.pText}>
            {job.planText || '-'}
            {!!job.destination && ' · ปลายทาง ' + job.destination}
          </Text>
        </Row>
        {!!job.jobDesc && (
          <Row label="ภารกิจ">
            <Text style={s.pText}>{job.jobDesc}</Text>
          </Row>
        )}
        {!!job.load && (
          <Row label="ขึ้นของ">
            <Text style={s.pText}>{job.load}</Text>
          </Row>
        )}
        <Row label="แจ้งจัด">
          {notice ? (
            <View style={{ gap: 2 }}>
              <Text style={s.pText}>
                <Text style={{ color: C.ok, fontWeight: '700' }}>
                  แจ้งจัดแล้ว หน้างาน {job.site} รอบ {notice.round}
                </Text>
                {linkedText ? ' ' + linkedText : ''}
              </Text>
              <PctTag p={notice.progress} />
              {!notice.linked && <Text style={s.pTag}>{notice.taken ? 'รอบนี้เชื่อมกับงานขนส่งอื่น' : 'ยังไม่เชื่อมงานนี้'}</Text>}
              {!!(notice.by || notice.atText) && <Text style={s.pSub}>{[notice.by, notice.atText].filter(Boolean).join(' ')}</Text>}
            </View>
          ) : (
            <Text style={[s.pText, { color: C.bad }]}>ยังไม่แจ้งจัดงาน</Text>
          )}
        </Row>
        {/* ไปรับของคืนกับรถรอบที่แจ้งจัด (เว็บ 7 ธ.ค. 69) */}
        {!!linked && linked.returns.n > 0 && (
          <Row label="รับคืน">
            <View style={{ gap: 2 }}>
              <Text style={[s.pText, { color: C.warn, fontWeight: '700' }]}>ไปรับของคืน {linked.returns.n} รายการ</Text>
              {linked.returns.names.length > 0 && <Text style={s.pSub}>{linked.returns.names.join(', ')}</Text>}
            </View>
          </Row>
        )}
        <Row label="ผู้แจ้ง">
          <View style={s.pWho}>
            <Text style={[s.pText, { flexShrink: 1 }]}>{[job.by, atLabel(job, timeOnly)].filter(Boolean).join(' ') || '-'}</Text>
            <View style={[s.age, age.old && { backgroundColor: C.warnSoft }]}>
              <Text style={[s.ageText, age.old && { color: C.warn }]}>{age.text}</Text>
            </View>
          </View>
        </Row>
        {!!job.jobNote && (
          <Row label="หมายเหตุ">
            <Press onPress={() => Alert.alert('หมายเหตุงานเดินรถ', job.jobNote)} accessibilityRole="button" accessibilityLabel="ดูหมายเหตุงานเดินรถทั้งหมด">
              <Text style={[s.pText, { color: C.warn }]} numberOfLines={2}>
                {job.jobNote}
              </Text>
            </Press>
          </Row>
        )}
      </View>

      {/* คันเดียว: ปุ่มหน้างานของรถคันนี้เป็นปุ่มหลัก · หลายคัน: ปุ่มอยู่ในหัวการ์ดต่อคันแล้ว */}
      {!multi && (
        <Press
          style={[s.btn, s.btnPrimary, s.btnFull, !job.car.vehicle && s.btnDim]}
          disabled={!job.car.vehicle}
          onPress={() => onVehicle(job.car)}
          accessibilityRole="button"
          accessibilityLabel="หน้างานของรถคันนี้"
        >
          <LinearGradient colors={STATUS.plan.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 14 }]} />
          <Ionicons name="car-outline" size={17} color="#fff" />
          <Text style={[s.btnText, { color: '#fff' }]}>{job.car.vehicle ? 'หน้างานของรถคันนี้' : 'งานนี้ยังไม่ระบุรถ'}</Text>
        </Press>
      )}
      <View style={s.actions}>
        <Press style={[s.btn, s.btnSoft]} onPress={onSheet} accessibilityRole="button" accessibilityLabel="ดูใบงาน">
          <Ionicons name="document-text-outline" size={17} color={C.brand} />
          <Text style={[s.btnText, { color: C.brand }]}>ดูใบงาน</Text>
        </Press>
        <GoButton job={job} busy={null} onPress={onGo} />
      </View>
      <Press style={[s.btn, s.btnGhost, s.btnFull]} onPress={onFleet} accessibilityRole="button" accessibilityLabel="ตารางเดินรถ">
        <Ionicons name="calendar-outline" size={16} color={C.soft} />
        <Text style={[s.btnText, { color: C.soft }]}>ตารางเดินรถ</Text>
      </Press>
    </View>
  );
}

type PlanPick = 'all' | 'on' | 'off';
const PLAN_PICKS: { key: PlanPick; label: string }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'on', label: 'แจ้งจัดแล้ว' },
  { key: 'off', label: 'ยังไม่แจ้งจัด' },
];
const NOTIFIED_MAX = 5;

/**
 * แถบของแท็บแพลนจัดส่ง (เหมือน paintPlanBar ของเว็บ 25 พ.ย. 69): กรองแจ้งจัดแล้ว/ยังไม่แจ้งจัด
 *   + กล่องหน้างานที่แจ้งจัดแล้วแต่ยังไม่มีงานขนส่ง (หรือมีแล้วยังไม่มีรถ/คนขับ) · แตะ = เปิดหน้าเช็คของส่ง
 */
function PlanBar({ pick, counts, waiting, onPick, onOpen }: {
  pick: PlanPick;
  counts: Record<PlanPick, number>;
  waiting: Job[];
  onPick: (p: PlanPick) => void;
  onOpen: (job: Job) => void;
}) {
  const [more, setMore] = useState(false);
  const shown = more ? waiting : waiting.slice(0, NOTIFIED_MAX);
  return (
    <View style={s.planBar}>
      <View style={s.extraRow} accessibilityRole="radiogroup">
        {PLAN_PICKS.map((o) => {
          const on = o.key === pick;
          return (
            <Press
              key={o.key}
              style={[s.extraTab, on && { backgroundColor: STATUS.plan.soft, borderColor: STATUS.plan.color }]}
              onPress={() => onPick(o.key)}
              accessibilityRole="radio"
              aria-checked={on}
              accessibilityLabel={`${o.label} ${counts[o.key]}`}
            >
              <Text style={[s.extraText, on && { color: STATUS.plan.color, fontWeight: '800' }]} numberOfLines={1}>{o.label}</Text>
              <Text style={[s.extraNum, { color: on ? STATUS.plan.color : C.soft }]}>{counts[o.key]}</Text>
            </Press>
          );
        })}
      </View>
      {pick !== 'off' && waiting.length > 0 && (
        <View style={s.notified}>
          <Text style={s.notifiedHead}>แจ้งจัดแล้ว ยังไม่มีงานขนส่ง {waiting.length}</Text>
          {shown.map((j) => (
            <Press key={keyOf(j)} style={s.notifiedItem} onPress={() => onOpen(j)} accessibilityRole="link" accessibilityLabel={`เปิดหน้าเช็คของส่ง หน้างาน ${j.site} รอบ ${j.round}`}>
              <View style={s.notifiedTop}>
                <Text style={s.pText}>
                  <Text style={s.pSite}>{j.site}</Text> รอบ {j.round}
                </Text>
                <Text style={[s.fmPillText, { color: STATUS[j.status as Status]?.color ?? C.soft }]}>{STATUS[j.status as Status]?.label ?? j.status}</Text>
              </View>
              <Text style={s.notifiedName} numberOfLines={1}>{j.customer || j.name || '-'}</Text>
              <PctTag p={j.progress} />
              <Text style={s.pSub}>
                แจ้ง {j.atText}
                {j.fm === 'wait' ? ' · มีงานขนส่งแล้ว ยังไม่มีรถ/คนขับ' : ''}
              </Text>
            </Press>
          ))}
          {waiting.length > NOTIFIED_MAX && (
            <Press style={s.notifiedMore} onPress={() => setMore((v) => !v)} accessibilityRole="button">
              <Text style={s.carDayText}>{more ? 'ย่อ' : `ดูอีก ${waiting.length - NOTIFIED_MAX} หน้างาน`}</Text>
            </Press>
          )}
        </View>
      )}
    </View>
  );
}

/** โครงการ์ดระหว่างโหลดครั้งแรก — แสงวิ่งผ่าน */
function SkeletonCard({ delay }: { delay: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration: 1250, easing: Easing.inOut(Easing.ease) }), -1, false));
    return () => cancelAnimation(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const sheen = useAnimatedStyle(() => ({ transform: [{ translateX: -260 + t.value * 760 }] }));
  return (
    <Animated.View entering={FadeIn.delay(delay).duration(300)} style={[s.card, s.skCard]}>
      <View style={s.head}>
        <View style={[s.sk, { width: 50, height: 50, borderRadius: 16 }]} />
        <View style={{ flex: 1, gap: 9, paddingTop: 4 }}>
          <View style={[s.sk, { width: '42%', height: 11 }]} />
          <View style={[s.sk, { width: '88%', height: 15 }]} />
        </View>
      </View>
      <View style={[s.sk, { height: 56, borderRadius: 16 }]} />
      <View style={{ gap: 9 }}>
        <View style={[s.sk, { width: '76%', height: 10 }]} />
        <View style={[s.sk, { width: '58%', height: 10 }]} />
      </View>
      <View style={s.actions}>
        <View style={[s.sk, { flex: 1, height: 46, borderRadius: 14 }]} />
        <View style={[s.sk, { flex: 1, height: 46, borderRadius: 14 }]} />
      </View>
      <Animated.View pointerEvents="none" style={[s.sheen, sheen]}>
        <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.75)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </Animated.View>
  );
}

/** หน้าว่าง/ผิดพลาด — ค่อย ๆ จางเข้า (ไอคอนนิ่ง) + ปุ่มทางออก */
function EmptyState({ icon, grad, tint, title, text, action }: {
  icon: IonName;
  grad: Grad;
  tint: string;
  title: string;
  text: string;
  action?: { label: string; icon: IonName; onPress: () => void };
}) {
  return (
    <Animated.View entering={FadeIn.duration(300)} style={s.empty}>
      <View style={[s.emptyHalo, { backgroundColor: tint }]}>
        <LinearGradient colors={grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.emptyIcon}>
          <Ionicons name={icon} size={30} color="#fff" />
        </LinearGradient>
      </View>
      <Text style={s.emptyTitle}>{title}</Text>
      <Text style={s.emptyText}>{text}</Text>
      {action && (
        <Press style={s.emptyBtn} onPress={action.onPress} accessibilityRole="button">
          <Ionicons name={action.icon} size={15} color={C.brand} />
          <Text style={s.emptyBtnText}>{action.label}</Text>
        </Press>
      )}
    </Animated.View>
  );
}

/**
 * bottom sheet เลื่อนขึ้นเรียบ ๆ (ease-out ไม่เด้ง) พื้นหลังค่อย ๆ มืด · ปิด = เลื่อนลงจนพ้นจอแล้วค่อยถอด Modal
 * (Modal ถอดทันทีจะไม่เห็นตอนเลื่อนลง จึงถือ mounted ไว้เองอีกชั้น)
 */
function BottomSheet({ visible, onClose, height, bottomInset, children }: { visible: boolean; onClose: () => void; height?: number; bottomInset: number; children: ReactNode }) {
  const { height: winH } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const y = useSharedValue(winH);
  const fade = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      fade.value = withTiming(1, { duration: 240 });
      y.value = withTiming(0, { duration: 300, easing: Easing.out(Easing.cubic) });
      return;
    }
    fade.value = withTiming(0, { duration: 200 });
    y.value = withTiming(winH, { duration: 230, easing: Easing.in(Easing.cubic) });
    const t = setTimeout(() => setMounted(false), 240);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const backdrop = useAnimatedStyle(() => ({ opacity: fade.value }));
  const panel = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));

  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Animated.View style={[s.backdrop, backdrop]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="ปิด" />
      </Animated.View>
      <Animated.View style={[s.sheet, height ? { height: height + SHEET_EXTRA } : null, { paddingBottom: bottomInset + 12 + SHEET_EXTRA }, panel]}>
        <View style={s.grip} />
        {children}
      </Animated.View>
    </Modal>
  );
}

// -------------------- Screen --------------------

export default function SiteJobBoardScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const insets = useScreenInsets();
  const { height: winH } = useWindowDimensions();

  const [items, setItems] = useState<Job[]>([]);
  const [rounds, setRounds] = useState<number[]>([1, 2, 3]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const [onScreen, setOnScreen] = useState(true);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  // เวลาเซิร์ฟเวอร์ − เวลาเครื่อง (นาฬิกามือถืออาจเพี้ยน) ใช้คิด "กี่นาทีที่แล้ว"
  const [clockOffset, setClockOffset] = useState(0);

  // เปิดหน้ามาแสดงงานที่ยังไม่มีคนรับก่อน (ผู้ใช้สั่ง 10 พ.ย. 69 เหมือนหน้าเว็บ)
  const [status, setStatus] = useState<Tab>('open');
  const [round, setRound] = useState(0);
  const [search, setSearch] = useState('');
  const [searchFocus, setSearchFocus] = useState(false);
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [sortOpen, setSortOpen] = useState(false);
  const [doneDays, setDoneDays] = useState(7);
  // เปิดจากแจ้งเตือนแพลนจัดส่งใหม่ (?plan=งานเดินรถ): ไปแท็บแพลน + เน้นการ์ดงานนั้น
  const planParam = Number(useLocalSearchParams<{ plan?: string }>().plan) || 0;
  const [planPick, setPlanPick] = useState<PlanPick>('all'); // แท็บแพลนจัดส่ง: ทั้งหมด / แจ้งจัดแล้ว / ยังไม่แจ้งจัด

  const [sheetJob, setSheetJob] = useState<Job | null>(null);
  const [sheet, setSheet] = useState<{ loading: boolean; error: string; blocks: SheetBlock[] }>({ loading: false, error: '', blocks: [] });
  const [busy, setBusy] = useState<string | null>(null); // คีย์งานที่กำลังรับ/ยกเลิก/ออกบิล (กันกดซ้ำ)
  // ป๊อปอัปหน้างานของรถคันนี้ในวันส่ง (การ์ดแพลนจัดส่ง)
  const [vehCar, setVehCar] = useState<{ job: Job; car: Car } | null>(null);
  const [veh, setVeh] = useState<{ loading: boolean; error: string; date: string; driver: string; jobs: DayJob[] }>({ loading: false, error: '', date: '', driver: '', jobs: [] });
  const vehSeq = useRef(0);
  const lastVeh = useRef<{ job: Job; car: Car } | null>(null);
  // เปลี่ยนรอบที่งานขนส่งเชื่อม (กดป้ายแจ้งจัดแล้วในการ์ดแพลน · เว็บ 26 พ.ย. 69)
  const [canMove, setCanMove] = useState(false);
  const [rpJob, setRpJob] = useState<Job | null>(null);
  const [rp, setRp] = useState<{ loading: boolean; error: string; data: any }>({ loading: false, error: '', data: null });
  const [rpBusy, setRpBusy] = useState(0);
  const rpSeq = useRef(0);
  const lastRp = useRef<Job | null>(null);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fails = useRef(0);
  const focused = useRef(false);
  const inited = useRef(false);
  const seen = useRef<Set<string> | null>(null);
  const loadSeq = useRef(0);
  const sheetSeq = useRef(0);
  const lastSheetJob = useRef<Job | null>(null);

  const stopPoll = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const load = useCallback(
    async (mode: 'first' | 'poll' | 'refresh') => {
      if (!user?.id) return;
      stopPoll();
      const seq = ++loadSeq.current;
      if (mode === 'first') setLoading(true);
      if (mode === 'refresh') setRefreshing(true);
      try {
        // v=2 = รายการแบบหน้าเว็บ (ออกบิลแล้ว + แพลนจัดส่ง) · แอปรุ่นเก่าไม่ส่ง v ได้แบบเดิม
        const res = await apiMobileGet(SJB_API_URL, 'list', { user_id: user.id, v: 2, init: inited.current ? undefined : 1 });
        if (seq !== loadSeq.current) return;
        inited.current = true;
        const list = (Array.isArray(res.list) ? res.list : []).map(mapJob);
        const keys = list.map(keyOf);
        // งานที่เพิ่งแจ้งเข้ามาตั้งแต่ถามครั้งก่อน (ครั้งแรกไม่นับ)
        setFresh(seen.current ? new Set(keys.filter((k) => !seen.current!.has(k))) : new Set());
        seen.current = new Set(keys);
        setItems(list);
        // ตัวเลขบนไอคอนแอป = จำนวนแท็บ "ยังไม่รับงาน" ทุกรอบ ไม่ขึ้นกับตัวกรอง/คำค้น (ผู้ใช้สั่ง 24 พ.ย. 69)
        syncJobBadge(user.id, list.filter((j) => j.status === 'open').length);
        if (Array.isArray(res.rounds)) {
          const next = res.rounds.map(Number);
          if (next.length) setRounds(next);
          // รอบที่เลือกไว้ไม่มีในรายการแล้ว (จบ/ยกเลิก) กลับไปทุกรอบ ไม่ค้างกรองรอบที่ไม่มี (เดิมรายการว่างและไม่มีปุ่มไหนถูกเลือก)
          setRound((cur) => (cur && !next.includes(cur) ? 0 : cur));
        }
        setCanMove(!!res.can_move);
        if (typeof res.now === 'string') setClockOffset(toTime(res.now) - Date.now());
        if (Number(res.done_days) > 0) setDoneDays(Number(res.done_days));
        setLoadError(null);
        setLive(true);
        fails.current = 0;
      } catch (e: any) {
        if (seq !== loadSeq.current) return;
        fails.current++;
        setLive(false);
        // โหลดครั้งแรกไม่ได้ = ขึ้นหน้าข้อผิดพลาด · ถามรอบต่อ ๆ ไปไม่ได้ = คงรายการเดิมไว้ ป้ายบอก "ขาดการเชื่อมต่อ"
        if (!seen.current) setLoadError(errorText(e, 'โหลดข้อมูลไม่สำเร็จ'));
      } finally {
        if (seq === loadSeq.current) {
          setLoading(false);
          setRefreshing(false);
          if (focused.current && AppState.currentState === 'active') {
            const wait = fails.current ? Math.min(POLL_MS * 2 ** fails.current, POLL_MAX_MS) : POLL_MS;
            timer.current = setTimeout(() => void load('poll'), wait);
          }
        }
      }
    },
    [user?.id]
  );

  // เปิดหน้านี้อยู่ = ถามรายการใหม่เรื่อย ๆ · ออกจากหน้า = หยุดถาม ปิดป๊อปอัป หยุดแอนิเมชันวนซ้ำ
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      setOnScreen(true);
      void load(seen.current ? 'poll' : 'first');
      return () => {
        focused.current = false;
        setOnScreen(false);
        stopPoll();
        setSheetJob(null);
        setVehCar(null);
        setSortOpen(false);
      };
    }, [load])
  );

  // แอปถูกพับ = หยุดถาม · กลับมา = ถามทันที
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') stopPoll();
      else if (focused.current) void load('poll');
    });
    return () => sub.remove();
  }, [load]);

  // แจ้งเตือน push เรื่องงานเข้ามาตอนเปิดแอปอยู่ (service/push.ts) = โหลดรายการใหม่ทันที ไม่ต้องรอรอบ 30 วินาที
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(JOB_REFRESH_EVENT, () => {
      if (focused.current) void load('poll');
    });
    return () => sub.remove();
  }, [load]);

  useEffect(() => stopPoll, []);

  // -------------------- กรอง / นับ / เรียง (ทำในเครื่องแบบหน้าเว็บ) --------------------

  useEffect(() => {
    if (!planParam) return;
    setStatus('plan');
    setPlanPick('all');
    setRound(0);
    setSearch('');
  }, [planParam]);

  const anyShort = items.some(hasShort);
  // แท็บของขาดหายไป (รับทราบครบแล้ว) ตอนกำลังดูอยู่ = กลับแท็บเริ่มต้น (เหมือนหน้าเว็บ)
  useEffect(() => {
    if (status === 'short' && !anyShort && !loading) setStatus('open');
  }, [status, anyShort, loading]);

  const view = useMemo(() => {
    const q = norm(search);
    // แพลนจัดส่งไม่มีรอบ (0): เลือกรอบแล้วไม่แสดง (เหมือนหน้าเว็บ)
    const inScope = items.filter(
      (j) =>
        (round === 0 || j.round === round) &&
        (!q ||
          norm(
            [j.site, j.name, j.customer, j.company?.name ?? '', j.by, j.organizer, j.taker, j.car.driver, j.destination, j.jobDesc, j.car.vehicle, ...j.vehicles.map((c) => c.vehicle + ' ' + c.driver)].join(' ')
          ).includes(q))
    );
    const counts: Record<string, number> = { all: inScope.length, short: inScope.filter(hasShort).length };
    inScope.forEach((j) => (counts[j.status] = (counts[j.status] ?? 0) + 1));
    let shown = inScope.filter(
      (j) =>
        (status === 'short' ? hasShort(j) : status === 'all' || j.status === status) &&
        (status !== 'plan' || planPick === 'all' || (planPick === 'on') === !!j.notice)
    );
    // แถบของแท็บแพลน: จำนวนต่อปุ่ม + หน้างานที่แจ้งจัดแล้วยังไม่มีงานขนส่ง (แจ้งล่าสุดก่อน)
    const plans = inScope.filter(isPlan);
    const planOn = plans.filter((j) => j.notice).length;
    const planCounts: Record<PlanPick, number> = { all: plans.length, on: planOn, off: plans.length - planOn };
    const waiting = inScope
      .filter((j) => j.fm === 'none' || j.fm === 'wait')
      .sort((a, b) => toTime(b.at) - toTime(a.at) || a.site.localeCompare(b.site, 'th', { numeric: true }));
    const bySite = (a: Job, b: Job) => a.site.localeCompare(b.site, 'th', { numeric: true }) || a.round - b.round;
    // เรียงตามเวลาแจ้ง = แถบวันที่คั่นทุกครั้งที่เปลี่ยนวัน การ์ดบอกแค่เวลา · งานที่จบแล้วอยู่ในวันของมัน (วันที่เรียงต่อกัน)
    // เรียงตามเลขหน้างาน = ไม่คั่น · จบงาน (รอออกบิล) แล้วออกบิลแล้ว อยู่ท้ายสุด ล่าสุดก่อน
    const byDay = sort !== 'site';
    const rows: ({ kind: 'day'; key: string; label: string; count: number } | { kind: 'job'; key: string; job: Job })[] = [];
    if (byDay) {
      const dir = sort === 'at' ? 1 : -1;
      shown = shown.slice().sort((a, b) => dir * (toTime(a.at) - toTime(b.at)) || bySite(a, b));
      let day: string | null = null;
      shown.forEach((j) => {
        const d = dayOf(j);
        if (d !== day) {
          day = d;
          rows.push({ kind: 'day', key: 'day-' + (d || 'none'), label: d, count: shown.filter((o) => dayOf(o) === d).length });
        }
        rows.push({ kind: 'job', key: keyOf(j), job: j });
      });
    } else {
      shown = shown.slice().sort(bySite);
      const doneShown = shown.filter((j) => j.status === 'done').sort((a, b) => toTime(b.doneAt) - toTime(a.doneAt));
      const billedShown = shown.filter(isBilled).sort((a, b) => toTime(b.billAt) - toTime(a.billAt));
      shown = shown.filter((j) => !isDone(j)).concat(doneShown, billedShown);
      shown.forEach((j) => rows.push({ kind: 'job', key: keyOf(j), job: j }));
    }
    // แพลนจัดส่ง (งานเดินรถ) นับแยก ไม่ใช่รอบแจ้งจัดงาน
    const planCount = items.filter(isPlan).length;
    const active = items.filter((j) => !isDone(j) && !isPlan(j));
    const billedCount = items.filter(isBilled).length;
    const sites = new Set(active.map((j) => j.project)).size;
    return { planCounts, waiting, counts, shown, rows, byDay, sites, q, active: active.length, planCount, billedCount, doneCount: items.length - active.length - billedCount - planCount };
  }, [items, search, round, status, sort, planPick]);

  // -------------------- รับงาน / ยกเลิกรับงาน / เปิดหน้าเช็คของส่ง --------------------

  // เปิดหน้าเช็คของส่งในแอป (site_item_check.tsx) ของหน้างานนั้น
  function openCheck(job: Job) {
    router.push({ pathname: '/site_item_check', params: { project_id: String(job.project) } } as never);
  }

  // รับงาน: บันทึกชื่อก่อนแล้วค่อยเปิดหน้าเช็คของส่ง · มีคนรับไปก่อน = แจ้งชื่อแล้วโหลดรายการใหม่
  async function accept(job: Job) {
    if (!user?.id || busy) return;
    setBusy(keyOf(job));
    try {
      await apiMobilePost(SJB_API_URL, 'accept', { user_id: user.id, project_id: job.project, round: job.round });
      setSheetJob(null);
      openCheck(job);
    } catch (e: any) {
      setSheetJob(null);
      Alert.alert('รับงานไม่สำเร็จ', errorText(e, 'รับงานไม่สำเร็จ ลองใหม่อีกครั้ง'));
    } finally {
      setBusy(null);
      void load('poll');
    }
  }

  function release(job: Job) {
    if (!user?.id || busy) return;
    Alert.alert('ยกเลิกรับงาน', `หน้างาน ${job.site} รอบ ${job.round} ?`, [
      { text: 'ไม่', style: 'cancel' },
      {
        text: 'ยกเลิกรับงาน',
        style: 'destructive',
        onPress: async () => {
          setBusy(keyOf(job));
          try {
            await apiMobilePost(SJB_API_URL, 'release', { user_id: user.id, project_id: job.project, round: job.round });
          } catch (e: any) {
            Alert.alert('ยกเลิกรับงานไม่สำเร็จ', errorText(e, 'ยกเลิกรับงานไม่สำเร็จ ลองใหม่อีกครั้ง'));
          } finally {
            setBusy(null);
            void load('poll');
          }
        },
      },
    ]);
  }

  const go = (job: Job) => (job.taker || isDone(job) || isPlan(job) ? openCheck(job) : accept(job));

  // ออกบิลแล้ว (on) / ยกเลิกออกบิล (off · เฉพาะคนที่กด เซิร์ฟเวอร์กันซ้ำ) แล้วโหลดรายการใหม่ การ์ดย้ายแท็บเอง
  function bill(job: Job, on: boolean) {
    if (!user?.id || busy) return;
    const name = `หน้างาน ${job.site} รอบ ${job.round}`;
    Alert.alert(on ? 'ออกบิลแล้ว' : 'ยกเลิกออกบิล', on ? `ยืนยันออกบิลแล้ว ${name} ?` : `ยกเลิกออกบิล ${name} ? (กลับไปสถานะจบงาน)`, [
      { text: 'ไม่', style: 'cancel' },
      {
        text: on ? 'ออกบิลแล้ว' : 'ยกเลิกออกบิล',
        style: on ? 'default' : 'destructive',
        onPress: async () => {
          setBusy(keyOf(job));
          try {
            await apiMobilePost(SJB_API_URL, 'bill', { user_id: user.id, project_id: job.project, round: job.round, on: on ? 1 : 0 });
          } catch (e: any) {
            Alert.alert(on ? 'บันทึกออกบิลไม่สำเร็จ' : 'ยกเลิกออกบิลไม่สำเร็จ', errorText(e, 'ลองใหม่อีกครั้ง'));
          } finally {
            setBusy(null);
            void load('poll');
          }
        },
      },
    ]);
  }

  // ตารางเดินรถในแอป (fm_jobs.tsx)
  const openFleet = () => router.push('/fm_jobs' as never);

  // -------------------- หน้างานของรถคันนี้ (การ์ดแพลน) --------------------

  async function openVehicleDay(job: Job, car: Car) {
    if (!user?.id || !car.planId) return;
    const seq = ++vehSeq.current;
    setVehCar({ job, car });
    setVeh({ loading: true, error: '', date: job.planText.slice(0, 10), driver: car.driver, jobs: [] });
    try {
      // all=1: งานที่ยังไม่เสร็จทุกวันของรถคันนี้ + งานของวันส่งนี้ (เว็บ 2 ธ.ค. 69 "แสดงทั้งหมดของงานรถคันนี้")
      const res = await apiMobileGet(SJB_API_URL, 'vehicle_day', { user_id: user.id, job_id: car.planId, all: 1 });
      if (seq !== vehSeq.current) return;
      const jobs: DayJob[] = (Array.isArray(res.jobs) ? res.jobs : []).map((x: any) => ({
        id: num(x?.id),
        day: str(x?.day),
        date: str(x?.date),
        time: str(x?.time),
        site: str(x?.site),
        project: num(x?.project),
        name: str(x?.name),
        customer: str(x?.customer),
        destination: str(x?.destination),
        desc: str(x?.desc),
        status: str(x?.status),
        driver: str(x?.driver),
        isThis: !!x?.this,
        other: !!x?.other,
        notice: mapNotice(x?.notice),
      }));
      setVeh({ loading: false, error: '', date: str(res.date), driver: str(res.driver), jobs });
    } catch (e: any) {
      if (seq === vehSeq.current) setVeh((v) => ({ ...v, loading: false, error: errorText(e, 'โหลดไม่สำเร็จ ลองใหม่อีกครั้ง') }));
    }
  }

  if (vehCar) lastVeh.current = vehCar;

  function renderVehicleDay() {
    const cur = vehCar ?? lastVeh.current;
    const close = () => {
      vehSeq.current++;
      setVehCar(null);
    };
    return (
      <BottomSheet visible={!!vehCar} onClose={close} height={Math.min(winH * 0.82, winH - insets.top - 12)} bottomInset={insets.bottom}>
        {cur && (
          <>
            <View style={s.shHead}>
              <View style={{ flex: 1 }}>
                <Text style={s.shKicker}>หน้างานของรถคันนี้</Text>
                <PlateLine car={cur.car} />
                <Text style={s.vehSub}>
                  วันที่ {veh.date || '-'} · คนขับ {veh.driver || cur.car.driver || 'ยังไม่มอบหมาย'}
                  {!veh.loading && !veh.error ? ` · ${veh.jobs.length} งาน` : ''}
                </Text>
              </View>
              <Press onPress={close} style={s.closeBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel="ปิด">
                <Ionicons name="close" size={20} color={C.soft} />
              </Press>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, gap: 10 }}>
              {veh.loading ? (
                <View style={s.shNote}>
                  <ActivityIndicator color={C.brand} />
                  <Text style={s.shNoteText}>กำลังโหลด...</Text>
                </View>
              ) : veh.error ? (
                <View style={s.shNote}>
                  <Text style={[s.shNoteText, { color: C.bad }]}>{veh.error}</Text>
                  <Press style={s.retryBtn} onPress={() => openVehicleDay(cur.job, cur.car)} accessibilityRole="button">
                    <LinearGradient colors={BRAND_GRAD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 12 }]} />
                    <Text style={s.retryText}>ลองใหม่</Text>
                  </Press>
                </View>
              ) : !veh.jobs.length ? (
                <View style={s.shNote}>
                  <Text style={s.shNoteText}>ไม่มีงานของรถคันนี้ในวันนี้</Text>
                </View>
              ) : (
                veh.jobs.map((x, i) => {
                  // หลายวัน = หัววันคั่น (เว็บแบ่งหัววันเหมือนกัน)
                  const manyDays = veh.jobs.some((y) => y.day !== veh.jobs[0].day);
                  const dayHead = manyDays && (i === 0 || veh.jobs[i - 1].day !== x.day) ? x.date || x.day : '';
                  const st = FM_STATUS[x.status] ?? { text: x.status, color: C.soft, soft: C.track };
                  const closed = x.status === 'completed' || x.status === 'failed';
                  const info: [string, string][] = (
                    [
                      ['ลูกค้า', x.name && x.customer ? x.customer : ''],
                      ['ปลายทาง', x.destination],
                      ['ภารกิจ', x.desc],
                      ['คนขับ', x.driver && x.driver !== veh.driver ? x.driver : ''],
                    ] as [string, string][]
                  ).filter(([, v]) => !!v);
                  return (
                    <View key={x.id} style={{ gap: 8 }}>
                    {!!dayHead && <Text style={s.vehDay}>{dayHead}</Text>}
                    <View style={[s.vehRow, x.isThis && s.vehRowThis, closed && { opacity: 0.6 }]} accessibilityLabel={(x.isThis ? 'งานนี้ ' : '') + (x.time || '') + ' ' + (x.site ? 'หน้างาน ' + x.site : 'ไม่ผูกหน้างาน')}>
                      <Text style={s.vehTime}>{x.time || 'ไม่ระบุ'}</Text>
                      <View style={{ flex: 1, gap: 4 }}>
                        {x.site ? (
                          <Press
                            onPress={() => {
                              close();
                              router.push({ pathname: '/site_item_check', params: { project_id: String(x.project) } } as never);
                            }}
                            accessibilityRole="link"
                            accessibilityLabel={'เปิดหน้าเช็คของส่ง หน้างาน ' + x.site}
                          >
                            <Text style={s.vehSite}>หน้างาน {x.site}</Text>
                          </Press>
                        ) : (
                          <Text style={s.vehNoSite}>ไม่ผูกหน้างาน</Text>
                        )}
                        <Text style={s.vehName}>{x.name || x.customer || '-'}</Text>
                        {info.map(([k, v]) => (
                          <Text key={k} style={s.vehInfo}>
                            <Text style={s.vehInfoKey}>{k} </Text>
                            {v}
                          </Text>
                        ))}
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        <View style={[s.fmPill, { backgroundColor: st.soft }]}>
                          <Text style={[s.fmPillText, { color: st.color }]}>{st.text}</Text>
                        </View>
                        {/* รถคันเดียวหลายหน้างาน: แจ้งจัดแล้วหน้างานไหน · รับที่อื่น = ของไม่ได้ออกจากคลัง ไม่ต้องแจ้งจัด */}
                        {!!x.site && x.other ? (
                          <View style={[s.fmPill, { backgroundColor: C.track }]}>
                            <Text style={[s.fmPillText, { color: C.soft }]}>รับที่อื่น</Text>
                          </View>
                        ) : !!x.site && (x.notice || x.status === 'pending' || x.status === 'in_progress') ? (
                          <NoticeTag notice={x.notice} />
                        ) : null}
                        {!!x.site && !x.other && x.notice && <PctTag p={x.notice.progress} />}
                        {x.isThis && <Text style={s.vehThis}>งานนี้</Text>}
                      </View>
                    </View>
                    </View>
                  );
                })
              )}
            </ScrollView>
          </>
        )}
      </BottomSheet>
    );
  }

  // -------------------- เลือกรอบให้งานขนส่ง (การ์ดแพลน) --------------------

  async function openRoundPick(job: Job) {
    if (!user?.id || !job.planId) return;
    const seq = ++rpSeq.current;
    setRpJob(job);
    setRp({ loading: true, error: '', data: null });
    try {
      const res = await apiMobileGet(SJB_API_URL, 'rounds', { user_id: user.id, job_id: job.planId });
      if (seq === rpSeq.current) setRp({ loading: false, error: '', data: res });
    } catch (e: any) {
      if (seq === rpSeq.current) setRp({ loading: false, error: errorText(e, 'โหลดไม่สำเร็จ ลองใหม่อีกครั้ง'), data: null });
    }
  }

  function moveRound(job: Job, round: number, cars: number) {
    Alert.alert('ย้ายงานขนส่ง?', 'ย้ายงานขนส่งนี้' + (cars > 1 ? ' (รถ ' + cars + ' คัน)' : '') + ' ไปรอบ ' + round, [
      { text: 'ไม่ใช่', style: 'cancel' },
      {
        text: 'ย้าย',
        onPress: async () => {
          if (!user?.id) return;
          setRpBusy(round);
          try {
            await apiMobilePost(SJB_API_URL, 'move_round', { user_id: user.id, job_id: job.planId, round });
            rpSeq.current++;
            setRpJob(null);
            load('refresh');
          } catch (e: any) {
            Alert.alert('เปลี่ยนรอบไม่สำเร็จ', errorText(e, 'ลองใหม่อีกครั้ง'));
            openRoundPick(job);
          } finally {
            setRpBusy(0);
          }
        },
      },
    ]);
  }

  if (rpJob) lastRp.current = rpJob;

  function renderRoundPick() {
    const job = rpJob ?? lastRp.current;
    const close = () => {
      rpSeq.current++;
      setRpJob(null);
    };
    const data = rp.data;
    const list: any[] = data && Array.isArray(data.rounds) ? data.rounds : [];
    return (
      <BottomSheet visible={!!rpJob} onClose={close} height={Math.min(winH * 0.7, winH - insets.top - 12)} bottomInset={insets.bottom}>
        {job && (
          <>
            <View style={s.shHead}>
              <View style={{ flex: 1 }}>
                <Text style={s.shKicker}>เลือกรอบให้งานขนส่งนี้</Text>
                <Text style={s.vehSub}>หน้างาน {job.site} · {job.car.vehicle || job.car.plate || 'ยังไม่ระบุรถ'} · ส่ง {job.planText || '-'}</Text>
              </View>
              <Press onPress={close} style={s.closeBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel="ปิด">
                <Ionicons name="close" size={20} color={C.soft} />
              </Press>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, gap: 10 }}>
              {rp.loading ? (
                <View style={s.shNote}>
                  <ActivityIndicator color={C.brand} />
                  <Text style={s.shNoteText}>กำลังโหลด...</Text>
                </View>
              ) : rp.error ? (
                <View style={s.shNote}>
                  <Text style={[s.shNoteText, { color: C.bad }]}>{rp.error}</Text>
                </View>
              ) : !list.length ? (
                <View style={s.shNote}>
                  <Text style={s.shNoteText}>หน้างานนี้ยังไม่มีรอบที่แจ้งจัดงาน</Text>
                </View>
              ) : (
                list.map((r) => {
                  const round = num(r.round);
                  const current = round === num(data.current);
                  const why = current ? '' : r.locked ? 'คนขับยืนยันใบส่งแล้ว' : num(r.other) ? 'มีงานขนส่ง #' + num(r.other) + ' แล้ว' : r.express ? 'ส่งขนส่ง Express / รับของเอง ไม่ใช้รถ' : '';
                  const sent = !!r.locked || !!r.done || r.status === 'done' || r.status === 'billed';
                  const stateText = sent ? 'ส่งไปแล้ว' : LINKED_TEXT[str(r.status)] ?? STATUS[str(r.status) as Status]?.label ?? '';
                  const off = current || !!why || !data.can_move || rpBusy > 0;
                  return (
                    <Press
                      key={round}
                      onPress={() => moveRound(job, round, num(data.cars))}
                      disabled={off}
                      style={[s.vehRow, current && s.vehRowThis, !current && !!why && { opacity: 0.55 }]}
                      accessibilityRole="button"
                      accessibilityLabel={'รอบ ' + round + (current ? ' เชื่อมอยู่' : why ? ' ' + why : '')}
                    >
                      <View style={{ flex: 1, gap: 4 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <Text style={s.vehSite}>รอบ {round}</Text>
                          {!!stateText && <Text style={[s.vehInfo, sent && { color: C.ok, fontWeight: '700' }]}>{stateText}</Text>}
                          {!sent && <PctTag p={mapPct(r.progress)} />}
                        </View>
                        <Text style={s.vehInfo}>แจ้งจัด {[str(r.by), str(r.at_text)].filter(Boolean).join(' ')}</Text>
                      </View>
                      {current ? (
                        <Text style={s.vehThis}>เชื่อมอยู่</Text>
                      ) : why ? (
                        <Text style={[s.vehInfo, { color: C.bad }]}>{why}</Text>
                      ) : rpBusy === round ? (
                        <ActivityIndicator color={C.brand} />
                      ) : null}
                    </Press>
                  );
                })
              )}
              {!!data && !data.can_move && <Text style={[s.vehInfo, { textAlign: 'center' }]}>ไม่มีสิทธิ์เปลี่ยนรอบของงานขนส่ง</Text>}
            </ScrollView>
          </>
        )}
      </BottomSheet>
    );
  }

  // -------------------- ใบงาน --------------------

  async function openSheet(job: Job) {
    if (!user?.id) return;
    const seq = ++sheetSeq.current;
    setSheetJob(job);
    setSheet({ loading: true, error: '', blocks: [] });
    try {
      const res = await apiMobileGet(SJB_API_URL, 'sheet', { user_id: user.id, project_id: job.project });
      if (seq !== sheetSeq.current) return;
      const blocks: SheetBlock[] = (Array.isArray(res.blocks) ? res.blocks : []).map((b: any) => ({
        ...mapSheetItem(b),
        sec: str(b?.sec),
        subs: (Array.isArray(b?.subs) ? b.subs : []).map(mapSheetItem),
      }));
      setSheet({ loading: false, error: '', blocks });
    } catch (e: any) {
      if (seq === sheetSeq.current) setSheet({ loading: false, error: errorText(e, 'โหลดใบงานไม่สำเร็จ ลองใหม่อีกครั้ง'), blocks: [] });
    }
  }

  // งานในป๊อปอัปใบงานใช้ข้อมูลล่าสุดจากรายการ (มีคนรับระหว่างเปิดอยู่ ปุ่มเปลี่ยนเป็นเปิดงาน)
  const sheetCurrent = sheetJob ? items.find((j) => keyOf(j) === keyOf(sheetJob)) ?? sheetJob : null;
  // ตอนกำลังเลื่อนปิด sheetJob เป็น null แล้ว — ใช้งานล่าสุดค้างไว้ให้เนื้อหาไม่หายกลางทาง
  if (sheetCurrent) lastSheetJob.current = sheetCurrent;

  function renderSheet() {
    const job = sheetCurrent ?? lastSheetJob.current;
    const close = () => {
      sheetSeq.current++;
      setSheetJob(null);
    };
    // แพลนจัดส่งไม่มีรอบ: ค้างทั้งหมดของหน้างาน ไม่หักกล่องจัดรอบไหน (รอบ -1 ไม่ตรงกับรอบใด · รอบ 0 = ไม่มีติ๊กจัดครบ จะซ่อนทุกรายการ)
    const result = job && !sheet.loading && !sheet.error ? sheetLines(sheet.blocks, isPlan(job) ? -1 : job.round) : null;
    const allPacked = !!result && !result.count && sheet.blocks.length > 0;
    let rowIndex = 0;
    return (
      <BottomSheet visible={!!sheetJob} onClose={close} height={Math.min(winH * 0.88, winH - insets.top - 12)} bottomInset={insets.bottom}>
        {job && (
          <>
            <View style={s.shHead}>
              {isPlan(job) ? <PlanBadge job={job} size={46} /> : <RoundBadge round={job.round} size={46} />}
              <View style={{ flex: 1 }}>
                <Text style={s.shKicker}>
                  ใบงาน · หน้างาน {job.site}
                  {isPlan(job) ? ` (แพลนจัดส่ง ${job.planText})` : ''}
                </Text>
                <Text style={s.shTitle} numberOfLines={2}>
                  {job.customer || job.name || '-'}
                </Text>
                {!!job.customer && !!job.name && <Text style={s.shKicker} numberOfLines={2}>{job.name}</Text>}
              </View>
              <Press onPress={close} style={s.closeBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel="ปิด">
                <Ionicons name="close" size={20} color={C.soft} />
              </Press>
            </View>

            <View style={s.shMeta}>
              {!!result?.count && (
                <Animated.View entering={FadeIn.duration(240)} style={s.shCount}>
                  <LinearGradient colors={STATUS.packing.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.shCountIcon}>
                    <Ionicons name="cube" size={11} color="#fff" />
                  </LinearGradient>
                  <Text style={s.shCountText}>ค้างจัด {result.count} รายการ</Text>
                </Animated.View>
              )}
              <View style={s.basis}>
                <Ionicons name="information-circle-outline" size={15} color={C.muted} />
                <Text style={s.basisText}>
                  ค้าง = จำนวนที่ต้องส่ง (ติ๊ก 80% ใช้ยอด 80%) หักที่ขึ้นรถแล้วและที่บันทึกจัดในรอบนี้แล้ว · ไม่แสดงที่จัดครบแล้ว
                </Text>
              </View>
            </View>

            <View style={s.tHead}>
              <Text style={[s.th, s.colNo]}>#</Text>
              <Text style={[s.th, s.colName]}>รายการ</Text>
              <Text style={[s.th, s.colQty]}>ค้าง</Text>
              <Text style={[s.th, s.colUnit]}>หน่วย</Text>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 8 }}>
              {sheet.loading ? (
                <View style={s.shNote}>
                  <ActivityIndicator color={C.brand} />
                  <Text style={s.shNoteText}>กำลังโหลดใบงาน...</Text>
                </View>
              ) : sheet.error ? (
                <View style={s.shNote}>
                  <LinearGradient colors={STATUS.open.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.shNoteIcon}>
                    <Ionicons name="cloud-offline" size={24} color="#fff" />
                  </LinearGradient>
                  <Text style={[s.shNoteText, { color: C.bad }]}>{sheet.error}</Text>
                  <Press style={s.retryBtn} onPress={() => openSheet(job)} accessibilityRole="button">
                    <LinearGradient colors={BRAND_GRAD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 12 }]} />
                    <Ionicons name="refresh" size={15} color="#fff" />
                    <Text style={s.retryText}>ลองใหม่</Text>
                  </Press>
                </View>
              ) : !result?.count ? (
                <Animated.View entering={FadeInDown.duration(320)} style={s.shNote}>
                  <LinearGradient colors={STATUS.taken.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.shNoteIcon}>
                    <Ionicons name={allPacked ? 'checkmark-done' : 'file-tray-outline'} size={24} color="#fff" />
                  </LinearGradient>
                  <Text style={s.shNoteText}>{allPacked ? 'จัดครบทุกรายการแล้ว รอขึ้นรถ' : 'ไม่มีรายการค้าง'}</Text>
                </Animated.View>
              ) : (
                result.lines.map((line) => {
                  const d = Math.min(rowIndex++, 14) * 24;
                  return line.kind === 'sec' ? (
                    <Animated.View key={line.key} entering={FadeIn.delay(d).duration(260)} style={s.tSec}>
                      <View style={s.tSecPill}>
                        <Text style={s.tSecText}>{line.label}</Text>
                      </View>
                    </Animated.View>
                  ) : (
                    <Animated.View key={line.key} entering={FadeInDown.delay(d).duration(300)} style={[s.tr, line.sub && s.trSub]}>
                      <Text style={[s.td, s.colNo, s.tdNo]}>{line.no}</Text>
                      <View style={s.colName}>
                        <Text style={s.td}>
                          {line.sub && <Text style={s.subMark}>↳ </Text>}
                          {line.name || '-'}
                        </Text>
                        {!!line.parent && <Text style={s.subParent}>ย่อยของ {line.parent}</Text>}
                      </View>
                      <Text style={[s.td, s.colQty, s.tdQty]}>{fmt(line.left)}</Text>
                      <Text style={[s.td, s.colUnit, s.tdUnit]}>{line.unit || '-'}</Text>
                    </Animated.View>
                  );
                })
              )}
            </ScrollView>

            <View style={s.shFoot}>
              <Press style={[s.btn, s.btnGhost]} onPress={close} accessibilityRole="button">
                <Text style={[s.btnText, { color: C.text }]}>ปิด</Text>
              </Press>
              <GoButton job={job} busy={busy} onPress={() => go(job)} />
            </View>
          </>
        )}
      </BottomSheet>
    );
  }

  // -------------------- เลือกการเรียง --------------------

  function renderSortSheet() {
    return (
      <BottomSheet visible={sortOpen} onClose={() => setSortOpen(false)} bottomInset={insets.bottom}>
        <Text style={s.sortTitle}>เรียงลำดับ</Text>
        <View style={s.sortList}>
          {SORTS.map((o) => {
            const active = o.key === sort;
            return (
              <Press
                key={o.key}
                style={[s.sortOpt, active && s.sortOptOn]}
               
                onPress={() => {
                  setSort(o.key);
                  setSortOpen(false);
                }}
                accessibilityRole="radio"
                aria-checked={active}
              >
                <View style={s.sortIcon}>
                  {active && <LinearGradient colors={BRAND_GRAD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 13 }]} />}
                  <Ionicons name={o.icon} size={18} color={active ? '#fff' : C.soft} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.sortLabel, active && { color: C.brand }]}>{o.label}</Text>
                  <Text style={s.sortHint}>{o.hint}</Text>
                </View>
                {active && <Ionicons name="checkmark-circle" size={22} color={C.brand} />}
              </Press>
            );
          })}
        </View>
      </BottomSheet>
    );
  }

  // -------------------- main --------------------

  const now = Date.now() + clockOffset;
  const tone = toneOf(status);
  const sortLabel = SORTS.find((o) => o.key === sort)?.label ?? '';
  const clearFilters = () => {
    setPlanPick('all');
    setStatus('all');
    setRound(0);
    setSearch('');
  };

  function renderEmpty() {
    // แท็บแพลนจัดส่ง/จบงาน/ออกบิลแล้วว่างเฉย ๆ (ไม่ได้ค้น/กรองรอบ) บอกว่าไม่มีรายการ ไม่ใช่ "ไม่พบที่ค้นหา"
    if ((status === 'plan' || status === 'done' || status === 'billed') && !view.q && round === 0) {
      const [title, text]: [string, string] =
        status === 'plan'
          ? planPick === 'on'
            ? ['ไม่มีแพลนที่แจ้งจัดแล้ว', 'แจ้งจัดงานที่หน้าเช็คของส่งแล้ว แพลนของหน้างานนั้นจะขึ้นที่นี่']
            : planPick === 'off'
              ? ['แพลนแจ้งจัดครบแล้ว', 'ไม่มีแพลนจัดส่งที่ยังไม่แจ้งจัดงาน']
              : ['ไม่มีแพลนจัดส่ง', 'เพิ่มงานในตารางเดินรถ (กรอกเลขหน้างาน รับที่คลัง) แล้วจะขึ้นที่นี่ จนกว่างานเดินรถนั้นเสร็จ']
          : status === 'done'
            ? ['ไม่มีงานรอออกบิล', 'ยืนยันจบรอบที่หน้าเช็คของส่งแล้วจะขึ้นที่นี่ ให้กดออกบิลแล้ว']
            : ['ยังไม่มีรายการออกบิลแล้ว', `กดปุ่มออกบิลแล้วที่การ์ดในแท็บจบงาน แสดงที่นี่ ${doneDays} วัน`];
      const t = toneOf(status);
      return <EmptyState icon={t.icon} grad={t.grad} tint={t.soft} title={title} text={text} />;
    }
    // ไม่มีงานที่ยังทำอยู่เลย (มีแต่จบงาน/แพลน) ในแท็บสถานะงาน = ไม่มีงานรอจัด
    if (!items.length || (!view.active && status !== 'all' && status !== 'short' && !view.q && round === 0))
      return <EmptyState icon="checkmark-done" grad={STATUS.taken.grad} tint={C.okSoft} title="ไม่มีงานรอจัด" text="แจ้งจัดงานที่หน้าเช็คของส่งแล้วจะขึ้นที่นี่" />;
    if (status === 'open' && !view.q && round === 0)
      return (
        <EmptyState
          icon="people"
          grad={BRAND_GRAD}
          tint={C.brandSoft}
          title="ทุกงานมีคนรับแล้ว"
          text={'กดแท็บ "ทั้งหมด" หรือ "รับแล้ว" เพื่อดูงานที่มีคนรับไปแล้ว'}
          action={{ label: 'ดูงานทั้งหมด', icon: 'layers-outline', onPress: () => setStatus('all') }}
        />
      );
    return (
      <EmptyState
        icon="search"
        grad={['#A9B3C6', '#6B778E']}
        tint={C.track}
        title="ไม่พบรายการที่ค้นหา"
        text="ลองเปลี่ยนสถานะ รอบ หรือคำค้นหา"
        action={{ label: 'ล้างตัวกรอง', icon: 'close-circle-outline', onPress: clearFilters }}
      />
    );
  }

  return (
    <SafeAreaView style={s.safe} edges={['left', 'right']}>
      <LinearGradient colors={BG_GRAD} locations={[0, 0.4, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />

      {/* แผงตัวกรองด้านบน (ค้นหา + เรียง / สถานะ 6 ช่อง / รอบ) — ทุกแถวพอดีความกว้างจอ */}
      <View style={s.panel}>
        <View style={s.searchRow}>
          {/* collapsable={false}: กรอบเปลี่ยนเงาตอนโฟกัส ต้องไม่ให้ Fabric ย้าย TextInput (คีย์บอร์ดเด้งแล้วหุบ) */}
          <View collapsable={false} style={[s.search, searchFocus && s.searchOn]}>
            <Ionicons name="search" size={17} color={searchFocus ? C.brand : C.muted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              onFocus={() => setSearchFocus(true)}
              onBlur={() => setSearchFocus(false)}
              placeholder="ค้นหาเลขหน้างาน ชื่อโครงการ ลูกค้า"
              placeholderTextColor={C.muted}
              style={s.searchInput}
              autoCorrect={false}
              returnKeyType="search"
            />
            {!!search && (
              <Press onPress={() => setSearch('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="ล้างคำค้นหา">
                <Ionicons name="close-circle" size={18} color={C.faint} />
              </Press>
            )}
          </View>
          <Press style={s.sortBtn} onPress={() => setSortOpen(true)} accessibilityRole="button" accessibilityLabel={`เรียงลำดับ: ${sortLabel}`}>
            <Ionicons name="swap-vertical" size={19} color={sort === 'at' ? C.text : C.brand} />
            {sort !== 'at' && <View style={s.sortDot} />}
          </Press>
        </View>

        <StatusRail value={status} counts={view.counts} onChange={setStatus} />
        <ExtraTabs value={status} counts={view.counts} showShort={anyShort} onChange={setStatus} />
        <RoundSwitch rounds={rounds} value={round} onChange={setRound} />
      </View>

      {loading ? (
        <ScrollView contentContainerStyle={{ paddingBottom: 24 + insets.bottom }} scrollEnabled={false}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={s.cardWrap}>
              <SkeletonCard delay={i * 140} />
            </View>
          ))}
        </ScrollView>
      ) : loadError ? (
        <View style={s.center}>
          <EmptyState
            icon="cloud-offline"
            grad={STATUS.open.grad}
            tint={C.badSoft}
            title="โหลดข้อมูลไม่สำเร็จ"
            text={loadError}
            action={{ label: 'ลองใหม่', icon: 'refresh', onPress: () => load('first') }}
          />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingBottom: 28 + insets.bottom }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load('refresh')} tintColor={C.brand} colors={[C.brand]} />}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {/* สรุป: สถานะที่ดูอยู่ + จำนวน · ป้ายอัปเดตสด */}
          <View style={s.summary}>
            <View style={{ flex: 1 }}>
              <View style={s.summaryTop}>
                <LinearGradient colors={tone.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.summaryDot} />
                <Text style={s.summaryTitle} numberOfLines={1}>
                  {tone.label}
                </Text>
                <Text style={[s.summaryNum, { color: tone.color }]}>
                  {view.shown.length} {status === 'plan' ? 'งาน' : 'รอบ'}
                </Text>
              </View>
              <Text style={s.summarySub} numberOfLines={2}>
                {view.active ? `ค้าง ${view.active} รอบ · ${view.sites} หน้างาน` : 'ไม่มีงานค้าง'}
                {view.planCount ? ` · แพลน ${view.planCount}` : ''}
                {view.doneCount ? ` · รอออกบิล ${view.doneCount}` : ''}
                {view.billedCount ? ` · ออกบิลแล้ว ${view.billedCount}` : ''} · {sortLabel}
              </Text>
            </View>
            <LivePill live={live} running={onScreen} onPress={() => load('refresh')} />
          </View>

          {status === 'plan' && <PlanBar pick={planPick} counts={view.planCounts} waiting={view.waiting} onPick={setPlanPick} onOpen={openCheck} />}

          {view.shown.length === 0
            ? renderEmpty()
            : view.rows.map((row, i) => (
                <Animated.View
                  key={row.key}
                  style={row.kind === 'day' ? s.dayWrap : s.cardWrap}
                  entering={FadeInDown.delay(Math.min(i, 6) * 50).duration(ENTER.duration).easing(ENTER.easing)}
                  exiting={FadeOut.duration(160)}
                  layout={LinearTransition.duration(260).easing(Easing.out(Easing.cubic))}
                >
                  {row.kind === 'day' ? (
                    <DayBar label={dayLabel(row.label, now)} count={row.count} />
                  ) : isPlan(row.job) ? (
                    <PlanCard
                      job={row.job}
                      items={items}
                      isNew={fresh.has(row.key) || (planParam > 0 && (row.job.planId === planParam || row.job.vehicles.some((c) => c.planId === planParam)))}
                      now={now}
                      timeOnly={view.byDay}
                      onSheet={() => openSheet(row.job)}
                      onGo={() => go(row.job)}
                      onVehicle={(car) => openVehicleDay(row.job, car)}
                      onFleet={openFleet}
                      onPickRound={canMove && row.job.planId ? () => openRoundPick(row.job) : undefined}
                    />
                  ) : (
                    <JobCard
                      job={row.job}
                      isNew={fresh.has(row.key)}
                      now={now}
                      busy={busy}
                      run={onScreen}
                      timeOnly={view.byDay}
                      onSheet={() => openSheet(row.job)}
                      onGo={() => go(row.job)}
                      onRelease={() => release(row.job)}
                      onBill={(on) => bill(row.job, on)}
                    />
                  )}
                </Animated.View>
              ))}
        </ScrollView>
      )}

      {renderSheet()}
      {renderVehicleDay()}
      {renderRoundPick()}
      {renderSortSheet()}
    </SafeAreaView>
  );
}

// -------------------- Styles --------------------

const TABULAR = { fontVariant: ['tabular-nums' as const] };

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, justifyContent: 'center' },

  // แผงตัวกรอง — ขาว มุมล่างโค้ง ลอยเหนือรายการ
  panel: {
    zIndex: 2,
    backgroundColor: C.surface,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
    boxShadow: '0 1px 2px rgba(30,45,90,0.05), 0 12px 28px rgba(30,45,90,0.08)',
  },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: {
    flex: 1,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.surface2,
    borderWidth: 1.5,
    borderColor: C.lineSoft,
    borderRadius: 14,
    paddingHorizontal: 12,
  },
  searchOn: { backgroundColor: C.surface, borderColor: '#7EA4FF', boxShadow: '0 0 0 4px rgba(36,89,234,0.12)' },
  searchInput: { flex: 1, color: C.ink, fontSize: 14, padding: 0 },
  sortBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.surface2,
    borderWidth: 1.5,
    borderColor: C.lineSoft,
  },
  sortDot: { position: 'absolute', top: 9, right: 9, width: 8, height: 8, borderRadius: 4, backgroundColor: '#FF3D7F', borderWidth: 1.5, borderColor: C.surface },

  // แถบสถานะ 6 ช่อง — รางเทาอ่อน + ก้อนขาวลอย
  rail: { flexDirection: 'row', padding: RAIL_PAD, borderRadius: 20, backgroundColor: C.track },
  railPill: {
    position: 'absolute',
    top: RAIL_PAD,
    bottom: RAIL_PAD,
    left: RAIL_PAD,
    borderRadius: 16,
    backgroundColor: C.surface,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 5,
    boxShadow: '0 1px 2px rgba(30,45,90,0.08), 0 6px 16px rgba(30,45,90,0.12)',
  },
  railGlow: { width: 18, height: 3, borderRadius: 2 },
  railTab: { flex: 1, height: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2, paddingBottom: 4, gap: 1 },
  railTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  railDot: { width: 6, height: 6, borderRadius: 3 },
  railNum: { fontSize: 17, fontWeight: '800', lineHeight: 21, ...TABULAR },
  railLbl: { fontSize: 10.5, fontWeight: '700', lineHeight: 14, textAlign: 'center' },

  // สวิตช์รอบ
  seg: { flexDirection: 'row', height: 40, padding: SEG_PAD, borderRadius: 14, backgroundColor: C.track },
  segPill: {
    position: 'absolute',
    top: SEG_PAD,
    bottom: SEG_PAD,
    left: SEG_PAD,
    borderRadius: 11,
    backgroundColor: C.surface,
    boxShadow: '0 1px 2px rgba(30,45,90,0.08), 0 4px 10px rgba(30,45,90,0.10)',
  },
  segItem: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  segDot: { width: 8, height: 8, borderRadius: 4 },
  segText: { fontSize: 12.5, fontWeight: '700' },

  // สรุป + ป้ายอัปเดตสด
  summary: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 16, marginBottom: 2 },
  summaryTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  summaryDot: { width: 10, height: 10, borderRadius: 5 },
  summaryTitle: { flexShrink: 1, fontSize: 15.5, fontWeight: '800', color: C.ink },
  summaryNum: { fontSize: 13, fontWeight: '800', ...TABULAR },
  summarySub: { marginTop: 3, fontSize: 11.5, color: C.muted, fontWeight: '500' },
  live: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderRadius: 50,
    backgroundColor: C.surface,
    paddingLeft: 10,
    paddingRight: 11,
    paddingVertical: 6,
    boxShadow: '0 1px 2px rgba(30,45,90,0.06), 0 4px 10px rgba(30,45,90,0.06)',
  },
  liveOff: { backgroundColor: C.badSoft },
  liveDotBox: { width: 8, height: 8, alignItems: 'center', justifyContent: 'center' },
  liveRing: { position: 'absolute', width: 8, height: 8, borderRadius: 4 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  liveText: { fontSize: 11.5, fontWeight: '800', color: '#0E9F6E' },

  // การ์ด
  cardWrap: { marginHorizontal: 12, marginTop: 12 },
  card: {
    backgroundColor: C.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#EDF0F7',
    padding: 14,
    gap: 12,
    boxShadow: '0 1px 2px rgba(30,45,90,0.04), 0 8px 22px rgba(30,45,90,0.07)',
  },
  cardNew: { borderColor: '#FFC2D4', boxShadow: '0 0 0 3px rgba(255,61,127,0.10), 0 12px 28px rgba(255,61,127,0.16)' },
  cardDone: { opacity: 0.8 },
  head: { flexDirection: 'row', gap: 12 },
  round: { alignItems: 'center', justifyContent: 'center' },
  roundSmall: { fontSize: 9.5, fontWeight: '700', lineHeight: 12, color: 'rgba(255,255,255,0.9)' },
  roundNo: { fontWeight: '900', color: '#FFFFFF', ...TABULAR },
  headMain: { flex: 1, gap: 4, paddingTop: 1 },
  siteLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  site: { flexShrink: 1, fontSize: 13, fontWeight: '800', color: C.brand, letterSpacing: 0.2 },
  siteKicker: { fontWeight: '600', color: C.muted, letterSpacing: 0 },
  name: { color: C.ink, fontSize: 15.5, fontWeight: '700', lineHeight: 22 },
  newBadge: { borderRadius: 50, paddingHorizontal: 9, paddingVertical: 2, boxShadow: '0 3px 8px rgba(255,61,127,0.35)' },
  newBadgeText: { color: '#fff', fontSize: 10.5, fontWeight: '800' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 50, backgroundColor: C.track, paddingHorizontal: 8, paddingVertical: 2 },
  tagText: { fontSize: 10.5, fontWeight: '700', color: C.soft },

  // กล่องสถานะ + หลอด (พื้นกลาง ไม่ทาสี)
  state: { borderRadius: 16, backgroundColor: C.surface2, borderWidth: 1, borderColor: C.lineSoft, paddingHorizontal: 12, paddingVertical: 11, gap: 10 },
  stateTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  stateLabel: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  stateIcon: { width: 22, height: 22, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  stateText: { fontSize: 13.5, fontWeight: '800' },
  stateCount: { fontSize: 12, fontWeight: '600', color: C.muted, ...TABULAR },
  stateNum: { fontSize: 15, fontWeight: '900', color: C.ink },
  stateOf: { fontSize: 12.5, fontWeight: '700', color: C.soft },
  stateEmpty: { fontSize: 12, fontWeight: '600', color: C.muted },
  // จบงาน: ใครจบ เมื่อไร (แทนจัดแล้ว x/y) · การ์ดจางลงนิดแยกจากงานที่ยังทำอยู่
  stateDone: { flexShrink: 1, textAlign: 'right', fontSize: 12, fontWeight: '700', color: C.soft },
  trackRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  track: { flex: 1, height: 10, borderRadius: 5, backgroundColor: '#E6EAF2', overflow: 'hidden' },
  trackFill: { height: '100%', borderRadius: 5, overflow: 'hidden' },
  trackShine: { position: 'absolute', top: 0, bottom: 0, left: 0, width: 48 },
  pct: { minWidth: 38, textAlign: 'right', fontSize: 13, fontWeight: '900', ...TABULAR },

  who: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  company: { maxWidth: '100%', borderRadius: 7, paddingHorizontal: 8, paddingVertical: 3 },
  companyMark: { fontSize: 11, fontWeight: '900', letterSpacing: 0.3 },
  customer: { flexShrink: 1, fontSize: 12.5, color: C.soft, lineHeight: 18 },

  infoBox: { gap: 7, paddingTop: 2 },
  info: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  infoIcon: { width: 22, height: 19, alignItems: 'center', justifyContent: 'center' },
  infoLabel: { width: 62, fontSize: 12, color: C.muted, fontWeight: '600', lineHeight: 19 },
  infoValue: { flex: 1, fontSize: 12.5, color: C.text, fontWeight: '600', lineHeight: 19 },
  infoSub: { fontSize: 11.5, color: C.muted, fontWeight: '500' },
  age: { borderRadius: 50, backgroundColor: C.track, paddingHorizontal: 8, paddingVertical: 2 },
  ageText: { fontSize: 10.5, fontWeight: '700', color: C.soft },

  taker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.lineSoft,
    backgroundColor: C.surface2,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  avatar: { alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF' },
  avatarText: { color: '#fff', fontWeight: '800' },
  takerKicker: { fontSize: 10.5, fontWeight: '800', color: C.muted, letterSpacing: 0.2 },
  takerName: { fontSize: 13, fontWeight: '700', color: C.ink, marginTop: 1 },
  takerAt: { fontSize: 11.5, fontWeight: '500', color: C.muted },
  release: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#FFC9D5',
    backgroundColor: C.surface,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  releaseText: { fontSize: 12, fontWeight: '800', color: C.bad },

  actions: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 14, borderWidth: 1.5, paddingHorizontal: 14 },
  btnPrimary: { borderWidth: 0, boxShadow: '0 8px 18px rgba(36,89,234,0.30)' },
  btnOutline: { backgroundColor: C.surface, borderColor: C.brandLine },
  btnSoft: { backgroundColor: C.brandSoft, borderColor: C.brandSoft },
  btnGhost: { backgroundColor: C.track, borderColor: C.track },
  btnDim: { opacity: 0.55 },
  btnText: { fontSize: 14, fontWeight: '800' },
  btnFull: { flex: 0, alignSelf: 'stretch' },
  unbill: { alignSelf: 'flex-end', marginTop: -4 },

  // แถวรอง: แพลนจัดส่ง / ออกบิลแล้ว / ของขาด
  extraRow: { flexDirection: 'row', gap: 6 },
  extraTab: {
    flex: 1,
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: C.track,
    backgroundColor: C.track,
    paddingHorizontal: 6,
  },
  extraText: { flexShrink: 1, fontSize: 11.5, fontWeight: '700', color: C.soft },
  extraNum: { fontSize: 13, fontWeight: '900', ...TABULAR },

  // แถบคั่นวันที่
  dayWrap: { marginHorizontal: 16, marginTop: 18, marginBottom: -2 },
  dayBar: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dayLine: { flex: 1, height: 1, backgroundColor: C.line },
  dayPill: { flexDirection: 'row', alignItems: 'baseline', gap: 6, borderRadius: 50, backgroundColor: C.surface, paddingHorizontal: 12, paddingVertical: 4, borderWidth: 1, borderColor: C.line },
  dayText: { fontSize: 12.5, fontWeight: '800', color: C.ink },
  dayCount: { fontSize: 11, fontWeight: '600', color: C.muted },

  // ของขาด (กล่องแดงในการ์ด)
  shorts: { borderRadius: 14, borderWidth: 1, borderColor: '#FBC4CF', backgroundColor: C.badSoft, paddingHorizontal: 12, paddingVertical: 10, gap: 6 },
  shortsHead: { fontSize: 12.5, fontWeight: '800', color: C.bad },
  shortsRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  shortsName: { flex: 1, fontSize: 12.5, color: C.text, fontWeight: '600' },
  shortsNum: { fontSize: 12, color: C.bad, fontWeight: '700', ...TABULAR },
  shortsMore: { fontSize: 11.5, color: C.soft, fontWeight: '600' },

  // การ์ดแพลนจัดส่ง
  plate: { fontSize: 17, fontWeight: '900', color: C.ink, letterSpacing: 0.2 },
  plateNo: { fontSize: 12, fontWeight: '700', color: C.soft, letterSpacing: 0 },
  crew: { fontSize: 12, color: C.soft, fontWeight: '600', marginTop: 2 },
  planSide: { alignItems: 'flex-end', gap: 6 },
  fmPill: { borderRadius: 50, paddingHorizontal: 9, paddingVertical: 3 },
  fmPillText: { fontSize: 11, fontWeight: '800' },
  carRow: { borderRadius: 14, borderWidth: 1, borderColor: C.lineSoft, backgroundColor: C.surface2, padding: 10, gap: 2 },
  carTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  carNo: { fontSize: 11, fontWeight: '800', color: STATUS.plan.color, backgroundColor: STATUS.plan.soft, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
  carBottom: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  carDay: { borderRadius: 10, borderWidth: 1, borderColor: '#A7E8DF', backgroundColor: C.surface, paddingHorizontal: 10, paddingVertical: 6 },
  carDayText: { fontSize: 12, fontWeight: '800', color: STATUS.plan.color },
  pInfo: { borderTopWidth: 1, borderTopColor: C.lineSoft, paddingTop: 10, gap: 7 },
  pRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  pKey: { width: 58, fontSize: 12, color: C.muted, fontWeight: '600', lineHeight: 19 },
  pVal: { flex: 1 },
  pText: { fontSize: 12.5, color: C.text, fontWeight: '600', lineHeight: 19 },
  pSite: { color: C.brand, fontWeight: '800' },
  pTag: { color: C.soft, fontSize: 11, fontWeight: '700' },
  pWho: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },

  pSub: { fontSize: 11.5, color: C.muted, fontWeight: '600', lineHeight: 17 },
  // % จัด / % ขึ้น + แถบของแท็บแพลน
  pctRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pctOne: { fontSize: 12, color: C.muted, fontWeight: '600', ...TABULAR },
  pctNum: { color: C.text, fontWeight: '800' },
  planBar: { marginHorizontal: 12, marginTop: 12, gap: 10 },
  notified: { borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, padding: 12, gap: 8 },
  notifiedHead: { fontSize: 13, fontWeight: '800', color: C.ink },
  notifiedItem: { borderRadius: 12, borderWidth: 1, borderColor: C.lineSoft, backgroundColor: C.surface2, paddingHorizontal: 10, paddingVertical: 8, gap: 2 },
  notifiedTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  notifiedName: { fontSize: 12.5, color: C.text, fontWeight: '600' },
  notifiedMore: { alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 12 },

  // ป๊อปอัปหน้างานของรถคันนี้
  vehSub: { marginTop: 3, fontSize: 12, color: C.soft, fontWeight: '600' },
  vehDay: { fontSize: 12.5, fontWeight: '800', color: C.soft, marginTop: 4 },
  pickWrap: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  vehRow: { flexDirection: 'row', gap: 10, borderRadius: 14, borderWidth: 1, borderColor: C.lineSoft, backgroundColor: C.surface, padding: 10 },
  vehRowThis: { borderColor: STATUS.plan.color, backgroundColor: STATUS.plan.soft },
  vehTime: { width: 44, fontSize: 13, fontWeight: '900', color: C.ink, ...TABULAR },
  vehSite: { fontSize: 12.5, fontWeight: '800', color: C.brand, textDecorationLine: 'underline' },
  vehNoSite: { fontSize: 12, fontWeight: '700', color: C.muted },
  vehName: { fontSize: 13, fontWeight: '700', color: C.ink },
  vehInfo: { fontSize: 12, color: C.text },
  vehInfoKey: { color: C.muted, fontWeight: '600' },
  vehThis: { fontSize: 11, fontWeight: '800', color: STATUS.plan.color },

  // โครงการ์ดระหว่างโหลด
  skCard: { overflow: 'hidden' },
  sk: { backgroundColor: C.track, borderRadius: 6 },
  sheen: { position: 'absolute', top: 0, bottom: 0, left: 0, width: 220 },

  // หน้าว่าง
  empty: { alignItems: 'center', paddingTop: 44, paddingBottom: 32, paddingHorizontal: 32, gap: 8 },
  emptyHalo: { width: 96, height: 96, borderRadius: 34, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  emptyIcon: { width: 64, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 16.5, fontWeight: '800', color: C.ink },
  emptyText: { fontSize: 13, color: C.muted, textAlign: 'center', lineHeight: 20 },
  emptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    borderRadius: 50,
    backgroundColor: C.surface,
    paddingHorizontal: 16,
    paddingVertical: 10,
    boxShadow: '0 1px 2px rgba(30,45,90,0.06), 0 6px 14px rgba(30,45,90,0.08)',
  },
  emptyBtnText: { fontSize: 13, fontWeight: '800', color: C.brand },
  retryBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10 },
  retryText: { color: '#fff', fontSize: 13, fontWeight: '800' },

  // bottom sheet
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(8,14,30,0.55)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: -SHEET_EXTRA,
    backgroundColor: C.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    boxShadow: '0 -10px 30px rgba(8,14,30,0.18)',
  },
  grip: { alignSelf: 'center', width: 42, height: 5, borderRadius: 3, backgroundColor: '#D5DBE5', marginTop: 9, marginBottom: 4 },

  // ใบงาน
  shHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8 },
  shKicker: { fontSize: 11.5, fontWeight: '700', color: C.muted },
  shTitle: { fontSize: 16, fontWeight: '800', color: C.ink, lineHeight: 22, marginTop: 1 },
  closeBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: C.track, alignItems: 'center', justifyContent: 'center' },
  shMeta: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, gap: 8 },
  shCount: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 50, backgroundColor: C.warnSoft, paddingLeft: 4, paddingRight: 11, paddingVertical: 4 },
  shCountIcon: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  shCountText: { fontSize: 12, fontWeight: '800', color: C.warn },
  basis: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, borderRadius: 12, backgroundColor: C.surface2, paddingHorizontal: 10, paddingVertical: 8 },
  basisText: { flex: 1, fontSize: 11, color: C.soft, lineHeight: 16 },
  tHead: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.surface2,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: C.lineSoft,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  th: { fontSize: 11, fontWeight: '800', color: C.muted, letterSpacing: 0.3 },
  tSec: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
  tSecPill: { alignSelf: 'flex-start', borderRadius: 50, backgroundColor: C.warnSoft, paddingHorizontal: 10, paddingVertical: 3 },
  tSecText: { fontSize: 11.5, fontWeight: '800', color: C.warn },
  tr: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 16, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
  trSub: { backgroundColor: '#FAFBFE' },
  td: { fontSize: 13.5, color: C.ink, lineHeight: 20 },
  tdNo: { color: C.faint, fontWeight: '700', ...TABULAR },
  tdQty: { fontSize: 14.5, fontWeight: '900', textAlign: 'right', color: C.brand, ...TABULAR },
  tdUnit: { color: C.soft, textAlign: 'center', fontSize: 12.5 },
  colNo: { width: 30 },
  colName: { flex: 1, paddingRight: 8 },
  colQty: { width: 66, textAlign: 'right' },
  colUnit: { width: 56, textAlign: 'center' },
  subMark: { color: C.faint },
  subParent: { fontSize: 11, color: C.muted, marginTop: 2 },
  shNote: { alignItems: 'center', gap: 12, paddingVertical: 44, paddingHorizontal: 24 },
  shNoteIcon: { width: 60, height: 60, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  shNoteText: { fontSize: 13.5, color: C.soft, textAlign: 'center', lineHeight: 20, fontWeight: '600' },
  shFoot: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.lineSoft },

  // เรียงลำดับ
  sortTitle: { fontSize: 17, fontWeight: '800', color: C.ink, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 6 },
  sortList: { paddingHorizontal: 12, gap: 4 },
  sortOpt: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 11 },
  sortOptOn: { backgroundColor: C.brandSoft },
  sortIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: C.track, alignItems: 'center', justifyContent: 'center' },
  sortLabel: { fontSize: 14.5, fontWeight: '700', color: C.ink },
  sortHint: { fontSize: 12, color: C.muted, marginTop: 2 },
});
