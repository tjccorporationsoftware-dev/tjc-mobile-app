// ═══════════════════════════════════════════════════════════════
//  💰 แท็บ "เบิกค่าใช้จ่าย" (ข้าง จัดการแผนงาน) — ใบเบิกแยกจากรายงานประจำวัน
//  กล่องเบิกหน้าตา/การกรอกเหมือนฟอร์มรายงานเดิมทุกอย่าง (ค่าน้ำมันแยกรอบ · ที่พัก · อื่นๆ · สลิป/เอกสาร + ประเภท · รวม)
//  + ติ๊กเลือกงานในแผนที่ใบเบิกนี้ใช้จ่าย (เช่น ไปหลายหน้างานแต่เติมน้ำมันครั้งเดียว)
//  ข้อมูล: sales_visit_API_mobile.php action=expense_list / expense_save / expense_delete
//  (UI ของกล่องคัดลอกจาก app/(tabs)/write_report.tsx — แก้หน้าตาให้แก้ทั้ง 2 ที่)
// ═══════════════════════════════════════════════════════════════
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import axios from "axios";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import { useSafeAreaInsets } from "react-native-safe-area-context";

import { API_MODULES, IMG_BASE_URL } from "../constants/config";
import { OwnerGroupHead } from "./OwnerTag";
import { withPass } from "../service/salesFiles";

const SV_API = `${API_MODULES}/sales_visit_API_mobile.php`;
const PRIMARY = "#1d5fd6";

type Cat = "fuel" | "hotel" | "other";
type DocType = "slip" | "tax_invoice" | "receipt" | "other";
type Slot = "slip" | "doc";
const CATS: Cat[] = ["fuel", "hotel", "other"];
const CAT_LABEL: Record<Cat, string> = { fuel: "ค่าน้ำมัน", hotel: "ค่าที่พัก", other: "อื่นๆ" };
const CAT_ICON: Record<Cat, any> = { fuel: "gas-station", hotel: "office-building", other: "dots-horizontal" };
const ENTRY_LABEL: Record<Cat, string> = { fuel: "รอบ", hotel: "รายการที่", other: "รายการที่" };
const DOC_TYPES: { key: DocType; label: string }[] = [
  { key: "slip", label: "สลิปโอนเงิน" },
  { key: "tax_invoice", label: "ใบกำกับภาษี" },
  { key: "receipt", label: "ใบเสร็จรับเงิน" },
  { key: "other", label: "เอกสารอื่นๆ" },
];
const DOC_TYPE_LABEL = Object.fromEntries(DOC_TYPES.map((d) => [d.key, d.label])) as Record<DocType, string>;

interface PickedFile {
  uri: string;
  name: string;
  mimeType: string;
}
interface DocRow {
  key: number;
  type: DocType;
  files: PickedFile[];
}
interface SavedFile {
  file: string;
  type: DocType;
  name: string;
  slot: Slot;
}
type RowList = "slipRows" | "docRows";
interface Entry {
  key: number;
  amount: string;
  detail: string;
  slipRows: DocRow[];
  docRows: DocRow[];
  existing: SavedFile[];
}
type CatState = { enabled: boolean; entries: Entry[] };
type ExpState = Record<Cat, CatState>;

let seq = 0;
const newDocRow = (type: DocType = "slip"): DocRow => ({ key: ++seq, type, files: [] });
const newEntry = (init: Partial<Entry> = {}): Entry => ({
  key: ++seq,
  amount: "",
  detail: "",
  slipRows: [newDocRow()],
  docRows: [newDocRow()],
  existing: [],
  ...init,
});
const emptyState = (): ExpState => ({
  fuel: { enabled: false, entries: [newEntry()] },
  hotel: { enabled: false, entries: [newEntry()] },
  other: { enabled: false, entries: [newEntry()] },
});
const toNum = (v: any) => {
  const n = parseFloat(String(v ?? "").replace(/,/g, ""));
  return isNaN(n) ? 0 : n;
};
const isImageFile = (name: string) => /\.(jpe?g|png|gif|webp|heic|heif)$/i.test(name);
const fileExt = (name: string) => (name.split(".").pop() || "").toUpperCase();
const money = (n: number) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const thShort = (ymd: string) => {
  const [y, m, d] = String(ymd || "").split("-").map(Number);
  return y ? `${d}/${m}/${String(y + 543).slice(-2)}` : "";
};

export interface ExpensePlan {
  id: number;
  agency: string;
  who: string;
  place?: string;
}
interface Claim {
  id: number;
  no?: number; // เลขใบเบิกของวัน (เริ่ม 1 ใหม่ทุกวัน)
  who: string;
  date: string;
  data: Partial<Record<Cat, { amount: number; detail: string; files: SavedFile[] }[]>>;
  total: number;
  plan_ids: number[];
  plan_names: string[];
}

export function ExpenseClaimTab({
  userId,
  date,
  me,
  seesAll,
  focus,
  plans,
  onOpenPlan,
}: {
  onOpenPlan?: (planId: number, name: string) => void; // แตะงานในใบเบิก = เปิดรายละเอียดงานนั้น
  userId: string | number;
  date: string;
  me: string;
  seesAll: boolean;
  focus: string;
  plans: ExpensePlan[]; // งานในแผนของวันที่เลือก (ติ๊กได้เฉพาะของตัวเอง)
}) {
  const insets = useSafeAreaInsets(); // หัวฟอร์มเต็มจอไม่ทับรอยบาก/แถบสถานะ (ทุกรุ่น)
  const [rows, setRows] = useState<Claim[]>([]);
  // 🔒 งานที่อยู่ในใบเบิกแล้ว (plan id → ใบเบิก) · 1 หน้างาน = ใบเบิกเดียว
  const [used, setUsed] = useState<Record<number, { id: number; no: number; who: string; date: string }>>({});
  const [loading, setLoading] = useState(false);
  // ฟอร์มใบเบิก (id 0 = ใบใหม่)
  const [form, setForm] = useState<{ id: number; no?: number; pids: number[] } | null>(null);
  const [exp, setExp] = useState<ExpState>(emptyState);
  const [saving, setSaving] = useState(false);
  const [docTypePicker, setDocTypePicker] = useState<{ cat: Cat; entryKey: number; list: RowList; rowKey: number } | null>(null);

  const who = seesAll ? focus : me;
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get(SV_API, { params: { action: "expense_list", user_id: userId, date, who } });
      const claims: Claim[] = res.data?.status === "success" && Array.isArray(res.data.rows) ? res.data.rows : [];
      // API รุ่นเก่าบางครั้งไม่ส่ง `used` กลับมา จึงสร้างรายการที่ถูกใช้แล้ว
      // จากใบเบิกที่โหลดได้ด้วย เพื่อไม่ให้เลือกหน้างานเดิมซ้ำ
      const claimedPlans = claims.reduce<Record<number, { id: number; no: number; who: string; date: string }>>((acc, claim) => {
        (claim.plan_ids || []).forEach((planId) => {
          const id = Number(planId);
          if (id) acc[id] = { id: claim.id, no: Number(claim.no || claim.id), who: claim.who, date: claim.date };
        });
        return acc;
      }, {});
      const apiUsed = res.data?.status === "success" && res.data.used && !Array.isArray(res.data.used) ? res.data.used : {};
      setRows(claims);
      setUsed({ ...claimedPlans, ...apiUsed });
    } catch (e: any) {
      console.log("❌ expense_list:", e.response?.data || e.message);
    } finally {
      setLoading(false);
    }
  }, [userId, date, who]);
  useEffect(() => {
    load();
  }, [load]);

  const myPlans = useMemo(() => plans.filter((p) => p.who === me), [plans, me]);
  // งานนี้อยู่ในใบเบิกอื่นแล้ว? (ใบที่กำลังแก้ไม่นับ)
  const lockOf = (pid: number, formId: number) => {
    const u = used[pid];
    return u && u.id !== formId ? u : null;
  };
  const thDate = (d: string) => {
    const [y, m, dd] = (d || '').split('-');
    return y ? `${+dd}/${+m}/${(+y + 543) % 100}` : '';
  };
  const dayTotal = rows.reduce((s, r) => s + Number(r.total || 0), 0);
  const canWrite = !seesAll || !focus || focus === me;

  // ── เปิดฟอร์ม ──
  const openNew = () => {
    if (!myPlans.length)
      return Alert.alert("ยังไม่มีงานในแผน", "วันนี้ยังไม่มีงานในแผนของคุณ\nเพิ่มแผนงานที่แท็บจัดการแผนงานก่อน แล้วค่อยเบิก");
    setExp(emptyState());
    const free = myPlans.filter((p) => !lockOf(p.id, 0));
    if (!free.length) return Alert.alert("งานถูกเบิกครบแล้ว", "ทุกงานในแผนวันนี้อยู่ในใบเบิกแล้ว\n1 หน้างานอยู่ได้ใบเบิกเดียว");
    setForm({ id: 0, pids: free.map((p) => p.id) });
  };
  const openEdit = (c: Claim) => {
    const st = emptyState();
    CATS.forEach((cat) => {
      const list = c.data?.[cat] || [];
      if (!list.length) return;
      st[cat] = {
        enabled: true,
        entries: list.map((e) =>
          newEntry({
            amount: e.amount ? String(e.amount) : "",
            detail: e.detail || "",
            existing: e.files || [],
            slipRows: [],
            docRows: [],
          }),
        ),
      };
    });
    setExp(st);
    setForm({ id: c.id, no: c.no, pids: c.plan_ids });
  };
  const removeClaim = (c: Claim) =>
    Alert.alert("ลบใบเบิก", `ลบใบเบิกยอด ${money(c.total)} บาท?`, [
      { text: "ไม่", style: "cancel" },
      {
        text: "ลบ",
        style: "destructive",
        onPress: async () => {
          try {
            const fd = new FormData();
            fd.append("user_id", String(userId));
            fd.append("action", "expense_delete");
            fd.append("id", String(c.id));
            const res = await axios.post(SV_API, fd, { headers: { "Content-Type": "multipart/form-data" } });
            if (res.data?.status !== "success") return Alert.alert("แจ้งเตือน", res.data?.message || "ลบไม่สำเร็จ");
            load();
          } catch (e: any) {
            Alert.alert("แจ้งเตือน", e?.message || "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
          }
        },
      },
    ]);

  // ── ตัวจัดการกล่อง (ชุดเดียวกับฟอร์มรายงาน) ──
  const toggleCat = (cat: Cat) => setExp((p) => ({ ...p, [cat]: { ...p[cat], enabled: !p[cat].enabled } }));
  const updateEntry = (cat: Cat, entryKey: number, fn: (e: Entry) => Entry) =>
    setExp((p) => ({ ...p, [cat]: { ...p[cat], entries: p[cat].entries.map((e) => (e.key === entryKey ? fn(e) : e)) } }));
  const addEntry = (cat: Cat) => setExp((p) => ({ ...p, [cat]: { ...p[cat], entries: [...p[cat].entries, newEntry()] } }));
  const removeEntry = (cat: Cat, entryKey: number) =>
    setExp((p) => ({ ...p, [cat]: { ...p[cat], entries: p[cat].entries.filter((e) => e.key !== entryKey) } }));
  const addRow = (cat: Cat, entryKey: number, list: RowList) =>
    updateEntry(cat, entryKey, (e) => ({ ...e, [list]: [...e[list], newDocRow()] }));
  const removeRow = (cat: Cat, entryKey: number, list: RowList, rowKey: number) =>
    updateEntry(cat, entryKey, (e) => ({ ...e, [list]: e[list].filter((r) => r.key !== rowKey) }));
  const setRowType = (cat: Cat, entryKey: number, list: RowList, rowKey: number, type: DocType) =>
    updateEntry(cat, entryKey, (e) => ({ ...e, [list]: e[list].map((r) => (r.key === rowKey ? { ...r, type } : r)) }));
  const removePickedFile = (cat: Cat, entryKey: number, list: RowList, rowKey: number, idx: number) =>
    updateEntry(cat, entryKey, (e) => ({
      ...e,
      [list]: e[list].map((r) => (r.key === rowKey ? { ...r, files: r.files.filter((_, i) => i !== idx) } : r)),
    }));
  const removeExisting = (cat: Cat, entryKey: number, file: string) =>
    updateEntry(cat, entryKey, (e) => ({ ...e, existing: e.existing.filter((d) => d.file !== file) }));
  const pickRowFiles = async (cat: Cat, entryKey: number, list: RowList, rowKey: number) => {
    let added: PickedFile[] = [];
    try {
      if (list === "slipRows") {
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          quality: 0.2,
          allowsMultipleSelection: true,
          selectionLimit: 0,
        });
        if (result.canceled || !result.assets?.length) return;
        added = result.assets.map((a, i) => ({
          uri: a.uri,
          name: a.fileName || `slip_${Date.now()}_${i}.jpg`,
          mimeType: a.mimeType || "image/jpeg",
        }));
      } else {
        const res = await DocumentPicker.getDocumentAsync({ type: ["image/*", "application/pdf"], multiple: true, copyToCacheDirectory: true });
        if (res.canceled || !res.assets?.length) return;
        added = res.assets.map((a) => {
          const name = a.name || `file_${Date.now()}.jpg`;
          return { uri: a.uri, name, mimeType: a.mimeType || (name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/jpeg") };
        });
      }
    } catch {
      return Alert.alert("เกิดข้อผิดพลาด", "ไม่สามารถเลือกไฟล์นี้ได้ กรุณาลองใหม่");
    }
    updateEntry(cat, entryKey, (e) => ({
      ...e,
      [list]: e[list].map((r) => (r.key === rowKey ? { ...r, files: [...r.files, ...added] } : r)),
    }));
  };
  const formTotal = CATS.reduce(
    (sum, cat) => (exp[cat].enabled ? sum + exp[cat].entries.reduce((s, e) => s + toNum(e.amount), 0) : sum),
    0,
  );

  // ── บันทึก ──
  const save = async () => {
    if (!form) return;
    if (!form.pids.length) return Alert.alert("แจ้งเตือน", "กรุณาติ๊กเลือกงานที่ใบเบิกนี้ใช้จ่ายอย่างน้อย 1 งาน");
    if (formTotal <= 0) return Alert.alert("แจ้งเตือน", "กรุณาติ๊กหมวดและกรอกยอดเงินอย่างน้อย 1 รายการ");
    const badOther = exp.other.enabled && exp.other.entries.some((e) => toNum(e.amount) > 0 && !e.detail.trim());
    if (badOther) return Alert.alert("แจ้งเตือน", "ค่าใช้จ่ายอื่นๆ กรุณากรอกรายละเอียด");
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append("user_id", String(userId));
      fd.append("action", "expense_save");
      if (form.id) fd.append("id", String(form.id));
      fd.append("date", date);
      fd.append("plan_ids", JSON.stringify(form.pids));
      const data: Record<string, any[]> = {};
      CATS.forEach((cat) => {
        if (!exp[cat].enabled) return;
        data[cat] = exp[cat].entries.map((e, i) => {
          (["slipRows", "docRows"] as RowList[]).forEach((list) =>
            e[list].forEach((r) =>
              r.files.forEach((f) => {
                fd.append("exp_file[]", { uri: f.uri, name: f.name, type: f.mimeType } as any);
                fd.append("exp_ref[]", `${cat}|${i}|${list === "slipRows" ? "slip" : "doc"}|${r.type}`);
              }),
            ),
          );
          return { amount: e.amount, detail: e.detail, keep: e.existing };
        });
      });
      fd.append("data", JSON.stringify(data));
      const res = await axios.post(SV_API, fd, { headers: { "Content-Type": "multipart/form-data" } });
      if (res.data?.status !== "success") return Alert.alert("แจ้งเตือน", res.data?.message || "บันทึกใบเบิกไม่สำเร็จ");
      setForm(null);
      load();
      Alert.alert("สำเร็จ", "บันทึกใบเบิกเรียบร้อย");
    } catch (e: any) {
      console.log("❌ expense_save:", e.response?.data || e.message);
      Alert.alert("แจ้งเตือน", "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  // ── ส่วนแสดงผลกล่อง (เหมือนฟอร์มรายงาน) ──
  const openUpload = (file: string) => Linking.openURL(withPass(`${IMG_BASE_URL}/${encodeURIComponent(file)}`));
  const renderThumb = (key: string, o: { uri?: string; name: string; onOpen?: () => void; onRemove?: () => void }) => (
    <View key={key} style={s.slipThumbWrap}>
      <TouchableOpacity activeOpacity={0.8} onPress={o.onOpen} disabled={!o.onOpen}>
        {o.uri && isImageFile(o.name) ? (
          <Image source={{ uri: o.uri }} style={s.slipThumb} />
        ) : (
          <View style={[s.slipThumb, s.fileThumb]}>
            <Ionicons name="document-text" size={22} color="#dc2626" />
            <Text style={s.fileThumbExt} numberOfLines={1}>
              {fileExt(o.name)}
            </Text>
          </View>
        )}
      </TouchableOpacity>
      {o.onRemove && (
        <TouchableOpacity style={s.slipThumbDel} onPress={o.onRemove} hitSlop={8}>
          <Ionicons name="close" size={12} color="#fff" />
        </TouchableOpacity>
      )}
    </View>
  );
  const renderRowSection = (cat: Cat, entry: Entry, list: RowList) => {
    const isSlip = list === "slipRows";
    const rows2 = entry[list];
    const existing = entry.existing.filter((d) => (d.slot === "slip") === isSlip);
    return (
      <View style={s.secWrap}>
        <View style={s.secHead}>
          <View style={s.docBoxTitleRow}>
            <Ionicons name={isSlip ? "receipt" : "attach"} size={15} color="#34506b" />
            <Text style={s.docBoxTitle}>{isSlip ? "สลิป" : "แนบเอกสาร"}</Text>
          </View>
          <TouchableOpacity style={s.secAddBtn} onPress={() => addRow(cat, entry.key, list)}>
            <Text style={s.secAddBtnText}>{isSlip ? "+ เพิ่มสลิป" : "+ เพิ่มเอกสาร"}</Text>
          </TouchableOpacity>
        </View>
        {existing.length > 0 && (
          <View style={s.thumbWrap}>
            {existing.map((d) =>
              renderThumb(`doc-${d.file}`, {
                uri: withPass(`${IMG_BASE_URL}/${encodeURIComponent(d.file)}`),
                name: d.file,
                onOpen: () => openUpload(d.file),
                onRemove: () => removeExisting(cat, entry.key, d.file),
              }),
            )}
          </View>
        )}
        {rows2.length > 0 && (
          <View style={s.docRowsWrap}>
            {rows2.map((row) => {
              const n = row.files.length;
              return (
                <View key={row.key} style={{ gap: 8 }}>
                  <View style={s.docRow}>
                    <TouchableOpacity style={s.docTypeSelect} onPress={() => setDocTypePicker({ cat, entryKey: entry.key, list, rowKey: row.key })}>
                      <Text style={s.docTypeText} numberOfLines={1}>
                        {DOC_TYPE_LABEL[row.type]}
                      </Text>
                      <Ionicons name="chevron-down" size={16} color="#34506b" />
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.docPick, n > 0 && s.docPickActive]} onPress={() => pickRowFiles(cat, entry.key, list, row.key)}>
                      <Ionicons name={n > 0 ? "add-circle" : "cloud-upload-outline"} size={16} color={n > 0 ? "#166534" : "#34506b"} />
                      <Text style={[s.docPickText, n > 0 && { color: "#166534" }]} numberOfLines={1}>
                        {n === 0 ? (isSlip ? "เลือกสลิป" : "เลือกไฟล์") : `เลือกแล้ว ${n} ไฟล์ · กดเพื่อเพิ่ม`}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={s.docDelBtn} onPress={() => removeRow(cat, entry.key, list, row.key)}>
                      <Ionicons name="trash" size={16} color="#dc2626" />
                    </TouchableOpacity>
                  </View>
                  {n > 0 && (
                    <View style={s.thumbWrap}>
                      {row.files.map((f, i) =>
                        renderThumb(`${row.key}-${i}`, { uri: f.uri, name: f.name, onRemove: () => removePickedFile(cat, entry.key, list, row.key, i) }),
                      )}
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </View>
    );
  };
  const renderEntry = (cat: Cat, entry: Entry, idx: number) => (
    <View key={entry.key} style={s.entryBox}>
      <View style={s.entryHead}>
        <Text style={s.entryTitle}>
          {ENTRY_LABEL[cat]} {idx + 1}
        </Text>
        <TouchableOpacity style={s.entryDelBtn} onPress={() => removeEntry(cat, entry.key)} hitSlop={6}>
          <Ionicons name="trash" size={15} color="#0b2540" />
        </TouchableOpacity>
      </View>
      {cat === "other" && (
        <TextInput
          style={s.expInput}
          placeholder="รายละเอียด"
          placeholderTextColor="#8796a5"
          value={entry.detail}
          onChangeText={(t) => updateEntry(cat, entry.key, (e) => ({ ...e, detail: t }))}
        />
      )}
      <TextInput
        style={s.expInput}
        placeholder="บาท"
        placeholderTextColor="#8796a5"
        keyboardType="decimal-pad"
        value={entry.amount}
        onChangeText={(t) => updateEntry(cat, entry.key, (e) => ({ ...e, amount: t }))}
      />
      {renderRowSection(cat, entry, "slipRows")}
      {renderRowSection(cat, entry, "docRows")}
    </View>
  );
  const currentPickerType = docTypePicker
    ? exp[docTypePicker.cat].entries.find((e) => e.key === docTypePicker.entryKey)?.[docTypePicker.list].find((r) => r.key === docTypePicker.rowKey)
        ?.type
    : undefined;

  // ── รายการใบเบิกของวัน ──
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
        <View style={s.headCard}>
          <View style={{ flex: 1 }}>
            <Text style={s.headTitle}>เบิกค่าใช้จ่ายวันที่ {thShort(date)}</Text>
            <Text style={s.headSub}>
              {rows.length} ใบ{seesAll && focus ? ` · ${focus}` : seesAll ? " · ทุกคน" : ""}
            </Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={s.headSumLabel}>รวม</Text>
            <Text style={s.headSum}>{money(dayTotal)} บาท</Text>
          </View>
        </View>
        {canWrite && (
          <TouchableOpacity style={s.addBtn} onPress={openNew}>
            <Ionicons name="add-circle" size={20} color="#fff" />
            <Text style={s.addBtnText}>เพิ่มใบเบิก</Text>
          </TouchableOpacity>
        )}
        {!loading && rows.length === 0 && (
          <View style={s.empty}>
            <Ionicons name="receipt-outline" size={36} color="#94a3b8" />
            <Text style={s.emptyText}>ยังไม่มีใบเบิกในวันนี้</Text>
          </View>
        )}
        {/* แยกกลุ่มตามผู้เบิก (เหมือนหน้าเว็บ): หัวกลุ่ม = ชื่อ · ขวา = จำนวนใบ + ยอดรวมของคนนั้น · ของฉันขึ้นก่อน */}
        {Array.from(new Set(rows.map((c) => c.who)))
          .sort((a, b) => Number(b === me) - Number(a === me))
          .map((w) => {
            const list = rows.filter((c) => c.who === w);
            return (
              <View key={`g-${w}`}>
                <OwnerGroupHead
                  name={w}
                  badge={w === me ? "ของฉัน" : undefined}
                  right={`${list.length} ใบ · ${money(list.reduce((sum, c) => sum + (Number(c.total) || 0), 0))} บาท`}
                />
                {list.map((c) => {
          const mine = c.who === me;
          const files = CATS.flatMap((cat) => (c.data?.[cat] || []).flatMap((e) => e.files || []));
          return (
            <View key={c.id} style={s.claimCard}>
              <View style={s.claimHead}>
                <Ionicons name="receipt" size={18} color="#e17055" />
                <Text style={s.claimTitle}>ใบเบิก #{c.no || c.id}</Text>
                <Text style={s.claimTotal}>{money(c.total)} บาท</Text>
              </View>

              {CATS.map((cat) =>
                (c.data?.[cat] || []).map((e, i) => (
                  <Text key={`${cat}-${i}`} style={s.claimLine}>
                    • {CAT_LABEL[cat]} {ENTRY_LABEL[cat]} {i + 1}
                    {e.detail ? ` (${e.detail})` : ""}: {money(e.amount)} บาท
                    {e.files?.length ? ` · ${e.files.length} ไฟล์` : ""}
                  </Text>
                )),
              )}
              {/* 🧾 งานที่ใบเบิกนี้ใช้จ่าย — รายการเลขลำดับ + สถานที่ · หัวบอกจำนวนงาน + เฉลี่ยต่องาน */}
              <View style={s.jobsBox}>
                <View style={s.jobsHead}>
                  <Ionicons name="briefcase" size={14} color={PRIMARY} />
                  <Text style={s.jobsTitle}>ใช้จ่ายให้ {c.plan_names.length} งาน</Text>
                  {c.plan_names.length > 1 && (
                    <Text style={s.jobsAvg}>เฉลี่ยงานละ {money(c.total / c.plan_names.length)} บาท</Text>
                  )}
                </View>
                {c.plan_names.map((n, i) => {
                  const plan = plans.find((p) => p.id === c.plan_ids[i]);
                  const pid = c.plan_ids[i];
                  return (
                    <TouchableOpacity
                      key={`${c.id}-${i}`}
                      style={[s.jobRow, i > 0 && s.jobRowLine]}
                      activeOpacity={0.6}
                      disabled={!onOpenPlan}
                      onPress={() => onOpenPlan?.(pid, n)}
                    >
                      <View style={s.jobNo}>
                        <Text style={s.jobNoText}>{i + 1}</Text>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.jobName} numberOfLines={1}>
                          {n || "-"}
                        </Text>
                        {!!plan?.place && (
                          <Text style={s.jobPlace} numberOfLines={1}>
                            📍 {plan.place}
                          </Text>
                        )}
                      </View>
                      {/* แตะ = ดูรายละเอียดงาน (รายงานประจำวัน / แผนงาน) */}
                      {onOpenPlan ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                          <Text style={{ fontSize: 12, color: PRIMARY, fontWeight: "700" }}>รายละเอียด</Text>
                          <Ionicons name="chevron-forward" size={16} color={PRIMARY} />
                        </View>
                      ) : (
                        <Ionicons name="checkmark-circle" size={18} color="#16a34a" />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
              {files.length > 0 && (
                <View style={[s.thumbWrap, { marginTop: 8 }]}>
                  {files.map((f) => renderThumb(`c${c.id}-${f.file}`, { uri: withPass(`${IMG_BASE_URL}/${encodeURIComponent(f.file)}`), name: f.file, onOpen: () => openUpload(f.file) }))}
                </View>
              )}
              {mine && (
                <View style={s.claimActions}>
                  <TouchableOpacity style={s.actBtn} onPress={() => openEdit(c)}>
                    <Ionicons name="create-outline" size={15} color={PRIMARY} />
                    <Text style={s.actText}>แก้ไข</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={s.actBtn} onPress={() => removeClaim(c)}>
                    <Ionicons name="trash-outline" size={15} color="#dc2626" />
                    <Text style={[s.actText, { color: "#dc2626" }]}>ลบ</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
                })}
              </View>
            );
          })}
      </ScrollView>

      {/* ── ฟอร์มใบเบิก (เต็มจอ) ── */}
      <Modal visible={!!form} animationType="slide" onRequestClose={() => setForm(null)}>
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: "#eef1f4" }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          <View style={[s.formHead, { paddingTop: insets.top + 12 }]}>
            <TouchableOpacity onPress={() => setForm(null)} hitSlop={10}>
              <Ionicons name="arrow-back" size={24} color="#0b2540" />
            </TouchableOpacity>
            <Text style={s.formTitle}>{form?.id ? `แก้ไขใบเบิก #${form.no || form.id}` : "เพิ่มใบเบิก"}</Text>
          </View>
          {form && (
            <ScrollView contentContainerStyle={{ padding: 15, paddingBottom: 60 + insets.bottom }} keyboardShouldPersistTaps="handled">
              {/* งานที่ใบเบิกนี้ใช้จ่าย */}
              <View style={[s.card, { marginBottom: 15 }]}>
                <View style={s.sectionHeader}>
                  <Ionicons name="briefcase-outline" size={20} color={PRIMARY} />
                  <Text style={[s.sectionTitle, { flex: 1 }]}> ใช้จ่ายให้งานไหนบ้าง ({form.pids.length})</Text>
                  <TouchableOpacity
                    onPress={() => {
                      const free = myPlans.filter((p) => !lockOf(p.id, form.id)).map((p) => p.id);
                      setForm({ ...form, pids: free.every((id) => form.pids.includes(id)) ? [] : free });
                    }}
                  >
                    <Text style={s.pickAll}>
                      {myPlans.filter((p) => !lockOf(p.id, form.id)).every((p) => form.pids.includes(p.id)) ? "ไม่เลือกเลย" : "เลือกทั้งหมด"}
                    </Text>
                  </TouchableOpacity>
                </View>
                <Text style={s.pickHint}>ไปหลายหน้างานแต่จ่ายครั้งเดียว (เช่น เติมน้ำมัน) = ติ๊กทุกงานที่ใช้ร่วมกัน</Text>
                {/* หัวกลุ่มเจ้าของงาน (เหมือนหน้าเว็บ) · แอปเลือกได้เฉพาะงานของตัวเอง = กลุ่มเดียว */}
                {myPlans.length > 0 && (
                  <OwnerGroupHead name={me} badge="ผู้เบิก" right={`เลือก ${form.pids.filter((id) => myPlans.some((p) => p.id === id)).length}/${myPlans.filter((p) => !lockOf(p.id, form.id)).length}`} />
                )}
                {myPlans.map((p) => {
                  const on = form.pids.includes(p.id);
                  const lk = lockOf(p.id, form.id); // อยู่ในใบเบิกอื่นแล้ว → เลือกไม่ได้ (ติ๊กค้างจากข้อมูลเก่า = เอาออกได้อย่างเดียว)
                  return (
                    <TouchableOpacity
                      key={p.id}
                      disabled={!!lk && !on}
                      style={[s.pickRow, on && s.pickRowOn, !!lk && !on && s.pickRowLock, !!lk && on && s.pickRowClash]}
                      onPress={() => setForm({ ...form, pids: on ? form.pids.filter((x) => x !== p.id) : [...form.pids, p.id] })}
                    >
                      <Ionicons name={lk && !on ? "lock-closed" : on ? "checkbox" : "square-outline"} size={22} color={lk ? (on ? "#dc2626" : "#94a3b8") : on ? "#2563eb" : "#4a6178"} />
                      <View style={{ flex: 1 }}>
                        <Text style={s.pickName} numberOfLines={1}>
                          {p.agency}
                        </Text>
                        {!!p.place && (
                          <Text style={s.pickPlace} numberOfLines={1}>
                            📍 {p.place}
                          </Text>
                        )}
                        {!!lk && (
                          <Text style={[s.pickLock, on && { color: "#dc2626" }]} numberOfLines={2}>
                            ทำรายการแล้ว · ใบเบิก #{lk.no} ของ {lk.who} ({thDate(lk.date)}){on ? " · เอาติ๊กออกก่อนบันทึก" : ""}
                          </Text>
                        )}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* กล่องเบิกค่าใช้จ่าย — เหมือนฟอร์มรายงานเดิม */}
              <View style={s.card}>
                <View style={s.sectionHeader}>
                  <Ionicons name="receipt-outline" size={20} color="#e17055" />
                  <Text style={s.sectionTitle}> เบิกค่าใช้จ่าย</Text>
                </View>
                {CATS.map((cat) => (
                  <View key={cat} style={[s.expCard, exp[cat].enabled && s.expCardActive]}>
                    <TouchableOpacity style={s.expCardHeader} onPress={() => toggleCat(cat)} activeOpacity={0.7}>
                      <Ionicons name={exp[cat].enabled ? "checkbox" : "square-outline"} size={22} color={exp[cat].enabled ? "#2563eb" : "#4a6178"} />
                      <MaterialCommunityIcons name={CAT_ICON[cat]} size={18} color="#0b2540" />
                      <Text style={s.expCardTitle}>{CAT_LABEL[cat]}</Text>
                    </TouchableOpacity>
                    {exp[cat].enabled && (
                      <View style={s.expCardBody}>
                        {exp[cat].entries.map((e, i) => renderEntry(cat, e, i))}
                        <TouchableOpacity style={s.addEntryBtn} onPress={() => addEntry(cat)} activeOpacity={0.7}>
                          <Ionicons name="add-circle" size={22} color="#2563eb" />
                          <Text style={s.addEntryBtnText}>{cat === "fuel" ? "เพิ่มรอบ" : "เพิ่มรายการ"}</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                ))}
                <LinearGradient colors={["#0047b3", "#0a84ff"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.totalBar}>
                  <Text style={s.totalBarText}>รวม:</Text>
                  <Text style={s.totalBarAmount}>{money(formTotal)}</Text>
                  <Text style={s.totalBarText}>บาท</Text>
                </LinearGradient>
              </View>

              <TouchableOpacity style={[s.saveBtn, saving && { opacity: 0.6 }]} onPress={save} disabled={saving}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.saveText}>บันทึกใบเบิก</Text>}
              </TouchableOpacity>
            </ScrollView>
          )}

          {/* 📎 เลือกประเภทเอกสาร (อยู่ใน Modal ฟอร์ม — iOS เปิด Modal ซ้อนได้เมื่ออยู่ในต้นไม้เดียวกัน) */}
          <Modal visible={!!docTypePicker} transparent animationType="fade" onRequestClose={() => setDocTypePicker(null)}>
            <Pressable style={s.docTypeOverlay} onPress={() => setDocTypePicker(null)}>
              <View style={s.docTypeSheet}>
                <Text style={s.docTypeSheetTitle}>ประเภทเอกสาร</Text>
                {DOC_TYPES.map((opt) => {
                  const active = currentPickerType === opt.key;
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      style={s.docTypeOption}
                      onPress={() => {
                        if (docTypePicker) setRowType(docTypePicker.cat, docTypePicker.entryKey, docTypePicker.list, docTypePicker.rowKey, opt.key);
                        setDocTypePicker(null);
                      }}
                    >
                      <Text style={[s.docTypeOptionText, active && { color: "#2563eb", fontWeight: "700" }]}>{opt.label}</Text>
                      {active && <Ionicons name="checkmark" size={18} color="#2563eb" />}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </Pressable>
          </Modal>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  // รายการใบเบิก
  headCard: { flexDirection: "row", alignItems: "center", backgroundColor: "#fff", borderRadius: 14, padding: 14, borderWidth: 1, borderColor: "#e2e8f0" },
  headTitle: { fontSize: 16, fontWeight: "800", color: "#0b2540" },
  headSub: { fontSize: 12, color: "#64748b", marginTop: 2 },
  headSumLabel: { fontSize: 11, color: "#64748b" },
  headSum: { fontSize: 18, fontWeight: "900", color: "#e17055" },
  addBtn: { marginTop: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: PRIMARY, borderRadius: 12, paddingVertical: 12 },
  addBtnText: { color: "#fff", fontSize: 15, fontWeight: "800" },
  empty: { alignItems: "center", paddingVertical: 40, gap: 8 },
  emptyText: { color: "#64748b" },
  claimCard: { marginTop: 10, backgroundColor: "#fff", borderRadius: 14, padding: 12, borderWidth: 1, borderColor: "#e2e8f0" },
  claimHead: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 },
  claimTitle: { fontSize: 15, fontWeight: "800", color: "#0b2540" },
  claimWho: { fontSize: 12, color: "#64748b" },
  claimTotal: { marginLeft: "auto", fontSize: 16, fontWeight: "900", color: "#0b2540" },
  claimLine: { fontSize: 13, color: "#334155", marginTop: 2 },
  coverLabel: { marginTop: 8, fontSize: 12, fontWeight: "700", color: "#475569" },
  // รายการงานที่ใบเบิกใช้จ่าย
  jobsBox: { marginTop: 10, borderRadius: 12, borderWidth: 1, borderColor: "#dbe7fb", backgroundColor: "#f5f9ff", overflow: "hidden" },
  jobsHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: "#e8f0fe",
    borderBottomWidth: 1,
    borderBottomColor: "#dbe7fb",
  },
  jobsTitle: { fontSize: 13, fontWeight: "800", color: "#1e3a8a" },
  jobsAvg: { marginLeft: "auto", fontSize: 11, fontWeight: "700", color: "#475569" },
  jobRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: "#fff" },
  jobRowLine: { borderTopWidth: 1, borderTopColor: "#eef2f7" },
  jobNo: { width: 22, height: 22, borderRadius: 11, backgroundColor: PRIMARY, alignItems: "center", justifyContent: "center" },
  jobNoText: { color: "#fff", fontSize: 11, fontWeight: "900" },
  jobName: { fontSize: 14, fontWeight: "700", color: "#0b2540" },
  jobPlace: { fontSize: 11, color: "#64748b", marginTop: 1 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  chip: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "#eef4ff", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, maxWidth: "100%" },
  chipText: { fontSize: 12, color: "#1e3a8a", flexShrink: 1 },
  claimActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 8 },
  actBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: "#f1f5f9" },
  actText: { fontSize: 13, fontWeight: "700", color: PRIMARY },
  // ฟอร์ม
  formHead: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 12, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#e3e9f0" },
  formTitle: { fontSize: 18, fontWeight: "800", color: "#0b2540" },
  pickAll: { color: PRIMARY, fontWeight: "800", fontSize: 13 },
  pickHint: { fontSize: 12, color: "#64748b", marginBottom: 8 },
  pickRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: "#e3e9f0", marginBottom: 6, backgroundColor: "#fff" },
  pickRowLock: { opacity: 0.6, backgroundColor: "#f8fafc" },
  pickRowClash: { borderColor: "#fca5a5", backgroundColor: "#fef2f2" },
  pickLock: { color: "#b45309", fontSize: 12, fontWeight: "600", marginTop: 2 },
  pickRowOn: { borderColor: "#2563eb", backgroundColor: "#eef1f4" },
  pickName: { fontSize: 14, fontWeight: "700", color: "#0b2540" },
  pickPlace: { fontSize: 12, color: "#64748b", marginTop: 1 },
  saveBtn: { marginTop: 20, backgroundColor: "#16a34a", borderRadius: 15, padding: 16, alignItems: "center" },
  saveText: { color: "#fff", fontSize: 18, fontWeight: "bold" },
  // ── กล่องเบิก (คัดลอกสไตล์จาก write_report.tsx) ──
  card: { backgroundColor: "white", padding: 15, borderRadius: 20, elevation: 3, shadowOpacity: 0.1 },
  sectionHeader: { flexDirection: "row", alignItems: "center", marginBottom: 10 },
  sectionTitle: { fontWeight: "bold", fontSize: 16, color: "#34506b" },
  expCard: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#e3e9f0", borderRadius: 14, padding: 14, marginBottom: 12 },
  expCardActive: { backgroundColor: "#eef1f4", borderColor: "#2563eb", borderLeftWidth: 4 },
  expCardHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  expCardTitle: { fontWeight: "bold", fontSize: 15, color: "#0b2540" },
  expCardBody: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: "#e8edf3", gap: 10 },
  expInput: { borderWidth: 1, borderColor: "#e3e9f0", borderRadius: 12, paddingHorizontal: 12, height: 46, fontSize: 15, backgroundColor: "#fff", color: "#0b2540" },
  entryBox: { borderWidth: 1, borderColor: "#d6e2ee", borderStyle: "dashed", borderRadius: 12, padding: 12, gap: 10, backgroundColor: "#fff" },
  entryHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  entryTitle: { fontWeight: "800", color: "#1d5fd6", fontSize: 14 },
  entryDelBtn: { width: 32, height: 28, borderRadius: 4, borderWidth: 1, borderColor: "#4a6178", backgroundColor: "#eef2f6", alignItems: "center", justifyContent: "center" },
  secWrap: { gap: 8 },
  secHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  secAddBtn: { borderWidth: 1, borderColor: "#8796a5", borderStyle: "dashed", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: "#fff" },
  secAddBtnText: { fontSize: 12, fontWeight: "700", color: "#1d5fd6" },
  addEntryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 16, borderWidth: 2, borderColor: "#3b82f6", borderStyle: "dashed", borderRadius: 14, backgroundColor: "#eef1f4" },
  addEntryBtnText: { fontSize: 16, fontWeight: "700", color: "#2563eb" },
  thumbWrap: { flexDirection: "row", flexWrap: "wrap", gap: 10, paddingTop: 4 },
  fileThumb: { alignItems: "center", justifyContent: "center", backgroundColor: "#fef2f2" },
  fileThumbExt: { fontSize: 9, fontWeight: "700", color: "#dc2626" },
  slipThumbWrap: { width: 64, height: 64 },
  slipThumb: { width: 64, height: 64, borderRadius: 10, backgroundColor: "#e3e9f0", borderWidth: 1, borderColor: "#d6e2ee" },
  slipThumbDel: { position: "absolute", top: -6, right: -6, width: 20, height: 20, borderRadius: 10, backgroundColor: "#dc2626", alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#fff" },
  docBoxTitleRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  docBoxTitle: { fontSize: 13, fontWeight: "600", color: "#4a6178" },
  docRowsWrap: { borderWidth: 1, borderColor: "#d6e2ee", borderStyle: "dashed", borderRadius: 10, padding: 8, gap: 8 },
  docRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  docTypeSelect: { width: 122, height: 42, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 10, borderWidth: 1, borderColor: "#e3e9f0", borderRadius: 10, backgroundColor: "#fff" },
  docTypeText: { fontSize: 13, color: "#0b2540", flex: 1 },
  docPick: { flex: 1, height: 42, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, borderRadius: 8, backgroundColor: "#eef2f6" },
  docPickActive: { backgroundColor: "#dcfce7" },
  docPickText: { fontSize: 13, color: "#34506b", flex: 1, fontWeight: "600" },
  docDelBtn: { width: 36, height: 36, borderRadius: 8, backgroundColor: "#fee2e2", alignItems: "center", justifyContent: "center" },
  totalBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, paddingVertical: 16, borderRadius: 14, marginTop: 4 },
  totalBarText: { color: "#fff", fontWeight: "800", fontSize: 16 },
  totalBarAmount: { color: "#fff", fontWeight: "800", fontSize: 18 },
  docTypeOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", padding: 30 },
  docTypeSheet: { backgroundColor: "#fff", borderRadius: 16, paddingVertical: 8 },
  docTypeSheetTitle: { fontWeight: "bold", fontSize: 15, color: "#34506b", paddingHorizontal: 18, paddingVertical: 10 },
  docTypeOption: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 14, paddingHorizontal: 18, borderTopWidth: 1, borderTopColor: "#eef2f6" },
  docTypeOptionText: { fontSize: 15, color: "#0b2540" },
});
