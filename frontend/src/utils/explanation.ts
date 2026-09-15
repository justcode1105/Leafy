import type { ExplanationSections } from '../types'

export function parseExplanation(explanation: string): ExplanationSections {
  const sections: ExplanationSections = { detectedIssue: '', cause: '', symptoms: '', recommendations: '' }
  let currentSection: keyof ExplanationSections | null = null

  explanation.split('\n').forEach((line) => {
    const heading = line.replace(/^#+\s*/, '').trim().toLowerCase()
    if (heading === 'detected issue') currentSection = 'detectedIssue'
    else if (heading === 'cause') currentSection = 'cause'
    else if (heading === 'symptoms') currentSection = 'symptoms'
    else if (heading === 'recommendations') currentSection = 'recommendations'
    else if (currentSection && line.trim()) sections[currentSection] += `${line.trim()}\n`
  })

  if (!sections.detectedIssue && !sections.cause && !sections.symptoms && !sections.recommendations) sections.detectedIssue = explanation
  return sections
}
