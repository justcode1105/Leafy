// src/hooks/useGardenSync.jsx
import { useEffect, useCallback } from 'react';
import { GardenAPI } from '../services/api.service';
import { enqueueSyncItem, flushSyncQueue } from '../services/offlineSyncQueue';
import { loadGardenState } from '../services/gardenStorage';

export const useGardenSync = (gardenState, updateGarden) => {
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  const syncGarden = useCallback(async () => {
    if (!isOnline) {
      console.log('Offline - Garden changes saved locally');
      return;
    }

    if (!gardenState || !gardenState.gardens || gardenState.gardens.length === 0) {
      console.log('No garden to sync');
      return;
    }

    try {
      const currentGarden = gardenState.gardens[gardenState.activeGardenIndex || 0];
      if (!currentGarden) {
        console.log('No active garden found');
        return;
      }

      console.log('Syncing garden data for:', currentGarden.name);
      
      // Get existing gardens from server
      const gardens = await GardenAPI.getGardens();
      const existingGarden = gardens?.find(g => g.id === currentGarden.id);
      
      if (existingGarden) {
        // Update existing garden - only send the plants array
        const plantData = { 
          plants: currentGarden.plants || [] 
        };
        
        console.log('Updating garden with', currentGarden.plants?.length || 0, 'plants');
        
        // The updatePlant expects (gardenId, plantId, plantData)
        // We need to handle this differently - we should update the whole garden
        // Use the garden endpoint instead of plant-specific endpoint
        await GardenAPI.updateGarden(currentGarden.id, {
          ...currentGarden,
          plants: currentGarden.plants || []
        });

        console.log('Garden updated successfully');
      } else {
        // Create new garden
        console.log('Creating new garden:', currentGarden.name);
        await GardenAPI.saveGarden(gardenState);
        console.log('Garden created successfully');
      }
      
      localStorage.setItem('leafy_last_sync', new Date().toISOString());
      
    } catch (error) {
      console.error('Garden sync failed:', error);
      // Queue a pointer via the shared queue so there is a single writer per
      // key. The queued item carries no garden copy; the flush re-reads the
      // current garden from IndexedDB.
      try {
        await enqueueSyncItem({
          type: 'garden_sync',
          status: 'queued',
          gardenId: gardenState?.gardens?.[gardenState.activeGardenIndex || 0]?.id || null,
          queuedGardenUpdatedAt: new Date().toISOString(),
        });
      } catch (e) {
        console.error('Failed to queue garden for retry:', e);
      }
    }
  }, [gardenState, isOnline]);

  /**
   * Replay anything the offline queue is holding. The garden is read back
   * from IndexedDB at flush time rather than from a stale snapshot.
   */
  const flushPendingSync = useCallback(async () => {
    if (!isOnline) return;
    try {
      const { sent, remaining } = await flushSyncQueue(async (item) => {
        if (item.type !== 'garden_sync') return true; // Nothing else to replay yet.
        const state = await loadGardenState();
        if (!state?.gardens?.length) return true;
        await GardenAPI.saveGarden(state);
        return true;
      });
      if (sent) console.log(`Replayed ${sent} queued garden update(s)`, remaining || '');
    } catch (error) {
      console.error('Could not flush the pending sync queue:', error);
    }
  }, [isOnline]);

  const loadGardenFromServer = useCallback(async () => {
    if (!isOnline) {
      console.log('Offline - Using local garden data');
      return;
    }

    try {
      console.log('Loading garden from server...');
      const gardens = await GardenAPI.getGardens();
      
      if (gardens && gardens.length > 0) {
        const serverGarden = gardens[0];
        const mergedState = {
          ...gardenState,
          gardens: [serverGarden],
          activeGardenIndex: 0
        };
        
        if (updateGarden) {
          updateGarden(mergedState);
        }
        console.log('Garden loaded from server');
      } else {
        console.log('No gardens found on server');
      }
    } catch (error) {
      console.error('Failed to load garden from server:', error);
    }
  }, [gardenState, updateGarden, isOnline]);

  // Auto-sync on changes (with debounce)
  useEffect(() => {
    const syncTimeout = setTimeout(() => {
      syncGarden();
    }, 3000);

    return () => clearTimeout(syncTimeout);
  }, [gardenState, syncGarden]);

  // Load garden on mount
  useEffect(() => {
    loadGardenFromServer();
  }, []);

  // Drain anything queued while offline as soon as the connection returns.
  useEffect(() => {
    if (!isOnline) return undefined;

    const onOnline = () => { flushPendingSync(); };
    window.addEventListener('online', onOnline);
    flushPendingSync();

    return () => window.removeEventListener('online', onOnline);
  }, [isOnline, flushPendingSync]);

  return { syncGarden, loadGardenFromServer, flushPendingSync };
};