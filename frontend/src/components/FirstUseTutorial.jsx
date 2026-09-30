import { useState } from 'react';
import './styles/FirstUseTutorial.css';
import garden3DIcon from '../assets/garden-3d-offline.svg';

const TUTORIAL_STEPS = [
  {
    number: '01',
    title: 'Start from the home screen',
    description: 'Use the home screen to identify a plant, open your garden, review saved scans, or access quick tools. The garden summary keeps your plot status visible without crowding the screen.',
    action: 'Continue'
  },
  {
    number: '02',
    title: 'Identify a plant',
    description: 'Upload or capture a clear leaf photo. Leafy analyzes it and saves the result so you can keep using the app even when the connection is weak or offline.',
    action: 'Continue'
  },
  {
    number: '03',
    title: 'Build your garden',
    description: 'Open Garden, choose a ground bed or wall planter, and add plants. Each plant stores real planting dates and care details so the dashboard can track actual growth and watering needs.',
    action: 'Continue'
  },
  {
    number: '04',
    title: 'Track real garden progress',
    description: 'The dashboard shows growth progress, remaining time, plant health, watering reminders, notes, and care actions based on data saved for each plant instead of estimates.',
    action: 'Continue'
  },
  {
    number: '05',
    title: 'Open the 3D garden view',
    description: 'Use the circular floating button at the bottom-right of the garden page to open the lightweight 3D garden view. It gives you a quick spatial look at your plot without heavy visual overhead.',
    action: 'Continue'
  },
  {
    number: '06',
    title: 'Keep checking in',
    description: 'Use the garden dashboard to water, weed, diagnose, and note plant changes. The app keeps your plant timeline and maintenance history available for real-world daily use.',
    action: 'Finish tutorial'
  }
];

export default function FirstUseTutorial({ setCurrentScreen }) {
  const [stepIndex, setStepIndex] = useState(0);
  const step = TUTORIAL_STEPS[stepIndex];
  const isLastStep = stepIndex === TUTORIAL_STEPS.length - 1;

  const finishTutorial = () => {
    localStorage.setItem('leafy_tutorial_completed', 'true');
    setCurrentScreen('main');
  };

  const handleAction = () => {
    if (isLastStep) {
      finishTutorial();
      return;
    }

    setStepIndex((current) => current + 1);
  };

  return (
    <main className="first-use-tutorial" aria-labelledby="tutorial-title">
      <section className="tutorial-card">
        <div className="tutorial-header">
          <span className="tutorial-label">Leafy guide</span>
          <button type="button" className="tutorial-skip" onClick={finishTutorial}>Skip tutorial</button>
        </div>

        <div className="tutorial-progress" aria-label={`Step ${stepIndex + 1} of ${TUTORIAL_STEPS.length}`}>
          {TUTORIAL_STEPS.map((item, index) => (
            <span key={item.number} className={index <= stepIndex ? 'complete' : ''} />
          ))}
        </div>

        <div className="tutorial-body">
          {step.title === 'Open the 3D garden view' && (
            <div className="tutorial-fab-demo" aria-hidden="true">
              <div className="tutorial-fab-spot" />
              <div className="tutorial-fab-button">
                <img
                  src={garden3DIcon}
                  alt="Offline 3D view icon"
                  style={{ width: '24px', height: '24px', objectFit: 'contain' }}
                />
              </div>
            </div>
          )}

          <div className="tutorial-step-number">{step.number}</div>
          <h1 id="tutorial-title">{step.title}</h1>
          <p>{step.description}</p>
        </div>

        <div className="tutorial-actions">
          {stepIndex > 0 ? (
            <button type="button" className="tutorial-back app-back-button" onClick={() => setStepIndex((current) => current - 1)}>
              Back
            </button>
          ) : (
            /* Reserves the Back slot on the first step so the action row keeps an
               identical width and the Continue button never shifts sideways. */
            <span className="tutorial-back app-back-button tutorial-back-placeholder" aria-hidden="true" />
          )}
          <button type="button" className="tutorial-primary" onClick={handleAction}>
            {step.action}
          </button>
        </div>

        <p className="tutorial-count">Step {stepIndex + 1} of {TUTORIAL_STEPS.length}</p>
      </section>
    </main>
  );
}
