import { useEffect, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'
import { t } from '../../i18n'
import './DiseaseScreen.css'

type Screen = 'garden_dashboard'

type UploadPanelProps = {
  selectedFile: File | null
  isLoading: boolean
  errorMessage: string
  onFileSelected: (file: File | undefined) => void
  onAnalyze: () => void
  setCurrentScreen: (screen: Screen) => void
  language?: string
}

export default function DiseaseScreen({
  selectedFile,
  setCurrentScreen,
  isLoading,
  errorMessage,
  onFileSelected,
  onAnalyze,
  language = 'en'
}: UploadPanelProps) {
  const [isDragging, setIsDragging] = useState(false)
  const [previewUrl, setPreviewUrl] = useState('')

  useEffect(() => {
    if (!selectedFile) return undefined
    const objectUrl = URL.createObjectURL(selectedFile)
    setPreviewUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [selectedFile])

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    onFileSelected(event.target.files?.[0])
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setIsDragging(false)
    onFileSelected(event.dataTransfer.files[0])
  }

  return (
    <div className="disease-screen">    {/* ← added wrapper class */}
      <button className="back-home-btn app-back-button" onClick={() => setCurrentScreen('garden_dashboard')}>
        {t('garden_home', language)}
      </button>

      {/* Drop zone – now uses .upload-zone */}
      <div
        className={`upload-zone ${isDragging ? 'dragging' : ''} ${previewUrl ? 'has-preview' : ''}`}
        onDragEnter={(event) => {
          event.preventDefault()
          setIsDragging(true)
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
      >
        {previewUrl ? (
          <img
            src={previewUrl}
            alt="Selected crop leaf"
          />
        ) : (
          <div className="upload-icon" aria-hidden="true">+</div>
        )}

        <div className="upload-info">
          <strong>{previewUrl ? selectedFile?.name : t('leaf_drop_prompt', language)}</strong>
          <span>{previewUrl ? t('ready_for_analysis', language) : t('choose_photo_prompt', language)}</span>
        </div>

        <label className="choose-file-label">
          {previewUrl ? t('choose_another_image', language) : t('choose_image', language)}
          <input type="file" accept="image/*" onChange={handleFileChange} />
        </label>
      </div>

      <button
        className="btn-analyze"
        type="button"
        onClick={onAnalyze}
        disabled={!selectedFile || isLoading}
      >
        {isLoading ? (
          <>
            <span className="spinner" />
            {t('reading_leaf', language)}
          </>
        ) : (
          t('analyze_image', language)
        )}
      </button>

      <p className="hint-text">
        {t('best_results_hint', language)}
      </p>

      {errorMessage && (
        <p className="error-message" role="alert">
          {errorMessage}
        </p>
      )}
    </div>
  )
}