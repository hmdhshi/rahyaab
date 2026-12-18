import type { GeoPoint, SurveyShape } from "@/lib/surveying";

export type StoredSurvey = { points: GeoPoint[]; shapes: SurveyShape[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isGeoPoint(value: unknown): value is GeoPoint {
  if (!isRecord(value)) return false;
  return typeof value.id === "string"
    && typeof value.name === "string"
    && typeof value.latitude === "number" && Number.isFinite(value.latitude)
    && typeof value.longitude === "number" && Number.isFinite(value.longitude)
    && typeof value.capturedAt === "string"
    && (value.source === "phone" || value.source === "manual")
    && (value.altitude == null || (typeof value.altitude === "number" && Number.isFinite(value.altitude)))
    && (value.accuracy == null || (typeof value.accuracy === "number" && Number.isFinite(value.accuracy)))
    && (value.verticalAccuracy == null || (typeof value.verticalAccuracy === "number" && Number.isFinite(value.verticalAccuracy)))
    && (value.speed == null || (typeof value.speed === "number" && Number.isFinite(value.speed)))
    && (value.course == null || (typeof value.course === "number" && Number.isFinite(value.course)));
}

function isSurveyShape(value: unknown): value is SurveyShape {
  if (!isRecord(value)) return false;
  return typeof value.id === "string"
    && typeof value.name === "string"
    && (value.kind === "line" || value.kind === "polygon")
    && Array.isArray(value.pointIds)
    && value.pointIds.every((id: unknown) => typeof id === "string");
}

export function isStoredSurvey(value: unknown): value is StoredSurvey {
  if (!isRecord(value) || !Array.isArray(value.points) || !Array.isArray(value.shapes)) return false;
  return value.points.every(isGeoPoint) && value.shapes.every(isSurveyShape);
}
