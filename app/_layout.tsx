import AsyncStorage from "@react-native-async-storage/async-storage";
import axios from "axios";
import { Stack, useRouter, useSegments } from "expo-router";
import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { ActivityIndicator, LogBox, View } from "react-native";
import { configureReanimatedLogger, ReanimatedLogLevel } from "react-native-reanimated";
import { AppLockGate } from "../components/AppLock";
import { AppVersionCheck } from "../components/AppVersionCheck";
import { AutoUpdate } from "../components/AutoUpdate";
import { API_BASE } from "../constants/config";
import { homeRoute } from "../service/homePage";
import { unregisterPush, usePushNotifications } from "../service/push";
import { salesApi } from "../service/salesApi";
import { getSalesToken, setSalesToken } from "../service/salesToken";
import { clearFilePass, loadFilePass } from "../service/salesFiles";

// เมนูข้าง (react-native-drawer-layout 4.2.12 ล่าสุด) ส่ง dependency array ให้ hook ของ Reanimated 4.7
// ซึ่งบนมือถือไม่ใช้อยู่แล้ว จึงขึ้นคำเตือนทุกครั้งที่เปิดแอป — ไม่ใช่โค้ดของเรา และไม่มีผลกับการทำงาน
// ปิดคำเตือนระดับ warn ของ Reanimated (ทั้งในจอแอปและใน terminal) — error ของ Reanimated ยังแสดงตามปกติ
configureReanimatedLogger({ level: ReanimatedLogLevel.error, strict: false });
LogBox.ignoreLogs(["[Reanimated] Dependencies should only be used on the web"]);

// ------------------------------------------------------
// 1. ส่วนจัดการ Auth (รวมไว้ในนี้เลย ไม่ต้องแยกไฟล์)
// ------------------------------------------------------

export interface UserData {
  id: string | number;
  fullname: string;
  role: "admin" | "manager" | "staff" | string;
  username: string;
  avatar: string;
  allowed_pages: string[] | string;
}

interface AuthContextType {
  user: UserData | null;
  // beforeCommit: เรียกหลังเซิร์ฟเวอร์ยืนยันรหัสผ่านแล้ว แต่ก่อน setUser — หน้า login ใช้เล่นอนิเมชั่นสำเร็จให้จบ
  // (setUser แล้ว InitialLayout จะ replace ไปหน้า news ทันที ถ้าเล่นทีหลังจะไม่ทันเห็น)
  signIn: (user: string, pass: string, beforeCommit?: (user: UserData) => Promise<void>) => Promise<boolean>;
  signOut: () => void;
  isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

// Hook สำหรับให้หน้าอื่นเรียกใช้
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserData | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const loadUser = async () => {
      try {
        const storedUser = await AsyncStorage.getItem("user");
        if (storedUser) {
          const u: UserData = JSON.parse(storedUser);
          setUser(u);
          // สิทธิ์หน้าล่าสุดจากเซิร์ฟเวอร์ (ปลดล็อก PIN ไม่ได้ล็อกอินใหม่ → สิทธิ์ที่เพิ่งให้จะไม่ขึ้นเมนูถ้าไม่ดึงใหม่)
          //   ไม่รอผล · ออฟไลน์/เซิร์ฟเวอร์ล่ม = ใช้สิทธิ์เดิมที่เก็บไว้
          if (u?.id) {
            axios
              .get(`${API_BASE}/api_mobile.php`, { params: { action: "get_my_pages", user_id: u.id } })
              .then(async (res) => {
                if (res.data?.status !== "success" || !Array.isArray(res.data.allowed_pages)) return;
                const fresh: UserData = { ...u, role: res.data.role || u.role, allowed_pages: res.data.allowed_pages };
                setUser(fresh);
                await AsyncStorage.setItem("user", JSON.stringify(fresh));
              })
              .catch(() => {});
          }
        }
      } catch (e) {
        console.error("Load user error:", e);
      } finally {
        setIsLoading(false);
      }
    };
    loadUser();
  }, []);

  const signIn = async (
    username: string,
    password: string,
    beforeCommit?: (user: UserData) => Promise<void>,
  ): Promise<boolean> => {
    try {
      // 1. สร้าง FormData สำหรับส่งไปให้ PHP ($_POST)
      const formData = new FormData();
      formData.append("username", username);
      formData.append("password", password);

      // 2. ยิง API พร้อมกำหนด Header ว่าส่งเป็น form-data
      const res = await axios.post(
        `${API_BASE}/api_mobile.php?action=login`,
        formData,
        {
          headers: {
            "Content-Type": "multipart/form-data",
          },
        },
      );

      // ห้าม log คำตอบทั้งก้อน — มี token ของระบบงานขายอยู่ในนั้น
      console.log("👉 Server ตอบกลับ:", res.data?.status);

      if (res.data.status === "success") {
        const userData: UserData = {
          id: res.data.id,
          fullname: res.data.fullname,
          role: res.data.role,
          username: username,
          avatar: res.data.avatar || "",
          allowed_pages: res.data.allowed_pages || [],
        };
        // token ของจอขาย (เซิร์ฟเวอร์รุ่นเก่าไม่ส่งมา = ล้างของคนก่อนหน้าออก)
        await setSalesToken(res.data.sales_token ? String(res.data.sales_token) : null); // "token" เป็นของระบบ token กลาง (mobile_auth.php) ไม่ใช่ของจอขาย
        // บัตรผ่านเปิดรูปและสลิปงานขายในหน้าจอเดิม (ของคนก่อนหน้าทิ้งไป)
        await clearFilePass();
        void loadFilePass();
        // อนิเมชั่นของหน้า login error ไม่ควรทำให้ล็อกอินล้ม
        if (beforeCommit) await beforeCommit(userData).catch(() => {});
        setUser(userData);
        await AsyncStorage.setItem("user", JSON.stringify(userData));
        return true;
      }
      return false;
    } catch (error: any) {
      console.error(
        "❌ Login API Error:",
        error.response ? error.response.data : error.message,
      );
      return false;
    }
  };

  const signOut = async () => {
    // เอาเครื่องนี้ออกจากผู้รับแจ้งเตือนของคนนี้ (ไม่รอผล ออกจากระบบได้ทันที)
    if (user?.id) void unregisterPush(user.id);
    // ยกเลิก token ของจอขายบนเซิร์ฟเวอร์ แล้วล้างจากเครื่อง (เน็ตหลุดก็ล้างเครื่องนี้เสมอ)
    if (await getSalesToken()) void salesApi.logout().catch(() => {});
    await setSalesToken(null);
    await clearFilePass();
    setUser(null);
    await AsyncStorage.removeItem("user");
  };

  return (
    <AuthContext.Provider value={{ user, signIn, signOut, isLoading }}>
      {children}
    </AuthContext.Provider>
  );
}

// ------------------------------------------------------
// 2. ส่วนจัดการ Navigation (Layout)
// ------------------------------------------------------

function InitialLayout() {
  const { user, isLoading, signOut } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const [isReady, setIsReady] = useState(false);

  // แจ้งเตือน push: ลงทะเบียนเครื่องเมื่อมีผู้ใช้ · กดแจ้งเตือนแล้วเปิดหน้าที่เกี่ยวข้อง (service/push.ts)
  usePushNotifications(user?.id);

  useEffect(() => {
    setTimeout(() => setIsReady(true), 100);
  }, []);

  const atLoginPage =
    (segments as string[]).length === 0 ||
    (segments as string[])[0] === "index";
  // ตอนได้หน้าแรกจากเซิร์ฟเวอร์ ยังอยู่หน้า login + ผู้ใช้คนเดิมไหม (ระหว่างรอถูกพาไปหน้าอื่น/ออกจากระบบ = ไม่พาซ้ำ)
  const atLoginRef = useRef(atLoginPage);
  atLoginRef.current = atLoginPage;
  const userIdRef = useRef(user?.id);
  userIdRef.current = user?.id;

  useEffect(() => {
    if (isLoading || !isReady) return;

    const inTabsGroup = segments[0] === "(tabs)";

    if (!user && inTabsGroup) {
      // 1. ถ้าไม่มี User แต่อยู่หน้าข้างใน -> เตะออกไปหน้า Login
      router.replace("/");
    } else if (user && atLoginPage) {
      // หน้าแรก = ที่ตั้งด้วยปุ่มรูปบ้านในหน้าจัดแถบเมนูบนเว็บ (service/homePage.ts · 29 พ.ย. 69 "เชื่อมกับแอปด้วย")
      //   ไม่ได้ตั้ง / หน้านั้นไม่มีในแอป / เน็ตช้า = หน้า news แบบเดิม
      const uid = user.id;
      void homeRoute(uid).then((route) => {
        if (atLoginRef.current && userIdRef.current === uid) router.replace(route as never);
      });
    }
  }, [user, segments, isLoading, isReady]);

  if (isLoading) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
        <ActivityIndicator size="large" color="#1d4ed8" />
      </View>
    );
  }

  // ล็อกด้วย PIN / Face ID ทับทั้งแอป — ส่ง user ผ่าน props (AppLock import _layout ไม่ได้ จะเป็น require cycle)
  return (
    <AppLockGate userId={user ? String(user.id) : null} userName={user?.fullname} onSignOut={signOut}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="(tabs)" />
      </Stack>
    </AppLockGate>
  );
}

// 3. ส่งออก RootLayout
export default function RootLayout() {
  return (
    <AuthProvider>
      <InitialLayout />
      <AutoUpdate />
      {/* เช็ค build ใหม่ (service/appVersion.ts) — ต้องเป็นตัวท้ายสุด ป๊อปอัปจะได้ทับทั้งแอป รวมหน้า login */}
      <AppVersionCheck />
    </AuthProvider>
  );
}
