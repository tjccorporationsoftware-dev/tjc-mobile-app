// ปฏิทินและวงล้อเวลาของจอขาย (ใช้ในฟอร์มลงแผนงาน และตอนลูกค้าขอเลื่อนนัด)
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, ScrollViewInstance, StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { DayMark, Leave, Plan, salesApi } from "../../service/salesApi";
import { WD1, dayShort, monthAdd, monthDays, monthName, monthOf, useToday, wdOf } from "./format";
import { C, Icon, IconName, T, Tap } from "./ui";

export const LEAVES: { k: Leave; t: string; i: IconName }[] = [
  { k: "", t: "ไปทำงาน", i: "work" },
  { k: "sick", t: "ลาป่วย", i: "sick" },
  { k: "personal", t: "ลากิจ", i: "person" },
  { k: "vacation", t: "ลาพักร้อน", i: "sun" },
];
export const leaveName = (k: Leave) => LEAVES.find((x) => x.k === k)?.t ?? "";
export const leaveIcon = (k: Leave) => LEAVES.find((x) => x.k === k)?.i ?? "sun";

/** แผนของวันหนึ่ง (ใช้บอกว่าวันนั้นลงอะไรไว้แล้ว) · null = กำลังโหลดหรือโหลดไม่ได้ */
export function useDayInfo(date: string, skipId?: number) {
  const [d, setD] = useState<{ date: string; plans: Plan[]; leave: Leave } | null>(null);
  useEffect(() => {
    let on = true;
    salesApi
      .day(date)
      .then((r) => on && setD({ date, plans: r.plans.filter((p) => p.state !== "canceled"), leave: r.leave || "" }))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [date]);
  return useMemo(() => (d && d.date === date ? { plans: d.plans.filter((p) => p.id !== skipId).sort((a, b) => (a.time || "99").localeCompare(b.time || "99")), leave: d.leave } : null), [d, date, skipId]);
}
type Info = ReturnType<typeof useDayInfo>;
const listLine = (pl: Plan[]) => (pl.length > 1 ? pl.map((p) => p.time || "ไม่ระบุ").join("  ") : pl.length ? `${pl[0].time ? `${pl[0].time} ` : ""}${pl[0].customer.name}` : "");

export function CalendarBox({
  value,
  info,
  onPick,
  leave,
  onLeave,
}: {
  value: string;
  info: Info;
  onPick: (d: string) => void;
  leave?: Leave;
  /** มี = แสดงแถวเลือก ไปทำงาน/ลา ใต้ปฏิทิน */
  onLeave?: (k: Leave) => void;
}) {
  const today = useToday();
  const [m, setM] = useState(monthOf(value));
  const [marks, setMarks] = useState<Record<string, DayMark>>({});
  useEffect(() => {
    let on = true;
    salesApi
      .days(`${m}-01`, `${m}-${monthDays(m)}`)
      .then((r) => on && setMarks((q) => ({ ...q, ...r.days })))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [m]);
  const back = m > monthOf(today);
  const cells: (string | null)[] = [...Array(wdOf(`${m}-01`)).fill(null), ...Array.from({ length: monthDays(m) }, (_, i) => `${m}-${String(i + 1).padStart(2, "0")}`)];
  const off = !!leave;
  const hasLeave = cells.some((d) => d && marks[d]?.leave);
  const n = info?.plans.length ?? 0;
  return (
    <View style={{ padding: 12, paddingTop: 8 }}>
      <View style={s.head}>
        <Tap onPress={() => back && setM(monthAdd(m, -1))} disabled={!back} label="เดือนก่อน" style={[s.ic, !back && { opacity: 0.3 }]}>
          <Icon n="left" s={22} />
        </Tap>
        <T s={16} w={600}>
          {monthName(m)}
        </T>
        <Tap onPress={() => setM(monthAdd(m, 1))} label="เดือนถัดไป" style={s.ic}>
          <Icon n="right" s={22} />
        </Tap>
      </View>
      <View style={s.grid}>
        {WD1.map((w) => (
          <View key={w} style={s.cell}>
            <T s={13} c={C.sub} style={{ textAlign: "center", paddingVertical: 4 }}>
              {w}
            </T>
          </View>
        ))}
        {cells.map((d, i) => {
          if (!d) return <View key={`x${i}`} style={s.cell} />;
          const old = d < today;
          const on = d === value;
          const mk = marks[d];
          const lv = !!mk?.leave;
          const has = !old && (mk?.total ?? 0) > 0;
          const bg = on ? (off ? "#F6C565" : C.blue) : old ? undefined : lv ? "#FDE9BF" : has ? "#DBE8FE" : undefined;
          const fg = on ? (off ? "#4F2A03" : "#FFF") : old ? "#A3AEC0" : lv ? "#7A3E06" : has ? C.navy : d === today ? C.blueD : C.ink;
          return (
            <View key={d} style={s.cell}>
              <Tap onPress={() => onPick(d)} disabled={old} on={on} label={dayShort(d, today) + (has ? ` ลงไว้ ${mk!.total} ที่` : "")} style={[s.day, { backgroundColor: bg }]}>
                <T s={16} w={on || has || lv || d === today ? 600 : old ? 400 : 500} c={fg} style={{ lineHeight: 24 }}>
                  {Number(d.slice(8))}
                </T>
              </Tap>
            </View>
          );
        })}
      </View>
      <View style={s.lg}>
        <View style={s.lgI} />
        <T s={13} c={C.sub}>
          วันที่มีแผนแล้ว
        </T>
        {hasLeave ? (
          <>
            <View style={[s.lgI, { backgroundColor: "#FDE9BF", marginLeft: 10 }]} />
            <T s={13} c={C.sub}>
              วันลา
            </T>
          </>
        ) : null}
      </View>
      <View style={s.info}>
        <T s={13} w={600}>
          {dayShort(value, today)}
          {info?.leave ? ` ${leaveName(info.leave)}` : info ? (n ? ` ลงไว้แล้ว ${n} ที่` : " ยังว่าง") : ""}
        </T>
        <T s={13} c={C.sub} numberOfLines={1}>
          {info ? listLine(info.plans) || "ยังไม่ได้ลงแผนวันนี้".replace("วันนี้", value === today ? "วันนี้" : "วันนั้น") : " "}
        </T>
      </View>
      {onLeave ? (
        <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6 }}>
          {LEAVES.map((x, i) => {
            const on = (leave ?? "") === x.k;
            const c = on ? (i ? "#7A3E06" : C.blueD) : "#6B7D99";
            return (
              <React.Fragment key={x.t}>
                {i === 1 ? <View style={{ width: 1, height: 36, backgroundColor: "#DCE4F0", marginHorizontal: 5 }} /> : null}
                <Tap onPress={() => onLeave(x.k)} on={on} label={x.t} scale={0.96} style={[s.st, on && { backgroundColor: i ? "#FDE9BF" : "#E1EBFE" }]}>
                  <Icon n={x.i} s={22} c={c} w={1.8} />
                  <T s={13} w={on ? 600 : 400} c={on ? c : C.body} numberOfLines={1}>
                    {x.t}
                  </T>
                </Tap>
              </React.Fragment>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const ROW = 44;
const H = ROW * 5;
function Wheel({ list, at, onPick, label }: { list: string[]; at: number; onPick: (i: number) => void; label: string }) {
  const ref = useRef<ScrollViewInstance>(null);
  const [cur, setCur] = useState(at);
  const last = useRef(at);
  useEffect(() => {
    const t = setTimeout(() => ref.current?.scrollTo({ y: at * ROW, animated: false }), 0);
    return () => clearTimeout(t);
    // ตั้งตำแหน่งครั้งแรกครั้งเดียว หลังจากนั้นนิ้วเป็นคนเลื่อน
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const at2 = (y: number) => Math.max(0, Math.min(list.length - 1, Math.round(y / ROW)));
  return (
    <ScrollView
      ref={ref}
      style={{ width: 88, height: H, flexGrow: 0 }}
      contentContainerStyle={{ paddingVertical: ROW * 2 }}
      contentOffset={{ x: 0, y: at * ROW }}
      showsVerticalScrollIndicator={false}
      snapToInterval={ROW}
      decelerationRate="fast"
      nestedScrollEnabled
      accessibilityLabel={`${label} ${list[cur]}`}
      scrollEventThrottle={16}
      onScroll={(e) => {
        const i = at2(e.nativeEvent.contentOffset.y);
        if (i !== last.current) {
          last.current = i;
          setCur(i);
          onPick(i);
        }
      }}
    >
      {list.map((x, i) => (
        <Tap key={x} onPress={() => ref.current?.scrollTo({ y: i * ROW, animated: true })} style={{ height: ROW, alignItems: "center", justifyContent: "center" }}>
          <T s={20} w={i === cur ? 600 : 400} c={i === cur ? "#FFF" : C.sub}>
            {x}
          </T>
        </Tap>
      ))}
    </ScrollView>
  );
}
const HH = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MM = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));
/** value ต้องเป็น HH:MM (นาทีปัดลงทีละ 5) · onClear = ไม่ระบุเวลา */
export function TimeBox({ value, info, date, title, onChange, onClear, onDone }: { value: string; info: Info; date: string; title?: string; onChange: (t: string) => void; onClear: () => void; onDone: () => void }) {
  const today = useToday();
  const v = useRef(value);
  const set = (h: string, m: string) => {
    v.current = `${h}:${m}`;
    onChange(v.current);
  };
  const pl = info?.plans ?? [];
  const bump = pl.find((p) => p.time === value);
  return (
    <View style={{ paddingHorizontal: 18, paddingTop: title ? 16 : 8, paddingBottom: 18 }}>
      {title ? (
        <T s={16} w={600}>
          {title}
        </T>
      ) : null}
      <View style={{ height: H, alignItems: "center", justifyContent: "center" }}>
        <View style={s.band} />
        <View style={{ flexDirection: "row", height: H }}>
          <Wheel label="ชั่วโมง" list={HH} at={Number(value.slice(0, 2)) || 0} onPick={(i) => set(HH[i], v.current.slice(3))} />
          <Wheel label="นาที" list={MM} at={Math.floor((Number(value.slice(3)) || 0) / 5)} onPick={(i) => set(v.current.slice(0, 2), MM[i])} />
        </View>
        <T s={20} w={600} c="#FFF" style={{ position: "absolute", pointerEvents: "none" } as any}>
          :
        </T>
        <T s={16} w={500} c="#FFF" style={{ position: "absolute", left: "50%", marginLeft: 74, pointerEvents: "none" } as any}>
          น.
        </T>
        <Fade top />
        <Fade />
      </View>
      <View style={{ minHeight: 44, marginTop: 2, marginBottom: 10 }}>
        <T s={13} w={600} c={bump ? C.red : C.ink}>
          {!info ? " " : bump ? `เวลานี้ลง ${bump.customer.name} ไว้แล้ว` : pl.length ? `ลงไว้แล้ว ${pl.length} ที่` : `${date === today ? "วันนี้" : "วันนั้น"}ยังว่าง`}
        </T>
        <T s={13} c={C.sub} numberOfLines={1}>
          {bump && pl.length < 2 ? "" : listLine(pl)}
        </T>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Tap onPress={onClear} hit={10} label="ไม่ระบุเวลา" style={{ paddingHorizontal: 4 }}>
          <T w={500} c={C.blueD}>
            ไม่ระบุเวลา
          </T>
        </Tap>
        <Tap onPress={onDone} label="ตกลง" style={{ height: 44, paddingHorizontal: 28, borderRadius: 14, backgroundColor: C.blue, justifyContent: "center" }}>
          <T w={600} c="#FFF">
            ตกลง
          </T>
        </Tap>
      </View>
    </View>
  );
}
/** ไล่จางบนล่างของวงล้อ */
function Fade({ top }: { top?: boolean }) {
  const id = top ? "wt" : "wb";
  return (
    <View style={[{ position: "absolute", left: 0, right: 0, height: 58, pointerEvents: "none" }, top ? { top: 0 } : { bottom: 0 }]}>
      <Svg width="100%" height="58">
        <Defs>
          <LinearGradient id={id} x1="0" y1={top ? "0" : "1"} x2="0" y2={top ? "1" : "0"}>
            <Stop offset="0" stopColor="#FFF" stopOpacity="1" />
            <Stop offset="1" stopColor="#FFF" stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="58" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  ic: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: `${100 / 7}%`, alignItems: "center" },
  day: { width: 40, height: 39, marginVertical: 1, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  lg: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4, marginHorizontal: 8 },
  lgI: { width: 16, height: 16, borderRadius: 5, backgroundColor: "#DBE8FE" },
  info: { marginHorizontal: -12, marginTop: 8, paddingTop: 8, paddingHorizontal: 20, borderTopWidth: 1, borderTopColor: "#E4EAF3" },
  st: { flex: 1, height: 62, borderRadius: 16, alignItems: "center", justifyContent: "center", gap: 3 },
  band: { position: "absolute", left: 0, right: 0, height: 48, borderRadius: 14, backgroundColor: C.blue },
});
