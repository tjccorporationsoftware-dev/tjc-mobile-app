import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, KeyboardEvent, NativeScrollEvent, NativeSyntheticEvent, Platform, ScrollViewInstance, TextInput } from "react-native";

// ------------------------------------------------------
// พิมพ์ช่องไหน ให้ ScrollView เลื่อนช่องนั้นขึ้นมาเหนือแป้นพิมพ์ (แป้นห้ามบัง) — ไม่ต้องใช้ native module (OTA ได้)
// ------------------------------------------------------
// วิธีใช้ (ในหน้าจอ):
//   const kb = useKeyboardAwareScroll();
//   <ScrollView {...kb.scrollProps} keyboardShouldPersistTaps="handled">
//     ...  <TextInput {...kb.inputProps} />   ← ใส่ทุกช่องที่อยู่ใน ScrollView นี้
//     <View style={{ height: kb.inset }} />   ← ท้ายเนื้อหา: ที่ว่างให้เลื่อนช่องล่างสุดพ้นแป้นได้
//   </ScrollView>
//   ช่อง multiline ที่สูงขึ้นตามข้อความ: onContentSizeChange={kb.ensureVisible}
//   ⚠️ อย่าห่อด้วย KeyboardAvoidingView ซ้อนอีกชั้น (จะเผื่อที่ซ้ำ) · ช่องใน <Modal> ไม่ต้องใส่ inputProps
//
// ทำงานยังไง: แป้นขึ้น / โฟกัสช่องใหม่ → วัดตำแหน่งช่องที่โฟกัสอยู่บนจอ (measureInWindow) เทียบกับขอบบนของแป้น
//   (endCoordinates.screenY) แล้วเลื่อนเท่าที่จมอยู่ใต้แป้นพอดี — ใช้ได้ทั้งแบบที่หน้าต่างหดเองและไม่หด
//   (Android edge-to-edge ของ SDK 58 หน้าต่างไม่หดตามแป้น · iOS ไม่หดอยู่แล้ว)
// iOS ใช้ keyboardWillShow (เลื่อนพร้อมแป้น) · Android มีแต่ keyboardDidShow

const GAP_BELOW = 24; // ช่องที่พิมพ์ต้องอยู่เหนือแป้นอย่างน้อยเท่านี้ (เห็นข้อความเตือนใต้ช่องด้วย)
const GAP_ABOVE = 12; // ช่องสูงกว่าที่ว่าง → เลื่อนแค่พอให้ขอบบนของช่องยังเห็น

export function useKeyboardAwareScroll() {
  const scrollRef = useRef<ScrollViewInstance>(null); // RN 0.88: ref ของ ScrollView = host instance (มี measureInWindow) + scrollTo
  const yRef = useRef(0);
  const kbTopRef = useRef<number | null>(null); // ขอบบนของแป้น (พิกัดจอ) · null = แป้นปิด
  // นับช่องใน ScrollView นี้ที่โฟกัสอยู่ — ไม่ใช่ช่องของเรา (เช่นช่องใน Modal) ห้ามเลื่อนหน้าข้างใต้
  // (นับแทน true/false เพราะสลับช่อง blur กับ focus มาลำดับไหนก่อนก็ได้)
  const focusCountRef = useRef(0);
  const insetRef = useRef(0);
  const [inset, setInset] = useState(0);
  const rafRef = useRef<number | null>(null);

  const ensureVisible = useCallback(() => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    // รอ 1 เฟรมให้ layout (ที่ว่างท้าย / ช่องที่เพิ่งขยาย) ลงจอก่อนค่อยวัด
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const kbTop = kbTopRef.current;
      const sv = scrollRef.current;
      const input = TextInput.State.currentlyFocusedInput();
      if (kbTop == null || !sv || !input || focusCountRef.current <= 0) return;
      sv.measureInWindow((_sx, svY, _sw, svH) => {
        input.measureInWindow((_x, y, _w, h) => {
          const visTop = svY + GAP_ABOVE;
          const visBottom = Math.min(kbTop, svY + svH) - GAP_BELOW;
          let dy = 0;
          if (y + h > visBottom) dy = Math.min(y + h - visBottom, y - visTop); // จมใต้แป้น → เลื่อนขึ้น
          else if (y < visTop) dy = y - visTop; // หลุดขอบบน → เลื่อนลง
          if (Math.abs(dy) >= 1) scrollRef.current?.scrollTo({ y: Math.max(0, yRef.current + dy), animated: true });
        });
      });
    });
  }, []);

  useEffect(() => {
    const showEvt = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const onShow = (e: KeyboardEvent) => {
      const kbTop = e.endCoordinates.screenY;
      kbTopRef.current = kbTop;
      const sv = scrollRef.current;
      if (!sv) return;
      // ที่ว่างท้าย = ส่วนของ ScrollView ที่แป้นทับอยู่จริง (หน้าต่างหดเองแล้ว = 0)
      sv.measureInWindow((_x, svY, _w, svH) => {
        const next = Math.max(0, Math.round(svY + svH - kbTop));
        if (next !== insetRef.current) {
          insetRef.current = next;
          setInset(next); // เลื่อนหลังที่ว่างลงจอแล้ว (effect ด้านล่าง) ไม่งั้น scrollTo โดนตัดที่ท้ายเนื้อหาเดิม
        } else ensureVisible();
      });
    };
    const onHide = () => {
      kbTopRef.current = null;
      insetRef.current = 0;
      setInset(0);
    };
    const subs = [Keyboard.addListener(showEvt, onShow), Keyboard.addListener(hideEvt, onHide)];
    return () => {
      subs.forEach((x) => x.remove());
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, [ensureVisible]);

  useEffect(() => {
    if (inset > 0) ensureVisible();
  }, [inset, ensureVisible]);

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    yRef.current = e.nativeEvent.contentOffset.y;
  }, []);

  const scrollProps = useMemo(() => ({ ref: scrollRef, onScroll, scrollEventThrottle: 16 }), [onScroll]);
  const inputProps = useMemo(
    () => ({
      onFocus: () => {
        focusCountRef.current += 1;
        ensureVisible(); // แป้นเปิดค้างอยู่แล้ว (สลับช่อง) ไม่มี keyboardDidShow ใหม่ใน Android → เลื่อนเลย
      },
      onBlur: () => {
        focusCountRef.current = Math.max(0, focusCountRef.current - 1);
      },
    }),
    [ensureVisible],
  );

  return { scrollRef, scrollProps, inputProps, inset, ensureVisible };
}
