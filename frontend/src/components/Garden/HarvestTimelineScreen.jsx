import { useEffect, useState } from 'react';
import { loadGardenHistory, saveGardenHistory, loadPlantPhoto } from '../../services/gardenStorage';

export default function HarvestTimelineScreen({ gardenState, updateGarden, setCurrentScreen, plantIndex }) {
  const [photos, setPhotos] = useState([]);
  const plant = gardenState?.plants?.[plantIndex];

  useEffect(() => {
    if (!plant) return;

    const loadPhotos = async () => {
      const loaded = await Promise.all(
        (plant.photoKeys || []).map(async (keyObj) => {
          const data = await loadPlantPhoto(keyObj.id);
          return { data, date: new Date(keyObj.date).toLocaleDateString() };
        })
      );
      setPhotos(loaded.filter((item) => item.data));
    };
    loadPhotos();
  }, [plant]);

  // This used to be a local function writing straight to localStorage while the
  // rest of the app kept garden history in IndexedDB, so retire/regrow entries
  // were invisible to the history screen. The 20-entry cap now lives in the
  // service, so the shared store is the only writer.
  const recordGardenEvent = async (entry) => {
    const saved = await loadGardenHistory();
    await saveGardenHistory([
      { ...entry, id: Date.now(), type: 'garden', date: new Date().toISOString() },
      ...saved,
    ]);
  };

  const handleRetire = () => {
    if (!plant) return;
    recordGardenEvent({ name: plant.name, herbName: plant.name, status: 'retired' });
    const plants = gardenState.plants.filter((_, i) => i !== plantIndex);
    updateGarden({ ...gardenState, plants });
    setCurrentScreen('main');
  };

  const handleRegrow = () => {
    if (!plant) return;
    recordGardenEvent({ name: plant.name, herbName: plant.name, status: 'regrew' });
    const plants = [...gardenState.plants];
    plants[plantIndex] = {
      ...plant,
      healthScore: 76,
      datePlanted: Date.now(),
      lastWatered: Date.now(),
      wateringDaysCount: 0,
      lastWateringCountedDate: null,
      lastPhotoDate: null,
      photoKeys: [],
      statusFlags: ['thirsty']
    };
    updateGarden({ ...gardenState, plants });
    setCurrentScreen('garden_dashboard');
  };

  if (!plant) {
    return <div style={{ padding: '20px' }}><p>No plant selected.</p></div>;
  }

  return (
    <div style={{ padding: '20px', maxWidth: '560px', margin: '0 auto' }}>
      <h2 style={{ textAlign: 'center', color: '#ff9800', marginBottom: '8px' }}>Harvest Time</h2>
      <p style={{ textAlign: 'center', color: '#475569', marginTop: 0 }}>Look how far your {plant.name} has come.</p>

      <div style={{ display: 'flex', overflowX: 'auto', gap: '15px', padding: '10px 0', marginBottom: '18px' }}>
        {photos.length === 0 ? <p>No photos taken for this plant yet.</p> : photos.map((p, i) => (
          <div key={i} style={{ minWidth: '220px', background: '#f5f5f5', borderRadius: '12px', overflow: 'hidden', border: '1px solid #e5e7eb' }}>
            <img src={p.data} alt="Growth stage" style={{ width: '100%', height: '220px', objectFit: 'cover' }} />
            <div style={{ padding: '10px', textAlign: 'center', fontWeight: '700', color: '#1f2937' }}>{p.date}</div>
          </div>
        ))}
      </div>

      <div style={{ background: '#e8f5e9', padding: '16px', borderRadius: '12px', marginTop: '12px' }}>
        <h4 style={{ marginTop: 0 }}>Harvesting Advice</h4>
        <p style={{ marginBottom: 0 }}>Cut stems just above a leaf node using clean scissors. Never remove more than one-third of the plant at a time, and leave enough foliage so it can recover.</p>
      </div>

      <div style={{ display: 'grid', gap: '12px', marginTop: '20px' }}>
        <button onClick={handleRegrow} style={{ width: '100%', padding: '15px', background: '#e0f2fe', color: '#075985', border: 'none', borderRadius: '8px', fontSize: '16px', fontWeight: 600, cursor: 'pointer' }}>
          Regrow & Keep History
        </button>
        <button onClick={handleRetire} style={{ width: '100%', padding: '15px', background: '#4CAF50', color: 'white', border: 'none', borderRadius: '8px', fontSize: '16px', fontWeight: 600, cursor: 'pointer' }}>
          Retire After Harvest
        </button>
      </div>
    </div>
  );
}