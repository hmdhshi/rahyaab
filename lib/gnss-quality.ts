import type { GnssSatellite } from "@/modules/gnss-telemetry";

export type DopValues = {
  hdop: number;
  vdop: number;
  pdop: number;
  tdop: number;
  gdop: number;
  usedSatelliteCount: number;
};

function invertMatrix(matrix: number[][]): number[][] | null {
  const size = matrix.length;
  const augmented = matrix.map((row, index) => [
    ...row,
    ...Array.from({ length: size }, (_, column) => Number(index === column)),
  ]);

  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) {
      if (Math.abs(augmented[row]![column]!) > Math.abs(augmented[pivot]![column]!)) pivot = row;
    }
    if (Math.abs(augmented[pivot]![column]!) < 1e-10) return null;
    [augmented[column], augmented[pivot]] = [augmented[pivot]!, augmented[column]!];

    const divisor = augmented[column]![column]!;
    for (let entry = 0; entry < size * 2; entry += 1) {
      augmented[column]![entry] = augmented[column]![entry]! / divisor;
    }

    for (let row = 0; row < size; row += 1) {
      if (row === column) continue;
      const factor = augmented[row]![column]!;
      for (let entry = 0; entry < size * 2; entry += 1) {
        augmented[row]![entry] = augmented[row]![entry]! - factor * augmented[column]![entry]!;
      }
    }
  }

  return augmented.map((row) => row.slice(size));
}

/**
 * Compute classic unweighted DOP from the line-of-sight geometry of satellites
 * Android says were used in the current fix. DOP is geometry-only, not a metre
 * accuracy estimate. Returns null unless at least four valid satellites yield
 * a non-singular 4x4 normal matrix.
 */
export function computeDop(satellites: GnssSatellite[]): DopValues | null {
  const used = satellites.filter((satellite) =>
    satellite.usedInFix
    && Number.isFinite(satellite.azimuthDegrees)
    && Number.isFinite(satellite.elevationDegrees)
    && satellite.elevationDegrees >= -90
    && satellite.elevationDegrees <= 90,
  );
  if (used.length < 4) return null;

  const normal = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  for (const satellite of used) {
    const azimuth = satellite.azimuthDegrees * Math.PI / 180;
    const elevation = satellite.elevationDegrees * Math.PI / 180;
    const horizontal = Math.cos(elevation);
    // N/E/U plus receiver clock-bias column; signs do not affect DOP diagonals.
    const row = [horizontal * Math.cos(azimuth), horizontal * Math.sin(azimuth), Math.sin(elevation), 1];
    for (let r = 0; r < 4; r += 1) {
      for (let c = 0; c < 4; c += 1) normal[r]![c] = normal[r]![c]! + row[r]! * row[c]!;
    }
  }

  const covariance = invertMatrix(normal);
  if (!covariance) return null;
  const qNorth = covariance[0]![0]!;
  const qEast = covariance[1]![1]!;
  const qUp = covariance[2]![2]!;
  const qClock = covariance[3]![3]!;
  const terms = [qNorth, qEast, qUp, qClock];
  if (terms.some((term) => !Number.isFinite(term) || term < -1e-9)) return null;

  const safeSqrt = (value: number) => Math.sqrt(Math.max(0, value));
  return {
    hdop: safeSqrt(qNorth + qEast),
    vdop: safeSqrt(qUp),
    pdop: safeSqrt(qNorth + qEast + qUp),
    tdop: safeSqrt(qClock),
    gdop: safeSqrt(qNorth + qEast + qUp + qClock),
    usedSatelliteCount: used.length,
  };
}
