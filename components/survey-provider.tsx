import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { GeoPoint, SurveyShape } from "@/lib/surveying";
import { isStoredSurvey } from "@/lib/survey-storage";

type CurrentFix = { latitude: number; longitude: number; altitude: number | null; accuracy: number | null; speed?: number | null; capturedAt: string };
type NtripStatus = "idle" | "connecting" | "receiving" | "closed" | "error";
type SurveyProject = { id: string; name: string; createdAt: string; updatedAt: string; points: GeoPoint[]; shapes: SurveyShape[] };
type SurveyContextValue = {
  points: GeoPoint[]; shapes: SurveyShape[]; currentFix: CurrentFix | null; ready: boolean; storageError: string | null;
  ntripStatus: NtripStatus; setNtripStatus: (status: NtripStatus) => void; setCurrentFix: (fix: CurrentFix | null) => void;
  addPoint: (fix: CurrentFix, name?: string, source?: GeoPoint["source"]) => GeoPoint; removePoint: (id: string) => void;
  createShape: (kind: SurveyShape["kind"], pointIds: string[]) => SurveyShape | null;
  updateShape: (id: string, pointIds: string[]) => void;
  clearActiveProjectData: () => void;
  projects: SurveyProject[]; activeProject: SurveyProject; createProject: (name: string) => SurveyProject;
  renameProject: (id: string, name: string) => void; selectProject: (id: string) => void; deleteProject: (id: string) => boolean;
  exportProjectBackup: () => string; importProjectBackup: (raw: string) => string;
};
const STORAGE_KEY = "rahyaab.survey.local.v2";
const LEGACY_KEY = "rahyaab.survey.local.v1";
const SurveyContext = createContext<SurveyContextValue | null>(null);
const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const makeProject = (name: string, survey = { points: [] as GeoPoint[], shapes: [] as SurveyShape[] }): SurveyProject => ({ id: makeId(), name: name.trim() || "پروژهٔ جدید", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...survey });
function isProjectsData(value: unknown): value is { projects: SurveyProject[]; activeId: string } {
  if (!value || typeof value !== "object") return false;
  const v = value as { projects?: unknown; activeId?: unknown };
  return Array.isArray(v.projects) && v.projects.length > 0 && typeof v.activeId === "string" && v.projects.every((p) => !!p && typeof p === "object" && typeof (p as SurveyProject).id === "string" && typeof (p as SurveyProject).name === "string" && isStoredSurvey(p));
}
export function SurveyProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<SurveyProject[]>([makeProject("برداشت من")]);
  const [activeId, setActiveId] = useState("");
  const [currentFix, setCurrentFixState] = useState<CurrentFix | null>(null);
  const [ready, setReady] = useState(false); const [storageReadable, setStorageReadable] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null); const [ntripStatus, setNtripStatus] = useState<NtripStatus>("idle");
  useEffect(() => { let mounted = true; (async () => {
    try {
      const saved = await AsyncStorage.getItem(STORAGE_KEY);
      if (saved) { const data: unknown = JSON.parse(saved); if (!isProjectsData(data)) throw new Error("invalid"); if (mounted) { setProjects(data.projects); setActiveId(data.activeId); } }
      else {
        const legacyRaw = await AsyncStorage.getItem(LEGACY_KEY);
        let initial = makeProject("برداشت من");
        if (legacyRaw) { const legacy: unknown = JSON.parse(legacyRaw); if (!isStoredSurvey(legacy)) throw new Error("invalid legacy"); initial = makeProject("برداشت من", legacy); }
        if (mounted) { setProjects([initial]); setActiveId(initial.id); }
      }
      if (mounted) setStorageReadable(true);
    } catch { if (mounted) setStorageError("اطلاعات پروژه خوانا نیست؛ برای جلوگیری از ازدست‌رفتن برداشت، ذخیره متوقف شد."); }
    finally { if (mounted) setReady(true); }
  })(); return () => { mounted = false; }; }, []);
  useEffect(() => { if (!ready || !storageReadable || !activeId) return; AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ projects, activeId })).then(() => setStorageError(null)).catch(() => setStorageError("ذخیرهٔ پروژه ناموفق بود؛ نسخهٔ پشتیبان بگیرید.")); }, [projects, activeId, ready, storageReadable]);
  const activeProject = projects.find((p) => p.id === activeId) ?? projects[0]!;
  const updateActive = useCallback((fn: (p: SurveyProject) => SurveyProject) => setProjects((all) => all.map((p) => p.id === activeId ? { ...fn(p), updatedAt: new Date().toISOString() } : p)), [activeId]);
  const setCurrentFix = useCallback((fix: CurrentFix | null) => setCurrentFixState(fix), []);
  const addPoint = useCallback((fix: CurrentFix, requestedName?: string, source: GeoPoint["source"] = "phone") => { const point: GeoPoint = { id: makeId(), name: requestedName?.trim() || `P-${String(activeProject.points.length + 1).padStart(3, "0")}`, latitude: fix.latitude, longitude: fix.longitude, altitude: fix.altitude, accuracy: fix.accuracy, capturedAt: fix.capturedAt, source }; updateActive((p) => ({ ...p, points: [...p.points, point] })); return point; }, [activeProject.points.length, updateActive]);
  const removePoint = useCallback((id: string) => updateActive((p) => ({ ...p, points: p.points.filter((x) => x.id !== id), shapes: p.shapes.flatMap((shape) => { if (!shape.pointIds.includes(id)) return [shape]; const remaining = shape.pointIds.filter((pointId) => pointId !== id); return remaining.length >= (shape.kind === "line" ? 2 : 3) ? [{ ...shape, pointIds: remaining }] : []; }) })), [updateActive]);
  const createShape = useCallback((kind: SurveyShape["kind"], pointIds: string[]) => { const ids = [...new Set(pointIds)]; if (ids.length < (kind === "line" ? 2 : 3)) return null; const shape: SurveyShape = { id: makeId(), name: `${kind === "line" ? "خط" : "پلیگون"}-${activeProject.shapes.filter((x) => x.kind === kind).length + 1}`, kind, pointIds: ids }; updateActive((p) => ({ ...p, shapes: [...p.shapes, shape] })); return shape; }, [activeProject.shapes, updateActive]);
  const updateShape = useCallback((id: string, pointIds: string[]) => { const ids = [...new Set(pointIds)]; updateActive((p) => ({ ...p, shapes: p.shapes.map((shape) => shape.id === id && ids.length >= (shape.kind === "line" ? 2 : 3) ? { ...shape, pointIds: ids } : shape) })); }, [updateActive]);
  const clearActiveProjectData = useCallback(() => updateActive((p) => ({ ...p, points: [], shapes: [] })), [updateActive]);
  const createProject = useCallback((name: string) => { const p = makeProject(name); setProjects((x) => [...x, p]); setActiveId(p.id); return p; }, []);
  const renameProject = useCallback((id: string, name: string) => { if (name.trim()) setProjects((x) => x.map((p) => p.id === id ? { ...p, name: name.trim(), updatedAt: new Date().toISOString() } : p)); }, []);
  const selectProject = useCallback((id: string) => { if (projects.some((p) => p.id === id)) setActiveId(id); }, [projects]);
  const deleteProject = useCallback((id: string) => { if (projects.length <= 1) return false; const remaining = projects.filter((p) => p.id !== id); setProjects(remaining); if (id === activeId) setActiveId(remaining[0]!.id); return true; }, [projects, activeId]);
  const exportProjectBackup = useCallback(() => JSON.stringify({ format: "rahyaab-project-v1", project: activeProject }, null, 2), [activeProject]);
  const importProjectBackup = useCallback((raw: string) => { const data = JSON.parse(raw) as { format?: string; project?: unknown }; if (data.format !== "rahyaab-project-v1" || !data.project || typeof data.project !== "object" || !isStoredSurvey(data.project)) throw new Error("فایل پشتیبان ره‌یاب معتبر نیست."); const p = { ...(data.project as SurveyProject), id: makeId(), name: `${(data.project as SurveyProject).name} (نسخهٔ واردشده)` }; setProjects((x) => [...x, p]); setActiveId(p.id); return p.name; }, []);
  const value = useMemo(() => ({ points: activeProject.points, shapes: activeProject.shapes, currentFix, ready, storageError, ntripStatus, setNtripStatus, setCurrentFix, addPoint, removePoint, createShape, updateShape, clearActiveProjectData, projects, activeProject, createProject, renameProject, selectProject, deleteProject, exportProjectBackup, importProjectBackup }), [activeProject, currentFix, ready, storageError, ntripStatus, setCurrentFix, addPoint, removePoint, createShape, updateShape, clearActiveProjectData, projects, createProject, renameProject, selectProject, deleteProject, exportProjectBackup, importProjectBackup]);
  return <SurveyContext.Provider value={value}>{children}</SurveyContext.Provider>;
}
export function useSurvey() { const value = useContext(SurveyContext); if (!value) throw new Error("useSurvey must be used inside SurveyProvider"); return value; }
export type { CurrentFix, NtripStatus, SurveyProject };
