import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { GeoPoint, SurveyShape } from "@/lib/surveying";
import { isStoredSurvey } from "@/lib/survey-storage";

type CurrentFix = { latitude: number; longitude: number; altitude: number | null; accuracy: number | null; speed?: number | null; capturedAt: string };
type NtripStatus = "idle" | "connecting" | "receiving" | "closed" | "error";
type SurveyContextValue = {
  points: GeoPoint[];
  shapes: SurveyShape[];
  currentFix: CurrentFix | null;
  ready: boolean;
  storageError: string | null;
  ntripStatus: NtripStatus;
  setNtripStatus: (status: NtripStatus) => void;
  setCurrentFix: (fix: CurrentFix | null) => void;
  addPoint: (fix: CurrentFix, name?: string, source?: GeoPoint["source"]) => GeoPoint;
  removePoint: (id: string) => void;
  createShape: (kind: SurveyShape["kind"], pointIds: string[]) => SurveyShape | null;
};

const STORAGE_KEY = "rahyaab.survey.local.v1";
const SurveyContext = createContext<SurveyContextValue | null>(null);

export function SurveyProvider({ children }: { children: ReactNode }) {
  const [points, setPoints] = useState<GeoPoint[]>([]);
  const [shapes, setShapes] = useState<SurveyShape[]>([]);
  const [currentFix, setCurrentFixState] = useState<CurrentFix | null>(null);
  const [ready, setReady] = useState(false);
  const [storageReadable, setStorageReadable] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [ntripStatus, setNtripStatus] = useState<NtripStatus>("idle");

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!mounted) return;
        if (raw) {
          try {
            const stored: unknown = JSON.parse(raw);
            if (!isStoredSurvey(stored)) throw new Error("Invalid saved survey format");
            setPoints(stored.points);
            setShapes(stored.shapes);
          } catch {
            setStorageError("اطلاعات محلی خوانا نیست؛ برای جلوگیری از بازنویسی، ذخیرهٔ خودکار متوقف شد.");
            return;
          }
        }
        setStorageReadable(true);
      })
      .catch(() => { if (mounted) setStorageError("خواندن حافظهٔ محلی ناموفق بود؛ تا رفع مشکل، ماندگاری نقاط تضمین نمی‌شود."); })
      .finally(() => { if (mounted) setReady(true); });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!ready || !storageReadable) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ points, shapes }))
      .then(() => setStorageError(null))
      .catch(() => setStorageError("ذخیرهٔ محلی ناموفق بود؛ نقاط فعلی ممکن است پس از بستن اپ باقی نمانند."));
  }, [points, shapes, ready, storageReadable]);

  const setCurrentFix = useCallback((fix: CurrentFix | null) => setCurrentFixState(fix), []);
  const addPoint = useCallback((fix: CurrentFix, requestedName?: string, source: GeoPoint["source"] = "phone") => {
    const name = requestedName?.trim() || `P-${String(points.length + 1).padStart(3, "0")}`;
    const point: GeoPoint = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      latitude: fix.latitude,
      longitude: fix.longitude,
      altitude: fix.altitude,
      accuracy: fix.accuracy,
      capturedAt: fix.capturedAt,
      source,
    };
    setPoints((current) => [...current, point]);
    return point;
  }, [points.length]);
  const removePoint = useCallback((id: string) => {
    setPoints((current) => current.filter((point) => point.id !== id));
    setShapes((current) => current.filter((shape) => !shape.pointIds.includes(id)));
  }, []);
  const createShape = useCallback((kind: SurveyShape["kind"], pointIds: string[]) => {
    const uniqueIds = [...new Set(pointIds)];
    if (uniqueIds.length < (kind === "line" ? 2 : 3)) return null;
    const shape: SurveyShape = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: `${kind === "line" ? "خط" : "پلیگون"}-${shapes.filter((item) => item.kind === kind).length + 1}`,
      kind,
      pointIds: uniqueIds,
    };
    setShapes((current) => [...current, shape]);
    return shape;
  }, [shapes]);

  const value = useMemo(() => ({ points, shapes, currentFix, ready, storageError, ntripStatus, setNtripStatus, setCurrentFix, addPoint, removePoint, createShape }), [points, shapes, currentFix, ready, storageError, ntripStatus, setCurrentFix, addPoint, removePoint, createShape]);
  return <SurveyContext.Provider value={value}>{children}</SurveyContext.Provider>;
}

export function useSurvey() {
  const value = useContext(SurveyContext);
  if (!value) throw new Error("useSurvey must be used inside SurveyProvider");
  return value;
}
export type { CurrentFix, NtripStatus };
