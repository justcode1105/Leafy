import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App.jsx'
import { registerSW } from 'virtual:pwa-register'

const updateSW = registerSW({
  immediate: true,
  onOfflineReady() {
    console.log('Leafy is ready for offline use.')
  },
  onNeedRefresh() {
    window.dispatchEvent(new CustomEvent('leafy-pwa-update', { detail: updateSW }));
  },
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
