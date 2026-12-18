import { describe, expect, it } from "vitest";
import { computeDop } from "../lib/gnss-quality";
import type { GnssSatellite } from "../modules/gnss-telemetry";

const sat = (azimuthDegrees: number, elevationDegrees: number, usedInFix = true): GnssSatellite => ({
  svid: 1,
  constellation: "GPS",
  cn0DbHz: 35,
  elevationDegrees,
  azimuthDegrees,
  usedInFix,
});

const distributedGeometry = [
  sat(0, 25), sat(45, 55), sat(90, 30), sat(135, 65),
  sat(180, 35), sat(225, 50), sat(270, 20), sat(315, 60),
];

describe("GNSS DOP from satellites used in fix", () => {
  it("computes finite positive HDOP, VDOP, PDOP and GDOP from valid geometry", () => {
    const result = computeDop(distributedGeometry);
    expect(result).not.toBeNull();
    expect(result!.usedSatelliteCount).toBe(8);
    expect(result!.hdop).toBeGreaterThan(0);
    expect(result!.vdop).toBeGreaterThan(0);
    expect(result!.pdop).toBeGreaterThan(result!.hdop);
    expect(result!.gdop).toBeGreaterThan(result!.pdop);
    expect(Number.isFinite(result!.tdop)).toBe(true);
  });

  it("returns unavailable with fewer than four satellites used in the fix", () => {
    expect(computeDop([sat(0, 30), sat(120, 45), sat(240, 60), sat(90, 20, false)])).toBeNull();
  });

  it("returns unavailable for singular satellite geometry", () => {
    expect(computeDop(Array.from({ length: 6 }, () => sat(90, 35)))).toBeNull();
  });

  it("ignores satellites not used in the current fix", () => {
    const result = computeDop([...distributedGeometry.slice(0, 4), sat(45, 40, false)]);
    expect(result?.usedSatelliteCount).toBe(4);
  });
});
