export const normalizeText = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('en')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')

export const isExactCanonicalGuess = (guess: string, word: string) =>
  normalizeText(guess) === normalizeText(word)

export const containsCanonicalWord = (candidate: string, word: string) => {
  const normalizedCandidate = ` ${normalizeText(candidate)} `
  const normalizedWord = normalizeText(word)
  return normalizedWord.length > 0 && normalizedCandidate.includes(` ${normalizedWord} `)
}
