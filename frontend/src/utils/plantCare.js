const DAY_MS = 24 * 60 * 60 * 1000;

function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

export function getWateringIntervalDays(plant) {
  const directInterval = positiveNumber(plant?.interval);
  if (directInterval) return directInterval;

  const wateringText = typeof plant?.watering === 'string' ? plant.watering : '';
  const match = wateringText.match(/(?:every|each)\s+(\d+(?:\.\d+)?)\s+days?/i);
  return match ? positiveNumber(match[1]) : null;
}

export function getDaysSince(timestamp, now = Date.now()) {
  const eventTime = Number(timestamp);
  if (!Number.isFinite(eventTime) || eventTime <= 0) return null;
  return Math.max(0, (now - eventTime) / DAY_MS);
}

export function getWateringStatus(plant, now = Date.now()) {
  const intervalDays = getWateringIntervalDays(plant);
  const daysSinceWatered = getDaysSince(plant?.lastWatered ?? plant?.datePlanted, now);

  if (!intervalDays || daysSinceWatered === null) {
    return {
      intervalDays,
      daysSinceWatered,
      due: false,
      daysUntilDue: null,
      hasData: false,
      status: 'needs-watering-data'
    };
  }

  return {
    intervalDays,
    daysSinceWatered,
    due: daysSinceWatered >= intervalDays,
    daysUntilDue: Math.max(0, intervalDays - daysSinceWatered),
    hasData: true,
    status: 'ready'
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

export function calculateCareHealth(plant, now = Date.now()) {
  const storedHealthValue = Number(plant?.healthScore);
  const baseHealth = Number.isFinite(storedHealthValue)
    ? Math.min(100, Math.max(0, storedHealthValue))
    : (plant?.datePlanted || plant?.lastWatered || plant?.lastWeeded ? 100 : 0);

  if (!baseHealth && !plant?.healthScore && !plant?.statusFlags?.length && !plant?.lastWatered && !plant?.lastWeeded && !plant?.datePlanted) {
    return 0;
  }

  const watering = getWateringStatus(plant, now);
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
  if (flags.includes('thirsty')) health -= 12;

  return Math.round(Math.max(0, Math.min(100, health)));
}

export function calculatePlantHealth(plant, weather, now = Date.now()) {
  let health = calculateCareHealth(plant, now);

  if (weather) {
    const humidity = Number(weather.humidity);
    if (Number.isFinite(humidity)) {
      if (humidity > 85) health -= 4;
      if (humidity < 35) health -= 6;
    }

    if (weather.isDay === false) {
      health -= 4;
    }

    if (weather.rainProbToday >= 50) {
      health += 3;
    }
  }

  return Math.round(Math.max(0, Math.min(100, health)));
}

export function formatWateringStatus(status) {
  if (status.due) return 'Watering due';
  if (status.daysUntilDue === null) return 'Watering schedule unavailable';
  const days = Math.ceil(status.daysUntilDue);
  return `Water in ${days} day${days === 1 ? '' : 's'}`;
}
