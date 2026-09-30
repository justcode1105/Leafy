import './Garden3DPage.css';
import Garden3DView from './Garden3DView';
import { t } from '../../i18n';
import { calculatePlantGrowth } from '../../utils/plantGrowth';
import { calculatePlantHealth } from '../../utils/plantCare';
import { useStableNow } from '../../hooks/useStableNow';

export default function Garden3DPage({ gardenState, setCurrentScreen, language = 'en' }) {
  const gardens = Array.isArray(gardenState?.gardens) && gardenState.gardens.length > 0
    ? gardenState.gardens
    : [];

  const activeGardenIndex = Number(gardenState?.activeGardenIndex ?? 0);
  const activeGarden = gardens[activeGardenIndex] || gardens[0] || { name: 'Garden', plants: [], rows: 3, cols: 2, plotType: 'ground' };
  const visiblePlants = Array.isArray(activeGarden?.plants) ? activeGarden.plants : [];

  const now = useStableNow();

  const plotPlants = visiblePlants.map((plant, index) => {
    const growth = calculatePlantGrowth(plant, now);
    const health = calculatePlantHealth(plant, null, now);
    return {
      ...plant,
      progress: growth.progress,
      health,
      ready: growth.ready,
      index,
    };
  });

  return (
    <div className="garden-3d-page">
      <header className="garden-3d-page-header">
        <button type="button" className="garden-page-nav-btn app-back-button" onClick={() => setCurrentScreen('garden_dashboard')}>
          {t('back_to_garden', language)}
        </button>
        <div className="garden-3d-page-title">
          <span className="garden-3d-page-kicker">{t('d_view', language)}</span>
          <h2>{activeGarden.name || t('garden_overview', language)}</h2>
        </div>
      </header>

      <div className="garden-3d-page-visual">
        <Garden3DView
          plants={plotPlants}
          isVertical={activeGarden.plotType === 'wall'}
          weather={null}
        />
      </div>
    </div>
  );
}
