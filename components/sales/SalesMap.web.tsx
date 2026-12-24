// เปิดบนเว็บ (ใช้ตรวจหน้าตาตอนพัฒนาเท่านั้น) — react-native-maps ไม่มีแผนที่บนเว็บ แสดงพื้นเปล่าแทน
import React, { forwardRef, useImperativeHandle } from "react";
import { StyleSheet, View } from "react-native";
import { Plan } from "../../service/salesApi";
import { C, Flag, T, Tap } from "./ui";

export type MapRef = { fit: () => void; focus: (p: Plan) => void };
type Props = { plans: Plan[]; sel: number | null; avatar: string; showMe: boolean; bottom: number; top: number; onPick: (id: number) => void };
export const SalesMap = forwardRef<MapRef, Props>(function SalesMap({ plans, sel, top, onPick }, ref) {
  useImperativeHandle(ref, () => ({ fit: () => {}, focus: () => {} }));
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: "#E7ECF1", paddingTop: top, flexDirection: "row", flexWrap: "wrap", gap: 12, paddingHorizontal: 20 }]}>
      {plans.map((p) => (
        <Tap key={p.id} onPress={() => onPick(p.id)}>
          <Flag w={64} h={26} bg={p.id === sel ? C.blue : "#FFF"}>
            <T s={13} w={600} c={p.id === sel ? "#FFF" : C.ink} style={{ paddingLeft: 10 }}>
              {p.time || "-"}
            </T>
          </Flag>
        </Tap>
      ))}
    </View>
  );
});
export const MiniMap = (_: { lat: number; lng: number }) => <View style={{ height: 104, marginTop: 10, borderRadius: 14, backgroundColor: "#E7ECF1" }} />;
