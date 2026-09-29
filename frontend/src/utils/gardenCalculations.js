const finiteNonNegative = (value, label) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new RangeError(`${label} must be a finite, non-negative number.`);
  return number;
};

const positive = (value, label) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new RangeError(`${label} must be a finite number greater than zero.`);
  return number;
};

/** Calculates gravimetric and volumetric water content from a dried soil sample. */
export function calculateSoilMoisture({ wetMassG, dryMassG, sampleVolumeCm3 }) {
  const wetMass = positive(wetMassG, 'Wet soil mass');
  const dryMass = positive(dryMassG, 'Oven-dry soil mass');
  const sampleVolume = positive(sampleVolumeCm3, 'Soil sample volume');
  if (wetMass < dryMass) throw new RangeError('Wet soil mass cannot be less than dry soil mass.');

  const waterMassG = wetMass - dryMass;
  return {
    waterMassG,
    gravimetricPercent: (waterMassG / dryMass) * 100,
    volumetricPercent: (waterMassG / sampleVolume) * 100,
  };
}

/** Calculates fertilizer product mass from a sourced nutrient target and label analysis. */
export function calculateFertilizerProductKg({ nutrientRequirementKgHa, areaM2, nutrientPercent }) {
  const nutrientRate = finiteNonNegative(nutrientRequirementKgHa, 'Nutrient requirement');
  const area = positive(areaM2, 'Garden area');
  const nutrientFraction = positive(nutrientPercent, 'Nutrient percentage');
  if (nutrientFraction > 100) throw new RangeError('Nutrient percentage cannot exceed 100.');

  const nutrientNeededKg = nutrientRate * area / 10_000;
  return nutrientNeededKg / (nutrientFraction / 100);
}

/** Calculates measured harvest rate; this is not a predictive yield model. */
export function calculateMeasuredYield({ harvestKg, areaM2 }) {
  const harvest = finiteNonNegative(harvestKg, 'Harvest mass');
  const area = positive(areaM2, 'Harvested area');
  const kilogramsPerSquareMetre = harvest / area;
  return {
    kilogramsPerSquareMetre,
    tonnesPerHectare: kilogramsPerSquareMetre * 10,
  };
}
