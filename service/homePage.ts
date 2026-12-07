/**
 * หน้าแรกหลังล็อกอิน / เปิดแอป = หน้าที่ตั้งด้วยปุ่มรูปบ้านในหน้า "จัดแถบเมนูของฉัน" บนเว็บ (ผู้ใช้สั่ง 29 พ.ย. 69 "เชื่อมกับแอปด้วย")
 *   api_mobile.php?action=get_home_page → page = หน้าเว็บที่เว็บจะเปิดให้คนนี้ (กลุ่มเมนู = แถบย่อยแรกที่เข้าได้ · ตรวจสิทธิ์ที่เซิร์ฟเวอร์)
 *   หน้าเว็บ → จอในแอปตาม HOME_SCREENS (ชื่อไฟล์เดียวกับ getDrawerOptions ใน app/(tabs)/_layout.tsx)
 *   ไม่ได้ตั้ง / หน้านั้นยังไม่มีในแอป / เน็ตช้าเกิน 2.5 วิ / เซิร์ฟเวอร์ตัวเก่า = หน้าข่าว (news) แบบเดิม
 * เรียกจาก InitialLayout (app/_layout.tsx) และหน้า login (app/index.tsx) · ผู้ใช้เดียวกันใน 5 วิ = ใช้คำตอบเดียวกัน ไม่ยิงซ้ำ
 */
import axios from "axios";
import { API_BASE } from "../constants/config";

export const DEFAULT_HOME = "/(tabs)/news";

// หน้าเว็บ → ชื่อจอใน app/(tabs) · จอที่ต้องมีพารามิเตอร์ (site_item_check / DriverConfirmItems) ไม่ใส่
const HOME_SCREENS: Record<string, string> = {
  "Profile.php": "Profile",
  "boss dashboard.php": "BossDashboard",
  "boss_task_form.php": "BossCommand",
  "Announcement.php": "news",
  "Report.php": "write_report",
  "Report_Purchase.php": "PurchaseReport",
  "Online_Marketing_Report.php": "OnlinemarketingReport",
  "report_admin.php": "AdminReport",
  "StaffHistory.php": "history",
  "MapDashboard.php": "map_dashboard",
  "CashFlow.php": "CashFlow",
  "CarBooking.php": "CarBooking",
  "CarDashboard.php": "CarDashboard",
  "fm_dashboard.php": "fm_dashboard",
  "fm_jobs.php": "fm_jobs",
  "vehicle_alerts.php": "alert_screen",
  "fm_report_travel.php": "fm_report_travel",
  "driver_tasks.php": "DriverTasks",
  "Immigration_dashboard.php": "Immigration_dashboard",
  "Immigration_Report.php": "Immigration_Report",
  "dashboard_correspondence.php": "correspondence_dashboard",
  "correspondence_book.php": "correspondence_book",
  "project_dashboard.php": "project_dashboard",
  "cost_check.php": "CostCheckScreen",
  "site_job_board.php": "site_job_board",
  "accounting_dashboard.php": "accounting_dashboard",
  "document_dashboard.php": "document_dashboard",
  "lg_dashboard.php": "lg_dashboard",
  "lg_import_dashboard.php": "lg_import_dashboard",
  "guarantee_tracking.php": "guarantee_tracking",
  "lg_cash_dashboard.php": "lg_cash_dashboard",
  "guarantee_tracking_cash.php": "guarantee_tracking_cash",
  "installment_plans.php": "installment_plans",
  "nas_accounting_dashboard.php": "nas_accounting_dashboard",
  "wip_dashboard.php": "wip_dashboard",
};

/** หน้าเว็บ (เช่น "fm_jobs.php", "boss%20dashboard.php?x=1") → เส้นทางในแอป · ไม่มีจอ = DEFAULT_HOME */
export function screenForPage(page: string): string {
  let file = String(page || "").split("?")[0].split("/").pop() || "";
  try {
    file = decodeURIComponent(file);
  } catch {
    // ชื่อแปลก = ใช้ตามที่ได้
  }
  const screen = HOME_SCREENS[file];
  return screen ? `/(tabs)/${screen}` : DEFAULT_HOME;
}

let last: { id: string; at: number; route: Promise<string> } | null = null;

/** เส้นทางหน้าแรกของผู้ใช้ (ไม่ throw · พลาด = DEFAULT_HOME) */
export function homeRoute(userId: string | number | null | undefined): Promise<string> {
  const id = String(userId ?? "");
  if (!id) return Promise.resolve(DEFAULT_HOME);
  if (last && last.id === id && Date.now() - last.at < 5000) return last.route;
  const route = axios
    .get(`${API_BASE}/api_mobile.php`, { params: { action: "get_home_page", user_id: id }, timeout: 2500 })
    .then((res) => (res.data?.status === "success" ? screenForPage(String(res.data.page || "")) : DEFAULT_HOME))
    .catch(() => DEFAULT_HOME);
  last = { id, at: Date.now(), route };
  return route;
}
