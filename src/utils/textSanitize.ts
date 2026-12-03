/** Checks whether a string contains ASCII control characters (0x00-0x1F, 0x7F). */
export function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/** Checks whether a string contains control characters or template/HTML delimiters (<>{}). */
export function hasUnsafeTextChar(value: string): boolean {
  if (hasControlChar(value)) return true;
  return /[<>{}]/.test(value);
}
