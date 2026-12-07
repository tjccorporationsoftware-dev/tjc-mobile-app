import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import {
  AppState,
  BackHandler,
  Keyboard,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  useColorScheme,
  View,
} from "react-native";
import { AppUpdatePrompt, checkAppVersion } from "../service/appVersion";

// ------------------------------------------------------
// ป๊อปอัป "มีเวอร์ชันใหม่" / "ต้องอัปเดตก่อนใช้งาน" — วางไว้ท้าย RootLayout (app/_layout.tsx)
// ------------------------------------------------------
// - เช็คตอนเปิดแอป + ตอนกลับเข้าแอปที่ไม่ได้เช็คมาเกิน CHECK_EVERY_MS (ตรรกะเทียบเลขอยู่ที่ service/appVersion.ts)
// - forceUpdate = false → ปุ่ม "ภายหลัง" + "อัปเดต" · ขึ้นครั้งเดียวต่อการเปิดแอป 1 รอบ (ปิดแอปแล้วเปิดใหม่ถึงเตือนอีก)
// - forceUpdate = true  → ไม่มีปุ่มปิด กดย้อนกลับ Android ก็ไม่ปิด · กดอัปเดตไปแล้วกลับมาก็ยังขึ้นอยู่
//   ระหว่างบังคับจะเช็คใหม่ทุกครั้งที่กลับเข้าแอป — แอดมินปลด forceUpdate แล้วจะเหลือแค่แบบเตือน/หายไปเอง
// - เป็น View ทับทั้งจอ ไม่ใช่ <Modal> / Alert.alert โดยตั้งใจ: iOS ถ้าเปิด Modal/Alert ทับหน้าล็อก PIN/Face ID
//   (AppLock = <Modal>) แล้วหน้าล็อกปิด ป๊อปอัปจะหายตามไปด้วย · แบบ View หน้าล็อกจะบังไว้ ปลดล็อกแล้วป๊อปอัปยังอยู่
// - เช็คไม่ได้ (เน็ตหลุด/เซิร์ฟเวอร์ล่ม/ยังไม่มีไฟล์ PHP) → เงียบ ใช้แอปต่อได้ปกติ

const CHECK_EVERY_MS = 30 * 60 * 1000;

const COLORS = {
  light: {
    backdrop: "rgba(15,23,42,0.55)",
    card: "#ffffff",
    text: "#0f172a",
    sub: "#475569",
    muted: "#94a3b8",
    primary: "#1d4ed8",
    ghostBorder: "#cbd5e1",
    ghostText: "#334155",
    infoBg: "#dbeafe",
    forceBg: "#fee2e2",
    force: "#dc2626",
  },
  dark: {
    backdrop: "rgba(0,0,0,0.7)",
    card: "#1e293b",
    text: "#f1f5f9",
    sub: "#cbd5e1",
    muted: "#64748b",
    primary: "#3b82f6",
    ghostBorder: "#475569",
    ghostText: "#e2e8f0",
    infoBg: "#1e3a8a",
    forceBg: "#7f1d1d",
    force: "#f87171",
  },
};

export function AppVersionCheck() {
  const C = COLORS[useColorScheme() === "dark" ? "dark" : "light"];
  const [prompt, setPrompt] = useState<AppUpdatePrompt | null>(null);
  const [openFailed, setOpenFailed] = useState(false);
  // ตัวจริงของสถานะ — listener ใน useEffect([]) อ่านจาก ref จะได้ไม่ติดค่าเก่า
  const promptRef = useRef<AppUpdatePrompt | null>(null);

  const show = useRef((p: AppUpdatePrompt | null) => {
    promptRef.current = p;
    setOpenFailed(false);
    setPrompt(p);
  }).current;

  useEffect(() => {
    let alive = true;
    let busy = false;
    let lastCheck = 0;
    let softShown = false;

    const run = async () => {
      if (busy) return;
      busy = true;
      lastCheck = Date.now();
      try {
        const next = await checkAppVersion();
        if (!alive) return;
        const cur = promptRef.current;
        if (next?.force) {
          if (!cur?.force) Keyboard.dismiss(); // คีย์บอร์ดค้างจากฟอร์มข้างใต้จะบังป๊อปอัป
          show(next);
        } else if (cur?.force) {
          // แอดมินปลดบังคับแล้ว → เหลือแบบมีปุ่มภายหลัง หรือปิดไปเลยถ้าไม่ต้องอัปเดตแล้ว
          softShown = true;
          show(next);
        } else if (next && !cur && !softShown) {
          softShown = true;
          show(next);
        }
      } catch {
        // เน็ตหลุด / เซิร์ฟเวอร์ล่ม → ไม่รบกวนผู้ใช้ รอบหน้าค่อยเช็คใหม่
      } finally {
        busy = false;
      }
    };

    void run();
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      if (promptRef.current?.force || Date.now() - lastCheck >= CHECK_EVERY_MS) void run();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, [show]);

  // ปุ่มย้อนกลับ Android: แบบเตือน = ปิดป๊อปอัป · แบบบังคับ = กลืนทิ้ง ไม่ให้ไปเลื่อนหน้าข้างใต้
  useEffect(() => {
    if (!prompt) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!promptRef.current?.force) show(null);
      return true;
    });
    return () => sub.remove();
  }, [prompt, show]);

  if (!prompt) return null;
  const { force } = prompt;

  const openDownload = async () => {
    try {
      await Linking.openURL(prompt.url);
      if (!force) show(null);
    } catch {
      setOpenFailed(true);
    }
  };

  return (
    <View style={[styles.backdrop, { backgroundColor: C.backdrop }]} accessibilityViewIsModal>
      <View style={[styles.card, { backgroundColor: C.card }]}>
        <View style={[styles.iconWrap, { backgroundColor: force ? C.forceBg : C.infoBg }]}>
          <Ionicons name={force ? "alert-circle" : "cloud-download"} size={34} color={force ? C.force : C.primary} />
        </View>
        <Text style={[styles.title, { color: C.text }]}>{force ? "ต้องอัปเดตแอปก่อนใช้งาน" : "มีเวอร์ชันใหม่"}</Text>
        <Text style={[styles.body, { color: C.sub }]}>
          {prompt.message ||
            (force
              ? "เวอร์ชันที่ติดตั้งอยู่ใช้งานต่อไม่ได้แล้ว กรุณาอัปเดตเป็นเวอร์ชันล่าสุดก่อนใช้งาน"
              : "มีแอปเวอร์ชันใหม่ให้ติดตั้ง แนะนำให้อัปเดตเพื่อใช้ฟีเจอร์ล่าสุดและรับการแก้ไขปัญหา")}
        </Text>
        <Text style={[styles.meta, { color: C.muted }]}>
          เครื่องนี้ {prompt.installedVersion} (build {prompt.installedBuild}) · ต้องการ build {prompt.minBuild} ขึ้นไป
        </Text>
        {openFailed && (
          <Text style={[styles.error, { color: C.force }]}>เปิดลิงก์ดาวน์โหลดไม่ได้ กรุณาติดต่อฝ่ายไอที</Text>
        )}
        <View style={styles.actions}>
          {!force && (
            <TouchableOpacity
              style={[styles.btn, styles.ghostBtn, { borderColor: C.ghostBorder }]}
              onPress={() => show(null)}
              activeOpacity={0.7}
            >
              <Text style={[styles.btnText, { color: C.ghostText }]}>ภายหลัง</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={[styles.btn, { backgroundColor: C.primary }]} onPress={openDownload} activeOpacity={0.8}>
            <Text style={[styles.btnText, { color: "#ffffff" }]}>{force ? "อัปเดตตอนนี้" : "อัปเดต"}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // ทับทั้งแอป (ต้องเป็นลูกตัวท้ายของ RootLayout) · elevation ให้ Android วาดเหนือ native stack
  backdrop: {
    ...StyleSheet.absoluteFill,
    zIndex: 9999,
    elevation: 9999,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    width: "100%",
    maxWidth: 380,
    borderRadius: 20,
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 20,
    alignItems: "center",
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  iconWrap: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center", marginBottom: 14 },
  title: { fontSize: 19, fontWeight: "800", textAlign: "center" },
  body: { fontSize: 15, lineHeight: 22, textAlign: "center", marginTop: 8 },
  meta: { fontSize: 12, textAlign: "center", marginTop: 12 },
  error: { fontSize: 13, fontWeight: "600", textAlign: "center", marginTop: 10 },
  actions: { flexDirection: "row", gap: 10, marginTop: 20, alignSelf: "stretch" },
  btn: { flex: 1, height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  ghostBtn: { borderWidth: 1 },
  btnText: { fontSize: 16, fontWeight: "700" },
});
