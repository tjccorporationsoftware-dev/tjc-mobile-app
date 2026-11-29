/**
 * งานจัดส่งของฉัน (แอป) — เหมือนหน้าเว็บ driver_tasks.php
 *
 * ข้อมูล: api_mobile.php get_driver_tasks (v=2) — กรองสถานะ / คนขับ / คนรถ / ช่วงวันที่ ที่เซิร์ฟเวอร์ กติกาเดียวกับเว็บ
 *   ค้นหา (เว็บ 23 พ.ย. 69): เลขใบส่ง / เลขหน้างาน / ชื่องาน / คนขับ-คนรถ / ผู้รับ · มีคำค้น = ค้นทุกใบ ไม่ติดตัวกรอง ใบที่ยังไม่ส่งขึ้นก่อน
 *   เปิดครั้งแรก: มีงานค้างของตัวเอง (เป็นคนขับหรือคนรถ) = กรองเป็นชื่อตัวเองให้
 * การ์ด: เลขหน้างาน · ใบส่ง + รอบ + ชื่องาน · วันที่จัดส่ง · ผู้ส่ง/รถ · ผู้รับ · รวมกี่รายการ
 * ไม่ใช้ไอคอนประดับ (ตัวอักษร + สีบอกสถานะ)
 */
import axios from 'axios';
import { useFocusEffect, usePathname, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '../_layout';
import { DateField } from '../../components/DateTimeField';
import { API_BASE } from '../../constants/config';

const API_URL = `${API_BASE}/api_mobile.php`;

type StatusFilter = 'pending' | 'completed' | 'all';
const STATUS: { key: StatusFilter; label: string }[] = [
  { key: 'pending', label: 'กำลังจัดส่ง' },
  { key: 'completed', label: 'เสร็จสิ้นแล้ว' },
  { key: 'all', label: 'ทั้งหมด' },
];

interface DeliveryTask {
  deliveryNo: string; // เช่น "69-70-1"
  site: string; // เลขหน้างานที่แสดง
  round: number; // รอบหน้าเช็คของส่ง (0 = ใบเก่า ไม่มีรอบ)
  name: string; // ลูกค้า · ชื่องาน
  dateShow: string;
  sender: string;
  receiver: string;
  totalItems: number;
  totalQty: number;
  done: boolean;
}

const str = (v: any) => (v === null || v === undefined ? '' : String(v));

function mapTask(raw: any): DeliveryTask {
  return {
    deliveryNo: str(raw.delivery_no),
    site: str(raw.site) || str(raw.delivery_no),
    round: Number(raw.round) || 0,
    name: str(raw.name),
    dateShow: str(raw.date_show) || 'ไม่ระบุวันที่',
    sender: str(raw.sender_name),
    receiver: str(raw.receiver_name),
    totalItems: Number(raw.total_items) || 0,
    totalQty: Number(raw.total_qty) || 0,
    done: (Number(raw.pending_items) || 0) === 0,
  };
}

export default function DriverTasksScreen() {
  const router = useRouter();
  // หน้าที่หน้านี้อยู่จริง (เดี่ยว = DriverTasks · ฝังใน project_dashboard = project_dashboard) → ปุ่มย้อนกลับในใบส่งของกลับมาถูกหน้า
  const fromScreen = usePathname().replace(/^\//, '') || 'DriverTasks';
  const { user } = useAuth();
  const me = user?.fullname || user?.username || '';

  const [status, setStatus] = useState<StatusFilter>('pending');
  const [driver, setDriver] = useState('');
  const [helper, setHelper] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState(''); // คำค้นที่ใช้จริง (หยุดพิมพ์แล้ว)

  const [tasks, setTasks] = useState<DeliveryTask[]>([]);
  const [more, setMore] = useState(false);
  const [drivers, setDrivers] = useState<string[]>([]);
  const [helpers, setHelpers] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const preset = useRef(false); // ใส่ชื่อตัวเองให้ครั้งแรกแล้ว
  const seq = useRef(0);
  const tasksRef = useRef<DeliveryTask[]>([]);
  tasksRef.current = tasks;

  useEffect(() => {
    const timer = setTimeout(() => setSearch(q.trim()), 350);
    return () => clearTimeout(timer);
  }, [q]);

  const load = useCallback(
    async (silent = false) => {
      const id = ++seq.current;
      if (!silent) setLoading(true);
      setError('');
      try {
        const res = await axios.get(API_URL, {
          params: { action: 'get_driver_tasks', v: 2, fullname: me, status, driver, helper, from: dateFrom, to: dateTo, q: search },
          timeout: 30000,
        });
        if (id !== seq.current) return; // เปลี่ยนตัวกรองแล้ว ผลเก่าทิ้ง
        const data = res.data;
        if (!data || data.status !== 'success') throw new Error(str(data?.message));
        setDrivers(Array.isArray(data.drivers) ? data.drivers.map(str) : []);
        setHelpers(Array.isArray(data.helpers) ? data.helpers.map(str) : []);
        // เปิดครั้งแรก: มีงานค้างของตัวเอง = กรองชื่อตัวเอง (โหลดใหม่ตามตัวกรองนั้นเอง)
        if (!preset.current) {
          preset.current = true;
          const mine = data.default || {};
          if (mine.driver || mine.helper) {
            setDriver(str(mine.driver));
            setHelper(str(mine.helper));
            return;
          }
        }
        setTasks((Array.isArray(data.data) ? data.data : []).map(mapTask));
        setMore(!!data.more);
      } catch (e) {
        if (id === seq.current) setError('โหลดข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง');
      } finally {
        if (id === seq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [me, status, driver, helper, dateFrom, dateTo, search]
  );

  // เปิดหน้า / กลับมาจากหน้ายืนยันส่งของ / เปลี่ยนตัวกรอง = โหลดใหม่
  useFocusEffect(
    useCallback(() => {
      void load(tasksRef.current.length > 0);
    }, [load])
  );

  const filtered = status !== 'pending' || !!driver || !!helper || !!dateFrom || !!dateTo || !!q;
  function resetFilters() {
    setStatus('pending');
    setDriver('');
    setHelper('');
    setDateFrom('');
    setDateTo('');
    setQ('');
  }

  const chips = (label: string, list: string[], value: string, onPick: (v: string) => void) => (
    <>
      <Text style={styles.filterLabel}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow} keyboardShouldPersistTaps="handled">
        {['', ...list].map((name) => {
          const on = value === name;
          return (
            <TouchableOpacity key={name || 'all'} onPress={() => onPick(name)} style={[styles.chip, on && styles.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{name || 'ทั้งหมด'}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </>
  );

  // ส่วนหัวเป็น element ไม่ใช่ฟังก์ชัน: ช่องค้นหาไม่ถูกสร้างใหม่ทุกครั้งที่พิมพ์ (คีย์บอร์ดไม่ปิดเอง)
  const header = (
    <View>
      <View style={styles.titleBar}>
        <Text style={styles.title}>งานจัดส่งของฉัน</Text>
        <Text style={styles.subtitle}>รายการสินค้าที่กำลังนำส่งโดย: {me}</Text>
      </View>
      <View style={styles.filterCard}>
        <TextInput
          style={styles.search}
          value={q}
          onChangeText={setQ}
          placeholder="ค้นหาเลขใบส่ง เลขหน้างาน ชื่องาน คนขับ"
          placeholderTextColor="#94a3b8"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="ค้นหางานจัดส่ง"
        />
        {search ? (
          <Text style={styles.searchNote}>ค้นทุกใบ ไม่ติดตัวกรองด้านล่าง · ใบที่ยังไม่ส่งขึ้นก่อน</Text>
        ) : (
          <>
            <View style={styles.statusRow}>
              {STATUS.map((o) => {
                const on = status === o.key;
                return (
                  <TouchableOpacity key={o.key} onPress={() => setStatus(o.key)} style={[styles.statusChip, on && styles.statusOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                    <Text style={[styles.statusText, on && { color: '#fff' }]}>{o.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {chips('คนขับ', drivers, driver, setDriver)}
            {chips('คนรถ', helpers, helper, setHelper)}
            <Text style={styles.filterLabel}>วันที่จัดส่ง</Text>
            <View style={styles.dateRow}>
              <View style={{ flex: 1 }}>
                <DateField value={dateFrom} onChange={setDateFrom} placeholder="ตั้งแต่" />
              </View>
              <View style={{ flex: 1 }}>
                <DateField value={dateTo} onChange={setDateTo} placeholder="ถึง" />
              </View>
            </View>
          </>
        )}
        {filtered && (
          <TouchableOpacity onPress={resetFilters} style={styles.resetBtn} accessibilityRole="button">
            <Text style={styles.resetText}>ล้างค่า</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={styles.countRow}>
        <Text style={styles.resultCount}>
          พบ {tasks.length} งาน{more ? ' (แสดงล่าสุด · ค้นหาหรือเลือกวันที่เพื่อดูใบเก่ากว่านี้)' : ''}
        </Text>
        {loading && <ActivityIndicator size="small" color="#334155" />}
      </View>
    </View>
  );

  function renderCard({ item: t }: { item: DeliveryTask }) {
    return (
      <View style={[styles.card, t.done && styles.cardDone]}>
        <View style={styles.cardTop}>
          <Text style={styles.site}>เลขหน้างาน {t.site}</Text>
          <View style={[styles.badge, t.done ? styles.badgeDone : styles.badgePending]}>
            <Text style={[styles.badgeText, { color: t.done ? '#059669' : '#b45309' }]}>{t.done ? 'เสร็จสิ้น' : 'กำลังจัดส่ง'}</Text>
          </View>
        </View>
        <Text style={styles.doRef}>
          ใบส่ง {t.deliveryNo}
          {t.round > 0 ? ' · รอบ ' + t.round : ''}
        </Text>
        {!!t.name && <Text style={styles.doName}>{t.name}</Text>}
        <Text style={styles.date}>วันที่จัดส่ง: {t.dateShow}</Text>
        <Text style={styles.detail}>
          <Text style={styles.detailLabel}>ผู้ส่ง/รถ: </Text>
          {t.sender || '-'}
        </Text>
        <Text style={styles.detail}>
          <Text style={styles.detailLabel}>ผู้รับหน้างาน: </Text>
          {t.receiver || '-'}
        </Text>
        <Text style={styles.qty}>
          รวม {t.totalItems} รายการ ({t.totalQty} ชิ้น)
        </Text>
        <TouchableOpacity
          style={[styles.btn, t.done && styles.btnDone]}
          onPress={() => router.push({ pathname: '/DriverConfirmItems', params: { do_no: t.deliveryNo, from: fromScreen } })}
          accessibilityRole="button"
        >
          <Text style={[styles.btnText, t.done && { color: '#475569' }]}>{t.done ? 'ดูประวัติการจัดส่ง' : 'ตรวจสอบหน้างาน'}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['left', 'right']}>
      <StatusBar barStyle="light-content" />
      <FlatList
        data={tasks}
        keyExtractor={(t, i) => t.deliveryNo + '|' + t.sender + '|' + t.receiver + '|' + i}
        renderItem={renderCard}
        ListHeaderComponent={header}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load(true);
            }}
            colors={['#334155']}
            tintColor="#334155"
          />
        }
        ListEmptyComponent={
          loading ? undefined : error ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>{error}</Text>
              <TouchableOpacity style={[styles.btn, { paddingHorizontal: 24 }]} onPress={() => load()} accessibilityRole="button">
                <Text style={styles.btnText}>ลองใหม่</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>{search ? 'ไม่พบงานที่ค้นหา' : 'ไม่มีงานจัดส่งในหมวดหมู่นี้'}</Text>
              <Text style={styles.emptyText}>{search ? 'ลองพิมพ์เลขใบส่งหรือเลขหน้างาน' : 'ลองเปลี่ยนตัวกรอง'}</Text>
            </View>
          )
        }
        contentContainerStyle={{ paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f4f7f9' },

  titleBar: { backgroundColor: '#334155', paddingHorizontal: 16, paddingVertical: 16 },
  title: { fontSize: 16, fontWeight: '800', color: '#fff' },
  subtitle: { fontSize: 12, color: 'rgba(255,255,255,0.8)', marginTop: 3 },

  filterCard: { backgroundColor: '#fff', margin: 14, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#e2e8f0' },
  search: { minHeight: 46, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 12, paddingHorizontal: 12, fontSize: 14, color: '#0f172a', backgroundColor: '#f8fafc' },
  searchNote: { marginTop: 8, fontSize: 12, color: '#64748b' },
  statusRow: { flexDirection: 'row', gap: 6, marginTop: 10 },
  statusChip: { flex: 1, alignItems: 'center', backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingVertical: 10 },
  statusOn: { backgroundColor: '#334155', borderColor: '#334155' },
  statusText: { fontSize: 12.5, fontWeight: '700', color: '#475569' },

  filterLabel: { fontSize: 12, color: '#64748b', fontWeight: '700', marginTop: 12, marginBottom: 6 },
  chipsRow: { gap: 6 },
  chip: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 50, paddingHorizontal: 13, paddingVertical: 8 },
  chipOn: { backgroundColor: '#ea580c', borderColor: '#ea580c' },
  chipText: { fontSize: 12.5, color: '#475569', fontWeight: '600' },
  chipTextOn: { color: '#fff' },
  dateRow: { flexDirection: 'row', gap: 8 },
  resetBtn: { alignSelf: 'flex-start', marginTop: 12, backgroundColor: '#f1f5f9', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 9 },
  resetText: { fontSize: 12.5, fontWeight: '700', color: '#475569' },

  countRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 14, marginBottom: 4 },
  resultCount: { flexShrink: 1, fontSize: 12.5, color: '#64748b', fontWeight: '600' },

  card: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', borderLeftWidth: 5, borderLeftColor: '#f59e0b', marginHorizontal: 14, marginTop: 12, padding: 14 },
  cardDone: { borderLeftColor: '#10b981', opacity: 0.85 },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  site: { flexShrink: 1, fontSize: 15, fontWeight: '800', color: '#1e293b' },
  badge: { borderRadius: 50, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1 },
  badgePending: { backgroundColor: '#fef3c7', borderColor: '#fde68a' },
  badgeDone: { backgroundColor: '#dcfce7', borderColor: '#a7f3d0' },
  badgeText: { fontSize: 11.5, fontWeight: '700' },
  doRef: { marginTop: 4, fontSize: 13, fontWeight: '700', color: '#475569' },
  doName: { fontSize: 12.5, color: '#64748b', lineHeight: 18 },
  date: { marginTop: 8, fontSize: 13, fontWeight: '700', color: '#c2410c' },
  detail: { fontSize: 13, color: '#334155', marginTop: 4, lineHeight: 19 },
  detailLabel: { fontWeight: '700', color: '#0f172a' },
  qty: { alignSelf: 'flex-start', marginTop: 10, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4, fontSize: 12, fontWeight: '700', color: '#475569', overflow: 'hidden' },

  btn: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#10b981', borderRadius: 10, minHeight: 46, marginTop: 12 },
  btnDone: { backgroundColor: '#f1f5f9' },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 14 },

  emptyBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60, paddingHorizontal: 24, gap: 6 },
  emptyTitle: { color: '#475569', fontSize: 15, fontWeight: '700' },
  emptyText: { color: '#64748b', fontSize: 13, textAlign: 'center' },
});
