// ═══════════════════════════════════════════════════════════════
//  ระบบงานขาย (งานวันนี้ / จัดการแผนงาน / เบิกค่าใช้จ่าย) — ชิ้นส่วนอยู่ใน components/sales/
//  เปิดจากแจ้งเตือน: /sales?tab=day&date=YYYY-MM-DD หรือ /sales?tab=expense&id=123
//  ข้อตกลงกับเซิร์ฟเวอร์: tjc-api/mobile_api/docs/README_sales.md
// ═══════════════════════════════════════════════════════════════
import { useFonts } from "expo-font";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useDrawerStatus } from "expo-router/drawer";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { useAuth } from "../_layout";
import { SalesAlertProvider, useAsk } from "../../components/sales/alerts";
import { SalesContext, SalesCtx, SalesTab } from "../../components/sales/ctx";
import { DayTab } from "../../components/sales/DayTab";
import { ExpenseTab } from "../../components/sales/ExpenseTab";
import { useToday } from "../../components/sales/format";
import { setPageHeight } from "../../components/sales/insets";
import { PlanTab } from "../../components/sales/PlanTab";
import { C, Cta, FONTS, T, Tap } from "../../components/sales/ui";
import { Boot, salesApi, setSalesAuthHandler } from "../../service/salesApi";

const TABS: SalesTab[] = ["day", "plan", "expense"];
const AWAY = { transform: [{ translateX: 5000 }] };
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export default function SalesScreen() {
  const [fonts, fontErr] = useFonts(FONTS);
  // เมนูข้างเก็บจอนี้ไว้หลังออกไปหน้าอื่น ต้องเลิกคุมสีแถบบนด้วย ไม่งั้นหน้าอื่นที่หัวน้ำเงินมองไม่เห็นเวลา
  const [here, setHere] = useState(true);
  const menu = useDrawerStatus(); // หัวเมนูข้างเป็นน้ำเงินเข้ม
  useFocusEffect(useCallback(() => (setHere(true), () => setHere(false)), []));
  return (
    <View style={{ flex: 1, backgroundColor: C.wash }} onLayout={(e) => setPageHeight(e.nativeEvent.layout.height)}>
      {here ? <StatusBar style={menu === "open" ? "light" : "dark"} /> : null}
      {fonts || fontErr ? (
        <SalesAlertProvider>
          <Main />
        </SalesAlertProvider>
      ) : (
        <Wait />
      )}
    </View>
  );
}
const Wait = () => (
  <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
    <ActivityIndicator color={C.blue} size="large" />
  </View>
);

function Main() {
  const { user, signOut } = useAuth();
  const { show } = useAsk();
  const router = useRouter();
  const q = useLocalSearchParams<{ tab?: string; date?: string; id?: string }>();
  const today = useToday();
  const [boot, setBoot] = useState<Boot | null>(null);
  const [err, setErr] = useState("");
  const [denied, setDenied] = useState(false); // ไม่มีสิทธิ์ ลองใหม่ก็ไม่ช่วย
  const [tab, setTab] = useState<SalesTab>("day");
  const [seen, setSeen] = useState<SalesTab[]>([]);
  const [dayD, setDayD] = useState("");
  const [planD, setPlanD] = useState("");
  const [bill, setBill] = useState<number | null>(null);
  const [rev, setRev] = useState(0);
  const [focus, setFocus] = useState(true);

  const bump = useCallback(() => setRev((n) => n + 1), []);
  const go = useCallback((t: SalesTab, date?: string) => {
    setSeen((a) => (a.includes(t) ? a : [...a, t]));
    setTab(t);
    if (date && t === "day") setDayD(date);
    if (date && t === "plan") setPlanD(date);
  }, []);

  // token หมดอายุ หรือเข้าสู่ระบบไว้ก่อนมีหน้านี้ → ให้เข้าสู่ระบบใหม่ 1 ครั้ง
  useEffect(() => {
    setSalesAuthHandler(() => {
      setErr("เข้าสู่ระบบอีกครั้งเพื่อใช้งานต่อ");
      show({ t: "ต้องเข้าสู่ระบบใหม่", p: "เข้าสู่ระบบอีกครั้งเพื่อใช้งานต่อ", n: "ไว้ก่อน", g: "เข้าสู่ระบบ", onG: signOut });
    });
    return () => setSalesAuthHandler(null);
  }, [show, signOut]);

  const load = useCallback(() => {
    setErr("");
    salesApi
      .boot()
      .then(setBoot)
      .catch((e) => (setDenied(e.code === "no_permission"), setErr(e.message)));
  }, []);
  useEffect(() => {
    if (user?.id) load();
  }, [user?.id, load]);
  useFocusEffect(
    useCallback(() => {
      setFocus(true);
      return () => setFocus(false);
    }, []),
  );

  useEffect(() => {
    if (!q.tab && !q.date && !q.id) return;
    const t = TABS.includes(q.tab as SalesTab) ? (q.tab as SalesTab) : "day";
    go(t, q.date && isDate(q.date) ? q.date : undefined);
    if (t === "expense" && Number(q.id)) setBill(Number(q.id));
    router.setParams({ tab: undefined, date: undefined, id: undefined } as any);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.tab, q.date, q.id]);

  const ctx = useMemo<SalesCtx | null>(() => boot && { boot, rev, bump, go }, [boot, rev, bump, go]);
  const opened = useCallback(() => setBill(null), []);
  const home = () => router.replace("/(tabs)/Profile" as any);
  if (!ctx)
    return err ? (
      <View style={{ flex: 1, justifyContent: "center", padding: 24, gap: 16 }}>
        <T s={20} w={600} style={{ textAlign: "center" }}>
          เปิดหน้านี้ไม่ได้
        </T>
        <T c={C.sub} style={{ textAlign: "center" }}>
          {err}
        </T>
        <View style={{ flexDirection: "row" }}>
          {denied ? <Cta t="กลับหน้าหลัก" onPress={home} /> : <Cta t="ลองใหม่" onPress={load} />}
        </View>
        {denied ? null : (
          <Tap onPress={home} label="กลับหน้าหลัก" style={{ alignSelf: "center", padding: 10 }}>
            <T w={500} c={C.blue}>
              กลับหน้าหลัก
            </T>
          </Tap>
        )}
      </View>
    ) : (
      <Wait />
    );
  const pane = (k: SalesTab, el: React.ReactNode) =>
    seen.includes(k) ? (
      <View key={k} style={{ flex: 1, display: tab === k ? "flex" : "none" }}>
        {el}
      </View>
    ) : null;
  return (
    <SalesContext.Provider value={ctx}>
      {/* ห้ามซ่อนด้วย display none: Android จะสร้างแผนที่ใหม่ทุกครั้งที่กลับมา ของเก่าไม่คืนแรม สลับแท็บราว 30 รอบแอปเด้ง · collapsable ต้องเป็น false ด้วยเหตุผลเดียวกัน */}
      <View collapsable={false} style={[StyleSheet.absoluteFill, tab !== "day" && AWAY]} importantForAccessibility={tab === "day" ? "auto" : "no-hide-descendants"} accessibilityElementsHidden={tab !== "day"}>
        <DayTab date={dayD || today} setDate={setDayD} active={focus && tab === "day"} />
      </View>
      {pane("plan", <PlanTab date={planD || today} setDate={setPlanD} active={focus && tab === "plan"} />)}
      {pane("expense", <ExpenseTab active={focus && tab === "expense"} openId={bill} onOpened={opened} />)}
    </SalesContext.Provider>
  );
}
