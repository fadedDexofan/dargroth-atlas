import { readFileSync } from 'node:fs';

function config(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const parsed: unknown = JSON.parse(readFileSync('.oxfmtrc.json', 'utf8'));
if (!config(parsed)) throw Error('Invalid Oxfmt configuration');
export const options = parsed;
