export const LOCAL_HERB_LIBRARY = [
  {
    id: 'aloe-vera',
    name: 'Aloe Vera',
    scientificName: 'Aloe barbadensis miller',
    type: 'succulent',
    summary: 'A soothing succulent commonly used for skin care, hydration, and digestive support.',
    uses: ['Skin soothing', 'Hydration', 'Digestive support'],
    growingConditions: {
      sunlight: 'Bright indirect light',
      watering: 'Water deeply but infrequently',
      soil: 'Well-draining sandy soil'
    }
  },
  {
    id: 'lemongrass',
    name: 'Lemongrass',
    scientificName: 'Cymbopogon citratus',
    type: 'herb',
    summary: 'A fragrant culinary and medicinal herb used for tea, relaxation, and digestion.',
    uses: ['Tea infusion', 'Digestion', 'Stress relief'],
    growingConditions: {
      sunlight: 'Full sun',
      watering: 'Keep soil consistently moist',
      soil: 'Loose fertile soil'
    }
  },
  {
    id: 'mint',
    name: 'Mint',
    scientificName: 'Mentha spp.',
    type: 'herb',
    summary: 'A fast-growing aromatic herb used for teas, flavoring, and cooling remedies.',
    uses: ['Tea', 'Flavoring', 'Cooling relief'],
    growingConditions: {
      sunlight: 'Partial sun',
      watering: 'Moderate moisture',
      soil: 'Rich moist soil'
    }
  },
  {
    id: 'basil',
    name: 'Basil',
    scientificName: 'Ocimum basilicum',
    type: 'herb',
    summary: 'An aromatic culinary herb with calming properties and strong seasonal growth.',
    uses: ['Cooking', 'Anti-inflammatory', 'Tea'],
    growingConditions: {
      sunlight: 'Warm bright light',
      watering: 'Keep lightly moist',
      soil: 'Rich loamy soil'
    }
  },
  {
    id: 'rosemary',
    name: 'Rosemary',
    scientificName: 'Salvia rosmarinus',
    type: 'herb',
    summary: 'A hardy aromatic herb prized for memory support, flavoring, and pollinator attraction.',
    uses: ['Cooking', 'Cognitive support', 'Aromatherapy'],
    growingConditions: {
      sunlight: 'Full sun',
      watering: 'Let soil dry slightly between waterings',
      soil: 'Sandy loam'
    }
  },
  {
    id: 'thyme',
    name: 'Thyme',
    scientificName: 'Thymus vulgaris',
    type: 'herb',
    summary: 'A compact plant often used in cooking and traditional wellness blends.',
    uses: ['Cooking', 'Respiratory support', 'Herbal infusion'],
    growingConditions: {
      sunlight: 'Full sun',
      watering: 'Low to moderate watering',
      soil: 'Well-drained soil'
    }
  },
  {
    id: 'coriander',
    name: 'Coriander',
    scientificName: 'Coriandrum sativum',
    type: 'herb',
    summary: 'A leafy herb with fresh flavor and traditional digestive uses.',
    uses: ['Culinary', 'Digestive support', 'Fresh garnish'],
    growingConditions: {
      sunlight: 'Partial sun',
      watering: 'Consistent moisture',
      soil: 'Moist fertile soil'
    }
  },
  {
    id: 'catnip',
    name: 'Catnip',
    scientificName: 'Nepeta cataria',
    type: 'herb',
    summary: 'A calming, aromatic herb used in herbal infusions and companion planting.',
    uses: ['Herbal tea', 'Companion planting', 'Calming blends'],
    growingConditions: {
      sunlight: 'Full sun to partial shade',
      watering: 'Moderate watering',
      soil: 'Well-drained fertile soil'
    }
  }
];

export const getOfflineHerbList = () => LOCAL_HERB_LIBRARY;

export const getOfflineHerbById = (id) =>
  LOCAL_HERB_LIBRARY.find((herb) => herb.id === id || herb.name.toLowerCase() === String(id).toLowerCase());

export const searchOfflineHerbs = (query = '') => {
  const value = String(query || '').trim().toLowerCase();
  if (!value) return LOCAL_HERB_LIBRARY;

  return LOCAL_HERB_LIBRARY.filter((herb) => {
    const haystack = [
      herb.name,
      herb.scientificName,
      herb.summary,
      herb.type,
      ...(herb.uses || [])
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(value);
  });
};
