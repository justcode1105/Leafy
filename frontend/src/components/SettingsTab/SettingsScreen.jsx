import { useState, useEffect } from 'react';
import './SettingsScreen.css';
import { t, LANGUAGES } from '../../i18n';
import { getAdminConfig, buildAvatarUrl } from '../../services/adminConfig';

const isDesktopAdminAccess = () => {
  if (typeof window === 'undefined') return true;
  return !window.matchMedia('(max-width: 768px)').matches;
};

export default function SettingsScreen({ userName, userAvatar, setUserAvatar, setCurrentScreen, onStartTutorial, language, setLanguage }) {
  const [theme, setTheme] = useState(localStorage.getItem('leafy_theme') || 'light');
  const [selectedAvatar, setSelectedAvatar] = useState(userAvatar || 'felix');
  const [avatarOptions, setAvatarOptions] = useState(() => getAdminConfig().avatars);
  const [showAdminAccess, setShowAdminAccess] = useState(isDesktopAdminAccess());

  useEffect(() => {
    const refreshGlobalAvatars = () => setAvatarOptions(getAdminConfig().avatars);
    refreshGlobalAvatars();
    window.addEventListener('leafy-admin-config-updated', refreshGlobalAvatars);
    return () => window.removeEventListener('leafy-admin-config-updated', refreshGlobalAvatars);
  }, []);

  useEffect(() => {
    document.body.className = theme;
    localStorage.setItem('leafy_theme', theme);
  }, [theme]);

  useEffect(() => {
    const avatarSeed = selectedAvatar || 'felix';
    setUserAvatar(avatarSeed);
    localStorage.setItem('leafy_avatar', avatarSeed);
  }, [selectedAvatar, setUserAvatar]);

  useEffect(() => {
    const handleResize = () => setShowAdminAccess(isDesktopAdminAccess());
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const handleAdminShortcut = (event) => {
      if (event.ctrlKey && event.altKey && event.key.toLowerCase() === 'a') {
        setCurrentScreen('admin_gate');
      }
    };

    window.addEventListener('keydown', handleAdminShortcut);
    return () => window.removeEventListener('keydown', handleAdminShortcut);
  }, [setCurrentScreen]);

  return (
    <div className="settings-screen">
      <button className="back-button app-back-button" onClick={() => setCurrentScreen('main')}>{t('back', language)}</button>
      <h2>{t('settings', language)}</h2>

      <section className="profile-section">
        <div className="profile-summary">
          <img src={buildAvatarUrl(selectedAvatar)} alt="Selected avatar" className="profile-avatar" />
          <div>
            <h3>{t('profile', language)}</h3>
            <p>{userName || t('explorer', language)}</p>
          </div>
        </div>
      </section>

      <section>
        <h3>{t('language', language)}</h3>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {Object.entries(LANGUAGES).map(([code, label]) => (
            <button
              key={code}
              type="button"
              className={`theme-button ${language === code ? 'active' : ''}`}
              onClick={() => setLanguage(code)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3>{t('avatar', language)}</h3>
        <div className="avatar-picker avatar-picker-grid" aria-label="Choose profile avatar">
          {avatarOptions.map((avatar) => {
            const avatarId = avatar.id || avatar.name || 'felix';
            return (
              <button
                key={avatarId}
                type="button"
                className={`avatar-option ${selectedAvatar === avatarId ? 'selected' : ''}`}
                onClick={() => setSelectedAvatar(avatarId)}
                aria-label={`Select ${avatar.name || avatarId} avatar`}
                title={avatar.name || avatarId}
              >
                <img src={buildAvatarUrl(avatarId)} alt={`${avatar.name || avatarId} avatar`} />
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h3>{t('appearance', language)}</h3>
        <label className="theme-toggle">
          <span>{theme === 'dark' ? t('dark_theme', language) : t('light_theme', language)}</span>
          <input
            type="checkbox"
            checked={theme === 'dark'}
            onChange={(event) => setTheme(event.target.checked ? 'dark' : 'light')}
            aria-label={t('appearance', language)}
          />
          <span className="theme-toggle-track" aria-hidden="true">
            <span className="theme-toggle-thumb" />
          </span>
        </label>
      </section>

      <section>
        <button onClick={onStartTutorial}>{t('view_tutorial', language)}</button>
      </section>

      <section>
        <button onClick={() => setCurrentScreen('about')}>{t('about_leafy', language)}</button>
      </section>

      <section>
        <button onClick={() => setCurrentScreen('assistance')}>{t('request_assistance', language)}</button>
      </section>

      {showAdminAccess && (
        <section>
          <div className="admin-trigger-wrapper">
            <button
              type="button"
              className="admin-trigger"
              onClick={() => setCurrentScreen('admin_gate')}
              aria-label="Hidden admin access"
              title="Admin access"
            >
              admin
            </button>
          </div>
        </section>
      )}
    </div>
  );
}