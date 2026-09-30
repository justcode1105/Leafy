import React, { useEffect, useRef, useState } from 'react';
import './styles/LoadingScreen.css';
import API_CONFIG from '../config/api.config';
import { getOfflineHerbList } from '../services/offlineData';
import { getAuthToken } from '../services/googleAuthService';
import { loadScanHistory, saveScanHistory } from '../services/gardenStorage';
import { createRecordId } from '../hooks/useStableNow';

const API_BASE_URL = `${API_CONFIG.baseURL}/api`;

const INITIAL_PHRASES = [
  "Convincing the AI it's not just grass", 
  "Asking the Baobab tree for Wi-Fi", 
  "Photosynthesizing through load shedding", 
  "Bribing elephants for Marula fruit", 
  "Googling 'what happens if I eat this'", 
  "Watering the servers", 
  "Brewing virtual Zumbani tea", 
  "Checking if it's a weed or a salad", 
  "Sniffing the screen for herbal notes", 
  "Reticulating vines",
  "Telling the AI that a tomato is a fruit", 
  "Consulting the digital elders", 
  "Dodging digital thorns", 
  "Waiting for the seeds to load", 
  "Translating leaf whispers", 
  "Calibrating the chlorophyll"
];

function shuffleArray(array) {
  let arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function getOfflineDetails(herbName) {
  const normalizedName = String(herbName || '').toLowerCase().replace(/\bherb\b/g, '').trim();
  const herb = getOfflineHerbList().find((entry) => {
    const name = entry.name.toLowerCase();
    return normalizedName.includes(name) || name.includes(normalizedName);
  });

  if (!herb) {
    return `Identified as ${herbName}. Check the leaves, stems, and growing conditions against a trusted local plant guide before using it medicinally.`;
  }

  return `${herb.summary}\n\nCommon uses: ${herb.uses.join(', ')}.\n\nGrowing conditions: ${herb.growingConditions.sunlight}; ${herb.growingConditions.watering}; ${herb.growingConditions.soil}.`;
}

function hasUsefulDetails(details) {
  return details && !/AI guidance|Google AI session|Gemini credentials/i.test(details);
}

export default function LoadingScreen({ herbImage, setResultData, setCurrentScreen }) {
  const [phrases] = useState(() => shuffleArray(INITIAL_PHRASES));
  const [errorMessage, setErrorMessage] = useState(null);
  
  const groupRef = useRef(null);
  const checksRef = useRef([]);
  const hasFetched = useRef(false);
  const isApiFinished = useRef(false); 
  const pendingResult = useRef(null); 

  // Synchronized Animation Logic
  useEffect(() => {
    const verticalSpacing = 50;
    let currentY = 0;
    let animationFrameId;

    function easeInOut(t) {
      const period = 200;
      return (Math.sin(t / period + 100) + 1) / 2;
    }

    function animateLoading() {
      const now = Date.now();
      
      if (groupRef.current) {
        groupRef.current.setAttribute("transform", `translate(0 ${currentY})`);
      }
      
  
      const speedMultiplier = isApiFinished.current ? 6.5 : 1.35;
      currentY -= speedMultiplier * easeInOut(now);

      checksRef.current.forEach((checkObj, i) => {
        if (!checkObj) return;
        const { check, circle } = checkObj;
        const color_change_boundary = -i * verticalSpacing + verticalSpacing + 15;
        
        if (currentY < color_change_boundary) {
          const alpha = Math.max(Math.min(1 - (currentY - color_change_boundary + 15) / 30, 1), 0);
          if (circle) circle.setAttribute("fill", `rgba(255, 255, 255, ${alpha})`);
          
          const check_color = [
            Math.round(255 * (1 - alpha) + 120 * alpha), 
            Math.round(255 * (1 - alpha) + 154 * alpha)
          ];
          if (check) check.setAttribute("fill", `rgba(255, ${check_color[0]}, ${check_color[1]}, 1)`);
        }
      });

      if (isApiFinished.current && currentY < -(phrases.length * 40)) {
        if (pendingResult.current) {
          setResultData(pendingResult.current);
          // Go through the shared store: writing straight to localStorage here
          // left a second, divergent copy of the scan history.
          const result = pendingResult.current;
          loadScanHistory().then((existing) =>
            saveScanHistory([{ ...result, id: createRecordId(), timestamp: new Date().toISOString() }, ...existing])
          );
          setCurrentScreen('result');
        }
        return;
      }

      animationFrameId = requestAnimationFrame(animateLoading);
    }

    animationFrameId = requestAnimationFrame(animateLoading);
    return () => cancelAnimationFrame(animationFrameId);
  }, [phrases.length, setResultData, setCurrentScreen]);

  const identifyHerb = async () => {
    setErrorMessage(null);
    const formData = new FormData();
    formData.append('file', herbImage);
    const accessToken = getAuthToken();

    try {
      const response = await fetch(`${API_BASE_URL}/identify`, {
        method: 'POST',
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
        body: formData,
      });
      
      const responseData = await response.json();
      
      if (response.ok && responseData.success) {
          const herbName = responseData.data?.herb || responseData.herbName || responseData.name || 'Unknown plant';
          const apiDetails = responseData.data?.info || responseData.explanation || '';
          pendingResult.current = {
              id: Date.now(),
            herbName,
            details: hasUsefulDetails(apiDetails) ? apiDetails : getOfflineDetails(herbName),
            confidence: responseData.data?.confidence ?? null,
              date: new Date().toLocaleDateString()
          };
          // Signal animation to speed up and wrap up
          isApiFinished.current = true;
      } else {
          const message = responseData.detail || "We couldn’t identify this plant yet. Please try again with a clearer photo.";
          setErrorMessage(message);
      }
    } catch (error) {
      setErrorMessage("We’re having trouble connecting right now. Please try again in a moment.");
    }
  };

  useEffect(() => {
    if (!herbImage) {
      setCurrentScreen('main');
      return;
    }

    if (!hasFetched.current) {
      hasFetched.current = true;
      identifyHerb();
    }
  }, [herbImage]);

  
  if (errorMessage) {
    return (
      <div style={{ padding: '40px 20px', textAlign: 'center', fontFamily: 'sans-serif', maxWidth: '400px', margin: '40px auto', background: 'var(--card-bg)', borderRadius: '12px', boxShadow: 'var(--shadow-soft)', position: 'relative', zIndex: 10000, border: '1px solid var(--border-color)' }}>
        <h3 style={{ color: '#d9534f', marginBottom: '10px' }}>Notice</h3>
        <p style={{ color: 'var(--text-main)', lineHeight: '1.5', marginBottom: '20px' }}>{errorMessage}</p>
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
          <button onClick={() => setCurrentScreen('main')} style={{ padding: '10px 16px', background: 'var(--card-bg)', border: '1px solid var(--border-color)', borderRadius: '6px', cursor: 'pointer', color: 'var(--text-main)' }}>
            Back Home
          </button>
          <button onClick={() => { hasFetched.current = false; isApiFinished.current = false; identifyHerb(); }} style={{ padding: '10px 16px', background: '#2c5e3b', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>
            Try Again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="loading-page">
      <div className="phrase-box">
        <svg width="100%" height="100%">
          <defs>
            <mask id="mask" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse">
              <linearGradient id="linearGradient" gradientUnits="objectBoundingBox" x2="0" y2="1">
                <stop stopColor="white" stopOpacity="0" offset="0%" />
                <stop stopColor="white" stopOpacity="1" offset="30%" />
                <stop stopColor="white" stopOpacity="1" offset="70%" />
                <stop stopColor="white" stopOpacity="0" offset="100%" />
              </linearGradient>
              <rect width="100%" height="100%" fill="url(#linearGradient)" />
            </mask>
          </defs>
          <g width="100%" height="100%" style={{ mask: "url(#mask)" }}>
            <g id="phrases" ref={groupRef}>
              {phrases.map((phrase, index) => {
                const yOffset = 30 + 50 * index;
                return (
                  <React.Fragment key={index}>
                    <text fill="white" x="50" y={yOffset} fontSize="18" fontFamily="Arial, sans-serif">
                      {phrase}...
                    </text>
                    <g transform={`translate(10 ${yOffset - 20}) scale(.9)`}>
                      <circle
                        ref={el => {
                          if (!checksRef.current[index]) checksRef.current[index] = {};
                          checksRef.current[index].circle = el;
                        }}
                        fill="rgba(255,255,255,0)"
                        cx="16" cy="16" r="15"
                      />
                      <polygon
                        ref={el => {
                          if (!checksRef.current[index]) checksRef.current[index] = {};
                          checksRef.current[index].check = el;
                        }}
                        points="21.661,7.643 13.396,19.328 9.429,15.361 7.075,17.714 13.745,24.384 24.345,9.708"
                        fill="rgb(233, 61, 181)"
                      />
                      <path
                        d="M16,0C7.163,0,0,7.163,0,16s7.163,16,16,16s16-7.163,16-16S24.837,0,16,0z M16,30C8.28,30,2,23.72,2,16C2,8.28,8.28,2,16,2 c7.72,0,14,6.28,14,14C30,23.72,23.72,30,16,30z"
                        fill="white"
                      />
                    </g>
                  </React.Fragment>
                );
              })}
            </g>
          </g>
        </svg>
      </div>
    </div>
  );
}