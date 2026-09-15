import { useState, useRef, useEffect } from 'react';
import { t } from '../i18n';

export default function CameraScreen({ setHerbImage, setCurrentScreen, language = 'en' }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [mediaStream, setMediaStream] = useState(null);
  const [preview, setPreview] = useState(null);
  const [capturedFile, setCapturedFile] = useState(null);

  const startCamera = async () => {
    try {
      const constraints = { video: { facingMode: 'environment' } };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setMediaStream(stream);
    } catch (err) {
      console.error("Error accessing camera: ", err);
      alert(t('camera_access_error', language));
      setCurrentScreen('main');
    }
  };

  useEffect(() => {
    startCamera();
    return () => {
      stopCameraStream();
    };
  }, []);

  const stopCameraStream = () => {
    if (mediaStream) {
      mediaStream.getTracks().forEach(track => track.stop());
      setMediaStream(null);
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    
    if (video && canvas) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext('2d');
      context.drawImage(video, 0, 0, canvas.width, canvas.height);

      canvas.toBlob((blob) => {
        const file = new File([blob], "herb-capture.jpg", { type: "image/jpeg" });
        setCapturedFile(file);
        setPreview(URL.createObjectURL(blob));
        stopCameraStream(); // Pause camera hardware during preview review
      }, 'image/jpeg');
    }
  };

  const handleRetake = () => {
    setPreview(null);
    setCapturedFile(null);
    startCamera(); // Restart camera stream
  };

  const handleConfirm = () => {
    if (capturedFile) {
      setHerbImage(capturedFile);
      setCurrentScreen('loading');
    }
  };

  return (
    <div className="camera-screen">
      <div className="camera-screen__content">
        {!preview ? (
          <>
            <h2 className="camera-screen__title">{t('align_herb_in_frame', language)}</h2>
            <div className="camera-stage">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                className="camera-video"
              />
            </div>
            <div className="camera-actions">
              <button onClick={capturePhoto} className="start-btn camera-action-btn">
                {t('snap_photo', language)}
              </button>
              <button onClick={() => { stopCameraStream(); setCurrentScreen('main'); }} className="clear-btn camera-action-btn">
                {t('cancel', language)}
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 className="camera-screen__title">{t('review_your_photo', language)}</h2>
            <div className="camera-stage">
              <img
                src={preview}
                alt="Captured herb preview"
                className="camera-preview-image"
              />
            </div>
            <div className="camera-actions camera-actions--review">
              <button onClick={handleRetake} className="clear-btn camera-action-btn">
                {t('retake', language)}
              </button>
              <button onClick={handleConfirm} className="start-btn camera-action-btn">
                {t('confirm_and_identify', language)}
              </button>
            </div>
          </>
        )}
      </div>
      <canvas ref={canvasRef} className="camera-canvas" />
    </div>
  );
}