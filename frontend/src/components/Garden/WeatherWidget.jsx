import { useEffect, useState } from 'react';
// Imported under an alias: this component already defines a local
// `loadWeather(latitude, longitude, label)` for the network call, and an
// unaliased import would be shadowed by it.
import { loadWeather as readCachedWeather, saveWeather } from '../../services/gardenStorage';
import './WeatherWidget.css';

// Harare, Zimbabwe — used only if the browser can't/won't share a location.
const FALLBACK_LOCATION = { latitude: -17.8252, longitude: 31.0335, label: 'Harare' };
const WEATHER_API_URL = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://leafy-4.onrender.com' : '');
const WEATHER_CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

// WMO weather codes -> icon, label, and whether the code means "wet"
const WEATHER_CODES = {
  0: { icon: '☀️', label: 'Clear sky' },
  1: { icon: '🌤️', label: 'Mostly clear' },
  2: { icon: '⛅', label: 'Partly cloudy' },
  3: { icon: '☁️', label: 'Overcast' },
  45: { icon: '🌫️', label: 'Fog' },
  48: { icon: '🌫️', label: 'Rime fog' },
  51: { icon: '🌦️', label: 'Light drizzle', wet: true },
  53: { icon: '🌦️', label: 'Drizzle', wet: true },
  55: { icon: '🌦️', label: 'Heavy drizzle', wet: true },
  56: { icon: '🌧️', label: 'Freezing drizzle', wet: true },
  57: { icon: '🌧️', label: 'Freezing drizzle', wet: true },
  61: { icon: '🌧️', label: 'Light rain', wet: true },
  63: { icon: '🌧️', label: 'Rain', wet: true },
  65: { icon: '🌧️', label: 'Heavy rain', wet: true },
  66: { icon: '🌧️', label: 'Freezing rain', wet: true },
  67: { icon: '🌧️', label: 'Freezing rain', wet: true },
  71: { icon: '❄️', label: 'Light snow', wet: true },
  73: { icon: '❄️', label: 'Snow', wet: true },
  75: { icon: '❄️', label: 'Heavy snow', wet: true },
  77: { icon: '❄️', label: 'Snow grains', wet: true },
  80: { icon: '🌦️', label: 'Rain showers', wet: true },
  81: { icon: '🌧️', label: 'Rain showers', wet: true },
  82: { icon: '⛈️', label: 'Violent showers', wet: true },
  85: { icon: '🌨️', label: 'Snow showers', wet: true },
  86: { icon: '🌨️', label: 'Snow showers', wet: true },
  95: { icon: '⛈️', label: 'Thunderstorm', wet: true },
  96: { icon: '⛈️', label: 'Thunderstorm + hail', wet: true },
  99: { icon: '⛈️', label: 'Thunderstorm + hail', wet: true },
};

function describeCode(code) {
  return WEATHER_CODES[code] || { icon: '🌡️', label: 'Unknown' };
}

/**
 * Fetches current + short forecast weather from Open-Meteo (free, no API key)
 * and reports it upward via onWeatherChange so the rest of the dashboard
 * (virtual garden overlay, watering suggestions) can react to it.
 */
export default function WeatherWidget({ onWeatherChange }) {
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [weather, setWeather] = useState(null);
  const [locationLabel, setLocationLabel] = useState('');

  useEffect(() => {
    let cancelled = false;

    const cachedWeather = async () => {
      // The store drops the entry once it goes stale, so a stale forecast can
      // never be served as if it were current.
      return readCachedWeather(undefined, WEATHER_CACHE_MAX_AGE_MS);
    };

    const loadWeather = async (latitude, longitude, label) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const url = new URL(`${WEATHER_API_URL}/api/weather`, window.location.origin);
        url.searchParams.set('latitude', latitude);
        url.searchParams.set('longitude', longitude);
        const res = await fetch(url.toString(), { signal: controller.signal });
        if (!res.ok) throw new Error(`Weather request failed (${res.status})`);
        const data = await res.json();
        if (data.available === false) throw new Error(data.message || 'Weather unavailable');
        if (cancelled) return;

        const parsed = {
          temp: Math.round(data.current.temperature_2m),
          humidity: data.current.relative_humidity_2m,
          precipitation: data.current.precipitation,
          windSpeed: Math.round(data.current.wind_speed_10m),
          isDay: data.current.is_day === 1,
          code: data.current.weather_code,
          observedAt: data.current.time || new Date().toISOString(),
          rainProbToday: data.daily.precipitation_probability_max?.[0] ?? 0,
          rainProbTomorrow: data.daily.precipitation_probability_max?.[1] ?? 0,
          highToday: Math.round(data.daily.temperature_2m_max?.[0]),
          lowToday: Math.round(data.daily.temperature_2m_min?.[0]),
        };

        setWeather(parsed);
        const provider = data.source || 'Weather provider';
        setLocationLabel(`${label} · ${data.cached ? 'cached' : provider}`);
        setStatus('ready');
        saveWeather({ weather: parsed, label: `${label} · ${provider}`, savedAt: Date.now() });
        onWeatherChange?.(parsed);
      } catch (err) {
        if (!cancelled) {
          const cached = await cachedWeather();
          if (cached?.weather) {
            setWeather(cached.weather);
            setLocationLabel(`${cached.label || label} (cached)`);
            setStatus('ready');
            onWeatherChange?.(cached.weather);
          } else {
            setStatus('error');
          }
        }
      } finally {
        clearTimeout(timeout);
      }
    };

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => loadWeather(pos.coords.latitude, pos.coords.longitude, 'Your location'),
        () => loadWeather(FALLBACK_LOCATION.latitude, FALLBACK_LOCATION.longitude, FALLBACK_LOCATION.label),
        { timeout: 4000, maximumAge: 300000 }
      );
    } else {
      loadWeather(FALLBACK_LOCATION.latitude, FALLBACK_LOCATION.longitude, FALLBACK_LOCATION.label);
    }

    return () => { cancelled = true; };
  }, [onWeatherChange]);

  if (status === 'loading') {
    return (
      <div className="weather-widget loading">
        <span className="weather-spinner">🌤️</span>
        <span>Checking the sky…</span>
      </div>
    );
  }

  if (status === 'error' || !weather) {
    return (
      <div className="weather-widget error">
        <span>Couldn't load live weather right now.</span>
      </div>
    );
  }

  const info = describeCode(weather.code);
  const rainSoon = weather.rainProbToday >= 50;

  return (
    <div className="weather-widget">
      <div className="weather-main">
        <span className="weather-icon">{info.icon}</span>
        <div className="weather-temp-block">
          <span className="weather-temp">{weather.temp}°C</span>
          <span className="weather-label">{info.label}</span>
        </div>
        <div className="weather-hilo">
          <span>H {weather.highToday}°</span>
          <span>L {weather.lowToday}°</span>
        </div>
      </div>
      <div className="weather-details">
        <span>💧 {weather.humidity}% humidity</span>
        <span>🌬️ {weather.windSpeed} km/h wind</span>
        <span>☔ {weather.rainProbToday}% rain chance</span>
      </div>
      <div className="weather-location">{locationLabel}</div>
      {rainSoon && (
        <div className="weather-advisory">
          Rain is likely today, so you can probably skip watering.
        </div>
      )}
    </div>
  );
}

export { describeCode };