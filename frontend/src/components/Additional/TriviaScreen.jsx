import { useState, useEffect } from 'react';
import '../styles/TriviaScreen.css';
import API_CONFIG from '../../config/api.config';
import { t } from '../../i18n';

export default function TriviaScreen({ setCurrentScreen, language = 'en' }) {
  const [questionsPool, setQuestionsPool] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selectedAnswer, setSelectedAnswer] = useState(null);
  const [score, setScore] = useState(0);
  const [isCorrect, setIsCorrect] = useState(null);

  const loadTriviaBatch = async () => {
    setLoading(true);
    try {
      // Try fetching a fresh question
      const response = await fetch(`${API_CONFIG.baseURL}/api/trivia`);
      const data = await response.json();
      if (data.success) {
        setQuestionsPool(prev => [...prev, data.data]);
      }
    } catch (error) {
      console.warn("API quota reached or offline, using fallback local rotation.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Load initial question
    loadTriviaBatch();
  }, []);

  const currentQuestion = questionsPool[currentIndex];

  const handleOptionClick = (option) => {
    if (selectedAnswer !== null || !currentQuestion) return;
    setSelectedAnswer(option);
    
    const correct = option.trim().toLowerCase() === currentQuestion.answer.trim().toLowerCase();
    setIsCorrect(correct);
    if (correct) {
      setScore(prev => prev + 1);
    }
  };

  const handleNext = () => {
    setSelectedAnswer(null);
    setIsCorrect(null);
    
    // If we have viewed all loaded questions, try fetching another, otherwise cycle
    if (currentIndex + 1 < questionsPool.length) {
      setCurrentIndex(prev => prev + 1);
    } else {
      loadTriviaBatch();
      setCurrentIndex(prev => prev + 1);
    }
  };

  return (
    <div style={{ padding: '20px', maxWidth: '600px', margin: '0 auto', fontFamily: 'sans-serif', color: 'var(--text-main)', background: 'var(--bg-color)', minHeight: '100vh' }}>
      <button 
        onClick={() => setCurrentScreen('main')} 
        style={{ marginBottom: '20px', padding: '8px 14px', background: 'var(--card-bg)', border: '1px solid var(--border-color)', borderRadius: '6px', cursor: 'pointer', color: 'var(--text-main)' }}
      >
        {t('home', language)}
      </button>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
        <h2 style={{ margin: 0, color: 'var(--primary-green)' }}>{t('flora_trivia', language)}</h2>
        <span style={{ fontSize: '1.1em', background: 'transparent', padding: '6px 12px', borderRadius: '12px', color: 'var(--primary-green)' }}>
          {t('score', language)}: <strong>{score}</strong>
        </span>
      </div>

      {loading && !currentQuestion ? (
        <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-main)' }}>
          <p>{t('loading_trivia', language)}</p>
        </div>
      ) : currentQuestion ? (
        <div style={{ background: 'var(--card-bg)', padding: '25px', borderRadius: '12px', boxShadow: 'var(--shadow-soft)', border: '1px solid var(--border-color)' }}>
          <p style={{ fontSize: '1.2em', fontWeight: '600', lineHeight: '1.5', color: 'var(--text-main)', marginBottom: '20px' }}>
            {currentQuestion.question}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {currentQuestion.options.map((option, index) => {
              let bgColor = 'var(--card-bg)';
              let borderColor = 'var(--border-color)';
              let textColor = 'var(--text-main)';

              if (selectedAnswer !== null) {
                if (option.trim().toLowerCase() === currentQuestion.answer.trim().toLowerCase()) {
                  bgColor = '#dcfce7';
                  borderColor = '#22c55e';
                  textColor = '#14532d';
                } else if (option === selectedAnswer) {
                  bgColor = '#fee2e2';
                  borderColor = '#ef4444';
                  textColor = '#7f1d1d';
                }
              }

              return (
                <button
                  key={index}
                  onClick={() => handleOptionClick(option)}
                  style={{
                    padding: '16px',
                    textAlign: 'left',
                    background: bgColor,
                    color: textColor,
                    border: `2px solid ${borderColor}`,
                    borderRadius: '8px',
                    fontSize: '1em',
                    cursor: selectedAnswer === null ? 'pointer' : 'default',
                    fontWeight: '500'
                  }}
                >
                  {option}
                </button>
              );
            })}
          </div>

          {selectedAnswer !== null && (
            <div style={{ marginTop: '25px', textAlign: 'center', borderTop: '1px solid #eee', paddingTop: '15px' }}>
              <p style={{ fontSize: '1.1em', fontWeight: 'bold', color: isCorrect ? '#16a34a' : '#dc2626', marginBottom: '15px' }}>
                {isCorrect ? t('correct', language) : `${t('incorrect', language)} ${currentQuestion.answer}`}
              </p>
              <button
                onClick={handleNext}
                style={{ padding: '12px 24px', background: '#2c5e3b', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '1em', fontWeight: 'bold', cursor: 'pointer' }}
              >
                {loading ? t('loading_trivia', language) : t('next_question', language)}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div style={{ textAlign: 'center', padding: '20px' }}>
          <p style={{ color: '#d9534f', fontWeight: 'bold' }}>{t('loading_limit', language)}</p>
          <p style={{ fontSize: '0.9em', color: '#666' }}>{t('question_limit_note', language)}</p>
          <button 
            onClick={() => { loadTriviaBatch(); }}
            style={{ marginTop: '10px', padding: '10px 20px', background: '#2c5e3b', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
          >
            {t('try_again', language)}
          </button>
        </div>
      )}
    </div>
  );
}