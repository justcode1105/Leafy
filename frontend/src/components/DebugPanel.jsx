// src/components/DebugPanel.jsx - Add this test button
import React, { useState, useEffect, useRef } from 'react';
import api from '../services/api.service';

const DebugPanel = () => {
  const [status, setStatus] = useState('Checking...');
  const [apiInfo, setApiInfo] = useState(null);
  const [error, setError] = useState(null);
  const [isOpen, setIsOpen] = useState(true);
  const [testResult, setTestResult] = useState(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    const checkConnection = async () => {
      try {
        const response = await api.get('/health');
        setStatus('Service available');
        setApiInfo(response);
        setError(null);
      } catch (err) {
        setStatus('Service unavailable');
        setError('We couldn’t reach the service right now. Please try again later.');
        console.error('API Error:', err);
      }
    };
    checkConnection();
  }, []);

  const handleTestIdentify = async (file) => {
    if (!file) {
      // Trigger file input
      fileInputRef.current.click();
      return;
    }

    try {
      setTestResult({ status: 'processing', message: 'Testing identification...' });
      
      const formData = new FormData();
      formData.append('file', file);
      const accessToken = localStorage.getItem('leafy_google_access_token') || localStorage.getItem('leafy_auth_token');
      
      const response = await fetch('http://localhost:8000/api/identify', {
        method: 'POST',
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
        body: formData,
      });
      
      const result = await response.json();
      setTestResult({ status: 'success', data: result });
      console.log('Test result:', result);
    } catch (err) {
      setTestResult({ status: 'error', message: err.message });
      console.error('Test failed:', err);
    }
  };

  if (!isOpen) {
    return (
      <button 
        onClick={() => setIsOpen(true)}
        style={{
          position: 'fixed',
          bottom: 20,
          right: 20,
          background: '#2c5e3b',
          color: 'white',
          border: 'none',
          borderRadius: 50,
          padding: '10px 15px',
          zIndex: 9999,
          fontSize: 12,
          cursor: 'pointer',
          boxShadow: '0 2px 8px rgba(0,0,0,0.3)'
        }}
      >
        Debug
      </button>
    );
  }

  return (
    <div style={{
      position: 'fixed',
      bottom: 70,
      right: 20,
      background: 'white',
      border: '1px solid #ccc',
      borderRadius: 8,
      padding: 15,
      maxWidth: 350,
      boxShadow: '0 4px 6px rgba(0,0,0,0.1)',
      zIndex: 9999,
      fontSize: 12,
      maxHeight: '80vh',
      overflow: 'auto'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
        <strong>Service Check</strong>
        <button 
          onClick={() => setIsOpen(false)} 
          style={{ 
            background: 'none', 
            border: 'none', 
            cursor: 'pointer',
            fontSize: 16
          }}
        >
          Close
        </button>
      </div>
      
      <div style={{ marginBottom: 5 }}>Status: <strong>{status}</strong></div>
      <div style={{ marginBottom: 5, wordBreak: 'break-all' }}>URL: http://localhost:8000</div>
      <div style={{ marginBottom: 5 }}>Host: {window.location.hostname}</div>
      <div style={{ marginBottom: 10 }}>Online: {navigator.onLine ? 'Yes' : 'No'}</div>
      
      {/* Test Identification Button */}
      <div style={{ 
        marginTop: 10, 
        padding: '10px', 
        background: '#f0f8f0', 
        borderRadius: 6,
        border: '1px solid #2c5e3b'
      }}>
        <strong>Test Identification</strong>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files[0];
            if (file) handleTestIdentify(file);
          }}
        />
        <button
          onClick={() => handleTestIdentify(null)}
          style={{
            width: '100%',
            marginTop: 8,
            padding: '6px',
            background: '#2c5e3b',
            color: 'white',
            border: 'none',
            borderRadius: 4,
            cursor: 'pointer',
            fontSize: 11
          }}
        >
          Test with Image
        </button>
        {testResult && (
          <div style={{ marginTop: 8, fontSize: 11 }}>
            <strong>Result:</strong>
            <pre style={{
              maxHeight: 100,
              overflow: 'auto',
              background: '#f5f5f5',
              padding: 6,
              borderRadius: 4,
              fontSize: 10,
              marginTop: 4
            }}>
              {JSON.stringify(testResult, null, 2)}
            </pre>
          </div>
        )}
      </div>
      
      {error && (
        <div style={{ color: 'red', marginBottom: 10, marginTop: 10 }}>
          {error}
        </div>
      )}
      {apiInfo && (
        <pre style={{ 
          fontSize: 10, 
          maxHeight: 150, 
          overflow: 'auto', 
          background: '#f5f5f5', 
          padding: 8,
          borderRadius: 4,
          marginBottom: 10,
          marginTop: 10
        }}>
          {JSON.stringify(apiInfo, null, 2)}
        </pre>
      )}
      
      <button 
        onClick={() => window.location.reload()}
        style={{
          background: '#2c5e3b',
          color: 'white',
          border: 'none',
          padding: '8px 12px',
          borderRadius: 4,
          cursor: 'pointer',
          width: '100%',
          fontSize: 12
        }}
      >
        Refresh
      </button>
    </div>
  );
};

export default DebugPanel;