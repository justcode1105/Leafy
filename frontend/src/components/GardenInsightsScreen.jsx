import { useMemo, useRef } from 'react';
import logo1 from '../assets/logo.png';
import { calculatePlantGrowth, formatGrowthTimeLeft } from '../utils/plantGrowth';
import { calculatePlantHealth, formatWateringStatus, getWateringStatus } from '../utils/plantCare';
import { t } from '../i18n';
import { useStableNow } from '../hooks/useStableNow';
import { backupToJson, exportBackup, importBackup } from '../services/gardenStorage';
import './styles/GardenInsightsScreen.css';

const buildAvatarUrl = (seed) => `/avatars/${seed || 'felix'}.svg`;

export default function GardenInsightsScreen({ gardenState, userName, userAvatar, setCurrentScreen, language = 'en' }) {
  const importInput = useRef(null);
  const insightRef = useRef(null);
  const plants = useMemo(() => (
    Array.isArray(gardenState?.gardens)
      ? gardenState.gardens.flatMap((garden) => garden.plants || [])
      : gardenState?.plants || []
  ), [gardenState]);

  // One timestamp per render keeps growth/watering figures consistent within
  // a single paint instead of drifting between calls.
  const now = useStableNow();
  const growingPlants = plants.map((plant) => ({
    plant,
    growth: calculatePlantGrowth(plant, now),
    watering: getWateringStatus(plant, now)
  }));
  const validGrowthPlants = growingPlants.filter(({ growth }) => growth.hasData);
  const reminders = growingPlants.filter(({ watering }) => watering.due && watering.hasData);
  const readyPlants = validGrowthPlants.filter(({ growth }) => growth.ready);
  const averageGrowth = validGrowthPlants.length
    ? Math.round(validGrowthPlants.reduce((total, item) => total + item.growth.progress, 0) / validGrowthPlants.length)
    : 0;
  const averageHealth = plants.length
    ? Math.round(plants.reduce((total, plant) => total + calculatePlantHealth(plant, null, now), 0) / plants.length)
    : 0;
  const nextHarvest = validGrowthPlants
    .filter(({ growth }) => growth.hasData && !growth.ready)
    .sort((a, b) => (a.growth.daysRemainingMaximum ?? Infinity) - (b.growth.daysRemainingMaximum ?? Infinity))[0];

  const exportPdf = () => {
    const target = insightRef.current;
    if (!target) return;

    const printWindow = window.open('', '_blank', 'noopener,noreferrer');
    if (!printWindow) {
      window.alert('Please allow pop-ups to export this page as a PDF.');
      return;
    }

    const avatarImage = buildAvatarUrl(userAvatar);
    const summaryRows = [
      [t('health', language), plants.length ? `${gardenHealth}/100` : t('no_data', language)],
      [t('water', language), reminders.length ? `${reminders.length} ${t('due', language)}` : t('on_track', language)],
      [t('growth', language), validGrowthPlants.length ? `${averageGrowth}%` : t('no_data', language)],
    ];

    const careRows = reminders.slice(0, 2).map(({ plant, watering }) =>
      `<tr><td>${(plant.name || t('unnamed_plant', language)).replace(/</g, '&lt;')}</td><td>${formatWateringStatus(watering)}</td></tr>`
    ).join('') || `<tr><td colspan="2">${t('no_watering_tasks_due', language)}</td></tr>`;

    const harvestRows = (validGrowthPlants.length ? validGrowthPlants.slice(0, 3) : []).map(({ plant, growth }) =>
      `<tr><td>${(plant.name || t('unnamed_plant', language)).replace(/</g, '&lt;')}</td><td>${formatGrowthTimeLeft(growth)}</td></tr>`
    ).join('') || `<tr><td colspan="2">${t('no_planting_dates', language)}</td></tr>`;

    printWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Leafy Garden Insights</title>
          <style>
            body { font-family: Arial, sans-serif; margin: 24px; color: #1f2937; background: #f4f7f5; }
            .print-card { background: white; border: 1px solid #dfe7dc; border-radius: 12px; padding: 20px; }
            .topbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
            .brand { display: flex; align-items: center; gap: 12px; }
            .brand-logo { width: 46px; height: 46px; border-radius: 12px; overflow: hidden; background: #edf6ee; padding: 4px; }
            .brand-logo img, .avatar img { width: 100%; height: 100%; display: block; object-fit: cover; }
            .user { display: flex; align-items: center; gap: 10px; }
            .avatar { width: 42px; height: 42px; border-radius: 50%; overflow: hidden; border: 2px solid #e5e7eb; }
            .summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-bottom: 18px; }
            .metric { background: #f8fafc; border: 1px solid #e5e7eb; padding: 10px; border-radius: 8px; }
            .metric span { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #6b5d58; }
            .metric strong { font-size: 18px; }
            section { margin-top: 18px; }
            h2 { font-size: 16px; margin: 0 0 10px; color: #392d29; }
            table { width: 100%; border-collapse: collapse; }
            th, td { padding: 8px 6px; border-bottom: 1px solid #e5e7eb; text-align: left; }
            th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #7a665f; }
            td { font-size: 13px; }
            .footer { margin-top: 18px; color: #5d4a42; font-size: 12px; }
            @media print { body { background: white; } }
          </style>
        </head>
        <body>
          <div class="print-card">
            <div class="topbar">
              <div class="brand">
                <div class="brand-logo"><img src="${logo1}" alt="Leafy logo" /></div>
                <div>
                  <strong>Leafy</strong><br>
                  <small>Garden insights</small>
                </div>
              </div>
              <div><strong>${new Date().toLocaleDateString()}</strong></div>
            </div>

            <div class="user">
              <div class="avatar"><img src="${avatarImage}" alt="${displayName} avatar" /></div>
              <div>
                <strong>${displayName}</strong><br>
                <small>{t('garden_overview', language)}</small>
              </div>
            </div>

            <div class="summary">
              ${summaryRows.map(([label, value]) => `
                <div class="metric">
                  <span>${label}</span>
                  <strong>${value}</strong>
                </div>
              `).join('')}
            </div>

            <section>
              <h2>Care reminder</h2>
              <table>
                <thead><tr><th>Plant</th><th>Status</th></tr></thead>
                <tbody>${careRows}</tbody>
              </table>
            </section>

            <section>
              <h2>Harvest planner</h2>
              <table>
                <thead><tr><th>Plant</th><th>Timeline</th></tr></thead>
                <tbody>${harvestRows}</tbody>
              </table>
            </section>

            <div class="footer">Leafy Garden Insights Report</div>
          </div>
        </body>
      </html>
    `);

    printWindow.document.close();
    setTimeout(() => {
      printWindow.focus();
      printWindow.print();
      printWindow.close();
    }, 250);
  };

  // The old version wrote the restored data to localStorage and reloaded, but
  // hydration reads IndexedDB — so an import silently did nothing. This now
  // goes through the same store the rest of the app reads.
  const importData = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      await importBackup(await file.text());
      window.location.reload();
    } catch (error) {
      window.alert(error.message || 'The selected backup file could not be imported.');
    } finally {
      event.target.value = '';
    }
  };

  const exportData = async () => {
    try {
      const backup = await exportBackup();
      const url = URL.createObjectURL(new Blob([backupToJson(backup)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `leafy-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      window.alert(`The backup could not be created: ${error.message}`);
    }
  };

  const displayName = (userName || localStorage.getItem('leafy_username') || 'Shinomiya').trim() || 'Shinomiya';
  const gardenHealth = Math.max(0, Math.min(100, averageHealth));

  return (
    <main className="garden-insights-screen">
      <div ref={insightRef} className="garden-insights-device">
        <header className="insights-header">
          <div className="insights-topline">
            <div className="insights-user">
              <div className="insights-avatar">
                <img src={buildAvatarUrl(userAvatar)} alt={`${displayName} avatar`} />
              </div>
              <div className="insights-greeting">
                <span>{t('hello', language)}, {displayName}</span>
              </div>
            </div>
            <button type="button" className="home-back-button app-back-button" onClick={() => setCurrentScreen('main')}>{t('back_to_home', language)}</button>
          </div>

          <div className="insights-status-bar">
            <span>{t('garden_overview', language)}</span>
            <div className="status-icons" aria-hidden="true">
              <span className="status-dot" />
              <span className="status-dot" />
              <span className="status-dot" />
            </div>
          </div>

          <div className="insights-summary-row" aria-label="Garden summary">
            <Metric label={t('health', language)} value={plants.length ? `${gardenHealth}/100` : t('no_data', language)} />
            <Metric label={t('water', language)} value={reminders.length ? `${reminders.length} ${t('due', language)}` : t('on_track', language)} />
            <Metric label={t('growth', language)} value={validGrowthPlants.length ? `${averageGrowth}%` : t('no_data', language)} />
          </div>
        </header>

        <section className="insights-main-layout">
          <div className="insights-left-panel">
            <div className="panel-head">
              <span>{t('garden_health', language)}</span>
              <button type="button" onClick={() => setCurrentScreen('garden_dashboard')}>{t('see_all', language)}</button>
            </div>

            <div className="mini-stat-grid">
              <Metric label={t('plants', language)} value={plants.length} />
              <Metric label={t('harvest_label', language)} value={readyPlants.length} />
              <Metric label={t('needs_water', language)} value={reminders.length} />
              <Metric label={t('time_left', language)} value={nextHarvest ? formatGrowthTimeLeft(nextHarvest.growth) : (readyPlants.length ? t('ready_to_harvest_short', language) : t('no_growth_data', language))} />
            </div>

            <div className="insight-panel compact-panel">
              <span className="insight-label">{t('care_reminder', language)}</span>
              <h2>{reminders.length ? `${reminders.length} ${t('plants_need_a_little_care', language)}` : t('no_watering_tasks_due', language)}</h2>
              {reminders.slice(0, 2).map(({ plant, watering }) => (
                <div className="insight-row" key={plant.id || plant.name}>
                  <span>{plant.name || t('unnamed_plant', language)}</span>
                  <strong>{formatWateringStatus(watering)}</strong>
                </div>
              ))}
            </div>

            <div className="toolbar-row">
              <button type="button" onClick={() => setCurrentScreen('garden_dashboard')}>{t('garden', language)}</button>
              <button type="button" onClick={() => setCurrentScreen('history')}>{t('history', language)}</button>
              <button type="button" onClick={() => setCurrentScreen('settings')}>{t('settings', language)}</button>
            </div>
          </div>

          <div className="insights-right-panel">
            <div className="score-card">
              <div className="ring-wrap">
                <svg viewBox="0 0 120 120" role="img" aria-label="Garden growth score">
                  <circle cx="60" cy="60" r="42" className="ring-track" />
                  <circle
                    cx="60"
                    cy="60"
                    r="42"
                    className="ring-progress"
                    style={{ strokeDasharray: 263.89, strokeDashoffset: 263.89 * (1 - averageGrowth / 100) }}
                  />
                </svg>
                <div className="ring-center">
                  <strong>{Math.max(0, Math.min(100, averageGrowth))}%</strong>
                  <span>{t('of_target', language)}</span>
                </div>
              </div>
              <p>{validGrowthPlants.length ? (averageGrowth >= 70 ? t('healthy_growth_curve', language) : t('improving_steadily', language)) : t('plant_dates_needed', language)}</p>
            </div>

            <div className="insight-panel right-panel-card">
              <span className="insight-label">{t('harvest_planner', language)}</span>
              <h2>{readyPlants.length ? t('ready_to_harvest_short', language) : validGrowthPlants.length ? t('harvest_label', language) : t('plant_dates_needed', language)}</h2>
              {(validGrowthPlants.length ? validGrowthPlants.slice(0, 3) : []).map(({ plant, growth }) => (
                <div className="insight-row" key={plant.id || plant.name}>
                  <span>{plant.name || 'Unnamed plant'}</span>
                  <strong>{formatGrowthTimeLeft(growth)}</strong>
                </div>
              ))}
            </div>

            <div className="quick-actions">
              <button type="button" onClick={() => setCurrentScreen('garden_dashboard')}>{t('add_note', language)}</button>
              <button type="button" onClick={exportPdf}>{t('export_pdf', language)}</button>
              <button type="button" onClick={exportData}>Export backup</button>
              <button type="button" onClick={() => importInput.current?.click()}>{t('import_data', language)}</button>
              <input ref={importInput} type="file" accept="application/json" onChange={importData} hidden />
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function Metric({ label, value }) {
  return (
    <div className="insight-metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
