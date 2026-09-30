const DAY_MS = 24 * 60 * 60 * 1000;
const RAIN_WEATHER_CODES = new Set([
  51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99
]);
const COLD_WEATHER_CODES = new Set([56, 57, 66, 67, 71, 73, 75, 77, 85, 86]);

function finiteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

// Rain that has actually been observed: precipitation falling now, or a
// current-condition code that is itself rain. This is deliberately separate
// from a *forecast* chance of rain, which is not evidence the plant was
// watered.
const RAIN_CONDITION_CODES = RAIN_WEATHER_CODES;

// A forecast is not an observation. Only a high-confidence forecast may be
// used to defer a watering task, never to record one as completed.
const RAIN_SKIP_FORECAST_THRESHOLD = 80;

// Smallest observed accumulation (mm) that counts as watering a plant.
// Open-Meteo commonly reports light rain as a fraction of a millimetre (e.g.
// 0.2), so this must stay well below 1mm or genuine rain would be discarded.
const RAIN_HYDRATION_MM = 0.1;

export function isRainObserved(weather) {
  if (!weather) return false;
  const precipitation = Number(weather.precipitation);
  const code = Number(weather.code);

  if (Number.isFinite(precipitation) && precipitation >= RAIN_HYDRATION_MM) return true;
  // A rain code describes conditions right now, so it counts as observed even
  // when the provider does not report an accumulation figure.
  if (Number.isFinite(code) && RAIN_CONDITION_CODES.has(code)) return true;
  return false;
}

export function isRainForecastLikely(weather) {
  const rainProbability = Number(weather?.rainProbToday);
  return Number.isFinite(rainProbability) && rainProbability >= RAIN_SKIP_FORECAST_THRESHOLD;
}

/**
 * True when a watering task can reasonably be skipped because rain will
 * probably water the plant for us.
 *
 * Observed rain always qualifies. A forecast only qualifies at a high
 * confidence, and never marks the plant as watered -- it only suppresses the
 * task, so the counter is not inflated by rain that never fell.
 */
export function isRainLikely(weather) {
  return isRainObserved(weather) || isRainForecastLikely(weather);
}

function getLocalDateKey(timestamp) {
  const date = new Date(timestamp);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

export function recordWatering(plant, now = Date.now()) {
  const today = getLocalDateKey(now);
  const previousCount = Number(plant.wateringDaysCount);
  const wateringDaysCount = Number.isFinite(previousCount) ? Math.max(0, previousCount) : 0;

  return {
    ...plant,
    lastWatered: now,
    wateringDaysCount: wateringDaysCount + (plant.lastWateringCountedDate === today ? 0 : 1),
    lastWateringCountedDate: today,
    statusFlags: (plant.statusFlags || []).filter((flag) => flag !== 'thirsty')
  };
}

/**
 * Credit observed rainfall as a watering day.
 *
 * Only call this once rain has actually been observed. Counting a forecast
 * here would inflate the watered-days counter for rain that never fell, and
 * would push `lastWatered` forward so a genuinely dry plant stops reading as
 * due.
 */
export function recordRainfall(plant, now = Date.now()) {
  const today = getLocalDateKey(now);
  const previousRainDays = Number(plant.rainDaysCount);
  const rainDaysCount = Number.isFinite(previousRainDays) ? Math.max(0, previousRainDays) : 0;

  return {
    ...plant,
    lastRainedAt: now,
    // Rain and hand-watering are tracked separately, but both mean the plant
    // received water, so both reset the schedule and the thirst flag.
    lastWatered: now,
    rainDaysCount: rainDaysCount + (plant.lastRainCountedDate === today ? 0 : 1),
    lastRainCountedDate: today,
    wateringDaysCount: Number(plant.wateringDaysCount) || 0,
    lastWateringCountedDate: plant.lastWateringCountedDate,
    statusFlags: (plant.statusFlags || []).filter((flag) => flag !== 'thirsty')
  };
}

/**
 * Apply observed rainfall to a list of plants.
 *
 * Guarded by `lastRainCountedDate`, so repeated weather refreshes on the same
 * day credit exactly one day. `now` is passed explicitly to keep this pure and
 * testable.
 */
export function applyRainfallToPlants(plants, now = Date.now(), { observed = true } = {}) {
  if (!observed) return plants;
  return plants.map((plant) => recordRainfall(plant, now));
}

export function getWateringIntervalDays(plant, weather = null) {
  const directInterval = positiveNumber(plant?.interval);
  const wateringText = typeof plant?.watering === 'string' ? plant.watering : '';
  const match = wateringText.match(/(?:every|each)\s+(\d+(?:\.\d+)?)\s+days?/i);
  const baseIntervalDays = directInterval || (match ? positiveNumber(match[1]) : null);
  if (!baseIntervalDays) return null;

  return baseIntervalDays * getWateringWeatherAdjustment(weather).factor;
}

export function getWateringWeatherAdjustment(weather) {
  if (!weather) return { factor: 1, adjusted: false, reasons: [] };

  const code = finiteNumber(weather.code);
  const currentTemperature = finiteNumber(weather.temp);
  const highTemperature = finiteNumber(weather.highToday);
  const lowTemperature = finiteNumber(weather.lowToday);
  const temperatures = [currentTemperature, highTemperature].filter((value) => value !== null);
  const hottestTemperature = temperatures.length ? Math.max(...temperatures) : null;
  const coldTemperatures = [currentTemperature, lowTemperature].filter((value) => value !== null);
  const coldestTemperature = coldTemperatures.length ? Math.min(...coldTemperatures) : null;
  const humidity = finiteNumber(weather.humidity);
  const windSpeed = finiteNumber(weather.windSpeed);
  let factor = 1;
  const reasons = [];

  if (hottestTemperature !== null && hottestTemperature >= 35) {
    factor *= 0.65;
    reasons.push('extreme heat');
  } else if (hottestTemperature !== null && hottestTemperature >= 30) {
    factor *= 0.8;
    reasons.push('hot weather');
  } else if (hottestTemperature !== null && hottestTemperature >= 25) {
    factor *= 0.9;
    reasons.push('warm weather');
  }

  if (coldestTemperature !== null && coldestTemperature < 5) {
    factor *= 1.35;
    reasons.push('very cold weather');
  } else if (coldestTemperature !== null && coldestTemperature < 10) {
    factor *= 1.25;
    reasons.push('cold weather');
  } else if (coldestTemperature !== null && coldestTemperature < 15) {
    factor *= 1.1;
    reasons.push('cool weather');
  }

  if (humidity !== null && humidity >= 85) {
    factor *= 1.2;
    reasons.push('very high humidity');
  } else if (humidity !== null && humidity >= 70) {
    factor *= 1.1;
    reasons.push('high humidity');
  } else if (humidity !== null && humidity < 25) {
    factor *= 0.8;
    reasons.push('very dry air');
  } else if (humidity !== null && humidity < 35) {
    factor *= 0.9;
    reasons.push('low humidity');
  }

  if (windSpeed !== null && windSpeed >= 35) {
    factor *= 0.8;
    reasons.push('strong wind');
  } else if (windSpeed !== null && windSpeed >= 20) {
    factor *= 0.9;
    reasons.push('windy weather');
  }

  if (code !== null && COLD_WEATHER_CODES.has(code)) {
    factor *= 1.2;
    reasons.push('frost or snow conditions');
  } else if (code === 45 || code === 48) {
    factor *= 1.1;
    reasons.push('foggy weather');
  } else if (code === 3) {
    factor *= 1.1;
    reasons.push('overcast skies');
  } else if (code === 2) {
    factor *= 1.05;
    reasons.push('partly cloudy skies');
  } else if (code === 0 && hottestTemperature !== null && hottestTemperature >= 25) {
    factor *= 1.05;
    reasons.push('sunny skies');
  }

  const boundedFactor = Math.min(1.75, Math.max(0.5, factor));
  return {
    factor: boundedFactor,
    adjusted: boundedFactor !== 1,
    reasons
  };
}

export function getDaysSince(timestamp, now = Date.now()) {
  const eventTime = Number(timestamp);
  if (!Number.isFinite(eventTime) || eventTime <= 0) return null;
  return Math.max(0, (now - eventTime) / DAY_MS);
}

export function getWateringStatus(plant, now = Date.now(), weather = null) {
  const baseIntervalDays = getWateringIntervalDays(plant);
  const weatherAdjustment = getWateringWeatherAdjustment(weather);
  const intervalDays = baseIntervalDays ? baseIntervalDays * weatherAdjustment.factor : null;
  // The newest of the two: rain also counts as water.
  const lastWatered = Math.max(
    Number(plant?.lastWatered) || 0,
    Number(plant?.lastRainedAt) || 0,
  ) || null;
  const daysSinceWatered = getDaysSince(lastWatered ?? plant?.datePlanted, now);
  const rainExpected = isRainLikely(weather);
  // True when the plant received rain within the last day. Lets callers ignore
  // a stale 'thirsty' flag even before that flag has been cleared in storage.
  const lastRainedRecently = lastWatered !== null
    && Number(plant?.lastRainedAt) === lastWatered
    && (now - lastWatered) <= DAY_MS;

  if (!intervalDays || daysSinceWatered === null) {
    return {
      intervalDays,
      baseIntervalDays,
      weatherAdjusted: weatherAdjustment.adjusted,
      weatherAdjustmentReasons: weatherAdjustment.reasons,
      daysSinceWatered,
      rainExpected,
      rainObserved: isRainObserved(weather),
      lastRainedRecently,
      due: false,
      suppressedByRain: false,
      daysUntilDue: null,
      hasData: false,
      status: 'needs-watering-data'
    };
  }

  const due = daysSinceWatered >= intervalDays;
  // A plant that is due but will be rained on is not an outstanding task.
  const suppressedByRain = due && rainExpected;
  const daysUntilDue = Math.max(0, intervalDays - daysSinceWatered);

  return {
    intervalDays,
    baseIntervalDays,
    weatherAdjusted: weatherAdjustment.adjusted,
    weatherAdjustmentReasons: weatherAdjustment.reasons,
    daysSinceWatered,
    rainExpected,
    rainObserved: isRainObserved(weather),
    lastRainedRecently,
    due: due && !suppressedByRain,
    suppressedByRain,
    daysUntilDue: suppressedByRain ? null : daysUntilDue,
    hasData: true,
    status: suppressedByRain ? 'rain-expected' : 'ready'
  };
}

export function getWeedingStatus(plant, now = Date.now()) {
  const intervalDays = positiveNumber(plant?.weedingIntervalDays ?? plant?.weedIntervalDays) || 7;
  const daysSinceWeeded = getDaysSince(plant?.lastWeeded ?? plant?.datePlanted, now);

  if (daysSinceWeeded === null) {
    return { intervalDays, daysSinceWeeded, due: false, daysUntilDue: null, hasData: false };
  }

  return {
    intervalDays,
    daysSinceWeeded,
    due: daysSinceWeeded >= intervalDays,
    daysUntilDue: Math.max(0, intervalDays - daysSinceWeeded),
    hasData: true
  };
}

export function getSnapshotStatus(plant, now = Date.now()) {
  const intervalDays = positiveNumber(plant?.progressSnapshotIntervalDays);
  const daysSinceSnapshot = getDaysSince(plant?.lastPhotoDate, now);

  if (!intervalDays || daysSinceSnapshot === null) {
    return { intervalDays, daysSinceSnapshot, due: false, daysUntilDue: null };
  }

  return {
    intervalDays,
    daysSinceSnapshot,
    due: daysSinceSnapshot >= intervalDays,
    daysUntilDue: Math.max(0, intervalDays - daysSinceSnapshot)
  };
}

export function calculateCareHealth(plant, now = Date.now(), weather = null) {
  const storedHealthValue = Number(plant?.healthScore);
  const baseHealth = Number.isFinite(storedHealthValue)
    ? Math.min(100, Math.max(0, storedHealthValue))
    : (plant?.datePlanted || plant?.lastWatered || plant?.lastWeeded ? 100 : 0);

  if (!baseHealth && !plant?.healthScore && !plant?.statusFlags?.length && !plant?.lastWatered && !plant?.lastWeeded && !plant?.datePlanted) {
    return 0;
  }

  const watering = getWateringStatus(plant, now, weather);
  const weeding = getWeedingStatus(plant, now);
  const flags = Array.isArray(plant?.statusFlags) ? plant.statusFlags : [];
  let health = baseHealth;

  if (watering.hasData && watering.due) {
    const overdueIntervals = watering.daysSinceWatered / watering.intervalDays - 0.75;
    health -= overdueIntervals * 16;
  }

  if (weeding.hasData && weeding.due) {
    const overdueIntervals = weeding.daysSinceWeeded / weeding.intervalDays - 0.75;
    health -= overdueIntervals * 9;
  }

  if (flags.includes('disease')) health -= 25;
  if (flags.includes('rot')) health -= 40;
  // A 'thirsty' flag is cleared by recordWatering/recordRainfall, but only once
  // the garden screen is opened to apply that change. If the plant is not
  // actually short of water -- it was just rained on -- ignore the stale flag so
  // a rainy day cannot keep penalising a hydrated plant.
  const actuallyThirsty = flags.includes('thirsty')
    && !(watering.rainObserved || watering.lastRainedRecently);
  if (actuallyThirsty) health -= 12;

  return Math.round(Math.max(0, Math.min(100, health)));
}

export function calculatePlantHealth(plant, weather, now = Date.now()) {
  let health = calculateCareHealth(plant, now, weather);

  if (weather) {
    const humidity = Number(weather.humidity);
    // Observed rain, not a forecast: a forecast must not raise health, because
    // nothing has actually reached the plant yet.
    const raining = isRainObserved(weather);
    const rainLikely = isRainLikely(weather);

    if (Number.isFinite(humidity)) {
      // Damp, stagnant air is stressful, but during rain that dampness *is* the
      // rain. Charging the plant for it would score a rainy day below a clear
      // one, which is backwards.
      if (!raining && humidity > 85) health -= 4;
      // Dry air stresses a plant even alongside rain (e.g. a drying wind).
      if (humidity < 35) health -= 6;
    }

    if (weather.isDay === false) {
      health -= 4;
    }

    // Rain genuinely improves plant condition, so it must be the strongest
    // positive modifier rather than something a mere forecast can unlock.
    if (raining) {
      health += 5;
    } else if (rainLikely) {
      health += 2;
    }
  }

  return Math.round(Math.max(0, Math.min(100, health)));
}

export function formatWateringStatus(status) {
  if (status.suppressedByRain) {
    return status.rainObserved
      ? 'Watering not needed — it is raining'
      : 'Watering can probably wait for rain';
  }
  const weatherNote = status.weatherAdjusted
    ? ` (adjusted: ${(status.weatherAdjustmentReasons || []).join(', ') || 'weather conditions'})`
    : '';
  if (status.due) return `Watering due${weatherNote}`;
  if (status.daysUntilDue === null) return 'Watering schedule unavailable';
  const days = Math.ceil(status.daysUntilDue);
  return `Water in ${days} day${days === 1 ? '' : 's'}${weatherNote}`;
}
