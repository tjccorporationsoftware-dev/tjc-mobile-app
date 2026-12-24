// แท็บงานวันนี้ — แผนที่เต็มจอ กับแผ่นรายการงานของวันที่เลือก (คิว ลัดคิว จัดคิว บันทึกเข้าหน้างาน)
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, AppState, Easing, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { Plan, PlanInput, Report, salesApi } from "../../service/salesApi";
import { useScreenInsets } from "./insets";
import { useAsk } from "./alerts";
import { useSales } from "./ctx";
import { LatLng, navigateTo, quietHere, useBusy } from "./device";
import { MO1, WD1, dayName, dayNo, jobText, timeOf, toDate, useToday, wdOf } from "./format";
import { leaveName } from "./pickers";
import { PlanDetail } from "./PlanDetail";
import { PlanForm } from "./PlanForm";
import { JumpResult, JumpSheet, MoveSheet, SortSheet } from "./QueueSheets";
import { ReportForm } from "./ReportForm";
import { MapRef, SalesMap } from "./SalesMap";
import { TopBar, useBarBottom } from "./TopBar";
import { Aim, Bolt, C, Cta, Flag, Icon, Pic, T, Tap, u } from "./ui";

type Undo = { ids: number[]; back: { id: number; date: string; time: string }[] };
type Off = { input: PlanInput; name: string };

export function DayTab({ date, setDate, active }: { date: string; setDate: (d: string) => void; active: boolean }) {
  const { boot, rev, bump } = useSales();
  const { show, fail } = useAsk();
  const today = useToday();
  const ins = useScreenInsets();
  const barB = useBarBottom();
  const { height } = useWindowDimensions();
  const { busy, run } = useBusy();

  const [data, setData] = useState<{ date: string; plans: Plan[]; leave: string } | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState<number | null>(null);
  const [open, setOpen] = useState(true);
  const [sheetH, setSheetH] = useState(320);
  const [me, setMe] = useState<LatLng | null>(null);
  const [detail, setDetail] = useState<Plan | null>(null);
  const [jump, setJump] = useState<Plan | null>(null);
  const [move, setMove] = useState<Plan | null>(null);
  const [sort, setSort] = useState(false);
  const [why, setWhy] = useState<{ next: Plan[]; up: Plan[] } | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [rep, setRep] = useState<{ plan: Plan; report: Report | null } | null>(null);
  const [offForm, setOffForm] = useState(false);
  const [off, setOff] = useState<Off | null>(null);
  const map = useRef<MapRef>(null);
  const list = useRef<any>(null);

  const load = useCallback(async () => {
    try {
      const r = await salesApi.day(date);
      setData({ date, plans: r.plans.filter((p) => p.state !== "canceled"), leave: r.leave });
      setErr("");
    } catch (e: any) {
      if (e.code !== "auth") setErr(e.message);
    }
  }, [date]);
  useEffect(() => {
    if (active) void load();
  }, [load, rev, active]);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (x) => x === "active" && active && void load());
    return () => sub.remove();
  }, [load, active]);
  useEffect(() => {
    setSel(null);
    setUndo(null);
  }, [date]);
  useEffect(() => {
    if (active) void quietHere(true).then((p) => p && setMe(p));
  }, [active]);

  const a = useRef(new Animated.Value(0)).current; // 0 = เปิดแผ่น 1 = ปิด
  useEffect(() => {
    Animated.timing(a, { toValue: open ? 0 : 1, duration: 420, easing: Easing.bezier(0.22, 1, 0.36, 1), useNativeDriver: true }).start();
  }, [open, a]);

  const plans = data?.date === date ? data.plans : [];
  const loading = data?.date !== date && !err;
  const wait = plans.filter((p) => p.state === "wait");
  const done = plans.filter((p) => p.state === "done");
  const missed = plans.filter((p) => p.state === "missed");
  const isToday = date === today;
  const cur = isToday ? wait[0] : undefined;
  /** งานที่ยังไม่ถึงคิวเปิดดูรายละเอียดได้ แต่บันทึกเข้าหน้างานไม่ได้ ต้องลัดคิวหรือจัดคิวพร้อมบอกเหตุผลก่อน */
  const can = (p: Plan) => !isToday || p.state !== "wait" || p === cur;
  const act = plans.find((p) => p.id === sel && can(p)) ?? cur ?? (isToday ? undefined : plans[0]);
  const no = (p: Plan) => plans.indexOf(p) + 1;

  const pick = (id: number) => {
    const p = plans.find((x) => x.id === id);
    if (!p || !can(p)) return;
    setSel(id);
    setOpen(true);
    list.current?.scrollTo({ y: 0, animated: true });
    setTimeout(() => map.current?.focus(p), 60);
  };
  const openReport = (p: Plan) =>
    run(async () => {
      setDetail(null);
      if (!p.report_id) return setRep({ plan: p, report: null });
      try {
        const r = await salesApi.plan(p.id);
        setRep({ plan: r.plan, report: r.report });
      } catch (e: any) {
        if (e.code !== "auth") show({ t: "เปิดรายงานไม่สำเร็จ", p: e.code === "net" ? "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้" : e.message, n: "ปิด", g: "ลองใหม่", onG: () => openReport(p) });
      }
    });

  const refused = (t: string, e: any, again: () => void) => {
    if (e.code === "conflict" || e.code === "locked") {
      setJump(null);
      setSort(false);
      setWhy(null);
      void load();
    }
    fail(t, e, again, "คิวยังเป็นแบบเดิม");
  };
  const put = (next: Plan[]) => {
    setData({ date, plans: next.filter((p) => p.state !== "canceled"), leave: data?.leave ?? "" });
    setSel(null);
    bump();
  };
  /** ไปงานนี้ก่อนคิวปัจจุบัน */
  const doJump = (r: JumpResult) => {
    const p = jump!;
    void run(async () => {
      const keep: Undo = { ids: plans.map((x) => x.id), back: [] };
      const ids = [...done, p, ...wait.filter((x) => x.id !== p.id)].map((x) => x.id).join(",");
      try {
        // เวลานัดใหม่ของงานด่วนแก้ก่อน ถ้าลัดคิวไม่ผ่านจะได้เห็นเวลาใหม่แล้วลองอีกครั้งได้
        if (r.reason === "urgent" && r.time && r.time !== p.time) {
          await salesApi.planMove({ id: p.id, date, time: r.time, reason: "ลูกค้าเรียกด่วน" });
          keep.back.push({ id: p.id, date, time: p.time });
        }
        const x = await salesApi.planOrder({ date, ids, jump_plan: p.id, reason: r.reason, note: r.note });
        setJump(null);
        setUndo(keep);
        put(x.plans);
      } catch (e) {
        refused("ลัดคิวไม่สำเร็จ", e, () => doJump(r));
      }
    });
  };
  const saveSort = (next: Plan[], up: Plan[], r?: JumpResult) =>
    void run(async () => {
      try {
        const x = await salesApi.planOrder({ date, ids: [...done, ...next].map((p) => p.id).join(","), ...(r ? { jump_plan: up[0].id, reason: r.reason, note: r.note } : {}) });
        setWhy(null);
        setSort(false);
        setUndo({ ids: plans.map((p) => p.id), back: [] });
        put(x.plans);
      } catch (e) {
        refused("จัดคิวไม่สำเร็จ", e, () => saveSort(next, up, r));
      }
    });
  const goBack = () =>
    void run(async () => {
      const q = undo!;
      try {
        for (const b of q.back) await salesApi.planMove({ ...b, reason: "เลิกทำการลัดคิว" });
        const x = await salesApi.planOrder({ date, ids: q.ids.join(",") });
        setUndo(null);
        put(x.plans);
      } catch (e) {
        setUndo(null);
        refused("เลิกทำไม่สำเร็จ", e, goBack);
      }
    });

  const nx = [...wait, ...missed].filter((p) => p !== act);
  const dn = done.filter((p) => p !== act).sort((x, y) => x.report_at.localeCompare(y.report_at));
  const addOff = isToday ? (
    <HeadBtn icon={<Icon n="plus" s={16} c={C.blue} w={2.4} />} t="นอกแผน" onPress={() => setOffForm(true)} />
  ) : null;
  const d = toDate(date);
  const label = `${isToday ? "วันนี้ " : ""}${WD1[wdOf(date)]}. ${dayNo(date)} ${MO1[d.getMonth()]} ${d.getFullYear() + 543}`;
  const botPad = Math.max(ins.bottom, 12);

  return (
    <View style={{ flex: 1, backgroundColor: C.map }}>
      <SalesMap ref={map} plans={plans} sel={act?.id ?? null} avatar={boot.me.avatar} me={me} bottom={open ? sheetH : botPad + 70} top={barB + 46} onPick={pick} />
      <View style={[s.fd, { top: barB + 8 }]}>
        <T s={14} w={600}>
          {label}
        </T>
        {data?.date === date && data.leave ? (
          <T s={14} w={600} c="#7A3E06">
            {leaveName(data.leave as any)}
          </T>
        ) : null}
      </View>

      <Animated.View style={[s.loc, { bottom: botPad + 16, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [-(sheetH - botPad - 4), 0] }) }] }]}>
        <Tap
          onPress={() => {
            setSel(null);
            map.current?.fit();
          }}
          label="ดูหมุดทุกงาน"
          style={s.locI}
        >
          <Aim />
        </Tap>
      </Animated.View>
      <Animated.View style={{ position: "absolute", left: 0, right: 0, bottom: botPad + 14, alignItems: "center", opacity: a, pointerEvents: open ? "none" : "box-none" }}>
        <Tap onPress={() => setOpen(true)} label="เปิดรายการแผนงาน" style={[s.pill, u.shade]}>
          <T w={600} c="#FFF">
            แผนงาน
          </T>
          <T c="#CBD5F5">{plans.length} งาน</T>
          <Icon n="up" s={18} c="#FFF" w={2.2} />
        </Tap>
      </Animated.View>

      <Animated.View
        onLayout={(e) => setSheetH(Math.round(e.nativeEvent.layout.height))}
        style={[s.sheet, u.up, { maxHeight: height * 0.6, pointerEvents: open ? "auto" : "none", transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, sheetH + 20] }) }] }]}
      >
        <Tap onPress={() => setOpen(false)} label="ปิดรายการ ดูแผนที่" scale={1} style={s.grab}>
          <View style={s.grabI} />
        </Tap>
        <ScrollView ref={list} style={{ flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: botPad + 8 }} showsVerticalScrollIndicator={false}>
          {!isToday ? (
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, marginBottom: 8 }}>
              <T s={16} w={600}>
                {dayName(date, today)}
              </T>
              <T s={14} c={C.mute}>
                {plans.length ? `ไปแล้ว ${done.length} จาก ${plans.length} งาน` : ""}
              </T>
            </View>
          ) : null}
          {err && !plans.length ? (
            <View style={{ paddingVertical: 8, gap: 12 }}>
              <T c={C.sub}>{err}</T>
              <View style={{ flexDirection: "row" }}>
                <Cta t="ลองใหม่" h={46} onPress={() => (setErr(""), void load())} />
              </View>
            </View>
          ) : loading ? (
            <ActivityIndicator color={C.blue} style={{ marginVertical: 24 }} />
          ) : null}

          {act ? (
            <>
              {isToday ? (
                <View style={s.hd}>
                  <T s={16} w={600}>
                    {act === cur ? "งานถัดไป" : "งานที่เลือก"}
                  </T>
                  {undo && act === cur ? <HeadBtn icon={<Icon n="undo" s={17} c={C.blue} />} t="เลิกทำ" onPress={goBack} /> : null}
                </View>
              ) : null}
              <View style={s.card}>
                <Tap onPress={() => setDetail(act)} label={`รายละเอียด ${act.customer.name}`} style={{ flexDirection: "row", gap: 14 }}>
                  <Pic uri={act.photo} size={64} r={12} />
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <T s={14} w={500} style={{ flex: 1 }} c={act.state === "done" ? C.green : act.state === "missed" ? C.red : C.blue}>
                        {act.state === "done"
                          ? `ไปแล้ว ${timeOf(act.report_at)}`
                          : act.state === "missed"
                            ? `ไม่ได้ไป${act.time ? ` นัด ${act.time}` : ""}`
                            : act.time
                              ? `นัด ${act.time}`
                              : "ไม่ระบุเวลา"}
                      </T>
                      {act.jump && act.state === "wait" ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                          <Bolt s={14} />
                          <T s={14} w={500} c="#C2410C">
                            ลัดคิว
                          </T>
                        </View>
                      ) : null}
                    </View>
                    <T s={16} w={600} style={{ lineHeight: 25, marginTop: 1 }}>
                      {act.customer.name}
                    </T>
                    <T s={13} c={C.mute} numberOfLines={2} style={{ lineHeight: 20, marginTop: 3 }}>
                      {jobText(act)}
                    </T>
                  </View>
                </Tap>
                {act.state === "wait" ? (
                  <View style={s.two}>
                    {isToday ? <Cta card h={44} fs={15} icon="here" t="บันทึกเข้าหน้างาน" busy={false} onPress={() => openReport(act)} /> : null}
                    <Tap onPress={() => navigateTo(act.lat, act.lng, act.place || act.customer.name)} label="นำทาง" style={[s.nav, !isToday && { flex: 1 }]}>
                      <Icon n="nav" s={17} c={C.blue} />
                      <T s={15} w={500} c={C.blueD}>
                        นำทาง
                      </T>
                    </Tap>
                  </View>
                ) : act.report_id ? (
                  <View style={s.two}>
                    <Tap onPress={() => openReport(act)} label="ดูรายงาน" style={[s.nav, { flex: 1 }]}>
                      <T s={15} w={500} c={C.blueD}>
                        ดูรายงาน
                      </T>
                    </Tap>
                  </View>
                ) : null}
              </View>
            </>
          ) : null}

          {nx.length ? (
            <>
              <Head t={isToday ? "คิวต่อจากนี้" : "ในแผน"} n={nx.length}>
                {isToday && wait.length > 1 ? <HeadBtn icon={<Icon n="sort" s={16} c={C.blue} />} t="จัดคิว" onPress={() => setSort(true)} /> : null}
                {addOff}
              </Head>
              {nx.map((p) => (
                <Row key={p.id} p={p} no={no(p)} today={isToday} onPress={() => setDetail(p)} onJump={isToday && p.state === "wait" && p !== cur ? () => setJump(p) : undefined} />
              ))}
            </>
          ) : null}
          {dn.length ? (
            <>
              <Head t="ไปแล้ว" n={dn.length}>
                {nx.length ? null : addOff}
              </Head>
              {dn.map((p) => (
                <Row key={p.id} p={p} no={no(p)} today={isToday} onPress={() => setDetail(p)} />
              ))}
            </>
          ) : null}
          {!loading && !err && !nx.length && !dn.length ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: act ? 12 : 0 }}>
              <T s={15} c={C.sub} style={{ flex: 1, lineHeight: 24 }}>
                {act ? "" : date < today ? "ไม่ได้ลงแผนไว้" : "ยังไม่ได้ลงแผนงานไว้ ลงได้ที่แท็บจัดการแผนงาน"}
              </T>
              {addOff}
            </View>
          ) : null}
        </ScrollView>
      </Animated.View>

      <TopBar tab="day" date={date} onDate={setDate} />

      {detail ? <PlanDetail p={detail} no={no(plans.find((x) => x.id === detail.id) ?? detail)} onClose={() => setDetail(null)} onReport={detail.report_id || (detail.state === "wait" && detail.id === cur?.id) ? () => openReport(detail) : undefined} onMove={() => (setDetail(null), setMove(detail))} /> : null}
      {move ? <MoveSheet p={move} onClose={() => setMove(null)} onDone={() => (setMove(null), setSel(null), setUndo(null), bump())} /> : null}
      {sort ? <SortSheet list={wait} done={done.length} busy={busy && !why} onClose={() => setSort(false)} onOk={(next, up) => (up.length ? setWhy({ next, up }) : saveSort(next, up))} /> : null}
      {jump && cur ? <JumpSheet target={jump} no={no(jump)} busy={busy} onClose={() => setJump(null)} onMove={jump.can_edit ? () => (setJump(null), setMove(jump)) : undefined} onOk={doJump} /> : null}
      {why && cur ? <JumpSheet target={null} no={0} moved={why.up.map((p) => p.customer.name).join(" และ ")} busy={busy} onClose={() => setWhy(null)} onOk={(r) => saveSort(why.next, why.up, r)} /> : null}
      {offForm ? (
        <PlanForm
          mode="off"
          date={today}
          onClose={() => setOffForm(false)}
          onNext={(input, name) => {
            setOffForm(false);
            setOff({ input, name });
          }}
        />
      ) : null}
      {rep || off ? (
        <ReportForm
          plan={rep?.plan ?? null}
          report={rep?.report ?? null}
          off={off?.input}
          offName={off?.name}
          onClose={() => (setRep(null), setOff(null))}
          onSaved={() => {
            setRep(null);
            setOff(null);
            setSel(null);
            setUndo(null);
            bump();
          }}
        />
      ) : null}
    </View>
  );
}

const Head = ({ t, n, children }: { t: string; n: number; children?: React.ReactNode }) => (
  <View style={{ flexDirection: "row", alignItems: "center", height: 40, marginTop: 10, gap: 20 }}>
    <T s={14} w={600} style={{ flex: 1 }}>
      {t} <T s={14} c={C.mute}>{n}</T>
    </T>
    {children}
  </View>
);
const HeadBtn = ({ icon, t, onPress }: { icon: React.ReactNode; t: string; onPress: () => void }) => (
  <Tap onPress={onPress} hit={8} label={t} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
    {icon}
    <T s={14} w={500} c={C.blue}>
      {t}
    </T>
  </Tap>
);
function Row({ p, no, today, onPress, onJump }: { p: Plan; no: number; today: boolean; onPress: () => void; onJump?: () => void }) {
  const ok = p.state === "done";
  const miss = p.state === "missed";
  const fg = ok ? "#166534" : miss ? C.red : C.navy;
  return (
    <View style={s.row}>
      <Tap onPress={onPress} label={`รายละเอียด ${p.customer.name}`} scale={1} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Flag w={72} h={56} bg={ok ? "#E6F5EB" : miss ? "#FDE8E8" : "#E4EDFD"} notch={8} style={{ height: undefined, minHeight: 56, alignSelf: "stretch" }}>
          <T s={14} w={600} c={fg} style={{ paddingLeft: 12 }} maxFontSizeMultiplier={1.05}>
            {(ok && timeOf(p.report_at)) || p.time || (today ? `คิว ${no}` : "-")}
          </T>
          {today && !ok && p.time ? (
            <T s={12} c={C.sub} style={{ paddingLeft: 12 }} maxFontSizeMultiplier={1.05}>
              คิว {no}
            </T>
          ) : null}
        </Flag>
        <View style={{ flex: 1, paddingVertical: 10 }}>
          <T s={14} w={500} style={{ lineHeight: 21 }}>
            {p.customer.name}
          </T>
          <T s={13} c={C.mute} numberOfLines={1} style={{ marginTop: 1 }}>
            {ok ? "ส่งรายงานแล้ว" : miss ? "เลยนัด ไม่ได้ไป" : jobText(p)}
          </T>
        </View>
      </Tap>
      {onJump ? (
        <Tap onPress={onJump} label={`ไป ${p.customer.name} ก่อน`} style={{ width: 46, height: 56, alignItems: "center", justifyContent: "center" }}>
          <Bolt />
        </Tap>
      ) : (
        <View style={{ width: 12 }} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  fd: { position: "absolute", left: 12, zIndex: 7, height: 32, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 16, backgroundColor: "#FFF", boxShadow: "0px 1px 2px rgba(15,23,42,.06), 0px 4px 12px rgba(15,23,42,.1)" },
  loc: { position: "absolute", right: 12, zIndex: 6, width: 44, height: 44, borderRadius: 22, backgroundColor: "#FFF", boxShadow: "0px 1px 2px rgba(15,23,42,.08), 0px 4px 12px rgba(15,23,42,.16)" },
  locI: { flex: 1, alignItems: "center", justifyContent: "center" },
  pill: { height: 52, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 26, backgroundColor: C.navy },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 7, backgroundColor: "#FFF", borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  grab: { height: 26, alignItems: "center", justifyContent: "center" },
  grabI: { width: 36, height: 4, borderRadius: 2, backgroundColor: "#CBD5E1" },
  hd: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  card: { padding: 14, borderWidth: 1, borderColor: "#BFD3F8", borderRadius: 22, backgroundColor: "#FFF", boxShadow: "0px 6px 16px rgba(30,58,138,.08)" },
  two: { flexDirection: "row", gap: 8, marginTop: 14 },
  nav: { height: 44, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 12, backgroundColor: C.tint },
  row: { flexDirection: "row", alignItems: "center", marginBottom: 8, minHeight: 56, borderRadius: 14, borderWidth: 1, borderColor: "#E4EAF3", backgroundColor: "#FFF", overflow: "hidden", boxShadow: "0px 2px 6px rgba(30,58,138,.06)" },
});
