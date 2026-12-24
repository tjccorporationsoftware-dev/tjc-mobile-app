// ขอบปลอดภัยของจอขาย (แผ่นและป๊อปอัพวาดในหน้าเอง ไม่ใช่ <Modal> จึงใช้ useScreenInsets ตรง ๆ ไม่ได้)
//   บางเครื่องหน้าแอปจบก่อนถึงแถบปุ่มของมือถืออยู่แล้ว ถ้าเผื่อขอบล่างอีกจะเหลือช่องว่างใต้ปุ่ม
//   วัดความสูงหน้าจริงแล้วเทียบกับความสูงจอ: หน้าไม่ถึงขอบจอ = ไม่ต้องเผื่อ
import { useSyncExternalStore } from "react";
import { Dimensions, Platform } from "react-native";
import { EdgeInsets } from "react-native-safe-area-context";
import { useScreenInsets as useRaw } from "../useScreenInsets";

let pageH = 0; // ตอนไม่มีแป้นพิมพ์
let nowH = 0; // ตอนนี้
const subs = new Set<() => void>();
/** เรียกจาก onLayout ของกล่องนอกสุด */
export const setPageHeight = (h: number) => {
  if (Math.abs(h - nowH) < 0.5) return;
  nowH = h;
  // ลดลงนิดเดียว = แถบปุ่มมือถือเพิ่งขึ้น (ตอนเปิดแอปหน้าสูงเต็มจอแวบหนึ่ง) ลดมาก = แป้นพิมพ์
  if (h > pageH || pageH - h < 100) pageH = h;
  subs.forEach((f) => f());
};
const sub = (f: () => void) => (subs.add(f), () => void subs.delete(f));

/** หน้าหดหนีแป้นพิมพ์ไปแล้วเท่าไร (Android ส่วนใหญ่หดให้เอง iOS ไม่หด) */
export const usePageShrink = () => useSyncExternalStore(sub, () => pageH - nowH, () => 0);

export function useScreenInsets(): EdgeInsets {
  const raw = useRaw();
  const h = useSyncExternalStore(sub, () => pageH, () => 0);
  const short = Platform.OS === "android" && h > 0 && raw.bottom > 0 && Dimensions.get("screen").height - h >= raw.bottom * 0.6;
  return short ? { ...raw, bottom: 0 } : raw;
}
