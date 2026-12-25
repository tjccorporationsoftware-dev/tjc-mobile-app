// ลัดคิว (เลือกเหตุผล) เลื่อนนัด และจัดคิว (ลากเรียงเอง)
import React, { useEffect, useRef, useState } from "react";
import { Animated, PanResponder, StyleSheet, View } from "react-native";
import { Plan, salesApi } from "../../service/salesApi";
import { useAsk } from "./alerts";
import { useSales } from "./ctx";
import { useBusy } from "./device";
import { WD, addDays, dayName, dayShort, hhmm, jobText, useToday, whenText } from "./format";
import { CalendarBox, TimeBox, useDayInfo } from "./pickers";
import { C, CloseBtn, Cta, FormScroll, Icon, IconName, Input, Pic, Sheet, T, Tap, u } from "./ui";

export const Field = ({ t, v, icon, on, req, empty, onPress, flex }: { t: string; v: string; icon: IconName; on?: boolean; req?: boolean; empty?: boolean; onPress: () => void; flex: number }) => (
  <View style={{ flex }}>
    <T s={13} w={500} c="#465773">
      {t}
      {req ? (
        <T s={13} c={C.red}>
          {" "}
          *
        </T>
      ) : null}
    </T>
    <Tap onPress={onPress} label={`${t} ${v}`} style={[s.box, u.field, on && [s.boxOn, u.ring]]}>
      <T w={empty ? 400 : 500} c={empty ? C.mute : C.ink} numberOfLines={1} style={{ flex: 1 }}>
        {v}
      </T>
      <Icon n={icon} c={C.blue} />
    </Tap>
  </View>
);

export type JumpResult = { reason: string; note: string; time: string };
/**
 * ไปงานนี้ก่อน (แซงคิวอย่างเดียว ไม่ย้ายวันของงานอื่น) · target ว่าง = ถามเหตุผลหลังลากเรียง
 * onMove = ที่จริงอยากเลื่อนนัดงานนี้ ไม่ได้จะไปก่อน
 */
export function JumpSheet({ target, no, moved, busy, onClose, onMove, onOk }: { target: Plan | null; no: number; moved?: string; busy: boolean; onClose: () => void; onMove?: () => void; onOk: (r: JumpResult) => void }) {
  const { boot } = useSales();
  // ลูกค้าขอเลื่อน = ใช้ปุ่มเลื่อนนัดที่งานนั้นเอง ไม่ใช่เหตุผลของการแซงคิว
  const reasons = boot.jump_reasons.filter((x) => x.code !== "postpone");
  const today = useToday();
  const [r, setR] = useState("");
  const [note, setNote] = useState("");
  const [time, setTime] = useState("");
  const [op, setOp] = useState(false);
  const info = useDayInfo(today, target?.id);
  const pick = (code: string) => {
    if (r === code) return setOp(false);
    setR(code);
    setOp(false);
    const d = new Date(Date.now() + 30 * 60000);
    d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5);
    setTime(d.getDate() === new Date().getDate() ? hhmm(d) : ""); // ใกล้เที่ยงคืน บวกแล้วข้ามวัน
  };
  const ready = !!r && (r !== "other" || !!note.trim());
  const withTime = !!target && r === "urgent";
  return (
    <Sheet onClose={() => (op ? setOp(false) : onClose())} r={26}>
      {() => (
        <>
          <View style={s.head}>
            {target ? <Pic uri={target.photo} size={52} /> : null}
            <View style={{ flex: 1 }}>
              <T s={17} w={600}>
                {target ? `ไป ${target.customer.name} ก่อน` : "ทำไมถึงสลับคิว"}
              </T>
              <T s={14} c={C.sub}>
                {target ? `คิว ${no} ${target.time ? `นัด ${target.time}` : "ไม่ระบุเวลา"}` : `เลื่อน ${moved} ขึ้นมาก่อน`}
              </T>
            </View>
            <View style={{ alignSelf: "flex-start" }}>
              <CloseBtn onPress={onClose} />
            </View>
          </View>
          <FormScroll style={{ flexShrink: 1 }} content={{ paddingHorizontal: 16 }}>
            {op ? null : (
              <T s={14} w={600} c={C.blue}>
                เพราะอะไร
              </T>
            )}
            {reasons
              .filter((x) => !op || x.code === r)
              .map((x, i) => {
                const on = r === x.code;
                return (
                  <View key={x.code} style={i ? { borderTopWidth: 1, borderTopColor: C.line } : null}>
                    <Radio t={x.label} on={on} onPress={() => pick(x.code)} />
                    {on && withTime ? (
                      <View style={{ paddingBottom: 14 }}>
                        <View style={{ flexDirection: "row" }}>
                          <Field flex={1} t="เวลานัดใหม่ของงานนี้" v={time ? `${time} น.` : "ไม่ระบุ"} empty={!time} icon="clock" on={op} onPress={() => (setTime(time || "09:00"), setOp(!op))} />
                        </View>
                        {op ? (
                          <View style={[s.pop, u.menu]}>
                            <TimeBox value={time || "09:00"} date={today} info={info} onChange={setTime} onClear={() => (setTime(""), setOp(false))} onDone={() => setOp(false)} />
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                    {on && x.code === "other" ? <NoteLine v={note} set={setNote} /> : null}
                  </View>
                );
              })}
          </FormScroll>
          {op ? null : (
            <>
              <View style={s.foot}>
                <Cta h={50} busy={busy} off={!ready} t={!r ? "เลือกเหตุผลก่อน" : !ready ? "พิมพ์เหตุผลก่อน" : target ? "ยืนยันลัดคิว" : "บันทึกคิว"} onPress={() => ready && onOk({ reason: r, note: note.trim(), time: withTime ? time : "" })} />
              </View>
              {onMove ? (
                <Tap onPress={onMove} label="เลื่อนนัดงานนี้แทน" style={s.alt}>
                  <Icon n="cal" s={18} c={C.blue} />
                  <T s={14} w={500} c={C.blueD}>
                    เลื่อนนัดงานนี้แทน
                  </T>
                </Tap>
              ) : null}
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

/** เลื่อนนัดของงานที่กดมาเท่านั้น ไม่แตะงานอื่น */
export function MoveSheet({ p, onClose, onDone }: { p: Plan; onClose: () => void; onDone: (date: string) => void }) {
  const today = useToday();
  const { busy, run } = useBusy();
  const { ok, fail } = useAsk();
  const [date, setDate] = useState(p.date < today ? today : p.date);
  const [time, setTime] = useState(p.time);
  const [op, setOp] = useState<"" | "day" | "time">("");
  const info = useDayInfo(date, p.id);
  const same = date === p.date && time === p.time;
  const save = () =>
    void run(async () => {
      try {
        await salesApi.planMove({ id: p.id, date, time, reason: "เลื่อนนัด" });
      } catch (e) {
        return fail("เลื่อนนัดไม่สำเร็จ", e, save, "นัดยังเป็นวันเวลาเดิม");
      }
      // เลื่อนในวันเดิม: ขยับคิวตามเวลาใหม่ แต่ไม่แซงคิวแรก (แซงต้องกดลัดคิว) · จัดไม่ได้ก็ไม่เป็นไร เวลาใหม่บันทึกแล้ว
      if (date === p.date && time) {
        try {
          const L = (await salesApi.day(date)).plans.filter((x) => x.state !== "canceled");
          const wait = L.filter((x) => x.state === "wait");
          const rest = wait.filter((x) => x.id !== p.id);
          const k = rest.findIndex((x) => !x.time || x.time > time);
          const at = wait[0]?.id === p.id ? (k < 0 ? rest.length : k) : Math.max(1, k < 0 ? rest.length : k);
          const next = [...rest.slice(0, at), p, ...rest.slice(at)];
          if (next.some((x, i) => x.id !== wait[i]?.id)) await salesApi.planOrder({ date, ids: [...L.filter((x) => x.state !== "wait"), ...next].map((x) => x.id).join(",") });
        } catch {}
      }
      onDone(date);
      ok("เลื่อนนัดแล้ว", [p.customer.name, whenText(date, time, today)]);
    });
  return (
    <Sheet onClose={() => (op ? setOp("") : onClose())} r={26} z={30}>
      {() => (
        <>
          <View style={s.head}>
            <Pic uri={p.photo} size={52} />
            <View style={{ flex: 1 }}>
              <T s={17} w={600}>
                เลื่อนนัด
              </T>
              <T s={14} c={C.sub}>
                {p.customer.name}
              </T>
            </View>
            <View style={{ alignSelf: "flex-start" }}>
              <CloseBtn onPress={onClose} />
            </View>
          </View>
          <FormScroll style={{ flexShrink: 1 }} content={{ paddingHorizontal: 16, paddingBottom: 4 }}>
            <T s={14} c={C.sub} style={{ marginBottom: 10 }}>
              เดิมนัด {whenText(p.date, p.time, today)}
              {p.time ? "" : " ไม่ระบุเวลา"}
            </T>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Field req flex={1.5} t="เลื่อนไปวันที่" v={dayShort(date, today)} icon="cal" on={op === "day"} onPress={() => setOp(op === "day" ? "" : "day")} />
              <Field flex={1} t="เวลาไป" v={time ? `${time} น.` : "ไม่ระบุ"} empty={!time} icon="clock" on={op === "time"} onPress={() => setOp(op === "time" ? "" : "time")} />
            </View>
            {op ? (
              <View style={[s.pop, u.menu, { marginBottom: 14 }]}>
                {op === "day" ? (
                  <CalendarBox value={date} info={info} onPick={(d) => (setDate(d), setOp(""))} />
                ) : (
                  <TimeBox value={time || "09:00"} date={date} info={info} onChange={setTime} onClear={() => (setTime(""), setOp(""))} onDone={() => (setTime(time || "09:00"), setOp(""))} />
                )}
              </View>
            ) : null}
          </FormScroll>
          {op ? null : (
            <View style={s.foot}>
              <Cta h={50} busy={busy} off={same} t={same ? "เลือกวันหรือเวลาใหม่ก่อน" : `เลื่อนไป ${whenText(date, time, today)}`} onPress={() => !same && save()} />
            </View>
          )}
        </>
      )}
    </Sheet>
  );
}

// เซิร์ฟเวอร์รุ่นก่อนยังไม่ส่งรายการนี้มา ใช้ชุดเดียวกับ SALES_CANCEL_REASONS
const CANCEL_REASONS = ["ลูกค้าขอยกเลิกนัด", "ลูกค้าไม่สะดวก ยังไม่ได้นัดใหม่", "มีงานด่วนต้องไปที่อื่น", "ลงแผนผิด", "อื่น ๆ"];
/** ยกเลิกแผน: ต้องบอกเหตุผล หัวหน้าเห็นเหตุผลนี้บนเว็บ · แผนไม่ถูกลบ ระบบเก็บไว้ว่ายกเลิก */
export function CancelSheet({ p, onClose, onDone }: { p: Plan; onClose: () => void; onDone: () => void }) {
  const { boot } = useSales();
  const today = useToday();
  const { busy, run } = useBusy();
  const { ok, fail } = useAsk();
  const reasons = boot.cancel_reasons?.length ? boot.cancel_reasons : CANCEL_REASONS;
  const other = reasons[reasons.length - 1];
  const [r, setR] = useState("");
  const [note, setNote] = useState("");
  const ready = !!r && (r !== other || !!note.trim());
  const save = () =>
    void run(async () => {
      try {
        await salesApi.planCancel(p.id, r === other ? note.trim() : r);
      } catch (e) {
        return fail("ยกเลิกนัดไม่สำเร็จ", e, save, "แผนงานนี้ยังอยู่");
      }
      onDone();
      ok("ยกเลิกนัดแล้ว", [p.customer.name, whenText(p.date, p.time, today)]);
    });
  return (
    <Sheet onClose={onClose} r={26} z={30}>
      {() => (
        <>
          <View style={s.head}>
            <Pic uri={p.photo} size={52} />
            <View style={{ flex: 1 }}>
              <T s={17} w={600}>
                ยกเลิกนัด
              </T>
              <T s={14} c={C.sub}>
                {p.customer.name} {whenText(p.date, p.time, today)}
              </T>
            </View>
            <View style={{ alignSelf: "flex-start" }}>
              <CloseBtn onPress={onClose} />
            </View>
          </View>
          <FormScroll style={{ flexShrink: 1 }} content={{ paddingHorizontal: 16 }}>
            <T s={14} w={600} c={C.blue}>
              เพราะอะไร
            </T>
            {reasons.map((x, i) => (
              <View key={x} style={i ? { borderTopWidth: 1, borderTopColor: C.line } : null}>
                <Radio t={x} on={r === x} onPress={() => setR(x)} />
                {r === x && x === other ? <NoteLine v={note} set={setNote} /> : null}
              </View>
            ))}
          </FormScroll>
          <View style={s.foot}>
            <Cta h={50} busy={busy} off={!ready} t={!r ? "เลือกเหตุผลก่อน" : !ready ? "พิมพ์เหตุผลก่อน" : "ยกเลิกนัดนี้"} onPress={() => ready && save()} />
          </View>
        </>
      )}
    </Sheet>
  );
}
export const NoteLine = ({ v, set }: { v: string; set: (t: string) => void }) => (
  <View style={{ paddingBottom: 14 }}>
    <Input s={15} value={v} onChangeText={set} maxLength={255} autoFocus placeholder="พิมพ์เหตุผล" accessibilityLabel="เหตุผล" style={{ height: 38, borderBottomWidth: 1, borderBottomColor: v ? C.blue : "#B9C7DC" }} />
  </View>
);
export const Radio = ({ t, on, onPress }: { t: string; on: boolean; onPress: () => void }) => (
  <Tap onPress={onPress} on={on} label={t} style={{ minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
    <T s={15} w={on ? 600 : 400} c={on ? C.blueD : C.ink} style={{ flex: 1 }}>
      {t}
    </T>
    <View style={[s.dot, on && { borderWidth: 0, backgroundColor: C.blue }]}>{on ? <Icon n="check" s={13} c="#FFF" w={3.5} /> : null}</View>
  </Tap>
);

/** done = จำนวนคิวที่ไปแล้ว (ใช้นับเลขคิว) */
export function SortSheet({ list, done, busy, onClose, onOk }: { list: Plan[]; done: number; busy: boolean; onClose: () => void; onOk: (next: Plan[], up: Plan[]) => void }) {
  const [o, setO] = useState(list);
  const [drag, setDrag] = useState<{ k: number; to: number } | null>(null);
  const dy = useRef(new Animated.Value(0)).current;
  const live = useRef(o);
  live.current = o;
  // แถวสูงไม่เท่ากัน (ชื่อลูกค้าแสดงเต็ม) จึงวัดจริงทุกแถว
  const hs = useRef<Record<number, number>>({}).current;
  const hOf = (i: number) => hs[live.current[i]?.id] ?? 72;
  const sumH = (a: number, b: number) => {
    let t = 0;
    for (let i = a; i < b; i++) t += hOf(i);
    return t;
  };
  /** แถว k ถูกลากไป y แล้วควรไปอยู่ลำดับไหน: ข้ามแถวข้าง ๆ เมื่อเลยครึ่งแถวนั้น */
  const spot = (k: number, y: number) => {
    const n = live.current.length;
    let to = k;
    if (y > 0) while (to < n - 1 && y > sumH(k + 1, to + 1) + hOf(to + 1) / 2) to++;
    else while (to > 0 && -y > sumH(to, k) + hOf(to - 1) / 2) to--;
    return to;
  };
  const move = (a0: Plan[], k: number, g: number) => {
    const a = a0.slice();
    a.splice(g, 0, a.splice(k, 1)[0]);
    return a;
  };
  const start = (k: number) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        dy.setValue(0);
        setDrag({ k, to: k });
      },
      onPanResponderMove: (_, g) => {
        dy.setValue(Math.max(-sumH(0, k) - 8, Math.min(sumH(k + 1, live.current.length) + 8, g.dy)));
        const to = spot(k, g.dy);
        setDrag((d) => (d && d.to !== to ? { k, to } : d));
      },
      onPanResponderRelease: (_, g) => {
        setO(move(live.current, k, spot(k, g.dy)));
        dy.setValue(0);
        setDrag(null);
      },
      onPanResponderTerminate: () => {
        dy.setValue(0);
        setDrag(null);
      },
    });
  const same = o.every((p, i) => p.id === list[i]?.id);
  // งานที่ขึ้นมาก่อนงานที่เดิมอยู่หน้ามัน = ลัดคิว ต้องบอกเหตุผล
  const up = () => {
    const was = new Map(list.map((p, i) => [p.id, i]));
    return o.filter((p, i) => i < was.get(p.id)! && o.slice(i + 1).some((q) => was.get(q.id)! < was.get(p.id)!));
  };
  return (
    <Sheet onClose={onClose} r={26}>
      {() => (
        <>
          <View style={s.head}>
            <View style={{ flex: 1 }}>
              <T s={17} w={600}>
                จัดคิว
              </T>
              <T s={14} c={C.sub}>
                ลากที่ขีดด้านขวาเพื่อสลับงาน
              </T>
            </View>
            <CloseBtn onPress={onClose} />
          </View>
          <FormScroll style={{ flexShrink: 1, borderTopWidth: 1, borderTopColor: C.line }} content={{ paddingHorizontal: 8 }}>
            {o.map((p, k) => {
              const mine = drag?.k === k;
              const off = !drag || mine ? 0 : k > drag.k && k <= drag.to ? -1 : k < drag.k && k >= drag.to ? 1 : 0;
              const at = mine ? drag!.to : k + off;
              return (
                <SortRow key={p.id} p={p} no={at === 0 ? "ถัดไป" : `คิว ${done + at + 1}`} first={at === 0} mine={mine} y={mine ? dy : null} off={drag ? off * hOf(drag.k) : 0} onH={(h) => (hs[p.id] = h)} dragging={!!drag} pan={() => start(k)} k={k} />
              );
            })}
          </FormScroll>
          <View style={s.foot}>
            <Cta h={50} busy={busy} off={same} t={same ? "ยังไม่ได้สลับคิว" : "บันทึกคิว"} onPress={() => !same && onOk(o, up())} />
          </View>
        </>
      )}
    </Sheet>
  );
}
function SortRow({ p, no, first, mine, y, off, onH, dragging, pan, k }: { p: Plan; no: string; first: boolean; mine: boolean; y: Animated.Value | null; off: number; onH: (h: number) => void; dragging: boolean; pan: () => ReturnType<typeof PanResponder.create>; k: number }) {
  // ห้ามใช้ native driver: แถวเดียวกันสลับไปตามนิ้ว (dy) ซึ่งขยับจาก JS ถ้าปนกันแถวที่จับจะค้างอยู่กับที่
  const shift = useRef(new Animated.Value(0)).current;
  const pr = useRef({ k, h: pan() });
  if (pr.current.k !== k) pr.current = { k, h: pan() };
  useEffect(() => {
    if (!dragging) shift.setValue(0);
    else Animated.timing(shift, { toValue: off, duration: 220, useNativeDriver: false }).start();
  }, [off, dragging, shift]);
  return (
    <Animated.View onLayout={(e) => onH(e.nativeEvent.layout.height)} style={[s.li, mine && s.liUp, { transform: [{ translateY: y ?? shift }] }]}>
      <View style={{ width: 72 }}>
        {p.time ? <T w={600}>{p.time}</T> : null}
        <T s={13} w={first ? 600 : 400} c={first ? C.blue : C.sub}>
          {no}
        </T>
      </View>
      <View style={{ flex: 1 }}>
        <T w={500}>{p.customer.name}</T>
        <T s={13} c={C.sub} numberOfLines={1}>
          {jobText(p, true)}
        </T>
      </View>
      <View {...pr.current.h.panHandlers} accessibilityLabel={`เลื่อนลำดับ ${p.customer.name}`} style={{ width: 52, height: 60, alignItems: "center", justifyContent: "center" }}>
        <Icon n="grip" s={22} c={mine ? C.blue : C.mute} w={2.2} />
      </View>
    </Animated.View>
  );
}
/** "วันนี้" / "วันศุกร์ที่ 25" ใช้ในข้อความยืนยัน */
export const dayLabel = (d: string, today: string) => (d <= addDays(today, 1) && d >= addDays(today, -1) ? dayName(d, today) : `วัน${WD[(new Date(`${d}T12:00:00`).getDay() + 6) % 7]}`);

const s = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12 },
  foot: { flexDirection: "row", paddingHorizontal: 16, paddingTop: 14 },
  alt: { height: 46, marginTop: 6, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: "#94A3B8", alignItems: "center", justifyContent: "center" },
  box: { height: 54, marginTop: 6, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: C.edge, backgroundColor: "#FFF", flexDirection: "row", alignItems: "center", gap: 8 },
  boxOn: { borderWidth: 2, borderColor: C.blue, paddingHorizontal: 13 },
  pop: { marginTop: 8, borderRadius: 20, borderWidth: 1, borderColor: "#D5DFF1", backgroundColor: "#FFF" },
  li: { minHeight: 72, paddingVertical: 10, flexDirection: "row", alignItems: "center", paddingLeft: 7, borderWidth: 1, borderColor: "#FFF", borderBottomColor: C.line, backgroundColor: "#FFF" },
  liUp: { zIndex: 3, borderRadius: 16, borderColor: "#BFD3F8", borderBottomColor: "#BFD3F8", boxShadow: "0px 10px 24px -4px rgba(30,58,138,.22)" },
});
