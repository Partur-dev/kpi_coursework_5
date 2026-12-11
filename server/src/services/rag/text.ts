// Підготовка тексту до векторизації: нормалізація і поділ на фрагменти (чанки)

/** Однакові переноси рядків, без зайвих пробілів і порожніх рядків */
export function normalize(text: string): string {
  return text
    .replace(/\0/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Чанкінг: абзаци → речення → жорсткий поділ, жадібне пакування до size символів
 *  з перекриттям overlap, щоб думка на межі чанків не губилась.
 *  Розмір у символах, не в токенах — для e5-small (512 токенів) 1000 символів з запасом */
export function chunkText(text: string, size = 1000, overlap = 200): string[] {
  const pieces = text
    .split(/\n{2,}/)
    .flatMap((paragraph) => (paragraph.length <= size ? [paragraph] : paragraph.split(/(?<=[.!?…])\s+/)))
    .flatMap((sentence) => (sentence.length <= size ? [sentence] : (sentence.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? [])))
    .filter((piece) => piece.trim());
  const result: string[] = [];
  let current = '';
  for (const piece of pieces) {
    if (current && current.length + piece.length + 1 > size) {
      result.push(current);
      const tail = current.slice(-overlap);
      current = tail.slice(tail.indexOf(' ') + 1); // перекриття з межі слова
    }
    current = current ? `${current}\n${piece}` : piece;
  }
  if (current.trim()) result.push(current);
  return result;
}
