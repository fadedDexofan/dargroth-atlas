export function entry<T>(values: ArrayLike<T>, index: number): T {
  const value = values[index];
  if (value === undefined) throw RangeError(`Missing entry ${index} in a sequence of length ${values.length}`);
  return value;
}

// Keep typed-array reads at their call sites in the renderer. Combining
// different buffer types in one indexed read slows down ray traversal.
export function required<T>(value: T | undefined): T {
  if (value === undefined) throw RangeError('Missing buffer element');
  return value;
}

export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
