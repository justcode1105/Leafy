import { useEffect, useState } from 'react';
import './AdminAccessScreen.css';
import { authenticateAdminPassword, clearAdminSessionToken } from '../services/adminAuth';

const isMobileAdminBlocked = () => {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(max-width: 768px)').matches || /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
};

export default function AdminAccessScreen({ setCurrentScreen, language = 'en' }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isUnlocking, setIsUnlocking] = useState(false);

  useEffect(() => {
    if (isMobileAdminBlocked()) {
      setCurrentScreen('settings');
    }
  }, [setCurrentScreen]);

  const handleUnlock = async () => {
    if (isMobileAdminBlocked()) {
      setCurrentScreen('settings');
      return;
    }

    setIsUnlocking(true);
    setError('');
    clearAdminSessionToken();
    try {
      await authenticateAdminPassword(password);
      setCurrentScreen('admin_panel');
    } catch (authError) {
      setError(authError.message || 'Admin login failed.');
    } finally {
      setIsUnlocking(false);
    }
  };

  return (
    <div className="admin-access-screen">
      <div className="admin-access-card">
        <button className="back-button app-back-button" type="button" onClick={() => setCurrentScreen('settings')}>
          Back
        </button>

        <h2>Admin access</h2>
        <p>Use the password to unlock the PWA admin panel.</p>

        {!isMobileAdminBlocked() ? (
          <>
            <label className="field-label">
              Password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Enter admin password"
              />
            </label>

            <button type="button" className="primary-button" onClick={handleUnlock} disabled={isUnlocking}>
              {isUnlocking ? 'Checking…' : 'Unlock admin'}
            </button>
            {error && <p className="admin-error">{error}</p>}
          </>
        ) : (
          <p className="admin-mobile-blocked">Admin access is available on desktop only.</p>
        )}
      </div>
    </div>
  );
}
