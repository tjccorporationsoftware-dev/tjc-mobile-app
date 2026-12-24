// ฟอร์มลงแผนงาน ใช้ 3 แบบ: ลงใหม่ แก้ไข และงานนอกแผน (ไม่มีวันที่เวลา กดต่อไปแล้วเข้าหน้าบันทึก)
//   ขั้นเข้าเสนอโครงการ = ใส่ลูกค้าเอง · ขั้นอื่น = เลือกงานที่ยังไม่จบ ลูกค้ากับสถานที่ขึ้นให้เอง
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, LayoutChangeEvent, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Customer, Deal, Leave, Plan, PlanInput, newClientKey, salesApi } from "../../service/salesApi";
import { PinPickerModal } from "../PinPickerModal";
import { useAsk } from "./alerts";
import { isNewStage, useSales } from "./ctx";
import { useBusy } from "./device";
import { dM, dayShort, placeParts, useToday, whenText } from "./format";
import { CalendarBox, TimeBox, leaveName, useDayInfo } from "./pickers";
import { Field } from "./QueueSheets";
import { C, CloseBtn, Cta, FormScroll, Icon, IconName, InBox, Input, Pic, Pop, Sheet, T, Tap, u } from "./ui";

type Job = { id: number; title: string; customer: string; photo: string; last: { date: string; summary: string } | null };
type F = {
  stage: number;
  deal: Job | null;
  own: boolean; // ไม่มีในรายการงาน ใส่ชื่อลูกค้าเอง
  cusId: number;
  cus: string;
  title: string;
  place: string;
  lat: number | null;
  lng: number | null;
  date: string;
  time: string;
  detail: string;
  leave: Leave;
};
type Props = {
  mode: "new" | "edit" | "off";
  date: string;
  plan?: Plan;
  /** แก้วันลาที่ลงไว้ */
  leave?: Leave;
  onClose: () => void;
  onSaved?: (date: string) => void;
  onNext?: (o: PlanInput, name: string) => void;
};

export function PlanForm({ mode, date, plan, leave, onClose, onSaved, onNext }: Props) {
  const { boot } = useSales();
  const { show, ok, fail } = useAsk();
  const today = useToday();
  const { busy, run } = useBusy();
  const ck = useRef(newClientKey()).current;
  const [f, setF] = useState<F>(() => ({
    stage: plan?.stage_id ?? 0,
    deal: plan?.deal ? { id: plan.deal.id, title: plan.deal.title || plan.title || plan.customer.name, customer: plan.customer.name, photo: plan.photo, last: null } : null,
    own: !!plan && !plan.deal,
    cusId: plan?.customer.id ?? 0,
    cus: plan?.customer.name ?? "",
    title: plan?.title ?? "",
    place: plan?.place ?? "",
    lat: plan?.lat ?? null,
    lng: plan?.lng ?? null,
    date: plan?.date ?? (date < today ? today : date),
    time: plan?.time ?? "",
    detail: plan?.detail ?? "",
    leave: leave ?? "",
  }));
  const set = (o: Partial<F>) => setF((q) => ({ ...q, ...o }));
  const first = useRef(JSON.stringify(f)).current;
  const dirty = JSON.stringify(f) !== first;
  const [open, setOpen] = useState<"" | "stage" | "job" | "cus">("");
  const [pop, setPop] = useState<"" | "day" | "time">(leave ? "day" : "");
  const [map, setMap] = useState(false);
  const cusRef = useRef<any>(null);
  const info = useDayInfo(f.date, plan?.id);

  const off = f.leave !== "" && mode !== "off";
  const isNew = isNewStage(boot, f.stage);
  const pickJob = f.stage > 0 && !isNew && !f.own; // ขั้นที่ต้องเลือกจากงานของฉัน
  // งานที่เปิดไว้แล้วจากแผนนี้: ลูกค้าเปลี่ยนได้ แต่ชื่องานแก้จากตรงนี้ไม่ได้
  const keepDeal = mode === "edit" && !!plan?.deal && isNew && f.cus.trim() === plan.customer.name;
  const name = pickJob ? (f.deal?.customer ?? "") : f.cus.trim();
  const stageName = boot.stages.find((x) => x.id === f.stage)?.name;
  const missing: ["stage" | "job" | "cus" | "place", string][] = [];
  if (!off) {
    if (!f.stage) missing.push(["stage", "ขั้นของงาน"]);
    if (pickJob && !f.deal) missing.push(["job", "งานที่ติดตาม"]);
    if (!pickJob && !f.cus.trim()) missing.push(["cus", "หน่วยงานหรือลูกค้า"]);
    if (!f.place.trim() && mode !== "off" && !(pickJob && !f.deal)) missing.push(["place", "สถานที่"]);
  }
  const can = !missing.length;

  const pickStage = (id: number) => {
    setOpen("");
    if (isNewStage(boot, id)) {
      // กลับมาเป็นเสนอโครงการ = งานใหม่ ลูกค้ากับสถานที่ยังอยู่
      return set({ stage: id, own: false, ...(mode === "edit" ? {} : { deal: null, title: f.deal ? "" : f.title }), cus: f.cus || f.deal?.customer || "" });
    }
    set({ stage: id });
    if (!f.deal && !f.own) setOpen("job");
  };
  const takeDeal = (d: Deal) => {
    Keyboard.dismiss();
    setOpen("");
    set({
      deal: { id: d.id, title: d.title || d.customer.name, customer: d.customer.name, photo: d.photo, last: d.last_visit },
      own: false,
      cusId: d.customer.id,
      cus: d.customer.name,
      place: d.place || "",
      lat: d.lat,
      lng: d.lng,
    });
  };
  const takeCus = (c: Customer) => {
    Keyboard.dismiss();
    setOpen("");
    set({ cusId: c.id, cus: c.name, ...(f.place.trim() ? {} : { place: c.place, lat: c.lat, lng: c.lng }) });
  };
  const goField = (k: string) => {
    if (k === "place") return setMap(true);
    setOpen(k as any);
    if (k === "cus") setTimeout(() => cusRef.current?.focus(), 80);
  };
  const about = (): string[] => (off ? [leaveName(f.leave), whenText(f.date, "", today)] : [name, mode === "off" ? "วันนี้" : whenText(f.date, f.time, today)]);
  const close = () => {
    if (!dirty) return onClose();
    const ed = mode === "edit" || !!leave;
    show({
      t: ed ? "ยังไม่ได้บันทึกที่แก้ไข" : off ? "ยังไม่ได้บันทึกวันลา" : "ยังไม่ได้บันทึกแผนงาน",
      it: about()[0] ? about() : undefined,
      p: ed ? "ปิดหน้านี้ตอนนี้ แผนงานจะกลับไปเป็นแบบเดิม" : "ปิดตอนนี้ ที่กรอกไว้จะหาย",
      n: ed || off ? "ปิดหน้านี้" : "ทิ้งแผนนี้",
      nRed: true,
      onN: onClose,
      g: ed ? "แก้ไขต่อ" : "กรอกต่อ",
    });
  };
  const ONE: Record<string, [string, string, string]> = {
    stage: ["ยังไม่ได้เลือกขั้นของงาน", "เลือกก่อนว่าไปเสนอโครงการใหม่ หรือไปติดตามงานเดิม", "ไปเลือก"],
    job: ["ยังไม่ได้เลือกงานที่ติดตาม", "เลือกงานแล้ว ลูกค้ากับสถานที่จะขึ้นให้เอง", "ไปเลือกงาน"],
    cus: ["ยังไม่ได้ใส่ชื่อลูกค้า", "ใส่ชื่อหน่วยงานหรือลูกค้าอย่างน้อย 1 ราย", "ไปใส่ชื่อ"],
    place: ["ยังไม่ได้ปักหมุดสถานที่", "ค้นหาสถานที่แล้วปักหมุดก่อนบันทึกแผนงาน", "ไปปักหมุด"],
  };

  const input = (extra?: Partial<PlanInput>): PlanInput => ({
    ...(plan && mode === "edit" ? { id: plan.id } : {}),
    client_key: ck,
    date: f.date,
    time: f.time,
    stage_id: f.stage,
    ...(pickJob || keepDeal ? { deal_id: f.deal?.id ?? plan?.deal?.id } : f.cusId ? { customer_id: f.cusId } : { customer_name: f.cus.trim() }),
    title: pickJob || keepDeal ? undefined : f.title.trim(),
    detail: f.detail.trim(),
    place: f.place.trim(),
    lat: f.lat,
    lng: f.lng,
    ...extra,
  });
  const save = (extra?: Partial<PlanInput>) => {
    setOpen("");
    if (!can) {
      const [k] = missing[0];
      if (missing.length > 1) return show({ t: "ยังกรอกไม่ครบ", ls: missing.map((x) => x[1]), p: "กรอกให้ครบก่อนบันทึก", g: "กรอกต่อ", onG: () => goField(k) });
      const [t, p, g] = ONE[k];
      return show({ t, p, g, onG: () => goField(k) });
    }
    if (mode === "off") return onNext?.(input(), name);
    void run(async () => {
      try {
        if (off) {
          await salesApi.dayStatus({ date: f.date, status: f.leave });
          if (leave && date !== f.date) await salesApi.dayStatus({ date, status: "" }); // ย้ายวันลา
        } else {
          await salesApi.planSave(input(extra));
          if (info?.leave) await salesApi.dayStatus({ date: f.date, status: "" }).catch(() => {}); // เลือก "ไปทำงาน" ในวันที่เคยลงลาไว้
          if (leave) await salesApi.dayStatus({ date, status: "" }).catch(() => {});
        }
        onSaved?.(f.date);
        ok(mode === "edit" ? "แก้ไขแผนงานแล้ว" : off ? "ลงวันลาแล้ว" : "ลงแผนงานแล้ว", about());
      } catch (e: any) {
        if (e.code === "duplicate_deal") return askDup(e.data.deals ?? [], (o) => save(o));
        fail(off ? "บันทึกวันลาไม่สำเร็จ" : "บันทึกแผนงานไม่สำเร็จ", e, () => save(extra));
      }
    });
  };
  const askDup = useDupAsk();

  // ตำแหน่งขอบล่างของช่องที่มีรายการให้เลือก
  const [top, setTop] = useState<Record<string, number>>({});
  const [menuH, setMenuH] = useState(0);
  const spot = (k: string) => (e: LayoutChangeEvent) => {
    const { y, height } = e.nativeEvent.layout;
    const v = y + height;
    setTop((q) => (Math.abs((q[k] ?? -1) - v) < 1 ? q : { ...q, [k]: v }));
  };
  // ลงแผนได้ทุกขั้นที่ยังมีงานให้ไป · "ไม่ได้งาน" เป็นผลของการเข้าพบ เลือกตอนบันทึกเข้าหน้างาน
  const stages = boot.stages.filter((x) => x.kind === "open" || x.kind === "won");

  const cta = mode === "off" ? "ต่อไป" : off ? "บันทึกวันลา" : mode === "edit" ? "บันทึกการแก้ไข" : "บันทึกแผน";
  const need: Record<string, string> = { stage: "เลือกขั้นของงาน", job: "เลือกงาน", cus: "ใส่ชื่อลูกค้า", place: "เลือกสถานที่" };
  const [where, addr] = placeParts(f.place);

  return (
    <>
      <Sheet onClose={() => (open === "stage" || open === "job" ? setOpen("") : close())} full bg={C.wash}>
        {() => (
          <>
            <View style={s.head}>
              <View style={{ flex: 1 }}>
                <T s={18} w={600}>
                  {mode === "edit" ? "แก้ไขแผนงาน" : mode === "off" ? "งานนอกแผน" : leave ? "แก้ไขวันลา" : "ลงแผนงาน"}
                </T>
                {off ? null : (
                  <T s={13} c={C.sub}>
                    ช่องที่มี{" "}
                    <T s={13} c={C.red}>
                      *
                    </T>{" "}
                    ต้องใส่
                  </T>
                )}
              </View>
              <CloseBtn onPress={close} bg="#E2EAF6" />
            </View>
            <FormScroll style={{ flex: 1 }} content={{ paddingHorizontal: 16, paddingBottom: 20, gap: 14, flexGrow: 1, minHeight: open && !off ? (top[open] ?? 0) + menuH + 20 : undefined }}>
              {off ? null : (
                <>
                  <View onLayout={spot("stage")}>
                    <Label t="ขั้นของงาน" req />
                    <Box icon="down" v={stageName || "เลือกขั้นของงาน"} empty={!stageName} on={open === "stage"} onPress={() => setOpen(open === "stage" ? "" : "stage")} />
                  </View>

                  {pickJob ? (
                    <>
                      <View key="job" onLayout={spot("job")}>
                        <Label t="งานที่ติดตาม" req />
                        {f.deal ? (
                          <Tap onPress={() => setOpen(open === "job" ? "" : "job")} label={`งานที่ติดตาม ${f.deal.title}`} style={[s.box, { height: undefined, minHeight: 62, paddingLeft: 10, paddingVertical: 8 }, open === "job" && [s.on, u.ring]]}>
                            <Pic uri={f.deal.photo} size={42} r={11} />
                            <View style={{ flex: 1 }}>
                              <T w={500} numberOfLines={3}>
                                {f.deal.title}
                              </T>
                              <T s={13} c={C.sub} numberOfLines={2}>
                                {f.deal.title === f.deal.customer ? "ยังไม่ได้ตั้งชื่องาน" : f.deal.customer}
                              </T>
                            </View>
                            <Icon n="down" />
                          </Tap>
                        ) : (
                          <Box icon="down" v="เลือกงานที่จะไปติดตาม" empty on={open === "job"} onPress={() => setOpen(open === "job" ? "" : "job")} />
                        )}
                      </View>
                      {f.deal?.last ? (
                        <T s={13} c={C.sub} style={{ marginTop: -8, marginHorizontal: 2 }}>
                          <T s={13} w={600}>
                            ครั้งก่อน {dM(f.deal.last.date, today)}
                          </T>{" "}
                          {f.deal.last.summary}
                        </T>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <View key="cus" onLayout={spot("cus")}>
                        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                          <Label t="หน่วยงานหรือลูกค้า" req />
                          {f.own && !isNew ? (
                            <Tap
                              onPress={() => {
                                set({ own: false, cusId: 0, cus: "", place: "", lat: null, lng: null });
                                setOpen("job");
                              }}
                              hit={10}
                              label="เลือกจากงานของฉัน"
                            >
                              <T s={13} w={500} c={C.blueD}>
                                เลือกจากงานของฉัน
                              </T>
                            </Tap>
                          ) : null}
                        </View>
                        <InBox style={[s.box, { height: undefined }, open === "cus" && [s.on, u.ring]]}>
                          <Input
                            ref={cusRef}
                            lead
                            wrap
                            w={600}
                            value={f.cus}
                            maxLength={255}
                            onFocus={() => setOpen("cus")}
                            onChangeText={(t) => {
                              set({ cus: t, cusId: 0 });
                              if (open !== "cus") setOpen("cus");
                            }}
                            placeholder="ชื่อหน่วยงานหรือชื่อคนก็ได้"
                            accessibilityLabel="หน่วยงานหรือลูกค้า"
                            style={s.long}
                          />
                        </InBox>
                      </View>
                      {keepDeal ? null : (
                        <View>
                          <Label t="ชื่องาน" />
                          <InBox ring={[s.on, u.ring]} style={[s.box, { height: undefined }]}>
                            <Input
                              w={600}
                              value={f.title}
                              maxLength={255}
                              onFocus={() => setOpen("")}
                              onChangeText={(t) => set({ title: t })}
                              placeholder="เช่น ไฟส่องสว่างถนน 12 จุด"
                              accessibilityLabel="ชื่องาน"
                              wrap
                              style={s.long}
                            />
                          </InBox>
                        </View>
                      )}
                    </>
                  )}

                  <View>
                    <Label t="สถานที่" req={mode !== "off"} />
                    <Tap onPress={() => (setOpen(""), setMap(true))} label={`สถานที่ ${f.place || "ค้นหาใน Google Maps"}`} style={[s.box, { minHeight: 54, height: undefined, paddingVertical: 10 }]}>
                      <View style={{ flex: 1 }}>
                        <T w={f.place ? 500 : 400} c={f.place ? C.ink : C.mute} numberOfLines={3}>
                          {where || "ค้นหาใน Google Maps"}
                        </T>
                        {addr ? (
                          <T s={13} c={C.soft} numberOfLines={2}>
                            {addr}
                          </T>
                        ) : null}
                      </View>
                      <Icon n="pin" c={C.blue} />
                    </Tap>
                    {f.place && f.lat === null ? (
                      <T s={13} c={C.sub} style={{ marginTop: 6, marginHorizontal: 2 }}>
                        ยังไม่ได้ปักหมุด แตะเพื่อค้นหาแล้วปัก งานจะขึ้นบนแผนที่
                      </T>
                    ) : null}
                  </View>
                </>
              )}

              {mode === "off" ? null : (
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <Field req flex={1.5} t="วันที่" v={`${dayShort(f.date, today)}${off ? ` ${leaveName(f.leave)}` : ""}`} icon="cal" on={pop === "day"} onPress={() => (setOpen(""), setPop("day"))} />
                  {off ? null : (
                    <Field
                      flex={1}
                      t="เวลาไป"
                      v={f.time ? `${f.time} น.` : "ไม่ระบุ"}
                      empty={!f.time}
                      icon="clock"
                      on={pop === "time"}
                      onPress={() => {
                        setOpen("");
                        setPop("time");
                      }}
                    />
                  )}
                </View>
              )}
              {off ? null : (
                <View>
                  <Label t="รายละเอียดงาน" />
                  <InBox ring={[s.on, u.ring, { paddingVertical: 9 }]} style={[s.box, { height: undefined, paddingVertical: 10 }]}>
                    <Input
                      w={600}
                      multiline
                      scrollEnabled={false}
                      value={f.detail}
                      onFocus={() => setOpen("")}
                      onChangeText={(t) => set({ detail: t })}
                      placeholder={pickJob ? "ไปติดตามเรื่องอะไร" : "ไปทำอะไร เช่น ส่งใบเสนอราคา"}
                      accessibilityLabel="รายละเอียดงาน"
                      style={{ flex: 1, minHeight: 50, lineHeight: 25, textAlignVertical: "top" }}
                    />
                  </InBox>
                </View>
              )}
              {/* รายการให้เลือก ลอยทับช่องด้านล่าง ไม่ดันช่องอื่น · อยู่ท้ายสุดในกล่องเลื่อน จึงแตะได้ทั้งแผ่นบน Android */}
              {open && !off && top[open] !== undefined ? (
                <>
                  {open === "cus" ? null : <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen("")} accessible={false} />}
                  <View key={open} style={[s.pop, { top: top[open] ?? 0 }]} onLayout={(e) => setMenuH(e.nativeEvent.layout.height)}>
                    {open === "stage" ? (
                      <View style={[s.op, u.menu]}>
                        {stages.map((x) => (
                          <Tap key={x.id} onPress={() => pickStage(x.id)} on={x.id === f.stage} label={x.name} style={[s.opt, x.id === f.stage && { backgroundColor: C.blue }]}>
                            <T w={x.id === f.stage ? 600 : 400} c={x.id === f.stage ? "#FFF" : C.ink}>
                              {x.name}
                            </T>
                          </Tap>
                        ))}
                      </View>
                    ) : open === "job" ? (
                      <DealList
                        sel={f.deal?.id}
                        onPick={takeDeal}
                        onOwn={() => {
                          set({ own: true, deal: null, cusId: 0, cus: "", title: "", place: "", lat: null, lng: null });
                          goField("cus");
                        }}
                      />
                    ) : (
                      <CustomerList q={f.cus} picked={f.cusId} onPick={takeCus} />
                    )}
                  </View>
                </>
              ) : null}
            </FormScroll>
            <View style={s.foot}>
              <Cta wash busy={busy} off={!can} t={can ? cta : `${need[missing[0][0]]}${mode === "off" ? "ก่อน" : "ก่อนบันทึก"}`} onPress={() => save()} />
            </View>
          </>
        )}
      </Sheet>
      {pop === "day" ? (
        <Pop onClose={() => setPop("")}>
          <CalendarBox
            value={f.date < today ? today : f.date}
            info={info}
            onPick={(d) => {
              set({ date: d });
              if (mode === "edit") setPop("");
            }}
            leave={f.leave}
            onLeave={
              mode === "edit"
                ? undefined
                : (k) => {
                    set({ leave: k });
                    setPop("");
                  }
            }
          />
        </Pop>
      ) : null}
      {pop === "time" ? (
        <Pop onClose={() => setPop("")}>
          <TimeBox title="เวลาไป" value={f.time || "09:00"} date={f.date} info={info} onChange={(t) => set({ time: t })} onClear={() => (set({ time: "" }), setPop(""))} onDone={() => (set({ time: f.time || "09:00" }), setPop(""))} />
        </Pop>
      ) : null}
      <PinPickerModal
        visible={map}
        title="ปักหมุดสถานที่"
        initial={f.lat !== null && f.lng !== null ? { lat: f.lat, lng: f.lng } : null}
        onClose={() => setMap(false)}
        onPick={(p) => {
          setMap(false);
          set({ place: p.address.replace(/ · /g, " ") || "จุดที่ปักหมุดเอง", lat: p.lat, lng: p.lng });
        }}
      />
    </>
  );
}

/** ลูกค้ารายนี้มีงานค้างอยู่: ให้เลือกว่าติดตามงานเดิมหรือเปิดงานใหม่ (ใช้ทั้งลงแผนและงานนอกแผน) */
export function useDupAsk() {
  const { boot } = useSales();
  const { show } = useAsk();
  const follow = boot.stages.find((x) => x.kind === "open" && !isNewStage(boot, x.id))?.id;
  return (deals: Deal[], go: (o: Partial<PlanInput>) => void) => {
    const d = deals[0];
    show({
      t: "ลูกค้ารายนี้มีงานอยู่แล้ว",
      it: d ? [d.title || d.customer.name, deals.length > 1 ? `และอีก ${deals.length - 1} งาน` : d.stage] : undefined,
      p: "ไปติดตามงานเดิม หรือเปิดเป็นงานใหม่",
      n: "เปิดงานใหม่",
      onN: () => go({ new_deal: 1 }),
      g: "ติดตามงานเดิม",
      onG: () => d && go({ deal_id: d.id, ...(follow ? { stage_id: follow } : {}) }),
    });
  };
}

function DealList({ sel, onPick, onOwn }: { sel?: number; onPick: (d: Deal) => void; onOwn: () => void }) {
  const today = useToday();
  const [q, setQ] = useState("");
  const [r, setR] = useState<{ deals: Deal[]; err: string } | null>(null);
  useEffect(() => {
    let on = true;
    const t = setTimeout(
      () => {
        salesApi
          .myDeals(q.trim())
          .then((x) => on && setR({ deals: x.deals, err: "" }))
          .catch((e) => on && setR({ deals: [], err: e.message }));
      },
      q ? 300 : 0,
    );
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [q]);
  return (
    <View style={[s.op, u.menu, { padding: 8, paddingBottom: 0 }]}>
      <View style={s.find}>
        <Icon n="search" c={C.mute} />
        <Input lead value={q} onChangeText={setQ} placeholder="ค้นชื่องานหรือลูกค้า" accessibilityLabel="ค้นชื่องานหรือลูกค้า" style={{ flex: 1, height: 46 }} />
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 8, paddingTop: 10, paddingBottom: 4 }}>
        <T s={13} c={C.soft}>
          งานของฉันที่ยังไม่จบ
        </T>
        <T s={13} c={C.soft}>
          ไปล่าสุด
        </T>
      </View>
      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 248 }} showsVerticalScrollIndicator={false}>
        {!r ? <ActivityIndicator color={C.blue} style={{ margin: 20 }} /> : null}
        {r && !r.deals.length ? (
          <T s={14} c={C.sub} style={{ padding: 12 }}>
            {r.err || (q ? "ไม่พบงานที่ค้นหา" : "ยังไม่มีงานที่กำลังติดตาม")}
          </T>
        ) : null}
        {r?.deals.map((d) => (
          <Tap key={d.id} onPress={() => onPick(d)} on={d.id === sel} label={`${d.title} ${d.customer.name}`} style={[s.jz, d.id === sel && { backgroundColor: "#E3EDFE" }]}>
            <Pic uri={d.photo} size={44} r={11} />
            <View style={{ flex: 1 }}>
              <T w={500} numberOfLines={3}>
                {d.title || d.customer.name}
              </T>
              <T s={13} c={C.sub} numberOfLines={2}>
                {!d.title || d.title === d.customer.name ? "ยังไม่ได้ตั้งชื่องาน" : d.customer.name}
              </T>
            </View>
            <T s={13} c={C.sub}>
              {d.last_visit ? dM(d.last_visit.date, today) : "-"}
            </T>
          </Tap>
        ))}
      </ScrollView>
      <Tap onPress={onOwn} label="ไม่มีในรายการ ใส่ชื่อลูกค้าเอง" style={s.own}>
        <T s={14} w={500} c={C.blueD}>
          ไม่มีในรายการ ใส่ชื่อลูกค้าเอง
        </T>
      </Tap>
    </View>
  );
}
function CustomerList({ q, picked, onPick }: { q: string; picked: number; onPick: (c: Customer) => void }) {
  const [r, setR] = useState<Customer[]>([]);
  const key = q.trim();
  useEffect(() => {
    if (key.length < 2 || picked) return setR([]);
    let on = true;
    const t = setTimeout(() => {
      salesApi
        .customers(key)
        .then((x) => on && setR(x.customers))
        .catch(() => {});
    }, 300);
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [key, picked]);
  if (!r.length) return null;
  return (
    <View style={[s.op, u.menu]}>
      <T s={13} c={C.sub} style={{ paddingHorizontal: 14, paddingTop: 4 }}>
        ลูกค้าในระบบ
      </T>
      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 220 }} showsVerticalScrollIndicator={false}>
        {r.map((c) => (
          <Tap key={c.id} onPress={() => onPick(c)} label={c.name} style={[s.opt, { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }]}>
            <T style={{ flex: 1 }}>{c.name}</T>
            {c.province ? (
              <T s={13} c={C.sub}>
                {c.province}
              </T>
            ) : null}
          </Tap>
        ))}
      </ScrollView>
    </View>
  );
}
const Label = ({ t, req }: { t: string; req?: boolean }) => (
  <T s={13} w={500} c="#465773" style={{ marginBottom: 6 }}>
    {t}
    {req ? (
      <T s={13} c={C.red}>
        {" "}
        *
      </T>
    ) : null}
  </T>
);
const Box = ({ v, empty, on, icon, onPress }: { v: string; empty?: boolean; on?: boolean; icon: IconName; onPress: () => void }) => (
  <Tap onPress={onPress} label={v} on={on} style={[s.box, on && [s.on, u.ring]]}>
    <T w={empty ? 400 : 500} c={empty ? C.mute : C.ink} numberOfLines={1} style={{ flex: 1 }}>
      {v}
    </T>
    <Icon n={icon} />
  </Tap>
);

const s = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 20, paddingBottom: 14 },
  foot: { flexDirection: "row", paddingHorizontal: 16, paddingTop: 10 },
  box: { minHeight: 54, height: 54, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: C.edge, backgroundColor: "#FFF", flexDirection: "row", alignItems: "center", gap: 10, ...u.field },
  on: { borderWidth: 2, borderColor: C.blue, paddingHorizontal: 13 },
  long: { flex: 1, minHeight: 50, paddingVertical: 10, lineHeight: 24, textAlignVertical: "center" },
  pop: { position: "absolute", left: 16, right: 16, zIndex: 10, elevation: 10 },
  op: { marginTop: 6, padding: 6, borderRadius: 16, backgroundColor: "#FFF", borderWidth: 1, borderColor: "#D5DFF1" },
  opt: { minHeight: 44, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, justifyContent: "center" },
  find: { flexDirection: "row", alignItems: "center", gap: 10, height: 46, paddingHorizontal: 14, borderRadius: 13, backgroundColor: "#EFF3FA" },
  jz: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 13 },
  own: { height: 50, marginTop: 4, marginHorizontal: -8, paddingHorizontal: 16, justifyContent: "center", borderTopWidth: 1, borderTopColor: "#E4EAF3" },
});
