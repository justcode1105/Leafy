import React, { useState } from 'react';
import './styles/AuthScreen.css';
import { t } from '../i18n';

const AVATAR_OPTIONS = [
  'felix', 'luna', 'max', 'zoe', 'milo', 'ivy', 'leo', 'nova'
];

const buildAvatarUrl = (seed) => `/avatars/${seed || 'felix'}.svg`;

export default function AuthScreen({ setUserName, setUserAvatar, setCurrentScreen, language = 'en' }) {
  const [isRightPanelActive, setIsRightPanelActive] = useState(false);
  const [registerName, setRegisterName] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [selectedAvatar, setSelectedAvatar] = useState('felix');

  const handleRegister = (e) => {
    e.preventDefault();
    if (registerName.trim()) {
      const userName = registerName.trim();
      const avatarSeed = selectedAvatar || 'felix';
      localStorage.setItem('leafy_username', userName);
      localStorage.setItem('leafy_avatar', avatarSeed);
      setUserName(userName);
      setUserAvatar(avatarSeed);
      setCurrentScreen('tutorial');
    }
  };

  const handleInviteWhatsApp = (e) => {
    e.preventDefault();
    const appUrl = window.location.origin;
    const message = `Hey! Check out Leafy, the ultimate Southern African indigenous flora and herbal identification app. Try it out here: ${appUrl}`;
    const encodedMessage = encodeURIComponent(message);
    window.open(`https://wa.me/?text=${encodedMessage}`, '_blank');
  };

  return (
    <div className="auth-wrapper">
      <div className={`container ${isRightPanelActive ? 'right-panel-active' : ''}`} id="container">
        
        <div className="form-container sign-up-container">
          <form onSubmit={handleRegister}>
            <h1>{t('sign_up', language)}</h1>
            <span>{t('choose_profile_start', language)}</span>
            <input 
              type="text" 
              placeholder={t('your_name', language)} 
              value={registerName}
              onChange={(e) => setRegisterName(e.target.value)}
              required 
            />
            <div className="avatar-picker" aria-label="Choose an avatar">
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
            <button type="submit">{t('start', language)}</button>
          </form>
        </div>

        <div className="form-container sign-in-container">
          <form onSubmit={handleInviteWhatsApp}>
            <h1>{t('invite_friends', language)}</h1>
            <span>{t('share_leafy_whatsapp', language)}</span>
            <input 
              type="text" 
              placeholder={t('friends_name', language)} 
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
            />
            <button type="submit" style={{ background: '#03441b', borderColor: '#03441b' }}>
              {t('send_via_whatsapp', language)}
            </button>
          </form>
        </div>

        {/* Overlay Sliding Panels */}
        <div className="overlay-container">
          <div className="overlay">
            <div className="overlay-panel overlay-left">
              <h1>{t('spread_word', language)}</h1>
              <p>{t('know_someone', language)}</p>
              <button className="ghost" onClick={() => setIsRightPanelActive(false)}>{t('share', language)}</button>
            </div>
            <div className="overlay-panel overlay-right">
              <h1>{t('hello_explorer', language)}</h1>
              <p>{t('already_want', language)}</p>
              <button className="ghost" onClick={() => setIsRightPanelActive(true)}>{t('start', language)}</button>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}