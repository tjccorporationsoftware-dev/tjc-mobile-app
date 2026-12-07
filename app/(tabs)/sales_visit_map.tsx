// ═══════════════════════════════════════════════════════════════
//  เมนู "แผนที่เยี่ยมลูกค้า" (เว็บ sales_visit_map.php) — เนื้อหาทั้งหมดอยู่ใน components/SalesVisitBoard.tsx
//  (ตัวเดียวกับที่ฝังในกล่องแผนงานของหน้ารายงานฝ่ายขาย) · ?tab=map|summary|customers|plans เลือกแท็บเริ่มต้น
// ═══════════════════════════════════════════════════════════════
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";

import { SalesVisitBoard, SalesVisitTab } from "../../components/SalesVisitBoard";

const TABS: SalesVisitTab[] = ["map", "summary", "customers", "plans", "expense"];

export default function SalesVisitMapScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const tabParam = String(params?.tab ?? "");
  const [tab, setTab] = useState<SalesVisitTab>("map");

  useEffect(() => {
    if (TABS.includes(tabParam as SalesVisitTab)) {
      setTab(tabParam as SalesVisitTab);
      router.setParams({ tab: undefined } as any);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabParam]);

  return <SalesVisitBoard tab={tab} onTabChange={setTab} />;
}
