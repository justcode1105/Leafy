import './styles/HerbPricesScreen.css';
import { t } from '../i18n';

export default function HerbPricesScreen({ setCurrentScreen, language = 'en' }) {
  return (
    <main className="herb-prices-screen">
      <header className="herb-prices-header">
        <button type="button" className="prices-back-button app-back-button" onClick={() => setCurrentScreen('main')}>{t('back_to_home', language)}</button>
        <span className="prices-eyebrow">{t('coming_soon', language)}</span>
        <h1>{t('herb_prices', language)}</h1>
        <p>{t('live_prices_note', language)}</p>
      </header>
      <section className="prices-under-construction" aria-labelledby="prices-under-construction-title">
        <div className="construction-mark" aria-hidden="true">{t('in_progress', language)}</div>
        <h2 id="prices-under-construction-title">{t('under_construction', language)}</h2>
        <p>
          {t('prices_under_construction', language)}
        </p>
        <button type="button" className="prices-back-button app-back-button" onClick={() => setCurrentScreen('main')}>{t('return_home', language)}</button>
      </section>
    </main>
  );
}
