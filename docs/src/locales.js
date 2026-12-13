// Only registered codes may reach the asset loader. Unknown languages use English.
export const locales = ['en', 'ru'];

export function resolveLocale(request) {
  const code = request?.toLowerCase().split(/[-_]/, 1)[0];

  return locales.includes(code) ? code : locales[0];
}

export function translator(pack) {
  return (message) =>
    Object.hasOwn(pack, message) && typeof pack[message] === 'string' && pack[message].trim()
      ? pack[message]
      : message;
}
