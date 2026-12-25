// service/salesToken.ts — token ของระบบงานขาย (ได้ตอนล็อกอิน) เก็บในที่เก็บลับของเครื่อง
//   ส่งเป็น header X-TJC-Token ไปที่ sales_API_mobile.php ไฟล์เดียว (service/salesApi.ts) ห้ามแนบกับ API อื่น
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const KEY = "tjc_sales_token";
let cached: string | null | undefined;

export async function getSalesToken(): Promise<string | null> {
  if (cached !== undefined) return cached;
  try {
    cached = Platform.OS === "web" ? await AsyncStorage.getItem(KEY) : await SecureStore.getItemAsync(KEY);
  } catch {
    cached = null; // ที่เก็บลับเปิดไม่ได้ (เปลี่ยนเครื่อง/กู้ข้อมูล) = ให้ล็อกอินใหม่
  }
  return cached;
}

export async function setSalesToken(token: string | null): Promise<void> {
  cached = token || null;
  try {
    if (Platform.OS === "web") await (token ? AsyncStorage.setItem(KEY, token) : AsyncStorage.removeItem(KEY));
    else await (token ? SecureStore.setItemAsync(KEY, token) : SecureStore.deleteItemAsync(KEY));
  } catch {
    // เก็บลงเครื่องไม่ได้ ยังใช้ได้จนปิดแอป
  }
}
