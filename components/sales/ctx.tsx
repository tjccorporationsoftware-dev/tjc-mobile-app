// ของที่ทุกแท็บในจอขายใช้ร่วมกัน
import { createContext, useContext } from "react";
import { Boot } from "../../service/salesApi";

export type SalesTab = "day" | "plan" | "expense";
export type SalesCtx = {
  boot: Boot;
  /** เพิ่มทุกครั้งที่มีการบันทึก แท็บอื่นเห็นแล้วโหลดใหม่ */
  rev: number;
  bump: () => void;
  go: (tab: SalesTab, date?: string) => void;
};
export const SalesContext = createContext<SalesCtx | null>(null);
export const useSales = () => useContext(SalesContext)!;

/** ขั้นเดียวที่เปิดงานขายใหม่ ขั้นอื่นเลือกจากงานที่ยังไม่จบ */
export const NEW_STAGE = "เข้าเสนอโครงการ";
export const isNewStage = (b: Boot, id: number | null | undefined) => b.stages.find((s) => s.id === id)?.name === NEW_STAGE;
