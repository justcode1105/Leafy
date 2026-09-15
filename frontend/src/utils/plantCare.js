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
  const daysSinceWatered = getDaysSince(plant?.lastWatered, now);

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

export function calculatePlantHealth(plant, weather, now = Date.now()) {
  const storedHealthValue = Number(plant?.healthScore);
  const baseHealth = Number.isFinite(storedHealthValue)
    ? Math.min(100, Math.max(0, storedHealthValue))
    : 0;

  if (!baseHealth && !plant?.healthScore && !plant?.statusFlags?.length && !plant?.lastWatered && !plant?.datePlanted) {
    return 0;
  }

  const watering = getWateringStatus(plant, now);
  const flags = Array.isArray(plant?.statusFlags) ? plant.statusFlags : [];
  const growth = Number(plant?.growthScore ?? plant?.progress ?? 0);
  let health = baseHealth;

  if (watering.hasData && watering.daysSinceWatered !== null) {
    if (watering.daysSinceWatered > watering.intervalDays) {
      const overdueRatio = Math.min(1, (watering.daysSinceWatered - watering.intervalDays) / watering.intervalDays);
      health -= overdueRatio * 30;
    } else if (watering.daysSinceWatered >= watering.intervalDays * 0.75) {
      health -= 8;
    }
  }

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

  if (Number.isFinite(growth) && growth > 70) {
    health += 6;
  }

  if (flags.includes('disease') || flags.includes('rot')) health -= 25;
  if (flags.includes('thirsty')) health -= 12;

  return Math.round(Math.max(0, Math.min(100, health)));
}

export function formatWateringStatus(status) {
  if (status.due) return 'Watering due';
  if (status.daysUntilDue === null) return 'Watering schedule unavailable';
  const days = Math.ceil(status.daysUntilDue);
  return `Water in ${days} day${days === 1 ? '' : 's'}`;
}
