// ------------------------------------------------------
// เช็คเวอร์ชันแอป (build number) กับเซิร์ฟเวอร์ — ใช้คู่กับ components/AppVersionCheck.tsx
// ------------------------------------------------------
// API: mobile_api/modules/app_version_API_mobile.php?action=get_app_version (ไม่ต้องล็อกอิน · ไม่ใช้ DB)
//   { status: "success",
//     android: { minBuild: 12, url: "https://.../app.apk", forceUpdate: false, message: "" },
//     ios:     { minBuild: 8,  url: "https://testflight.apple.com/join/xxx", forceUpdate: true, message: "" } }
//   - minBuild    = build ต่ำสุดที่ยอมให้ใช้ · เครื่องที่ build น้อยกว่านี้ถึงจะเด้ง (0 = ปิดการเช็คของ platform นั้น)
//   - forceUpdate = true → ป๊อปอัปปิดไม่ได้ ต้องอัปเดตก่อนใช้แอป · false → มีปุ่ม "ภายหลัง"
//   - message     = ข้อความเพิ่มเติม (ว่างได้ ใช้ข้อความตั้งต้น)
//
// build ของเครื่อง = Application.nativeBuildVersion (Android versionCode / iOS CFBundleVersion)
// ตัวเลขนี้ EAS นับให้เอง (eas.json appVersionSource "remote" + autoIncrement ของ profile production)
// ไม่ใช่ buildNumber ใน app.json — ดูเลขล่าสุดด้วย `eas build:version:get` หรือหน้า build บน expo.dev
//
// ⚠️ อัปเดต OTA ไม่เปลี่ยน nativeBuildVersion — เช็คนี้มีไว้ไล่ให้ "ติดตั้ง build ใหม่" (เปลี่ยน native) เท่านั้น
// ⚠️ ไม่ทำงานตอน dev (__DEV__) / web — เลข build ของ Expo Go / dev client ไม่ใช่เลขของแอปจริง เดี๋ยวโดนบังคับอัปเดตเอง

import axios from "axios";
import * as Application from "expo-application";
import { Platform } from "react-native";
import { API_MODULES } from "../constants/config";

export const APP_VERSION_API_URL = `${API_MODULES}/app_version_API_mobile.php`;

export interface AppUpdatePrompt {
  url: string;
  force: boolean;
  message: string;
  installedBuild: number;
  minBuild: number;
  installedVersion: string; // "1.0.0" (version ใน app.json ตอน build)
}

/**
 * คืนข้อมูลป๊อปอัปถ้าเครื่องนี้ต้องอัปเดต · คืน null ถ้าไม่ต้อง (หรือเช็คไม่ได้เพราะไม่ใช่แอปจริง/ข้อมูลไม่ครบ)
 * throw เฉพาะตอนเน็ต/เซิร์ฟเวอร์ล้ม — คนเรียกกลืน error เอง (ห้ามรบกวนผู้ใช้)
 */
export async function checkAppVersion(): Promise<AppUpdatePrompt | null> {
  if (__DEV__) return null;
  const os = Platform.OS;
  if (os !== "android" && os !== "ios") return null;

  // เลขไม่ใช่จำนวนเต็มล้วน (เช่น "1.0.3") → ไม่เทียบ ดีกว่าเทียบผิดแล้วล็อกคนออกจากแอป
  const installedBuild = Number(Application.nativeBuildVersion);
  if (!Number.isInteger(installedBuild) || installedBuild <= 0) return null;

  const res = await axios.get(APP_VERSION_API_URL, {
    params: { action: "get_app_version", platform: os, build: installedBuild },
    timeout: 8000,
  });
  if (res.data?.status !== "success") return null;

  const p = res.data[os];
  const minBuild = Number(p?.minBuild);
  const url = typeof p?.url === "string" ? p.url.trim() : "";
  if (!Number.isInteger(minBuild) || minBuild <= 0 || !/^https?:\/\//i.test(url)) return null;
  if (installedBuild >= minBuild) return null;

  return {
    url,
    force: p.forceUpdate === true,
    message: typeof p.message === "string" ? p.message.trim() : "",
    installedBuild,
    minBuild,
    installedVersion: Application.nativeApplicationVersion || "-",
  };
}
