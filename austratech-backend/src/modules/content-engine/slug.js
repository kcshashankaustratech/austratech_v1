export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** "Hello, Wörld! 2026" -> "hello-world-2026". Accents are folded, everything else non-alphanumeric becomes "-". */
export function slugify(input, maxLength = 80) {
  const s = String(input ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
  return s;
}

/** Appends -2, -3 ... until `taken(candidate)` is false, keeping the result within maxLength. */
export async function uniqueSlug(base, taken, maxLength = 80, attempts = 50) {
  if (!(await taken(base))) return base;
  for (let n = 2; n <= attempts; n++) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, maxLength - suffix.length).replace(/-+$/g, '')}${suffix}`;
    if (!(await taken(candidate))) return candidate;
  }
  return null;
}
