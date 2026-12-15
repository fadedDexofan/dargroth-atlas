// Only registered codes may reach the asset loader. Unknown languages use English.
export const locales: [string, ...string[]] = ['en', 'ru'];

export function resolveLocale(request?: string | null) {
  const code = request?.toLowerCase().split(/[-_]/, 1)[0];

  return code !== undefined && locales.includes(code) ? code : locales[0];
}

export function translator(pack: Record<string, unknown>): (message: string) => string {
  return (message) =>
    Object.hasOwn(pack, message) && typeof pack[message] === 'string' && pack[message].trim() ? pack[message] : message;
}
