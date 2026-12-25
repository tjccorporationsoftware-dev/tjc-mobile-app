// ป๊อปอัพแจ้งเตือนของจอขาย — ทุกข้อความเตือนใช้หน้าตาเดียวกัน (แบบที่ผู้ใช้อนุมัติ 20 ธ.ค. 69)
//   ปุ่มซ้าย = ไม่ทำ ปุ่มขวา = ทำ · สำเร็จ = ขึ้น 2 วินาทีแล้วหายเอง
import React, { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Image, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { C, Icon, T, Tap, useBack } from "./ui";

export type AlertSpec = {
  t: string;
  p?: string;
  /** [ชื่อ, รายละเอียด, ยอดเงิน] ของสิ่งที่พูดถึง */
  it?: (string | undefined)[];
  im?: string[];
  /** ช่องที่ยังว่าง */
  ls?: string[];
  /** สวิตช์ที่ยังปิดอยู่ในตั้งค่าเครื่อง */
  sw?: string;
  /** ระยะห่างจากหมุด (ข้อความ) → แสดงภาพวงรัศมี */
  far?: string;
  /** รูปหน้าเรา ใช้คู่กับ far */
  av?: string;
  ok?: boolean;
  n?: string;
  nRed?: boolean;
  onN?: () => void;
  g?: string;
  gRed?: boolean;
  onG?: () => void;
};
const Ctx = createContext<(a: AlertSpec | null) => void>(() => {});
export const useSalesAlert = () => useContext(Ctx);

export function SalesAlertProvider({ children }: { children: ReactNode }) {
  const [a, setA] = useState<AlertSpec | null>(null);
  const show = useCallback((x: AlertSpec | null) => setA(x), []);
  return (
    <Ctx.Provider value={show}>
      {children}
      {a ? <AlertBox key={a.t + (a.it?.[0] ?? "")} a={a} close={() => setA((q) => (q === a ? null : q))} /> : null}
    </Ctx.Provider>
  );
}

function AlertBox({ a, close }: { a: AlertSpec; close: () => void }) {
  const v = useRef(new Animated.Value(0)).current;
  const left = () => {
    close();
    a.onN?.();
  };
  const right = () => {
    close();
    a.onG?.();
  };
  // ปุ่มย้อนกลับของเครื่อง = แค่ปิดป๊อปอัพ ไม่เลือกแทนให้ (ปุ่มซ้ายบางอันคือ "ทิ้งแผนนี้" หรือ "เปิดงานใหม่")
  useBack(close);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 320, easing: Easing.bezier(0.22, 1, 0.36, 1), useNativeDriver: true }).start();
    if (!a.ok) return;
    const t = setTimeout(() => closeRef.current(), 2000);
    return () => clearTimeout(t);
  }, [v, a.ok]);
  const im = (a.im ?? []).filter(Boolean).slice(0, 3);
  const it = a.it ?? [];
  return (
    <Animated.View style={[StyleSheet.absoluteFill, s.dim, { opacity: v }]}>
      {/* พื้นมืดแยกชั้น: ใส่สีโปร่งบนกล่องที่มี elevation แล้ว Android วาดเงาเป็นแถบ */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(15,23,42,.5)" }]} />
      {a.ok ? <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="ปิด" /> : null}
      <Animated.View
        accessibilityRole="alert"
        accessibilityViewIsModal
        style={[s.box, { transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] }]}
      >
        {im.length ? (
          <View style={s.im}>
            {im.map((x, i) => (
              <Image key={i} source={{ uri: x }} style={{ flex: 1, backgroundColor: C.ph }} resizeMode="cover" />
            ))}
          </View>
        ) : null}
        {a.far ? <FarPic t={a.far} av={a.av} /> : null}
        <Pressable onPress={a.ok ? close : undefined} style={{ padding: 20, paddingBottom: a.ok ? 20 : 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {a.ok ? <Icon n="check" s={26} c={C.green} w={2.6} /> : null}
            <T s={17} w={600} c={a.ok ? C.green : C.ink} style={{ flexShrink: 1 }}>
              {a.t}
            </T>
          </View>
          {it[0] ? (
            <View style={s.it}>
              <View style={{ flex: 1 }}>
                <T w={600}>{it[0]}</T>
                {it[1] ? (
                  <T s={13} c={C.soft}>
                    {it[1]}
                  </T>
                ) : null}
              </View>
              {it[2] ? <T w={600}>{it[2]}</T> : null}
            </View>
          ) : null}
          {a.ls?.length ? (
            <View style={{ marginTop: 10 }}>
              {a.ls.map((x) => (
                <View key={x} style={s.ls}>
                  <View style={s.dot} />
                  <T style={{ lineHeight: 25 }}>{x}</T>
                </View>
              ))}
            </View>
          ) : null}
          {a.p ? (
            <T c={C.sub} style={{ marginTop: 6 }}>
              {a.p}
            </T>
          ) : null}
          {a.sw ? (
            <View style={s.sw}>
              <T w={600}>{a.sw}</T>
              <View style={s.swT}>
                <View style={s.swK} />
              </View>
            </View>
          ) : null}
        </Pressable>
        {a.ok ? null : (
          <View style={s.bt}>
            {a.n ? (
              <Tap onPress={left} label={a.n} style={[s.b, { backgroundColor: "#EEF2F8" }]}>
                <T w={600} c={a.nRed ? C.red : C.body} numberOfLines={1}>
                  {a.n}
                </T>
              </Tap>
            ) : null}
            <Tap onPress={right} label={a.g ?? "เข้าใจแล้ว"} style={[s.b, { backgroundColor: a.gRed ? C.red : C.blue }]}>
              <T w={600} c="#FFF" numberOfLines={1}>
                {a.g ?? "เข้าใจแล้ว"}
              </T>
            </Tap>
          </View>
        )}
      </Animated.View>
    </Animated.View>
  );
}

/** ภาพบอกว่ายังอยู่นอกวงรัศมีของหมุด (ไม่ใช่แผนที่จริง) */
function FarPic({ t, av }: { t: string; av?: string }) {
  return (
    <View style={{ height: 148, backgroundColor: C.map, alignItems: "center", overflow: "hidden" }}>
      <Svg width={400} height={148} viewBox="-41 0 400 148">
        <Path d="M-41 20c30-14 44 4 62-6s34-10 30 8-40 12-52 30-26 14-40 10zM-41 108c18-8 40-2 46 14s-16 26-46 26z" fill="#CFE2F3" />
        <Path d="M-41 88 70 60 180 96 359 58M30 0l34 148M128 0l-18 148M196 0l26 148M290 0l-20 148M-41 128l150-14 250 26" stroke="#FFF" strokeWidth={4} fill="none" />
        <Path d="M352 0l-34 148" stroke="#FCEBCB" strokeWidth={7} />
        <Circle cx={232} cy={84} r={50} fill={C.blue} fillOpacity={0.12} stroke={C.blue} strokeOpacity={0.5} strokeWidth={1.5} />
        <Path d="M82 84h150" stroke={C.navy} strokeWidth={2.5} strokeLinecap="round" strokeDasharray="2 7" />
        <Circle cx={232} cy={84} r={5} fill={C.navy} />
        <Path d="M232 84v-44" stroke={C.navy} strokeWidth={2.5} strokeLinecap="round" />
        <Path d="M232 40h38l-7 9 7 9h-38z" fill={C.blue} />
      </Svg>
      <View style={s.av}>{av ? <Image source={{ uri: av }} style={{ width: 34, height: 34, borderRadius: 17 }} /> : <Icon n="person" s={20} c={C.navy} />}</View>
      <View style={{ position: "absolute", left: 0, right: 0, top: 72, alignItems: "center" }}>
        <View style={{ backgroundColor: "#FFF", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, marginRight: 36 }}>
          <T s={13} w={600}>
            {t}
          </T>
        </View>
      </View>
    </View>
  );
}

/** ข้อความกลางที่ใช้หลายหน้า */
export function useAsk() {
  const show = useSalesAlert();
  return useMemo(
    () => ({
      show,
      ok: (t: string, it?: string[], p?: string) => show({ ok: true, t, it, p }),
      /** ส่งไม่สำเร็จ: เน็ตหลุด = ลองใหม่ได้ · เซิร์ฟเวอร์ไม่ยอม = บอกเหตุผลจากเซิร์ฟเวอร์ · หมดสิทธิ์ = จอหลักจัดการเอง */
      fail: (t: string, e: any, retry?: () => void, kept = "ที่กรอกไว้ยังอยู่") => {
        if (e?.code === "auth") return;
        if (e?.code === "net" && retry) show({ t, p: `เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ${kept}`, n: "ปิด", g: "ลองใหม่", onG: retry });
        else show({ t, p: String(e?.message || "ลองใหม่อีกครั้ง"), g: "เข้าใจแล้ว" });
      },
    }),
    [show],
  );
}

const s = StyleSheet.create({
  av: { position: "absolute", left: "50%", marginLeft: -108, top: 65, width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: "#FFF", boxShadow: "0px 2px 6px rgba(15,23,42,.2)" },
  dim: { zIndex: 100, elevation: 100, alignItems: "center", justifyContent: "center", paddingHorizontal: 21 },
  box: { width: "100%", maxWidth: 400, borderRadius: 28, backgroundColor: "#FFF", overflow: "hidden", boxShadow: "0px 24px 60px -12px rgba(15,23,42,.45)" },
  im: { flexDirection: "row", gap: 2, height: 116 },
  it: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginTop: 10 },
  ls: { flexDirection: "row", alignItems: "center", gap: 10 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#F59E0B" },
  sw: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 14, paddingVertical: 12, borderTopWidth: 1, borderTopColor: "#E4EAF3" },
  swT: { width: 48, height: 28, borderRadius: 14, backgroundColor: "#CBD5E1" },
  swK: { width: 22, height: 22, borderRadius: 11, backgroundColor: "#FFF", margin: 3 },
  bt: { flexDirection: "row", gap: 8, padding: 20 },
  b: { flex: 1, height: 50, borderRadius: 16, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
});
