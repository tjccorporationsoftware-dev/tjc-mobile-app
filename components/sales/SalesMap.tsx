// แผนที่งานวันนี้ — ธงเวลา = ยังไม่ไป · หมุดหน้าคน = ส่งรายงานแล้ว
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Image, Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";
import Svg, { Path } from "react-native-svg";
import { Plan } from "../../service/salesApi";
import type { LatLng } from "./device";
import { C, Flag, Icon, T } from "./ui";

export type MapRef = { fit: () => void; focus: (p: Plan) => void };
type Props = { plans: Plan[]; sel: number | null; avatar: string; me: LatLng | null; bottom: number; top: number; onPick: (id: number) => void };

const PROVIDER = Platform.OS === "android" ? PROVIDER_GOOGLE : undefined; // iOS ใช้ Apple Maps (ไม่มี key ของ Google ใน app.json)
const pinned = (p: Plan) => p.lat !== null && p.lng !== null;

export const SalesMap = forwardRef<MapRef, Props>(function SalesMap({ plans, sel, avatar, me, bottom, top, onPick }, ref) {
  const map = useRef<MapView>(null);
  const [ready, setReady] = useState(false);
  const { width, height } = useWindowDimensions();
  const pts = plans.filter(pinned);
  const key = pts.map((p) => `${p.id}:${p.lat},${p.lng}`).join("|");

  const fit = () => {
    if (!pts.length) return me ? center(me.lat, me.lng, 0.06) : undefined; // วันที่ไม่มีหมุด แสดงแถวที่ตัวเองอยู่
    if (pts.length === 1) return focus(pts[0]);
    map.current?.fitToCoordinates(
      pts.map((p) => ({ latitude: p.lat!, longitude: p.lng! })),
      { edgePadding: { top: top + 50, bottom: bottom + 24, left: 40, right: 84 }, animated: true },
    );
  };
  /** เลื่อนจุดกลางลง ให้จุดนี้อยู่กลางช่องที่แถบบนกับแผ่นรายการไม่บัง */
  const center = (lat: number, lng: number, d: number) => {
    const px = height / 2 - (top + height - bottom) / 2;
    map.current?.animateToRegion({ latitude: lat - (px * d * Math.cos((lat * Math.PI) / 180)) / width, longitude: lng, latitudeDelta: d, longitudeDelta: d }, 450);
  };
  const focus = (p: Plan) => {
    if (pinned(p)) center(p.lat!, p.lng!, 0.02);
  };
  useImperativeHandle(ref, () => ({ fit, focus }));
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(fit, 120);
    return () => clearTimeout(t);
    // จัดมุมมองใหม่เฉพาะตอนชุดหมุดเปลี่ยน ไม่ใช่ทุกครั้งที่แตะ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key, bottom, !pts.length && !!me]);

  return (
    <MapView
      ref={map}
      style={StyleSheet.absoluteFill}
      provider={PROVIDER}
      userInterfaceStyle="light"
      initialRegion={{ latitude: 17.41, longitude: 102.79, latitudeDelta: 0.5, longitudeDelta: 0.5 }}
      onMapReady={() => setReady(true)}
      showsUserLocation={!!me}
      showsMyLocationButton={false}
      showsCompass={false}
      toolbarEnabled={false}
      rotateEnabled={false}
      pitchEnabled={false}
      moveOnMarkerPress={false}
    >
      {/* key รวมสถานะที่เลือก: Android ไม่ยกธงขึ้นมาบนสุดเมื่อ zIndex เปลี่ยนทีหลัง ต้องวาดใหม่ */}
      {pts.map((p) => (
        <Pin key={`${p.id}${p.id === sel}`} p={p} no={plans.indexOf(p) + 1} on={p.id === sel} avatar={avatar} onPick={onPick} />
      ))}
    </MapView>
  );
});

function Pin({ p, no, on, avatar, onPick }: { p: Plan; no: number; on: boolean; avatar: string; onPick: (id: number) => void }) {
  // Android ถ่ายภาพหมุดเก็บไว้ ต้องเปิดติดตามช่วงสั้น ๆ หลังหน้าตาเปลี่ยน แล้วปิดเพื่อไม่ให้แผนที่กระตุก
  const [track, setTrack] = useState(true);
  const [pic, setPic] = useState(0);
  const went = p.state === "done";
  const look = `${went}${on}${p.time || no}${pic}`;
  useEffect(() => {
    setTrack(true);
    const t = setTimeout(() => setTrack(false), 900);
    return () => clearTimeout(t);
  }, [look]);
  const bg = p.state === "missed" ? "#DC2626" : on ? C.blue : "#FFF";
  return (
    <Marker
      coordinate={{ latitude: p.lat!, longitude: p.lng! }}
      onPress={() => onPick(p.id)}
      tracksViewChanges={track}
      anchor={went ? { x: 0.5, y: 1 } : { x: 0.03, y: 1 }}
      zIndex={on ? 6 : 5}
    >
      {went ? (
        <View style={{ width: 52, height: 56, alignItems: "center" }}>
          <Svg width={44} height={52} viewBox="0 0 44 52" style={{ position: "absolute", top: 4 }}>
            <Path d="M22 51C14 41 3 33 3 21a19 19 0 0 1 38 0c0 12-11 20-19 30z" fill={on ? C.blue : "#FFF"} stroke="rgba(15,23,42,.14)" strokeWidth={1} />
          </Svg>
          <View style={{ position: "absolute", top: 9, width: 32, height: 32, borderRadius: 16, backgroundColor: C.ph, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
            {avatar ? <Image source={{ uri: avatar }} style={{ width: 32, height: 32 }} onLoad={() => setPic(1)} /> : <Icon n="person" s={20} c={C.navy} />}
          </View>
          <View style={{ position: "absolute", top: 0, right: 2, width: 18, height: 18, borderRadius: 9, backgroundColor: "#16A34A", borderWidth: 2, borderColor: "#FFF", alignItems: "center", justifyContent: "center" }}>
            <Icon n="check" s={10} c="#FFF" w={3.5} />
          </View>
        </View>
      ) : (
        <View style={{ width: 72, height: 44 }}>
          <View style={{ position: "absolute", left: 1, bottom: 0, width: 2, height: 42, borderRadius: 1, backgroundColor: C.body }} />
          <Flag shade w={62} h={26} bg={bg} style={{ position: "absolute", left: 3, top: 2 }}>
            <T s={13} w={600} c={bg === "#FFF" ? C.ink : "#FFF"} style={{ paddingLeft: 10 }} maxFontSizeMultiplier={1}>
              {p.time || `คิว ${no}`}
            </T>
          </Flag>
        </View>
      )}
    </Marker>
  );
}

/** แผนที่ย่อในรายละเอียดแผน เลื่อนไม่ได้ */
export function MiniMap({ lat, lng }: { lat: number; lng: number }) {
  return (
    <View style={{ height: 104, marginTop: 10, borderRadius: 14, borderWidth: 1, borderColor: "#E4EAF3", overflow: "hidden", backgroundColor: "#EDF1F5", pointerEvents: "none" }}>
      <MapView
        style={StyleSheet.absoluteFill}
        provider={PROVIDER}
        userInterfaceStyle="light"
        liteMode={Platform.OS === "android"}
        toolbarEnabled={false}
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        initialRegion={{ latitude: lat + 0.0012, longitude: lng, latitudeDelta: 0.008, longitudeDelta: 0.008 }}
      >
        <Marker coordinate={{ latitude: lat, longitude: lng }} anchor={{ x: 0.03, y: 1 }}>
          <View style={{ width: 42, height: 44 }}>
            <View style={{ position: "absolute", left: 1, bottom: 0, width: 2, height: 44, backgroundColor: C.body }} />
            <Flag w={36} h={24} bg={C.blue} style={{ position: "absolute", left: 3, top: 0 }} />
          </View>
        </Marker>
      </MapView>
    </View>
  );
}
