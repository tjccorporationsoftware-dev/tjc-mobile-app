// รายละเอียดแผนงาน — แสดงทุกช่องที่กรอกตอนลงแผน ช่องว่างขึ้นว่าไม่ได้ระบุ
import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Plan, salesApi } from "../../service/salesApi";
import { WD, dM, dayNo, monthName, monthOf, placeParts, timeOf, useToday, wdOf } from "./format";
import { navigateTo } from "./device";
import { MiniMap } from "./SalesMap";
import { C, CloseBtn, Cta, Flag, Grab, Icon, Sheet, T, Tap } from "./ui";

export function PlanDetail({ p, no, onClose, onReport, onMove }: { p: Plan; no: number; onClose: () => void; onReport?: () => void; onMove?: () => void }) {
  const today = useToday();
  const [last, setLast] = useState<{ date: string; summary: string; who: string } | null>(null);
  useEffect(() => {
    let on = true;
    salesApi
      .plan(p.id)
      .then((r) => on && setLast(r.last_visit))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [p.id]);
  const st = p.state === "done" ? `ส่งรายงานแล้ว ${timeOf(p.report_at)}` : p.state === "missed" ? "เลยนัด ไม่ได้ไป" : `คิว ${no} ยังไม่ได้ไป`;
  const [where, addr] = placeParts(p.place);
  const move = p.can_edit ? onMove : undefined;
  return (
    <Sheet onClose={onClose}>
      {() => (
        <>
          <Grab />
          <View style={s.head}>
            <View style={{ flex: 1 }}>
              <T s={17} w={600} c={C.blue}>
                รายละเอียดแผนงาน
              </T>
              <T s={13} c={C.sub}>
                {st}
              </T>
            </View>
            <CloseBtn onPress={onClose} />
          </View>
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 8 }} showsVerticalScrollIndicator={false}>
            <View style={s.when}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <T s={34} w={600} c={C.navy}>
                  {dayNo(p.date)}
                </T>
                <View>
                  <T s={15} w={600}>
                    {WD[wdOf(p.date)]}
                  </T>
                  <T s={13} c={C.sub}>
                    {monthName(monthOf(p.date))}
                  </T>
                </View>
              </View>
              {p.time ? (
                <View style={{ height: 54, paddingLeft: 2 }}>
                  <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 2, borderRadius: 1, backgroundColor: C.body }} />
                  <Flag w={110} h={36} bg={C.blue} notch={10} style={{ marginTop: 2 }}>
                    <T s={16} w={600} c="#FFF" style={{ paddingLeft: 14 }}>
                      {p.time} น.
                    </T>
                  </Flag>
                </View>
              ) : (
                <T s={13} c={C.sub}>
                  ไม่ระบุเวลา
                </T>
              )}
            </View>
            {p.moved_from && p.moved_from !== p.date ? <F t="เลื่อนมาจาก" v={dM(p.moved_from, today)} /> : null}
            <F t="ขั้นของงาน" v={p.stage || "ไม่ได้ระบุ"} />
            <F t="ชื่องาน" v={[p.deal?.title, p.title].find((x) => x && x !== p.customer.name) || "ไม่ได้ระบุ"} />
            <F t="หน่วยงานหรือลูกค้า" v={p.customer.name} />
            <F t="สถานที่" v={where || "ไม่ได้ระบุ"} sub={addr}>
              {p.lat !== null && p.lng !== null ? <MiniMap lat={p.lat} lng={p.lng} /> : null}
            </F>
            <F t="รายละเอียดงาน" v={p.detail || "ไม่ได้ระบุ"} />
            {p.jump ? <F t="ลัดคิวเพราะ" v={p.jump.note || p.jump.label} /> : null}
            {last ? <F t={`ครั้งก่อน ${dM(last.date, today)}`} v={last.summary} /> : null}
            {p.owner.id && p.member && p.member.id !== p.owner.id ? <F t="ลงแผนโดย" v={p.owner.name} /> : null}
          </ScrollView>
          <View style={s.foot}>
            {onReport ? (
              <View style={[{ flexDirection: "row" }, move ? { width: "100%" } : { flex: 1 }]}>
                <Cta t={p.report_id ? "ดูรายงาน" : "บันทึกเข้าหน้างาน"} icon={p.report_id ? undefined : "here"} onPress={onReport} h={50} />
              </View>
            ) : null}
            {move ? (
              <Tap onPress={move} label="เลื่อนนัด" style={[s.nav, { flex: 1 }]}>
                <Icon n="cal" s={19} c={C.blue} />
                <T w={500} c={C.blueD}>
                  เลื่อนนัด
                </T>
              </Tap>
            ) : null}
            <Tap onPress={() => navigateTo(p.lat, p.lng, p.place || p.customer.name)} label="นำทาง" style={[s.nav, (move || !onReport) && { flex: 1 }]}>
              <Icon n="nav" s={19} c={C.blue} />
              <T w={500} c={C.blueD}>
                นำทาง
              </T>
            </Tap>
          </View>
        </>
      )}
    </Sheet>
  );
}
const F = ({ t, v, sub, children }: { t: string; v: string; sub?: string; children?: React.ReactNode }) => (
  <View style={s.f}>
    <T s={13} c={C.blue}>
      {t}
    </T>
    <T w={500} style={{ marginTop: 2 }}>
      {v}
    </T>
    {sub ? (
      <T s={13} c={C.sub} style={{ marginTop: 1 }}>
        {sub}
      </T>
    ) : null}
    {children}
  </View>
);
const s = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingTop: 24, paddingBottom: 12 },
  when: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 2, paddingBottom: 14 },
  f: { paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.line },
  foot: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line },
  nav: { height: 50, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 16, borderWidth: 1, borderColor: "#DFE8F7" },
});
