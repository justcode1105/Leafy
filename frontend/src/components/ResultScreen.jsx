import React, { useEffect, useMemo } from 'react';
import './styles/ResultScreen.css';
import { t } from '../i18n';

export default function ResultScreen({ resultData, herbImage, setCurrentScreen, language = 'en' }) { 
  // Create a local object URL for the uploaded/captured image preview
  const imageObjectURL = useMemo(() => herbImage ? URL.createObjectURL(herbImage) : null, [herbImage]);

  useEffect(() => () => {
    if (imageObjectURL) URL.revokeObjectURL(imageObjectURL);
  }, [imageObjectURL]);

  const responseData = resultData?.data || resultData || {};
  const detection = resultData?.detection || responseData.detection || {};
  const herbName = resultData?.herbName || responseData.herb || responseData.name || detection.class || detection.label || 'Plant Health Assessment';
  const herbImageUrl = resultData?.image_url || responseData.image_url || imageObjectURL;
  const details = resultData?.details || responseData.info || resultData?.explanation || responseData.explanation || 'No details available.';
  const confidence = responseData.confidence ?? detection.confidence ?? resultData?.confidence;

  const shareToWhatsApp = () => {
    // 1. Create a catchy, formatted message
    const detailsSnippet = details
      ? details.substring(0, 100) + "..." 
      : "Check out this indigenous plant!";

    const message = `I just identified ${herbName} using Leafy!\n\n Traditional Uses: ${detailsSnippet}\n\nScan your own plants with the Leafy App!`;

    // 2. Encode the text so it works safely in a web URL
    const encodedMessage = encodeURIComponent(message);

    // 3. Construct the WhatsApp deep link
    const whatsappUrl = `https://wa.me/?text=${encodedMessage}`;

    // 4. Open WhatsApp in a new tab (or launch the native app on mobile)
    window.open(whatsappUrl, '_blank');
  };

  return (
    <div className="result-container" style={{ padding: '20px', maxWidth: '600px', margin: '0 auto', fontFamily: 'sans-serif', background: 'var(--bg-color)', color: 'var(--text-main)', minHeight: '100vh' }}>
      <button className="app-back-button"
        onClick={() => setCurrentScreen('main')} 
        style={{ marginBottom: '20px', padding: '10px 15px', cursor: 'pointer', background: 'var(--card-bg)', border: '1px solid var(--border-color)', borderRadius: '6px', color: 'var(--text-main)' }}
      >
        {t('scan_another_herb', language)}
      </button>

      {/* High-quality UI Card layout */}
      <div style={{ background: 'var(--card-bg)', padding: '20px', boxShadow: 'var(--shadow-soft)', border: '1px solid var(--border-color)', borderRadius: '12px' }}>
        
        {herbImageUrl && (
          <div style={{ textAlign: 'center', marginBottom: '20px' }}>
            <img 
              src={herbImageUrl} 
              alt={`${herbName} herb`} 
              onError={(event) => {
                if (imageObjectURL && event.currentTarget.src !== imageObjectURL) {
                  event.currentTarget.src = imageObjectURL;
                } else {
                  event.currentTarget.style.display = 'none';
                }
              }}
              style={{ width: '100%', maxHeight: '250px', objectFit: 'cover'}} 
            />
          </div>
        )}

        <h1 style={{ color: 'var(--primary-green)', textTransform: 'capitalize', marginBottom: '10px', marginTop: 0 }}>
          {herbName}
        </h1>

        {typeof confidence === 'number' && (
          <p style={{ color: confidence >= 0.5 ? '#166534' : '#b45309', fontWeight: 600, marginTop: 0 }}>
            {t('detection_confidence', language)}: {Math.round(confidence * 100)}%
          </p>
        )}

        <div style={{ background: 'var(--primary-light)', padding: '15px', borderRadius: '8px', border: '1px solid var(--border-color)', lineHeight: '1.6', marginBottom: '20px' }}>
          <h3 style={{ marginTop: '0', color: 'var(--primary-green)' }}>{t('uses_and_benefits', language)}</h3>
          <p style={{ whiteSpace: 'pre-line', color: 'var(--text-main)', margin: 0 }}>
            {details}
          </p>
        </div>

        {/* WhatsApp Share Button */}
        <button 
          onClick={shareToWhatsApp}
          style={{ 
            width: '100%', 
            padding: '12px', 
            background: '#25D366', // Official WhatsApp Green
            color: '#fff', 
            border: 'none', 
            borderRadius: '8px', 
            fontSize: '1.1em', 
            fontWeight: 'bold', 
            cursor: 'pointer',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            gap: '8px'
          }}
        >
          <span>{t('share_result', language)}</span>
        </button>
      </div>
    </div>
  );
}