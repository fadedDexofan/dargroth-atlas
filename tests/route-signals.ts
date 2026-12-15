import assert from 'node:assert/strict';
import { automaticSteps, signals } from '#atlas/story';

for (const [event, id] of Object.entries(signals)) {
  assert.deepEqual(automaticSteps([event]), { [id]: true });
}
assert.deepEqual(automaticSteps(['unknown']), {});

// data_coverage.py matches each signal to its objective in the exported route.
process.stdout.write(JSON.stringify(signals));
