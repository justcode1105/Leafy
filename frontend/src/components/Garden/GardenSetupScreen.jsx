import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { createDefaultGarden, getGardenName } from '../../utils/gardenDefaults';
import { searchOfflineHerbs } from '../../services/offlineData';

const HERB_API_URL = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://leafy-4.onrender.com' : '');

const toGardenHerb = (herb, index) => ({
  ...herb,
  id: herb.id || `offline-herb-${index}`,
  scientific_name: herb.scientific_name || herb.scientificName || '',
  growth_duration_days_min: herb.growth_duration_days_min || 60,
  growth_duration_days_max: herb.growth_duration_days_max || herb.maturityDays || 90,
  maturityDays: herb.maturityDays || herb.growth_duration_days_max || 90,
  watering: herb.watering || herb.growingConditions?.watering || 'Every 3 days',
  interval: herb.interval || 3,
});

export default function GardenSetupScreen({ gardenState, updateGarden, setCurrentScreen, setupMode = 'garden', language = 'en' }) {
  const plantOnly = setupMode === 'plant';
  const activeIndex = Number(gardenState?.activeGardenIndex ?? 0);
  const activeGarden = (gardenState?.gardens && gardenState.gardens[activeIndex]) || createDefaultGarden({
    plotType: 'ground',
    plants: []
  }, activeIndex);

  const [gardenName, setGardenName] = useState(activeGarden.name || getGardenName(activeIndex, activeGarden.plotType || 'ground'));
  const [plotType, setPlotType] = useState(activeGarden.plotType || 'ground');
  const [rows, setRows] = useState(Number(activeGarden.rows) || 3);
  const [cols, setCols] = useState(Number(activeGarden.cols) || 2);
  const [growingMethod, setGrowingMethod] = useState(activeGarden.growingMethod || 'chemical');
  const [fertilizerNote, setFertilizerNote] = useState(activeGarden.fertilizerNote || '');
  const [manureNote, setManureNote] = useState(activeGarden.manureNote || '');
  const [nutrientRenewalDays, setNutrientRenewalDays] = useState(activeGarden.nutrientRenewalDays || '');
  const [lastNutrientApplication, setLastNutrientApplication] = useState(activeGarden.lastNutrientApplication || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searchStatus, setSearchStatus] = useState('idle');
  const [durationPrompt, setDurationPrompt] = useState(null);
  const [durationMin, setDurationMin] = useState('');
  const [durationMax, setDurationMax] = useState('');

  useEffect(() => {
    const query = searchQuery.trim();
    if (!query) {
      setResults([]);
      setSearchStatus('idle');
      return undefined;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearchStatus('loading');
      try {
        const response = await fetch(`${HERB_API_URL}/api/herbs/search?q=${encodeURIComponent(query)}&limit=8`, {
          signal: controller.signal
        });
        if (!response.ok) throw new Error('Herb search failed');
        const payload = await response.json();
        const serverResults = payload.data || [];
        const offlineResults = searchOfflineHerbs(query).map(toGardenHerb);
        setResults(serverResults.length ? serverResults : offlineResults);
        setSearchStatus('ready');
      } catch (error) {
        if (error.name !== 'AbortError') {
          setResults(searchOfflineHerbs(query).map(toGardenHerb));
          setSearchStatus('ready');
        }
      }
    }, 450);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  const getNextOpenSlot = () => {
    const existing = new Set(
      (activeGarden.plants || []).map((plant) => `${Number(plant.row)}:${Number(plant.col)}`)
    );

    for (let row = 0; row < Number(rows || 1); row += 1) {
      for (let col = 0; col < Number(cols || 1); col += 1) {
        const key = `${row}:${col}`;
        if (!existing.has(key)) return { row, col };
      }
    }

    return null;
  };

  const savePlant = (herb) => {
    const nextSlot = getNextOpenSlot();
    if (!nextSlot) {
      alert(t('garden_full', language) || 'This garden is full. Increase rows or columns to add more plants.');
      return;
    }

    const nextGarden = {
      ...activeGarden,
      name: gardenName.trim() || getGardenName(activeIndex, plotType),
      plotType,
      rows: Number(rows) || 1,
      cols: Number(cols) || 1,
      growingMethod,
      fertilizerNote: fertilizerNote.trim(),
      manureNote: manureNote.trim(),
      nutrientRenewalDays: Number(nutrientRenewalDays) > 0 ? Number(nutrientRenewalDays) : '',
      lastNutrientApplication,
      plants: [
        ...(activeGarden.plants || []),
        {
          ...herb,
          row: nextSlot.row,
          col: nextSlot.col,
          datePlanted: new Date().getTime(),
          lastWatered: new Date().getTime(),
          wateringDaysCount: 0,
          lastWateringCountedDate: null,
          lastWeeded: new Date().getTime(),
          lastPhotoDate: null,
          photoKeys: [],
          healthScore: 100,
          statusFlags: []
        }
      ]
    };

    const nextGardens = [...(gardenState.gardens || [])];
    nextGardens[activeIndex] = nextGarden;

    updateGarden({
      ...gardenState,
      activeGardenIndex: activeIndex,
      gardens: nextGardens
    });
    setCurrentScreen('garden_dashboard');
  };

  const handlePlant = (herb) => {
    const hasDuration = Number(herb.growth_duration_days_min) > 0
      || Number(herb.growth_duration_days_max) > 0
      || Number(herb.maturityDays) > 0;

    if (!hasDuration) {
      setDurationPrompt(herb);
      setDurationMin('');
      setDurationMax('');
      return;
    }

    savePlant(herb);
  };

  const handleDurationSubmit = (event) => {
    event.preventDefault();
    const enteredMin = Number(durationMin);
    const enteredMax = Number(durationMax);
    const values = [enteredMin, enteredMax].filter((value) => Number.isFinite(value) && value > 0);
    if (values.length === 0) return;

    const minimum = Math.min(...values);
    const maximum = Math.max(...values);
    savePlant({
      ...durationPrompt,
      growth_duration_days_min: minimum,
      growth_duration_days_max: maximum,
      maturityDays: maximum
    });
    setDurationPrompt(null);
  };

  const handleCreateBlankGarden = () => {
    const nextGarden = createDefaultGarden({
      id: `garden-${Date.now()}`,
      name: gardenName.trim() || getGardenName(activeIndex, plotType),
      plotType,
      rows: Number(rows) || 1,
      cols: Number(cols) || 1,
      growingMethod,
      fertilizerNote: fertilizerNote.trim(),
      manureNote: manureNote.trim(),
      nutrientRenewalDays: Number(nutrientRenewalDays) > 0 ? Number(nutrientRenewalDays) : '',
      lastNutrientApplication,
      plants: []
    }, activeIndex);

    const nextGardens = [...(gardenState.gardens || [])];
    nextGardens[activeIndex] = nextGarden;

    updateGarden({
      ...gardenState,
      activeGardenIndex: activeIndex,
      gardens: nextGardens
    });
    setCurrentScreen('garden_dashboard');
  };

  return (
    <div style={{ width: '100%', boxSizing: 'border-box', padding: '20px', maxWidth: '560px', margin: '0 auto' }}>
      <button className="app-back-button"
        onClick={() => setCurrentScreen(plantOnly ? 'garden_dashboard' : 'main')} 
        style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #ddd', background: '#fff', cursor: 'pointer', marginBottom: '16px' }}
      >
        ← {t('back', language)}
      </button>
      <h2 style={{ fontSize: '1.5rem', marginBottom: '16px' }}>{plantOnly ? t('add_a_plant', language) : t('plan_your_garden', language)}</h2>

      {!plantOnly && (
        <>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontWeight: 600, marginBottom: '16px', width: '100%' }}>
            {t('garden_name', language)}
            <input 
              type="text" 
              value={gardenName} 
              onChange={(e) => setGardenName(e.target.value)} 
              style={{ width: '100%', boxSizing: 'border-box', padding: '10px', border: '1px solid #ddd', borderRadius: '8px', fontSize: '1rem' }} 
            />
          </label>

          <div style={{ display: 'flex', gap: '10px', marginBottom: '20px', flexWrap: 'wrap' }}>
            {['ground', 'wall'].map(type => (
              <button
                key={type}
                onClick={() => setPlotType(type)}
                style={{ flex: '1 1 120px', padding: '12px', background: plotType === type ? '#4CAF50' : '#eee', color: plotType === type ? 'white' : 'black', borderRadius: '8px', border: 'none', fontWeight: 700, cursor: 'pointer' }}
              >
                {type === 'ground' ? t('ground_bed', language) : t('wall_planter', language)}
              </button>
            ))}
          </div>
          <p style={{ marginTop: '-10px', marginBottom: '20px', color: '#475569', fontSize: '0.9rem', lineHeight: 1.5 }}>
            {plotType === 'ground'
              ? 'Ground Bed uses a flat layout for plants arranged across soil. Choose it when you have horizontal floor or garden space.'
              : 'Wall Planter uses a stacked vertical layout for plants arranged upward. Choose it when you want to grow against a wall or in a narrow space.'}
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '12px', marginBottom: '20px', width: '100%' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontWeight: 600 }}>
              {t('rows', language)}
              <input type="number" min="1" max="12" value={rows} onChange={(e) => setRows(Math.max(1, Math.min(12, Number(e.target.value) || 1)))} style={{ width: '100%', boxSizing: 'border-box', padding: '10px', border: '1px solid #ddd', borderRadius: '8px', fontSize: '1rem' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontWeight: 600 }}>
              {t('columns', language)}
              <input type="number" min="1" max="12" value={cols} onChange={(e) => setCols(Math.max(1, Math.min(12, Number(e.target.value) || 1)))} style={{ width: '100%', boxSizing: 'border-box', padding: '10px', border: '1px solid #ddd', borderRadius: '8px', fontSize: '1rem' }} />
            </label>
          </div>

          <fieldset style={{ border: '1px solid #d9ded3', borderRadius: '8px', padding: '14px', margin: '0 0 20px', width: '100%', boxSizing: 'border-box' }}>
            <legend style={{ padding: '0 6px', fontWeight: 700 }}>{t('growing_method', language)}</legend>
            <div style={{ display: 'grid', gap: '10px' }}>
              <label style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontWeight: 600 }}>
                <input type="radio" name="growing-method" value="chemical" checked={growingMethod === 'chemical'} onChange={() => setGrowingMethod('chemical')} />
                <span><strong>{t('chemical_growing', language)}</strong><small style={{ display: 'block', color: '#64748b', fontWeight: 400 }}>{t('chemical_growing_description', language)}</small></span>
              </label>
              <label style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontWeight: 600 }}>
                <input type="radio" name="growing-method" value="manure" checked={growingMethod === 'manure'} onChange={() => setGrowingMethod('manure')} />
                <span><strong>{t('traditional_manure', language)}</strong><small style={{ display: 'block', color: '#64748b', fontWeight: 400 }}>{t('traditional_manure_description', language)}</small></span>
              </label>
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '14px', fontWeight: 600 }}>
              {t('fertilizer_note', language)}
              <input type="text" value={fertilizerNote} onChange={(event) => setFertilizerNote(event.target.value)} placeholder={t('fertilizer_note_placeholder', language)} style={{ width: '100%', boxSizing: 'border-box', padding: '10px', border: '1px solid #ddd', borderRadius: '8px', fontSize: '1rem' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '12px', fontWeight: 600 }}>
              {t('manure_note', language)}
              <input type="text" value={manureNote} onChange={(event) => setManureNote(event.target.value)} placeholder={t('manure_note_placeholder', language)} style={{ width: '100%', boxSizing: 'border-box', padding: '10px', border: '1px solid #ddd', borderRadius: '8px', fontSize: '1rem' }} />
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '12px', marginTop: '12px' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontWeight: 600 }}>
                {t('renewal_frequency', language)}
                <input type="number" min="1" step="1" value={nutrientRenewalDays} onChange={(event) => setNutrientRenewalDays(event.target.value)} placeholder={t('renewal_frequency_placeholder', language)} style={{ width: '100%', boxSizing: 'border-box', padding: '10px', border: '1px solid #ddd', borderRadius: '8px', fontSize: '1rem' }} />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontWeight: 600 }}>
                {t('last_application_date', language)}
                <input type="date" value={lastNutrientApplication} onChange={(event) => setLastNutrientApplication(event.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '10px', border: '1px solid #ddd', borderRadius: '8px', fontSize: '1rem' }} />
              </label>
            </div>
          </fieldset>

          <div style={{ marginBottom: '20px' }}>
            <button onClick={handleCreateBlankGarden} style={{ width: '100%', padding: '12px', background: '#2e7d32', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer', fontSize: '1rem' }}>
              {t('create_blank_garden', language)}
            </button>
          </div>
        </>
      )}

      <form onSubmit={(e) => e.preventDefault()} style={{ display: 'flex', gap: '10px', marginBottom: '20px', flexWrap: 'wrap' }}>
        <input 
          type="text" 
          value={searchQuery} 
          onChange={e => setSearchQuery(e.target.value)} 
          placeholder={t('search_herb', language)} 
          style={{ flex: '1 1 200px', boxSizing: 'border-box', padding: '10px', border: '1px solid #ddd', borderRadius: '8px', fontSize: '1rem' }} 
        />
        <span aria-live="polite" style={{ alignSelf: 'center', minWidth: '64px', color: '#64748b', fontSize: '0.8rem' }}>
          {searchStatus === 'loading' ? t('searching', language) : ''}
        </span>
      </form>

      {searchStatus === 'error' ? (
        <div style={{ background: '#fff7ed', color: '#9a5b00', border: '1px solid #fed7aa', padding: '12px', borderRadius: '8px', marginBottom: '14px', boxSizing: 'border-box' }}>
          {t('herb_search_failed', language)}
        </div>
      ) : null}

      {searchStatus === 'ready' && results.length === 0 && searchQuery ? (
        <div style={{ background: '#fff7ed', color: '#9a5b00', border: '1px solid #fed7aa', padding: '12px', borderRadius: '8px', marginBottom: '14px', boxSizing: 'border-box' }}>
          {t('no_matching_herbs', language)}
        </div>
      ) : null}

      {results.map(herb => (
        <div key={herb.id} style={{ display: 'flex', gap: '14px', justifyContent: 'space-between', alignItems: 'center', padding: '12px', background: '#f9f9f9', marginBottom: '10px', borderRadius: '10px', border: '1px solid #e5e7eb', flexWrap: 'wrap', boxSizing: 'border-box' }}>
          <div style={{ display: 'flex', gap: '12px', alignItems: 'center', minWidth: 0, flex: '1 1 200px' }}>
            <div style={{ minWidth: 0 }}>
              <strong style={{ fontSize: '1rem' }}>{herb.name}</strong><br />
              <small style={{ color: '#555' }}>{herb.scientific_name}</small>
              {herb.source === 'iNaturalist plant taxonomy' && herb.source_url ? (
                <small style={{ display: 'block', marginTop: '3px' }}>
                  Taxonomy from <a href={herb.source_url} target="_blank" rel="noreferrer">iNaturalist</a>; verify cultivation and safety locally.
                </small>
              ) : null}
              <div style={{ marginTop: '6px', color: '#475569', fontSize: '0.8rem' }}>
                <div>Fully grown: {herb.growth_duration_days_min && herb.growth_duration_days_max
                  ? `${herb.growth_duration_days_min}-${herb.growth_duration_days_max} days`
                  : 'Duration not available'}</div>
                <div>Water: {herb.watering || (herb.interval ? `Every ${herb.interval} days` : 'Watering schedule unavailable')}</div>
              </div>
            </div>
          </div>
          <button 
            onClick={() => handlePlant(herb)} 
            style={{ background: '#4CAF50', color: 'white', border: 'none', padding: '8px 14px', borderRadius: '8px', fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
          >
            Plant
          </button>
        </div>
      ))}

      {durationPrompt && (
        <form onSubmit={handleDurationSubmit} style={{ marginTop: '20px', padding: '16px', border: '1px solid #d9ded3', borderRadius: '8px', background: '#f8faf6' }}>
          <h3 style={{ marginTop: 0 }}>Add growth duration</h3>
          <p>{durationPrompt.name} has no growth duration in the herb data. Enter the expected growing time in days.</p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <label>
              Minimum days
              <input type="number" min="1" value={durationMin} onChange={(event) => setDurationMin(event.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '8px', marginTop: '4px' }} />
            </label>
            <label>
              Maximum days
              <input type="number" min="1" value={durationMax} onChange={(event) => setDurationMax(event.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '8px', marginTop: '4px' }} />
            </label>
          </div>
          <button type="submit" style={{ marginTop: '12px', padding: '10px 14px', background: '#2e7d32', color: '#fff', border: 0, borderRadius: '6px', cursor: 'pointer' }}>Save duration and plant</button>
          <button type="button" onClick={() => setDurationPrompt(null)} style={{ marginTop: '12px', marginLeft: '8px', padding: '10px 14px', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '6px', cursor: 'pointer' }}>Cancel</button>
        </form>
      )}
    </div>
  );
}
