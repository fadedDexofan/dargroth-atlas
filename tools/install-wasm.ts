import { chmodSync, copyFileSync } from 'node:fs';

const output = 'web/src/layout.wasm';
copyFileSync('target/wasm32-unknown-unknown/release/atlas_wasm.wasm', output);
chmodSync(output, 0o644);
