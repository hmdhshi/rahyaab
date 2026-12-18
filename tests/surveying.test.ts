import { describe, expect, it } from "vitest";
import { buildDxf, buildReportHtml, buildTextExport, haversineMeters, isUTMDomainValid, polygonAreaSquareMeters, qualityNotices, shapeLength, toUTM, type GeoPoint } from "../lib/surveying";
import { isStoredSurvey } from "../lib/survey-storage";
import { buildGgaSentence, buildNtripRequest, decodeSourceTableResponse, parseNtripHandshake, parseNtripMountpoints, validateNtripConfig, type NtripConfig } from "../lib/ntrip-protocol";
import { migrateNtripProfileStore, serializeNtripProfileStore } from "../lib/ntrip-profiles";

const point = (id: string, latitude: number, longitude: number, name = id): GeoPoint => ({ id, name, latitude, longitude, capturedAt: "2026-12-18T00:00:00.000Z", source: "manual", accuracy: null });

describe("WGS84 / UTM projection", () => {
  it("places a point on a central meridian at 500,000 m easting and zero northing", () => {
    const result = toUTM(0, 3);
    expect(result.zone).toBe(31);
    expect(result.hemisphere).toBe("N");
    expect(result.easting).toBeCloseTo(500_000, 5);
    expect(result.northing).toBeCloseTo(0, 5);
  });

  it("selects Tehran's UTM zone and emits finite metre coordinates", () => {
    const result = toUTM(35.6892, 51.389);
    expect(result.zone).toBe(39);
    expect(result.band).toBe("S");
    expect(result.easting).toBeGreaterThan(400_000);
    expect(result.easting).toBeLessThan(600_000);
    expect(result.northing).toBeGreaterThan(3_900_000);
    expect(result.northing).toBeLessThan(4_100_000);
  });

  it("applies southern false northing and handles Norway/Svalbard zone exceptions", () => {
    const sydney = toUTM(-33.8688, 151.2093);
    expect(sydney.hemisphere).toBe("S");
    expect(sydney.northing).toBeGreaterThan(6_000_000);
    expect(toUTM(60, 6).zone).toBe(32);
    expect(toUTM(78, 15).zone).toBe(33);
  });

  it("rejects latitudes beyond the UTM domain", () => {
    expect(() => toUTM(85, 20)).toThrow(RangeError);
    expect(isUTMDomainValid(-80, 180)).toBe(true);
    expect(isUTMDomainValid(84.01, 20)).toBe(false);
  });
});

describe("survey measurements", () => {
  it("measures one equatorial millidegree of latitude near 111.2 km", () => {
    expect(haversineMeters({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 })).toBeCloseTo(111_195, -1);
  });

  it("sums line segments and computes a closed polygon area", () => {
    const square = [{ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 0.001 }, { latitude: 0.001, longitude: 0.001 }, { latitude: 0.001, longitude: 0 }];
    expect(shapeLength(square)).toBeGreaterThan(330);
    expect(shapeLength(square)).toBeLessThan(340);
    expect(polygonAreaSquareMeters(square)).toBeGreaterThan(12_000);
    expect(polygonAreaSquareMeters(square)).toBeLessThan(12_500);
    expect(polygonAreaSquareMeters(square.slice(0, 2))).toBe(0);
  });
});

describe("quality notices and exports", () => {
  it("warns on weak accuracy and near-duplicate positions without modifying coordinates", () => {
    const saved = point("p1", 35.6892, 51.389, "P-001");
    const notices = qualityNotices({ latitude: 35.6892, longitude: 51.389, accuracy: 14 }, [saved]);
    expect(notices.map((notice) => notice.level)).toContain("poor");
    expect(notices.map((notice) => notice.title)).toContain("نقطهٔ نزدیک به رکورد قبلی");
    expect(saved.latitude).toBe(35.6892);
  });

  it("exports supplied course, speed and vertical accuracy without inventing DOP or geoid values", () => {
    const captured = { ...point("phone", 35.6892, 51.389), verticalAccuracy: 2.7, speed: 0.5, course: 85 };
    const text = buildTextExport([captured], []);
    const lines = text.split("\n");
    const headerIndex = lines.findIndex((line) => line.startsWith("name\t"));
    const headers = lines[headerIndex]!.split("\t");
    const values = lines[headerIndex + 1]!.split("\t");
    const row = Object.fromEntries(headers.map((header, index) => [header, values[index]]));
    expect(row.vertical_accuracy_m).toBe("2.70");
    expect(row.speed_mps).toBe("0.500");
    expect(row.course_degrees).toBe("85.0");
    expect(row.hdop).toBe("UNAVAILABLE");
    expect(text).toContain("Orthometric/geoid values are not available");
    expect(isStoredSurvey({ points: [captured], shapes: [] })).toBe(true);
    expect(isStoredSurvey({ points: [{ ...captured, course: Number.NaN }], shapes: [] })).toBe(false);
  });

  it("serializes UTM point rows into TXT and closed DXF polygons", () => {
    const points = [point("a", 0, 3, "A-1"), point("b", 0, 3.001, "B-2"), point("c", 0.001, 3.001, "C-3")];
    const shapes = [{ id: "s", name: "site", kind: "polygon" as const, pointIds: ["a", "b", "c"] }];
    const line = { id: "line", name: "baseline", kind: "line" as const, pointIds: ["a", "b"] };
    const text = buildTextExport(points, [...shapes, line]);
    expect(text).toContain("easting_m");
    expect(text).toContain("area_m2");
    expect(text).toContain("A-1");
    const aUtm = toUTM(points[0]!.latitude, points[0]!.longitude);
    expect(text).toContain(`${aUtm.easting.toFixed(4)}\t${aUtm.northing.toFixed(4)}\t`);
    expect(text).toMatch(/site\tpolygon\t3\t[0-9.]+\t[0-9.]+\t/);
    expect(text).toMatch(/baseline\tline\t2\t[0-9.]+\t\t/);
    const dxf = buildDxf(points, shapes);
    expect(dxf).toContain("LWPOLYLINE");
    expect(dxf).toMatch(/\n10\n500000\.0000\n20\n0\.0000\n/);
    expect(dxf).toContain("m2");
    expect(dxf).toContain("\n70\n1\n");
    expect(dxf.endsWith("EOF\n")).toBe(true);
    const report = buildReportHtml("Survey <one>", points, shapes);
    expect(report).toContain("Survey &lt;one&gt;");
    expect(report).toContain("<svg");
    expect(report).toContain("site");
    expect(report).toContain("<polygon points=");
    expect(report).toContain("مساحت ");
    expect(report).not.toContain("دقت افقی گزارش‌شده");
  });

  it("renders PDF XYZ with four-decimal UTM and annotates geometry segments and corner coordinates", () => {
    const a = { ...point("a", 35.6892, 51.389, "A-1"), altitude: 123.4567, accuracy: 12.3 };
    const b = { ...point("b", 35.6892, 51.39, "B-2"), altitude: 124.25 };
    const line = { id: "line", name: "baseline", kind: "line" as const, pointIds: ["a", "b"] };
    const report = buildReportHtml("XYZ report", [a, b], [line]);
    const aUtm = toUTM(a.latitude, a.longitude);
    expect(report).toContain("X · Easting");
    expect(report).toContain("Y · Northing");
    expect(report).toContain("Z · ارتفاع بیضوی");
    expect(report).toContain(`${aUtm.easting.toFixed(4)} m`);
    expect(report).toContain(`${aUtm.northing.toFixed(4)} m`);
    expect(report).toContain(`X ${aUtm.easting.toFixed(4)} · Y ${aUtm.northing.toFixed(4)}`);
    expect(report).toContain("Z 123.4567 m");
    expect(report).toContain(`${shapeLength([a, b]).toFixed(2)} m`);
    expect(report).toContain("طول ");
    expect(report).not.toContain("دقت افقی گزارش‌شده");
    expect(report).not.toContain("<td>12.3 m</td>");
    expect(report).toContain("X = Easting");
  });

  it("handles persisted points outside UTM without aborting exports", () => {
    const valid = point("ok", 35.6892, 51.389, "valid");
    const legacy = point("legacy", 85, 20, "legacy-point");
    const line = { id: "bad-line", name: "incomplete", kind: "line" as const, pointIds: ["ok", "legacy"] };
    const text = buildTextExport([valid, legacy], [line]);
    expect(text).toContain("legacy-point\t85.00000000\t20.00000000\t\t\t\t\tOUTSIDE_UTM");
    expect(text).toContain("incomplete\tline\t2\t\t\tok,legacy\tUNAVAILABLE");
    expect(buildDxf([valid, legacy], [line])).not.toContain("legacy-point");
    expect(buildReportHtml("Legacy survey", [valid, legacy], [line])).toContain("خارج از بازهٔ UTM");
  });
});

describe("persisted survey validation", () => {
  it("accepts structurally valid legacy points while rejecting malformed data", () => {
    const legacy = point("legacy", 85, 20, "legacy-point");
    expect(isStoredSurvey({ points: [legacy], shapes: [] })).toBe(true);
    expect(isStoredSurvey({ points: "not-an-array", shapes: [] })).toBe(false);
    expect(isStoredSurvey({ points: [{ ...legacy, latitude: "85" }], shapes: [] })).toBe(false);
    expect(isStoredSurvey({ points: [], shapes: [{ id: "x", name: "bad", kind: "area", pointIds: [] }] })).toBe(false);
  });
});

describe("NTRIP protocol helpers", () => {
  const config: NtripConfig = { host: "caster.example", port: 2101, mountpoint: "MOUNT1", username: "user", password: "pass", sendGga: true, useTls: false, protocolVersion: "v2" };

  it("migrates the legacy single secure config and round-trips multiple profiles", () => {
    const legacy = migrateNtripProfileStore(JSON.stringify(config));
    expect(legacy).toMatchObject({ version: 2, selectedId: "legacy-default", profiles: [{ name: "پروفایل واردشده", config }] });
    const legacyTextPort = migrateNtripProfileStore(JSON.stringify({ ...config, port: "2101" }));
    expect(legacyTextPort?.profiles[0]?.config.port).toBe(2101);
    const store = {
      version: 2 as const,
      selectedId: "office",
      profiles: [
        { id: "field", name: "میدانی", config },
        { id: "office", name: "دفتر", config: { ...config, host: "office.example", password: "secret-2" } },
      ],
    };
    expect(migrateNtripProfileStore(serializeNtripProfileStore(store))).toEqual(store);
  });

  it("rejects malformed profile records and recovers an invalid selected id", () => {
    const serialized = JSON.stringify({ version: 2, selectedId: "missing", profiles: [null, { id: "good", name: "  good  ", config }] });
    expect(migrateNtripProfileStore(serialized)).toMatchObject({ selectedId: "good", profiles: [{ id: "good", name: "good" }] });
    expect(migrateNtripProfileStore("not-json")).toBeNull();
    expect(migrateNtripProfileStore(null)).toBeNull();
  });

  it("validates caster settings and builds an authenticated NTRIP request", () => {
    expect(validateNtripConfig(config)).toBeNull();
    expect(validateNtripConfig({ ...config, port: 70000 })).toContain("درگاه");
    expect(validateNtripConfig({ ...config, mountpoint: "bad/path" })).toContain("mountpoint");
    const request = buildNtripRequest(config);
    expect(request).toContain("GET /MOUNT1 HTTP/1.1");
    expect(request).toContain("Authorization: Basic dXNlcjpwYXNz");
    expect(request).toContain("Ntrip-Version: Ntrip/2.0");
  });

  it("parses accepted stream headers, authentication errors, and trailing RTCM bytes", () => {
    const response = new TextEncoder().encode("HTTP/1.1 200 OK\r\nServer: caster\r\n\r\nabc");
    expect(parseNtripHandshake(response)).toMatchObject({ accepted: true, initialPayloadBytes: 3 });
    expect(parseNtripHandshake(new TextEncoder().encode("ICY 200 OK\r\nabc"))).toMatchObject({ accepted: true, initialPayloadBytes: 3 });
    expect(parseNtripHandshake(new TextEncoder().encode("HTTP/1.1 401 Unauthorized\r\n\r\n"))?.message).toContain("احراز هویت");
  });

  it("builds a legacy NTRIP v1 request and parses source-table mountpoints", () => {
    const v1 = buildNtripRequest({ ...config, protocolVersion: "v1" });
    expect(v1).toContain("GET /MOUNT1 HTTP/1.0");
    expect(v1).not.toContain("Ntrip-Version: Ntrip/2.0");
    const response = new TextEncoder().encode("SOURCETABLE 200 OK\r\nSTR;IRAN_RTCM3;Network;RTCM 3.2;1004(1),1005(10);2;GPS+GLO;IranNet;IRN;35.7;51.4;1;1;maker;none;B;N;9600\r\nENDSOURCETABLE\r\n");
    const body = decodeSourceTableResponse(response);
    expect(body).toContain("STR;IRAN_RTCM3");
    expect(parseNtripMountpoints(body!)).toEqual([{ mountpoint: "IRAN_RTCM3", format: "RTCM 3.2", network: "IranNet", country: "IRN", latitude: 35.7, longitude: 51.4, requiresGga: true }]);
  });

  it("builds a checksum-valid GGA sentence from decimal coordinates", () => {
    const gga = buildGgaSentence(35.5, -51.25, 123.4, new Date("2026-01-01T12:34:56Z"));
    expect(gga).toContain("$GPGGA,123456.00,3530.0000,N,05115.0000,W,1,08");
    const [body, checksum] = gga.slice(1).trim().split("*");
    const computed = [...body!].reduce((value, character) => value ^ character.charCodeAt(0), 0).toString(16).toUpperCase().padStart(2, "0");
    expect(checksum).toBe(computed);
  });
});
