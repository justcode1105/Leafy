import React, { useEffect, useMemo, useState } from 'react';
import './styles/ResultScreen.css';
import { t } from '../i18n';
import { hasContent, cleanValue } from '../utils/unknownFields';
import { loadHerbNote, saveHerbNote } from '../services/gardenStorage';

const valueText = (value) => {
  const cleaned = cleanValue(value);
  if (cleaned === null) return '';
  if (Array.isArray(cleaned)) return cleaned.map((item) => typeof item === 'string' ? item : Object.values(item || {}).filter(Boolean).join(' — ')).join('\n');
  if (cleaned && typeof cleaned === 'object') return Object.entries(cleaned).map(([key, item]) => `${key}: ${valueText(item)}`).join('\n');
  return String(cleaned);
};

/**
 * Render one labelled detail, or nothing at all when the value is unknown.
 * Labels that only rendered "Unknown" were pure noise on the page.
 */
function Detail({ label, value }) {
  if (!hasContent(value)) return null;
  const labelLength = label.replace(/[^\p{L}\p{N}]+/gu, '').length;
  const labelWidth = labelLength > 21 ? 'herb-detail-wide' : '';
  return <div className={`herb-detail ${labelWidth}`}><span className="herb-detail-label">{label}</span><p>{valueText(value)}</p></div>;
}

/** Render a titled grid of details, skipping the whole block when empty. */
function DetailGrid({ details, className = 'guide-detail-grid' }) {
  const visible = details.filter((detail) => hasContent(detail.value));
  if (!visible.length) return null;
  return <div className={className}>{visible.map((detail) => <Detail key={detail.label} {...detail} />)}</div>;
}

function GuideSection({ children, tone = '' }) {
  return <section className={`guide-section ${tone}`}>{children}</section>;
}

export default function ResultScreen({ resultData, herbImage, setCurrentScreen, onSave, language = 'en' }) {
  const imageObjectURL = useMemo(() => herbImage ? URL.createObjectURL(herbImage) : null, [herbImage]);
  const [notes, setNotes] = useState('');
  const [saved, setSaved] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);

  useEffect(() => () => {
    if (imageObjectURL) URL.revokeObjectURL(imageObjectURL);
  }, [imageObjectURL]);

  // Notes were written to a per-herb localStorage key but never read back, so
  // the textarea was always blank. Load them from the shared, account-scoped
  // store instead.
  useEffect(() => {
    let cancelled = false;
    const herbName = resultData?.name || resultData?.herbName;
    if (!herbName) return undefined;

    loadHerbNote(herbName).then((stored) => {
      if (!cancelled && stored) setNotes(stored);
    });
    return () => { cancelled = true; };
  }, [resultData?.name, resultData?.herbName]);

  const responseData = resultData?.data || resultData || {};
  const detection = resultData?.detection || responseData.detection || {};
  const profile = responseData.profile || resultData?.herbProfile || {};
  const identification = profile.identification || {};
  const uses = profile.uses || {};
  const safety = profile.safety || {};
  const lookalikes = profile.lookalikes || {};
  const habitat = profile.habitatSeason || {};
  const nextActions = profile.nextActions || {};
  // Unknown placeholders are stripped up front so headers, sections and the
  // shared/exported text all agree on what is real information.
  const knownIdentification = cleanValue(identification) || {};
  const knownUses = cleanValue(uses) || {};
  const knownSafety = cleanValue(safety) || {};
  const knownLookalikes = cleanValue(lookalikes) || {};
  const knownHabitat = cleanValue(habitat) || {};
  const knownNextActions = cleanValue(nextActions) || {};

  const rawHerbName = responseData.herb || identification.commonName || resultData?.herbName || responseData.name || detection.class || detection.label;
  const herbName = hasContent(rawHerbName) ? String(rawHerbName).trim() : 'Unknown plant';
  const herbImageUrl = resultData?.image_url || responseData.image_url || imageObjectURL;
  const details = responseData.info || resultData?.details || resultData?.explanation || responseData.explanation;
  const confidence = responseData.confidence ?? detection.confidence ?? resultData?.confidence;
  const confidenceLabel = identification.confidenceScore && identification.confidenceScore !== 'Unknown'
    ? identification.confidenceScore
    : typeof confidence === 'number' ? `${Math.round(confidence * 100)}%` : 'Unknown';
  const confidenceRatio = typeof confidence === 'number'
    ? Math.max(0, Math.min(1, confidence))
    : (() => {
      const percent = confidenceLabel.match(/(\d+(?:\.\d+)?)\s*%/);
      return percent ? Math.max(0, Math.min(1, Number(percent[1]) / 100)) : null;
    })();
  const hasConfidence = hasContent(confidenceLabel);
  const confidenceTone = confidenceRatio === null
    ? 'unknown'
    : confidenceRatio >= 0.75 ? 'high' : confidenceRatio >= 0.45 ? 'medium' : 'low';

  // Shared/exported text must skip unknown fields for the same reason the
  // on-screen details do.
  const guideText = [
    `Herb identification: ${herbName}`,
    ...(hasConfidence ? [`Confidence: ${confidenceLabel}`] : []),
    ...Object.entries(cleanValue(profile) || {}).map(([section, fields]) => {
      const known = cleanValue(fields);
      const lines = Object.entries(known || {})
        .filter(([, value]) => hasContent(value))
        .map(([field, value]) => `- ${field}: ${valueText(value)}`);
      return lines.length ? `${section}\n${lines.join('\n')}` : null;
    }).filter(Boolean),
  ].join('\n\n');

  const saveIdentification = () => {
    onSave?.();
    setSaved(true);
  };

  const saveNotes = () => {
    // One keyed record per account instead of an unbounded
    // `leafy_herb_notes_<herbName>` key per herb.
    saveHerbNote(herbName, notes.trim());
  };

  const shareGuide = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: `${herbName} — Leafy`, text: guideText }); }
      catch (error) { if (error.name !== 'AbortError') console.warn('Share was unavailable.', error); }
      return;
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(guideText)}`, '_blank', 'noopener,noreferrer');
  };

  const exportGuide = () => {
    const blob = new Blob([guideText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${herbName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-leafy-guide.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const reportMisidentification = () => {
    const subject = encodeURIComponent(`Possible plant misidentification: ${herbName}`);
    const body = encodeURIComponent(`I would like to report a possible misidentification in Leafy.\n\n${guideText}\n\nPlease add details about the correction here:`);
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
  };

  const verifyWithExpert = () => {
    const query = encodeURIComponent(`${herbName} plant identification expert Zimbabwe`);
    window.open(`https://www.google.com/search?q=${query}`, '_blank', 'noopener,noreferrer');
  };

  if (resultData?.identificationError) {
    return (
      <main className="result-container herb-guide-page">
        <button className="guide-back-button" onClick={() => setCurrentScreen('main')}>{t('scan_another_herb', language)}</button>
        <section className="identification-error" role="alert">
          <span className="identification-error-icon" aria-hidden="true">!</span>
          <h1>Identification could not be completed</h1>
          <p>{resultData.identificationError}</p>
          <p>Try again with a clear, close-up photo of the whole plant. If asked to sign in again, do so to renew Gemini access.</p>
          <button className="guide-back-button" onClick={() => setCurrentScreen('main')}>Try another photo</button>
        </section>
      </main>
    );
  }

  return (
    <main className="result-container herb-guide-page">
      <button className="guide-back-button" onClick={() => setCurrentScreen('main')}>
        {t('scan_another_herb', language)}
      </button>

      <article className="herb-guide-card">
        {herbImageUrl && (
          <div className="guide-hero-image-wrap">
            <img
              src={herbImageUrl}
              alt={`Uploaded photo of ${herbName}`}
              onError={(event) => {
                if (imageObjectURL && event.currentTarget.src !== imageObjectURL) event.currentTarget.src = imageObjectURL;
                else event.currentTarget.style.display = 'none';
              }}
              className="guide-hero-image"
            />
          </div>
        )}

        <header className="guide-title-block">
          <h1>{herbName}</h1>
          {hasContent(identification.scientificName) && (
            <p className="guide-scientific-name">{valueText(identification.scientificName)}</p>
          )}
          {hasConfidence && (
            <div className={`guide-confidence confidence-${confidenceTone}`} aria-label={`Confidence level: ${confidenceTone}, ${confidenceLabel}`}>{t('detection_confidence', language)} <strong>{confidenceLabel}</strong></div>
          )}
        </header>

        <div className="guide-section-grid">
          {hasContent(knownIdentification) && (
            <GuideSection>
              <DetailGrid details={[
                { label: 'Common name', value: knownIdentification.commonName || herbName },
                { label: 'Scientific name', value: knownIdentification.scientificName },
                { label: 'Ndebele name', value: knownIdentification.ndebeleName },
                { label: 'Shona name', value: knownIdentification.shonaName },
                { label: 'Family', value: knownIdentification.family },
                { label: 'Confidence score', value: hasConfidence ? confidenceLabel : null },
              ]} />
              <Detail label="Top alternatives" value={knownIdentification.alternatives} />
              <Detail label="Key features from photo" value={knownIdentification.keyFeatures} />
            </GuideSection>
          )}

          {hasContent(knownUses) && (
            <GuideSection>
              <DetailGrid details={[
                { label: 'Culinary', value: knownUses.culinary },
                { label: 'Traditional', value: knownUses.traditional || cleanValue(details) },
                { label: 'Medicinal use · evidence level', value: knownUses.medicinalEvidence },
                { label: 'Preparation', value: knownUses.preparation },
                { label: 'Side effects & interactions', value: knownUses.sideEffectsInteractions },
              ]} />
            </GuideSection>
          )}

          {hasContent(knownSafety) && (
            <GuideSection tone="safety-section">
              {hasContent(knownSafety.classification) && (
                <p className="safety-classification">{valueText(knownSafety.classification)}</p>
              )}
              <DetailGrid details={[
                { label: 'Toxic parts', value: knownSafety.toxicParts },
                { label: 'Possible symptoms', value: knownSafety.symptoms },
                { label: 'First aid', value: knownSafety.firstAid },
                { label: 'Contraindications', value: knownSafety.contraindications },
                { label: 'Legal status', value: knownSafety.legalStatus },
              ]} />
            </GuideSection>
          )}

          {hasContent(knownLookalikes) && (
            <GuideSection>
              <DetailGrid details={[
                { label: 'Dangerous lookalikes', value: knownLookalikes.dangerousLookalikes },
                { label: 'Key differences', value: knownLookalikes.keyDifferences },
                { label: 'Verification checklist', value: knownLookalikes.verificationChecklist },
              ]} />
            </GuideSection>
          )}

          {hasContent(knownHabitat) && (
            <GuideSection>
              <DetailGrid details={[
                { label: 'Native / invasive', value: knownHabitat.nativeOrInvasive },
                { label: 'Range', value: knownHabitat.range },
                { label: 'Habitat', value: knownHabitat.habitat },
                { label: 'Season', value: knownHabitat.season },
                { label: 'Conservation status', value: knownHabitat.conservationStatus },
                { label: 'Ethical harvesting', value: knownHabitat.ethicalHarvesting },
              ]} />
            </GuideSection>
          )}

        </div>

        {!profile.identification && hasContent(details) && <p className="legacy-guide-note">{valueText(details)}</p>}
      </article>

      <button type="button" className="guide-more-button" onClick={() => setActionsOpen(true)}>
        More actions
      </button>
      {actionsOpen && (
        <div className="guide-actions-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setActionsOpen(false); }}>
          <section className="guide-actions-dialog" role="dialog" aria-modal="true" aria-label="Identification actions">
            <button type="button" className="guide-actions-close" aria-label="Close actions" onClick={() => setActionsOpen(false)}>×</button>
            {hasContent(knownNextActions.disclaimer) && (
              <p className="guide-disclaimer">{valueText(knownNextActions.disclaimer)}</p>
            )}
            <div className="guide-actions-grid">
              <button type="button" onClick={saveIdentification}>{saved ? 'Saved ✓' : 'Save identification'}</button>
              <button type="button" onClick={shareGuide}>Share</button>
              <button type="button" onClick={exportGuide}>Export</button>
              <button type="button" onClick={reportMisidentification}>Report misidentification</button>
              <button type="button" onClick={verifyWithExpert}>Verify with expert</button>
            </div>
            <label className="guide-notes-label" htmlFor="herb-identification-notes">Notes</label>
            <textarea id="herb-identification-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Add observations, location, or follow-up notes…" />
            <button type="button" className="save-notes-button" onClick={saveNotes}>Save notes</button>
          </section>
        </div>
      )}
    </main>
  );
}
