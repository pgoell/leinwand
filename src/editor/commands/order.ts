const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const digit = (character = "0") => DIGITS.indexOf(character);

function next(key: string) {
  for (let index = key.length - 1; index >= 0; index--) {
    const raised = DIGITS[digit(key[index]) + 1];
    if (raised && raised !== "0") return key.slice(0, index) + raised;
  }
  return `${key}V`;
}

/**
 * An order key strictly between two others, compared as plain strings. Without
 * `before` it comes first, without `after` it comes last.
 *
 * @returns undefined if there is no room, as between `a` and `a0`. Keys made here always leave room.
 */
export function between(before = "", after?: string): string | undefined {
  if (after === undefined) return next(before);
  if (before >= after) return undefined;
  let shared = 0;
  while (shared < after.length && (before[shared] ?? "0") === after[shared]) shared++;
  if (shared === after.length) return undefined;
  const low = digit(before[shared]);
  const high = digit(after[shared]);
  if (low < 0 || high < 0) return undefined;
  const head = after.slice(0, shared);
  if (high - low > 1) return head + DIGITS[(low + high) >> 1];
  if (after.length > shared + 1) return head + after[shared];
  return head + DIGITS[low] + next(before.slice(shared + 1));
}

/** The next `count` keys after `last`. */
export function keysAfter(last: string, count: number) {
  const keys: string[] = [];
  for (let index = 0; index < count; index++) keys.push(next(keys.at(-1) ?? last));
  return keys;
}

/**
 * The new keys that bring blocks into a sequence: only the moved ones get one,
 * unless the others leave no room between them.
 *
 * @param sequence every block with the key it has now, in the order that is wanted
 */
export function arrange(sequence: { id: string; order: string }[], moved: Set<string>) {
  const keys = new Map<string, string>();
  let before: string | undefined;
  for (const [index, { id, order }] of sequence.entries()) {
    if (!moved.has(id)) {
      before = order;
      continue;
    }
    const after = sequence.slice(index).find((each) => !moved.has(each.id))?.order;
    before = between(before, after);
    if (before === undefined) {
      const fresh = keysAfter("a0", sequence.length);
      return new Map(sequence.map((each, place) => [each.id, fresh[place] ?? ""]));
    }
    keys.set(id, before);
  }
  return keys;
}
