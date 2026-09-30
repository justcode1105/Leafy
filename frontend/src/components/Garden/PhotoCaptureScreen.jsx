import { useRef, useEffect } from 'react';
import { savePlantPhoto } from '../../services/gardenStorage';

export default function PhotoCaptureScreen({ gardenState, updateGarden, setCurrentScreen, plantIndex }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const gardens = Array.isArray(gardenState?.gardens) && gardenState.gardens.length > 0
    ? gardenState.gardens
    : [{ ...gardenState, plants: Array.isArray(gardenState?.plants) ? gardenState.plants : [] }];
  const activeGardenIndex = Number(gardenState?.activeGardenIndex ?? 0);
  const activeGarden = gardens[activeGardenIndex] || gardens[0];
  const plants = Array.isArray(activeGarden?.plants) ? activeGarden.plants : [];
  const plant = plants[plantIndex];

  useEffect(() => {
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      .then(stream => { if (videoRef.current) videoRef.current.srcObject = stream; })
      .catch(err => console.error("Camera access denied", err));
      
    return () => {
      if (videoRef.current?.srcObject) {
        videoRef.current.srcObject.getTracks().forEach(t => t.stop());
      }
    };
  }, []);

  const takePhoto = async () => {
    if (!plant) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    
    const photoData = canvas.toDataURL('image/jpeg', 0.8);
    const photoId = `photo_${Date.now()}`;
    
    // Save heavy photo to IndexedDB, NOT localStorage
    await savePlantPhoto(photoId, photoData);

    const photoDate = Date.now();
    const updatedPlants = plants.map((item, index) => index === plantIndex
      ? {
          ...item,
          photoKeys: [...(Array.isArray(item.photoKeys) ? item.photoKeys : []), { id: photoId, date: photoDate }],
          lastPhotoDate: photoDate
        }
      : item);

    if (Array.isArray(gardenState?.gardens) && gardenState.gardens.length > 0) {
      const updatedGardens = [...gardens];
      updatedGardens[activeGardenIndex] = { ...activeGarden, plants: updatedPlants };
      updateGarden({ ...gardenState, gardens: updatedGardens });
    } else {
      updateGarden({ ...gardenState, plants: updatedPlants });
    }
    setCurrentScreen('garden_dashboard');
  };

  return (
    <div style={{ padding: '20px', maxWidth: '500px', margin: '0 auto', textAlign: 'center' }}>
      <h2>Capture Progress</h2>
      <p>Align your {plant?.name || 'plant'} in the frame.</p>
      
      <div style={{ position: 'relative', width: '100%', borderRadius: '12px', overflow: 'hidden' }}>
        <video ref={videoRef} autoPlay playsInline style={{ width: '100%' }} />
        {/* Transparent Guide Grid */}
        <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gridTemplateRows: '1fr 1fr 1fr' }}>
           <div style={{ borderRight: '1px solid rgba(255,255,255,0.4)', borderBottom: '1px solid rgba(255,255,255,0.4)' }}></div>
           {/* ... grid styling ... */}
        </div>
      </div>
      
      <canvas ref={canvasRef} style={{ display: 'none' }} />
      <div style={{ marginTop: '20px', display: 'flex', gap: '10px' }}>
        <button onClick={() => setCurrentScreen('garden_dashboard')} style={{ flex: 1, padding: '15px' }}>Skip</button>
        <button onClick={takePhoto} disabled={!plant} style={{ flex: 2, padding: '15px', background: '#4CAF50', color: 'white', borderRadius: '8px' }}>Take Photo</button>
      </div>
    </div>
  );
}