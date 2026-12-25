// 📋 ป๊อปอัปดูรายงานประจำวัน — หน้าตาเหมือนป๊อปอัป report_view บนเว็บ Report.php
// ใช้ร่วมกันทั้งหน้าแผนงาน (SalesVisitBoard) และหน้ารายงาน (write_report)
import React, { useState } from "react";
import { ActivityIndicator, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import MapView, { Marker } from "react-native-maps";
import * as Location from "expo-location";
import { IMG_BASE_URL } from "../constants/config";
import { withPass } from "../service/salesFiles";

const PRIMARY = "#1d5fd6";
const LOST_STATUS = "ไม่ได้งาน"; // ค่าเดียวกับที่บันทึกจากหน้ารายงาน

export interface ReportViewerProps {
  visible: boolean;
  report: any | null; // ข้อมูลรายงานจาก action=report
  loading?: boolean; // กำลังดึงข้อมูลรายงาน
  planTitle?: string; // ชื่อหน่วยงาน/ลูกค้าจากแผน
  planPlace?: string; // สถานที่จากแผน
  planDetail?: string; // รายละเอียดงานจากแผน
  done?: boolean; // งานในแผนเรียบร้อยแล้ว
  onClose: () => void;
}

/** 📍 ชื่อสถานที่นัด: บันทึกไว้เป็นชื่อ = แสดงตามนั้น · เป็นแค่ตัวเลขพิกัด/ว่าง = หาชื่อสถานที่จากหมุด (reverse geocode) */
function PlaceName({ place, pin, style }: { place: string; pin: { latitude: number; longitude: number } | null; style: any }) {
  const isCoords = !place.trim() || /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(place);
  const [name, setName] = useState<string | null>(null); // null = กำลังหา
  React.useEffect(() => {
    if (!isCoords || !pin) return;
    let off = false;
    setName(null);
    Location.reverseGeocodeAsync(pin)
      .then((res) => {
        if (off) return;
        const a = res?.[0];
        const parts = a
          ? [a.name, a.street && a.street !== a.name ? a.street : "", a.district, a.subregion, a.city, a.region]
              .map((x) => String(x || "").trim())
              .filter(Boolean)
          : [];
        setName(Array.from(new Set(parts)).join(" "));
      })
      .catch(() => !off && setName(""));
    return () => {
      off = true;
    };
  }, [isCoords, pin?.latitude, pin?.longitude]);
  if (!isCoords || !pin) return <Text style={style}>{place || "-"}</Text>;
  return <Text style={style}>{name === null ? "กำลังหาชื่อสถานที่..." : name || "ไม่พบชื่อสถานที่ของพิกัดนี้"}</Text>;
}

/** แยก "lat, lng" → พิกัด หรือ null ถ้าไม่ถูกต้อง */
function parseCoords(gps: string): { latitude: number; longitude: number } | null {
  const m = String(gps || "").match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const latitude = Number(m[1]);
  const longitude = Number(m[2]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || (latitude === 0 && longitude === 0)) return null;
  return { latitude, longitude };
}

/** "2026-12-02" → "2/12/69" (ปี พ.ศ. 2 หลัก) */
function thShort(ymd: string): string {
  const m = String(ymd || "").slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  return `${Number(m[3])}/${Number(m[2])}/${String((Number(m[1]) + 543) % 100).padStart(2, "0")}`;
}

/** แยกรายการงานจากคอลัมน์ CSV ของรายงาน (ลูกค้า / โครงการ / สถานะ / สรุป) */
function parseJobs(report: any) {
  const cus = String(report?.work_result || "").split(",").map((s: string) => s.trim());
  const proj = String(report?.project_name || "").split(/,(?!\d)/);
  const sts = String(report?.job_status || "").split(",").map((s: string) => s.trim());
  const sums = String(report?.activity_detail || "").split(/\n(?=[•\-\d])/);
  return cus
    .map((c: string, i: number) => ({
      customer: c,
      project: String(proj[i] || "").trim(),
      status: sts[i] || "",
      summary: String(sums[i] || "").trim().replace(/^•\s*.*?:\s*/, ""),
    }))
    .filter((j: any) => j.customer);
}

function parsePhotos(report: any): string[] {
  try {
    const raw = JSON.parse(report?.site_photos || "[]");
    return Array.isArray(raw) ? raw.filter((x: any) => x?.file).map((x: any) => String(x.file)) : [];
  } catch {
    return [];
  }
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}

function Card({ title, icon, children }: { title: string; icon: any; children: React.ReactNode }) {
  return (
    <View style={s.card}>
      <View style={s.cardHead}>
        <Ionicons name={icon} size={16} color={PRIMARY} />
        <Text style={s.cardTitle}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

export function ReportViewer({ visible, report, loading, planTitle, planPlace, planDetail, done, onClose }: ReportViewerProps) {
  const [photo, setPhoto] = useState<string | null>(null); // รูปที่เปิดดูในหน้านี้ (ไม่เปิดหน้าใหม่)
  const jobs = report ? parseJobs(report) : [];
  const photos = report ? parsePhotos(report) : [];
  const coords = report ? parseCoords(report.gps) : null;
  const isOffice = report?.gps === "Office";
  const created = String(report?.created_at || "").slice(11, 16);
  const title = planTitle || jobs[0]?.customer || "รายงานประจำวัน";
  const close = () => {
    setPhoto(null);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <View style={s.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />
        <View style={s.sheet}>
          {/* หัวเรื่องติดอยู่ด้านบนเสมอ ปุ่มปิด (X) เลื่อนหายไม่ได้ */}
          <View style={s.headRow}>
            <Text style={s.title} numberOfLines={2}>{title}</Text>
            <TouchableOpacity onPress={close} hitSlop={12} style={s.closeBtn} accessibilityLabel="ปิด">
              <Ionicons name="close" size={22} color="#334155" />
            </TouchableOpacity>
          </View>

          {(loading || !report) && (
            <View style={s.loadingBox}>
              <ActivityIndicator size="large" color={PRIMARY} />
              <Text style={s.subText}>กำลังโหลดรายงาน...</Text>
            </View>
          )}

          {!loading && report && (
            <ScrollView style={s.scroll} contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator>
              <View style={s.chipRow}>
                {done && (
                  <View style={[s.chip, { backgroundColor: "#dcfce7" }]}>
                    <Ionicons name="checkmark-circle" size={13} color="#15803d" />
                    <Text style={[s.chipText, { color: "#15803d" }]}>เรียบร้อยแล้ว</Text>
                  </View>
                )}
                {jobs.length > 0 && (
                  <View style={[s.chip, { backgroundColor: "#dbeafe" }]}>
                    <Text style={[s.chipText, { color: PRIMARY }]}>{jobs.length} งาน</Text>
                  </View>
                )}
                <Text style={s.subText}>
                  รายงานวันที่ {thShort(report.report_date)}
                  {created ? ` · บันทึก ${created} น.` : ""}
                </Text>
              </View>

              {/* รายงานประจำวัน */}
              <Card title="รายงานประจำวัน" icon="create-outline">
                <Row label="ประเภท">
                  <Text style={s.val}>
                    {report.team_type === "bidding"
                      ? `ทีมประมูล${report.bidding_team_name ? " · " + report.bidding_team_name : ""}`
                      : "ทีมการตลาด"}
                  </Text>
                </Row>
                <Row label="สถานที่">
                  <Text style={s.val}>{planPlace || "-"}</Text>
                </Row>
                <Row label="สถานที่ปฏิบัติงาน">
                  <Text style={s.val}>
                    {isOffice ? "เข้าบริษัท (สำนักงาน)" : `นอกสถานที่${report.province ? " · " + report.province : ""}`}
                  </Text>
                </Row>
                {!!planDetail && (
                  <Row label="รายละเอียดงาน">
                    <Text style={s.val}>{planDetail}</Text>
                  </Row>
                )}
                {/* สรุปการเข้าพบรายวัน — หัวข้อย่อยของรายงานประจำวัน (แถวเดียวกับหัวข้ออื่น) อยู่เหนือพิกัด/แผนที่ */}
                {!!report.day_summary && (
                  <Row label="สรุปการเข้าพบรายวัน">
                    <Text style={s.val}>{report.day_summary}</Text>
                  </Row>
                )}
                <Row label="พิกัด">
                  {coords ? (
                    <TouchableOpacity onPress={() => Linking.openURL(`https://www.google.com/maps?q=${coords.latitude},${coords.longitude}`)}>
                      <Text style={s.val}>
                        {coords.latitude.toFixed(6)}, {coords.longitude.toFixed(6)}{" "}
                        <Text style={s.link}>เปิดใน Google Maps</Text>
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <Text style={s.val}>{isOffice ? "สำนักงาน" : "-"}</Text>
                  )}
                </Row>
                {coords && (
                  // pointerEvents none: ให้การลากนิ้วบนแผนที่เลื่อนหน้าได้ ไม่ถูกแผนที่ดักไว้
                  <View pointerEvents="none" style={s.map}>
                    <MapView
                      style={StyleSheet.absoluteFill}
                      initialRegion={{ ...coords, latitudeDelta: 0.01, longitudeDelta: 0.01 }}
                      scrollEnabled={false}
                      zoomEnabled={false}
                      pitchEnabled={false}
                      rotateEnabled={false}
                    >
                      <Marker coordinate={coords} />
                    </MapView>
                  </View>
                )}
                {photos.length > 0 && (
                  <View style={s.photoRow}>
                    {photos.map((f) => {
                      const url = withPass(`${IMG_BASE_URL}/${encodeURIComponent(f)}`);
                      return (
                        <TouchableOpacity key={f} onPress={() => setPhoto(url)}>
                          <Image source={{ uri: url }} style={s.photo} />
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </Card>

              {/* รายละเอียดงาน: แสดงทุกงาน พร้อมป้ายได้งาน/ไม่ได้งาน และตารางรายละเอียดเสมอ */}
              <Card title="รายละเอียดงาน" icon="briefcase-outline">
                {jobs.length === 0 && <Text style={s.subText}>ไม่มีรายการงาน</Text>}
                {jobs.map((j, i) => {
                  const lost = j.status === LOST_STATUS || report.result === "lost";
                  return (
                    <View key={i} style={s.job}>
                      <View style={s.jobTop}>
                        <Text style={s.jobNo}>
                          งานที่ {i + 1}
                          {jobs.length > 1 ? ` / ${jobs.length}` : ""}
                        </Text>
                        <View style={[s.chip, { backgroundColor: lost ? "#fee2e2" : "#dcfce7" }]}>
                          <Ionicons name={lost ? "close-circle" : "checkmark-circle"} size={13} color={lost ? "#dc2626" : "#15803d"} />
                          <Text style={[s.chipText, { color: lost ? "#dc2626" : "#15803d" }]}>{lost ? "ไม่ได้งาน" : "ได้งาน"}</Text>
                        </View>
                      </View>
                      <Text style={s.jobName}>{j.customer}</Text>
                      <Row label="โครงการ">
                        <Text style={s.val}>{j.project || "-"}</Text>
                      </Row>
                      <Row label="สถานะงาน">
                        <Text style={s.val}>{j.status || "-"}</Text>
                      </Row>
                      <Row label="สรุปการเข้าพบของงาน">
                        <Text style={s.val}>{j.summary || "-"}</Text>
                      </Row>
                    </View>
                  );
                })}
                {!!report.next_appointment && report.next_appointment !== "0000-00-00" && (
                  <Row label="นัดหมายครั้งถัดไป">
                    <Text style={s.val}>{thShort(report.next_appointment)}</Text>
                  </Row>
                )}
                {/* 📅 นัดครั้งถัดไป → เวลา / สถานที่ / พิกัด + แผนที่ ของงานในแผนวันนัด (แบบเดียวกับเว็บ) */}
                {(Array.isArray(report.next_plans) ? report.next_plans : []).map((np: any, k: number) => {
                  const who = report.next_plans.length > 1 || jobs.length > 1 ? ` · ${np.customer}` : "";
                  const pin =
                    np.lat != null && np.lng != null ? { latitude: Number(np.lat), longitude: Number(np.lng) } : null;
                  return (
                    <View key={`np-${k}`}>
                      {!!np.time && (
                        <Row label={`เวลานัด${who}`}>
                          <Text style={s.val}>{np.time} น.</Text>
                        </Row>
                      )}
                      {(!!np.place || !!pin) && (
                        <Row label={`สถานที่นัด${who}`}>
                          <PlaceName place={String(np.place || "")} pin={pin} style={s.val} />
                        </Row>
                      )}
                      {pin && (
                        <>
                          <Row label={`พิกัดนัดหมาย${who}`}>
                            <TouchableOpacity
                              onPress={() => Linking.openURL(`https://www.google.com/maps?q=${pin.latitude},${pin.longitude}`)}
                            >
                              <Text style={s.val}>
                                {pin.latitude.toFixed(6)}, {pin.longitude.toFixed(6)} <Text style={s.link}>เปิดใน Google Maps</Text>
                              </Text>
                            </TouchableOpacity>
                          </Row>
                          <View pointerEvents="none" style={s.map}>
                            <MapView
                              style={StyleSheet.absoluteFill}
                              initialRegion={{ ...pin, latitudeDelta: 0.01, longitudeDelta: 0.01 }}
                              scrollEnabled={false}
                              zoomEnabled={false}
                              pitchEnabled={false}
                              rotateEnabled={false}
                            >
                              <Marker coordinate={pin} pinColor="#ea580c" />
                            </MapView>
                          </View>
                        </>
                      )}
                    </View>
                  );
                })}
              </Card>

              {(!!report.problem || !!report.suggestion) && (
                <Card title="ปัญหา / ข้อเสนอแนะ" icon="alert-circle-outline">
                  {!!report.problem && <Text style={s.val}>ปัญหา: {report.problem}</Text>}
                  {!!report.suggestion && <Text style={s.val}>ข้อเสนอแนะ: {report.suggestion}</Text>}
                </Card>
              )}
              {Number(report.total_expense) > 0 && (
                <Text style={s.subText}>ค่าใช้จ่ายรวม {Number(report.total_expense).toLocaleString()} บาท</Text>
              )}
            </ScrollView>
          )}

          {/* ดูรูปในหน้านี้ ไม่เปิดหน้าใหม่ */}
          {photo && (
            <View style={s.photoOverlay}>
              <TouchableOpacity style={s.photoClose} onPress={() => setPhoto(null)} hitSlop={10} accessibilityLabel="ปิดรูป">
                <Ionicons name="close" size={22} color="#fff" />
              </TouchableOpacity>
              <Image source={{ uri: photo }} style={s.photoFull} resizeMode="contain" />
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(15,23,42,0.45)", justifyContent: "flex-end" },
  // ความสูงคงที่ เพื่อให้พื้นที่เลื่อน (ScrollView) มีขนาดชัดเจน
  sheet: { backgroundColor: "#f1f5f9", borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, height: "90%" },
  scroll: { flex: 1 },
  headRow: { flexDirection: "row", alignItems: "center", marginBottom: 8 },
  title: { flex: 1, fontSize: 19, fontWeight: "800", color: "#0b2540", marginRight: 8 },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: "#e2e8f0", alignItems: "center", justifyContent: "center" },
  loadingBox: { alignItems: "center", justifyContent: "center", paddingVertical: 60, gap: 10 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginBottom: 12 },
  chip: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  chipText: { fontSize: 12, fontWeight: "700" },
  subText: { fontSize: 12, color: "#64748b", marginTop: 2 },
  card: { backgroundColor: "#fff", borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: "#e2e8f0" },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 10, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: "#e2e8f0" },
  cardTitle: { fontSize: 15, fontWeight: "800", color: PRIMARY },
  row: { flexDirection: "row", gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: "#f1f5f9" },
  rowLabel: { width: 110, fontSize: 13, color: "#475569" },
  val: { fontSize: 13, color: "#0b2540", fontWeight: "600" },
  link: { color: PRIMARY, textDecorationLine: "underline", fontWeight: "600" },
  map: { height: 170, borderRadius: 12, marginTop: 10, overflow: "hidden" },
  photoRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  photo: { width: 96, height: 96, borderRadius: 10, backgroundColor: "#e2e8f0" },
  photoOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "#000", borderRadius: 22, zIndex: 10, justifyContent: "center" },
  photoFull: { width: "100%", height: "85%" },
  photoClose: { position: "absolute", top: 16, right: 16, zIndex: 11, width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  summaryBox: { marginTop: 12, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: "#e2e8f0" },
  summaryHead: { fontSize: 13, fontWeight: "800", color: PRIMARY, marginBottom: 4 },
  summaryText: { fontSize: 13, color: "#334155", lineHeight: 20 },
  job: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#f1f5f9" },
  jobTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  jobNo: { fontSize: 12, fontWeight: "800", color: "#fff", backgroundColor: PRIMARY, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: "hidden" },
  jobName: { fontSize: 14, fontWeight: "800", color: "#0b2540", marginBottom: 2 },
});
