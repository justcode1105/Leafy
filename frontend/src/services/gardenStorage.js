import localforage from 'localforage';

localforage.config({
  name: 'Leafy',
  storeName: 'leafy_store',
});

export async function loadGardenState() {
  try {
    return await localforage.getItem('leafy_garden');
  } catch (error) {
    console.warn('Garden cache could not be loaded from IndexedDB', error);
    return null;
  }
}

export async function saveGardenState(gardenState) {
  try {
    await localforage.setItem('leafy_garden', gardenState);
  } catch (error) {
    console.warn('Garden cache could not be saved to IndexedDB', error);
  }
}

export async function loadGardenHistory() {
  try {
    return (await localforage.getItem('leafy_garden_history')) || [];
  } catch (error) {
    console.warn('Garden history cache could not be loaded from IndexedDB', error);
    return [];
  }
}

export async function saveGardenHistory(history) {
  try {
    await localforage.setItem('leafy_garden_history', history);
  } catch (error) {
    console.warn('Garden history cache could not be saved to IndexedDB', error);
  }
}
