import { useState, useEffect, Suspense, lazy } from 'react';
import AuthScreen from './components/AuthScreen';
import OnboardingScreen from './components/OnboardingScreen';
import MainScreen from './components/MainScreen';
import CameraScreen from './components/CameraScreen';
import SettingsScreen from './components/SettingsTab/SettingsScreen';
import LoadingScreen from './components/LoadingScreen';
import ResultScreen from './components/ResultScreen';
import AboutScreen from './components/SettingsTab/About';
import AssistanceScreen from './components/SettingsTab/Assistance';
import HistoryScreen from './components/Additional/HistoryScreen';
import TriviaScreen from './components/Additional/TriviaScreen';
import SplashLoading from './components/Additional/SplashLoading';
import GardenSetupScreen from './components/Garden/GardenSetupScreen';
import GardenDashboard from './components/Garden/GardenDashboard';
import PhotoCaptureScreen from './components/Garden/PhotoCaptureScreen';
import HarvestTimelineScreen from './components/Garden/HarvestTimelineScreen';
import DiseaseScreen from './components/Garden/DiseaseScreen.tsx';
import { ResultsPanel } from './components/Garden/ResultsPanel.tsx';
import FirstUseTutorial from './components/FirstUseTutorial';
import HerbPricesScreen from './components/HerbPricesScreen';
import GardenInsightsScreen from './components/GardenInsightsScreen';
import AIChatbotScreen from './components/AIChatbotScreen';
import OfflineFallbackScreen from './components/OfflineFallbackScreen';

import { useHerbData } from './hooks/useHerbData';
import { useGardenSync } from './hooks/useGardenSync';
import { UserAPI } from './services/api.service';
import { getOfflineHerbList, searchOfflineHerbs } from './services/offlineData';
import { enqueueSyncItem, readSyncQueue } from './services/offlineSyncQueue';
import { loadGardenState, saveGardenState, loadGardenHistory, saveGardenHistory } from './services/gardenStorage';
import { createDefaultGardenState, createDefaultGarden, getGardenName } from './utils/gardenDefaults';

const getAppLanguage = () => {
  try {
    return localStorage.getItem('leafy_language') || 'en';
  } catch (error) {
    return 'en';
  }
};

const Garden3DPage = lazy(() => import('./components/Garden/Garden3DPage'));

export default function App() {
  const [currentScreen, setCurrentScreen] = useState('splash');
  const [gardenSetupMode, setGardenSetupMode] = useState('garden');
  const [userName, setUserName] = useState('');
  const [userAvatar, setUserAvatar] = useState('felix');
  const [language, setLanguage] = useState(getAppLanguage);
  const [herbImage, setHerbImage] = useState(null);
  const [resultData, setResultData] = useState(null);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [offlineNotice, setOfflineNotice] = useState('');
  
  // DiseaseScreen specific
const [selectedFile, setSelectedFile] = useState(null);
const [isDiseaseLoading, setIsDiseaseLoading] = useState(false);
const [diseaseError, setDiseaseError] = useState('');
const [diseaseSections, setDiseaseSections] = useState(null);

// History for ResultsPanel
const [history, setHistory] = useState([]);
const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  // Herb data hook
  const { identifyHerb, loading: herbLoading } = useHerbData();

  // Normalize garden state
  const normalizeGardenState = (rawState) => {
    if (!rawState) {
      return createDefaultGardenState();
    }

    if (Array.isArray(rawState.gardens) && rawState.gardens.length > 0) {
      return {
        ...rawState,
        activeGardenIndex: Number(rawState.activeGardenIndex ?? 0),
        gardens: rawState.gardens.map((garden, index) => createDefaultGarden({
          ...garden,
          id: garden.id || `garden-${index + 1}`,
          name: garden.name || getGardenName(index, garden.plotType || 'ground'),
        }, index))
      };
    }

    const legacyGarden = createDefaultGarden({
      ...rawState,
      plotType: rawState.plotType || 'ground',
      rows: rawState.rows,
      cols: rawState.cols,
      plants: Array.isArray(rawState.plants) ? rawState.plants : []
    }, 0);

    return {
      ...rawState,
      activeGardenIndex: 0,
      gardens: [legacyGarden],
      plotType: legacyGarden.plotType,
      rows: legacyGarden.rows,
      cols: legacyGarden.cols,
      plants: legacyGarden.plants
    };
  };
  
  const [activePlantIndex, setActivePlantIndex] = useState(null);
  const [gardenState, setGardenState] = useState(() => normalizeGardenState(null));

  useEffect(() => {
    let cancelled = false;

    const hydrateGarden = async () => {
      try {
        const saved = await loadGardenState();
        if (!cancelled && saved) {
          setGardenState(normalizeGardenState(saved));
        }
      } catch (error) {
        console.warn('Could not hydrate garden state', error);
      }
    };

    hydrateGarden();
    return () => { cancelled = true; };
  }, []);

  const updateGarden = (newState) => {
    const normalized = normalizeGardenState(newState);
    setGardenState(normalized);
    try {
      localStorage.setItem('leafy_garden', JSON.stringify(normalized));
      saveGardenState(normalized);
      if (!navigator.onLine) {
        enqueueSyncItem({ type: 'garden_sync', data: normalized, status: 'queued' });
      }
    } catch (err) {
      console.warn("Failed to save garden state", err);
    }
  };

  // Garden sync with backend
  const { syncGarden, loadGardenFromServer } = useGardenSync(gardenState, updateGarden);

  // Online/Offline status
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setOfflineNotice('');
      const queued = readSyncQueue();
      if (queued.length) {
        console.log('Pending sync queue restored on reconnect:', queued.length);
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      setOfflineNotice('Offline mode: your saved garden and plant data remain available locally.');
    };
    
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    
    if (!navigator.onLine) {
      setOfflineNotice('Offline mode: your saved garden and plant data remain available locally.');
    }
    
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('leafy_language', language);
    } catch (error) {
      console.warn('Could not save selected language', error);
    }
  }, [language]);

  // Load user from localStorage
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const cachedName = localStorage.getItem('leafy_username');
        const cachedAvatar = localStorage.getItem('leafy_avatar') || 'felix';
        if (cachedName) {
          setUserName(cachedName);
          setUserAvatar(cachedAvatar);
          setCurrentScreen('main');
        } else {
          setUserAvatar(cachedAvatar);
          setCurrentScreen('onboarding');
        }
      } catch (err) {
        console.warn("LocalStorage access blocked:", err);
        setCurrentScreen('onboarding');
      }
    }, 6000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
  const loadHistory = async () => {
    setIsHistoryLoading(true);
    try {
      const stored = JSON.parse(localStorage.getItem('leafy_history') || '[]');
      const cached = await loadGardenHistory();
      setHistory(stored.length ? stored : cached);
      saveGardenHistory(stored.length ? stored : cached);
    } catch (e) {
      console.warn('Could not load history');
      try {
        const cached = await loadGardenHistory();
        setHistory(cached);
      } catch (cacheError) {
        console.warn('No cached history available', cacheError);
      }
    } finally {
      setIsHistoryLoading(false);
    }
  };
  loadHistory();
}, []);

  // Enhanced identification with API
  const handleIdentifyHerb = async (imageFile) => {
    setCurrentScreen('loading');
    try {
      if (!navigator.onLine) {
        const offlineMatch = getOfflineHerbList()[0];
        const fallbackResult = {
          herbName: offlineMatch.name,
          scientificName: offlineMatch.scientificName,
          summary: offlineMatch.summary,
          uses: offlineMatch.uses,
          growingConditions: offlineMatch.growingConditions,
          offline: true,
          note: 'Offline fallback result based on saved local herb data.'
        };
        setResultData(fallbackResult);
        await saveToHistory(fallbackResult);
        setCurrentScreen('result');
        return;
      }

      const result = await identifyHerb(imageFile, language);
      if (result) {
        setResultData(result);
        setCurrentScreen('result');
        await saveToHistory(result);
      } else {
        throw new Error('Identification failed');
      }
    } catch (error) {
      console.error('Identification error:', error);
      const offlineFallback = searchOfflineHerbs('aloe')[0] || getOfflineHerbList()[0];
      const fallbackResult = {
        herbName: offlineFallback?.name || 'Unknown Herb',
        scientificName: offlineFallback?.scientificName || 'Unknown species',
        summary: offlineFallback?.summary || 'Local offline herb data available.',
        uses: offlineFallback?.uses || [],
        growingConditions: offlineFallback?.growingConditions || {},
        offline: true,
        note: 'This result used the offline local herb database because the live API was unavailable.'
      };
      setResultData({ ...fallbackResult, error: error.message });
      setCurrentScreen('result');
    }
  };

  // ─── DiseaseScreen handlers ──────────────────────
const handleFileSelected = (file) => {
  setSelectedFile(file || null);
  setDiseaseSections(null);
  setDiseaseError('');
};

const handleDiseaseAnalyze = async () => {
  if (!selectedFile) return;
  setIsDiseaseLoading(true);
  setDiseaseError('');
  try {
    const result = await identifyHerb(selectedFile, language);
    if (result) {
      setDiseaseSections({
        explanation: result.explanation || '',
        detection: result.detection
      });
      setCurrentScreen('results_panel');
      await saveToHistory(result);
    } else {
      throw new Error('Analysis failed');
    }
  } catch (err) {
    setDiseaseError(err.message || 'An error occurred.');
  } finally {
    setIsDiseaseLoading(false);
  }
};

const handleSelectHistory = (item) => {
  if (item) {
    if (item.explanation) {
      setDiseaseSections({
        explanation: item.explanation,
        detection: item.detection
      });
    } else {
      setDiseaseSections({
        detectedIssue: item.name || 'Unknown',
        cause: item.cause || '',
        symptoms: item.symptoms || '',
        recommendations: item.recommendations || ''
      });
    }
    setCurrentScreen('results_panel');
  }
};

  // Save to history
  const saveToHistory = async (result) => {
    try {
      const history = JSON.parse(localStorage.getItem('leafy_history') || '[]');
      const newEntry = {
        ...result,
        timestamp: new Date().toISOString(),
        id: Date.now()
      };
      history.unshift(newEntry);
      localStorage.setItem('leafy_history', JSON.stringify(history));

      if (!navigator.onLine) {
        enqueueSyncItem({ type: 'history_sync', data: history, status: 'queued' });
      }
      
      if (isOnline) {
        try {
          await UserAPI.updateProfile({ history: history });
        } catch (syncError) {
          console.warn('Could not sync history to server right now; it will retry later.', syncError);
          enqueueSyncItem({ type: 'history_sync', data: history, status: 'retry' });
        }
      }
    } catch (error) {
      console.error('Failed to save history:', error);
    }
  };

  // Safe Screen Rendering
  try {
    if (!navigator.onLine && currentScreen === 'loading') {
      return <OfflineFallbackScreen onRetry={() => setCurrentScreen('main')} />;
    }
    if (currentScreen === 'splash') {
      return <SplashLoading />;
    }
    if (currentScreen === 'onboarding') {
      return (
        <AuthScreen
          setUserName={setUserName}
          setUserAvatar={setUserAvatar}
          setCurrentScreen={setCurrentScreen}
          language={language}
          setLanguage={setLanguage}
        />
      );
    }
    if (currentScreen === 'tutorial') {
      return <FirstUseTutorial setCurrentScreen={setCurrentScreen} />;
    }
    if (currentScreen === 'main') {
      return <>
        {offlineNotice && (
          <div style={{
            position: 'sticky',
            top: 0,
            zIndex: 20,
            background: isOnline ? 'var(--primary-light)' : '#fff3cd',
            color: 'var(--text-main)',
            padding: '10px 16px',
            textAlign: 'center',
            fontSize: '0.82rem',
            borderBottom: '1px solid var(--border-color)'
          }}>
            {offlineNotice}
          </div>
        )}
        <MainScreen 
          userName={userName} 
          userAvatar={userAvatar}
          setUserName={setUserName} 
          setUserAvatar={setUserAvatar}
          setHerbImage={setHerbImage} 
          setCurrentScreen={setCurrentScreen} 
          gardenState={gardenState}
          isOnline={isOnline}
          onSync={syncGarden}
          language={language}
        />
      </>;
    }
    if (currentScreen === 'herb_prices') {
      return <HerbPricesScreen setCurrentScreen={setCurrentScreen} language={language} />;
    }
    if (currentScreen === 'garden_insights') {
      return (
        <GardenInsightsScreen
          gardenState={gardenState}
          userName={userName}
          userAvatar={userAvatar}
          setCurrentScreen={setCurrentScreen}
          language={language}
        />
      );
    }
    if (currentScreen === 'ai_chatbot') {
      return (
        <AIChatbotScreen
          userName={userName}
          setCurrentScreen={setCurrentScreen}
          language={language}
        />
      );
    }
    if (currentScreen === 'camera') {
      return <CameraScreen 
        setHerbImage={setHerbImage} 
        setCurrentScreen={setCurrentScreen}
        onCapture={handleIdentifyHerb}
        language={language}
      />;
    }
    if (currentScreen === 'settings') {
      return <SettingsScreen 
        userName={userName}
        userAvatar={userAvatar}
        setUserAvatar={setUserAvatar}
        setCurrentScreen={setCurrentScreen}
        onStartTutorial={() => setCurrentScreen('tutorial')}
        isOnline={isOnline}
        language={language}
        setLanguage={setLanguage}
      />;
    }
    if (currentScreen === 'loading') {
      return <LoadingScreen 
        herbImage={herbImage} 
        setResultData={setResultData} 
        setCurrentScreen={setCurrentScreen}
        isOnline={isOnline}
      />;
    }
    if (currentScreen === 'disease_module') {
  return <DiseaseScreen 
    selectedFile={selectedFile}
    isLoading={isDiseaseLoading}
    errorMessage={diseaseError}
    onFileSelected={handleFileSelected}
    onAnalyze={handleDiseaseAnalyze}
    setCurrentScreen={setCurrentScreen}
    language={language}
  />;
}
if (currentScreen === 'results_panel') {
  return <ResultsPanel
    sections={diseaseSections}
    isLoading={isDiseaseLoading}
    history={history}
    isHistoryLoading={isHistoryLoading}
    onSelectHistory={handleSelectHistory}
    onBackToGarden={() => setCurrentScreen('garden_dashboard')}
    language={language}
  />;
}
    if (currentScreen === 'about') {
      return <AboutScreen setCurrentScreen={setCurrentScreen} language={language} />;
    }
    if (currentScreen === 'history') {
      return <HistoryScreen setCurrentScreen={setCurrentScreen} language={language} />;
    }
    if (currentScreen === 'assistance') {
      return <AssistanceScreen userName={userName} setCurrentScreen={setCurrentScreen} language={language} />;
    }
    if (currentScreen === 'trivia') {
      return <TriviaScreen setCurrentScreen={setCurrentScreen} language={language} />;
    }
    if (currentScreen === 'result') {
      return <ResultScreen 
        resultData={resultData} 
        herbImage={herbImage}
        setCurrentScreen={setCurrentScreen}
        onSave={() => saveToHistory(resultData)}
        language={language}
      />;
    }
    
    // Garden Routes
    if (currentScreen === 'garden_setup') {
      return <GardenSetupScreen 
        gardenState={gardenState} 
        updateGarden={updateGarden} 
        setCurrentScreen={setCurrentScreen}
        setupMode={gardenSetupMode}
        onSync={syncGarden}
        language={language}
      />;
    }
    if (currentScreen === 'garden_dashboard') {
      return <GardenDashboard 
        gardenState={gardenState} 
        updateGarden={updateGarden} 
        setCurrentScreen={setCurrentScreen} 
        setActivePlantIndex={setActivePlantIndex}
        setGardenSetupMode={setGardenSetupMode}
        onSync={syncGarden}
        isOnline={isOnline}
        language={language}
      />;
    }
    if (currentScreen === 'garden_3d') {
      return (
        <Suspense fallback={<div style={{ display: 'grid', placeItems: 'center', minHeight: '100vh', background: 'var(--bg-color)', color: 'var(--primary-green)', fontWeight: 700 }}>Loading 3D garden…</div>}>
          <Garden3DPage gardenState={gardenState} setCurrentScreen={setCurrentScreen} language={language} />
        </Suspense>
      );
    }
    if (currentScreen === 'photo_capture') {
      return <PhotoCaptureScreen 
        gardenState={gardenState} 
        updateGarden={updateGarden} 
        setCurrentScreen={setCurrentScreen} 
        plantIndex={activePlantIndex}
        onSync={syncGarden}
      />;
    }
    if (currentScreen === 'harvest_timeline') {
      return <HarvestTimelineScreen 
        gardenState={gardenState} 
        updateGarden={updateGarden} 
        setCurrentScreen={setCurrentScreen} 
        plantIndex={activePlantIndex}
        onSync={syncGarden}
      />;
    }
    if (currentScreen === 'disease_module') {
      return <DiseaseScreen 
        setCurrentScreen={setCurrentScreen}
        onSync={syncGarden}
      />;
    }

  } catch (renderError) {
    console.error("Render crash caught:", renderError);
    return (
      <div style={{ textAlign: 'center', padding: '50px', fontFamily: 'sans-serif' }}>
        <h2 style={{ color: '#b45309' }}>Something went wrong.</h2>
        <p>Please refresh the app or return home and try again.</p>
        <button onClick={() => window.location.reload()} style={{ padding: '10px 20px', cursor: 'pointer' }}>
          Refresh App
        </button>
      </div>
    );
  }

  return null;
}
 