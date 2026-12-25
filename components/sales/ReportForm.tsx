// บันทึกเข้าหน้างาน — สรุป รูป ผลการเข้าพบ (ได้งาน / ไม่ได้งาน / เว้นไว้)
//   เปิดจากแผน (plan) หรืองานนอกแผน (off = ช่องเดียวกับฟอร์มลงแผน เซิร์ฟเวอร์สร้างแผนกับรายงานพร้อมกัน)
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Keyboard, Platform, StyleSheet, View } from "react-native";
import { Plan, PlanInput, Report, UpFile, newClientKey, salesApi } from "../../service/salesApi";
import { useScreenInsets } from "./insets";
import { useAsk } from "./alerts";
import { useSales } from "./ctx";
import { MAX_FILES, navigateTo, quietHere, useBusy, useDevice } from "./device";
import { dM, distText, hhmm, money, moneyIn, num, timeOf, typeMoney, useToday } from "./format";
import { useDupAsk } from "./PlanForm";
import { NoteLine, Radio } from "./QueueSheets";
import { C, CloseBtn, Cta, FormScroll, Icon, InBox, Input, Link, Pic, Sheet, T, Tap, useBack, useKeyboard } from "./ui";

type Shot = { key: string; uri: string; keep?: string; file?: UpFile; at: string; lat: string; lng: string };
type Won = { title: string; value: string; detail: string };
const OTHER = "อื่น ๆ";
const stamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${hhmm(d)}`;
};

export function ReportForm({ plan, off, offName, report, onClose, onSaved }: { plan: Plan | null; off?: PlanInput; offName?: string; report: Report | null; onClose: () => void; onSaved: (p: Plan) => void }) {
  const { boot } = useSales();
  const { show, ok, fail } = useAsk();
  const dev = useDevice();
  const askDup = useDupAsk();
  const today = useToday();
  const ins = useScreenInsets();
  const { up, lift } = useKeyboard();
  const { busy, run } = useBusy();
  const ro = !!report && !report.can_edit;
  const name = plan?.customer.name ?? offName ?? "";
  const dealName = plan?.deal?.title || plan?.title || off?.title || name;
  // เข้าพบงานที่ได้ไปแล้ว: เลือกไม่ได้งานไม่ได้ · เพิ่มได้เฉพาะงานใหม่ที่ลูกค้าให้เพิ่ม (ชื่อต้องไม่ซ้ำงานเดิม)
  const wonBefore = !report?.won && !report?.lost && plan?.deal?.status === "won" ? plan.deal.title || name : "";
  const ck = useRef(newClientKey()).current;
  const sumRef = useRef<any>(null);

  const [sum, setSum] = useState(report?.summary ?? "");
  const [pics, setPics] = useState<Shot[]>(() => (report?.photos ?? []).map((p) => ({ key: p.file, uri: p.url, keep: p.file, at: p.at, lat: "", lng: "" })));
  const [won, setWon] = useState<Won | null>(() => (report?.won ? { title: report.won.title, value: report.won.value ? moneyIn(report.won.value, 12) : "", detail: report.won.detail } : null));
  const splitLost = (r: string) => (boot.lost_reasons.includes(r) ? { r, n: "" } : { r: OTHER, n: r });
  const [lost, setLost] = useState<{ r: string; n: string } | null>(() => (report?.lost ? splitLost(report.lost.reason) : null));
  const [open, setOpen] = useState<"" | "won" | "lost">("");
  const first = useRef(JSON.stringify([sum, pics.map((p) => p.key), won, lost])).current;
  const dirty = !ro && JSON.stringify([sum, pics.map((p) => p.key), won, lost]) !== first;

  // ร่างในเครื่อง (เฉพาะรายงานใหม่): ปิดแอปกลางคันแล้วเปิดงานเดิมอีกครั้ง ที่กรอกไว้ยังอยู่ · ส่งสำเร็จ = ลบร่าง · เก่ากว่า 3 วัน = ทิ้ง
  const draftKey = report ? "" : `salesReportDraft:${boot.me.id}:${plan ? plan.id : `off:${offName ?? ""}`}`;
  const [restored, setRestored] = useState("");
  const loaded = useRef(!draftKey);
  useEffect(() => {
    if (!draftKey) return;
    let live = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(draftKey);
        const d = raw ? JSON.parse(raw) : null;
        if (!d?.at || Date.now() - d.at > 3 * 86400000) {
          if (raw) await AsyncStorage.removeItem(draftKey);
          return;
        }
        // รูปอยู่ในแคชของเครื่อง ถ้าเครื่องล้างไปแล้วก็ข้ามรูปนั้น
        const L: Shot[] = Array.isArray(d.pics) ? d.pics : [];
        const has = await Promise.all(L.map(async (p) => Platform.OS === "web" || (await FileSystem.getInfoAsync(p.uri).then((x) => x.exists, () => false))));
        if (!live) return;
        setSum(d.sum ?? "");
        setPics(L.filter((_, i) => has[i]));
        setWon(d.won ?? null);
        setLost(d.lost ?? null);
        setRestored(hhmm(new Date(d.at)));
      } catch {
      } finally {
        loaded.current = true;
      }
    })();
    return () => {
      live = false;
    };
  }, [draftKey]);
  useEffect(() => {
    if (!draftKey || !loaded.current) return;
    const t = setTimeout(() => {
      const empty = !sum.trim() && !pics.length && !won && !lost;
      (empty ? AsyncStorage.removeItem(draftKey) : AsyncStorage.setItem(draftKey, JSON.stringify({ at: Date.now(), sum, pics: pics.filter((p) => p.file), won, lost }))).catch(() => {});
    }, 500);
    return () => clearTimeout(t);
  }, [draftKey, sum, pics, won, lost]);

  const close = () => {
    if (!dirty) return onClose();
    show({
      t: report ? "ยังไม่ได้บันทึกที่แก้ไข" : "ยังไม่ได้ส่งรายงาน",
      p: report ? "ปิดหน้านี้ตอนนี้ รายงานจะกลับไปเป็นแบบเดิม" : "ที่กรอกไว้เก็บในเครื่องนี้ เปิดงานนี้อีกครั้งจะกรอกต่อได้",
      n: report ? "ปิดหน้านี้" : "ปิดไว้ก่อน",
      nRed: !!report,
      onN: onClose,
      g: report ? "แก้ไขต่อ" : "กรอกต่อ",
    });
  };
  useBack(close, !open);

  const room = MAX_FILES - pics.filter((p) => p.file).length;
  const take = () =>
    dev.camera(async (f) => {
      const at = stamp();
      const keys = f.map((_, i) => `n${Date.now()}${i}`);
      setPics((q) => [...q, ...f.map((x, i) => ({ key: keys[i], uri: x.uri, file: x, at, lat: "", lng: "" }))]);
      // ตำแหน่งตอนถ่าย ได้เมื่อไหร่ค่อยเติม ไม่ให้รอ
      const p = await quietHere(false);
      if (p) setPics((q) => q.map((x) => (keys.includes(x.key) ? { ...x, lat: String(p.lat), lng: String(p.lng) } : x)));
    }, room);
  // รูปจากคลังไม่รู้เวลาถ่ายจริง ส่งเวลาว่าง ไม่แต่งขึ้นมา
  const lib = () => dev.library((f) => setPics((q) => [...q, ...f.map((x, i) => ({ key: `l${Date.now()}${i}`, uri: x.uri, file: x, at: "", lat: "", lng: "" }))]), room);

  const send = (extra?: Partial<PlanInput>) => {
    Keyboard.dismiss();
    const noPic = !pics.length;
    const noSum = !sum.trim();
    const write = () => setTimeout(() => sumRef.current?.focus(), 80);
    if (noPic && noSum) return show({ t: "ยังกรอกไม่ครบ", ls: ["สรุปการเข้าหน้างาน", "รูปถ่ายหน้างาน"], p: "กรอกให้ครบก่อนส่ง", g: "กรอกต่อ", onG: write });
    if (noPic) return show({ t: "ยังไม่มีรูปหน้างาน", p: "ต้องมีอย่างน้อย 1 รูปก่อนบันทึก", n: "คลังรูป", onN: lib, g: "ถ่ายรูป", onG: take });
    if (noSum) return show({ t: "ยังไม่ได้เขียนสรุปผล", p: "เขียนสรุปการเข้าหน้างานก่อนบันทึกรายงาน", g: "ไปเขียนสรุป", onG: write });
    void run(async () => {
      const pin = !!plan && plan.lat !== null;
      // รายงานใหม่ของงานที่ปักหมุดต้องรู้ตำแหน่ง · ไม่มีหมุดหรือนอกแผนใช้ตำแหน่งเท่าที่ได้ · แก้ไขทีหลังไม่ต้องอยู่หน้างาน
      const at = report ? null : pin ? await dev.here(() => send(extra)) : await quietHere(true);
      if (!report && pin && !at) return;
      const add = pics.filter((p) => p.file);
      try {
        const r = await salesApi.reportSave({
          ...(off ?? {}),
          ...(extra ?? {}),
          ...(plan ? { plan_id: plan.id } : { offplan: 1 as const }),
          client_key: ck,
          summary: sum.trim(),
          photo_file: add.map((p) => p.file!),
          photo_at: add.map((p) => p.at),
          photo_lat: add.map((p) => p.lat),
          photo_lng: add.map((p) => p.lng),
          keep_photo: report ? pics.filter((p) => p.keep).map((p) => p.keep!) : undefined,
          // ตำแหน่งเครื่องจริงเท่านั้น (งานนอกแผน เซิร์ฟเวอร์ใช้ช่องเดียวกันนี้เป็นหมุดของแผนด้วย)
          lat: at?.lat,
          lng: at?.lng,
          result: won ? "won" : lost ? "lost" : "",
          won_title: won?.title,
          won_value: won ? String(num(won.value) || "") : undefined,
          won_detail: won?.detail,
          lost_reason: lost?.r,
          lost_note: lost?.n,
        });
        if (draftKey) await AsyncStorage.removeItem(draftKey).catch(() => {});
        onSaved(r.plan);
        ok(report ? "แก้ไขรายงานแล้ว" : "บันทึกรายงานแล้ว", [name, `วันนี้ ${hhmm()} น.`]);
      } catch (e: any) {
        if (e.code === "duplicate_deal") return askDup(e.data.deals ?? [], (o) => send({ ...extra, ...o }));
        if (e.code === "out_of_area")
          return show({
            t: "ยังไม่ถึงหน้างาน",
            far: e.data.distance_m ? distText(Number(e.data.distance_m)) : undefined,
            av: boot.me.avatar,
            p: `เข้าใกล้หมุดไม่เกิน ${e.data.radius_m ?? boot.pin_radius_m} ม. แล้วบันทึกอีกครั้ง ที่กรอกไว้ยังอยู่`,
            n: "ปิด",
            g: "นำทาง",
            onG: () => navigateTo(plan?.lat ?? null, plan?.lng ?? null, plan?.place || name),
          });
        fail("บันทึกรายงานไม่สำเร็จ", e, () => send(extra));
      }
    });
  };

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 25, elevation: 25, backgroundColor: "#FFF", paddingTop: ins.top }]} accessibilityViewIsModal>
      <View style={s.head}>
        <Tap onPress={close} label="ปิด" style={s.x}>
          <Icon n="x" s={24} c={C.ink} />
        </Tap>
        <T s={16} w={600} style={{ flex: 1 }}>
          {ro ? "รายงานเข้าหน้างาน" : report ? "แก้ไขรายงาน" : "บันทึกเข้าหน้างาน"}
        </T>
        {ro ? null : (
          <Tap onPress={() => send()} disabled={busy || dev.loading} label="ส่ง" style={[s.go, (busy || dev.loading) && { opacity: 0.6 }]}>
            <T w={600} c="#FFF">
              {busy ? "กำลังส่ง" : dev.loading ? "รอรูป" : report ? "บันทึก" : "ส่ง"}
            </T>
          </Tap>
        )}
      </View>
      <FormScroll style={{ flex: 1 }} content={{ paddingTop: 6, paddingBottom: 24 }}>
        <View style={s.by}>
          <Pic uri={boot.me.avatar} size={44} r={22} icon="person" />
          <View style={{ flex: 1 }}>
            <T s={15} w={600}>
              {name}
            </T>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Icon n="pin" s={15} c={C.mute} />
              <T s={13} c={C.mute}>
                {report ? `${dM(report.date, today)} ${timeOf(report.at)} น.${report.distance_m !== null ? ` ห่างหมุด ${distText(report.distance_m)}` : ""}` : `วันนี้ ${hhmm()} ปักตำแหน่งให้ตอนส่ง`}
              </T>
            </View>
            {restored ? (
              <T s={13} c={C.blueD}>
                กรอกต่อจากที่ค้างไว้เมื่อ {restored} น.
              </T>
            ) : null}
          </View>
        </View>

        <InBox style={s.sec}>
          <T s={14} w={600} c={C.blue}>
            สรุปการเข้าหน้างาน
          </T>
          {ro ? (
            <T s={15} style={{ lineHeight: 26, marginTop: 4 }}>
              {sum}
            </T>
          ) : (
            <Input ref={sumRef} s={15} multiline scrollEnabled={false} value={sum} onChangeText={setSum} placeholder="วันนี้คุยกับใคร ได้เรื่องอะไรบ้าง" accessibilityLabel="สรุปการเข้าหน้างาน" style={{ marginTop: 4, minHeight: 56, lineHeight: 26, textAlignVertical: "top" }} />
          )}
        </InBox>

        <View style={s.sec}>
          <View style={s.h4}>
            <T s={14} w={600} c={C.blue}>
              รูปถ่ายหน้างาน
            </T>
            <T s={13} c={C.mute}>
              {dev.loading ? "กำลังเตรียมรูป" : pics.length ? `${pics.length} รูป` : "ต้องมีอย่างน้อย 1 รูปก่อนส่ง"}
            </T>
          </View>
          {pics.length || dev.loading ? (
            <View style={s.grid}>
              {pics.map((p) => (
                <View key={p.key} style={s.ph}>
                  <Image source={{ uri: p.uri }} style={{ width: "100%", height: 84, borderRadius: 12, backgroundColor: C.ph }} resizeMode="cover" />
                  {ro ? null : (
                    <Tap onPress={() => setPics((q) => q.filter((x) => x.key !== p.key))} label="เอารูปออก" style={s.del}>
                      <View style={s.delI}>
                        <Icon n="x" s={12} c="#FFF" w={3} />
                      </View>
                    </Tap>
                  )}
                </View>
              ))}
              {dev.loading ? (
                <View style={s.ph}>
                  <View style={{ height: 84, borderRadius: 12, backgroundColor: C.ph, alignItems: "center", justifyContent: "center" }}>
                    <ActivityIndicator color={C.blue} />
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>

        <View style={s.sec}>
          <View style={s.h4}>
            <T s={14} w={600} c={C.blue}>
              ผลการเข้าพบ
            </T>
            {ro ? null : report?.won?.locked ? (
              <T s={13} c={C.mute}>
                แอดมินผูกกับโครงการแล้ว แก้ไม่ได้
              </T>
            ) : won || lost ? (
              <Link t="แก้ไข" onPress={() => setOpen(won ? "won" : "lost")} />
            ) : (
              <T s={13} c={C.mute}>
                ยังไม่ตัดสินใจ เว้นไว้ได้
              </T>
            )}
          </View>
          {won ? (
            <View style={[s.jb, { backgroundColor: "#F1FAF4", borderColor: "#C6E6D0" }]}>
              <View style={s.jbT}>
                <View style={[s.jbI, { backgroundColor: C.green }]}>
                  <Icon n="won" s={22} c="#FFF" />
                </View>
                <T s={16} w={600} style={{ flex: 1 }}>
                  {won.title}
                </T>
              </View>
              {won.detail ? <Row line="#C6E6D0" t="รายละเอียดงาน" v={won.detail} /> : null}
              <View style={[s.jbR, { borderTopColor: "#C6E6D0", flexDirection: "row", alignItems: "center", justifyContent: "space-between" }]}>
                <T s={13} c={C.sub}>
                  มูลค่าโครงการ
                </T>
                {num(won.value) ? (
                  <T s={18} w={600} c={C.green}>
                    {money(num(won.value))} บาท
                  </T>
                ) : (
                  <T c={C.sub}>ยังไม่ระบุ</T>
                )}
              </View>
            </View>
          ) : lost ? (
            <View style={[s.jb, { backgroundColor: "#F5F7FA", borderColor: "#D8E0EB" }]}>
              <View style={s.jbT}>
                <View style={[s.jbI, { backgroundColor: C.mute }]}>
                  <Icon n="no" s={22} c="#FFF" />
                </View>
                <T s={16} w={600}>
                  ไม่ได้งาน
                </T>
              </View>
              <Row line="#D8E0EB" t="งาน" v={dealName} />
              <Row line="#D8E0EB" t="เหตุผล" v={lost.r === OTHER && lost.n ? lost.n : lost.r} />
            </View>
          ) : ro ? (
            <T c={C.sub} style={{ marginTop: 6 }}>
              ลูกค้ายังไม่ตัดสินใจ
            </T>
          ) : (
            <>
              {wonBefore ? (
                <T s={13} c={C.sub} style={{ marginTop: 6 }}>
                  งาน {wonBefore} ได้ไปแล้ว ถ้าลูกค้าให้งานใหม่เพิ่ม กดเพิ่มงานใหม่ด้านล่าง
                </T>
              ) : null}
              <Tap onPress={() => setOpen("won")} label={wonBefore ? "เพิ่มงานใหม่ที่ได้" : "เพิ่มงานที่ได้"} style={s.pl}>
                <Icon n="plus" c={C.blueD} w={2.4} />
                <T w={500} c={C.blueD}>
                  {wonBefore ? "เพิ่มงานใหม่ที่ได้" : "เพิ่มงานที่ได้"}
                </T>
              </Tap>
              {wonBefore ? null : (
                <Tap onPress={() => setOpen("lost")} label="ไม่ได้งาน" style={s.nol}>
                  <Icon n="no" c={C.sub} />
                  <T w={600} c={C.sub}>
                    ไม่ได้งาน
                  </T>
                </Tap>
              )}
            </>
          )}
        </View>
      </FormScroll>
      {ro ? null : (
        <View style={[s.bar, { paddingBottom: up ? 6 : Math.max(ins.bottom, 10) + 6, marginBottom: lift }]}>
          <Tap onPress={take} label="ถ่ายรูป" style={s.barB}>
            <Icon n="cam" s={24} c={C.blueD} />
            <T s={14} w={500} c={C.blueD}>
              ถ่ายรูป
            </T>
          </Tap>
          <Tap onPress={lib} label="คลังรูป" style={s.barB}>
            <Icon n="lib" s={24} c={C.blueD} />
            <T s={14} w={500} c={C.blueD}>
              คลังรูป
            </T>
          </Tap>
        </View>
      )}
      {open === "won" ? (
        <WonSheet
          v={won}
          name={dealName}
          before={wonBefore}
          onClose={() => setOpen("")}
          onDrop={() => (setWon(null), setOpen(""))}
          onKeep={(x) => (setWon(x), setLost(null), setOpen(""))}
        />
      ) : null}
      {open === "lost" ? (
        <LostSheet
          v={lost}
          deal={dealName}
          photo={plan?.photo ?? ""}
          onClose={() => setOpen("")}
          onDrop={() => (setLost(null), setOpen(""))}
          onKeep={(x) => (setLost(x), setWon(null), setOpen(""))}
        />
      ) : null}
    </View>
  );
}
const Row = ({ t, v, line }: { t: string; v: string; line: string }) => (
  <View style={[s.jbR, { borderTopColor: line }]}>
    <T s={13} c={C.sub}>
      {t}
    </T>
    <T style={{ marginTop: 2 }}>{v}</T>
  </View>
);

function WonSheet({ v, name, before, onClose, onDrop, onKeep }: { v: Won | null; name: string; before: string; onClose: () => void; onDrop: () => void; onKeep: (x: Won) => void }) {
  const [d, setD] = useState<Won>(v ?? { title: before ? "" : name, value: "", detail: "" });
  const same = !!before && d.title.trim().toLowerCase() === before.trim().toLowerCase();
  const ok = !!d.title.trim() && !same;
  return (
    <Sheet onClose={onClose} r={26} z={30}>
      {() => (
        <>
          <View style={s.shH}>
            <T s={17} w={600}>
              {before ? "งานใหม่ที่ได้" : "งานที่ได้"}
            </T>
            <CloseBtn onPress={onClose} />
          </View>
          <FormScroll style={{ flexShrink: 1 }} content={{ paddingHorizontal: 16 }}>
            {before ? (
              <T s={13} c={C.amber} style={{ marginBottom: 4 }}>
                ลูกค้ารายนี้มีงาน {before} ที่ได้ไปแล้ว เพิ่มเฉพาะงานใหม่ที่ลูกค้าให้เพิ่ม ยอดจะนับแยกจากงานเดิม
              </T>
            ) : null}
            <Line t="ชื่อโครงการ">
              <Input s={15} wrap selectTextOnFocus={!v && d.title === name} value={d.title} maxLength={255} onChangeText={(t) => setD({ ...d, title: t })} placeholder="เช่น ไฟส่องสว่างถนน 12 จุด" accessibilityLabel="ชื่อโครงการ" style={{ minHeight: 34, lineHeight: 25, paddingTop: 4 }} />
            </Line>
            <Line t="มูลค่าโครงการ">
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Input s={20} w={600} value={d.value} inputMode="decimal" onChangeText={(t) => setD({ ...d, value: typeMoney(t, 12) })} placeholder="0" accessibilityLabel="มูลค่าโครงการ" style={{ flex: 1, height: 42 }} />
                <T c={C.mute}>บาท</T>
              </View>
            </Line>
            <Line t="รายละเอียดงาน">
              <Input s={15} multiline value={d.detail} onChangeText={(t) => setD({ ...d, detail: t })} placeholder="ขอบเขตงาน กำหนดส่ง" accessibilityLabel="รายละเอียดงาน" style={{ minHeight: 58, lineHeight: 26, textAlignVertical: "top" }} />
            </Line>
          </FormScroll>
          <View style={s.shF}>
            {v ? (
              <Tap onPress={onDrop} label="เอางานนี้ออก" style={s.rm}>
                <T w={600} c={C.red}>
                  เอางานนี้ออก
                </T>
              </Tap>
            ) : null}
            <Cta h={50} off={!ok} t={same ? "ชื่อซ้ำกับงานเดิม ตั้งชื่อใหม่" : !ok ? "ใส่ชื่อโครงการก่อน" : v ? "บันทึก" : "เพิ่มงานนี้"} onPress={() => ok && onKeep({ title: d.title.trim(), value: d.value, detail: d.detail.trim() })} />
          </View>
        </>
      )}
    </Sheet>
  );
}
const Line = ({ t, children }: { t: string; children: React.ReactNode }) => (
  <InBox style={{ paddingTop: 10, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: "#DCE4EF" }}>
    <T s={14} w={600} c={C.blue}>
      {t}
    </T>
    {children}
  </InBox>
);
function LostSheet({ v, deal, photo, onClose, onDrop, onKeep }: { v: { r: string; n: string } | null; deal: string; photo: string; onClose: () => void; onDrop: () => void; onKeep: (x: { r: string; n: string }) => void }) {
  const { boot } = useSales();
  const [r, setR] = useState(v?.r ?? "");
  const [n, setN] = useState(v?.n ?? "");
  const ok = !!r && (r !== OTHER || !!n.trim());
  return (
    <Sheet onClose={onClose} r={26} z={30}>
      {() => (
        <>
          <View style={s.shH}>
            <Pic uri={photo} size={52} />
            <View style={{ flex: 1 }}>
              <T s={17} w={600}>
                ไม่ได้งาน
              </T>
              <T s={14} c={C.sub} numberOfLines={2}>
                {deal}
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
            {boot.lost_reasons.map((x, i) => (
              <View key={x} style={i ? { borderTopWidth: 1, borderTopColor: C.line } : null}>
                <Radio t={x} on={r === x} onPress={() => setR(x)} />
                {r === x && x === OTHER ? <NoteLine v={n} set={setN} /> : null}
              </View>
            ))}
          </FormScroll>
          <T s={13} c={C.sub} style={{ marginTop: 10, marginHorizontal: 16 }}>
            งานนี้จะไม่ขึ้นในรายการติดตามอีก ประวัติยังดูได้
          </T>
          <View style={s.shF}>
            {v ? (
              <Tap onPress={onDrop} label="ยังไม่ปิด" style={s.rm}>
                <T w={600} c={C.red}>
                  ยังไม่ปิด
                </T>
              </Tap>
            ) : null}
            <Cta h={50} off={!ok} t={!r ? "เลือกเหตุผลก่อน" : !ok ? "พิมพ์เหตุผลก่อน" : v ? "บันทึก" : "ปิดเรื่องนี้"} onPress={() => ok && onKeep({ r, n: r === OTHER ? n.trim() : "" })} />
          </View>
        </>
      )}
    </Sheet>
  );
}
const s = StyleSheet.create({
  head: { height: 56, flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 6, paddingRight: 16 },
  x: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  go: { height: 40, paddingHorizontal: 22, borderRadius: 20, backgroundColor: C.blue, justifyContent: "center" },
  by: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16 },
  sec: { marginTop: 14, marginHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: "#E8EDF4" },
  h4: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -3, marginTop: 5 },
  ph: { width: "33.333%", padding: 3 },
  del: { position: "absolute", right: -2, top: -2, width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  delI: { width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(15,23,42,.6)", alignItems: "center", justifyContent: "center" },
  jb: { marginTop: 10, borderRadius: 18, borderWidth: 1 },
  jbT: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  jbI: { width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  jbR: { marginHorizontal: 14, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1 },
  pl: { height: 50, marginTop: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 14, backgroundColor: C.tint },
  nol: { height: 46, marginTop: 6, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  bar: { flexDirection: "row", paddingHorizontal: 8, paddingTop: 6, borderTopWidth: 1, borderTopColor: "#E8EDF4" },
  barB: { flex: 1, height: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  shH: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 10 },
  shF: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingTop: 16 },
  rm: { height: 50, paddingHorizontal: 14, justifyContent: "center" },
});
