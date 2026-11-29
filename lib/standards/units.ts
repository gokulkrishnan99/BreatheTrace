import type { ConcentrationUnit, PollutantCode } from "./schema";

/**
 * Standard reference molar volume of an ideal gas at 25 °C (298.15 K) and 1 atm (101.325 kPa).
 */
export const STANDARD_MOLAR_VOLUME_L = 24.45;

/**
 * Molecular weights (g/mol) for gaseous pollutants supported in Attempt 1.
 * Particulate pollutants (PM2.5, PM10) are mass-based only and have no molar mass.
 */
const GAS_MOLAR_MASS_G_PER_MOL: Partial<Record<PollutantCode, number>> = {
  co: 28.01,
  no2: 46.0055,
  o3: 48.0,
  so2: 64.066,
};

function isVolumeUnit(unit: ConcentrationUnit): boolean {
  return unit === "ppb" || unit === "ppm";
}

/**
 * Converts a non-negative pollutant concentration between supported mass and volume units.
 *
 * Uses exact SI scaling for `ug/m3 <-> mg/m3` and `ppb <-> ppm`, and standard reference
 * conditions (25 °C, 1 atm, 24.45 L/mol) for gas mass-to-volume conversions.
 */
export function convertConcentration(
  pollutant: PollutantCode,
  value: number,
  fromUnit: ConcentrationUnit,
  toUnit: ConcentrationUnit
): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`Concentration value must be finite and non-negative; received ${value}.`);
  }

  if (fromUnit === toUnit) {
    return value;
  }

  // Fast-path SI mass conversions (valid for both gases and particulates)
  if (fromUnit === "ug/m3" && toUnit === "mg/m3") {
    return value / 1000;
  }
  if (fromUnit === "mg/m3" && toUnit === "ug/m3") {
    return value * 1000;
  }

  const molarMass = GAS_MOLAR_MASS_G_PER_MOL[pollutant];
  if (molarMass === undefined && (isVolumeUnit(fromUnit) || isVolumeUnit(toUnit))) {
    throw new Error(
      `Cannot convert particulate pollutant "${pollutant}" between mass and volume units (${fromUnit} -> ${toUnit}).`
    );
  }

  // Fast-path SI volume conversions (gases only)
  if (fromUnit === "ppb" && toUnit === "ppm") {
    return value / 1000;
  }
  if (fromUnit === "ppm" && toUnit === "ppb") {
    return value * 1000;
  }

  // Normalize to ug/m3 first, then convert to target unit.
  // Formula at 25 °C, 1 atm: ug/m3 = ppb * (MW / 24.45); mg/m3 = ppm * (MW / 24.45).
  const mw = molarMass as number;
  let valueInUgPerM3: number;
  switch (fromUnit) {
    case "ug/m3":
      valueInUgPerM3 = value;
      break;
    case "mg/m3":
      valueInUgPerM3 = value * 1000;
      break;
    case "ppb":
      valueInUgPerM3 = (value * mw) / STANDARD_MOLAR_VOLUME_L;
      break;
    case "ppm":
      valueInUgPerM3 = ((value * 1000) * mw) / STANDARD_MOLAR_VOLUME_L;
      break;
  }

  switch (toUnit) {
    case "ug/m3":
      return valueInUgPerM3;
    case "mg/m3":
      return valueInUgPerM3 / 1000;
    case "ppb":
      return (valueInUgPerM3 * STANDARD_MOLAR_VOLUME_L) / mw;
    case "ppm":
      return (valueInUgPerM3 * STANDARD_MOLAR_VOLUME_L) / (mw * 1000);
  }
}
