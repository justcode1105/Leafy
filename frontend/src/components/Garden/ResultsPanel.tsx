import './ResultsPanel.css'
import { t } from '../../i18n'

export type AnalysisResult = {
  explanation: string
  detection: unknown
}

export type ExplanationSections = {
  detectedIssue: string
  cause: string
  symptoms: string
  recommendations: string
}

export type HistoryItem = AnalysisResult & {
  id: string
  fileName: string
  createdAt: string | null
}

type ResultsPanelProps = {
  sections: ExplanationSections | string | { explanation: string; detection?: unknown } | null
  isLoading: boolean
  history: HistoryItem[]
  isHistoryLoading: boolean
  onSelectHistory: (item: HistoryItem) => void
  onBackToGarden: () => void
  language?: string
}

function cleanFormattedText(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1')
    .replace(/\*\*|__/g, '')
    .replace(/`/g, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
}

// Helper to parse raw markdown or objects into structured sections seamlessly
function parseExplanation(input: ResultsPanelProps['sections']): ExplanationSections | null {
  if (!input) return null

  if (typeof input === 'object' && 'detectedIssue' in input && input.detectedIssue) {
    const structured = input as ExplanationSections
    return {
      detectedIssue: cleanFormattedText(structured.detectedIssue),
      cause: cleanFormattedText(structured.cause),
      symptoms: cleanFormattedText(structured.symptoms),
      recommendations: cleanFormattedText(structured.recommendations)
    }
  }

  let text = ''
  if (typeof input === 'object' && 'explanation' in input && typeof input.explanation === 'string') {
    text = input.explanation
  } else if (typeof input === 'string') {
    text = input
  }

  if (!text) return null

  const parsed: ExplanationSections = {
    detectedIssue: '',
    cause: '',
    symptoms: '',
    recommendations: ''
  }

  const parts = text.split(/###\s+/)
  parts.forEach(part => {
    const lines = part.trim().split('\n')
    const header = lines[0].toLowerCase().trim()
    const content = cleanFormattedText(lines.slice(1).join('\n'))

    if (header.includes('detected issue')) {
      parsed.detectedIssue = content
    } else if (header.includes('cause')) {
      parsed.cause = content
    } else if (header.includes('symptoms')) {
      parsed.symptoms = content
    } else if (header.includes('recommendations')) {
      parsed.recommendations = content
    }
  })

  return parsed
}

export function ResultsPanel({
  sections,
  isLoading,
  history,
  isHistoryLoading,
  onSelectHistory,
  onBackToGarden,
  language = 'en'
}: ResultsPanelProps) {
  const currentSections = parseExplanation(sections)

  return (
    <div className="results-panel">
      <button className="back-to-garden-button app-back-button" type="button" onClick={onBackToGarden}>
        {t('back_to_garden', language)}
      </button>

      {/* Empty state */}
      {!currentSections && !isLoading && (
        <div className="results-empty">
          <span className="label">01</span>
          <h2>{t('your_field_notes', language)}</h2>
          <p>{t('upload_crop_leaf', language)}</p>
        </div>
      )}

      {/* Loading state */}
      {isLoading && (
        <div className="results-loading">
          <div className="spinner-lg" />
          <h2>{t('reviewing_leaf', language)}</h2>
          <p>{t('comparing_patterns', language)}</p>
        </div>
      )}

      {/* Results content */}
      {currentSections && (
        <article className="results-article">
          <div className="results-header">
            <div>
              <p className="label">{t('assessment_complete', language)}</p>
              <h2>{t('what_we_found', language)}</h2>
            </div>
            <span className="badge">{t('field_guide', language)}</span>
          </div>

          <ResultSection title={t('detected_issue', language)} content={currentSections.detectedIssue} />
          <ResultSection
            title={t('cause', language)}
            content={currentSections.cause || 'The likely cause could not be determined from the image alone.'}
          />
          <ResultSection
            title={t('symptoms', language)}
            content={currentSections.symptoms || 'Check the leaf closely for changes that match the assessment above.'}
          />
          <ResultSection
            title={t('recommendations', language)}
            content={currentSections.recommendations || 'Speak with a local agricultural extension officer for crop‑specific treatment guidance.'}
          />

          <p className="results-footer">
            {t('field_guide_note', language)}
          </p>
        </article>
      )}

      {/* History section */}
      {history.length > 0 && (
        <div className="history-section">
          <div className="history-header">
            <h3>{t('saved_responses', language)}</h3>
            {isHistoryLoading && <span>{t('loading', language)}</span>}
          </div>
          <div className="history-list">
            {history.slice(0, 5).map((item) => (
              <button
                key={item.id}
                type="button"
                className="history-item"
                onClick={() => onSelectHistory(item)}
              >
                <span className="name">{item.fileName}</span>
                <span className="date">
                  {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : t('recent', language)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// Helper component for each result section
function ResultSection({ title, content }: { title: string; content: string }) {
  return (
    <section className="result-section">
      <h3>{title}</h3>
      <p>{content}</p>
    </section>
  )
}

// Export as both default and named to prevent import mismatch errors
export default ResultsPanel
