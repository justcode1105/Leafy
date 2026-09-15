export const DEFAULT_GARDEN_CONFIG = {
  ground: { rows: 5, cols: 4 },
  wall: { rows: 4, cols: 2 }
};

export function getGardenName(index = 0, plotType = 'ground') {
  const namesByType = {
    ground: ['Home Plot', 'Raised Beds', 'Market Plot', 'Backyard Rows', 'Family Garden'],
    wall: ['Herb Wall', 'Vertical Planter', 'Container Wall', 'Kitchen Wall', 'Shade Wall']
  };

  const pool = namesByType[plotType] || namesByType.ground;
  return pool[index % pool.length] || `${plotType === 'wall' ? 'Vertical' : 'Home'} Plot`;
}

export function createDefaultGarden(overrides = {}, index = 0) {
  const plotType = overrides.plotType || 'ground';
  const config = DEFAULT_GARDEN_CONFIG[plotType] || DEFAULT_GARDEN_CONFIG.ground;

  return {
    id: overrides.id || `garden-${index + 1}`,
    name: overrides.name || getGardenName(index, plotType),
    plotType,
    rows: Number(overrides.rows) || config.rows,
    cols: Number(overrides.cols) || config.cols,
    growingMethod: overrides.growingMethod || 'chemical',
    fertilizerNote: overrides.fertilizerNote || '',
    manureNote: overrides.manureNote || '',
    nutrientRenewalDays: Number(overrides.nutrientRenewalDays) > 0 ? Number(overrides.nutrientRenewalDays) : '',
    lastNutrientApplication: overrides.lastNutrientApplication || '',
    plants: Array.isArray(overrides.plants) ? overrides.plants : []
  };
}

export function createDefaultGardenState() {
  return {
    activeGardenIndex: 0,
    gardens: [createDefaultGarden({}, 0)]
  };
}
