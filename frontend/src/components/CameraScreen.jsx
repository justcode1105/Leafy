import { useState, useRef, useEffect } from 'react';
import { t } from '../i18n';

export default function CameraScreen({ setHerbImage, setCurrentScreen, language = 'en' }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [mediaStream, setMediaStream] = useState(null);
  const [preview, setPreview] = useState(null);
  const [capturedFile, setCapturedFile] = useState(null);
  // Holds the live stream so the unmount cleanup can stop the tracks. The
  // cleanup previously closed over the first-render `mediaStream` (null), so
  // the camera was never actually released when leaving the screen.
  const streamRef = useRef(null);

  const stopCameraStream = () => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      setMediaStream(null);
    }
  };

  const startCamera = async () => {
    try {
      const constraints = { video: { facingMode: 'environment' } };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      streamRef.current = stream;
      setMediaStream(stream);
    } catch (err) {
      console.error("Error accessing camera: ", err);
      alert(t('camera_access_error', language));
      setCurrentScreen('main');
    }
  };

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const constraints = { video: { facingMode: 'environment' } };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        // The component may unmount while permission is still pending.
        if (cancelled) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        streamRef.current = stream;
        setMediaStream(stream);
      } catch (err) {
        if (cancelled) return;
        console.error("Error accessing camera: ", err);
        alert(t('camera_access_error', language));
        setCurrentScreen('main');
      }
    })();

    return () => {
      cancelled = true;
      const stream = streamRef.current;
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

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