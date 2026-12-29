const withoutAccents = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** What the person types, shown at once as it will be saved: they sign in with what they read. */
export function typedUsername(value: string): string {
  return withoutAccents(value)
    .trimStart()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._@+-]/g, '');
}

export function generateUsername(firstName: string, lastName: string): string {
  const normalizePart = (value: string) =>
    withoutAccents(value.trim())
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '');
  const first = normalizePart(firstName);
  const last = normalizePart(lastName);
  return first && last ? `${first}.${last}` : '';
}
