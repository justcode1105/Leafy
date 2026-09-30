import { useState, useEffect } from 'react';
import { t } from '../../i18n';
import { loadScanHistory, loadGardenHistory, migrateLegacyStorage } from '../../services/gardenStorage';

export default function HistoryScreen({ setCurrentScreen, setResultData, language = 'en' }) {
  const [history, setHistory] = useState([]);

  useEffect(() => {
    const load = async () => {
      await migrateLegacyStorage();
      // Scan and garden events are separate records; show them together.
      const [scans, gardenEntries] = await Promise.all([
        loadScanHistory(),
        loadGardenHistory(),
      ]);
      const merged = [...scans, ...gardenEntries].sort(
        (a, b) => new Date(b.date || b.timestamp || 0) - new Date(a.date || a.timestamp || 0)
      );
      setHistory(merged);
    };
    load();
  }, []);

  const handleOpenEntry = (item) => {
    if (item.type === 'scan' && setResultData) {
      setResultData(item);
      setCurrentScreen('result');
      return;
    }
    setCurrentScreen('main');
  };

  return (
    <div style={{ padding: '20px', maxWidth: '600px', margin: '0 auto', fontFamily: 'sans-serif', background: 'var(--bg-color)', color: 'var(--text-main)', minHeight: '100vh' }}>
      <button className="app-back-button"
        onClick={() => setCurrentScreen('main')} 
        style={{ marginBottom: '20px', padding: '10px 15px', cursor: 'pointer', background: 'var(--card-bg)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '8px' }}
      >
         {t('back_to_home', language)}
      </button>

      <h2 style={{ color: 'var(--text-main)' }}>{t('garden_scan_history', language)}</h2>

      {history.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>{t('no_history_yet', language)}</p>
      ) : (
        history.map((item) => (
          <div 
            key={`${item.type}-${item.id || item.name}-${item.date}`} 
            onClick={() => handleOpenEntry(item)}
            style={{ background: 'var(--card-bg)', padding: '15px', borderRadius: '8px', marginBottom: '10px', cursor: 'pointer', border: '1px solid var(--border-color)' }}
          >
            <h3 style={{ margin: '0 0 5px 0', color: 'var(--primary-green)', textTransform: 'capitalize' }}>
              {item.herbName || item.name || t('garden_event', language)}
            </h3>
            <small style={{ color: 'var(--text-muted)' }}>
              {item.type === 'garden' ? t('garden_harvest', language) : t('scanned_on', language)} {item.date}
            </small>
          </div>
        ))
      )}
    </div>
  );
}