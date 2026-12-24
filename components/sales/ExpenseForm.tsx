// เบิกค่าใช้จ่าย: เลือกหน้างาน (หลายที่ในวันเดียวกัน) แล้วเลือกว่าเบิกค่าอะไรบ้าง แต่ละค่ามีช่องหลักฐานของตัวเอง
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, ScrollView, StyleSheet, View } from "react-native";
import { Cat, Expense, Plan, Slot, UpFile, newClientKey, salesApi } from "../../service/salesApi";
import { AlertSpec, useAsk } from "./alerts";
import { MAX_FILES, useBusy, useDevice } from "./device";
import { addDays, dM, dayName, money, moneyIn, num, timeOf, typeMoney, useToday } from "./format";
import { C, CloseBtn, Cta, FormScroll, Icon, IconName, InBox, Input, Link, Pic, Pop, Sheet, T, Tap, u } from "./ui";

export const CATS: { k: Cat; t: string; i: IconName }[] = [
  { k: "fuel", t: "ค่าน้ำมัน", i: "fuel" },
  { k: "hotel", t: "ค่าที่พัก", i: "hotel" },
  { k: "other", t: "อื่นๆ", i: "bill" },
];
const SLOTS: { k: Slot; t: string }[] = [
  { k: "slip", t: "สลิปโอนเงิน" },
  { k: "receipt", t: "ใบเสร็จ" },
  { k: "tax", t: "ใบกำกับภาษี" },
  { k: "other", t: "บิลอื่นๆ" },
];
/** keep = ชื่อไฟล์เดิมบนเซิร์ฟเวอร์ · up = ไฟล์ใหม่ที่ยังไม่ได้ส่ง · doc = ไฟล์จากแอปรุ่นเก่า แสดงรวมในช่องบิลอื่นๆ */
type Doc = { key: string; slot: Slot | "doc"; url: string; image: boolean; keep?: string; up?: UpFile };
type Item = { key: string; cat: Cat; amount: string; detail: string; files: Doc[] };
type Site = { id: number; name: string; photo: string; time: string };
export const itemName = (c: Cat, detail: string) => (c === "other" ? detail.trim() || "ค่าอื่นๆ" : CATS.find((x) => x.k === c)!.t);
/** นับที่ตามลูกค้า ไม่ใช่ตามแผน: ลูกค้าเดิมเข้า 2 ครั้ง = "ลูกค้า (เข้า 2 ครั้ง)" ไม่ใช่ "และอีก 1 ที่" */
export const sitesText = (names: string[]) => {
  const u = [...new Set(names)];
  if (u.length > 1) return `${u[0]} และอีก ${u.length - 1} ที่`;
  return (u[0] ?? "") + (names.length > 1 ? ` (เข้า ${names.length} ครั้ง)` : "");
};
export const billAlert = (b: Expense): Pick<AlertSpec, "im" | "it"> => ({
  im: [...new Set(b.items.flatMap((x) => x.files.filter((f) => f.image).map((f) => f.url)))].slice(0, 3),
  it: [b.items.map((x) => itemName(x.cat, x.detail)).join(" "), sitesText(b.plans.map((p) => p.customer)), `${money(b.total)} บาท`],
});

const DAYS_BACK = 30;
let seq = 0;
const K = () => `i${++seq}`;

export function ExpenseForm({ bill, onClose, onSaved, onDelete, onOpenBill }: { bill: Expense | null; onClose: () => void; onSaved: (b: Expense) => void; onDelete: () => void; onOpenBill: (id: number) => void }) {
  const { show, ok, fail } = useAsk();
  const today = useToday();
  const dev = useDevice();
  const { busy, run } = useBusy();
  const ck = useRef(newClientKey()).current;
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [err, setErr] = useState("");
  const [step, setStep] = useState<"site" | "form">(bill ? "form" : "site");
  const [date, setDate] = useState(bill?.date ?? today);
  const [sites, setSites] = useState<Site[]>(() => bill?.plans.map((p) => ({ id: p.id, name: p.customer, photo: p.photo ?? "", time: "" })) ?? []);
  const [items, setItems] = useState<Item[]>(
    () =>
      bill?.items.map((x) => ({
        key: K(),
        cat: x.cat,
        amount: moneyIn(x.amount),
        detail: x.detail,
        files: x.files.map((f) => ({ key: K(), slot: f.slot, url: f.url, image: f.image, keep: f.file })),
      })) ?? [],
  );
  const snap = () => JSON.stringify([date, sites.map((x) => x.id), items.map((x) => [x.cat, x.amount, x.detail, x.files.map((f) => f.key)])]);
  const first = useRef(snap()).current;
  const dirty = bill ? snap() !== first : items.length > 0;
  const [src, setSrc] = useState<{ i: string; slot: Slot } | null>(null);
  const [waitAt, setWaitAt] = useState<{ i: string; slot: Slot } | null>(null); // ช่องที่กำลังรอรูป
  const end = useRef<(() => void) | null>(null);
  const focus = useRef<Record<string, any>>({});

  const load = () => {
    setErr("");
    const from = bill && bill.date < addDays(today, -DAYS_BACK) ? bill.date : addDays(today, -DAYS_BACK);
    const until = addDays(from, 61) < today ? addDays(from, 61) : today;
    salesApi
      .plans(from, until)
      .then((r) => setPlans(r.plans.filter((p) => p.state !== "canceled")))
      .catch((e) => e.code !== "auth" && setErr(e.message));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, []);
  // รูปหน้างานของบิลเดิมมากับรายการแผน
  const photoOf = (x: Site) => x.photo || plans?.find((p) => p.id === x.id)?.photo || "";

  const total = items.reduce((t, x) => t + Math.round(num(x.amount) * 100), 0) / 100;
  const lack = items.flatMap((x) => [
    ...(x.cat === "other" && !x.detail.trim() ? [{ k: `${x.key}d`, t: "รายละเอียดค่าอื่นๆ", d: true }] : []),
    ...(num(x.amount) ? [] : [{ k: `${x.key}a`, t: `ราคา${/^[^\u0E00-\u0E7F]/.test(itemName(x.cat, x.detail)) ? " " : ""}${itemName(x.cat, x.detail)}`, d: false }]),
  ]);
  const need = !items.length ? "เลือกค่าใช้จ่ายก่อน" : lack[0] ? (lack[0].d ? "ใส่ว่าเป็นค่าอะไร" : `ใส่${lack[0].t}`) : "";
  const it = [items.map((x) => itemName(x.cat, x.detail)).join(" "), sitesText(sites.map((x) => x.name)), `${money(total)} บาท`];

  const close = () => {
    if (!dirty) return onClose();
    show({
      t: bill ? "ยังไม่ได้บันทึกที่แก้ไข" : "ยังไม่ได้บันทึกบิล",
      it: items.length ? it : undefined,
      p: bill ? "ปิดหน้านี้ตอนนี้ บิลจะกลับไปเป็นแบบเดิม" : "ปิดตอนนี้ ที่กรอกไว้จะหาย",
      n: bill ? "ปิดหน้านี้" : "ทิ้งบิลนี้",
      nRed: true,
      onN: onClose,
      g: bill ? "แก้ไขต่อ" : "กรอกต่อ",
    });
  };
  const setI = (key: string, o: Partial<Item>) => setItems((q) => q.map((x) => (x.key === key ? { ...x, ...o } : x)));
  const addItem = (cat: Cat) => {
    setItems((q) => [...q, { key: K(), cat, amount: "", detail: "", files: [] }]);
    end.current?.();
  };
  const addFiles = (to: { i: string; slot: Slot }, image: boolean) => (f: UpFile[]) =>
    setItems((q) => q.map((x) => (x.key === to.i ? { ...x, files: [...x.files, ...f.map((up) => ({ key: K(), slot: to.slot, url: image ? up.uri : "", image, up }))] } : x)));
  const attach = (how: "camera" | "library" | "pdf") => {
    const to = src!;
    setSrc(null);
    setWaitAt(to);
    void dev[how](addFiles(to, how !== "pdf"), MAX_FILES - items.reduce((n, x) => n + x.files.filter((f) => f.up).length, 0));
  };

  const save = () => {
    if (need) {
      if (!items.length) return show({ t: "ยังไม่ได้เลือกค่าใช้จ่าย", p: "แตะค่าที่จะเบิกอย่างน้อย 1 อย่างก่อนบันทึก", g: "เลือกค่าใช้จ่าย" });
      const go = () => setTimeout(() => focus.current[lack[0].k]?.focus(), 80);
      if (lack.length > 1) return show({ t: "ยังกรอกไม่ครบ", ls: lack.map((x) => x.t), p: "กรอกให้ครบก่อนบันทึก", g: "กรอกต่อ", onG: go });
      if (lack[0].d) return show({ t: "ยังไม่ได้ใส่ว่าเป็นค่าอะไร", p: "ค่าอื่นๆ ต้องใส่รายละเอียดด้วย", g: "ไปใส่รายละเอียด", onG: go });
      return show({ t: "ยังไม่ได้ใส่ยอดเงิน", p: `${lack[0].t} ยังว่างอยู่ ใส่ก่อนบันทึก`, g: "ไปใส่ราคา", onG: go });
    }
    void run(async () => {
      const up = items.flatMap((x, i) => x.files.filter((f) => f.up).map((f) => ({ f: f.up!, ref: `${i}|${f.slot}` })));
      try {
        const r = await salesApi.expenseSave({
          ...(bill ? { id: bill.id, version: bill.version } : {}),
          client_key: ck,
          date,
          plan_ids: sites.map((x) => x.id).join(","),
          items: JSON.stringify(items.map((x) => ({ cat: x.cat, amount: num(x.amount), detail: x.detail.trim(), keep: x.files.filter((f) => f.keep).map((f) => f.keep) }))),
          file: up.map((x) => x.f),
          file_ref: up.map((x) => x.ref),
        });
        onSaved(r.expense);
        ok(bill ? "แก้ไขบิลแล้ว" : "บันทึกบิลแล้ว", it);
      } catch (e: any) {
        if (e.code === "plan_in_other_claim") load();
        fail("บันทึกบิลไม่สำเร็จ", e, save);
      }
    });
  };

  if (step === "site")
    return (
      <SitePicker
        plans={plans}
        err={err}
        retry={load}
        bill={bill}
        date={date}
        sel={sites.map((x) => x.id)}
        onClose={() => (bill || items.length ? setStep("form") : onClose())}
        onOpenBill={bill || items.length ? undefined : onOpenBill}
        onNext={(d, ps) => {
          setDate(d);
          setSites(ps.map((p) => ({ id: p.id, name: p.customer.name, photo: p.photo, time: p.time })));
          setStep("form");
        }}
      />
    );

  const S = src ? SLOTS.find((x) => x.k === src.slot)! : null;
  const SI = src ? items.find((x) => x.key === src.i) : null;
  const inSlot = (x: Item, k: Slot) => x.files.filter((f) => f.slot === k || (k === "other" && f.slot === "doc"));
  return (
    <>
      <Sheet onClose={close}>
        {(kb) => (
          <>
            <Head t={bill ? "แก้ไขบิล" : "เบิกค่าใช้จ่าย"} onClose={close} />
            <FormScroll endRef={end} style={{ flexShrink: 1 }} content={{ paddingHorizontal: 16, paddingBottom: 14 }}>
              {bill?.state === "returned" && bill.return_reason ? (
                <View style={s.ret}>
                  <T s={13} w={600} c={C.red}>
                    บิลถูกส่งกลับให้แก้
                  </T>
                  <T s={14}>{bill.return_reason}</T>
                </View>
              ) : null}
              <View style={{ flexDirection: "row", gap: 12, paddingBottom: 14 }}>
                <Collage list={sites.map(photoOf)} />
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <T w={600} style={sites.length > 1 ? undefined : { flex: 1 }}>
                      {sites.length > 1 ? `${sites.length} หน้างาน` : sites[0]?.name}
                    </T>
                    {sites.length > 1 ? (
                      <T s={13} c={C.soft} style={{ flex: 1 }}>
                        {dayName(date, today)} {dM(date, today)}
                      </T>
                    ) : null}
                    <Link t="เปลี่ยน" onPress={() => setStep("site")} />
                  </View>
                  <T s={13} c={C.soft}>
                    {sites.length > 1 ? sites.map((x) => x.name).join(", ") : `${dayName(date, today)} ${dM(date, today)}`}
                  </T>
                </View>
              </View>

              {items.map((x) => {
                const ct = CATS.find((c) => c.k === x.cat)!;
                return (
                  <View key={x.key} style={s.item}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
                      <Icon n={ct.i} s={22} c={C.blue} w={1.8} />
                      <T s={16} w={600} c={C.blue} style={{ flex: 1 }}>
                        {ct.t}
                      </T>
                      <Tap onPress={() => setItems((q) => q.filter((y) => y.key !== x.key))} hit={12} label={`เอา${itemName(x.cat, x.detail)}ออก`}>
                        <T s={14} c={C.mute}>
                          เอาออก
                        </T>
                      </Tap>
                    </View>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      {x.cat === "other" ? (
                        <InBox ring={u.ring} style={[s.in, { flex: 1 }]}>
                          <Input ref={(r: any) => void (focus.current[`${x.key}d`] = r)} w={600} value={x.detail} maxLength={300} onChangeText={(t) => setI(x.key, { detail: t })} placeholder="ค่าอะไร" accessibilityLabel="รายละเอียดค่าอื่นๆ" style={{ flex: 1, height: 50 }} />
                        </InBox>
                      ) : null}
                      <InBox ring={u.ring} style={[s.in, { flex: 1 }]}>
                        <Input ref={(r: any) => void (focus.current[`${x.key}a`] = r)} s={18} w={600} value={x.amount} inputMode="decimal" onChangeText={(t) => setI(x.key, { amount: typeMoney(t) })} placeholder="0" accessibilityLabel={`ราคา${itemName(x.cat, x.detail)}`} style={{ flex: 1, height: 50 }} />
                        <T w={500} c={C.soft}>
                          บาท
                        </T>
                      </InBox>
                    </View>
                    <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
                      {SLOTS.map((v) => {
                        const L = inSlot(x, v.k);
                        const f = L[L.length - 1];
                        return (
                          <Tap key={v.k} onPress={() => setSrc({ i: x.key, slot: v.k })} label={`แนบ${v.t} ${itemName(x.cat, x.detail)}`} style={{ flex: 1 }}>
                            <View style={[s.ev, src?.i === x.key && src.slot === v.k && { boxShadow: `0px 0px 0px 2px ${C.blue}` }]}>
                              {dev.loading && waitAt?.i === x.key && waitAt.slot === v.k ? <ActivityIndicator color={C.blue} /> : f ? f.image ? <Image source={{ uri: f.url }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <Icon n="pdf" s={22} c={C.blueD} w={1.8} /> : <Icon n="cam" s={21} c={C.blueD} w={1.8} />}
                              {L.length > 1 ? (
                                <View style={s.evN}>
                                  <T s={12} w={600} c="#FFF" maxFontSizeMultiplier={1}>
                                    {L.length} ไฟล์
                                  </T>
                                </View>
                              ) : null}
                            </View>
                            <T s={13} w={500} c={C.body} style={{ textAlign: "center", marginTop: 4 }} numberOfLines={1} maxFontSizeMultiplier={1}>
                              {v.t}
                            </T>
                          </Tap>
                        );
                      })}
                    </View>
                  </View>
                );
              })}
              {items.length ? null : (
                <View style={s.item}>
                  <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, marginBottom: 10 }}>
                    <T s={16} w={600}>
                      เบิกค่าอะไรบ้าง
                    </T>
                    <T s={13} c={C.sub}>
                      เพิ่มได้หลายอย่าง
                    </T>
                  </View>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    {CATS.map((c) => (
                      <Big key={c.k} i={c.i} t={c.t} onPress={() => addItem(c.k)} />
                    ))}
                  </View>
                </View>
              )}
            </FormScroll>
            <View style={[s.foot, items.length > 0 && { borderTopWidth: 1, borderTopColor: C.line }]}>
              {items.length && !kb ? (
                <View style={{ flexDirection: "row", gap: 8, marginBottom: 10 }}>
                  {CATS.map((c) => (
                    <Tap key={c.k} onPress={() => addItem(c.k)} label={`เพิ่ม${c.k === "other" ? "ค่าอื่นๆ" : c.t}`} style={s.more}>
                      <Icon n="plus" s={16} c={C.blueD} w={2.4} />
                      <T s={14} w={500} c={C.blueD} numberOfLines={1} maxFontSizeMultiplier={1.05}>
                        {c.t}
                      </T>
                    </Tap>
                  ))}
                </View>
              ) : null}
              <View style={{ flexDirection: "row", gap: 8 }}>
                {bill && !kb ? (
                  <Tap onPress={onDelete} disabled={busy} label="ลบบิล" style={s.del}>
                    <Icon n="bin" s={18} c={C.red} />
                    <T w={600} c={C.red}>
                      ลบ
                    </T>
                  </Tap>
                ) : null}
                <Cta busy={busy} off={!!need || dev.loading} t={dev.loading ? "กำลังเตรียมรูป" : need || `บันทึก ${money(total)} บาท`} onPress={() => !dev.loading && save()} />
              </View>
            </View>
          </>
        )}
      </Sheet>
      {src && S && SI ? (
        <Pop float={false} onClose={() => setSrc(null)}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 }}>
            <T s={16} w={600}>
              {S.t}
            </T>
            <T s={13} c={C.sub} numberOfLines={1} style={{ flex: 1 }}>
              {itemName(SI.cat, SI.detail)}
            </T>
            <CloseBtn onPress={() => setSrc(null)} />
          </View>
          {inSlot(SI, src.slot).length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 14 }}>
              {inSlot(SI, src.slot).map((f) => (
                <View key={f.key} style={{ width: 84 }}>
                  <View style={[s.ev, { height: 84 }]}>{f.image ? <Image source={{ uri: f.url }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <Icon n="pdf" s={26} c={C.blueD} w={1.8} />}</View>
                  <Tap onPress={() => setI(SI.key, { files: SI.files.filter((y) => y.key !== f.key) })} label="เอาไฟล์ออก" style={s.x}>
                    <View style={s.xI}>
                      <Icon n="x" s={12} c="#FFF" w={3} />
                    </View>
                  </Tap>
                </View>
              ))}
            </ScrollView>
          ) : null}
          <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 16 }}>
            <Big h={72} i="cam" t="ถ่ายรูป" onPress={() => attach("camera")} />
            <Big h={72} i="lib" t="คลังรูป" onPress={() => attach("library")} />
            <Big h={72} i="pdf" t="ไฟล์ PDF" onPress={() => attach("pdf")} />
          </View>
        </Pop>
      ) : null}
    </>
  );
}

function SitePicker({ plans, err, retry, bill, date, sel, onClose, onOpenBill, onNext }: { plans: Plan[] | null; err: string; retry: () => void; bill: Expense | null; date: string; sel: number[]; onClose: () => void; onOpenBill?: (id: number) => void; onNext: (d: string, ps: Plan[]) => void }) {
  const today = useToday();
  const { show } = useAsk();
  const used = (p: Plan) => p.claim_id !== null && p.claim_id !== bill?.id;
  const days = useMemo(() => [...new Set((plans ?? []).map((p) => p.date))].sort().reverse(), [plans]);
  const [day, setDay] = useState("");
  const [ids, setIds] = useState<number[]>(sel);
  const of = (d: string) => (plans ?? []).filter((p) => p.date === d);
  const free = (d: string) => of(d).filter((p) => !used(p));
  const open = (d: string) => {
    setDay(d);
    const f = free(d);
    setIds(d === date && sel.length ? sel : f.length === 1 ? [f[0].id] : []);
  };
  useEffect(() => {
    // เปิดมาที่วันของบิล หรือวันล่าสุดที่มีงาน
    if (plans && !day && days.length) open(sel.length && days.includes(date) ? date : days[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plans]);
  const cur = of(day);
  const fr = free(day);
  const every = fr.length > 0 && fr.every((p) => ids.includes(p.id));
  const next = () => {
    if (!ids.length) return show({ t: "ยังไม่ได้เลือกหน้างาน", p: "เลือกหน้างานที่จะเบิกอย่างน้อย 1 ที่", g: "เลือกหน้างาน" });
    onNext(day, cur.filter((p) => ids.includes(p.id)));
  };
  return (
    <Sheet onClose={onClose}>
      {() => (
        <>
          <Head t="เลือกหน้างานที่จะเบิก" sub="เลือกได้หลายที่ในวันเดียวกัน" onClose={onClose} />
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 8 }} showsVerticalScrollIndicator={false}>
            {err ? (
              <View style={{ gap: 12, paddingBottom: 8 }}>
                <T c={C.sub}>{err}</T>
                <View style={{ flexDirection: "row" }}>
                  <Cta t="ลองใหม่" h={46} onPress={retry} />
                </View>
              </View>
            ) : !plans ? (
              <ActivityIndicator color={C.blue} style={{ margin: 32 }} />
            ) : !days.length ? (
              <T c={C.sub} style={{ paddingBottom: 12 }}>
                {DAYS_BACK} วันที่ผ่านมายังไม่มีงานในแผน ลงแผนงานก่อน แล้วค่อยกลับมาเบิก
              </T>
            ) : (
              <>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, height: 36 }}>
                  <T s={15} w={600} c={C.blue}>
                    {day ? dayName(day, today) : ""}
                  </T>
                  <T s={14} c={C.sub} style={{ flex: 1 }}>
                    {day ? dM(day, today) : ""}
                  </T>
                  {fr.length > 1 ? <Link t={every ? "เอาออกทั้งหมด" : "เลือกทั้งหมด"} onPress={() => setIds(every ? [] : fr.map((p) => p.id))} /> : null}
                </View>
                {cur.map((p) => {
                  const u = used(p);
                  const on = ids.includes(p.id) && !u;
                  return (
                    <Tap
                      key={p.id}
                      disabled={u && !onOpenBill}
                      on={on}
                      label={`${p.customer.name}${u ? " เบิกไปแล้ว" : ""}`}
                      scale={0.99}
                      onPress={() => (u ? onOpenBill?.(p.claim_id!) : setIds((q) => (q.includes(p.id) ? q.filter((x) => x !== p.id) : [...q, p.id])))}
                      style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }}
                    >
                      <Pic uri={p.photo} size={52} />
                      <View style={{ flex: 1 }}>
                        <T w={500} c={on ? C.blueD : u ? C.mute : C.ink}>
                          {p.customer.name}
                        </T>
                        <T s={13} c={C.sub}>
                          {p.time ? `${p.time} น.` : p.report_at ? `${timeOf(p.report_at)} น.` : "ไม่ระบุเวลา"}
                        </T>
                      </View>
                      {u ? (
                        <T s={13} w={onOpenBill ? 600 : 400} c={onOpenBill ? C.blueD : C.mute}>
                          {onOpenBill ? "ดูบิลเดิม" : "อยู่ในบิลอื่นแล้ว"}
                        </T>
                      ) : (
                        <View style={[s.ck, on && { borderWidth: 0, backgroundColor: C.blue }]}>{on ? <Icon n="check" s={16} c="#FFF" w={3} /> : null}</View>
                      )}
                    </Tap>
                  );
                })}
                {days
                  .filter((d) => d !== day)
                  .map((d) => {
                    const n = free(d).length;
                    return (
                      <Tap key={d} onPress={() => open(d)} label={`${dayName(d, today)} ${dM(d, today)}`} scale={1} style={s.oth}>
                        <T w={600}>{dayName(d, today)}</T>
                        <T s={14} c={C.sub} style={{ flex: 1 }}>
                          {dM(d, today)}
                        </T>
                        <T s={13} c={C.sub}>
                          {!n ? "เบิกแล้ว" : n < of(d).length ? `เหลือ ${n} หน้างาน` : `${n} หน้างาน`}
                        </T>
                        <Icon n="down" c={C.sub} />
                      </Tap>
                    );
                  })}
              </>
            )}
          </ScrollView>
          {plans && days.length ? (
            <View style={{ flexDirection: "row", paddingHorizontal: 16, paddingTop: 10 }}>
              <Cta off={!ids.length} t={ids.length ? `ต่อไป ${ids.length} หน้างาน` : "เลือกหน้างานก่อน"} onPress={next} />
            </View>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

const Head = ({ t, sub, onClose }: { t: string; sub?: string; onClose: () => void }) => (
  <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 20, paddingBottom: 12 }}>
    <View style={{ flex: 1 }}>
      <T s={18} w={600}>
        {t}
      </T>
      {sub ? (
        <T s={13} c={C.sub}>
          {sub}
        </T>
      ) : null}
    </View>
    <CloseBtn onPress={onClose} />
  </View>
);
const Big = ({ i, t, onPress, h = 88 }: { i: IconName; t: string; onPress: () => void; h?: number }) => (
  <Tap onPress={onPress} label={t} style={[s.big, { height: h }]}>
    <Icon n={i} s={24} c={C.blueD} w={1.8} />
    <T w={500} c={C.blueD}>
      {t}
    </T>
  </Tap>
);
/** รูปหน้างานรวมในช่องเดียว 1-4 รูป */
function Collage({ list }: { list: string[] }) {
  const L = list.slice(0, 4);
  if (L.length < 2) return <Pic uri={L[0]} size={52} />;
  const tall = L.length === 2 || L.length === 3;
  return (
    <View style={{ width: 52, height: 52, borderRadius: 14, overflow: "hidden", flexDirection: "row", flexWrap: "wrap", gap: 2 }}>
      {tall ? (
        <>
          <Pic uri={L[0]} size={25} r={0} style={{ height: 52 }} />
          <View style={{ gap: 2 }}>
            {L.slice(1).map((x, i) => (
              <Pic key={i} uri={x} size={25} r={0} style={L.length === 2 ? { height: 52 } : undefined} />
            ))}
          </View>
        </>
      ) : (
        L.map((x, i) => <Pic key={i} uri={x} size={25} r={0} />)
      )}
    </View>
  );
}

const s = StyleSheet.create({
  ret: { marginBottom: 14, padding: 14, borderRadius: 16, backgroundColor: "#FDECEC" },
  item: { paddingVertical: 14, borderTopWidth: 1, borderTopColor: C.line },
  in: { flexDirection: "row", alignItems: "center", gap: 8, height: 54, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1.5, borderColor: "#B9C8E6", backgroundColor: "#FFF" },
  ev: { height: 54, borderRadius: 14, overflow: "hidden", backgroundColor: C.tint2, alignItems: "center", justifyContent: "center" },
  evN: { position: "absolute", right: 4, bottom: 4, paddingHorizontal: 5, borderRadius: 6, backgroundColor: "rgba(15,23,42,.72)" },
  foot: { paddingHorizontal: 16, paddingTop: 10 },
  more: { flex: 1, height: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 16, backgroundColor: C.tint2 },
  big: { flex: 1, alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 16, backgroundColor: C.tint2 },
  del: { height: 54, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 6 },
  x: { position: "absolute", right: -8, top: -8, width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  xI: { width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(15,23,42,.7)", alignItems: "center", justifyContent: "center" },
  ck: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: "#94A3B8", alignItems: "center", justifyContent: "center" },
  oth: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 56, borderTopWidth: 1, borderTopColor: C.line },
});
