import { useState, useEffect, useRef, useCallback, Suspense, lazy } from 'react';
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
import TriviaLeaderboardScreen from './components/Additional/TriviaLeaderboardScreen';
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
import AdminPanelScreen from './components/AdminPanelScreen';
import AdminAccessScreen from './components/AdminAccessScreen';
import { getAdminConfig, saveAdminConfig } from './services/adminConfig';
import { fetchGlobalAdminConfig, subscribeToGlobalAdminConfig } from './services/globalAdminConfig';

import { useHerbData } from './hooks/useHerbData';
import { useGardenSync } from './hooks/useGardenSync';
import { UserAPI } from './services/api.service';
import { getOfflineHerbList, searchOfflineHerbs } from './services/offlineData';
import { enqueueSyncItem, readSyncQueue } from './services/offlineSyncQueue';
import {
  loadGardenState,
  saveGardenState,
  loadGardenHistory,
  loadScanHistory,
  saveScanHistory,
  migrateLegacyStorage,
  requestPersistentStorage,
} from './services/gardenStorage';
import { createDefaultGardenState, createDefaultGarden, getGardenName } from './utils/gardenDefaults';
import {
  isKnownScreen,
  isTransientScreen,
  planBackNavigation,
  planNavigation,
} from './services/navigation';
import { readGoogleAuthState, readExplorationTrial, hasActiveExplorationTrial, refreshGoogleAccessToken } from './services/googleAuthService';
import { ensureDailyTriviaQuestions } from './services/triviaProgress';
import { createRecordId } from './hooks/useStableNow';
import { listenForDailyTriviaNotifications, syncDailyTriviaNotificationRegistration } from './services/triviaNotifications';

const getAppLanguage = () => {
  try {
    return localStorage.getItem('leafy_language') || 'en';
  } catch (error) {
    return 'en';
  }
};

const Garden3DPage = lazy(() => import('./components/Garden/Garden3DPage'));

const applyGlobalTheme = (theme) => {
  const safeTheme = theme === 'dark' ? 'dark' : 'light';
  document.body.className = safeTheme;
  localStorage.setItem('leafy_theme', safeTheme);
};

const isMobileAdminBlocked = () => {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(max-width: 768px)').matches || /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
};

// Writes the current screen into the browser history entry so a reload or a
// forward press resolves to the right screen. Defined outside the component
// because it only touches `window`.
const writeHistoryEntry = (screen, replace) => {
  if (typeof window === 'undefined') return;
  const entry = {
    ...(window.history.state && typeof window.history.state === 'object' ? window.history.state : {}),
    leafyAppScreen: screen,
  };
  if (replace) {
    window.history.replaceState(entry, '', window.location.href);
  } else {
    window.history.pushState(entry, '', window.location.href);
  }
};

// History entries are only ever created from event handlers, never during
// render. Use a random id so two saves in quick succession stay distinct.
const createHistoryEntryId = () => createRecordId();

function MaintenanceNotice({ enabled, message, maintenanceUntil }) {
  if (!enabled) return null;

  const scheduledReturn = maintenanceUntil ? new Date(maintenanceUntil) : null;
  const returnMessage = scheduledReturn && !Number.isNaN(scheduledReturn.getTime())
    ? ` Expected back by ${scheduledReturn.toLocaleString()}.`
    : '';

  return (
    <div className="maintenance-notice" role="status" aria-live="polite">
      <span><strong>Maintenance mode is active.</strong> {message}{returnMessage}</span>
    </div>
  );
}

export default function App() {
  const [currentScreen, setCurrentScreenState] = useState('splash');
  const currentScreenRef = useRef('splash');

  // The screen stack is the single source of truth for where Back goes. The
  // browser history mirrors it one-for-one, so the hardware Back button and
  // the in-app Back buttons always agree. `origin` remembers which screen
  // pushed which, for screens reachable from more than one parent.
  const screenStackRef = useRef(['splash']);
  const originRef = useRef({});

  const applyScreen = useCallback((screen, { replaceHistory = false } = {}) => {
    currentScreenRef.current = screen;
    setCurrentScreenState(screen);
    // Splash and loading are progress indicators, not places the user can be.
    // Leaving them out of the history stack is what stops Back from landing
    // on a spinner.
    if (!isTransientScreen(screen)) {
      writeHistoryEntry(screen, replaceHistory);
    }
  }, []);

  // Stable identity: every effect and child screen depends on this, so a new
  // function each render would re-run effects and defeat memoisation.
  const setCurrentScreen = useCallback((requestedScreen) => {
    const nextScreen = typeof requestedScreen === 'function'
      ? requestedScreen(currentScreenRef.current)
      : requestedScreen;

    const plan = planNavigation(screenStackRef.current, nextScreen, originRef.current);
    screenStackRef.current = plan.stack;
    originRef.current = plan.origin;

    if (plan.mode === 'none') {
      // Transient screens still render, they just never touch the stack.
      // Unknown screens are a bug; refuse rather than render nothing.
      if (isKnownScreen(nextScreen) && nextScreen !== currentScreenRef.current) {
        currentScreenRef.current = nextScreen;
        setCurrentScreenState(nextScreen);
      }
      return;
    }

    // 'push' gains a history entry; 'back' and 'reset' reuse the current one
    // so Back never has to walk past a duplicate.
    applyScreen(nextScreen, { replaceHistory: plan.mode !== 'push' });
  }, [applyScreen]);

  useEffect(() => {
    const handlePopState = () => {
      const parent = planBackNavigation(screenStackRef.current);
      if (!parent) {
        // Already at a root screen. Trap the press instead of letting the
        // browser leave the app and drop the user on a stale screen.
        writeHistoryEntry(currentScreenRef.current, true);
        return;
      }
      screenStackRef.current = screenStackRef.current.slice(0, -1);
      currentScreenRef.current = parent;
      setCurrentScreenState(parent);
      // The entry we just popped into is authoritative; keep it in sync so a
      // later reload or forward press resolves to the right screen.
      writeHistoryEntry(parent, true);
    };

    window.history.replaceState(
      { ...(window.history.state || {}), leafyAppScreen: currentScreenRef.current },
      '',
      window.location.href,
    );
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
  const [gardenSetupMode, setGardenSetupMode] = useState('garden');
  const [userName, setUserName] = useState('');
  const [userAvatar, setUserAvatar] = useState('felix');
  const [language, setLanguage] = useState(getAppLanguage);
  const [herbImage, setHerbImage] = useState(null);
  const [resultData, setResultData] = useState(null);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [offlineNotice, setOfflineNotice] = useState('');
  const [dailyTriviaNotice, setDailyTriviaNotice] = useState('');
  const [applyPwaUpdate, setApplyPwaUpdate] = useState(null);
  const [maintenanceMode, setMaintenanceMode] = useState(() => getAdminConfig().maintenanceMode);
  const [maintenanceMessage, setMaintenanceMessage] = useState(() => getAdminConfig().maintenanceMessage);
  const [maintenanceUntil, setMaintenanceUntil] = useState(() => getAdminConfig().maintenanceUntil);
  
  // DiseaseScreen specific
const [selectedFile, setSelectedFile] = useState(null);
const [isDiseaseLoading, setIsDiseaseLoading] = useState(false);
const [diseaseError, setDiseaseError] = useState('');
const [diseaseSections, setDiseaseSections] = useState(null);

// History for ResultsPanel
const [history, setHistory] = useState([]);
const [isHistoryLoading, setIsHistoryLoading] = useState(false);

  useEffect(() => {
    const handleUpdateAvailable = (event) => setApplyPwaUpdate(() => event.detail);
    window.addEventListener('leafy-pwa-update', handleUpdateAvailable);
    return () => window.removeEventListener('leafy-pwa-update', handleUpdateAvailable);
  }, []);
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
    if (['admin_gate', 'admin_panel'].includes(currentScreen) && isMobileAdminBlocked()) {
      setCurrentScreen('settings');
    }
  }, [currentScreen, setCurrentScreen]);

  useEffect(() => {
    let cancelled = false;

    // Adopt anything an older build left in localStorage before reading, so
    // the first screen a returning user sees is their real garden.
    const hydrateGarden = async () => {
      try {
        await migrateLegacyStorage();
        if (cancelled) return;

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

  // Ask the browser not to evict IndexedDB under storage pressure.
  useEffect(() => {
    requestPersistentStorage();
  }, []);

  const updateGarden = (newState) => {
    const normalized = normalizeGardenState(newState);
    setGardenState(normalized);

    saveGardenState(normalized);
    if (!navigator.onLine) {
      // Queue a pointer, not a copy: the flush re-reads the current garden, so
      // a long offline session cannot fill storage with stale snapshots.
      enqueueSyncItem({
        type: 'garden_sync',
        status: 'queued',
        gardenId: normalized?.gardens?.[normalized?.activeGardenIndex || 0]?.id || null,
        queuedGardenUpdatedAt: new Date().toISOString(),
      });
    }
  };

  // Garden sync with backend
  const { syncGarden, loadGardenFromServer } = useGardenSync(gardenState, updateGarden);

  // Online/Offline status
  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      setOfflineNotice('');
      const queued = await readSyncQueue();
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
    const { expiresAt } = readExplorationTrial();
    if (!expiresAt) return undefined;

    const expireTrial = () => {
      if (!readGoogleAuthState().accessToken && !hasActiveExplorationTrial()) {
        setUserName('');
        setCurrentScreen('onboarding');
      }
    };

    const remaining = expiresAt - Date.now();
    if (remaining <= 0) {
      expireTrial();
      return undefined;
    }

    const timer = setTimeout(expireTrial, remaining);
    return () => clearTimeout(timer);
  }, [currentScreen, setCurrentScreen]);

  useEffect(() => {
    const unsubscribeMessages = listenForDailyTriviaNotifications();
    return () => unsubscribeMessages?.();
  }, []);

  useEffect(() => {
    let midnightTimer;
    const refreshDailyBank = () => { void ensureDailyTriviaQuestions(); };
    const publishRetryTimer = window.setInterval(refreshDailyBank, 5 * 60 * 1000);
    const scheduleMidnightRefresh = () => {
      const now = new Date();
      const nextUtcMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) + 1000;
      midnightTimer = window.setTimeout(() => {
        refreshDailyBank();
        scheduleMidnightRefresh();
      }, Math.max(1000, nextUtcMidnight - Date.now()));
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') refreshDailyBank();
    };
    scheduleMidnightRefresh();
    window.addEventListener('focus', refreshDailyBank);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearTimeout(midnightTimer);
      window.clearInterval(publishRetryTimer);
      window.removeEventListener('focus', refreshDailyBank);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, []);

  useEffect(() => {
    const announceNewQuestions = () => {
      setDailyTriviaNotice('20 new Leafy trivia questions have been added for today.');
    };
    window.addEventListener('leafy-trivia-daily-available', announceNewQuestions);
    if (currentScreen === 'main') {
      void ensureDailyTriviaQuestions();
      void syncDailyTriviaNotificationRegistration();
    }
    return () => {
      window.removeEventListener('leafy-trivia-daily-available', announceNewQuestions);
    };
  }, [currentScreen]);

  useEffect(() => {
    let cancelled = false;

    fetchGlobalAdminConfig()
      .then((globalConfig) => {
        if (cancelled) return;
        saveAdminConfig(globalConfig);
        setMaintenanceMode(Boolean(globalConfig.maintenanceMode));
        setMaintenanceMessage(globalConfig.maintenanceMessage);
        setMaintenanceUntil(globalConfig.maintenanceUntil);
        applyGlobalTheme(globalConfig.defaultTheme);
        if (globalConfig.defaultLanguage) {
          localStorage.setItem('leafy_language', globalConfig.defaultLanguage);
          setLanguage(globalConfig.defaultLanguage);
        }
        window.dispatchEvent(new Event('leafy-admin-config-updated'));
      })
      .catch(() => {
        setMaintenanceMode(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const applyGlobalConfig = (globalConfig) => {
      saveAdminConfig(globalConfig);
      setMaintenanceMode(Boolean(globalConfig.maintenanceMode));
      setMaintenanceMessage(globalConfig.maintenanceMessage);
      setMaintenanceUntil(globalConfig.maintenanceUntil);
      applyGlobalTheme(globalConfig.defaultTheme);
      if (globalConfig.defaultLanguage) setLanguage(globalConfig.defaultLanguage);
      window.dispatchEvent(new Event('leafy-admin-config-updated'));
    };

    const unsubscribe = subscribeToGlobalAdminConfig(applyGlobalConfig);

    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('leafy_language', language);
    } catch (error) {
      console.warn('Could not save selected language', error);
    }
  }, [language]);

  // Load persisted user session so the PWA does not force sign-in on every launch.
  useEffect(() => {
    const landingScreen = new URLSearchParams(window.location.search).get('screen') === 'trivia' ? 'trivia' : 'main';
    const timer = setTimeout(async () => {
      try {
        const { accessToken, refreshToken, username, avatar, user, expiresAt } = readGoogleAuthState();
        const cachedName = localStorage.getItem('leafy_username') || username;
        const cachedAvatar = localStorage.getItem('leafy_avatar') || avatar || 'felix';

        if (refreshToken) {
          try {
            const renewedToken = await refreshGoogleAccessToken();
            if (renewedToken) {
              const refreshedUser = readGoogleAuthState();
              setUserName(refreshedUser.username || cachedName || user?.name || 'Leafy Explorer');
              setUserAvatar(refreshedUser.avatar || cachedAvatar || 'felix');
              setCurrentScreen(landingScreen);
              return;
            }
          } catch (error) {
            console.warn('Could not refresh stored Google session:', error);
          }
        }

        if (accessToken && expiresAt > Date.now()) {
          setUserName(cachedName || user?.name || 'Leafy Explorer');
          setUserAvatar(cachedAvatar);
          setCurrentScreen(landingScreen);
          return;
        }

        if (hasActiveExplorationTrial()) {
          setUserName(cachedName || user?.name || 'Leafy Explorer');
          setUserAvatar(cachedAvatar);
          setCurrentScreen(landingScreen);
        } else {
          setUserAvatar(cachedAvatar);
          setCurrentScreen('onboarding');
        }
      } catch (err) {
        console.warn('LocalStorage access blocked:', err);
        setCurrentScreen('onboarding');
      }
    }, 6000);
    return () => clearTimeout(timer);
  }, [setCurrentScreen]);

  useEffect(() => {
  const loadHistory = async () => {
    setIsHistoryLoading(true);
    try {
      // Scan and garden history are separate records; show both, as the
      // history screen does.
      const [scans, gardenEntries] = await Promise.all([
        loadScanHistory(),
        loadGardenHistory(),
      ]);
      setHistory([...scans, ...gardenEntries].sort(
        (a, b) => new Date(b.date || b.timestamp || 0) - new Date(a.date || a.timestamp || 0)
      ));
    } catch (e) {
      console.warn('Could not load history', e);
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
        setResultData({ identificationError: 'You are offline. Connect to the internet to identify this plant with the AI service.' });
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
      setResultData({ identificationError: error.message || 'Gemini could not complete this identification.' });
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
    const result = await identifyHerb(selectedFile, language, 'disease');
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
      const existing = await loadScanHistory();
      const newEntry = {
        ...result,
        timestamp: new Date().toISOString(),
        id: createHistoryEntryId()
      };
      const history = [newEntry, ...existing];
      await saveScanHistory(history);

      if (!navigator.onLine) {
        enqueueSyncItem({ type: 'history_sync', status: 'queued', entryId: newEntry.id });
        return;
      }
      
      if (isOnline) {
        try {
          await UserAPI.updateProfile({ history: history });
        } catch (syncError) {
          console.warn('Could not sync history to server right now; it will retry later.', syncError);
          enqueueSyncItem({ type: 'history_sync', status: 'retry', entryId: newEntry.id });
        }
      }
    } catch (error) {
      console.error('Failed to save history:', error);
    }
  };

  const renderScreen = () => {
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
    if (currentScreen === 'admin_gate') {
      return <AdminAccessScreen setCurrentScreen={setCurrentScreen} language={language} />;
    }
    if (currentScreen === 'admin_panel') {
      return <AdminPanelScreen setCurrentScreen={setCurrentScreen} language={language} />;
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
    if (currentScreen === 'trivia_leaderboard') {
      return <TriviaLeaderboardScreen setCurrentScreen={setCurrentScreen} />;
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
    };

  return (
    <>
      <MaintenanceNotice enabled={maintenanceMode} message={maintenanceMessage} maintenanceUntil={maintenanceUntil} />
      {applyPwaUpdate && <div className="farm-update-banner" role="status"><span>A Leafy update is ready.</span><button type="button" onClick={() => applyPwaUpdate(true)}>Reload to update</button><button type="button" aria-label="Dismiss update notice" onClick={() => setApplyPwaUpdate(null)}>×</button></div>}
      {dailyTriviaNotice && (
        <div role="status" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, padding: '10px 16px', background: 'var(--primary-green)', color: '#fff' }}>
          <span>{dailyTriviaNotice}</span>
          <button type="button" onClick={() => { setDailyTriviaNotice(''); setCurrentScreen('trivia'); }} style={{ border: 0, borderRadius: 8, padding: '7px 12px', cursor: 'pointer' }}>Play now</button>
          <button type="button" aria-label="Dismiss new trivia notice" onClick={() => setDailyTriviaNotice('')} style={{ border: 0, background: 'transparent', color: 'inherit', fontSize: 20, cursor: 'pointer' }}>×</button>
        </div>
      )}
      {renderScreen()}
    </>
  );
}
 