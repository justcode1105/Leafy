export default function Game({ setCurrentScreen }) {

  return (
    <div style={{
      maxWidth: '540px',
      margin: '0 auto',
      padding: '28px 20px 32px',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      color: 'var(--text-main)',
      background: 'var(--bg-color)',
      minHeight: '100vh'
    }}>

      <div style={{
        background: 'linear-gradient(135deg, rgba(42, 100, 64, 0.18), rgba(234, 179, 8, 0.08))',
        borderRadius: '18px',
        border: '1px solid var(--border-color)',
        padding: '28px 22px',
        textAlign: 'center',
        color: 'var(--text-main)'
      }}>
        <h2 style={{ margin: '0 0 10px', color: 'var(--primary-green)' }}>Game is in development</h2>
        <p style={{ margin: 0, lineHeight: 1.6, color: 'var(--text-muted)' }}>
          Obstacles are  still being plotted, the game will be here soon....
        </p>
      </div>

      <button className="back-home-btn app-back-button" onClick={() => setCurrentScreen('main')} style={{
          width: '100%',
          marginTop: '20px',
          padding: '16px',
          border: 'none',
          borderRadius: '12px',
          background: '#2e7d32',
          color: '#fff',
          fontSize: '1rem',
          fontWeight: 700,
          cursor: 'pointer'
        }}>Home</button>
    </div>
  );
}
