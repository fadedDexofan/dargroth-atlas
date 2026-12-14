// The plan worker is a classic script. Keep its type imports outside its entry point.
import type * as Floor from '../src/floor.js';

declare global {
  type PlanWorkerFloor = typeof Floor;
  type PlanWorkerJob = Floor.Job;
  type PlanWorkerFrame = Floor.Frame;
}
