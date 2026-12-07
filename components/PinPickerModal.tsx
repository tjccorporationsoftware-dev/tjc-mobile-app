// ═══════════════════════════════════════════════════════════════
//  📍 ปักหมุดสถานที่ด้วย Google Maps ของจริงในแอป (ฟอร์ม "เพิ่มแผนงาน") — ไม่ต้องใช้ API key
//    เว็บ google.com/maps ใน WebView: ค้นหา/แตะเลือกสถานที่ได้เหมือน Google Maps ปกติ
//    ปักหมุดเอง: เลื่อนแผนที่ให้หมุดแดงกลางจออยู่ตรงจุดที่จะไป (อ่านจุดกลางจาก @lat,lng ใน URL)
//    เลือกสถานที่ใน Google = ใช้พิกัดสถานที่นั้น (!3d!4d ใน URL) · ไม่ได้เลือก = ใช้จุดกลางจอ
//  คืน { lat, lng, address } (address = ชื่อสถานที่ · ที่อยู่ ถ้าหาได้)
// ═══════════════════════════════════════════════════════════════
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Modal, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";

const PRIMARY = "#1d5fd6";

export type PinPoint = { lat: number; lng: number };
export const fmtLatLng = (p: PinPoint) => `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
export const openInGoogleMaps = (p: PinPoint) =>
  Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`);

const GM_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
// 1) แจ้ง URL ปัจจุบันกลับมาทุกครั้งที่เปลี่ยน (Google Maps เปลี่ยน URL ด้วย history.pushState)
// 2) ปิดป๊อปอัปชวนโหลดแอป ("อัปเกรดเป็น Google Maps..." / "เปิดในแอป") ให้อัตโนมัติ — กดปุ่ม "กลับไปที่เว็บ" ให้
const GM_WATCH_JS = `(function(){
  var last='';
  var stay=/^(กลับไปที่เว็บ|ใช้เว็บต่อ|ไม่ใช่ตอนนี้|ไม่ล่ะ ขอบคุณ|Go back to web|Stay on web|Not now|No thanks|Keep using web)$/i;
  setInterval(function(){
    var h=location.href;
    if(h!==last){last=h;window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(h);}
    try{
      var els=document.querySelectorAll('button,a,[role="button"]');
      for(var i=0;i<els.length;i++){var t=(els[i].innerText||'').trim();if(t&&t.length<40&&stay.test(t)){els[i].click();}}
    }catch(e){}
  },400);
})();true;`;

type GmPlace = { lat: number; lng: number; name: string };
const okLL = (lat: number, lng: number) =>
  isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);
const decode = (raw: string) => {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};
/** สถานที่ที่เลือกอยู่ในหน้า Google Maps (null = ยังไม่ได้เลือก) */
export const parseGoogleMapsUrl = (raw: string): GmPlace | null => {
  const u = decode(raw);
  if (!/\/maps\/(place|search|dir)\//.test(u) && !/[?&](q|query)=/.test(u)) return null;
  let name = "";
  const nm = u.match(/\/maps\/(?:place|search)\/([^/@?]+)/);
  // ปักหมุดใน Google = ชื่อเป็นพิกัด (13.74,100.53 หรือ 13°44'46"N ...) → ไม่ใช่ชื่อสถานที่
  if (nm && !/^-?\d+(\.\d+)?,\+?-?\d+(\.\d+)?$/.test(nm[1].replace(/\s/g, "")) && !nm[1].includes("°"))
    name = nm[1].replace(/\+/g, " ").trim();
  let m = u.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (!m) m = u.match(/\/maps\/(?:place|search)\/(-?\d+(?:\.\d+)?),\+?\s*(-?\d+(?:\.\d+)?)/);
  if (!m) m = u.match(/[?&](?:q|query)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return okLL(lat, lng) ? { lat, lng, name } : null;
};
/** จุดกลางแผนที่ที่แสดงอยู่ (@lat,lng,zoom ใน URL) */
const parseCenter = (raw: string): PinPoint | null => {
  const m = decode(raw).match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),\d+(?:\.\d+)?z/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return okLL(lat, lng) ? { lat, lng } : null;
};

/** ที่อยู่อ่านง่ายจากผล reverseGeocode */
const addressOf = (a?: Location.LocationGeocodedAddress | null) => {
  if (!a) return "";
  const parts = [a.name, a.street && a.street !== a.name ? a.street : "", a.district, a.subregion, a.city, a.region]
    .map((s) => String(s || "").trim())
    .filter(Boolean);
  return Array.from(new Set(parts)).join(" ");
};

export function PinPickerModal({
  visible,
  initial,
  title = "ปักหมุดสถานที่",
  onClose,
  onPick,
}: {
  visible: boolean;
  userId?: string | number;
  initial?: PinPoint | null;
  title?: string;
  onClose: () => void;
  onPick: (p: PinPoint & { address: string }) => void;
}) {
  const insets = useSafeAreaInsets();
  const [start, setStart] = useState<string | null>(null); // URL เริ่มต้นของหน้า Google Maps
  const [place, setPlace] = useState<GmPlace | null>(null); // สถานที่ที่แตะเลือกใน Google
  const [center, setCenter] = useState<PinPoint | null>(null); // จุดกลางจอ (หมุดแดง)
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // กด "ปักเอง" หลังเลือกสถานที่ = ไม่ใช้สถานที่นั้น (URL ยังมีสถานที่เดิมอยู่ระหว่างเลื่อนแผนที่) จนกว่าจะเลือกที่ใหม่
  const ignored = React.useRef("");
  const keyOf = (p: GmPlace) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
  const onUrl = (url: string) => {
    if (!url) return;
    const p = parseGoogleMapsUrl(url);
    setPlace(p && keyOf(p) !== ignored.current ? p : null);
    const c = parseCenter(url);
    if (c) setCenter(c);
  };

  // เปิดใหม่: เริ่มที่หมุดเดิม / ตำแหน่งล่าสุดของเครื่อง / กรุงเทพฯ
  useEffect(() => {
    if (!visible) return;
    setPlace(null);
    ignored.current = "";
    setLoading(true);
    setSaving(false);
    setStart(null);
    (async () => {
      let at: PinPoint | null = initial ?? null;
      if (!at) {
        try {
          const perm = await Location.requestForegroundPermissionsAsync();
          if (perm.granted) {
            const last = await Location.getLastKnownPositionAsync();
            if (last) at = { lat: last.coords.latitude, lng: last.coords.longitude };
          }
        } catch {}
      }
      setCenter(at);
      setStart(at ? `https://www.google.com/maps/@${at.lat},${at.lng},17z` : "https://www.google.com/maps/@13.7563,100.5018,11z");
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // ใช้สถานที่ที่เลือกใน Google ก่อน · ไม่ได้เลือก = จุดกลางจอ (หมุดแดง)
  const target: (PinPoint & { name: string }) | null = place ?? (center ? { ...center, name: "" } : null);

  const confirm = async () => {
    if (!target) return;
    setSaving(true);
    let addr = "";
    try {
      const r = await Location.reverseGeocodeAsync({ latitude: target.lat, longitude: target.lng });
      addr = addressOf(r?.[0]);
    } catch {}
    setSaving(false);
    onPick({ lat: target.lat, lng: target.lng, address: [target.name, addr].filter(Boolean).join(" · ") });
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      {/* SafeAreaView ใน <Modal> วัดระยะได้ 0 บางเครื่อง (iPhone รอยบาก / Android edge-to-edge) → pad เองจากระยะจริง */}
      <View style={[s.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={s.head}>
          <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="ปิด">
            <Ionicons name="arrow-back" size={24} color="#0b2540" />
          </TouchableOpacity>
          <Text style={[s.title, { flex: 1 }]}>{title}</Text>
          <Ionicons name="logo-google" size={18} color="#1a73e8" />
        </View>

        <View style={{ flex: 1 }}>
          {start && (
            <WebView
              source={{ uri: start }}
              userAgent={GM_UA}
              injectedJavaScript={GM_WATCH_JS}
              javaScriptEnabled
              domStorageEnabled
              geolocationEnabled
              setSupportMultipleWindows={false}
              onLoadEnd={() => setLoading(false)}
              onMessage={(e) => onUrl(String(e.nativeEvent.data || ""))}
              onNavigationStateChange={(nav) => onUrl(nav.url)}
              // ลิงก์เปิดแอป (intent://, comgooglemaps://, market://) = ไม่เปิด ให้อยู่ในหน้านี้ต่อ
              onShouldStartLoadWithRequest={(req) => /^https?:\/\//i.test(req.url)}
              style={{ flex: 1 }}
            />
          )}
          {/* หมุดแดงกลางจอ (ยังไม่ได้แตะเลือกสถานที่ใน Google) — เลื่อนแผนที่ให้ปลายหมุดอยู่ตรงจุดที่จะไป */}
          {!place && !loading && (
            <View pointerEvents="none" style={s.pinCenter}>
              <Ionicons name="location" size={44} color="#dc2626" style={{ marginBottom: 44 }} />
            </View>
          )}
          {(loading || !start) && (
            <View style={s.loading} pointerEvents="none">
              <ActivityIndicator size="large" color={PRIMARY} />
              <Text style={{ color: "#475569", marginTop: 8 }}>กำลังเปิด Google Maps...</Text>
            </View>
          )}
        </View>

        <View style={s.foot}>
          {place ? (
            <>
              <View style={s.row}>
                <Ionicons name="flag" size={16} color="#dc2626" />
                <Text style={[s.addr, { fontWeight: "800", color: "#0b2540" }]} numberOfLines={1}>
                  {place.name || "หมุดที่ปักใน Google Maps"}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    ignored.current = keyOf(place);
                    setPlace(null);
                  }}
                  hitSlop={8}
                >
                  <Text style={s.link}>ปักเอง</Text>
                </TouchableOpacity>
              </View>
              <View style={s.row}>
                <Ionicons name="navigate-circle" size={18} color={PRIMARY} />
                <Text style={s.coord}>{fmtLatLng(place)}</Text>
              </View>
            </>
          ) : (
            <>
              <Text style={s.hint}>
                เลื่อนแผนที่ให้ <Text style={{ fontWeight: "800", color: "#dc2626" }}>หมุดแดง</Text> อยู่ตรงจุดที่จะไป หรือค้นหาแล้วแตะเลือกสถานที่
              </Text>
              <View style={s.row}>
                <Ionicons name="navigate-circle" size={18} color={PRIMARY} />
                <Text style={s.coord}>{center ? fmtLatLng(center) : "กำลังหาตำแหน่ง..."}</Text>
              </View>
            </>
          )}
          <TouchableOpacity style={[s.okBtn, (!target || saving) && { opacity: 0.5 }]} disabled={!target || saving} onPress={confirm}>
            {saving ? <ActivityIndicator color="#fff" /> : <Ionicons name="checkmark-circle" size={19} color="#fff" />}
            <Text style={s.okText}>ใช้ตำแหน่งนี้</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#fff" },
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  title: { fontSize: 18, fontWeight: "800", color: "#0b2540" },
  pinCenter: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  loading: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
  },
  foot: { padding: 16, gap: 8, borderTopWidth: 1, borderTopColor: "#e2e8f0" },
  hint: { fontSize: 12, color: "#64748b" },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  coord: { fontSize: 15, fontWeight: "800", color: "#0b2540" },
  addr: { flex: 1, fontSize: 13, color: "#475569" },
  link: { color: PRIMARY, fontWeight: "800", fontSize: 13 },
  okBtn: {
    marginTop: 4,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: PRIMARY,
    borderRadius: 12,
    paddingVertical: 13,
  },
  okText: { color: "#fff", fontSize: 16, fontWeight: "800" },
});
