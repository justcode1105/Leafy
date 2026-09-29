import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateFertilizerProductKg,
  calculateMeasuredYield,
  calculateSoilMoisture,
} from '../src/utils/gardenCalculations.js';

test('soil sample reports gravimetric and volumetric moisture', () => {
  assert.deepEqual(calculateSoilMoisture({ wetMassG: 130, dryMassG: 100, sampleVolumeCm3: 100 }), {
    waterMassG: 30,
    gravimetricPercent: 30,
    volumetricPercent: 30,
  });
});

test('soil sample rejects wet mass below dry mass', () => {
  assert.throws(() => calculateSoilMoisture({ wetMassG: 90, dryMassG: 100, sampleVolumeCm3: 100 }), RangeError);
});

test('fertilizer conversion scales nutrient target to plot area and product label', () => {
  assert.equal(calculateFertilizerProductKg({ nutrientRequirementKgHa: 100, areaM2: 100, nutrientPercent: 10 }), 10);
});

test('fertilizer conversion rejects missing/invalid rate and label fraction', () => {
  assert.throws(() => calculateFertilizerProductKg({ nutrientRequirementKgHa: 100, areaM2: 0, nutrientPercent: 10 }), RangeError);
  assert.throws(() => calculateFertilizerProductKg({ nutrientRequirementKgHa: 100, areaM2: 100, nutrientPercent: 0 }), RangeError);
  assert.throws(() => calculateFertilizerProductKg({ nutrientRequirementKgHa: 100, areaM2: 100, nutrientPercent: 101 }), RangeError);
});

test('measured harvest returns kg per square metre and tonnes per hectare', () => {
  assert.deepEqual(calculateMeasuredYield({ harvestKg: 4, areaM2: 20 }), {
    kilogramsPerSquareMetre: 0.2,
    tonnesPerHectare: 2,
  });
});

test('measured yield requires a positive harvest area', () => {
  assert.throws(() => calculateMeasuredYield({ harvestKg: 4, areaM2: 0 }), RangeError);
});
