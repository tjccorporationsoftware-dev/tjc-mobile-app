// กล้อง คลังรูป ไฟล์ และตำแหน่งของเครื่อง — เปิดไม่ได้ขึ้นป๊อปอัพบอกสวิตช์ที่ปิดอยู่
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { useMemo, useRef, useState } from "react";
import { Keyboard, Linking, Platform } from "react-native";
import { UpFile } from "../../service/salesApi";
import { useAsk } from "./alerts";

export type LatLng = { lat: number; lng: number };
const wait = <T,>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);

/** เซิร์ฟเวอร์ไม่รับ heic: ตั้ง quality < 1 ตัวเลือกรูปแปลงเป็น jpg ให้ จึงตั้งชื่อใหม่ตามไฟล์จริงที่ได้มา */
const asUpload = (a: ImagePicker.ImagePickerAsset, i: number): UpFile => {
  const png = /\.png($|\?)/i.test(a.uri) || (Platform.OS === "web" && a.mimeType === "image/png");
  return { uri: a.uri, name: `photo_${Date.now()}_${i}.${png ? "png" : "jpg"}`, type: png ? "image/png" : "image/jpeg" };
};
/** ถาม GPS กับ Wi-Fi/เสา พร้อมกัน เอาตัวแรกที่คลาดไม่เกิน 100 ม. (ในอาคาร GPS อย่างเดียวรอเกือบ 10 วินาที) */
const sharp = () =>
  new Promise<Location.LocationObject>((ok) => {
    for (const accuracy of [Location.Accuracy.High, Location.Accuracy.Balanced])
      Location.getCurrentPositionAsync({ accuracy }).then((p) => (p.coords.accuracy ?? 999) <= 100 && ok(p)).catch(() => {});
  });
const openLocation = () =>
  Platform.OS === "android" ? Linking.sendIntent("android.settings.LOCATION_SOURCE_SETTINGS").catch(() => Linking.openSettings()) : Linking.openSettings();

/** เซิร์ฟเวอร์รับไฟล์ใหม่ไม่เกินเท่านี้ต่อการส่ง 1 ครั้ง ที่เกินจะหายไปเงียบ ๆ */
export const MAX_FILES = 20;

export function useDevice() {
  const { show } = useAsk();
  // เลือกรูปเสร็จแล้วเครื่องยังย่อรูปอีกหลายวินาที ระหว่างนั้นห้ามส่ง
  const [loading, setLoading] = useState(false);
  const fns = useMemo(() => {
    const picked = async (run: () => Promise<ImagePicker.ImagePickerResult>, again: () => void): Promise<UpFile[]> => {
      Keyboard.dismiss();
      setLoading(true);
      try {
        const r = await run();
        return r.canceled ? [] : (r.assets ?? []).map(asUpload);
      } catch {
        show({ t: "ใช้รูปนี้ไม่ได้", p: "ลองเลือกรูปนี้อีกครั้งหรือเลือกรูปอื่น", n: "ปิด", g: "เลือกรูปใหม่", onG: again });
        return [];
      } finally {
        setLoading(false);
      }
    };
    const full = (room: number) => {
      if (room > 0) return false;
      show({ t: `แนบได้ครั้งละ ${MAX_FILES} ไฟล์`, p: "บันทึกก่อน แล้วกดแก้ไขเพื่อแนบเพิ่ม", g: "รับทราบ" });
      return true;
    };
    const camera = async (add: (f: UpFile[]) => void, room = MAX_FILES) => {
      if (full(room)) return;
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        show({ t: "แอปยังใช้กล้องไม่ได้", p: "อนุญาตกล้องให้ TJC GROUP เพื่อถ่ายรูป", sw: "กล้อง", n: "ไว้ก่อน", g: "เปิดการตั้งค่า", onG: () => Linking.openSettings() });
        return;
      }
      const f = await picked(() => ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.5 }), () => camera(add, room));
      if (f.length) add(f);
    };
    const library = async (add: (f: UpFile[]) => void, room = MAX_FILES) => {
      if (full(room)) return;
      const f = await picked(
        () => ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.5, allowsMultipleSelection: true, selectionLimit: room }),
        () => library(add, room),
      );
      if (f.length) add(f);
    };
    const pdf = async (add: (f: UpFile[]) => void, room = MAX_FILES) => {
      if (full(room)) return;
      try {
        const r = await DocumentPicker.getDocumentAsync({ type: "application/pdf", multiple: true, copyToCacheDirectory: true });
        if (!r.canceled && r.assets?.length) add(r.assets.slice(0, room).map((a) => ({ uri: a.uri, name: a.name || `file_${Date.now()}.pdf`, type: "application/pdf" })));
      } catch {
        show({ t: "ใช้ไฟล์นี้ไม่ได้", p: "ไฟล์อาจยังอยู่ใน iCloud หรือไม่สมบูรณ์", n: "ปิด", g: "เลือกไฟล์ใหม่", onG: () => pdf(add, room) });
      }
    };
    /** ตำแหน่งตอนส่งรายงาน · null = ขึ้นป๊อปอัพบอกสาเหตุแล้ว */
    const here = async (again: () => void): Promise<LatLng | null> => {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== "granted") {
        show({ t: "แอปยังใช้ตำแหน่งไม่ได้", p: "อนุญาตตำแหน่งให้ TJC GROUP ก่อนบันทึกรายงานหน้างาน", sw: "ตำแหน่ง", n: "ไว้ก่อน", g: "เปิดการตั้งค่า", onG: () => Linking.openSettings() });
        return null;
      }
      if (!(await Location.hasServicesEnabledAsync())) {
        try {
          await Location.enableNetworkProviderAsync(); // Android: ระบบถามให้เปิด GPS
        } catch {}
        if (!(await Location.hasServicesEnabledAsync())) {
          show({ t: "GPS ปิดอยู่", p: "เปิดตำแหน่งของเครื่องก่อนบันทึกรายงานหน้างาน", sw: "ตำแหน่ง (GPS)", n: "ไว้ก่อน", g: "ไปเปิด GPS", onG: openLocation });
          return null;
        }
      }
      // จับตำแหน่งใหม่ก่อน (ตำแหน่งเก่าอาจเป็นของที่ก่อนหน้า) จับไม่ทันค่อยใช้ของไม่เกิน 1 นาที
      const p =
        (await wait(sharp(), 9000)) ??
        (await wait(Location.getLastKnownPositionAsync({ maxAge: 60000 }), 1500));
      if (!p) {
        show({ t: "ยังจับตำแหน่งไม่ได้", p: "ไปยังจุดที่สัญญาณ GPS ดีกว่านี้แล้วลองใหม่", n: "ปิด", g: "ลองใหม่", onG: again });
        return null;
      }
      return { lat: p.coords.latitude, lng: p.coords.longitude };
    };
    return { camera, library, pdf, here };
  }, [show]);
  return { ...fns, loading };
}

/** ตำแหน่งแบบเงียบ ใช้แค่แสดงตัวเองบนแผนที่ ไม่ได้ก็ไม่เตือน */
export async function quietHere(ask: boolean): Promise<LatLng | null> {
  try {
    const perm = ask ? await Location.requestForegroundPermissionsAsync() : await Location.getForegroundPermissionsAsync();
    if (!perm.granted) return null;
    const p = (await wait(Location.getLastKnownPositionAsync({ maxAge: 120000 }), 1500)) ?? (await wait(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 6000));
    return p ? { lat: p.coords.latitude, lng: p.coords.longitude } : null;
  } catch {
    return null;
  }
}

export const navigateTo = (lat: number | null, lng: number | null, place: string) => {
  const q = lat !== null && lng !== null ? `${lat},${lng}` : encodeURIComponent(place);
  return Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${q}`).catch(() => {});
};

/** กันกดส่งซ้ำระหว่างรอ */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const on = useRef(false); // state ยังไม่ทันเปลี่ยนตอนแตะรัว
  return {
    busy,
    run: async (fn: () => Promise<void>) => {
      if (on.current) return;
      on.current = true;
      setBusy(true);
      try {
        await fn();
      } finally {
        on.current = false;
        setBusy(false);
      }
    },
  };
}
