// src/hooks/useGardenSync.jsx
import { useEffect, useCallback } from 'react';
import { GardenAPI } from '../services/api.service';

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
      // Store for retry
      try {
        const pending = JSON.parse(localStorage.getItem('leafy_pending_sync') || '[]');
        pending.push({ 
          type: 'garden_sync', 
          data: gardenState, 
          timestamp: new Date().toISOString() 
        });
        localStorage.setItem('leafy_pending_sync', JSON.stringify(pending));
      } catch (e) {
        console.error('Failed to store garden for retry:', e);
      }
    }
  }, [gardenState, isOnline]);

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

  return { syncGarden, loadGardenFromServer };
};