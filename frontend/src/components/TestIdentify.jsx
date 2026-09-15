import React, { useState } from 'react';
import API_CONFIG from '../config/api.config';

const TestIdentify = () => {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handleFileChange = (e) => {
    const selected = e.target.files[0];
    if (selected) {
      setFile(selected);
      const reader = new FileReader();
      reader.onloadend = () => setPreview(reader.result);
      reader.readAsDataURL(selected);
    }
  };

  const handleIdentify = async () => {
    if (!file) return;
    
    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch(`${API_CONFIG.baseURL}/api/identify`, {
        method: 'POST',
        body: formData,
      });

      const data = await response.json();
      console.log('Response:', data);

      if (data.success) {
        setResult(data.data);
      } else {
        setError(data.detail || 'We couldn’t identify this plant right now. Please try another photo.');
      }
    } catch (err) {
      console.error('Error:', err);
      setError(err.message || 'We couldn’t reach the service right now. Please try again in a moment.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      maxWidth: 500,
      margin: '40px auto',
      padding: 20,
      background: 'white',
      borderRadius: 12,
      boxShadow: '0 2px 10px rgba(0,0,0,0.1)'
    }}>
      <h2 style={{ color: '#2c5e3b' }}>Herb Identification Test</h2>
      
      <div style={{
        border: '2px dashed #ccc',
        borderRadius: 8,
        padding: 20,
        textAlign: 'center'
      }}>
        <input
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          style={{ width: '100%' }}
        />
        {preview && (
          <img 
            src={preview} 
            alt="Preview" 
            style={{ maxWidth: '100%', maxHeight: 200, marginTop: 10 }}
          />
        )}
      </div>

      <button
        onClick={handleIdentify}
        disabled={!file || loading}
        style={{
          width: '100%',
          marginTop: 20,
          padding: 12,
          background: !file || loading ? '#ccc' : '#2c5e3b',
          color: 'white',
          border: 'none',
          borderRadius: 8,
          fontSize: 16,
          cursor: !file || loading ? 'not-allowed' : 'pointer'
        }}
      >
        {loading ? 'Identifying...' : 'Identify Herb'}
      </button>

      {error && (
        <div style={{
          marginTop: 20,
          padding: 12,
          background: '#f8d7da',
          borderRadius: 8,
          color: '#721c24'
        }}>
          {error}
        </div>
      )}

      {result && (
        <div style={{
          marginTop: 20,
          padding: 16,
          background: '#d4edda',
          borderRadius: 8,
          color: '#155724'
        }}>
          <h3 style={{ margin: 0 }}>Identification Result</h3>
          <p><strong>Herb:</strong> {result.herb}</p>
          <p><strong>Info:</strong> {result.info}</p>
        </div>
      )}
    </div>
  );
};

export default TestIdentify;