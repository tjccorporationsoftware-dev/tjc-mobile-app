// แถบบนลอย: ปุ่มเมนู 3 แท็บ และปุ่มปฏิทิน (แท็บงานวันนี้เท่านั้น แตะแล้วกางแถบสัปดาห์)
import { DrawerActions, useNavigation } from "expo-router/react-navigation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, ScrollViewInstance, StyleSheet, View } from "react-native";
import { DayMark, salesApi } from "../../service/salesApi";
import { useScreenInsets } from "./insets";
import { SalesTab, useSales } from "./ctx";
import { WD1, addDays, dayNo, dayShort, monthName, monthOf, useToday, wdOf } from "./format";
import { C, Icon, T, Tap, u } from "./ui";

const TABS: { k: SalesTab; t: string }[] = [
  { k: "day", t: "งานวันนี้" },
  { k: "plan", t: "จัดการแผนงาน" },
  { k: "expense", t: "เบิกค่าใช้จ่าย" },
];
export const BAR_H = 52;
/** ระยะจากขอบบนจอถึงใต้แถบ */
export const useBarBottom = () => useScreenInsets().top + 8 + BAR_H;

export function TopBar({ tab, date, onDate }: { tab: SalesTab; date?: string; onDate?: (d: string) => void }) {
  const ins = useScreenInsets();
  const nav = useNavigation();
  const { go } = useSales();
  const [cal, setCal] = useState(false);
  return (
    <>
      {/* หน้าที่เลื่อนได้: กันรายการโผล่หลังแถบสถานะ */}
      {tab === "day" ? null : <View style={{ position: "absolute", left: 0, right: 0, top: 0, height: ins.top + 8 + BAR_H / 2, zIndex: 7, backgroundColor: C.wash }} />}
      <View style={[s.bar, u.shade, { top: ins.top + 8 }]}>
        <View style={{ flexDirection: "row", alignItems: "center", height: BAR_H, paddingHorizontal: 4 }}>
          <Tap onPress={() => nav.dispatch(DrawerActions.openDrawer())} label="เปิดเมนู" style={s.ic}>
            <Icon n="menu" s={22} />
          </Tap>
          <View style={{ flex: 1, flexDirection: "row", justifyContent: "space-between" }} accessibilityRole="tablist">
            {TABS.map((x) => {
              const on = x.k === tab;
              return (
                <Tap key={x.k} onPress={() => !on && go(x.k)} on={on} label={x.t} scale={1} style={{ height: BAR_H, justifyContent: "center", paddingHorizontal: 5 }}>
                  <T s={14} w={on ? 600 : 400} c={on ? C.ink : C.mute} numberOfLines={1} maxFontSizeMultiplier={1.05}>
                    {x.t}
                  </T>
                  {on ? <View style={s.line} /> : null}
                </Tap>
              );
            })}
          </View>
          {onDate ? (
            <Tap onPress={() => setCal(!cal)} on={cal} label="เลือกวัน" style={[s.ic, cal && { backgroundColor: C.tint }]}>
              <Icon n="cal" s={22} c={C.blue} />
            </Tap>
          ) : (
            // กันที่เท่าปุ่มปฏิทินไว้ แท็บจะได้อยู่ตำแหน่งเดิมทุกหน้า
            <View style={{ width: 44 }} />
          )}
        </View>
        {cal && onDate && date ? <Weeks date={date} onPick={onDate} /> : null}
      </View>
    </>
  );
}

const BACK = 4; // สัปดาห์ย้อนหลังที่เลื่อนดูได้ รวมทั้งหมด 8 สัปดาห์ (เซิร์ฟเวอร์ให้ไม่เกิน 62 วันต่อครั้ง)
const N = 8;
function Weeks({ date, onPick }: { date: string; onPick: (d: string) => void }) {
  const today = useToday();
  const { rev } = useSales();
  const [w, setW] = useState(0);
  const [marks, setMarks] = useState<Record<string, DayMark>>({});
  const first = addDays(today, -wdOf(today) - BACK * 7);
  const at = Math.max(0, Math.min(N - 1, Math.floor((new Date(`${date}T12:00:00`).getTime() - new Date(`${first}T12:00:00`).getTime()) / 604800000)));
  const [page, setPage] = useState(at);
  const ref = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    let on = true;
    salesApi
      .days(first, addDays(first, N * 7 - 1))
      .then((r) => on && setMarks(r.days))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [first, rev]);
  useEffect(() => {
    // เปิดมาที่สัปดาห์ของวันที่กำลังดู (รอให้หน้าทุกสัปดาห์ได้ความกว้างก่อน)
    const t = w ? setTimeout(() => ref.current?.scrollTo({ x: at * w, animated: false }), 30) : undefined;
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w]);
  const weeks = useMemo(() => Array.from({ length: N }, (_, i) => Array.from({ length: 7 }, (_x, d) => addDays(first, i * 7 + d))), [first]);
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingBottom: 8 }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <T s={14} w={500} c={C.sub} style={{ textAlign: "center", paddingTop: 6 }}>
        {monthName(monthOf(weeks[page][3]))}
      </T>
      <ScrollView ref={ref} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={(e) => w && setPage(Math.round(e.nativeEvent.contentOffset.x / w))}>
        {weeks.map((ds) => (
          <View key={ds[0]} style={{ width: w, flexDirection: "row", paddingHorizontal: 6 }}>
            {ds.map((d, i) => {
              const on = d === date;
              const n = marks[d]?.total ?? 0;
              return (
                <Tap key={d} onPress={() => onPick(d)} on={on} label={`${dayShort(d, today)} ${n} งาน`} style={[s.day, on && { backgroundColor: C.blue }]}>
                  <T s={13} c={on ? "#DCE8FE" : C.mute} maxFontSizeMultiplier={1}>
                    {WD1[i]}
                  </T>
                  <T s={16} w={600} c={on ? "#FFF" : d === today ? C.blueD : C.ink} maxFontSizeMultiplier={1}>
                    {dayNo(d)}
                  </T>
                  <T s={12} c={on ? "#DCE8FE" : C.sub} maxFontSizeMultiplier={1}>
                    {n ? `${n} งาน` : marks[d]?.leave ? "ลา" : " "}
                  </T>
                </Tap>
              );
            })}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
const s = StyleSheet.create({
  bar: { position: "absolute", left: 12, right: 12, zIndex: 8, borderRadius: 16, backgroundColor: "#FFF" },
  ic: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  line: { position: "absolute", left: 5, right: 5, bottom: 6, height: 2.5, borderRadius: 2, backgroundColor: C.blue },
  day: { flex: 1, alignItems: "center", paddingVertical: 5, borderRadius: 14 },
});
