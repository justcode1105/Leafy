import { useEffect, useState } from 'react';
import './AdminPanelScreen.css';
import {
  getAdminConfig,
  saveAdminConfig,
  resetAdminConfig,
  buildAvatarUrl,
  exportAdminConfig,
  importAdminConfigFromFile,
  getAdminPassword,
  setAdminPassword
} from '../services/adminConfig';
import { fetchGlobalAdminConfig, saveGlobalAdminConfig } from '../services/globalAdminConfig';

const createEmptySlide = () => ({
  id: `slide-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
  name: 'New spotlight',
  image: 'https://images.unsplash.com/photo-1466692476868-aef1dfb1e735?w=1200&auto=format&fit=crop&q=80',
  use: 'Add a short description for this feature.'
});

const createEmptyAvatar = () => ({
  id: `avatar-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
  name: 'New avatar',
  image: '/avatars/felix.svg'
});

export default function AdminPanelScreen({ setCurrentScreen, language = 'en' }) {
  const [config, setConfig] = useState(() => getAdminConfig());
  const [adminPassword, setAdminPasswordValue] = useState(getAdminPassword());
  const [passwordStatus, setPasswordStatus] = useState('');
  const [activeSection, setActiveSection] = useState('overview');
  const [serverStatus, setServerStatus] = useState('checking');
  const [isSaving, setIsSaving] = useState(false);
  const [contentSearch, setContentSearch] = useState('');
  const totalSlides = config.slides?.length || 0;
  const totalAvatars = config.avatars?.length || 0;
  const themeLabel = config.defaultTheme === 'dark' ? 'Dark' : 'Light';
  const normalizedContentSearch = contentSearch.trim().toLowerCase();
  const filteredSlides = config.slides
    .map((slide, index) => ({ slide, index }))
    .filter(({ slide }) => !normalizedContentSearch || `${slide.name} ${slide.use}`.toLowerCase().includes(normalizedContentSearch));
  const filteredAvatars = config.avatars
    .map((avatar, index) => ({ avatar, index }))
    .filter(({ avatar }) => !normalizedContentSearch || `${avatar.name} ${avatar.id}`.toLowerCase().includes(normalizedContentSearch));

  const reloadGlobalConfig = async () => {
    setServerStatus('checking');
    try {
      const globalConfig = await fetchGlobalAdminConfig();
      setConfig(saveAdminConfig(globalConfig));
      setServerStatus('online');
      window.dispatchEvent(new Event('leafy-admin-config-updated'));
      setPasswordStatus('Global configuration refreshed.');
    } catch (error) {
      setServerStatus('offline');
      setPasswordStatus(`Global configuration is unavailable: ${error.message}`);
    }
  };

  useEffect(() => {
    reloadGlobalConfig();
  }, []);

  const updateAppName = (value) => setConfig((current) => ({ ...current, appName: value }));

  const applyTheme = (theme) => {
    const safeTheme = theme === 'dark' ? 'dark' : 'light';
    setConfig((current) => ({ ...current, defaultTheme: safeTheme }));
    localStorage.setItem('leafy_theme', safeTheme);
    document.body.className = safeTheme;
  };

  const navigateToSection = (sectionId) => {
    setActiveSection(sectionId);
    document.getElementById(`admin-${sectionId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const updateSlide = (index, field, value) => {
    setConfig((current) => ({
      ...current,
      slides: current.slides.map((slide, slideIndex) => {
        if (slideIndex !== index) return slide;
        return { ...slide, [field]: value };
      })
    }));
  };

  const addSlide = () => {
    setConfig((current) => ({
      ...current,
      slides: [...current.slides, createEmptySlide()]
    }));
  };

  const removeSlide = (index) => {
    setConfig((current) => ({
      ...current,
      slides: current.slides.filter((_, slideIndex) => slideIndex !== index)
    }));
  };

  const updateAvatar = (index, field, value) => {
    setConfig((current) => ({
      ...current,
      avatars: current.avatars.map((avatar, avatarIndex) => {
        if (avatarIndex !== index) return avatar;
        return { ...avatar, [field]: value };
      })
    }));
  };

  const addAvatar = () => {
    setConfig((current) => ({
      ...current,
      avatars: [...current.avatars, createEmptyAvatar()]
    }));
  };

  const removeAvatar = (index) => {
    setConfig((current) => ({
      ...current,
      avatars: current.avatars.filter((_, avatarIndex) => avatarIndex !== index)
    }));
  };

  const saveChanges = async () => {
    setIsSaving(true);
    try {
      const globalConfig = await saveGlobalAdminConfig(config, getAdminPassword());
      setConfig(saveAdminConfig(globalConfig));
      setServerStatus('online');
      window.dispatchEvent(new Event('leafy-admin-config-updated'));
    } catch (error) {
      setServerStatus('offline');
      setPasswordStatus(`Global save failed: ${error.message}`);
      setIsSaving(false);
      return;
    }

    if (config.defaultTheme) {
      const safeTheme = config.defaultTheme === 'dark' ? 'dark' : 'light';
      localStorage.setItem('leafy_theme', safeTheme);
      document.body.className = safeTheme;
    }

    if (config.defaultLanguage) {
      localStorage.setItem('leafy_language', config.defaultLanguage);
    }
    setPasswordStatus('Published globally. All users will receive these settings.');
    setIsSaving(false);
  };

  const resetChanges = () => {
    const nextConfig = resetAdminConfig();
    setConfig(nextConfig);
  };

  const handlePasswordChange = () => {
    const nextPassword = setAdminPassword(adminPassword);
    setAdminPasswordValue(nextPassword);
    setPasswordStatus('Admin password updated.');
  };

  const clearLocalData = async () => {
    const confirmed = window.confirm('Clear local Leafy data for this device? Global admin configuration will not be changed.');
    if (!confirmed) return;

    localStorage.removeItem('leafy_garden');
    localStorage.removeItem('leafy_history');
    localStorage.removeItem('leafy_avatar');
    localStorage.removeItem('leafy_theme');
    localStorage.removeItem('leafy_language');

    setAdminPasswordValue(getAdminPassword());
    try {
      const globalConfig = await fetchGlobalAdminConfig();
      setConfig(saveAdminConfig(globalConfig));
      setPasswordStatus('Local app data reset. Global configuration was preserved.');
    } catch (error) {
      setPasswordStatus(`Local data reset, but global configuration could not be reloaded: ${error.message}`);
    }
  };

  const duplicateLastSlide = () => {
    setConfig((current) => {
      const lastSlide = current.slides[current.slides.length - 1];
      if (!lastSlide) return current;
      return {
        ...current,
        slides: [...current.slides, { ...lastSlide, id: `slide-${Date.now()}`, name: `${lastSlide.name} copy` }]
      };
    });
  };

  const loadDemoContent = () => {
    const demoConfig = resetAdminConfig();
    setConfig(demoConfig);
    setPasswordStatus('Demo content loaded.');
  };

  const syncDefaultAppPreferences = () => {
    const safeTheme = config.defaultTheme === 'dark' ? 'dark' : 'light';
    if (config.defaultTheme) localStorage.setItem('leafy_theme', safeTheme);
    if (config.defaultLanguage) localStorage.setItem('leafy_language', config.defaultLanguage);
    document.body.className = safeTheme;
    setPasswordStatus('Default app preferences synced.');
  };

  const handleSlideImageUpload = async (event, index) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      updateSlide(index, 'image', String(reader.result || ''));
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  const handleAvatarImageUpload = async (event, index) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      updateAvatar(index, 'image', String(reader.result || ''));
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  const handleImport = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const imported = await importAdminConfigFromFile(file);
      const savedConfig = await saveGlobalAdminConfig(imported, getAdminPassword());
      setConfig(saveAdminConfig(savedConfig));
      window.dispatchEvent(new Event('leafy-admin-config-updated'));
      setPasswordStatus('Imported configuration saved for all users.');
    } catch (error) {
      setPasswordStatus(error?.message || 'Unable to import global config.');
    }
    event.target.value = '';
  };

  return (
    <div className="admin-panel-screen">
      <div className="admin-panel-header">
        <button type="button" className="back-button app-back-button" onClick={() => setCurrentScreen('settings')}>
          Back
        </button>
        <div>
          <p className="eyebrow">Leafy admin</p>
          <h2>Manage PWA content</h2>
        </div>
        <div className={`admin-connection-status ${serverStatus}`} role="status">
          <span className="connection-status-do" aria-hidden="true" />
          {serverStatus === 'online' ? 'Global server connected' : serverStatus === 'offline' ? 'Global server offline' : 'Checking global server'}
        </div>
      </div>

      <div className="admin-panel-shell">
        <aside className="admin-panel-sidebar">
          <div className="sidebar-brand">
            
            <div>
              <strong>Leafy</strong>
              <small>Admin console</small>
            </div>
          </div>

          <nav className="sidebar-nav" aria-label="Admin sections">
            <button type="button" className={`nav-pill ${activeSection === 'overview' ? 'active' : ''}`} onClick={() => navigateToSection('overview')}>Overview</button>
            <button type="button" className={`nav-pill ${activeSection === 'content' ? 'active' : ''}`} onClick={() => navigateToSection('content')}>Content</button>
            <button type="button" className={`nav-pill ${activeSection === 'appearance' ? 'active' : ''}`} onClick={() => navigateToSection('appearance')}>Appearance</button>
            <button type="button" className={`nav-pill ${activeSection === 'security' ? 'active' : ''}`} onClick={() => navigateToSection('security')}>Security</button>
          </nav>

        </aside>

        <div className="admin-panel-content">
          <section id="admin-overview" className="admin-panel-card">
            <h3>General app settings</h3>
            <label className="field-label">
              App name
              <input
                type="text"
                value={config.appName || ''}
                onChange={(event) => updateAppName(event.target.value)}
                placeholder="Leafy"
              />
            </label>

            <div className="status-grid">
              <div className="mini-stat-card">
                <span className="mini-stat-label">Slides</span>
                <strong>{totalSlides}</strong>
              </div>
              <div className="mini-stat-card">
                <span className="mini-stat-label">Avatars</span>
                <strong>{totalAvatars}</strong>
              </div>
              <div className="mini-stat-card">
                <span className="mini-stat-label">Theme</span>
                <strong>{themeLabel}</strong>
              </div>
              <div className="mini-stat-card">
                <span className="mini-stat-label">Mode</span>
                <strong>{config.maintenanceMode ? 'Maintenance' : 'Live'}</strong>
              </div>
            </div>

            <label className="field-label">
              App tagline
              <input
                type="text"
                value={config.appDescription || ''}
                onChange={(event) => setConfig((current) => ({ ...current, appDescription: event.target.value }))}
                placeholder="Smart plant guidance for everyday growing."
              />
            </label>

            <div className="two-column-grid">
              <div className="field-label">
                <span>Default theme</span>
                <div className="toggle-group" role="group" aria-label="Default theme">
                  <button
                    type="button"
                    className={`toggle-button ${config.defaultTheme !== 'dark' ? 'active' : ''}`}
                    onClick={() => applyTheme('light')}
                  >
                    Light
                  </button>
                  <button
                    type="button"
                    className={`toggle-button ${config.defaultTheme === 'dark' ? 'active' : ''}`}
                    onClick={() => applyTheme('dark')}
                  >
                    Dark
                  </button>
                </div>
              </div>

              <label className="field-label">
                Default language
                <select
                  value={config.defaultLanguage || 'en'}
                  onChange={(event) => setConfig((current) => ({ ...current, defaultLanguage: event.target.value }))}
                >
                  <option value="en">English</option>
                  <option value="zu">Zulu</option>
                  <option value="xh">Xhosa</option>
                  <option value="sn">Shona</option>
                  <option value="fr">French</option>
                  <option value="es">Spanish</option>
                </select>
              </label>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={Boolean(config.maintenanceMode)}
                onChange={(event) => setConfig((current) => ({ ...current, maintenanceMode: event.target.checked }))}
              />
              Enable maintenance mode
            </label>

            <label className="field-label maintenance-message-field">
              Maintenance announcement
              <textarea
                rows="2"
                maxLength="180"
                value={config.maintenanceMessage || ''}
                onChange={(event) => setConfig((current) => ({ ...current, maintenanceMessage: event.target.value }))}
                placeholder="Tell users what is happening while maintenance mode is active."
              />
            </label>

            <div className="maintenance-window-row">
              <label className="field-label">
                Expected return time
                <input
                  type="datetime-local"
                  value={config.maintenanceUntil || ''}
                  onChange={(event) => setConfig((current) => ({ ...current, maintenanceUntil: event.target.value }))}
                />
              </label>
              <button
                type="button"
                className="secondary-button clear-window-button"
                onClick={() => setConfig((current) => ({ ...current, maintenanceUntil: '' }))}
              >
                Clear schedule
              </button>
            </div>

            <div className="admin-actions-row">
              <button type="button" className="primary-button" onClick={saveChanges} disabled={isSaving}>
                {isSaving ? 'Publishing...' : 'Publish changes'}
              </button>
              <button type="button" className="secondary-button" onClick={resetChanges}>Reset defaults</button>
              <button type="button" className="secondary-button" onClick={reloadGlobalConfig}>Refresh from server</button>
              <button type="button" className="secondary-button" onClick={exportAdminConfig}>Export config</button>
              <label className="secondary-button upload-button">
                Import config
                <input type="file" accept="application/json" onChange={handleImport} hidden />
              </label>
            </div>
          </section>

          <section id="admin-security" className="admin-panel-card">
            <h3>Admin security</h3>
            <label className="field-label">
              Change admin password
              <input
                type="password"
                value={adminPassword}
                onChange={(event) => setAdminPasswordValue(event.target.value)}
                placeholder="Set a new admin password"
              />
            </label>
            <div className="admin-actions-row">
              <button type="button" className="primary-button" onClick={handlePasswordChange}>Save password</button>
            </div>
            {passwordStatus && <p className="admin-status-message">{passwordStatus}</p>}
          </section>

          <section id="admin-security-tools" className="admin-panel-card danger-zone">
            <div className="section-header-row">
              <h3>Danger zone</h3>
            </div>
            <p className="danger-zone-copy">These actions affect the app state on this device and should be used carefully.</p>
            <div className="admin-actions-row">
              <button type="button" className="danger-button" onClick={clearLocalData}>Clear local data</button>
            </div>
          </section>

          <section id="admin-appearance" className="admin-panel-card">
            <div className="section-header-row">
              <h3>Quick actions</h3>
            </div>
            <div className="admin-actions-row">
              <button type="button" className="secondary-button" onClick={duplicateLastSlide}>Duplicate last slide</button>
              <button type="button" className="secondary-button" onClick={loadDemoContent}>Load demo content</button>
              <button type="button" className="secondary-button" onClick={syncDefaultAppPreferences}>Sync defaults</button>
              <button type="button" className="secondary-button" onClick={() => setCurrentScreen('main')}>Preview app</button>
            </div>
          </section>

          <section id="admin-content" className="admin-panel-card">
            <div className="section-header-row">
              <h3>Hero slideshow</h3>
              <button type="button" className="secondary-button" onClick={addSlide}>Add slide</button>
            </div>

            <label className="field-label content-search-field">
              Search content
              <input
                type="search"
                value={contentSearch}
                onChange={(event) => setContentSearch(event.target.value)}
                placeholder="Search slides or avatars"
              />
            </label>

            <div className="editor-list">
              {filteredSlides.map(({ slide, index }) => (
                <div key={slide.id || `${slide.name}-${index}`} className="editor-item">
                  <div className="mini-preview">
                    <img src={slide.image || '/icons.svg'} alt={slide.name || 'Slide preview'} />
                  </div>
                  <div className="editor-fields">
                    <label className="field-label">
                      Title
                      <input
                        type="text"
                        value={slide.name || ''}
                        onChange={(event) => updateSlide(index, 'name', event.target.value)}
                      />
                    </label>
                    <div className="field-row-pair">
                      <label className="field-label">
                        Image URL
                        <input
                          type="url"
                          value={slide.image || ''}
                          onChange={(event) => updateSlide(index, 'image', event.target.value)}
                        />
                      </label>
                      <label className="field-label upload-button wide-upload">
                        Upload image
                        <input type="file" accept="image/*" onChange={(event) => handleSlideImageUpload(event, index)} hidden />
                      </label>
                    </div>
                    <label className="field-label">
                      Description
                      <textarea
                        rows="3"
                        value={slide.use || ''}
                        onChange={(event) => updateSlide(index, 'use', event.target.value)}
                      />
                    </label>
                  </div>
                  <button type="button" className="danger-button" onClick={() => removeSlide(index)}>
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section id="admin-content-library" className="admin-panel-card">
            <div className="section-header-row">
              <h3>Avatar library</h3>
              <button type="button" className="secondary-button" onClick={addAvatar}>Add avatar</button>
            </div>

            <div className="editor-list">
              {filteredAvatars.map(({ avatar, index }) => (
                <div key={avatar.id || `${avatar.name}-${index}`} className="editor-item avatar-editor-item">
                  <div className="mini-avatar-preview">
                    <img src={buildAvatarUrl(avatar.id, config)} alt={avatar.name || 'Avatar'} />
                  </div>
                  <div className="editor-fields">
                    <label className="field-label">
                      Avatar id
                      <input
                        type="text"
                        value={avatar.id || ''}
                        onChange={(event) => updateAvatar(index, 'id', event.target.value)}
                      />
                    </label>
                    <label className="field-label">
                      Label
                      <input
                        type="text"
                        value={avatar.name || ''}
                        onChange={(event) => updateAvatar(index, 'name', event.target.value)}
                      />
                    </label>
                    <div className="field-row-pair">
                      <label className="field-label">
                        Image URL
                        <input
                          type="url"
                          value={avatar.image || ''}
                          onChange={(event) => updateAvatar(index, 'image', event.target.value)}
                        />
                      </label>
                      <label className="field-label upload-button wide-upload">
                        Upload avatar
                        <input type="file" accept="image/*" onChange={(event) => handleAvatarImageUpload(event, index)} hidden />
                      </label>
                    </div>
                  </div>
                  <button type="button" className="danger-button" onClick={() => removeAvatar(index)}>
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
