import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

// Playwright injects a classic script. Strip only types, leaving site-relative imports untouched.
const source = readFileSync(new URL('probe.ts', import.meta.url), 'utf8');
process.stdout.write(stripTypeScriptTypes(source));
