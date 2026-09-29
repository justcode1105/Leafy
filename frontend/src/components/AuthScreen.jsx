import { useState, useEffect } from 'react';
import './styles/AuthScreen.css';
import { t } from '../i18n';
import API_CONFIG from '../config/api.config';
import { persistGoogleAuth, startExplorationTrial } from '../services/googleAuthService';
import { getAdminConfig, buildAvatarUrl } from '../services/adminConfig';

export default function AuthScreen({ setUserName, setUserAvatar, setCurrentScreen, language = 'en' }) {
  const [isRightPanelActive, setIsRightPanelActive] = useState(true);
  const [authStep, setAuthStep] = useState('choice');
  const [inviteName, setInviteName] = useState('');
  const [selectedAvatar, setSelectedAvatar] = useState('felix');
  const [avatarOptions, setAvatarOptions] = useState(() => getAdminConfig().avatars);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [googleProfile, setGoogleProfile] = useState(null);

  useEffect(() => {
    const refreshGlobalAvatars = () => setAvatarOptions(getAdminConfig().avatars);
    refreshGlobalAvatars();
    window.addEventListener('leafy-admin-config-updated', refreshGlobalAvatars);
    return () => window.removeEventListener('leafy-admin-config-updated', refreshGlobalAvatars);
  }, []);

  const handleTrial = () => {
    startExplorationTrial();
    setUserName('Leafy Explorer');
    setUserAvatar('felix');
    setCurrentScreen('main');
  };

  const handleGoogleSignIn = async () => {
    try {
      setIsGoogleLoading(true);
      const response = await fetch(`${API_CONFIG.baseURL}/api/auth/google/login`);
      const payload = await response.json();
      if (!response.ok || !payload?.authUrl) {
        throw new Error(payload?.detail || 'Unable to start Google sign-in.');
      }

      const popup = window.open(payload.authUrl, 'leafy-google-auth', 'width=500,height=650');
      if (!popup) throw new Error('Your browser blocked the Google sign-in popup.');

      const handleMessage = (event) => {
        const message = event?.data;
        if (!message || message.type !== 'google-auth-success') return;
        const user = message.payload?.user || {};
        const profileName = user.name || 'Leafy Explorer';
        setGoogleProfile({
          accessToken: message.payload?.accessToken || '',
          refreshToken: message.payload?.refreshToken || '',
          user: {
            name: profileName,
            email: user.email || '',
            photoURL: user.picture || ''
          },
          username: profileName
        });
        setAuthStep('avatar');
        window.removeEventListener('message', handleMessage);
        setIsGoogleLoading(false);
      };

      window.addEventListener('message', handleMessage);
      setTimeout(() => {
        window.removeEventListener('message', handleMessage);
        setIsGoogleLoading(false);
      }, 120000);
    } catch (error) {
      console.error('Google sign-in failed', error);
      alert(error?.message || 'Google sign-in failed. Please try again.');
      setIsGoogleLoading(false);
    }
  };

  const finishGoogleSignIn = () => {
    const avatarSeed = selectedAvatar || 'felix';
    persistGoogleAuth({ ...googleProfile, avatarSeed });
    setUserName(googleProfile.username);
    setUserAvatar(avatarSeed);
    setCurrentScreen('tutorial');
  };

  const handleInviteWhatsApp = (event) => {
    event.preventDefault();
    const appUrl = window.location.origin;
    const message = `Hey! Check out Leafy, the ultimate Southern African indigenous flora and herbal identification app. Try it out here: ${appUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank');
  };

  return (
    <div className="auth-wrapper">
      <div className={`container ${isRightPanelActive ? 'right-panel-active' : ''}`} id="container">
        <div className="form-container sign-up-container">
          {authStep === 'choice' ? (
            <form onSubmit={(event) => event.preventDefault()}>
              <h1>{t('hello_explorer', language)}</h1>
              <span>Continue with google or view a sample</span>
              <button type="button" className="google-auth-btn" onClick={handleGoogleSignIn} disabled={isGoogleLoading}>
                <svg className="google-logo" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M21.35 12.27c0-.73-.07-1.43-.2-2.1H12v3.98h5.24a4.48 4.48 0 0 1-1.94 2.94v2.45h3.14c1.84-1.7 2.91-4.2 2.91-7.27Z" />
                  <path fill="#34A853" d="M12 21.5c2.63 0 4.84-.87 6.45-2.36l-3.14-2.45c-.87.58-1.98.92-3.31.92-2.54 0-4.7-1.72-5.47-4.03H3.28v2.53A9.74 9.74 0 0 0 12 21.5Z" />
                  <path fill="#FBBC05" d="M6.53 13.58A5.86 5.86 0 0 1 6.22 12c0-.55.11-1.08.31-1.58V7.89H3.28A9.5 9.5 0 0 0 2.25 12c0 1.48.36 2.88 1.03 4.11l3.25-2.53Z" />
                  <path fill="#EA4335" d="M12 6.39c1.43 0 2.72.49 3.73 1.46l2.8-2.8C16.84 3.49 14.63 2.5 12 2.5a9.74 9.74 0 0 0-8.72 5.39l3.25 2.53C7.3 8.11 9.46 6.39 12 6.39Z" />
                </svg>
                {isGoogleLoading ? 'Opening Google...' : 'Continue with Google'}
              </button>
              <span> </span>
              <span>or</span>
              <button type="button" onClick={handleTrial} style={{ marginTop: '12px', background: '#ffffff', color: '#2c5e3b' }}>
                Explore before login
              </button>
              <span style={{ marginTop: '16px' }}>No card required for the exploration trial.</span>
            </form>
          ) : (
            <form onSubmit={(event) => { event.preventDefault(); finishGoogleSignIn(); }}>
              <h1>Choose your avatar</h1>
              <span>Welcome, {googleProfile?.username}. Pick an avatar before the tutorial.</span>
              <div className="avatar-picker" aria-label="Choose an avatar">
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
              <button type="submit">Continue to tutorial</button>
            </form>
          )}
        </div>

        <div className="form-container sign-in-container">
          <form onSubmit={handleInviteWhatsApp}>
            <h1>{t('invite_friends', language)}</h1>
            <span>{t('share_leafy_whatsapp', language)}</span>
            <input
              type="text"
              placeholder={t('friends_name', language)}
              value={inviteName}
              onChange={(event) => setInviteName(event.target.value)}
            />
            <button type="submit" style={{ background: '#03441b', borderColor: '#03441b' }}>
              {t('send_via_whatsapp', language)}
            </button>
          </form>
        </div>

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
