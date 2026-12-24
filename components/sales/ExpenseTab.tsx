// แท็บเบิกค่าใช้จ่าย — เปิดมาเห็นประวัติที่เคยเบิก ใหม่สุดอยู่บน จุดส้ม = ยังแนบหลักฐานไม่ครบ
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Expense, salesApi } from "../../service/salesApi";
import { useScreenInsets } from "./insets";
import { useAsk } from "./alerts";
import { useSales } from "./ctx";
import { useBusy } from "./device";
import { dM, dayName, dayNo, money, monthAdd, monthName, monthOf, useToday } from "./format";
import { ExpenseForm, billAlert, itemName, sitesText } from "./ExpenseForm";
import { TopBar, useBarBottom } from "./TopBar";
import { C, Cta, FootFade, Icon, Link, Pic, T, Tap, u } from "./ui";

type Month = { m: string; list: Expense[] };

export function ExpenseTab({ active, openId, onOpened }: { active: boolean; openId: number | null; onOpened: () => void }) {
  const { rev, bump } = useSales();
  const { show, fail } = useAsk();
  const today = useToday();
  const ins = useScreenInsets();
  const barB = useBarBottom();
  const { run } = useBusy();
  const [months, setMonths] = useState<Month[]>([]);
  const [count, setCount] = useState(1); // แสดงกี่เดือนย้อนหลัง
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [form, setForm] = useState<{ bill: Expense | null } | null>(null);

  const load = useCallback(async () => {
    const ms = Array.from({ length: count }, (_, i) => monthAdd(monthOf(today), -i));
    setBusy(true);
    try {
      const r = await Promise.all(ms.map((m) => salesApi.expenses(m)));
      setMonths(ms.map((m, i) => ({ m, list: [...r[i].expenses].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id) })));
      setErr("");
    } catch (e: any) {
      if (e.code !== "auth") setErr(e.message);
    }
    setBusy(false);
  }, [count, today]);
  useEffect(() => {
    if (active) void load();
  }, [load, rev, active]);

  const openBill = useCallback(
    (id: number) =>
      void salesApi
        .expense(id)
        .then((r) => setForm({ bill: r.expense }))
        .catch((e) => fail("เปิดบิลไม่สำเร็จ", e, () => openBill(id), "บิลยังอยู่")),
    [fail],
  );
  useEffect(() => {
    if (!active || !openId) return;
    onOpened();
    // มาจากแจ้งเตือน: แก้ได้เปิดฟอร์มเลย แก้ไม่ได้ดูในรายการ
    salesApi
      .expense(openId)
      .then((r) => r.expense.can_edit && setForm({ bill: r.expense }))
      .catch(() => {});
  }, [active, openId, onOpened]);

  const del = (b: Expense) => {
    const send = () =>
      void run(async () => {
        try {
          await salesApi.expenseDelete(b.id, b.version);
          setForm(null);
          bump();
        } catch (e) {
          fail("ลบไม่สำเร็จ", e, send, "บิลนี้ยังอยู่");
        }
      });
    show({ ...billAlert(b), t: "ลบบิลนี้ใช่ไหม", p: "ลบแล้วกู้คืนไม่ได้", n: "ไม่ลบ", g: "ลบบิล", gRed: true, onG: send });
  };
  const none = months.length > 0 && months.every((x) => !x.list.length);
  const prev = monthAdd(monthOf(today), -count);

  return (
    <View style={{ flex: 1, backgroundColor: C.wash }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: barB + 16, paddingHorizontal: 12, paddingBottom: Math.max(ins.bottom, 12) + 90 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={false} progressViewOffset={barB} tintColor={C.blue} colors={[C.blue]} onRefresh={load} />}
      >
        {!months.length ? (
          <>
            <T s={16} w={600} style={{ marginHorizontal: 8 }}>
              ประวัติการเบิก
            </T>
            {err ? (
              <View style={{ margin: 8, gap: 12 }}>
                <T c={C.sub}>{err}</T>
                <View style={{ flexDirection: "row" }}>
                  <Cta t="ลองใหม่" h={46} onPress={load} />
                </View>
              </View>
            ) : (
              <ActivityIndicator color={C.blue} style={{ marginTop: 40 }} />
            )}
          </>
        ) : null}
        {months.map((x, k) => (
          <React.Fragment key={x.m}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginHorizontal: 8, marginTop: k ? 18 : 0, marginBottom: 10 }}>
              <T s={16} w={600}>
                {k ? monthName(x.m) : "ประวัติการเบิก"}
              </T>
              {k ? null : (
                <T s={14} c={C.sub}>
                  {monthName(x.m)}
                </T>
              )}
            </View>
            {x.list.length ? (
              <View style={s.box}>
                {x.list.map((b, i) => (
                  <Row key={b.id} b={b} first={i === 0} last={i === x.list.length - 1} same={i > 0 && x.list[i - 1].date === b.date} onEdit={() => setForm({ bill: b })} onDel={() => del(b)} />
                ))}
              </View>
            ) : k || !none ? (
              <T s={14} c={C.sub} style={{ marginHorizontal: 8 }}>
                ไม่มีบิลในเดือนนี้
              </T>
            ) : (
              <View style={[s.box, { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 16 }]}>
                <View style={s.ic}>
                  <Icon n="bill" s={24} c={C.blue} w={1.8} />
                </View>
                <View style={{ flex: 1 }}>
                  <T w={600}>เดือนนี้ยังไม่ได้เบิก</T>
                  <T s={13} c={C.sub}>
                    แตะปุ่มด้านล่างเพื่อเบิกค่าใช้จ่าย
                  </T>
                </View>
              </View>
            )}
          </React.Fragment>
        ))}
        {months.length ? (
          <View style={{ alignItems: "center", paddingTop: 20 }}>
            {busy && months.length < count ? <ActivityIndicator color={C.blue} /> : count < 24 ? <Link t={`ดูเดือน${monthName(prev)}`.replace(today.slice(0, 4) === prev.slice(0, 4) ? / \d+$/ : /$^/, "")} onPress={() => setCount(count + 1)} /> : null}
          </View>
        ) : null}
      </ScrollView>
      <View style={[s.foot, { paddingBottom: Math.max(ins.bottom, 12) + 8 }]}>
        <FootFade />
        <Cta icon="plus" t="เบิกค่าใช้จ่าย" onPress={() => setForm({ bill: null })} />
      </View>
      <TopBar tab="expense" />
      {form ? (
        <ExpenseForm
          key={form.bill?.id ?? 0}
          bill={form.bill}
          onClose={() => setForm(null)}
          onOpenBill={(id) => {
            setForm(null);
            openBill(id);
          }}
          onDelete={() => form.bill && del(form.bill)}
          onSaved={() => {
            setForm(null);
            bump();
          }}
        />
      ) : null}
    </View>
  );
}

function Row({ b, first, last, same, onEdit, onDel }: { b: Expense; first: boolean; last: boolean; same: boolean; onEdit: () => void; onDel: () => void }) {
  const today = useToday();
  const no = b.items.filter((x) => !x.files.length);
  const pic = b.items.flatMap((x) => x.files).find((f) => f.image);
  const back = b.state === "returned";
  const now = b.date === today;
  const c = back ? "#DC2626" : no.length ? "#F59E0B" : now ? C.blue : "#6C9BF5";
  return (
    <View style={{ flexDirection: "row", paddingVertical: 12 }}>
      <View style={{ width: 52 }}>
        {same ? null : (
          <>
            <T s={16} w={600} c={now ? C.blue : C.navy} style={{ lineHeight: 24 }}>
              {dayNo(b.date)}
            </T>
            <T s={13} c={C.soft}>
              {dayName(b.date, today).replace("พฤหัสบดี", "พฤหัส")}
            </T>
          </>
        )}
      </View>
      <View style={{ width: 20, alignItems: "center" }}>
        {first && last ? null : <View style={[s.ln, first && { top: 12 }, last && { bottom: undefined, height: 24 }]} />}
        <View style={[s.dot, now ? u.dotNow : u.dot, { borderColor: c, backgroundColor: back || no.length || now ? c : "#FFF" }]} />
      </View>
      <View style={{ flex: 1, paddingLeft: 8, paddingRight: 8 }}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            {b.items.map((x, i) => (
              <T key={i} w={500} s={14}>
                {itemName(x.cat, x.detail)}
              </T>
            ))}
          </View>
          <T s={14} w={600}>
            {money(b.total)}{" "}
            <T s={13} c={C.soft}>
              บาท
            </T>
          </T>
        </View>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, marginTop: 1 }}>
          <T s={13} c={C.soft} style={{ flex: 1 }}>
            {sitesText(b.plans.map((p) => p.customer))}
          </T>
          {b.can_edit ? (
            <>
              <Link s={13} t="แก้ไข" onPress={onEdit} />
              <Link s={13} t="ลบ" c={C.mute} onPress={onDel} />
            </>
          ) : null}
        </View>
        {back ? (
          <T s={13} c={C.red}>
            ส่งกลับให้แก้ {b.return_reason}
          </T>
        ) : null}
        {no.length ? (
          <T s={13} c={C.amber}>
            {no.length < b.items.length ? no.map((x) => itemName(x.cat, x.detail)).join(", ") : ""}ยังไม่แนบหลักฐาน
          </T>
        ) : null}
      </View>
      <Tap onPress={b.can_edit ? onEdit : undefined} disabled={!b.can_edit} label={`บิล ${dM(b.date, today)}`}>
        <Pic uri={pic?.url} size={42} r={12} icon={no.length < b.items.length ? "pdf" : "cam"} bg={C.tint2} style={{ borderWidth: 1, borderColor: "#DFE8F5" }} />
      </Tap>
    </View>
  );
}

const s = StyleSheet.create({
  box: { paddingVertical: 4, paddingHorizontal: 12, borderRadius: 24, backgroundColor: "#FFF", borderWidth: 1, borderColor: "#DFE8F5" },
  ln: { position: "absolute", top: -12, bottom: -12, width: 2, backgroundColor: "#D5E2F8" },
  dot: { width: 12, height: 12, marginTop: 6, borderRadius: 6, borderWidth: 2 },
  ic: { width: 48, height: 48, borderRadius: 14, backgroundColor: C.tint, alignItems: "center", justifyContent: "center" },
  foot: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", paddingHorizontal: 16, paddingTop: 10, backgroundColor: C.wash },
});
