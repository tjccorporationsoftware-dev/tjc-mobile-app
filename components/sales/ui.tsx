// ชิ้นส่วนกลางของจอขาย — สี ฟอนต์ ไอคอน ปุ่ม ช่องกรอก แผ่นเลื่อนขึ้น (ตามแบบบอร์ดแอปที่ผู้ใช้อนุมัติ)
//   แผ่นกับป๊อปอัพวางทับในจอเดียวกัน ไม่ใช้ <Modal> (Modal ซ้อนกันบน iOS แล้วตัวหลังไม่ขึ้น)
import React, { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  BackHandler,
  Easing,
  Image,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  ScrollViewInstance,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TextProps,
  TextStyle,
  View,
  ViewStyle,
  useWindowDimensions,
} from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, Polygon, Rect, Stop } from "react-native-svg";
import { usePageShrink, useScreenInsets } from "./insets";

export const C = {
  ink: "#0F172A",
  body: "#334155",
  sub: "#475569",
  soft: "#52627A",
  mute: "#64748B",
  blue: "#2563EB",
  blueD: "#1D4ED8",
  navy: "#1E3A8A",
  wash: "#F1F5FC",
  tint: "#EAF1FE",
  tint2: "#E4EDFE",
  line: "#E9EEF5",
  edge: "#D3DEEF",
  ph: "#DCE6F8",
  red: "#B91C1C",
  green: "#15803D",
  orange: "#EA580C",
  amber: "#B45309",
  map: "#F1F3F6",
};
export const FONTS = {
  "Anuphan-400": require("../../assets/fonts/Anuphan_400Regular.ttf"),
  "Anuphan-500": require("../../assets/fonts/Anuphan_500Medium.ttf"),
  "Anuphan-600": require("../../assets/fonts/Anuphan_600SemiBold.ttf"),
};
type W = 400 | 500 | 600;
export const ff = (w: W) => `Anuphan-${w}`;
// ชุดขนาดของทั้งแอป: หัวแผ่น 17-18 · หัวข้อ 16 · ชื่อและช่องกรอก 15 · แถวรายการ 14 · รายละเอียด 13 (ตัวหนา 600 เฉพาะหัวข้อกับปุ่มหลัก)
const LH: Record<number, number> = { 12: 17, 13: 20, 14: 21, 15: 23, 16: 25, 17: 26, 18: 28, 20: 28, 34: 42 };

/** ตัวหนังสือ: s ขนาด · w น้ำหนัก · c สี (ขยายตามตั้งค่าเครื่องได้ไม่เกิน 1.2 เท่า กันแถวล้น) */
export function T({ s = 15, w = 400, c = C.ink, style, ...p }: TextProps & { s?: number; w?: W; c?: string }) {
  return (
    <Text
      maxFontSizeMultiplier={1.2}
      {...p}
      style={[{ fontFamily: ff(w), fontSize: s, lineHeight: LH[s] ?? Math.round(s * 1.45), color: c }, style as StyleProp<TextStyle>]}
    />
  );
}

/* ---------- ไอคอน เส้นเดียวกับบอร์ด ---------- */
const P = {
  menu: "M4 8h16M4 16h10",
  cal: "M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v10a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5zM8 3v4M16 3v4M4 10h16",
  x: "M6 6l12 12M18 6L6 18",
  check: "M5 12.5l4.5 4.5L19 7.5",
  plus: "M12 5v14M5 12h14",
  up: "M6 15l6-6 6 6",
  down: "M7 10l5 5 5-5",
  left: "M15 5l-7 7 7 7",
  right: "M9 5l7 7-7 7",
  nav: "M3 11l18-8-8 18-2-8z",
  here: "M12 21.5c4.2-4.4 6.8-7.9 6.8-11.5a6.8 6.8 0 1 0-13.6 0c0 3.6 2.6 7.1 6.8 11.5zM9.2 10.1l2 2 3.7-3.9",
  pin: "M12 21s-6.5-5.7-6.5-11a6.5 6.5 0 0 1 13 0c0 5.3-6.5 11-6.5 11zM12 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z",
  clock: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 7v5l3.2 2",
  sort: "M8 19V5M4.5 8.5 8 5l3.5 3.5M16 5v14M12.5 15.5 16 19l3.5-3.5",
  undo: "M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-3",
  grip: "M5 9h14M5 15h14",
  edit: "M14.5 5.5l4 4M4.5 19.5l1-4.5L16 4.5a1.8 1.8 0 0 1 2.6 0l.9.9a1.8 1.8 0 0 1 0 2.6L9 18.5z",
  bin: "M5 7h14M10 4h4M7 7l.8 12.5h8.4L17 7M10.5 11v5M13.5 11v5",
  place: "M4 20h16M6 20V9l6-4 6 4v11M10 20v-5h4v5",
  search: "M11 17.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM16 16l4.5 4.5",
  cam: "M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  lib: "M4 5h16v14H4zM4 16l4.5-4.5 4 4 3-3L20 17M15 9.5h.01",
  pdf: "M6 3.5h8l4.5 4.5v12.5H6zM14 3.5V8h4.5M9 13h6M9 16.5h4",
  no: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6",
  won: "M4 8.5h16V19H4zM9 8.5v-3h6v3M9 14l2.2 2.2L15.5 12",
  day: "M5 6h14v14H5zM5 10.5h14M9 3.5V8M15 3.5V8M9.5 15.2h5",
  work: "M4.5 8.5h15a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM9 8.5v-2A1.5 1.5 0 0 1 10.5 5h3A1.5 1.5 0 0 1 15 6.5v2M3.5 13.5h17",
  sick: "M14.5 14.3V5.5a2.5 2.5 0 0 0-5 0v8.8a4.5 4.5 0 1 0 5 0zM12 9.5V17",
  person: "M12 11.5A3.75 3.75 0 1 0 12 4a3.75 3.75 0 0 0 0 7.5zM4.8 20c.6-3.6 3.5-5.5 7.2-5.5s6.6 1.9 7.2 5.5",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4",
  fuel: "M5 20V5.5A1.5 1.5 0 0 1 6.5 4h6A1.5 1.5 0 0 1 14 5.5V20M3.5 20h12M7.5 7.5h4v3h-4zM14 12h1.5a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 0 3 0V9l-3-3",
  hotel: "M3.5 19V6M3.5 16h17M20.5 19v-5a3 3 0 0 0-3-3H10v5M6.8 12.5a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6z",
  bill: "M6 3.5h12v17l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5zM9.5 8.5h5M9.5 12.5h5",
};
export type IconName = keyof typeof P;
export function Icon({ n, s = 20, c = C.body, w = 2 }: { n: IconName; s?: number; c?: string; w?: number }) {
  return (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d={P[n]} stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
export const Bolt = ({ s = 18 }: { s?: number }) => (
  <Svg width={s} height={s} viewBox="0 0 24 24">
    <Path d="M13.5 2 5 13.5h5.5L9.5 22 19 9.8h-6z" fill={C.orange} />
  </Svg>
);
/** วงเล็งตำแหน่ง */
export const Aim = () => (
  <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
    <Circle cx={12} cy={12} r={6} stroke={C.body} strokeWidth={2} />
    <Path d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5" stroke={C.body} strokeWidth={2} strokeLinecap="round" />
    <Circle cx={12} cy={12} r={1.5} fill={C.body} />
  </Svg>
);

/** ธงเวลา ปลายขวาบาก · shade = เงาบาง ๆ ใต้ธง (ใช้บนแผนที่) */
export function Flag({ w, h, bg, notch = 7, shade, children, style }: { w: number; h: number; bg: string; notch?: number; shade?: boolean; children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ width: w, height: h, justifyContent: "center" }, style]}>
      {shade
        ? [4, 2.5, 1].map((d) => (
            <Svg key={d} width={w + 2} height={h + d} viewBox={`0 0 ${w + 2} ${h + d}`} style={{ position: "absolute", left: 0, top: 0 }}>
              <Polygon points={`0,${d} ${w + 1},${d} ${w + 1 - notch},${h / 2 + d} ${w + 1},${h + d} 0,${h + d}`} fill={C.ink} fillOpacity={0.07} />
            </Svg>
          ))
        : null}
      <Svg width={w} height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
        <Polygon points={`0,0 ${w},0 ${w - notch},${h / 2} ${w},${h} 0,${h}`} fill={bg} />
      </Svg>
      {children}
    </View>
  );
}

/* ---------- กดได้ ---------- */
export function Tap({
  children,
  style,
  onPress,
  disabled,
  label,
  scale = 0.98,
  hit = 0,
  on,
  onLayout,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  disabled?: boolean;
  label?: string;
  scale?: number;
  hit?: number;
  on?: boolean;
  onLayout?: React.ComponentProps<typeof Pressable>["onLayout"];
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={hit}
      onLayout={onLayout}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={on === undefined ? undefined : { selected: on }}
      style={({ pressed }) => [style, pressed && { opacity: 0.82, transform: [{ scale }] }]}
    >
      {children}
    </Pressable>
  );
}
/** ปุ่มหลัก · off = สีเทาแต่ยังกดได้ (กดแล้วบอกว่าขาดช่องไหน) · busy = กำลังส่ง กดซ้ำไม่ได้ · card = อยู่ในการ์ด มุมเล็กลงและไม่มีเงา · wash = วางบนพื้นฟ้าอ่อน */
export function Cta({
  t,
  icon,
  onPress,
  off,
  busy,
  h = 54,
  fs = 15,
  grow = true,
  card,
  wash,
}: {
  t: string;
  icon?: IconName;
  onPress: () => void;
  off?: boolean;
  busy?: boolean;
  h?: number;
  fs?: number;
  grow?: boolean;
  card?: boolean;
  wash?: boolean;
}) {
  const c = !off ? "#FFF" : wash ? "#4B5B76" : C.sub;
  return (
    <Tap onPress={onPress} disabled={busy} label={t} style={[u.cta, { height: h }, grow && { flex: 1 }, off ? u.ctaOff : u.ctaOn, off && wash && { backgroundColor: "#DCE5F3" }, card && { borderRadius: 12, boxShadow: "none" }, busy && { opacity: 0.6 }]}>
      {icon && !busy ? <Icon n={icon} c={c} /> : null}
      <T s={fs} w={600} c={c} numberOfLines={1}>
        {busy ? "กำลังบันทึก" : t}
      </T>
    </Tap>
  );
}
export const Link = ({ t, onPress, c = C.blueD, w = 500 as W, s = 14 }: { t: string; onPress: () => void; c?: string; w?: W; s?: number }) => (
  <Tap onPress={onPress} hit={12} label={t}>
    <T s={s} w={w} c={c} numberOfLines={1}>
      {t}
    </T>
  </Tap>
);
export const CloseBtn = ({ onPress, bg = "#EEF2F8" }: { onPress: () => void; bg?: string }) => (
  <Tap onPress={onPress} hit={6} label="ปิด" style={[u.close, { backgroundColor: bg }]}>
    <Icon n="x" />
  </Tap>
);

/** รูปสี่เหลี่ยมมุมมน ไม่มีรูปหรือโหลดไม่ได้ = ไอคอนอาคาร */
export function Pic({ uri, size, r = 14, icon = "place" as IconName, bg = C.ph, style }: { uri?: string; size: number; r?: number; icon?: IconName; bg?: string; style?: StyleProp<ViewStyle> }) {
  const [bad, setBad] = useState("");
  const ok = !!uri && bad !== uri;
  return (
    <View style={[{ width: size, height: size, borderRadius: r, backgroundColor: bg, overflow: "hidden", alignItems: "center", justifyContent: "center" }, style]}>
      {ok ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setBad(uri!)} /> : <Icon n={icon} s={Math.min(26, size * 0.48)} c="#5B76B0" w={1.8} />}
    </View>
  );
}

/* ---------- แป้นพิมพ์ ---------- */
/**
 * up = แป้นเปิดอยู่ · lift = ยังต้องยกหนีอีกเท่าไร
 * บนมือถือ Android ระบบหดหน้าแอปหนีแป้นให้แล้ว ถ้ายกเองอีกจะซ้ำสองรอบ จึงหักส่วนที่หดไปแล้วออก
 */
export function useKeyboard(): { up: boolean; lift: number } {
  const [h, setH] = useState(0);
  const [up, setUp] = useState(false);
  useEffect(() => {
    const ios = Platform.OS === "ios";
    let t: ReturnType<typeof setTimeout> | undefined;
    const a = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", (e) => {
      if (ios) Keyboard.scheduleLayoutAnimation(e);
      setUp(true);
      if (ios) return setH(e.endCoordinates.height);
      // รอให้ระบบหดหน้าแอปเสร็จก่อน ไม่งั้นแผ่นจะถูกยกซ้ำแวบหนึ่งจนช่องที่พิมพ์เลื่อนหาย
      clearTimeout(t);
      t = setTimeout(() => setH(e.endCoordinates.height), 180);
    });
    const b = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", (e) => {
      if (ios && e) Keyboard.scheduleLayoutAnimation(e);
      clearTimeout(t);
      setUp(false);
      setH(0);
    });
    return () => {
      clearTimeout(t);
      a.remove();
      b.remove();
    };
  }, []);
  const shrink = usePageShrink();
  const left = h - shrink;
  return { up, lift: left > 60 || (left > 0 && shrink < 1) ? left : 0 };
}
const ScrollCtx = createContext<{ ensure: (toTop?: boolean) => void } | null>(null);
/** พื้นที่เลื่อนที่พาช่องที่กำลังพิมพ์ขึ้นมาให้เห็นเสมอ (ใช้คู่กับ Input) */
export function FormScroll({ children, style, content, endRef }: { children: ReactNode; style?: StyleProp<ViewStyle>; content?: StyleProp<ViewStyle>; endRef?: React.MutableRefObject<(() => void) | null> }) {
  const ref = useRef<ScrollViewInstance>(null);
  const y = useRef(0);
  const lead = useRef(false);
  const hid = useRef(false); // ปิดแป้นแล้ว (ช่องยังโฟกัสค้างบน Android) = ไม่ต้องเลื่อนตามช่อง
  useEffect(() => {
    const ios = Platform.OS === "ios";
    const a = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", () => void (hid.current = false));
    const b = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () => void (hid.current = true));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  const ensure = useCallback((toTop?: boolean) => {
    if (toTop !== undefined) {
      lead.current = toTop;
      hid.current = false;
    }
    // รอแผ่นเลื่อนหนีแป้นลงจอก่อนค่อยวัด
    setTimeout(() => {
      if (hid.current) return;
      const sv = ref.current;
      const input = TextInput.State.currentlyFocusedInput?.(); // เว็บไม่มีคำสั่งนี้
      if (!sv || !input) return;
      sv.measureInWindow((_a, top, _b, h) => {
        input.measureInWindow((_c, iy, _d, ih) => {
          if (iy < top - 400 || iy > top + h + 1200) return; // ไม่ใช่ช่องในนี้
          let dy = 0;
          if (lead.current) dy = iy - top - 34;
          else if (iy + ih > top + h - 20) dy = Math.min(iy + ih - (top + h - 20), iy - top - 34);
          else if (iy < top + 34) dy = iy - top - 34;
          if (Math.abs(dy) > 1) ref.current?.scrollTo({ y: Math.max(0, y.current + dy), animated: true });
        });
      });
    }, 90);
  }, []);
  useEffect(() => {
    if (endRef) endRef.current = () => setTimeout(() => ref.current?.scrollToEnd({ animated: true }), 80);
  }, [endRef]);
  const ctx = useMemo(() => ({ ensure }), [ensure]);
  return (
    <ScrollCtx.Provider value={ctx}>
      <ScrollView
        ref={ref}
        style={style}
        contentContainerStyle={content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        onLayout={() => ensure()}
        onScroll={(e) => {
          y.current = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
      >
        {children}
      </ScrollView>
    </ScrollCtx.Provider>
  );
}
/** กรอบช่องกรอก: แตะตรงไหนของกรอบก็เริ่มพิมพ์ได้ (รวมคำว่า "บาท" กับขอบช่อง) */
const BoxCtx = createContext<{ input: { current: any }; focus: (on: boolean) => void } | null>(null);
/** ring = หน้าตาตอนกำลังพิมพ์ในช่องนี้ */
export function InBox({ children, style, ring }: { children: ReactNode; style?: StyleProp<ViewStyle>; ring?: StyleProp<ViewStyle> }) {
  const input = useRef<any>(null);
  const [on, setOn] = useState(false);
  const ctx = useMemo(() => ({ input, focus: setOn }), []);
  return (
    <BoxCtx.Provider value={ctx}>
      <Pressable accessible={false} onPress={() => input.current?.focus()} style={[style, on && ring]}>
        {children}
      </Pressable>
    </BoxCtx.Provider>
  );
}
export const Input = React.forwardRef<any, TextInputProps & { s?: number; w?: W; /** มีรายการให้เลือกใต้ช่อง: เลื่อนช่องนี้ขึ้นบนสุดตอนพิมพ์ */ lead?: boolean; /** ชื่อยาวขึ้นบรรทัดใหม่ ไม่โดนตัด (กด Enter = จบ ไม่ใช่ขึ้นบรรทัด) */ wrap?: boolean }>(function Input({ s = 15, w = 400, lead = false, wrap = false, style, onFocus, onBlur, ...p }, ref) {
  const ctx = useContext(ScrollCtx);
  const box = useContext(BoxCtx);
  const empty = !p.value;
  return (
    <TextInput
      ref={(r: any) => {
        if (box) box.input.current = r;
        if (typeof ref === "function") ref(r);
        else if (ref) ref.current = r;
      }}
      maxFontSizeMultiplier={1.2}
      placeholderTextColor={C.mute}
      selectionColor={C.blue}
      {...p}
      {...(wrap ? { multiline: true, scrollEnabled: false, submitBehavior: "blurAndSubmit" as const, onChangeText: (t: string) => p.onChangeText?.(t.replace(/\s*\n+\s*/g, " ")) } : null)}
      onFocus={(e) => {
        onFocus?.(e);
        box?.focus(true);
        ctx?.ensure(lead);
      }}
      onBlur={(e) => {
        onBlur?.(e);
        box?.focus(false);
      }}
      style={[{ fontFamily: ff(empty ? 400 : w), fontSize: s, color: C.ink, padding: 0, margin: 0, includeFontPadding: false, minWidth: 0, outlineWidth: 0 } as TextStyle, style]}
    />
  );
});

/* ---------- แผ่นเลื่อนขึ้นจากขอบล่าง ---------- */
export function useBack(fn: () => void, on = true) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!on) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      ref.current();
      return true;
    });
    return () => sub.remove();
  }, [on]);
}
const EASE = Easing.bezier(0.22, 1, 0.36, 1);
/**
 * full = สูงเกือบเต็มจอ (เว้นบนเท่าแถบสถานะ) · ไม่ใส่ = สูงตามเนื้อหา ไม่เกิน max
 * onClose = แตะพื้นมืดหรือปุ่มย้อนกลับของเครื่อง · แผ่นหนีแป้นพิมพ์เอง
 */
export function Sheet({ children, onClose, full, top, bg = "#FFF", z = 20, r = 28, pad = true }: { children: (kb: boolean) => ReactNode; onClose: () => void; full?: boolean; top?: number; bg?: string; z?: number; r?: number; pad?: boolean }) {
  const ins = useScreenInsets();
  const { height } = useWindowDimensions();
  const { up, lift } = useKeyboard();
  const a = useRef(new Animated.Value(0)).current;
  useBack(onClose);
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 380, easing: EASE, useNativeDriver: true }).start();
  }, [a]);
  const gap = top ?? ins.top + 12;
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: z, elevation: z, justifyContent: "flex-end", paddingTop: gap, paddingBottom: lift }]}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(15,23,42,.45)", opacity: a }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="ปิด" />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        style={{
          backgroundColor: bg,
          borderTopLeftRadius: r,
          borderTopRightRadius: r,
          overflow: "hidden",
          ...(full ? { flex: 1 } : { flexShrink: 1 }),
          paddingBottom: pad ? (up ? 10 : Math.max(ins.bottom, 12) + 8) : 0,
          transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [Math.min(height * 0.5, 420), 0] }) }],
        }}
      >
        {children(up)}
      </Animated.View>
    </View>
  );
}
/** แผ่นลอยเล็กทับในแผ่นใหญ่ (ปฏิทิน เวลา เลือกวิธีแนบรูป) */
export function Pop({ children, onClose, float = true }: { children: ReactNode; onClose: () => void; float?: boolean }) {
  const ins = useScreenInsets();
  const a = useRef(new Animated.Value(0)).current;
  useBack(onClose);
  useEffect(() => {
    Keyboard.dismiss();
    Animated.timing(a, { toValue: 1, duration: 340, easing: EASE, useNativeDriver: true }).start();
  }, [a]);
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 40, elevation: 40, justifyContent: "flex-end" }]}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(15,23,42,.42)", opacity: a }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="ปิด" />
      </Animated.View>
      <Animated.View
        style={[
          float ? { margin: 12, marginBottom: Math.max(ins.bottom, 12) + 2, borderRadius: 24 } : { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: Math.max(ins.bottom, 12) + 12 },
          { backgroundColor: "#FFF", opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [60, 0] }) }] },
        ]}
      >
        {children}
      </Animated.View>
    </View>
  );
}

/** ขีดจับบนขอบแผ่น */
export const Grab = () => (
  <View style={{ position: "absolute", left: 0, right: 0, top: 11, alignItems: "center", pointerEvents: "none" }}>
    <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: "#CBD5E1" }} />
  </View>
);
/** รายการค่อย ๆ จางลงก่อนถึงปุ่มล่าง ไม่โดนตัดเป็นเส้น (วางในกรอบปุ่มล่าง) */
export const FootFade = ({ c = C.wash }: { c?: string }) => (
  <View style={{ position: "absolute", left: 0, right: 0, top: -28, height: 28, pointerEvents: "none" }}>
    <Svg width="100%" height="28">
      <Defs>
        <LinearGradient id="ff" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c} stopOpacity="0" />
          <Stop offset="1" stopColor={c} stopOpacity="1" />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="28" fill="url(#ff)" />
    </Svg>
  </View>
);

// เงาใช้ boxShadow ค่าเดียวกับบอร์ด (elevation ของ Android กำหนดสีกับทิศไม่ได้ และแย่งลำดับชั้นกับ zIndex)
export const u = StyleSheet.create({
  cta: { borderRadius: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 12 },
  ctaOn: { backgroundColor: C.blue, boxShadow: "0px 8px 18px rgba(37,99,235,.28)" },
  ctaOff: { backgroundColor: "#E2E8F0" },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center" },
  shade: { boxShadow: "0px 1px 2px rgba(15,23,42,.06), 0px 8px 24px rgba(15,23,42,.12)" },
  /** แผ่นที่ลอยขึ้นมาจากขอบล่าง เงาขึ้นข้างบน */
  up: { boxShadow: "0px -8px 32px rgba(15,23,42,.12)" },
  /** รายการที่กางลงมาทับช่องอื่น */
  menu: { boxShadow: "0px 14px 32px -8px rgba(23,52,110,.32)" },
  /** ช่องที่กำลังกรอก */
  ring: { borderColor: C.blue, boxShadow: "0px 0px 0px 4px #D9E6FD" },
  field: { boxShadow: "0px 1px 2px rgba(30,58,138,.05)" },
  /** จุดบนเส้นเวลา: ขอบขาวตัดเส้น · now = งานที่ต้องไปตอนนี้ */
  dot: { boxShadow: "0px 0px 0px 3px #FFFFFF" },
  dotNow: { boxShadow: "0px 0px 0px 3px #FFFFFF, 0px 0px 0px 6px #DCE8FE" },
});
