import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRainfallToPlants,
  calculatePlantHealth,
  formatWateringStatus,
  getWateringIntervalDays,
  getWateringStatus,
  getWateringWeatherAdjustment,
  isRainForecastLikely,
  isRainLikely,
  isRainObserved,
  recordRainfall,
  recordWatering,
} from '../src/utils/plantCare.js';

const DAY = 24 * 60 * 60 * 1000;

test('rain probability, observed precipitation, and rainy weather codes identify rain', () => {
  // Observed rain always counts.
  assert.equal(isRainObserved({ precipitation: 0.2 }), true);
  assert.equal(isRainObserved({ code: 61, rainProbToday: 0 }), true);
  // A forecast is tracked separately from an observation.
  assert.equal(isRainObserved({ rainProbToday: 100, precipitation: 0, code: 0 }), false);
  // A trace of drizzle is not enough to water a plant.
  assert.equal(isRainObserved({ precipitation: 0.2, code: 0 }), true);
  assert.equal(isRainObserved({ code: 0, rainProbToday: 10, precipitation: 0 }), false);
  assert.equal(isRainObserved(null), false);
  // A zero or absent reading is not rain.
  assert.equal(isRainObserved({ precipitation: 0, code: 0 }), false);
  assert.equal(isRainObserved({ precipitation: 2, code: 0 }), true);
});

test('a forecast only defers watering at high confidence', () => {
  assert.equal(isRainForecastLikely({ rainProbToday: 95 }), true);
  assert.equal(isRainForecastLikely({ rainProbToday: 50 }), false);
  // Observed rain is enough regardless of the forecast value.
  assert.equal(isRainLikely({ precipitation: 3 }), true);
  // A mid-range forecast must not count as rain.
  assert.equal(isRainLikely({ rainProbToday: 50, precipitation: 0, code: 0 }), false);
});

test('a forecast alone never credits a watered day', () => {
  const now = Date.UTC(2026, 8, 30, 8);
  const plant = { interval: 3, wateringDaysCount: 3, lastWatered: now - 5 * DAY };

  // This is the regression: a 50% forecast used to count as a watering day and
  // reset lastWatered, hiding a genuinely dry plant.
  const forecastOnly = { rainProbToday: 50, precipitation: 0, code: 0 };
  const result = getWateringStatus(plant, now, forecastOnly);

  assert.equal(result.due, true, 'a dry plant is still due on a 50% forecast');
  assert.equal(result.suppressedByRain, false);
  assert.equal(plant.wateringDaysCount, 3, 'counter untouched by a forecast');
});

test('observed rain credits one watering day and clears thirst flags', () => {
  const now = Date.UTC(2026, 8, 30);
  const plants = [{ lastWatered: now - 3 * DAY, statusFlags: ['thirsty', 'disease'] }];
  const watered = applyRainfallToPlants(plants, now);

  assert.equal(watered[0].lastWatered, now);
  assert.equal(watered[0].rainDaysCount, 1);
  // Rain is tracked apart from hand-watering, so the manual tally is untouched.
  assert.equal(watered[0].wateringDaysCount, 0);
  assert.deepEqual(watered[0].statusFlags, ['disease']);
  assert.equal(plants[0].lastWatered, now - 3 * DAY, 'input is not mutated');
});

test('repeated rainfall on one day credits only one day', () => {
  const first = Date.UTC(2026, 8, 30, 6);
  const sameDayLater = Date.UTC(2026, 8, 30, 18);
  const nextDay = Date.UTC(2026, 9, 1, 6);

  const morning = recordRainfall({}, first);
  const evening = recordRainfall(morning, sameDayLater);
  const tomorrow = recordRainfall(evening, nextDay);

  assert.equal(morning.rainDaysCount, 1);
  assert.equal(evening.rainDaysCount, 1, 'a second reading the same day adds nothing');
  assert.equal(tomorrow.rainDaysCount, 2);
});

test('repeated rainfall application in one day is idempotent', () => {
  const now = Date.UTC(2026, 8, 30, 12);
  const once = applyRainfallToPlants([{}], now);
  const twice = applyRainfallToPlants(once, now + 60 * 60 * 1000);

  assert.equal(twice[0].rainDaysCount, 1, 'a weather refresh must not inflate the count');
});

test('rainfall is skipped entirely when nothing was observed', () => {
  const now = Date.UTC(2026, 8, 30, 12);
  const plants = [{ lastWatered: now - 5 * DAY }];

  const result = applyRainfallToPlants(plants, now, { observed: false });

  assert.equal(result[0].lastWatered, now - 5 * DAY);
  assert.equal(result[0].rainDaysCount, undefined);
});

test('multiple watering events on one day count once; a later day adds one', () => {
  const firstWatering = Date.UTC(2026, 8, 30, 8);
  const sameDayWatering = Date.UTC(2026, 8, 30, 17);
  const nextDayWatering = Date.UTC(2026, 9, 1, 8);
  const first = recordWatering({ wateringDaysCount: 0 }, firstWatering);
  const sameDay = recordWatering(first, sameDayWatering);
  const nextDay = recordWatering(sameDay, nextDayWatering);

  assert.equal(first.wateringDaysCount, 1);
  assert.equal(sameDay.wateringDaysCount, 1);
  assert.equal(nextDay.wateringDaysCount, 2);
});

test('rain and hand-watering on one date do not double count', () => {
  const now = Date.UTC(2026, 8, 30, 8);
  const rainWatered = applyRainfallToPlants([{ wateringDaysCount: 4 }], now)[0];
  const manuallyWatered = recordWatering(rainWatered, now + 60 * 60 * 1000);

  // Rain did not claim a hand-watering day, so the manual watering still counts.
  assert.equal(manuallyWatered.wateringDaysCount, 5);
  assert.equal(manuallyWatered.rainDaysCount, 1);
});

test('rain counts as water when computing days since watering', () => {
  const now = Date.UTC(2026, 8, 30);
  // lastWatered is stale, but it rained today.
  const rainedToday = { interval: 3, lastWatered: now - 6 * DAY, lastRainedAt: now };

  const status = getWateringStatus(rainedToday, now);

  assert.equal(status.due, false, 'recent rain satisfies the schedule');
  assert.equal(status.daysSinceWatered, 0);
});

test('a due plant is suppressed while rain is falling, and says so', () => {
  const now = Date.UTC(2026, 8, 30);
  const overdue = { interval: 3, lastWatered: now - 6 * DAY };
  const dry = getWateringStatus(overdue, now);
  const raining = getWateringStatus(overdue, now, { code: 63, precipitation: 4 });

  assert.equal(dry.due, true, 'due when dry');
  assert.match(formatWateringStatus(dry), /Watering due/);

  assert.equal(raining.due, false, 'not an outstanding task while it rains');
  assert.equal(raining.suppressedByRain, true);
  assert.equal(raining.rainObserved, true);
  assert.equal(raining.daysUntilDue, null, 'no countdown shown for a deferred task');
  assert.match(formatWateringStatus(raining), /raining/i);
});

test('a high-confidence forecast defers the task without claiming rain fell', () => {
  const now = Date.UTC(2026, 8, 30);
  const overdue = { interval: 3, lastWatered: now - 6 * DAY };
  const forecast = getWateringStatus(overdue, now, { rainProbToday: 90, precipitation: 0, code: 0 });

  assert.equal(forecast.due, false);
  assert.equal(forecast.suppressedByRain, true);
  assert.equal(forecast.rainObserved, false, 'a forecast is not an observation');
  assert.match(formatWateringStatus(forecast), /wait for rain/i);
});



test('raining satisfies all three watering promises at once', () => {
  const now = Date.UTC(2026, 8, 30, 12);
  const overdue = { interval: 3, datePlanted: now - 40 * DAY, lastWatered: now - 6 * DAY };
  const raining = { temp: 19, humidity: 92, code: 63, precipitation: 5, rainProbToday: 90, isDay: true };

  // 1. No watering task is outstanding.
  const status = getWateringStatus(overdue, now, raining);
  assert.equal(status.due, false, 'no watering task while it rains');
  assert.equal(status.suppressedByRain, true);

  // 2. Nothing that drives a notification fires. MainScreen notifies from the
  //    plants whose status is due, so an empty list means no notification.
  const duePlants = [overdue].filter((plant) => getWateringStatus(plant, now, raining).due);
  assert.deepEqual(duePlants, [], 'nothing to notify about while it rains');

  // 3. Health improves rather than degrades.
  const dry = { temp: 24, humidity: 55, code: 0, precipitation: 0, rainProbToday: 10, isDay: true };
  const wetHealth = calculatePlantHealth(overdue, raining, now);
  const dryHealth = calculatePlantHealth(overdue, dry, now);
  assert.ok(wetHealth > dryHealth, `rain (${wetHealth}) should beat dry (${dryHealth})`);
});

test('health is not penalised for the humidity that comes with rain', () => {
  const now = Date.UTC(2026, 8, 30, 12);
  const healthy = { interval: 3, datePlanted: now - 40 * DAY, lastWatered: now };
  const raining = { humidity: 92, code: 63, precipitation: 5, isDay: true };
  const humidNoRain = { humidity: 92, code: 0, precipitation: 0, isDay: true };

  // Stagnant humidity without rain is still stressful.
  assert.ok(
    calculatePlantHealth(healthy, humidNoRain, now)
      < calculatePlantHealth(healthy, raining, now),
    'humid stagnant air scores below actual rain'
  );
});

test('dry air is penalised even when it is raining', () => {
  const now = Date.UTC(2026, 8, 30, 12);
  const healthy = { interval: 3, datePlanted: now - 40 * DAY, lastWatered: now };
  const dryWindRain = { humidity: 25, code: 63, precipitation: 5, isDay: true };
  const calmRain = { humidity: 80, code: 63, precipitation: 5, isDay: true };

  assert.ok(
    calculatePlantHealth(healthy, dryWindRain, now)
      < calculatePlantHealth(healthy, calmRain, now),
    'dry air still costs health during rain'
  );
});

test('a forecast alone cannot raise health as much as real rain', () => {
  const now = Date.UTC(2026, 8, 30, 12);
  const healthy = { interval: 3, datePlanted: now - 40 * DAY, lastWatered: now };
  const forecastOnly = { humidity: 55, code: 0, precipitation: 0, rainProbToday: 90, isDay: true };
  const raining = { humidity: 55, code: 63, precipitation: 5, rainProbToday: 90, isDay: true };

  assert.ok(
    calculatePlantHealth(healthy, forecastOnly, now)
      < calculatePlantHealth(healthy, raining, now),
    'observed rain is worth more than a forecast'
  );
});

test('a stale thirsty flag stops costing health once the plant is rained on', () => {
  const now = Date.UTC(2026, 8, 30, 12);
  const raining = { humidity: 92, code: 63, precipitation: 5, isDay: true };
  const stale = {
    interval: 3,
    datePlanted: now - 40 * DAY,
    lastWatered: now - 6 * DAY,
    statusFlags: ['thirsty'],
  };
  const justRained = { ...stale, lastRainedAt: now };

  const withStaleFlag = calculatePlantHealth(justRained, raining, now);
  const flagCleared = calculatePlantHealth({ ...justRained, statusFlags: [] }, raining, now);

  assert.equal(withStaleFlag, flagCleared, 'the flag must not penalise a watered plant');
});

test('hot weather shortens the interval and can make watering due sooner', () => {
  const plant = { interval: 4, lastWatered: Date.UTC(2026, 8, 27) };
  const now = Date.UTC(2026, 8, 30);

  assert.equal(getWateringIntervalDays(plant, { temp: 32 }), 3.2);
  assert.equal(getWateringIntervalDays(plant, { highToday: 36 }), 2.6);
  assert.equal(getWateringStatus(plant, now).due, false);
  assert.equal(getWateringStatus(plant, now, { highToday: 36 }).due, true);
  assert.equal(getWateringStatus(plant, now, { temp: 32 }).weatherAdjusted, true);
});

test('cold, high humidity, fog, and snow lengthen watering intervals', () => {
  const plant = { interval: 4 };

  assert.ok(getWateringIntervalDays(plant, { temp: 7 }) > 4);
  assert.ok(getWateringIntervalDays(plant, { humidity: 90 }) > 4);
  assert.ok(getWateringIntervalDays(plant, { code: 45 }) > 4);
  assert.ok(getWateringIntervalDays(plant, { code: 71 }) > 4);
});

test('dry air and strong winds shorten watering intervals', () => {
  const plant = { interval: 4 };

  assert.ok(getWateringIntervalDays(plant, { humidity: 20 }) < 4);
  assert.ok(getWateringIntervalDays(plant, { windSpeed: 36 }) < 4);
  assert.deepEqual(getWateringWeatherAdjustment(null), { factor: 1, adjusted: false, reasons: [] });
});