// A field value as a person reads it (a form placeholder, a preview): text and numbers as written, a list of
// scalars comma-joined, any other list or object as JSON. Never `[object Object]`.
function isScalar(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

export function fieldValueText(value: unknown): string {
  if (value === undefined || value === null) return '';

  if (isScalar(value)) return String(value);

  if (Array.isArray(value) && value.every(isScalar)) return value.map(String).join(', ');

  return JSON.stringify(value);
}
