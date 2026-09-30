// The identification API fills every field it could not determine with the
// literal placeholder "Unknown" (see UNKNOWN_HERB_PROFILE in
// backend2/src/detection.js). Rendering those produces rows and paragraphs
// that say nothing, so they are filtered out before display.

/**
 * Matches the placeholder values the API uses for undetermined fields.
 *
 * These must be whole-value matches. A prefix/substring match would discard
 * real answers that merely start with a placeholder word, such as
 * "None known to be safe" or the family name "Unknownaceae".
 */
const UNKNOWN_PLACEHOLDER = new RegExp(
  [
    '^unknown(\\s+plant)?$',
    '^not (supplied|provided|available|known|verified)$',
    '^(n/?a|none|not applicable|not known|not recorded)$',
    '^-{2,}$',
    '^\\?+$',
  ].join('|'),
  'i',
);

export const isUnknownText = (text) =>
  typeof text === 'string' && UNKNOWN_PLACEHOLDER.test(text.trim());

/** True when a value carries real information worth showing. */
export const hasContent = (value) => {
  if (value === null || value === undefined) return false;
  if (Array.isArray(value)) return value.some(hasContent);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 && !isUnknownText(trimmed);
  }
  if (typeof value === 'object') return Object.values(value).some(hasContent);
  return true;
};

/** Drop unknown entries from arrays/objects so partial data still renders. */
export const cleanValue = (value) => {
  if (Array.isArray(value)) return value.map(cleanValue).filter(hasContent);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return isUnknownText(trimmed) ? null : trimmed;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
      .map(([key, item]) => [key, cleanValue(item)])
      .filter(([, item]) => hasContent(item));
    return entries.length ? Object.fromEntries(entries) : null;
  }
  return value;
};