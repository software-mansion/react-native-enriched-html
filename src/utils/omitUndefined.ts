/**
 * Returns a shallow copy of `obj` without the keys whose value is `undefined`.
 */
export function omitUndefined<T extends object>(
  obj: T | null | undefined
): Partial<T> {
  const result: Partial<T> = {};
  if (!obj) {
    return result;
  }

  for (const key of Object.keys(obj) as (keyof T)[]) {
    if (obj[key] !== undefined) {
      result[key] = obj[key];
    }
  }
  return result;
}
