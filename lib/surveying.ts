export type GeoPoint = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  altitude?: number | null;
  accuracy?: number | null;
  verticalAccuracy?: number | null;
  speed?: number | null;
  course?: number | null;
  capturedAt: string;
  source: "phone" | "manual";
};

export type GeoPosition = { latitude: number; longitude: number };
export type UTMCoordinate = {
  easting: number;
  northing: number;
  zone: number;
  band: string;
  hemisphere: "N" | "S";
};
export type SurveyShape = { id: string; name: string; kind: "line" | "polygon"; pointIds: string[] };
export type QualityNotice = { level: "good" | "review" | "poor"; title: string; detail: string };

const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const K0 = 0.9996;
const BANDS = "CDEFGHJKLMNPQRSTUVWXX";

function zoneFor(latitude: number, longitude: number): number {
  let zone = Math.floor((longitude + 180) / 6) + 1;
  if (latitude >= 56 && latitude < 64 && longitude >= 3 && longitude < 12) zone = 32;
  if (latitude >= 72 && latitude < 84) {
    if (longitude >= 0 && longitude < 9) zone = 31;
    else if (longitude < 21 && longitude >= 9) zone = 33;
    else if (longitude < 33 && longitude >= 21) zone = 35;
    else if (longitude < 42 && longitude >= 33) zone = 37;
  }
  return Math.max(1, Math.min(60, zone));
}

export function isUTMDomainValid(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Number.isFinite(longitude) && latitude >= -80 && latitude <= 84 && longitude >= -180 && longitude <= 180;
}

export function toUTM(latitude: number, longitude: number, forcedZone?: number): UTMCoordinate {
  if (!isUTMDomainValid(latitude, longitude)) {
    throw new RangeError("مختصات خارج از محدودهٔ معتبر UTM است.");
  }
  const zone = forcedZone ?? zoneFor(latitude, longitude);
  if (zone < 1 || zone > 60) throw new RangeError("زون UTM باید بین 1 و 60 باشد.");

  const lat = (latitude * Math.PI) / 180;
  const lon = (longitude * Math.PI) / 180;
  const lon0 = (((zone - 1) * 6 - 180 + 3) * Math.PI) / 180;
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const tanLat = Math.tan(lat);
  const n = A / Math.sqrt(1 - E2 * sinLat * sinLat);
  const t = tanLat * tanLat;
  const c = EP2 * cosLat * cosLat;
  const aa = cosLat * (lon - lon0);
  const e4 = E2 * E2;
  const e6 = e4 * E2;
  const m = A * ((1 - E2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * lat
    - (3 * E2 / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * lat)
    + (15 * e4 / 256 + (45 * e6) / 1024) * Math.sin(4 * lat)
    - (35 * e6 / 3072) * Math.sin(6 * lat));

  const easting = K0 * n * (aa + ((1 - t + c) * aa ** 3) / 6 + ((5 - 18 * t + t ** 2 + 72 * c - 58 * EP2) * aa ** 5) / 120) + 500000;
  let northing = K0 * (m + n * tanLat * (aa ** 2 / 2 + ((5 - t + 9 * c + 4 * c ** 2) * aa ** 4) / 24 + ((61 - 58 * t + t ** 2 + 600 * c - 330 * EP2) * aa ** 6) / 720));
  const hemisphere = latitude >= 0 ? "N" : "S";
  if (latitude < 0) northing += 10000000;
  const bandIndex = Math.min(20, Math.floor((latitude + 80) / 8));
  return { easting, northing, zone, band: BANDS[bandIndex] ?? "X", hemisphere };
}

export function haversineMeters(a: GeoPosition, b: GeoPosition): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const lat1 = rad(a.latitude);
  const lat2 = rad(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function shapeLength(points: GeoPosition[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i += 1) sum += haversineMeters(points[i - 1]!, points[i]!);
  return sum;
}

export function polygonAreaSquareMeters(points: GeoPosition[]): number {
  if (points.length < 3) return 0;
  const zone = zoneFor(points[0]!.latitude, points[0]!.longitude);
  const projected = points.map((point) => toUTM(point.latitude, point.longitude, zone));
  let twiceArea = 0;
  for (let i = 0; i < projected.length; i += 1) {
    const current = projected[i]!;
    const next = projected[(i + 1) % projected.length]!;
    twiceArea += current.easting * next.northing - next.easting * current.northing;
  }
  return Math.abs(twiceArea) / 2;
}

export function qualityNotices(point: Pick<GeoPoint, "latitude" | "longitude" | "accuracy">, prior?: GeoPoint[]): QualityNotice[] {
  const notices: QualityNotice[] = [];
  if (!isUTMDomainValid(point.latitude, point.longitude)) {
    return [{ level: "poor", title: "مختصات خارج از محدودهٔ UTM", detail: "برای تبدیل UTM، عرض باید بین ۸۰− و ۸۴+ درجه و طول بین ۱۸۰− و ۱۸۰+ درجه باشد." }];
  }
  const accuracy = point.accuracy;
  if (accuracy == null || !Number.isFinite(accuracy)) {
    notices.push({ level: "review", title: "دقت گزارش نشده", detail: "سامانهٔ مکان‌یابی دقت افقی در دسترس قرار نداده است." });
  } else if (accuracy > 10) {
    notices.push({ level: "poor", title: "دقت برای برداشت پایین است", detail: `دقت گزارش‌شدهٔ دستگاه حدود ${accuracy.toFixed(1)} متر است؛ ثبت را بازبینی کنید.` });
  } else if (accuracy > 3) {
    notices.push({ level: "review", title: "دقت را بازبینی کنید", detail: `دقت گزارش‌شده ${accuracy.toFixed(1)} متر است؛ این مقدار RTK نیست.` });
  }
  const duplicate = prior?.find((existing) => haversineMeters(existing, point) < 0.35);
  if (duplicate) notices.push({ level: "review", title: "نقطهٔ نزدیک به رکورد قبلی", detail: `${duplicate.name} در فاصلهٔ کمتر از ۳۵ سانتی‌متر قرار دارد؛ احتمال برداشت تکراری را بررسی کنید.` });
  if (!notices.length) notices.push({ level: "good", title: "بازبینی پایه بدون هشدار", detail: "این بررسی فقط کنترل‌های سادهٔ محلی است؛ تأیید نقشه‌برداری یا RTK محسوب نمی‌شود." });
  return notices;
}

const safe = (value: string) => value.replace(/[\r\n\t]/g, " ").trim();
const utmForPoints = (points: GeoPoint[]) => points.map((point) => ({
  point,
  utm: isUTMDomainValid(point.latitude, point.longitude) ? toUTM(point.latitude, point.longitude) : null,
}));

export function buildTextExport(points: GeoPoint[], shapes: SurveyShape[]): string {
  const rows = ["# RAHYAAB | WGS84 + UTM (meters)", "# Vertical height is ellipsoidal GNSS height when supplied; vertical datum/geoid conversion is unknown.", "# Orthometric/geoid values are not available unless explicitly supplied by a receiver; no zero or model is assumed.", "# DOP/satellite/RTK are not persisted per point in this version; values are UNAVAILABLE, not inferred.", "name\tlatitude\tlongitude\teasting_m\tnorthing_m\tzone\tband\tutm_status\theight_ellipsoid_m\theight_datum\thorizontal_accuracy_m\tvertical_accuracy_m\tspeed_mps\tcourse_degrees\thdop\tvdop\tpdop\tused_satellites\trtk_solution\tposition_source\tcaptured_at"];
  for (const { point, utm } of utmForPoints(points)) {
    rows.push([safe(point.name), point.latitude.toFixed(8), point.longitude.toFixed(8), utm?.easting.toFixed(4) ?? "", utm?.northing.toFixed(4) ?? "", utm?.zone ?? "", utm?.band ?? "", utm ? "VALID" : "OUTSIDE_UTM", point.altitude == null ? "" : point.altitude.toFixed(3), point.altitude == null ? "UNKNOWN" : "ELLIPSOIDAL", point.accuracy == null ? "" : point.accuracy.toFixed(2), point.verticalAccuracy == null ? "" : point.verticalAccuracy.toFixed(2), point.speed == null ? "" : point.speed.toFixed(3), point.course == null ? "" : point.course.toFixed(1), "UNAVAILABLE", "UNAVAILABLE", "UNAVAILABLE", "UNAVAILABLE", "UNAVAILABLE", point.source, point.capturedAt].join("\t"));
  }
  rows.push("", "# geometries", "name\ttype\tvertices\tlength_m\tarea_m2\tpoint_ids\tstatus");
  const pointsById = new Map(points.map((point) => [point.id, point]));
  for (const shape of shapes) {
    const members = shape.pointIds.map((id) => pointsById.get(id)).filter((point): point is GeoPoint => Boolean(point));
    const minimum = shape.kind === "line" ? 2 : 3;
    const valid = members.length === shape.pointIds.length && members.length >= minimum && members.every((point) => isUTMDomainValid(point.latitude, point.longitude));
    const length = valid ? shapeLength(shape.kind === "polygon" ? [...members, members[0]!] : members) : "";
    const area = valid && shape.kind === "polygon" ? polygonAreaSquareMeters(members) : "";
    rows.push(`${safe(shape.name)}\t${shape.kind}\t${members.length}\t${typeof length === "number" ? length.toFixed(3) : ""}\t${typeof area === "number" ? area.toFixed(3) : ""}\t${shape.pointIds.join(",")}\t${valid ? "VALID" : "UNAVAILABLE"}`);
  }
  return `${rows.join("\n")}\n`;
}

export function buildDxf(points: GeoPoint[], shapes: SurveyShape[]): string {
  const output = ["0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1015", "9", "$INSUNITS", "70", "6", "0", "ENDSEC", "0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LAYER", "70", "3"];
  for (const [name, color] of [["POINTS", "7"], ["LINES", "3"], ["POLYGONS", "5"]]) {
    output.push("0", "LAYER", "2", name, "70", "0", "62", color, "6", "CONTINUOUS");
  }
  output.push("0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES");
  const validPoints = points.filter((point) => isUTMDomainValid(point.latitude, point.longitude));
  const pointMap = new Map(validPoints.map((point) => [point.id, point]));
  const projectZone = validPoints.length ? toUTM(validPoints[0]!.latitude, validPoints[0]!.longitude).zone : 31;
  const pointUtm = new Map(validPoints.map((point) => [point.id, toUTM(point.latitude, point.longitude, projectZone)]));
  for (const point of validPoints) {
    const utm = pointUtm.get(point.id)!;
    output.push("0", "POINT", "8", "POINTS", "10", utm.easting.toFixed(4), "20", utm.northing.toFixed(4), "30", (point.altitude ?? 0).toFixed(3));
    output.push("0", "TEXT", "8", "POINTS", "10", utm.easting.toFixed(4), "20", (utm.northing + 0.8).toFixed(4), "30", "0", "40", "0.75", "1", safe(point.name));
  }
  for (const shape of shapes) {
    const members = shape.pointIds.map((id) => pointMap.get(id)).filter((point): point is GeoPoint => Boolean(point));
    if (members.length !== shape.pointIds.length || members.length < (shape.kind === "polygon" ? 3 : 2)) continue;
    const projected = members.map((point) => toUTM(point.latitude, point.longitude, pointUtm.get(members[0]!.id)!.zone));
    const layer = shape.kind === "polygon" ? "POLYGONS" : "LINES";
    output.push("0", "LWPOLYLINE", "8", layer, "90", String(projected.length), "70", shape.kind === "polygon" ? "1" : "0");
    for (const utm of projected) output.push("10", utm.easting.toFixed(4), "20", utm.northing.toFixed(4));
    const length = shapeLength(shape.kind === "polygon" ? [...members, members[0]!] : members);
    const annotation = shape.kind === "line"
      ? `${safe(shape.name)} ${length.toFixed(2)} m`
      : `${safe(shape.name)} ${polygonAreaSquareMeters(members).toFixed(2)} m2 · P ${length.toFixed(2)} m`;
    const labelEasting = projected.reduce((sum, item) => sum + item.easting, 0) / projected.length;
    const labelNorthing = projected.reduce((sum, item) => sum + item.northing, 0) / projected.length;
    output.push("0", "TEXT", "8", layer, "10", labelEasting.toFixed(4), "20", labelNorthing.toFixed(4), "30", "0", "40", "1", "1", annotation);
  }
  output.push("0", "ENDSEC", "0", "EOF");
  return `${output.join("\n")}\n`;
}

export function buildReportHtml(projectName: string, points: GeoPoint[], shapes: SurveyShape[]): string {
  const pointRows = utmForPoints(points).map(({ point, utm }) => `<tr><td>${escapeHtml(point.name)}</td><td>${point.latitude.toFixed(8)}, ${point.longitude.toFixed(8)}</td><td>${utm ? `${utm.easting.toFixed(4)} m` : "—"}</td><td>${utm ? `${utm.northing.toFixed(4)} m` : "—"}</td><td>${utm ? `${utm.zone}${utm.band} · ${utm.hemisphere}` : "خارج از بازهٔ UTM"}</td><td>${point.altitude == null ? "—" : `${point.altitude.toFixed(4)} m`}</td></tr>`).join("");
  const byId = new Map(points.map((point) => [point.id, point]));
  const shapeRows = shapes.map((shape) => {
    const members = shape.pointIds.map((id) => byId.get(id)).filter((point): point is GeoPoint => Boolean(point));
    const minimum = shape.kind === "line" ? 2 : 3;
    const valid = members.length === shape.pointIds.length && members.length >= minimum && members.every((point) => isUTMDomainValid(point.latitude, point.longitude));
    const measure = !valid ? "مختصات UTM معتبر نیست" : shape.kind === "line"
      ? `${shapeLength(members).toFixed(2)} متر`
      : `${polygonAreaSquareMeters(members).toFixed(2)} مترمربع · محیط ${shapeLength([...members, members[0]!]).toFixed(2)} متر`;
    return `<tr><td>${escapeHtml(shape.name)}</td><td>${shape.kind === "line" ? "خط" : "پلیگون"}</td><td>${members.length}</td><td>${measure}</td></tr>`;
  }).join("");
  const mapSvg = buildReportMapSvg(points, shapes);
  const stamp = new Date().toLocaleString("fa-IR");
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    @page{size:A4;margin:16mm}body{font-family:Arial,sans-serif;color:#17332d;font-size:11pt}h1{font-size:21pt;margin:0 0 5mm}h2{font-size:14pt;margin-top:11mm;border-bottom:1px solid #dce5df;padding-bottom:3mm}p{color:#65736c}table{width:100%;border-collapse:collapse;margin-top:4mm;font-size:9pt}th{background:#e7f2ec}th,td{border:1px solid #dce5df;padding:7px;text-align:right;vertical-align:top}.notice{margin-top:12mm;padding:8px;background:#f4f4ed;border-right:4px solid #24765c;font-size:9pt}.survey-map{width:100%;height:auto;border:1px solid #dce5df;page-break-inside:avoid}.map-note{font-size:9pt}
    </style></head><body><h1>${escapeHtml(projectName)}</h1><p>گزارش برداشت · تولید ${escapeHtml(stamp)} · دستگاه مرجع مختصات: WGS84 / UTM</p><h2>نقشهٔ شماتیک برداشت</h2>${mapSvg}<p class="map-note">محورها: X = Easting، Y = Northing، Z = ارتفاع بیضوی GNSS؛ X/Y و مختصات رأس‌ها برحسب متر با چهار رقم اعشار هستند. این گزارش مقیاس نقشه یا دقت survey-grade را تضمین نمی‌کند.</p><h2>فهرست نقاط (${points.length})</h2><table><thead><tr><th>شناسه</th><th>مختصات جغرافیایی</th><th>X · Easting</th><th>Y · Northing</th><th>زون</th><th>Z · ارتفاع بیضوی</th></tr></thead><tbody>${pointRows || '<tr><td colspan="6">هنوز نقطه‌ای ثبت نشده است.</td></tr>'}</tbody></table><h2>هندسه و اندازه‌ها (${shapes.length})</h2><table><thead><tr><th>نام</th><th>نوع</th><th>تعداد نقطه</th><th>اندازه</th></tr></thead><tbody>${shapeRows || '<tr><td colspan="4">هندسه‌ای ثبت نشده است.</td></tr>'}</tbody></table><div class="notice">Z در صورت ارائهٔ دستگاه، ارتفاع بیضوی است؛ تبدیل به ارتفاع ارتومتریک/سطح دریا انجام نشده و datum ژئوئید نامشخص است. دقت ثبت‌شده از سیستم مکان‌یابی دستگاه است. وجود مختصات یا گزارش به‌معنی RTK Fix، تصحیح شمیم یا تأیید نقشه‌برداری نیست.</div></body></html>`;
}

function buildReportMapSvg(points: GeoPoint[], shapes: SurveyShape[]): string {
  const validPoints = points.filter((point) => isUTMDomainValid(point.latitude, point.longitude));
  if (!validPoints.length) return '<div class="notice">نقطهٔ معتبر UTM برای نمایش نقشه موجود نیست.</div>';
  const zone = toUTM(validPoints[0]!.latitude, validPoints[0]!.longitude).zone;
  const projected = validPoints.map((point) => ({ point, utm: toUTM(point.latitude, point.longitude, zone) }));
  const eastings = projected.map(({ utm }) => utm.easting);
  const northings = projected.map(({ utm }) => utm.northing);
  const width = 800, height = 460, padding = 54;
  const minE = Math.min(...eastings), maxE = Math.max(...eastings);
  const minN = Math.min(...northings), maxN = Math.max(...northings);
  const scale = Math.min((width - 2 * padding) / Math.max(maxE - minE, 1), (height - 2 * padding) / Math.max(maxN - minN, 1));
  const centerE = (minE + maxE) / 2, centerN = (minN + maxN) / 2;
  const xy = (easting: number, northing: number) => ({
    x: width / 2 + (easting - centerE) * scale,
    y: height / 2 - (northing - centerN) * scale,
  });
  const positions = new Map(projected.map(({ point, utm }) => [point.id, { point, ...xy(utm.easting, utm.northing) }]));
  const cornerIds = new Set(shapes.flatMap((shape) => shape.pointIds));
  const grid = Array.from({ length: 5 }, (_, index) => {
    const offset = padding + index * (width - 2 * padding) / 4;
    const vertical = padding + index * (height - 2 * padding) / 4;
    return `<line x1="${offset}" y1="0" x2="${offset}" y2="${height}" stroke="#dce5da"/><line x1="0" y1="${vertical}" x2="${width}" y2="${vertical}" stroke="#dce5da"/>`;
  }).join("");
  const segmentLabels: string[] = [];
  const geometry = shapes.map((shape) => {
    const members = shape.pointIds.map((id) => positions.get(id)).filter((item): item is NonNullable<typeof item> => Boolean(item));
    const minimum = shape.kind === "polygon" ? 3 : 2;
    if (members.length !== shape.pointIds.length || members.length < minimum) return "";
    const coordinates = members.map((item) => `${item.x.toFixed(1)},${item.y.toFixed(1)}`).join(" ");
    const element = shape.kind === "polygon"
      ? `<polygon points="${coordinates}" fill="#26735c" fill-opacity=".12" stroke="#26735c" stroke-width="3"/>`
      : `<polyline points="${coordinates}" fill="none" stroke="#26735c" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`;
    const centerX = members.reduce((sum, item) => sum + item.x, 0) / members.length;
    const centerY = members.reduce((sum, item) => sum + item.y, 0) / members.length;
    const geoPoints = members.map(({ point }) => point);
    const detail = shape.kind === "line"
      ? `طول ${shapeLength(geoPoints).toFixed(2)} m`
      : `مساحت ${polygonAreaSquareMeters(geoPoints).toFixed(2)} m² · محیط ${shapeLength([...geoPoints, geoPoints[0]!]).toFixed(2)} m`;
    const segmentCount = shape.kind === "polygon" ? members.length : members.length - 1;
    for (let index = 0; index < segmentCount; index += 1) {
      const start = members[index]!;
      const end = members[(index + 1) % members.length]!;
      const middleX = (start.x + end.x) / 2;
      const middleY = (start.y + end.y) / 2;
      const segmentLength = shapeLength([start.point, end.point]);
      segmentLabels.push(`<g><rect x="${(middleX - 31).toFixed(1)}" y="${(middleY - 10).toFixed(1)}" width="62" height="18" rx="4" fill="#fff" fill-opacity=".94" stroke="#c5d5ca"/><text x="${middleX.toFixed(1)}" y="${(middleY + 3).toFixed(1)}" font-size="10" font-weight="700" text-anchor="middle" fill="#17332d">${segmentLength.toFixed(2)} m</text></g>`);
    }
    const boxWidth = shape.kind === "polygon" ? 300 : 220;
    const boxHeight = 38;
    const labelX = Math.max(6, Math.min(width - boxWidth - 6, centerX - boxWidth / 2));
    const labelY = Math.max(8, Math.min(height - boxHeight - 8, centerY - boxHeight / 2));
    const textX = labelX + 9;
    return `${element}<g><rect x="${labelX.toFixed(1)}" y="${labelY.toFixed(1)}" width="${boxWidth}" height="${boxHeight}" rx="5" fill="#fff" fill-opacity=".96" stroke="#9fb5a7"/><text x="${textX.toFixed(1)}" y="${(labelY + 14).toFixed(1)}" font-size="11" font-weight="700" fill="#17332d"><tspan x="${textX.toFixed(1)}">${escapeHtml(shape.name)}</tspan><tspan x="${textX.toFixed(1)}" dy="14" font-size="10">${escapeHtml(detail)}</tspan></text></g>`;
  }).join("");
  const pointMarks = projected.map(({ point, utm }) => {
    const position = xy(utm.easting, utm.northing);
    const marker = `<circle cx="${position.x.toFixed(1)}" cy="${position.y.toFixed(1)}" r="7" fill="#15382f" stroke="#fff" stroke-width="2"/>`;
    if (!cornerIds.has(point.id)) return `${marker}<text x="${(position.x + 10).toFixed(1)}" y="${(position.y - 9).toFixed(1)}" font-size="12" font-weight="700" fill="#17332d">${escapeHtml(point.name)}</text>`;
    const boxWidth = 188, boxHeight = 51;
    const labelX = position.x > width - boxWidth - 12 ? position.x - boxWidth - 10 : position.x + 10;
    const labelY = Math.max(8, Math.min(height - boxHeight - 8, position.y - boxHeight - 7));
    const heightText = point.altitude == null ? "Z —" : `Z ${point.altitude.toFixed(4)} m`;
    return `${marker}<g><rect x="${labelX.toFixed(1)}" y="${labelY.toFixed(1)}" width="${boxWidth}" height="${boxHeight}" rx="5" fill="#fff" fill-opacity=".96" stroke="#9fb5a7"/><text x="${(labelX + 7).toFixed(1)}" y="${(labelY + 14).toFixed(1)}" font-size="9" font-weight="700" fill="#17332d"><tspan x="${(labelX + 7).toFixed(1)}">${escapeHtml(point.name)}</tspan><tspan x="${(labelX + 7).toFixed(1)}" dy="12">X ${utm.easting.toFixed(4)} · Y ${utm.northing.toFixed(4)}</tspan><tspan x="${(labelX + 7).toFixed(1)}" dy="12">${heightText}</tspan></text></g>`;
  }).join("");
  return `<svg class="survey-map" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="نقاط و هندسه‌های برداشت در UTM ${zone}"><rect width="${width}" height="${height}" fill="#eef2ea"/>${grid}${geometry}${segmentLabels.join("")}${pointMarks}<text x="${width - 18}" y="28" font-size="15" font-weight="700" text-anchor="end" fill="#15382f">N ↑ · UTM ${zone}</text></svg>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}
