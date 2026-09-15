export default function OfflineFallbackScreen({ onRetry }) {
  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px',
      background: 'linear-gradient(135deg, #0f172a, #111827)',
      color: '#f3f4f6',
      fontFamily: 'sans-serif'
    }}>
      <div style={{
        maxWidth: '460px',
        width: '100%',
        background: 'rgba(17, 24, 39, 0.96)',
        borderRadius: '18px',
        padding: '28px 24px',
        boxShadow: '0 18px 40px rgba(2, 6, 23, 0.4)',
        border: '1px solid #334155'
      }}>
        <h2 style={{ marginBottom: '12px', color: '#a7f3d0' }}>Offline mode</h2>
        <p style={{ lineHeight: 1.6, marginBottom: '18px', color: '#e2e8f0' }}>
          Leafy is still available locally. Your saved garden and recent data remain on this device,
          and the app can keep working without a live connection.
        </p>
        <button
          type="button"
          onClick={onRetry}
          style={{
            background: '#2c5e3b',
            color: '#fff',
            border: 'none',
            borderRadius: '10px',
            padding: '12px 18px',
            cursor: 'pointer',
            fontWeight: 700
          }}
        >
          Continue locally
        </button>
      </div>
    </div>
  );
}
