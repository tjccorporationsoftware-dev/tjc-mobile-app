// service/push.ts — แจ้งเตือน push ลงมือถือ (Expo Push) · เพิ่ม 12 พ.ย. 2569
// ------------------------------------------------------------------
//  ลงทะเบียน: มีผู้ใช้ (ล็อกอิน / เปิดแอปที่ล็อกอินค้าง) → ขอสิทธิ์แจ้งเตือน → ขอ Expo push token → ส่งเก็บคู่ user_id
//            ที่ tjc-api-server: mobile_api/modules/push_API_mobile.php (register)
//  ออกจากระบบ: ลบ token เครื่องนี้ (unregister) — คนต่อไปที่ล็อกอินเครื่องนี้จะลงทะเบียนเป็นชื่อตัวเอง
//  ฝั่งส่งอยู่ที่ helpers/push_notify.php: แจ้งจัดงานใหม่ → ทีมจัดของ · มีคนรับงาน → คนที่แจ้ง
//            แพลนจัดส่งใหม่ → คนที่มีสิทธิ์รับแจ้งเตือนแพลน · ส่งของเสร็จ → ทุกคน (25 พ.ย. 69 เหมือนเว็บ)
//  กดแจ้งเตือน: data.url = เส้นทางในแอป (/site_job_board, /site_item_check?project_id=12) → เปิดหน้านั้น
//            เปิดแอปจากแจ้งเตือนตอนแอปปิดอยู่ = รอเข้าหน้าในแอป (ผ่านหน้า login) ก่อนแล้วค่อยเปิด
//  แจ้งเตือนเรื่องงานเข้ามาตอนเปิดแอปอยู่ = ส่ง JOB_REFRESH_EVENT ให้หน้าแจ้งจัดงานโหลดใหม่ทันที
//
//  ⚠️ Expo Go (SDK 53+) ใช้ push ไม่ได้ และแค่ require('expo-notifications') ก็พัง (ดู alert_screen.tsx) → โหลดแบบมีเงื่อนไข
//  ⚠️ Android ต้องมี google-services.json (Firebase) ใน build ถึงจะขอ token ได้ — ยังไม่มี = ข้ามเงียบ ๆ ไม่กระทบแอป
//  ⚠️ ชื่อช่องต้องตรงกับ PHP: JOB_CHANNEL = PUSH_CHANNEL_JOBS · GENERAL_CHANNEL = PUSH_CHANNEL_GENERAL
//  เสียง: ทุกแจ้งเตือนใช้เสียงปกติของเครื่อง (ผู้ใช้เลือก 12 พ.ย. 69 — เคยลองเสียงเฉพาะแล้วเอาออก)
//
//  ตัวเลขบนไอคอนแอป (ผู้ใช้สั่ง 24 พ.ย. 69) = จำนวนในแท็บ "ยังไม่รับงาน" ของหน้าแจ้งจัดงาน
//    เฉพาะคนที่ติ๊กสิทธิ์ notify_job_badge (หน้ากำหนดสิทธิ์ ใต้หน้าแจ้งจัดงาน) · ไม่ติ๊ก = ไม่มีเลข แต่ยังได้แจ้งเตือน
//    แอปถามจำนวนจากเซิร์ฟเวอร์ (push_API_mobile.php job_count) ตอน: เข้าแอป/ล็อกอิน · กลับมาเปิดแอป · แจ้งเตือนงานเข้า · จำนวนในแท็บเปลี่ยน
//    ปิดแอปอยู่: iPhone เซิร์ฟเวอร์ส่งเลขใหม่มาให้ทุกครั้งที่จำนวนเปลี่ยน (แบบเงียบ ไม่มีข้อความ/เสียง)
//    Android: เลขมาจากจำนวนแจ้งเตือนที่ค้างในแถบแจ้งเตือน (ระบบ Android คิดเอง) → แอปเก็บแจ้งเตือนของงานที่มีคนรับ/จบแล้วออก
//    ⚠️ Android ห้ามเรียก setBadgeCountAsync: 0 = ล้างแจ้งเตือนทั้งแถบ และเลขที่ตั้งไว้ล้างไม่ออกในบางเครื่อง
// ------------------------------------------------------------------

import AsyncStorage from '@react-native-async-storage/async-storage';
import { isRunningInExpoGo } from 'expo';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import { useRouter, useSegments } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, DeviceEventEmitter, Platform } from 'react-native';

import { API_MODULES } from '../constants/config';
import { apiMobilePost } from './api_mobile';

type NotificationsModule = typeof import('expo-notifications');

const PUSH_API_URL = `${API_MODULES}/push_API_mobile.php`;
const TOKEN_KEY = 'PUSH_TOKEN';
// ช่องแจ้งเตือน Android (หมวดในตั้งค่ามือถือ ผู้ใช้ปิด/เปิดแยกได้) · ทั้งสองช่องใช้เสียงปกติของเครื่อง
// ⚠️ Android ตั้งเสียงของช่องได้ครั้งเดียวตอนสร้าง ถ้าวันหลังจะเปลี่ยนเสียง ต้องเปลี่ยนชื่อช่องด้วย
const JOB_CHANNEL = 'jobs';
const JOB_QUIET_CHANNEL = 'jobs_nobadge'; // งานจัดของที่ไม่นับเป็นเลขบนไอคอน (ไม่มีสิทธิ์ตัวเลข / ไม่ใช่งานใหม่)
const GENERAL_CHANNEL = 'general';
/** หน้าแจ้งจัดงานฟังสัญญาณนี้แล้วโหลดรายการใหม่ (site_job_board.tsx) */
export const JOB_REFRESH_EVENT = 'siteJobBoardRefresh';

const isExpoGo = isRunningInExpoGo() || Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
let N: NotificationsModule | null = null;
if (!isExpoGo && Platform.OS !== 'web') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    N = require('expo-notifications');
    // แจ้งเตือนเข้ามาตอนเปิดแอปอยู่ก็ยังโชว์แถบด้านบน + เสียง · ส่งมาแค่เลขไอคอน (ไม่มีข้อความ) = เปลี่ยนเลขเงียบ ๆ
    N!.setNotificationHandler({
      handleNotification: async (n) => {
        const show = !isBadgeOnly(n);
        return { shouldShowBanner: show, shouldShowList: show, shouldShowAlert: show, shouldPlaySound: show, shouldSetBadge: true } as any;
      },
    });
  } catch (e) {
    N = null;
    console.warn('โหลด expo-notifications ไม่สำเร็จ:', e);
  }
}

/** ลงทะเบียนเครื่องนี้รับแจ้งเตือนของ user · คืน token (null = ใช้ไม่ได้/ไม่อนุญาต) */
export async function registerPush(userId: string | number): Promise<string | null> {
  if (!N || !Device.isDevice) return null;
  try {
    if (Platform.OS === 'android') {
      // ต้องมีช่องก่อนขอสิทธิ์ (Android 13+) และชื่อช่องเหล่านี้ PHP ส่งมาใน channelId
      await N.setNotificationChannelAsync(JOB_CHANNEL, {
        name: 'งานจัดของ',
        description: 'แจ้งจัดงานใหม่ มีคนรับงาน แพลนจัดส่งใหม่ ส่งของเสร็จ',
        importance: N.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 150, 250],
        lightColor: '#2459EA',
        sound: 'default',
      });
      await N.setNotificationChannelAsync(JOB_QUIET_CHANNEL, {
        name: 'งานจัดของ (ไม่ขึ้นเลขบนไอคอน)',
        description: 'แจ้งเตือนงานจัดของแบบไม่นับเป็นตัวเลขบนไอคอนแอป',
        importance: N.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 150, 250],
        lightColor: '#2459EA',
        sound: 'default',
        showBadge: false,
      });
      await N.setNotificationChannelAsync(GENERAL_CHANNEL, {
        name: 'แจ้งเตือนทั่วไป',
        description: 'แจ้งเตือนเรื่องอื่นในแอป',
        importance: N.AndroidImportance.HIGH,
        sound: 'default',
      });
    }
    let { status } = await N.getPermissionsAsync();
    if (status !== 'granted') status = (await N.requestPermissionsAsync()).status;
    if (status !== 'granted') return null;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const token = (await N.getExpoPushTokenAsync(projectId ? { projectId } : undefined)).data;
    await apiMobilePost(PUSH_API_URL, 'register', { user_id: userId, token, platform: Platform.OS, device: Device.modelName ?? '' });
    await AsyncStorage.setItem(TOKEN_KEY, token);
    return token;
  } catch (e: any) {
    // ยังไม่มี Firebase (Android) / เน็ตหลุด / เซิร์ฟเวอร์ยังไม่มี API — แอปใช้งานต่อได้ปกติ
    console.log('ลงทะเบียนแจ้งเตือนไม่สำเร็จ:', e?.message ?? e);
    return null;
  }
}

/** แจ้งเตือนที่มีแค่เลขไอคอน ไม่มีข้อความ (push_job_badge_sync ฝั่งเซิร์ฟเวอร์) */
function isBadgeOnly(n: { request: { content: { title?: string | null; body?: string | null } } }): boolean {
  return !n.request.content.title && !n.request.content.body;
}

type OpenRound = { project: number; round: number; site: string };
let badgeSeq = 0; // คำตอบของคำถามเก่า / ออกจากระบบไปแล้ว = ไม่ใช้
let lastJobCount: number | null = null; // จำนวนล่าสุดที่ถามไปแล้ว (กันถามซ้ำตอนจำนวนเท่าเดิม)

/** ถามจำนวน "ยังไม่รับงาน" แล้วตั้งเลขบนไอคอน · เซิร์ฟเวอร์รุ่นเก่า/เน็ตหลุด = คงเลขเดิม */
export async function refreshJobBadge(userId: string | number | null | undefined): Promise<void> {
  if (!N || !Device.isDevice || !userId) return;
  const seq = ++badgeSeq;
  try {
    const token = (await AsyncStorage.getItem(TOKEN_KEY)) ?? '';
    const res = await apiMobilePost(PUSH_API_URL, 'job_count', { user_id: userId, token });
    if (seq !== badgeSeq) return;
    const count = Math.max(0, Math.floor(Number(res.count) || 0)); // ไม่มีสิทธิ์ตัวเลข = 0
    lastJobCount = Number(res.total ?? count); // จำนวนในแท็บ (เทียบกับรายการหน้าแจ้งจัดงาน)
    if (Platform.OS === 'ios') await setIosBadge(count);
    else await cleanJobTray(Array.isArray(res.open) ? res.open : []);
  } catch (e: any) {
    console.log('ตั้งเลขบนไอคอนไม่สำเร็จ:', e?.message ?? e);
  }
}

/** หน้าแจ้งจัดงานโหลดรายการแล้ว: จำนวนในแท็บ "ยังไม่รับงาน" เปลี่ยนจากที่รู้ = ตั้งเลขใหม่ (เท่าเดิมไม่ถาม) */
export function syncJobBadge(userId: string | number | null | undefined, count: number): void {
  if (count === lastJobCount) return;
  lastJobCount = count; // เซิร์ฟเวอร์ตอบไม่ได้ก็ไม่ถามซ้ำทุก 30 วินาที
  void refreshJobBadge(userId);
}

/** เลขเท่าเดิมไม่ตั้งซ้ำ (iOS ตั้ง 0 แล้วล้างแจ้งเตือนที่ค้างในศูนย์แจ้งเตือนด้วย) */
async function setIosBadge(count: number): Promise<void> {
  if (!N) return;
  if ((await N.getBadgeCountAsync()) !== count) await N.setBadgeCountAsync(count);
}

/**
 * Android: เก็บแจ้งเตือน "แจ้งจัดงานใหม่" ของรอบที่ไม่ใช่ยังไม่รับงานแล้วออกจากแถบ · รอบเดียวกันหลายอันเหลืออันล่าสุด
 * แจ้งเตือนที่เข้ามาตอนแอปปิด Android ไม่ให้ data มาด้วย → อ่านเลขหน้างาน/รอบจากหัวข้อ (ข้อความจาก push_job_announced) · อ่านไม่ออก = ไม่แตะ
 */
async function cleanJobTray(open: OpenRound[]): Promise<void> {
  if (!N) return;
  const keep = new Set(open.map((o) => `${o.site}|${o.round}`));
  const siteOf = new Map(open.map((o) => [Number(o.project), o.site]));
  const shown = (await N.getPresentedNotificationsAsync()).slice().sort((a, b) => b.date - a.date);
  const seen = new Set<string>();
  for (const n of shown) {
    const { title, data } = n.request.content;
    const m = /^แจ้งจัดงานใหม่ · หน้างาน (.+) รอบ (\d+)$/.exec(title ?? '');
    let key = m ? `${m[1]}|${m[2]}` : '';
    if (data?.type === 'job_new') key = `${siteOf.get(Number(data.project_id)) ?? ''}|${Number(data.round)}`;
    if (!key) continue;
    if (keep.has(key) && !seen.has(key)) seen.add(key);
    else await N.dismissNotificationAsync(n.request.identifier);
  }
}

/** ออกจากระบบ: เอาเครื่องนี้ออกจากผู้รับแจ้งเตือนของ user คนนี้ + ล้างเลขบนไอคอน */
export async function unregisterPush(userId: string | number): Promise<void> {
  badgeSeq++;
  lastJobCount = null;
  if (Platform.OS === 'ios') setIosBadge(0).catch(() => {});
  try {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    await AsyncStorage.removeItem(TOKEN_KEY);
    if (token) await apiMobilePost(PUSH_API_URL, 'unregister', { user_id: userId, token });
  } catch {
    // ลบไม่สำเร็จ = เครื่องนี้อาจได้แจ้งเตือนของคนเดิมจนมีคนล็อกอินใหม่ (token ย้ายเจ้าของเอง)
  }
}

/**
 * เรียกครั้งเดียวที่ root layout (app/_layout.tsx InitialLayout)
 * ลงทะเบียนเครื่องเมื่อมีผู้ใช้ · กดแจ้งเตือน = เปิดหน้าตาม data.url เมื่ออยู่ในหน้าในแอปแล้ว
 */
export function usePushNotifications(userId: string | number | null | undefined) {
  const router = useRouter();
  const segments = useSegments();
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  const inApp = segments[0] === '(tabs)';
  const userRef = useRef(userId);
  userRef.current = userId;

  // ลงทะเบียนก่อนแล้วค่อยถามจำนวน (เซิร์ฟเวอร์จดเครื่องที่แสดงเลขได้จาก token)
  useEffect(() => {
    if (userId) void registerPush(userId).then(() => refreshJobBadge(userRef.current));
  }, [userId]);

  // กลับมาเปิดแอป = เลขตรงกับตอนนี้
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshJobBadge(userRef.current);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!N) return;
    const notifications = N;
    const take = (data: any) => {
      const url = typeof data?.url === 'string' && data.url.startsWith('/') ? data.url : '';
      if (url) setPendingUrl(url);
    };
    // แอปปิดอยู่แล้วเปิดจากแจ้งเตือน · ใช้แล้วล้าง ไม่ให้เปิดซ้ำทุกครั้งที่เปิดแอป
    notifications
      .getLastNotificationResponseAsync()
      .then((r) => {
        if (!r) return;
        take(r.notification.request.content.data);
        void (notifications as any).clearLastNotificationResponseAsync?.();
      })
      .catch(() => {});
    const tap = notifications.addNotificationResponseReceivedListener((r) => take(r.notification.request.content.data));
    const got = notifications.addNotificationReceivedListener((n) => {
      // งานใหม่/มีคนรับ/เลขเปลี่ยน → หน้าแจ้งจัดงานโหลดใหม่ + เลขบนไอคอน
      if (!String(n.request.content.data?.type ?? '').startsWith('job') && !isBadgeOnly(n)) return;
      DeviceEventEmitter.emit(JOB_REFRESH_EVENT);
      void refreshJobBadge(userRef.current);
    });
    return () => {
      tap.remove();
      got.remove();
    };
  }, []);

  // เปิดหน้าเมื่อพร้อม (ล็อกอินแล้ว และพ้นหน้า login เข้ามาในแอปแล้ว)
  useEffect(() => {
    if (!pendingUrl || !userId || !inApp) return;
    router.push(pendingUrl as never);
    setPendingUrl(null);
  }, [pendingUrl, userId, inApp, router]);
}
