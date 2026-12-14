// Only registered codes may reach the asset loader. Unknown languages use English.
export const locales = ['en', 'ru'];

/** @param {string | null} [request] */
export function resolveLocale(request) {
  const code = request?.toLowerCase().split(/[-_]/, 1)[0];

  return code !== undefined && locales.includes(code) ? code : locales[0];
}

/**
 * @param {Record<string, unknown>} pack
 * @returns {(message: string) => string}
 */
export function translator(pack) {
  return (message) =>
    Object.hasOwn(pack, message) && typeof pack[message] === 'string' && pack[message].trim()
      ? pack[message]
      : message;
}
