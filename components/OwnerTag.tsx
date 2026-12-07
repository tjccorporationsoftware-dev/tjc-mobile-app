import React from "react";
import { StyleSheet, Text, View } from "react-native";

// ป้ายเจ้าของงาน / ผู้เบิก (เหมือนหน้าเว็บ sales_visit_map.php): วงกลมอักษรย่อ + ชื่อ · งานของตัวเอง = ป้ายเขียว "ของฉัน"
// สีวงกลมคงที่ตามชื่อ → คนเดียวกันได้สีเดียวกันทุกการ์ด

const COLORS = ["#0f766e", "#7c3aed", "#1d5fd6", "#c2410c", "#be185d", "#047857", "#4338ca", "#b45309", "#0369a1", "#9333ea"];

function colorOf(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return COLORS[Math.abs(h) % COLORS.length];
}

// อักษรย่อ: ตัดคำนำหน้า [ทีม] และชื่อเล่นในวงเล็บ → ตัวแรกของชื่อ + ตัวแรกของนามสกุล
function initials(name: string) {
  const p = name.replace(/^\[ทีม\]\s*/, "").replace(/[\(\[].*?[\)\]]/g, " ").trim().split(/\s+/);
  return (p[0] ? p[0].charAt(0) : "?") + (p[1] ? p[1].charAt(0) : "");
}

export default function OwnerTag({ name, me, big, label }: { name?: string | null; me?: string | null; big?: boolean; label?: string }) {
  if (!name) return null;
  const size = big ? 26 : 20;
  return (
    <View style={s.row}>
      <View style={[s.tag, big && s.tagBig]} accessibilityLabel={`เป็นงานของ ${name}`}>
        <View style={[s.av, { width: size, height: size, borderRadius: size / 2, backgroundColor: colorOf(name) }]}>
          <Text style={[s.avText, big && { fontSize: 10.5 }]}>{initials(name)}</Text>
        </View>
        <Text style={[s.name, big && { fontSize: 13.5 }]} numberOfLines={1}>
          {name}
        </Text>
        {!!me && name === me && <Text style={s.mine}>ของฉัน</Text>}
      </View>
      {!!label && <Text style={s.label}>{label}</Text>}
    </View>
  );
}

// หัวกลุ่มตาม user (แบบหน้าแผนงาน / หน้าเว็บ): วงกลมอักษรย่อ + ชื่อ ตรงกลาง · badge เขียว (เช่น "ของฉัน") · ข้อความขวา (เช่น "2 ใบ · 1,200.00 บาท")
export function OwnerGroupHead({ name, badge, right }: { name: string; badge?: string; right?: string }) {
  return (
    <View style={s.gh}>
      <View style={s.ghMid}>
        <View style={[s.av, { width: 26, height: 26, borderRadius: 13, backgroundColor: colorOf(name) }]}>
          <Text style={[s.avText, { fontSize: 10.5 }]}>{initials(name)}</Text>
        </View>
        <Text style={s.ghName} numberOfLines={1}>
          {name}
        </Text>
        {!!badge && <Text style={s.mine}>{badge}</Text>}
      </View>
      {!!right && <Text style={s.ghRight}>{right}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  gh: { flexDirection: "row", alignItems: "center", minHeight: 32, marginTop: 6, marginBottom: 8, paddingHorizontal: 2, gap: 8 },
  ghMid: { flex: 1, flexDirection: "row", alignItems: "center", gap: 7, minWidth: 0 },
  ghName: { color: "#0b2540", fontSize: 14, fontWeight: "700", flexShrink: 1 },
  ghRight: { color: "#4a6178", fontSize: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%" },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    paddingLeft: 2,
    paddingRight: 9,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "#eef4ff",
    borderWidth: 1,
    borderColor: "#c7dafc",
    flexShrink: 1,
  },
  tagBig: { paddingLeft: 3, paddingRight: 11, paddingVertical: 3 },
  av: { alignItems: "center", justifyContent: "center" },
  avText: { color: "#fff", fontSize: 9, fontWeight: "700" },
  name: { color: "#1e3a8a", fontSize: 12, fontWeight: "700", flexShrink: 1 },
  mine: { color: "#fff", backgroundColor: "#16a34a", fontSize: 10, fontWeight: "700", paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, overflow: "hidden" },
  label: { color: "#6b7c8f", fontSize: 11.5 },
});
