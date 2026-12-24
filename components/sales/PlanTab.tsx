// แท็บจัดการแผนงาน — เปิดมาเห็นแผนของวันนี้ แตะวันอื่นด้านล่างเพื่อดูหรือแก้วันนั้น
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Leave, Plan, salesApi } from "../../service/salesApi";
import { useScreenInsets } from "./insets";
import { useAsk } from "./alerts";
import { useSales } from "./ctx";
import { useBusy } from "./device";
import { MO1, WD, addDays, dFull, dM, dayName, dayNo, dayShort, jobText, monthName, monthOf, toDate, useToday, wdOf, whenText } from "./format";
import { leaveIcon, leaveName } from "./pickers";
import { PlanDetail } from "./PlanDetail";
import { CancelSheet, MoveSheet } from "./QueueSheets";
import { PlanForm } from "./PlanForm";
import { TopBar, useBarBottom } from "./TopBar";
import { C, CloseBtn, Cta, FootFade, Icon, Link, Pic, Sheet, T, Tap, u } from "./ui";

const BACK = 15; // ดูย้อนหลังได้กี่วัน (รวมกับข้างหน้าไม่เกิน 62 วันต่อการโหลด 1 ครั้ง)
const AHEAD = 45;
type Form = { mode: "new" | "edit"; date: string; plan?: Plan; leave?: Leave };

export function PlanTab({ date, setDate, active }: { date: string; setDate: (d: string) => void; active: boolean }) {
  const { rev, bump } = useSales();
  const { show, ok, fail } = useAsk();
  const today = useToday();
  const ins = useScreenInsets();
  const barB = useBarBottom();
  const { run } = useBusy();
  const [data, setData] = useState<{ plans: Plan[]; leaves: Record<string, Leave> } | null>(null);
  const [err, setErr] = useState("");
  const [pull, setPull] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [detail, setDetail] = useState<Plan | null>(null);
  const [move, setMove] = useState<Plan | null>(null);
  const [cancel, setCancel] = useState<Plan | null>(null);
  const [all, setAll] = useState(false);
  const sv = useRef<any>(null);

  const load = useCallback(async () => {
    const a = addDays(today, -BACK);
    const b = addDays(today, AHEAD);
    try {
      const [p, d] = await Promise.all([salesApi.plans(a, b), salesApi.days(a, b)]);
      const leaves: Record<string, Leave> = {};
      for (const [k, v] of Object.entries(d.days)) if (v.leave) leaves[k] = v.leave;
      setData({ plans: p.plans.filter((x) => x.state !== "canceled"), leaves });
      setErr("");
    } catch (e: any) {
      if (e.code !== "auth") setErr(e.message);
    }
  }, [today]);
  useEffect(() => {
    if (active) void load();
  }, [load, rev, active]);

  const byDay = useMemo(() => {
    const m: Record<string, Plan[]> = {};
    for (const p of data?.plans ?? []) (m[p.date] ??= []).push(p);
    // หน้านี้อ่านเป็นตารางเวลา งานไม่ระบุเวลาอยู่ท้าย
    for (const k of Object.keys(m)) m[k].sort((x, y) => (x.time || "99").localeCompare(y.time || "99") || x.seq - y.seq);
    return m;
  }, [data]);
  const L = byDay[date] ?? [];
  const lv = data?.leaves[date];
  const past = date < today;
  const wday = (d: string) => (d === today || d === addDays(today, 1) || d === addDays(today, -1) ? dayName(d, today) : WD[wdOf(d)]);
  const goDay = (d: string) => {
    setAll(false);
    setDate(d);
    sv.current?.scrollTo({ y: 0, animated: false });
  };

  const toToday = (p: Plan) =>
    void run(async () => {
      try {
        await salesApi.planMove({ id: p.id, date: today, time: "", reason: "ไม่ได้ไปตามนัด" });
        bump();
        goDay(today);
        ok("ย้ายมาวันนี้แล้ว", [p.customer.name, `เดิมนัด ${dM(p.date, today)}`]);
      } catch (e) {
        fail("ย้ายแผนงานไม่สำเร็จ", e, () => toToday(p), "แผนงานยังอยู่วันเดิม");
      }
    });
  const dropLeave = () => {
    const send = () =>
      void run(async () => {
        try {
          await salesApi.dayStatus({ date, status: "" });
          bump();
        } catch (e) {
          fail("เอาวันลาออกไม่สำเร็จ", e, send, "วันลายังอยู่");
        }
      });
    show({ t: "เอาวันลาออกใช่ไหม", it: [leaveName(lv!), dayShort(date, today)], p: "สถานะลาของวันนั้นจะหายไป แอดมินจะไม่เห็นว่าลา", n: "ไม่เอาออก", g: "เอาออก", gRed: true, onG: send });
  };

  // วันอื่นที่ควรเห็น: เมื่อวานที่ไม่ได้ไป วันนี้ (ถ้าเปิดวันอื่นอยู่) แล้วตามด้วยวันข้างหน้าที่ลงไว้
  const yest = addDays(today, -1);
  const strip = [today, yest, ...Array.from({ length: AHEAD }, (_, i) => addDays(today, i + 1))].filter(
    (d) => d !== date && (d === yest ? (byDay[d] ?? []).some((p) => p.state === "missed") : d === today || byDay[d]?.length || data?.leaves[d]),
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.wash }}>
      <ScrollView
        ref={sv}
        contentContainerStyle={{ paddingTop: barB + 16, paddingHorizontal: 12, paddingBottom: Math.max(ins.bottom, 12) + 90 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={pull}
            progressViewOffset={barB}
            tintColor={C.blue}
            colors={[C.blue]}
            onRefresh={async () => {
              setPull(true);
              await load();
              setPull(false);
            }}
          />
        }
      >
        <T s={14} w={600} c={C.body} style={{ marginHorizontal: 8, marginBottom: 12 }}>
          {dFull(date)}
        </T>

        {!data ? (
          err ? (
            <View style={{ marginHorizontal: 8, gap: 12 }}>
              <T c={C.sub}>{err}</T>
              <View style={{ flexDirection: "row" }}>
                <Cta t="ลองใหม่" h={46} onPress={() => (setErr(""), void load())} />
              </View>
            </View>
          ) : (
            <ActivityIndicator color={C.blue} style={{ marginTop: 40 }} />
          )
        ) : (
          <>
            {lv ? (
              <View style={s.lv}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Icon n={leaveIcon(lv)} s={24} c="#7A3E06" w={1.8} />
                  <T s={17} w={600} c="#7A3E06" style={{ flex: 1 }}>
                    {leaveName(lv)}
                  </T>
                </View>
                {past ? null : (
                  <View style={{ flexDirection: "row", gap: 24, marginTop: 10 }}>
                    <Link t="แก้ไข" onPress={() => setForm({ mode: "new", date, leave: lv })} />
                    <Link t="เอาออก" c="#7A5320" w={500} onPress={dropLeave} />
                  </View>
                )}
              </View>
            ) : null}

            {L.length ? (
              <View style={s.tl}>
                {L.map((p, i) => (
                  <PlanRow
                    key={p.id}
                    p={p}
                    first={i === 0}
                    last={i === L.length - 1}
                    cur={date === today && p === L.find((x) => x.state === "wait")}
                    onOpen={() => setDetail(p)}
                    onEdit={() => setForm({ mode: "edit", date, plan: p })}
                    onDel={() => setCancel(p)}
                    onMove={() => toToday(p)}
                  />
                ))}
              </View>
            ) : lv ? null : (
              <View style={[s.tl, { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 16 }]}>
                <View style={s.none}>
                  <Icon n="day" s={24} c={C.blue} w={1.8} />
                </View>
                <View style={{ flex: 1 }}>
                  <T w={600}>{past ? "ไม่ได้ลงแผนไว้" : "ยังไม่มีแผนงาน"}</T>
                  {past ? null : (
                    <T s={13} c={C.soft}>
                      แตะปุ่มด้านล่างเพื่อลงว่าจะไปไหน
                    </T>
                  )}
                </View>
              </View>
            )}

            <View style={s.oh}>
              <T s={16} w={600}>
                วันอื่น
              </T>
              <Link t="ดูทุกวัน" onPress={() => setAll(true)} />
            </View>
            {strip.map((d) => (
              <OtherDay key={d} d={d} name={wday(d)} sub={dM(d, today)} plans={d === yest ? byDay[d].filter((p) => p.state === "missed") : (byDay[d] ?? [])} missed={d === yest} leave={data.leaves[d]} onPress={() => goDay(d)} />
            ))}
            {strip.length ? null : (
              <T s={14} c={C.sub} style={{ marginHorizontal: 8, marginTop: 4 }}>
                ยังไม่ได้ลงแผนวันอื่น
              </T>
            )}
          </>
        )}
      </ScrollView>

      {data ? (
        <View style={[s.foot, { paddingBottom: Math.max(ins.bottom, 12) + 8 }]}>
          <FootFade />
          {past ? <Cta t="กลับไปวันนี้" onPress={() => goDay(today)} /> : <Cta icon="plus" t={date === today || !L.length ? "ลงแผนงาน" : `ลงอีกงานวันที่ ${dayNo(date)}`} onPress={() => setForm({ mode: "new", date })} />}
        </View>
      ) : null}
      <TopBar tab="plan" />

      {detail ? <PlanDetail p={detail} no={detail.seq} onClose={() => setDetail(null)} onMove={() => (setDetail(null), setMove(detail))} /> : null}
      {cancel ? (
        <CancelSheet
          p={cancel}
          onClose={() => setCancel(null)}
          onDone={() => {
            setCancel(null);
            bump();
          }}
        />
      ) : null}
      {move ? (
        <MoveSheet
          p={move}
          onClose={() => setMove(null)}
          onDone={(d) => {
            setMove(null);
            bump();
            goDay(d);
          }}
        />
      ) : null}
      {all && data ? <AllDays byDay={byDay} leaves={data.leaves} date={date} onPick={goDay} onClose={() => setAll(false)} /> : null}
      {form ? (
        <PlanForm
          {...form}
          onClose={() => setForm(null)}
          onSaved={(d) => {
            setForm(null);
            bump();
            goDay(d);
          }}
        />
      ) : null}
    </View>
  );
}

function PlanRow({ p, first, last, cur, onOpen, onEdit, onDel, onMove }: { p: Plan; first: boolean; last: boolean; cur: boolean; onOpen: () => void; onEdit: () => void; onDel: () => void; onMove: () => void }) {
  const done = p.state === "done";
  const miss = p.state === "missed";
  const c = done ? "#16A34A" : miss ? "#DC2626" : cur ? C.blue : "#7FA6EE";
  return (
    <View style={{ flexDirection: "row", paddingVertical: 11 }}>
      <View style={{ width: 62 }}>
        <T w={p.time ? 600 : 500} s={14} c={cur ? C.blueD : C.body}>
          {p.time || "ไม่ระบุ"}
        </T>
        {p.can_edit ? (
          <Tap onPress={onEdit} hit={4} label={`แก้ไขแผน ${p.customer.name}`} style={s.act}>
            <Icon n="edit" s={14} c={C.blueD} />
            <T s={12} w={500} c={C.blueD}>
              แก้ไข
            </T>
          </Tap>
        ) : null}
        {p.can_cancel ? (
          <Tap onPress={onDel} hit={4} label={`ยกเลิกนัด ${p.customer.name}`} style={s.act}>
            <Icon n="x" s={14} c={C.mute} />
            <T s={12} c={C.mute}>
              ยกเลิก
            </T>
          </Tap>
        ) : null}
      </View>
      <View style={{ width: 22, alignItems: "center" }}>
        {first && last ? null : <View key={last ? "end" : "mid"} style={[s.ln, first && { top: 12 }, last && { bottom: undefined, height: 24 }]} />}
        <View style={[s.dot, cur ? u.dotNow : u.dot, { borderColor: c, backgroundColor: cur || done || miss ? c : "#FFF" }]} />
      </View>
      <Tap onPress={onOpen} label={`รายละเอียด ${p.customer.name}`} scale={1} style={{ flex: 1, flexDirection: "row", gap: 10, paddingLeft: 4 }}>
        <View style={{ flex: 1 }}>
          <T w={500}>{p.customer.name}</T>
          <T s={13} c={C.soft} numberOfLines={2} style={{ marginTop: 1 }}>
            {jobText(p)}
          </T>
          {done || miss ? (
            <T s={13} w={500} c={done ? C.green : C.red} style={{ marginTop: 3 }}>
              {done ? "ไปแล้ว" : "ไม่ได้ไป"}
            </T>
          ) : p.moved_from && p.moved_from !== p.date ? (
            <T s={13} c={C.amber}>
              เลื่อนมาจาก {dM(p.moved_from)}
            </T>
          ) : null}
          {miss && p.can_edit ? (
            <View style={{ flexDirection: "row", marginTop: 4 }}>
              <Link t="ย้ายมาวันนี้" onPress={onMove} />
            </View>
          ) : null}
        </View>
        <Pic uri={p.photo} size={48} />
      </Tap>
    </View>
  );
}

function OtherDay({ name, sub, plans, missed, leave, onPress }: { d: string; name: string; sub: string; plans: Plan[]; missed: boolean; leave?: Leave; onPress: () => void }) {
  const p = plans[0];
  const n = plans.length;
  return (
    <Tap onPress={onPress} label={`${name} ${sub}`} scale={0.99} style={s.od}>
      <View style={{ width: 82 }}>
        <T s={14} w={600}>
          {name}
        </T>
        <T s={13} c={C.soft}>
          {sub}
        </T>
      </View>
      <View style={{ flex: 1 }}>
        <T s={14} w={500}>
          {p ? p.customer.name : leave ? leaveName(leave) : "ยังว่าง"}
        </T>
        <T s={13} c={missed ? C.red : C.soft} numberOfLines={2}>
          {missed ? `ไม่ได้ไป${n > 1 ? ` และอีก ${n - 1} ที่` : ""}` : n > 1 ? `และอีก ${n - 1} ที่` : p ? `${p.time ? `${p.time} น. ` : ""}${jobText(p)}` : leave ? "ลงสถานะลาไว้" : "แตะเพื่อลงแผน"}
        </T>
      </View>
      {p ? (
        <Pic uri={p.photo} size={44} r={13} />
      ) : leave ? (
        <View style={[s.lvI, { backgroundColor: "#FDE9BF" }]}>
          <Icon n={leaveIcon(leave)} c="#7A3E06" w={1.8} />
        </View>
      ) : (
        <View style={s.lvI}>
          <Icon n="plus" c={C.blue} />
        </View>
      )}
    </Tap>
  );
}

function AllDays({ byDay, leaves, date, onPick, onClose }: { byDay: Record<string, Plan[]>; leaves: Record<string, Leave>; date: string; onPick: (d: string) => void; onClose: () => void }) {
  const today = useToday();
  const [back, setBack] = useState(date < today);
  const from = back ? -BACK : 0;
  const ds = Array.from({ length: AHEAD + 1 - from }, (_, i) => addDays(today, from + i));
  return (
    <Sheet onClose={onClose} full>
      {() => (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 18, paddingBottom: 10 }}>
            <T s={17} w={600}>
              ดูแผนวันไหน
            </T>
            <CloseBtn onPress={onClose} />
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 12 }} showsVerticalScrollIndicator={false}>
            {back ? null : (
              <Tap onPress={() => setBack(true)} label="ดูวันก่อนหน้านี้" style={{ height: 44, justifyContent: "center", paddingHorizontal: 8 }}>
                <T s={14} w={500} c={C.blueD}>
                  ดูวันก่อนหน้านี้
                </T>
              </Tap>
            )}
            {ds.map((d, i) => {
              const Z = byDay[d] ?? [];
              const lv = leaves[d];
              return (
                <React.Fragment key={d}>
                  {i && dayNo(d) === 1 ? (
                    <T s={14} w={600} c={C.blue} style={{ paddingHorizontal: 8, paddingTop: 14, paddingBottom: 4 }}>
                      {monthName(monthOf(d))}
                    </T>
                  ) : null}
                  <Tap onPress={() => onPick(d)} on={d === date} label={`${dayShort(d, today)} ${Z.length} งาน`} scale={0.99} style={[s.ad, d === date && { backgroundColor: "#EEF3FC" }]}>
                    <View style={{ width: 46 }}>
                      <T s={17} w={600} c={d === today ? C.blue : Z.length && d > today ? C.ink : C.mute}>
                        {dayNo(d)}
                      </T>
                      <T s={13} c={C.soft}>
                        {MO1[toDate(d).getMonth()]}
                      </T>
                    </View>
                    <View style={{ flex: 1 }}>
                      <T s={14} w={Z.length ? 600 : 400}>
                        {dayName(d, today)}
                      </T>
                      <T s={13} c={Z.length ? C.body : C.mute} numberOfLines={1}>
                        {Z.length ? `${Z[0].customer.name}${Z.length > 1 ? ` และอีก ${Z.length - 1} ที่` : ""}` : lv ? leaveName(lv) : d < today ? "ไม่ได้ลงแผนไว้" : "ยังว่าง"}
                      </T>
                    </View>
                    {Z.slice(0, 3).map((p, k) => (
                      <Pic key={p.id} uri={p.photo} size={40} r={12} style={{ marginLeft: k ? -24 : 0, borderWidth: 2, borderColor: "#FFF" }} />
                    ))}
                  </Tap>
                </React.Fragment>
              );
            })}
          </ScrollView>
        </>
      )}
    </Sheet>
  );
}

const s = StyleSheet.create({
  tl: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 24, backgroundColor: "#FFF", borderWidth: 1, borderColor: "#DFE8F5" },
  act: { flexDirection: "row", alignItems: "center", gap: 4, height: 24, marginTop: 1 },
  none: { width: 48, height: 48, borderRadius: 14, backgroundColor: C.tint, alignItems: "center", justifyContent: "center" },
  ln: { position: "absolute", top: -11, bottom: -11, width: 2, backgroundColor: "#D5E2F8" },
  dot: { width: 10, height: 10, marginTop: 7, borderRadius: 5, borderWidth: 2 },
  lv: { marginBottom: 12, paddingVertical: 16, paddingHorizontal: 18, borderRadius: 24, backgroundColor: "#FDF1D8" },
  lvI: { width: 44, height: 44, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: C.tint },
  oh: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingTop: 18, paddingBottom: 4 },
  od: { flexDirection: "row", alignItems: "center", gap: 4, padding: 8, borderRadius: 16 },
  ad: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 60, paddingHorizontal: 8, borderRadius: 16 },
  foot: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", paddingHorizontal: 16, paddingTop: 10, backgroundColor: C.wash },
});
