// src/hooks/useOfflineSync.jsx
import { useState, useEffect, useCallback } from 'react';

export const useOfflineSync = () => {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pendingSync, setPendingSync] = useState([]);

  // Check online status
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      console.log('Online - Attempting to sync pending data...');
      // Attempt to sync pending data when coming online
      syncPendingData();
    };
    
    const handleOffline = () => {
      setIsOnline(false);
      console.log('Offline - Data will be saved locally');
    };
    
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    
    // Load pending sync data on mount
    try {
      const pending = JSON.parse(localStorage.getItem('leafy_pending_sync') || '[]');
      setPendingSync(pending);
    } catch (e) {
      console.warn('Failed to load pending sync data:', e);
    }
    
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Function to sync pending data
  const syncPendingData = useCallback(async () => {
    if (!isOnline) return;
    
    try {
      const pending = JSON.parse(localStorage.getItem('leafy_pending_sync') || '[]');
      if (pending.length === 0) return;
      
          console.log(`Syncing ${pending.length} pending items...`);
      
      // Process each pending item
      for (const item of pending) {
        try {
          // Here you can add logic to sync different types of data
          console.log(`Syncing item: ${item.type}`, item.data);
          // For garden sync, you would call GardenAPI here
          // await GardenAPI.saveGarden(item.data);
          
          // Remove item after successful sync
          const remaining = pending.filter(p => p.id !== item.id);
          localStorage.setItem('leafy_pending_sync', JSON.stringify(remaining));
        } catch (err) {
          console.error('Failed to sync item:', err);
        }
      }
      
      setPendingSync(JSON.parse(localStorage.getItem('leafy_pending_sync') || '[]'));
    } catch (error) {
      console.error('Error syncing pending data:', error);
    }
  }, [isOnline]);

  // Function to add data to pending sync queue
  const addToPendingSync = useCallback((data) => {
    try {
      const pending = JSON.parse(localStorage.getItem('leafy_pending_sync') || '[]');
      const newItem = {
        id: Date.now(),
        timestamp: new Date().toISOString(),
        ...data
      };
      pending.push(newItem);
      localStorage.setItem('leafy_pending_sync', JSON.stringify(pending));
      setPendingSync(pending);
      
      // If online, try to sync immediately
      if (isOnline) {
        syncPendingData();
      }
    } catch (error) {
      console.error('Failed to add to pending sync:', error);
    }
  }, [isOnline, syncPendingData]);

  // Manual sync function
  const syncData = useCallback(async (key, data) => {
    if (!isOnline) {
      // Store for later sync
      addToPendingSync({ type: key, data });
      console.log('Data stored for offline sync');
      return false;
    }

    try {
      // Perform sync - you can customize this
      console.log('Syncing data...', key, data);
      
      // Example: if it's garden data, sync to server
      if (key === 'garden') {
        // await GardenAPI.saveGarden(data);
      }
      
      return true;
    } catch (error) {
      console.error('Sync failed:', error);
      // Store for later retry
      addToPendingSync({ type: key, data });
      return false;
    }
  }, [isOnline, addToPendingSync]);

  return { 
    isOnline, 
    syncData, 
    pendingSync, 
    syncPendingData,
    addToPendingSync 
  };
};