import React, { useState, useEffect, useCallback } from 'react';
import './styles/MainScreen.css';
import WeatherWidget from './Garden/WeatherWidget';
import logo1 from '../assets/logo.png';
import settingsIcon from '../assets/settings.png';
import exitIcon from '../assets/exit.png';
import recentScansIcon from '../assets/recent-scans.png';
import herbTriviaIcon from '../assets/herb-trivia.png';
import herbPricesIcon from '../assets/herb-prices.png';
import diseaseDetectionIcon from '../assets/disease-detection.png';
import insightsButtonIcon from '../assets/insights-button.png';
import aiAssistantIcon from '../assets/ai-assistant.png';
import { loadScanHistory } from '../services/gardenStorage';
import { calculatePlantGrowth } from '../utils/plantGrowth';
import InstallAppButton from './InstallAppButton';
import { t } from '../i18n';
import { getWateringStatus, isRainLikely } from '../utils/plantCare';
import { clearGoogleAuth } from '../services/googleAuthService';
import { getAdminConfig, buildAvatarUrl } from '../services/adminConfig';

export default function MainScreen({ userName, userAvatar, setUserName, setUserAvatar, setHerbImage, setCurrentScreen, gardenState, language = 'en' }) {
  const [activeSlide, setActiveSlide] = useState(0);
  const [history, setHistory] = useState([]);
  const [game, setGame] = useState([]);
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const [weather, setWeather] = useState(null);
  const [heroHerbs, setHeroHerbs] = useState(() => getAdminConfig().slides);

  const handleWeatherChange = useCallback((data) => setWeather(data), []);

  useEffect(() => {
    const refreshGlobalContent = () => setHeroHerbs(getAdminConfig().slides);
    refreshGlobalContent();
    window.addEventListener('leafy-admin-config-updated', refreshGlobalContent);
    return () => window.removeEventListener('leafy-admin-config-updated', refreshGlobalContent);
  }, []);

  // Garden Calculations
  const allGardenPlants = Array.isArray(gardenState?.gardens)
    ? gardenState.gardens.flatMap((garden) => garden?.plants || [])
    : Array.isArray(gardenState?.plants)
      ? gardenState.plants
      : [];

  const activePlants = allGardenPlants.length;
  // Observed rain or a high-confidence forecast. Either way the user should not
  // be prompted to water, and should not be asked for notification permission.
  const rainExpected = isRainLikely(weather);
  const plantsDueForWatering = rainExpected
    ? []
    : allGardenPlants.filter((plant) => getWateringStatus(plant, currentTime, weather).due);
  const gardenGrowth = activePlants > 0
    ? allGardenPlants.reduce((sum, plant) => sum + calculatePlantGrowth(plant).progress, 0) / activePlants
    : 0;
    
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (gardenGrowth / 100) * circumference;

  useEffect(() => {
    // Read through the shared store; this used to read a localStorage key that
    // nothing wrote any more, so recent scans always came back empty.
    loadScanHistory().then((saved) => setHistory(saved.slice(0, 4)));
  }, []);

  useEffect(() => {
    const refreshTimer = setInterval(() => setCurrentTime(Date.now()), 60 * 1000);
    return () => clearInterval(refreshTimer);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;

    // Rain is an explicit reason not to prompt. `plantsDueForWatering` already
    // excludes rain-suppressed plants, but the guard below keeps the intent
    // obvious and also prevents a permission prompt during rain.
    if (rainExpected) return;

    if (!plantsDueForWatering.length) return;

    const duePlantNames = plantsDueForWatering
      .map((plant) => plant.name || 'Unnamed plant')
      .sort()
      .join('|');
    const notificationKey = `${new Date(currentTime).toISOString().slice(0, 10)}:${duePlantNames}`;
    if (localStorage.getItem('leafy_last_watering_notification') === notificationKey) return;

    const showNotification = () => {
      new Notification(t('watering_notification_title', language), {
        body: `${duePlantNames.replaceAll('|', ', ')} ${t('watering_notification_body', language)}`,
        tag: 'leafy-watering-due'
      });
      localStorage.setItem('leafy_last_watering_notification', notificationKey);
    };

    if (Notification.permission === 'granted') {
      showNotification();
    } else if (Notification.permission === 'default') {
      Notification.requestPermission().then((permission) => {
        if (permission === 'granted') showNotification();
      }).catch(() => {});
    }
  }, [plantsDueForWatering, currentTime, language, rainExpected]);

  useEffect(() => {
    const interval = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % (heroHerbs.length || 1));
    }, 4000);
    return () => clearInterval(interval);
  }, [heroHerbs.length]);

  const handleFileDrop = (e) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      setHerbImage(e.dataTransfer.files[0]);
      setCurrentScreen('loading');
    }
  };

  const handleFileSelect = (e) => {
    if (e.target.files && e.target.files[0]) {
      setHerbImage(e.target.files[0]);
      setCurrentScreen('loading');
    }
  };

  return (
    <div className="main-app-container">
      <header className="app-header">
        <div className="header-brand">
          <span className="brand-icon"><img src={logo1} alt="Leafy Logo" className='brand-icon1'/></span>
        </div>
        <div className="header-actions">
          <div className="user-badge">
            <img src={buildAvatarUrl(userAvatar || 'felix')} alt="User avatar" className="user-avatar" />
            <span className="welcome-badge">{t('hi', language)} {userName || t('explorer', language)}</span>
          </div>
          <InstallAppButton />
          <button className="icon-btn" onClick={() => setCurrentScreen('settings')} title={t('settings', language)}><img src={settingsIcon} alt={t('settings', language)} className='icon-img'/></button>
          <button className="icon-btn logout-btn" onClick={() => { clearGoogleAuth(); localStorage.removeItem('leafy_username'); localStorage.removeItem('leafy_avatar'); setUserName(''); setUserAvatar('felix'); setCurrentScreen('onboarding'); }} title={t('sign_out', language)}><img src={exitIcon} alt={t('sign_out', language)} className='icon-img'/></button>
        </div>
      </header>

      <section className="slideshow-section">
        <div className="slideshow-container">
          {heroHerbs.map((herb, idx) => (
            <div 
              key={herb.id || `${herb.name}-${idx}`} 
              className={`slide-card ${idx === activeSlide ? 'active' : ''}`}
              style={{ backgroundImage: `linear-gradient(rgba(0,0,0,0.2), rgba(0,0,0,0.7)), url(${herb.image || herb.img})` }}
            >
              <div className="slide-content">
                <span className="slide-tag">{t('herb_spotlight', language)}</span>
                <h2>{herb.name}</h2>
                <p>{herb.use}</p>
              </div>
            </div>
          ))}
          <div className="slide-dots">
            {heroHerbs.map((_, idx) => (
              <button 
                key={idx} 
                className={`dot ${idx === activeSlide ? 'active-dot' : ''}`}
                onClick={() => setActiveSlide(idx)}
              />
            ))}
          </div>
        </div>
      </section>

      {plantsDueForWatering.length > 0 && (
        <section className="watering-alert" role="alert" aria-live="polite">
          <div>
            <strong>{t('watering_due_title', language)}</strong>
            <span>
              {plantsDueForWatering.length} {t('watering_due_description', language)}
            </span>
          </div>
          <button type="button" onClick={() => setCurrentScreen('garden_dashboard')}>
            {t('open_garden', language)}
          </button>
        </section>
      )}

      {plantsDueForWatering.length > 0 && (
        <section className="watering-alert" role="alert" aria-live="polite">
          <div>
            <strong>{t('watering_due_title', language)}</strong>
            <span>
              {plantsDueForWatering.length} {t('watering_due_description', language)}
            </span>
          </div>
          <button type="button" onClick={() => setCurrentScreen('garden_dashboard')}>
            {t('open_garden', language)}
          </button>
        </section>
      )}

      <main className="dashboard-main">
        <div className="dashboard-card">
          <div 
            className="dropzone-box"
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleFileDrop}
          >
            <div className="upload-icon-wrapper">
              <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                <polyline points="17 8 12 3 7 8"></polyline>
                <line x1="12" y1="3" x2="12" y2="15"></line>
              </svg>
            </div>
            <h3>{t('drag_drop_photo', language)}</h3>
            <span className="or-text">{t('or', language)}</span>
            <label className="browse-btn">
              {t('browse_files', language)}
              <input type="file" accept="image/*" onChange={handleFileSelect} hidden />
            </label>
            <button className="camera-trigger-btn" onClick={() => setCurrentScreen('camera')}>
              {t('open_live_camera', language)}
            </button>
            <span className="supported-formats">{t('supported_formats', language)}</span>
          </div>

          <div className="recent-files-panel">
            <div 
              className="garden-summary-widget"
              onClick={() => setCurrentScreen('garden_dashboard')}
            >
              <div className="garden-summary-main">
                <svg className="garden-summary-ring" width="60" height="60" viewBox="0 0 60 60" aria-label="Garden growth">
                  <circle cx="30" cy="30" r={radius} fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth="6" />
                  <circle cx="30" cy="30" r={radius} fill="none" stroke="#4CAF50" strokeWidth="6" 
                    strokeDasharray={circumference} strokeDashoffset={strokeDashoffset} 
                    strokeLinecap="round" transform="rotate(-90 30 30)" 
                    style={{ transition: 'stroke-dashoffset 0.8s ease' }} 
                  />
                  <text x="30" y="35" textAnchor="middle" fontSize="14" fontWeight="bold" fill="#2e7d32">
                    {Math.round(gardenGrowth)}%
                  </text>
                </svg>
                <div className="garden-summary-copy">
                  <h3>{t('garden', language)}</h3>
                  <p>
                    {activePlants === 0 ? t('tap_to_start_planting', language) : `${activePlants} ${t('active_plants', language)}`}
                  </p>
                </div>
              </div>
              <div className="garden-summary-weather">
                <WeatherWidget onWeatherChange={handleWeatherChange} />
              </div>
            </div>

            <div className="quick-actions-grid">
              <button className="quick-action-card" onClick={() => setCurrentScreen('history')}>
                <img src={recentScansIcon} alt="Recent scans" className="quick-action-icon" />
                <span className="quick-action-label">{t('recent_scans', language)}</span>
              </button>

              <button className="quick-action-card" onClick={() => setCurrentScreen('trivia')}>
                <img src={herbTriviaIcon} alt="Herb trivia" className="quick-action-icon" />
                <span className="quick-action-label">{t('herb_trivia', language)}</span>
              </button>

              <button className="quick-action-card" onClick={() => setCurrentScreen('herb_prices')}>
                <img src={herbPricesIcon} alt="Herb prices" className="quick-action-icon" />
                <span className="quick-action-label">{t('herb_prices', language)}</span>
              </button>

              <button className="quick-action-card" onClick={() => setCurrentScreen('disease_module')}>
                <img src={diseaseDetectionIcon} alt="Disease detection" className="quick-action-icon" />
                <span className="quick-action-label">{t('disease_detection', language)}</span>
              </button>

            </div>
          </div>
        </div>
      </main>

      <div className="floating-action-stack">
        <button
          type="button"
          className="garden-insights-fab"
          onClick={() => setCurrentScreen('garden_insights')}
          aria-label="Open garden insights"
          title="Garden insights"
        >
          <img src={insightsButtonIcon} alt="Garden insights" className="garden-insights-fab-image" />
        </button>

        <button
          type="button"
          className="ai-chatbot-fab"
          onClick={() => setCurrentScreen('ai_chatbot')}
          aria-label="Open AI chatbot"
          title="AI assistant"
        >
          <img src={aiAssistantIcon} alt="AI assistant" className="ai-chatbot-fab-image" />
        </button>
      </div>
    </div>
  );
}