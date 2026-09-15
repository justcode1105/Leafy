import { useState, useEffect } from 'react';
import './SettingsScreen.css';
import { t, LANGUAGES } from '../../i18n';

const AVATAR_OPTIONS = [
  'felix', 'luna', 'max', 'zoe', 'milo', 'ivy', 'leo', 'nova'
];

const buildAvatarUrl = (seed) => `/avatars/${seed || 'felix'}.svg`;

export default function SettingsScreen({ userName, userAvatar, setUserAvatar, setCurrentScreen, onStartTutorial, language, setLanguage }) {
  const [theme, setTheme] = useState(localStorage.getItem('leafy_theme') || 'light');
  const [selectedAvatar, setSelectedAvatar] = useState(userAvatar || 'felix');

  useEffect(() => {
    document.body.className = theme;
    localStorage.setItem('leafy_theme', theme);
  }, [theme]);

  useEffect(() => {
    const avatarSeed = selectedAvatar || 'felix';
    setUserAvatar(avatarSeed);
    localStorage.setItem('leafy_avatar', avatarSeed);
  }, [selectedAvatar, setUserAvatar]);

  return (
    <div className="settings-screen">
      <button className="back-button" onClick={() => setCurrentScreen('main')}>{t('back', language)}</button>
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
          {AVATAR_OPTIONS.map((seed) => (
            <button
              key={seed}
              type="button"
              className={`avatar-option ${selectedAvatar === seed ? 'selected' : ''}`}
              onClick={() => setSelectedAvatar(seed)}
              aria-label={`Select ${seed} avatar`}
              title={seed}
            >
              <img src={buildAvatarUrl(seed)} alt={`${seed} avatar`} />
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3>{t('appearance', language)}</h3>
        <button className={`theme-button ${theme === 'light' ? 'active' : ''}`} aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>{t('light_theme', language)}</button>
        <button className={`theme-button ${theme === 'dark' ? 'active' : ''}`} aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>{t('dark_theme', language)}</button>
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
    </div>
  );
}