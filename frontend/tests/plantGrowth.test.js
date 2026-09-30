import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePlantGrowth } from '../src/utils/plantGrowth.js';

const DAY_MS = 24 * 60 * 60 * 1000;

test('growth schedule counts down from planting date, independently of care changes', () => {
  const plantedAt = Date.UTC(2026, 0, 1);
  const now = plantedAt + 20 * DAY_MS;
  const plant = {
    datePlanted: plantedAt,
    growth_duration_days_min: 30,
    growth_duration_days_max: 45,
    lastWatered: plantedAt,
    lastWeeded: plantedAt,
  };

  const unattended = calculatePlantGrowth(plant, now);
  const wellCaredFor = calculatePlantGrowth({
    ...plant,
    lastWatered: now,
    lastWeeded: now,
  }, now);

  assert.equal(unattended.daysRemainingMinimum, 10);
  assert.equal(unattended.daysRemainingMaximum, 25);
  assert.equal(wellCaredFor.daysRemainingMinimum, unattended.daysRemainingMinimum);
  assert.equal(wellCaredFor.daysRemainingMaximum, unattended.daysRemainingMaximum);
});

test('plant becomes ready on the maximum duration date', () => {
  const plantedAt = Date.UTC(2026, 0, 1);
  const growth = calculatePlantGrowth({
    datePlanted: plantedAt,
    growth_duration_days_min: 30,
    growth_duration_days_max: 45,
  }, plantedAt + 45 * DAY_MS);

  assert.equal(growth.ready, true);
  assert.equal(growth.progress, 100);
  assert.equal(growth.daysRemainingMaximum, 0);
});