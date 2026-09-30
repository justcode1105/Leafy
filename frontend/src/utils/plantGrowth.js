import { calculateCareHealth, getWateringStatus, getWeedingStatus } from './plantCare.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

export function getGrowthDuration(plant) {
  const maturityDays = positiveNumber(plant?.maturityDays);
  const minimumDays = positiveNumber(plant?.growth_duration_days_min) || maturityDays;
  const maximumDays = positiveNumber(plant?.growth_duration_days_max) || maturityDays;

  if (!minimumDays && !maximumDays) return null;

  return {
    minimumDays: Math.min(minimumDays || maximumDays, maximumDays || minimumDays),
    maximumDays: Math.max(minimumDays || maximumDays, maximumDays || minimumDays)
  };
}

export function calculatePlantGrowth(plant, now = Date.now()) {
  const duration = getGrowthDuration(plant);
  const plantedAt = Number(plant?.datePlanted);
  const hasPlantingDate = Number.isFinite(plantedAt) && plantedAt > 0;

  if (!duration || !hasPlantingDate) {
    return {
      progress: 0,
      ageDays: 0,
      daysRemainingMinimum: null,
      daysRemainingMaximum: null,
      ready: false,
      duration,
      hasData: false,
      status: 'needs-planting-data'
    };
  }

  const ageDays = Math.max(0, (now - plantedAt) / DAY_MS);
  const health = calculateCareHealth(plant, now);
  const biologicalProgress = Math.min(100, (ageDays / duration.maximumDays) * 100);
  const watering = getWateringStatus(plant, now);
  const weeding = getWeedingStatus(plant, now);
  const overdueWaterDays = watering.hasData && watering.daysSinceWatered !== null
    ? Math.max(0, watering.daysSinceWatered - watering.intervalDays)
    : 0;
  const overdueWeedingDays = weeding.hasData && weeding.daysSinceWeeded !== null
    ? Math.max(0, weeding.daysSinceWeeded - weeding.intervalDays)
    : 0;
  const setback = ((overdueWaterDays * 50) + (overdueWeedingDays * 100)) / duration.maximumDays;
  const progress = Math.max(0, Math.min(100, biologicalProgress * (health / 100) - setback));
  const daysRemainingMinimum = duration.minimumDays ? Math.max(0, duration.minimumDays - ageDays) : null;
  const daysRemainingMaximum = Math.max(0, duration.maximumDays - ageDays);
  const ready = ageDays >= duration.maximumDays;

  return {
    progress: ready ? 100 : progress,
    ageDays,
    daysRemainingMinimum,
    daysRemainingMaximum,
    ready,
    duration,
    hasData: true,
    status: 'ready'
  };
}

export function formatGrowthTimeLeft(growth) {
  if (!growth.duration) return 'Growth duration unavailable';
  if (growth.ready) return 'Ready to harvest';

  const minimum = Math.ceil(growth.daysRemainingMinimum);
  const maximum = Math.ceil(growth.daysRemainingMaximum);
  if (minimum === maximum) return `${maximum} day${maximum === 1 ? '' : 's'} left`;
  return `${minimum}-${maximum} days left`;
}