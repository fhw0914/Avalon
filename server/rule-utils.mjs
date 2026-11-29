export function requireThat(condition, code) {
  if (!condition) throw Object.assign(new Error(code), {code});
}

// Rejection sampling keeps seat and card arrangements unbiased.
export function randomInt(limit) {
  const array = new Uint32Array(1);
  const ceiling = 2 ** 32 - ((2 ** 32) % limit);
  do { crypto.getRandomValues(array); } while (array[0] >= ceiling);
  return array[0] % limit;
}
