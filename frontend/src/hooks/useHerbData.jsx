// src/hooks/useHerbData.jsx
import { useState, useCallback } from 'react';
import { HerbAPI, GrowingAPI } from '../services/api.service';
import { getOfflineHerbList, getOfflineHerbById, searchOfflineHerbs } from '../services/offlineData';

export const useHerbData = (herbId = null) => {
  const [herbs, setHerbs] = useState([]);
  const [herb, setHerb] = useState(null);
  const [growingConditions, setGrowingConditions] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Fetch all herbs
  const fetchHerbs = useCallback(async (params = {}) => {
    setLoading(true);
    setError(null);
    try {
      const data = await HerbAPI.getAll(params);
      setHerbs(data.herbs || data || []);
      return data;
    } catch (err) {
      const offlineData = searchOfflineHerbs(params?.query || params?.search || '');
      setError(err.message || 'Failed to fetch herbs');
      setHerbs(offlineData.length ? offlineData : getOfflineHerbList());
      console.error('Error fetching herbs:', err);
      return offlineData.length ? offlineData : getOfflineHerbList();
    } finally {
      setLoading(false);
    }
  }, []);

  // Fetch single herb
  const fetchHerb = useCallback(async (id) => {
    setLoading(true);
    setError(null);
    try {
      const data = await HerbAPI.getDetails(id);
      setHerb(data);
      return data;
    } catch (err) {
      const offlineHerb = getOfflineHerbById(id);
      setError(err.message || 'Failed to fetch herb');
      setHerb(offlineHerb);
      console.error('Error fetching herb:', err);
      return offlineHerb;
    } finally {
      setLoading(false);
    }
  }, []);

  // Fetch growing conditions
  const fetchGrowingConditions = useCallback(async (id) => {
    setLoading(true);
    setError(null);
    try {
      const data = await GrowingAPI.getByHerbId(id);
      setGrowingConditions(data);
      return data;
    } catch (err) {
      setError(err.message || 'Failed to fetch growing conditions');
      console.error('Error fetching growing conditions:', err);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  // Search herbs
  const searchHerbs = useCallback(async (query) => {
    setLoading(true);
    setError(null);
    try {
      const data = await HerbAPI.search(query);
      setHerbs(data.results || data || []);
      return data;
    } catch (err) {
      const offlineResults = searchOfflineHerbs(query);
      setError(err.message || 'Search failed');
      setHerbs(offlineResults);
      console.error('Error searching herbs:', err);
      return offlineResults;
    } finally {
      setLoading(false);
    }
  }, []);

  // Identify herb from image
  const identifyHerb = useCallback(async (imageFile, language = 'en') => {
    setLoading(true);
    setError(null);
    try {
      const data = await HerbAPI.identify(imageFile, language);
      return data;
    } catch (err) {
      const offlineFallback = getOfflineHerbList()[0];
      setError(err.message || 'Identification failed');
      console.error('Error identifying herb:', err);
      return {
        herbName: offlineFallback?.name || 'Aloe Vera',
        scientificName: offlineFallback?.scientificName || 'Aloe barbadensis miller',
        summary: offlineFallback?.summary || 'Local offline herb data available.',
        uses: offlineFallback?.uses || [],
        growingConditions: offlineFallback?.growingConditions || {},
        offline: true,
        note: 'Live identification was unavailable, so the local herb database was used instead.'
      };
    } finally {
      setLoading(false);
    }
  }, []);

  // Load herb with growing conditions
  const loadHerbWithConditions = useCallback(async (id) => {
    setLoading(true);
    setError(null);
    try {
      const [herbData, conditionsData] = await Promise.all([
        HerbAPI.getDetails(id),
        GrowingAPI.getByHerbId(id)
      ]);
      setHerb(herbData);
      setGrowingConditions(conditionsData);
      return { herb: herbData, conditions: conditionsData };
    } catch (err) {
      const offlineHerb = getOfflineHerbById(id) || getOfflineHerbList()[0];
      setError(err.message || 'Failed to load herb data');
      setHerb(offlineHerb);
      setGrowingConditions(offlineHerb?.growingConditions || null);
      console.error('Error loading herb data:', err);
      return { herb: offlineHerb, conditions: offlineHerb?.growingConditions || null };
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    herbs,
    herb,
    growingConditions,
    loading,
    error,
    fetchHerbs,
    fetchHerb,
    fetchGrowingConditions,
    searchHerbs,
    identifyHerb,
    loadHerbWithConditions
  };
};