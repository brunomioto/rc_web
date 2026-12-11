// Small helpers for messages shown to the user.

/** "1 reach", "3 reaches". */
export function cnt(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
