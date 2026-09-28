import { useState } from 'react';
import './SettingsInfo.css';
import { t } from '../../i18n';

export default function AssistanceScreen({ userName, setCurrentScreen, language = 'en' }) {
  const [complaint, setComplaint] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (complaint.trim()) {
      const phoneNumber = '263790103456';
      const message = encodeURIComponent(`Hello, my name is ${userName}. My issue/request is: ${complaint}`);
      window.open(`https://wa.me/${phoneNumber}?text=${message}`, '_blank');
      setComplaint('');
    }
  };

  return (
    <div className="assistance-screen">
      <button className="app-back-button" onClick={() => setCurrentScreen('settings')}>{t('back', language)}</button>
      <h2>{t('request_assistance', language)}</h2>
      <form onSubmit={handleSubmit}>
        <textarea 
          rows="4" 
          placeholder={t('describe_issue', language)} 
          value={complaint}
          onChange={(e) => setComplaint(e.target.value)}
          required
        />
        <button type="submit">{t('send_via_whatsapp', language)}</button>
      </form>
    </div>
  );
}