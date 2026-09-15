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
