import './SettingsInfo.css';

export default function AboutScreen({ setCurrentScreen }) {
  return (
    <div className="about-screen">
      <button className="app-back-button" onClick={() => setCurrentScreen('settings')}>Back</button>

      <div className="about-panel">
        <div className="about-badge">Leafy</div>
        <h2>About Leafy</h2>

        <p>
          Leafy is a smart plant and herb recognition app designed to help users identify commonly found plants
          and medicinal herbs from a photo. The app provides useful guidance on plant care, growing conditions,
          garden planning, and general plant knowledge in a simple, user-friendly experience.
        </p>

        <div className="about-section">
          <h3>Designed by</h3>
          <ul className="about-list">
            <li>Nyoni Methembe</li>
            <li>Moyo Gladson M</li>
            <li>Zhou Anele P</li>
          </ul>
        </div>

        <div className="about-quote">
          <p>
            Leafy combines image recognition, plant information, and practical gardening support to help students,
            hobby gardeners, and everyday users learn more about the plants around them.
          </p>
        </div>

        <p className="about-copyright">
          © 2026 Leafy. All rights reserved. This application is protected by copyright and may not be copied,
          distributed, or reproduced without permission from the creators.
        </p>
      </div>
    </div>
  );
}