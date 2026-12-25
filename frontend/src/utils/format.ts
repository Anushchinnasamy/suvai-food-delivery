/** Backend deliveryTime already reads "23-49 mins" — never append "mins" twice. */
export function deliveryTimeLabel(value: string | null | undefined): string {
  if (!value) return '';
  const v = value.trim().replace(/(\bmins?)\s+\1\b/gi, '$1');
  return /\bmins?\b/i.test(v) ? v : `${v} mins`;
}

/** Normalized comparison key for address dedupe (mirrors backend rule). */
export function addressKey(a: {
  label?: string | null; flat?: string | null; street?: string | null;
  city?: string | null; pinCode?: string | null;
}): string {
  const norm = (s?: string | null) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  return [norm(a.label || 'Home'), norm(a.flat), norm(a.street),
    norm(a.city || 'Chennai'), norm(a.pinCode)].join('|');
}
