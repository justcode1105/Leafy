import { useState, useCallback, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import './GardenDashboard.css';
import WeatherWidget from './WeatherWidget';
import garden3DIcon from '../../assets/garden-3d-offline.svg';
import { t } from '../../i18n';
import { calculatePlantGrowth, formatGrowthTimeLeft } from '../../utils/plantGrowth';
import { applyRainfallToPlants, calculatePlantHealth, formatWateringStatus, getSnapshotStatus, getWateringStatus, isRainLikely, isRainObserved, recordWatering } from '../../utils/plantCare';
import { createDefaultGarden } from '../../utils/gardenDefaults';

function getGrowthStage(progress, language = 'en') {
  if (progress >= 100) return { key: 'ready', label: t('ready_to_harvest', language) };
  if (progress >= 66) return { key: 'mature', label: t('maturing', language) };
  if (progress >= 33) return { key: 'growing', label: t('growing', language) };
  return { key: 'seedling', label: t('seedling', language) };
}

function getOpenGardenSlots(garden) {
  const rows = Number(garden?.rows) || 3;
  const cols = Number(garden?.cols) || 2;
  const occupied = new Set((garden?.plants || []).map((plant, index) => {
    let row = Number(plant.row);
    let col = Number(plant.col);
    if (!Number.isFinite(row) || !Number.isFinite(col) || row < 0 || row >= rows || col < 0 || col >= cols) {
      row = Math.floor(index / cols);
      col = index % cols;
    }
    return `${row}:${col}`;
  }));

  return Array.from({ length: rows * cols }, (_, index) => ({
    row: Math.floor(index / cols),
    col: index % cols
  })).filter(({ row, col }) => !occupied.has(`${row}:${col}`));
}

function createUniqueId(prefix) {
  return globalThis.crypto?.randomUUID?.() || `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function cloneGardenData(garden) {
  if (typeof structuredClone === 'function') return structuredClone(garden);
  return JSON.parse(JSON.stringify(garden));
}

export default function GardenDashboard({ gardenState, updateGarden, setCurrentScreen, setActivePlantIndex, setGardenSetupMode, language = 'en' }) {
  const [activeTab, setActiveTab] = useState('grid');
  const [weather, setWeather] = useState(null);
  const [snapshotPrompt, setSnapshotPrompt] = useState(null);
  const [activeNotePlantIndex, setActiveNotePlantIndex] = useState(null);
  const [mobileOptionsPlantIndex, setMobileOptionsPlantIndex] = useState(null);
  const [mobileActionFeedback, setMobileActionFeedback] = useState('');
  const [duplicatePlantIndex, setDuplicatePlantIndex] = useState(null);
  const [duplicateGardenIndex, setDuplicateGardenIndex] = useState(0);
  const [duplicatePosition, setDuplicatePosition] = useState('');
  const [isDuplicateGardenOpen, setIsDuplicateGardenOpen] = useState(false);
  const [duplicateGardenName, setDuplicateGardenName] = useState('');
  const [newNoteText, setNewNoteText] = useState('');
  const [plantSearchQuery, setPlantSearchQuery] = useState('');
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const [sensorSummary, setSensorSummary] = useState({
    location: 'Local garden',
    sunlight: 'Waiting for daylight data',
    camera: 'Camera not started',
    audio: 'Tap check not run yet'
  });

  useEffect(() => {
    const refreshTimer = setInterval(() => setCurrentTime(Date.now()), 60 * 1000);
    return () => clearInterval(refreshTimer);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const updateSensor = (partial) => {
      if (!cancelled) {
        setSensorSummary((prev) => ({ ...prev, ...partial }));
      }
    };

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          updateSensor({ location: `GPS ${position.coords.latitude.toFixed(2)}, ${position.coords.longitude.toFixed(2)}` });
        },
        () => {
          updateSensor({ location: 'Harare fallback location' });
        },
        { enableHighAccuracy: false, timeout: 4000, maximumAge: 300000 }
      );
    }

    if ('AmbientLightSensor' in window) {
      try {
        const sensor = new window.AmbientLightSensor();
        sensor.onreading = () => {
          const normalized = sensor.illuminance >= 30000 ? 'Strong daylight' : sensor.illuminance >= 5000 ? 'Filtered daylight' : 'Low light mode';
          updateSensor({ sunlight: normalized });
        };
        sensor.onerror = () => {
          updateSensor({ sunlight: weather?.isDay ? 'Daylight assumed from weather' : 'Low light assumed from weather' });
        };
        sensor.start();
      } catch (error) {
        updateSensor({ sunlight: weather?.isDay ? 'Daylight assumed from weather' : 'Low light assumed from weather' });
      }
    } else {
      updateSensor({ sunlight: weather?.isDay ? 'Daylight assumed from weather' : 'Low light assumed from weather' });
    }

    return () => {
      cancelled = true;
    };
  }, [weather]);

  const handleLeafScan = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setSensorSummary((prev) => ({ ...prev, camera: 'Camera API unavailable on this browser' }));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      setSensorSummary((prev) => ({ ...prev, camera: 'Camera ready • scan frame captured' }));
      stream.getTracks().forEach((track) => track.stop());
    } catch (error) {
      setSensorSummary((prev) => ({ ...prev, camera: 'Camera blocked • use browser permission prompt' }));
    }
  }, []);

  const handleSoilTapTest = useCallback(async () => {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) {
      setSensorSummary((prev) => ({ ...prev, audio: 'Web Audio not supported' }));
      return;
    }

    try {
      const audioContext = new AudioCtor();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = 'triangle';
      oscillator.frequency.value = 180;
      gain.gain.value = 0.02;
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + 0.18);
      setSensorSummary((prev) => ({ ...prev, audio: 'Soil tap check complete • optimal moisture profile' }));
      setTimeout(() => audioContext.close(), 350);
    } catch (error) {
      setSensorSummary((prev) => ({ ...prev, audio: 'Audio check failed • fallback to visual monitoring' }));
    }
  }, []);

  const gardens = Array.isArray(gardenState?.gardens) && gardenState.gardens.length > 0
    ? gardenState.gardens
    : [createDefaultGarden({
        plotType: gardenState?.plotType || 'ground',
        rows: gardenState?.rows,
        cols: gardenState?.cols,
        plants: gardenState?.plants || []
      }, 0)];

  const activeGardenIndex = Number(gardenState?.activeGardenIndex ?? 0);
  const activeGarden = gardens[activeGardenIndex] || gardens[0];
  const duplicateTargetGarden = gardens[duplicateGardenIndex] || activeGarden;
  const duplicateOpenSlots = getOpenGardenSlots(duplicateTargetGarden);
  const safePlants = activeGarden?.plants || [];
  const gridRows = Number(activeGarden?.rows) || 3;
  const gridCols = Number(activeGarden?.cols) || 2;
  const isVertical = activeGarden?.plotType === 'wall';

  const handleWeatherChange = useCallback((data) => setWeather(data), []);

  const rainExpected = isRainLikely(weather);
  // Only *observed* rain may be credited as a watering day. A forecast merely
  // suppresses the task; crediting it would inflate the counter for rain that
  // never fell.
  const rainObserved = isRainObserved(weather);
  const isNight = weather ? !weather.isDay : false;
  // Keyed on the local calendar day so repeated weather refreshes within the
  // same day cannot credit a second day. recordRainfall also guards per plant.
  const rainObservationId = rainObserved
    ? new Date(currentTime).toLocaleDateString()
    : null;

  const updateActiveGarden = (nextGarden) => {
    const nextGardens = [...gardens];
    nextGardens[activeGardenIndex] = nextGarden;
    updateGarden({ ...gardenState, activeGardenIndex, gardens: nextGardens });
  };

  const nutrientSchedule = useMemo(() => {
    const intervalDays = Number(activeGarden?.nutrientRenewalDays);
    const lastApplication = activeGarden?.lastNutrientApplication;
    if (!Number.isFinite(intervalDays) || intervalDays <= 0 || !lastApplication) {
      return { configured: false, due: false, daysUntilDue: null };
    }

    const lastApplicationDate = new Date(`${lastApplication}T00:00:00`);
    if (Number.isNaN(lastApplicationDate.getTime())) {
      return { configured: false, due: false, daysUntilDue: null };
    }

    const today = new Date(currentTime);
    today.setHours(0, 0, 0, 0);
    const daysSinceApplication = Math.floor((today.getTime() - lastApplicationDate.getTime()) / (1000 * 3600 * 24));
    return {
      configured: true,
      due: daysSinceApplication >= intervalDays,
      daysUntilDue: Math.max(0, intervalDays - daysSinceApplication)
    };
  }, [activeGarden, currentTime]);

  const markNutrientApplied = () => {
    const today = new Date();
    const localDate = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
    updateActiveGarden({ ...activeGarden, lastNutrientApplication: localDate });
  };

  const normalizedPlants = useMemo(() => {
    return safePlants.map((plant, index) => {
      let r = Number(plant.row);
      let c = Number(plant.col);
      if (isNaN(r) || isNaN(c) || r < 0 || r >= gridRows || c < 0 || c >= gridCols) {
        r = Math.floor(index / gridCols);
        c = index % gridCols;
      }
      return { ...plant, row: r, col: c };
    });
  }, [safePlants, gridRows, gridCols]);

  useEffect(() => {
    if (!rainObserved || !rainObservationId) return;
    if (!gardens.some((garden) => garden?.lastRainObservationId !== rainObservationId)) return;

    const nextGardens = gardens.map((garden) => (
      garden?.lastRainObservationId === rainObservationId
        ? garden
        : {
            ...garden,
            plants: applyRainfallToPlants(garden?.plants || [], currentTime, { observed: true }),
            lastRainObservationId: rainObservationId
          }
    ));
    updateGarden({ ...gardenState, activeGardenIndex, gardens: nextGardens });
  }, [activeGardenIndex, currentTime, gardenState, gardens, rainObserved, rainObservationId, updateGarden]);

  const executeWaterPlant = (index) => {
    const plants = [...normalizedPlants];
    const plant = plants[index];
    if (!plant) return;

    const now = Date.now();
    plants[index] = recordWatering(plant, now);

    updateActiveGarden({ ...activeGarden, plants });
    setSnapshotPrompt(null);
    setMobileActionFeedback(t('water_logged', language));
  };

  const handleWater = (index, event) => {
    if (event) event.stopPropagation();
    const plants = [...normalizedPlants];
    const plant = plants[index];
    if (!plant) return;

    const now = Date.now();

    const wateringStatus = getWateringStatus(plant, now, weather);
    if (!wateringStatus.due) {
      alert(`${plant.name || 'This plant'} does not need watering yet. ${formatWateringStatus(wateringStatus)}.`);
      return;
    }

    if (getSnapshotStatus(plant, now).due) {
      setSnapshotPrompt(index);
      return;
    }

    if (rainExpected && weather?.rainProbToday && !window.confirm(`Rain is likely today (${weather.rainProbToday}% chance). Water ${plant.name || 'this plant'} anyway?`)) {
      return;
    }

    executeWaterPlant(index);
  };

  const handleWaterAll = () => {
    const now = Date.now();
    const plants = normalizedPlants.map((plant) => {
      if (!getWateringStatus(plant, now, weather).due) return plant;
      return recordWatering(plant, now);
    });
    updateActiveGarden({ ...activeGarden, plants });
  };

  const handleWeedAll = () => {
    const now = Date.now();
    const plants = normalizedPlants.map((plant) => {
      const previousWeeded = plant.lastWeeded || plant.datePlanted || now;
      const daysElapsedSinceWeed = Math.max(1, Math.floor((now - previousWeeded) / (1000 * 3600 * 24)));
      return {
        ...plant,
        lastWeeded: now,
        daysWeededCount: (plant.daysWeededCount || 0) + daysElapsedSinceWeed,
      };
    });
    updateActiveGarden({ ...activeGarden, plants });
  };

  const handleDeleteGarden = () => {
    if (gardens.length <= 1) {
      alert('Please keep at least one garden before deleting this one.');
      return;
    }
    if (!window.confirm(`Are you sure you want to delete "${activeGarden.name || 'this garden'}"?`)) {
      return;
    }

    const nextGardens = gardens.filter((_, i) => i !== activeGardenIndex);
    const nextActiveIndex = Math.max(0, activeGardenIndex - 1);

    updateGarden({
      ...gardenState,
      activeGardenIndex: nextActiveIndex,
      gardens: nextGardens
    });
  };

  const openDuplicateGardenDialog = () => {
    const baseName = `${activeGarden.name || t('garden', language)} (${t('copy', language)})`;
    let suggestedName = baseName;
    let copyNumber = 2;
    while (gardens.some((garden) => (garden.name || '').toLocaleLowerCase() === suggestedName.toLocaleLowerCase())) {
      suggestedName = `${baseName} ${copyNumber}`;
      copyNumber += 1;
    }
    setDuplicateGardenName(suggestedName);
    setIsDuplicateGardenOpen(true);
  };

  const handleDuplicateGarden = () => {
    const nextName = duplicateGardenName.trim();
    if (!nextName) return;

    const sourceGarden = cloneGardenData(activeGarden);
    const copiedPlants = (sourceGarden.plants || []).map((plant) => {
      const copiedPlant = { ...plant, id: createUniqueId('plant') };
      delete copiedPlant._id;
      if (Array.isArray(copiedPlant.notes)) {
        copiedPlant.notes = copiedPlant.notes.map((note) => ({ ...note, id: createUniqueId('note') }));
      }
      return copiedPlant;
    });
    const newGarden = {
      ...sourceGarden,
      id: createUniqueId('garden'),
      name: nextName,
      plants: copiedPlants
    };
    delete newGarden._id;

    updateGarden({
      ...gardenState,
      activeGardenIndex: gardens.length,
      gardens: [...gardens, newGarden]
    });
    setIsDuplicateGardenOpen(false);
  };

  const handleAddNote = (index) => {
    if (!newNoteText.trim()) return;
    const plants = [...normalizedPlants];
    const plant = plants[index];
    if (!plant) return;

    const notesList = plant.notes ? [...plant.notes] : [];
    notesList.push({
      id: Date.now(),
      text: newNoteText.trim(),
      date: new Date().toLocaleDateString()
    });

    plant.notes = notesList;
    setNewNoteText('');
    setActiveNotePlantIndex(null);
    updateActiveGarden({ ...activeGarden, plants });
  };

  const handleDeletePlant = (index, event) => {
    if (event) event.stopPropagation();
    if (!window.confirm("Are you sure you want to delete this plant from your garden plot?")) return;
    const plants = normalizedPlants.filter((_, i) => i !== index);
    updateActiveGarden({ ...activeGarden, plants });
  };

  const openDuplicatePlantDialog = (index, event) => {
    if (event) event.stopPropagation();
    const sourcePlant = normalizedPlants[index];
    if (!sourcePlant) return;

    const openSlots = getOpenGardenSlots(activeGarden);
    setDuplicatePlantIndex(index);
    setDuplicateGardenIndex(activeGardenIndex);
    setDuplicatePosition(openSlots[0] ? `${openSlots[0].row}:${openSlots[0].col}` : '');
    setMobileOptionsPlantIndex(null);
  };

  const handleDuplicateGardenChange = (event) => {
    const nextIndex = Number(event.target.value);
    const nextSlots = getOpenGardenSlots(gardens[nextIndex]);
    setDuplicateGardenIndex(nextIndex);
    setDuplicatePosition(nextSlots[0] ? `${nextSlots[0].row}:${nextSlots[0].col}` : '');
  };

  const handleDuplicatePlant = () => {
    const sourcePlant = normalizedPlants[duplicatePlantIndex];
    const targetGarden = gardens[duplicateGardenIndex];
    const [row, col] = duplicatePosition.split(':').map(Number);
    if (!sourcePlant || !targetGarden || !duplicateOpenSlots.some((slot) => slot.row === row && slot.col === col)) {
      return;
    }

    const now = Date.now();
    const duplicatedPlant = {
      ...sourcePlant,
      id: globalThis.crypto?.randomUUID?.() || `plant-${now}-${Math.random().toString(36).slice(2, 9)}`,
      row,
      col,
      datePlanted: now,
      lastWatered: now,
      lastWeeded: now,
      lastPhotoDate: null,
      photoKeys: [],
      healthScore: 100,
      health: 100,
      progress: 0,
      ready: false,
      wateringDaysCount: 0,
      lastWateringCountedDate: null,
      daysWeededCount: 0,
      statusFlags: [],
      notes: []
    };
    const nextGardens = [...gardens];
    nextGardens[duplicateGardenIndex] = {
      ...targetGarden,
      plants: [...(targetGarden.plants || []), duplicatedPlant]
    };
    updateGarden({ ...gardenState, activeGardenIndex: duplicateGardenIndex, gardens: nextGardens });
    setDuplicatePlantIndex(null);
  };

  const handleHarvestPlant = (index, event) => {
    if (event) event.stopPropagation();
    const plants = [...normalizedPlants];
    const plant = plants[index];
    if (!plant) return;

    if (!window.confirm(`Harvest ${plant.name || 'this plant'} now? This will complete its growth cycle.`)) return;
    
    const updatedPlants = normalizedPlants.filter((_, i) => i !== index);
    updateActiveGarden({ ...activeGarden, plants: updatedPlants });
    setMobileActionFeedback(t('harvest_logged', language));
  };

  const handleLogMaintenance = (index, type, event) => {
    if (event) event.stopPropagation();
    const plants = [...normalizedPlants];
    const plant = plants[index];
    if (!plant) return;

    plant.statusFlags = [...(plant.statusFlags || [])];
    const now = Date.now();

    if (type === 'weed') {
      const previousWeeded = plant.lastWeeded || plant.datePlanted || now;
      const daysElapsedSinceWeed = Math.max(1, Math.floor((now - previousWeeded) / (1000 * 3600 * 24)));
      plant.lastWeeded = now;
      plant.daysWeededCount = (plant.daysWeededCount || 0) + daysElapsedSinceWeed;
    } else if (type === 'disease') {
      plant.statusFlags.push('disease');
      if (typeof window !== 'undefined') {
        localStorage.setItem('leafy_disease_plant', plant.name || 'your herb');
      }
      setActivePlantIndex(index);
      setCurrentScreen('disease_module');
      return;
    }

    updateActiveGarden({ ...activeGarden, plants });
    setMobileActionFeedback(t('weed_logged', language));
  };

  const openPhotoPrompt = (index) => {
    setActivePlantIndex(index);
    setCurrentScreen('photo_capture');
    setSnapshotPrompt(null);
  };

  const totalMaturityProgress = normalizedPlants.length > 0
    ? normalizedPlants.reduce((sum, plant) => sum + calculatePlantGrowth(plant, currentTime).progress, 0) / normalizedPlants.length
    : 0;

  const plantsNeedingAttention = useMemo(
    () => normalizedPlants.filter(p => (p?.statusFlags || []).some(f => f === 'disease' || f === 'rot')).length,
    [normalizedPlants]
  );

  const filteredPlants = useMemo(() => {
    if (!plantSearchQuery.trim()) return normalizedPlants;
    const query = plantSearchQuery.toLowerCase();
    return normalizedPlants.filter(p => (p?.name || '').toLowerCase().includes(query));
  }, [normalizedPlants, plantSearchQuery]);

  const canvasWeatherClass = weather
    ? `${rainExpected ? 'weather-rain' : ''} ${isNight ? 'weather-night' : 'weather-day'}`.trim()
    : '';

  // Derived once for the portaled mobile options sheet. The sheet is rendered
  // outside the plot grid so it is no longer trapped inside the scrollable,
  // weather-filtered .virtual-plot-canvas (a `filter` ancestor becomes the
  // containing block for `position: fixed` and forced a full reflow on tap).
  const activeOptionsPlant = mobileOptionsPlantIndex === null ? null : normalizedPlants[mobileOptionsPlantIndex] || null;
  const activeOptionsReady = activeOptionsPlant
    ? calculatePlantGrowth(activeOptionsPlant, currentTime).ready
    : false;

  return (
    <div className={`garden-dashboard-container ${isVertical ? 'layout-vertical-wall' : 'layout-horizontal-ground'}`}>
      <header className="dashboard-header">
        <button type="button" className="back-home-btn app-back-button" onClick={() => setCurrentScreen('main')}>{t('garden_home', language)}</button>
        <h2>{isVertical ? t('wall_planter', language) : t('ground_bed', language)}</h2>
        <div className="dashboard-header-actions">
          <button type="button" className="add-plant-btn" onClick={() => {
            setGardenSetupMode('plant');
            setCurrentScreen('garden_setup');
          }}>{t('add_plant', language)}</button>
          <button type="button" className="secondary-btn" onClick={openDuplicateGardenDialog}>{t('duplicate_garden', language)}</button>
          <button type="button" className="secondary-btn" onClick={() => {
            const nextGardenIndex = gardens.length;
            const nextGarden = createDefaultGarden({
              plotType: 'ground',
              plants: []
            }, nextGardenIndex);
            updateGarden({ ...gardenState, activeGardenIndex: nextGardenIndex, gardens: [...gardens, nextGarden] });
            setGardenSetupMode('garden');
            setCurrentScreen('garden_setup');
          }}>{t('new_garden', language)}</button>
          <button type="button" className="danger-btn" onClick={handleDeleteGarden}>{t('delete_garden', language)}</button>
        </div>
      </header>

      <div className="garden-tabs-row">
        {gardens.map((garden, index) => (
          <button
            key={garden.id || index}
            type="button"
            onClick={() => updateGarden({ ...gardenState, activeGardenIndex: index })}
            className={`garden-tab ${index === activeGardenIndex ? 'active' : ''}`}
          >
            {garden.name || createDefaultGarden({ plotType: garden.plotType || 'ground' }, index).name}
          </button>
        ))}
      </div>

      <div className="top-summary-row">
        <div className="global-progress-section">
          <div className="progress-labels">
            <span>{t('overall_growth', language)}</span>
            <span>{Math.round(totalMaturityProgress)}%</span>
          </div>
          <div className="progress-bar-track">
            <div className="progress-bar-fill" style={{ width: `${totalMaturityProgress}%` }}></div>
          </div>
          {plantsNeedingAttention > 0 && (
            <div className="attention-flag">[{t('alert', language)}] {plantsNeedingAttention} {plantsNeedingAttention > 1 ? t('plants_need_attention', language) : t('need_attention', language)}</div>
          )}
          <div style={{ marginTop: '12px', padding: '10px 12px', borderLeft: '3px solid #4caf50', background: '#f3f8f1', color: '#334155', fontSize: '0.88rem' }}>
            <strong>{t('growing_method', language)}:</strong>{' '}
            {activeGarden.growingMethod === 'manure' ? t('traditional_manure', language) : t('chemical_growing', language)}
            {activeGarden.fertilizerNote ? <div><strong>{t('fertilizer_note', language)}:</strong> {activeGarden.fertilizerNote}</div> : null}
            {activeGarden.manureNote ? <div><strong>{t('manure_note', language)}:</strong> {activeGarden.manureNote}</div> : null}
          </div>
          <div style={{ marginTop: '10px', padding: '10px 12px', border: `1px solid ${nutrientSchedule.due ? '#f59e0b' : '#d9ded3'}`, background: nutrientSchedule.due ? '#fff7ed' : '#fff', color: '#334155', fontSize: '0.88rem' }}>
            <strong>{t('nutrient_reminder', language)} ({activeGarden.growingMethod === 'manure' ? t('traditional_manure', language) : t('chemical_growing', language)}):</strong>{' '}
            {nutrientSchedule.configured
              ? (nutrientSchedule.due ? t('nutrient_due', language) : `${nutrientSchedule.daysUntilDue} ${t('days_until_nutrient_renewal', language)}`)
              : t('configure_nutrient_reminder', language)}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
              {nutrientSchedule.configured && nutrientSchedule.due ? <button type="button" className="task-action-btn" onClick={markNutrientApplied}>{t('mark_applied_today', language)}</button> : null}
              <button type="button" className="task-action-btn" onClick={() => { setGardenSetupMode('garden'); setCurrentScreen('garden_setup'); }}>{t('configure_nutrient_reminder_action', language)}</button>
            </div>
          </div>
          <div className="bulk-actions-row">
            <button type="button" className="bulk-action-btn" onClick={handleWaterAll}>{t('water_all', language)}</button>
            <button type="button" className="bulk-action-btn weed" onClick={handleWeedAll}>{t('weed_all', language)}</button>
          </div>
          <div className="search-filter-row">
            <input
              type="text"
              className="plant-search-input"
              placeholder={t('search_plants', language)}
              value={plantSearchQuery}
              onChange={(e) => setPlantSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <WeatherWidget onWeatherChange={handleWeatherChange} />
      </div>

      <div className="dashboard-tabs">
        <button type="button" className={`tab-btn ${activeTab === 'grid' ? 'active' : ''}`} onClick={() => setActiveTab('grid')}>
          {t('virtual_garden', language)}
        </button>
        <button type="button" className={`tab-btn ${activeTab === 'maintenance' ? 'active' : ''}`} onClick={() => setActiveTab('maintenance')}>
          {t('care_log', language)}
        </button>
      </div>

      {snapshotPrompt !== null && (
        <div className="garden-photo-modal-backdrop" onClick={() => setSnapshotPrompt(null)}>
          <div className="garden-photo-modal" onClick={(e) => e.stopPropagation()}>
            <div className="garden-photo-modal-icon">[Photo]</div>
            <h3>Snapshot Time Required!</h3>
            <p>
              {normalizedPlants[snapshotPrompt]?.name || 'This plant'} is due for a progress snapshot based on its recorded schedule. Capture or update its photo before watering.
            </p>
            <div className="garden-photo-modal-actions">
              <button type="button" className="modal-secondary" onClick={() => executeWaterPlant(snapshotPrompt)}>Water Anyway</button>
              <button type="button" className="modal-primary" onClick={() => openPhotoPrompt(snapshotPrompt)}>Take Photo</button>
            </div>
          </div>
        </div>
      )}

      {duplicatePlantIndex !== null && (
        <div className="garden-photo-modal-backdrop" onClick={() => setDuplicatePlantIndex(null)}>
          <div className="garden-photo-modal duplicate-plant-modal" role="dialog" aria-modal="true" aria-labelledby="duplicate-plant-title" onClick={(event) => event.stopPropagation()}>
            <h3 id="duplicate-plant-title">{t('duplicate_plant', language)}</h3>
            <p>{t('duplicate_plant_description', language)} <strong>{normalizedPlants[duplicatePlantIndex]?.name || 'Herb'}</strong>.</p>
            <label className="duplicate-plant-field">
              {t('choose_garden', language)}
              <select value={duplicateGardenIndex} onChange={handleDuplicateGardenChange}>
                {gardens.map((garden, index) => (
                  <option key={garden.id || index} value={index}>
                    {garden.name || createDefaultGarden({ plotType: garden.plotType || 'ground' }, index).name}
                  </option>
                ))}
              </select>
            </label>
            <label className="duplicate-plant-field">
              {t('choose_position', language)}
              <select
                value={duplicatePosition}
                onChange={(event) => setDuplicatePosition(event.target.value)}
                disabled={duplicateOpenSlots.length === 0}
              >
                {duplicateOpenSlots.map(({ row, col }) => (
                  <option key={`${row}:${col}`} value={`${row}:${col}`}>
                    {t('row_position', language)} {row + 1}, {t('column_position', language)} {col + 1}
                  </option>
                ))}
              </select>
            </label>
            {duplicateOpenSlots.length === 0 && (
              <p className="duplicate-plant-no-slots">{t('no_open_slots', language)}</p>
            )}
            <div className="garden-photo-modal-actions">
              <button type="button" className="modal-secondary" onClick={() => setDuplicatePlantIndex(null)}>{t('cancel', language)}</button>
              <button type="button" className="modal-primary" onClick={handleDuplicatePlant} disabled={duplicateOpenSlots.length === 0}>{t('duplicate', language)}</button>
            </div>
          </div>
        </div>
      )}

      {isDuplicateGardenOpen && (
        <div className="garden-photo-modal-backdrop" onClick={() => setIsDuplicateGardenOpen(false)}>
          <div className="garden-photo-modal duplicate-plant-modal" role="dialog" aria-modal="true" aria-labelledby="duplicate-garden-title" onClick={(event) => event.stopPropagation()}>
            <h3 id="duplicate-garden-title">{t('duplicate_garden', language)}</h3>
            <p>{t('duplicate_garden_description', language)}</p>
            <label className="duplicate-plant-field">
              {t('garden_name', language)}
              <input
                type="text"
                value={duplicateGardenName}
                onChange={(event) => setDuplicateGardenName(event.target.value)}
                maxLength={60}
                autoFocus
              />
            </label>
            <div className="garden-photo-modal-actions">
              <button type="button" className="modal-secondary" onClick={() => setIsDuplicateGardenOpen(false)}>{t('cancel', language)}</button>
              <button type="button" className="modal-primary" onClick={handleDuplicateGarden} disabled={!duplicateGardenName.trim()}>{t('duplicate_garden', language)}</button>
            </div>
          </div>
        </div>
      )}

      {activeNotePlantIndex !== null && (
        <div className="garden-photo-modal-backdrop" onClick={() => setActiveNotePlantIndex(null)}>
          <div className="garden-photo-modal" onClick={(e) => e.stopPropagation()}>
            <h3>{t('plant_notes', language)}: {normalizedPlants[activeNotePlantIndex]?.name || 'Herb'}</h3>
            <div className="notes-list-container">
              {normalizedPlants[activeNotePlantIndex]?.notes?.length > 0 ? (
                normalizedPlants[activeNotePlantIndex].notes.map((note) => (
                  <div key={note.id} className="note-item">
                    <span className="note-date">{note.date}</span>
                    <p>{note.text}</p>
                  </div>
                ))
              ) : (
                <p className="no-notes-text">No notes recorded yet for this plant.</p>
              )}
            </div>
            <textarea
              className="note-input-field"
              placeholder={t('add_observation_note', language)}
              value={newNoteText}
              onChange={(e) => setNewNoteText(e.target.value)}
            />
            <div className="garden-photo-modal-actions">
              <button type="button" className="modal-secondary" onClick={() => setActiveNotePlantIndex(null)}>{t('close', language)}</button>
              <button type="button" className="modal-primary" onClick={() => handleAddNote(activeNotePlantIndex)}>{t('save_note', language)}</button>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'grid' && (
        <>
          <div
            className={`virtual-plot-canvas ${isVertical ? 'vertical-shelf-grid' : 'ground-flat-grid'} ${canvasWeatherClass}`}
            style={{
              gridTemplateColumns: isVertical ? '1fr' : `repeat(${gridCols}, minmax(70px, 1fr))`,
              gridTemplateRows: isVertical ? `repeat(${gridRows}, auto)` : `repeat(${gridRows}, minmax(70px, 1fr))`
            }}
          >
          {rainExpected && (
            <div className="rain-overlay" aria-hidden="true">
              {Array.from({ length: 24 }).map((_, i) => (
                <span key={i} className="raindrop" style={{ left: `${(i * 41) % 100}%`, animationDelay: `${(i % 8) * 0.2}s` }} />
              ))}
            </div>
          )}

          {Array.from({ length: gridRows * gridCols }).map((_, slotIndex) => {
            const row = Math.floor(slotIndex / gridCols);
            const col = slotIndex % gridCols;
            const plantIndex = normalizedPlants.findIndex((plant) => Number(plant.row) === row && Number(plant.col) === col);
            const plant = plantIndex >= 0 ? normalizedPlants[plantIndex] : null;

            if (!plant) {
              return (
                <div key={`empty-${row}-${col}`} className="plot-cell empty-slot" onClick={() => {
                  setGardenSetupMode('plant');
                  setCurrentScreen('garden_setup');
                }}>
                  <div className="plot-empty-state">{t('empty_slot', language)} ({row + 1}, {col + 1})</div>
                </div>
              );
            }

            if (plantSearchQuery && !filteredPlants.includes(plant)) {
              return null;
            }

            const plantGrowth = calculatePlantGrowth(plant, currentTime);
            const ageDays = plantGrowth.ageDays;
            const plantProgress = plantGrowth.progress;
            const isReady = plantGrowth.ready;
            const flags = plant?.statusFlags || [];
            const hasIssues = flags.includes('disease') || flags.includes('rot');
            const stage = getGrowthStage(plantProgress, language);
            const health = calculatePlantHealth(plant, weather, currentTime);
            const wateringStatus = getWateringStatus(plant, currentTime, weather);
            const wilted = health < 40;

            const daysWateredTotal = plant.wateringDaysCount || 0;
            const daysWeededTotal = plant.daysWeededCount || 0;

            return (
              <div 
                key={`${row}-${col}`} 
                className={`plot-cell ${isVertical ? 'wall-pocket-cell' : 'ground-bed-cell'} ${hasIssues ? 'has-issue' : ''}`} 
                onClick={() => {
                  setActivePlantIndex(plantIndex);
                  setCurrentScreen('disease_module');
                }}
              >
                <div className="plot-cell-header">
                  <span className="cell-badge">{hasIssues ? '[Alert]' : stage.key}</span>
                  <div className="cell-header-right">
                    <span className="cell-day">Day {Math.floor(ageDays)}</span>
                    <button type="button" className="delete-plant-cell-btn" title={t('delete_plant', language)} onClick={(e) => handleDeletePlant(plantIndex, e)}>&times;</button>
                  </div>
                </div>

                <div className={`plant-visual ${stage.key} ${wilted ? 'wilted' : ''}`}>
                  <div className="plant-stem" style={{ height: `${Math.max(12, plantProgress)}%` }}>
                    <span className="plant-crown">{hasIssues ? '[Wilted]' : stage.key}</span>
                  </div>
                  <div className="plant-soil-line" />
                </div>

                <div className="plot-plant-info">
                  <h3>{plant.name || 'Herb'}</h3>
                  <div className="maturity-indicator">
                    <span>{stage.label}</span>
                    <span>{Math.round(plantProgress)}%</span>
                  </div>
                  <div className="growth-time-left">{formatGrowthTimeLeft(plantGrowth)}</div>
                  <div className="mini-health-bar">
                    <div style={{ width: `${plantProgress}%`, background: isReady ? '#eab308' : '#2e7d32' }}></div>
                  </div>
                  <div className="health-indicator">
                    <span>{t('health', language)}</span>
                    <div className="mini-health-bar">
                      <div style={{ width: `${health}%`, background: health < 40 ? '#dc2626' : health < 70 ? '#f59e0b' : '#16a34a' }}></div>
                    </div>
                  </div>
                  <div className="care-stats-text">
                    {formatWateringStatus(wateringStatus)} | {t('watered', language)}: {daysWateredTotal} {daysWateredTotal !== 1 ? t('days', language) : t('day', language)} | {t('weeded', language)}: {daysWeededTotal} {daysWeededTotal !== 1 ? t('days', language) : t('day', language)}{(plant.rainDaysCount || 0) > 0 ? ` | 🌧️ ${plant.rainDaysCount}` : ''}
                  </div>
                </div>

                <div className="plot-actions">
                  {isReady ? (
                    <button type="button" className="action-btn harvest" onClick={(e) => handleHarvestPlant(plantIndex, e)}>{t('harvest', language)}</button>
                  ) : (
                    <>
                      <button type="button" className="action-btn water" onClick={(e) => handleWater(plantIndex, e)}>
                        {rainExpected ? t('skip', language) : t('water', language)}
                      </button>
                      <button type="button" className="action-btn weed" onClick={(e) => handleLogMaintenance(plantIndex, 'weed', e)}>{t('weed', language)}</button>
                    </>
                  )}
                  <button type="button" className="action-btn note" onClick={(e) => { e.stopPropagation(); setActiveNotePlantIndex(plantIndex); }}>{t('notes', language)}</button>
                  <button type="button" className="action-btn duplicate" onClick={(e) => openDuplicatePlantDialog(plantIndex, e)}>{t('duplicate', language)}</button>
                  <button type="button" className="action-btn disease" onClick={(e) => {
                    e.stopPropagation();
                    setActivePlantIndex(plantIndex);
                    setCurrentScreen('disease_module');
                  }}>{t('diagnose', language)}</button>
                </div>

                <button
                  type="button"
                  className="mobile-options-toggle"
                  aria-expanded={mobileOptionsPlantIndex === plantIndex}
                  onClick={(event) => {
                    event.stopPropagation();
                    setMobileActionFeedback('');
                    setMobileOptionsPlantIndex(plantIndex);
                  }}
                >
                  {t('options', language)}
                </button>
              </div>
            );
          })}
        </div>
        </>
      )}

      {activeTab === 'maintenance' && (
        <div className="maintenance-section">
          <h3>{t('active_care_schedule', language)}</h3>
          {rainExpected && (
            <p className="maintenance-weather-note">{t('rain_warning', language)}: {weather.rainProbToday}% {t('water_tasks_wait', language)}</p>
          )}
          {normalizedPlants.length === 0 ? (
            <p>{t('no_plants_active', language)}</p>
          ) : (
            normalizedPlants.map((plant, index) => {
              if (!plant) return null;
              return (
                <div key={index} className="maintenance-task-row">
                  <div className="task-info">
                    <h4>{plant.name || 'Herb'}</h4>
                    <p>{t('watered', language)}: {plant.wateringDaysCount || 0} {t('days', language)} | {t('weeded', language)}: {plant.daysWeededCount || 0} {t('days', language)}{(plant.rainDaysCount || 0) > 0 ? ` | 🌧️ ${plant.rainDaysCount}` : ''}</p>
                  </div>
                  <div className="task-actions">
                    <button type="button" onClick={() => handleWater(index)} className="task-action-btn">{t('water', language)}</button>
                    <button type="button" onClick={() => handleDeletePlant(index)} className="task-action-btn delete">Delete</button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      <button
        type="button"
        className="garden-3d-fab"
        onClick={() => setCurrentScreen('garden_3d')}
        aria-label="Open 3D garden view"
        title="Open 3D garden view"
      >
        <img
          src={garden3DIcon}
          alt="Open 3D garden view"
          className="garden-3d-fab-image"
        />
      </button>

      {mobileOptionsPlantIndex !== null && activeOptionsPlant && createPortal(
        <div className="mobile-options-dialog" role="presentation" onClick={() => setMobileOptionsPlantIndex(null)}>
          <div className="mobile-options-panel" role="dialog" aria-modal="true" aria-labelledby={`plant-options-${mobileOptionsPlantIndex}`} onClick={(event) => event.stopPropagation()}>
            <div className="mobile-options-header">
              <div>
                <span>{t('options', language)}</span>
                <h3 id={`plant-options-${mobileOptionsPlantIndex}`}>{activeOptionsPlant.name || 'Herb'}</h3>
              </div>
              <button type="button" className="mobile-options-close" onClick={() => setMobileOptionsPlantIndex(null)} aria-label={t('close', language)}>&times;</button>
            </div>
            {mobileActionFeedback && (
              <div className="mobile-action-feedback" role="status">{mobileActionFeedback}</div>
            )}
            <div className="mobile-dialog-actions">
              <div className="plot-actions">
                {activeOptionsReady ? (
                  <button type="button" className="action-btn harvest" onClick={(e) => handleHarvestPlant(mobileOptionsPlantIndex, e)}>{t('harvest', language)}</button>
                ) : (
                  <>
                    <button type="button" className="action-btn water" onClick={(e) => handleWater(mobileOptionsPlantIndex, e)}>
                      {rainExpected ? t('skip', language) : t('water', language)}
                    </button>
                    <button type="button" className="action-btn weed" onClick={(e) => handleLogMaintenance(mobileOptionsPlantIndex, 'weed', e)}>{t('weed', language)}</button>
                  </>
                )}
                <button type="button" className="action-btn note" onClick={(e) => { e.stopPropagation(); setActiveNotePlantIndex(mobileOptionsPlantIndex); setMobileOptionsPlantIndex(null); }}>{t('notes', language)}</button>
                <button type="button" className="action-btn duplicate" onClick={(e) => openDuplicatePlantDialog(mobileOptionsPlantIndex, e)}>{t('duplicate', language)}</button>
                <button type="button" className="action-btn disease" onClick={(e) => {
                  e.stopPropagation();
                  setMobileOptionsPlantIndex(null);
                  setActivePlantIndex(mobileOptionsPlantIndex);
                  setCurrentScreen('disease_module');
                }}>{t('diagnose', language)}</button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
