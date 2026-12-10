/**
 * Removes the "thinking" block some models put before the answer. While that
 * block is still being written there is no answer yet, so nothing is shown.
 */
export function stripThinking(text: string): string {
  const trimmed = text.trimStart();
  if (trimmed !== '' && '<think>'.startsWith(trimmed)) return '';
  if (!trimmed.startsWith('<think>')) return trimmed;
  const end = trimmed.indexOf('</think>');
  return end < 0 ? '' : trimmed.slice(end + '</think>'.length).trimStart();
}
