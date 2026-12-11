/*
 * Safe stemmer.
 *
 * The raw Porter stemmer over-stems short and irregular English words:
 * "news" -> "new", "does" -> "doe", "business" -> "busi". Those collapsed
 * forms lose the keyword identity and make results drift between pipelines.
 * This wrapper keeps a protected-word set that is returned unchanged and
 * delegates every other token to the existing PorterStemmer so normal
 * plural/tense reduction ("running" -> "run") still works.
 */

'use strict'

const PorterStemmer = require('../stemmers/porter_stemmer')

// Words whose Porter stem is a different, unrelated lemma. Lookups are
// lower-cased and stored in a null-prototype object for O(1) guarded access.
const PROTECTED_WORDS = [
  'news', 'does', 'done', 'doing', 'business', 'classes', 'houses',
  'series', 'species', 'prices', 'cases', 'cos', 'this', 'his', 'has',
  'was', 'plus', 'address', 'access', 'process', 'success', 'science',
  'experience', 'difference', 'conference', 'presence', 'evidence',
  'insurance', 'license', 'absence', 'presence', 'influence', 'sequence',
  'intelligence', 'consequence', 'corporate', 'favourite', 'favorite'
]

const protectedSet = Object.create(null)
for (let i = 0; i < PROTECTED_WORDS.length; i++) {
  protectedSet[PROTECTED_WORDS[i]] = true
}

class SafeStemmer {
  stem (token) {
    if (token === null || token === undefined) {
      return token
    }
    const word = String(token).toLowerCase()
    if (Object.prototype.hasOwnProperty.call(protectedSet, word)) {
      return word
    }
    return PorterStemmer.stem(word)
  }

  // Escape hatch for callers that need to extend the protected vocabulary
  // (e.g. a domain glossary shared across every entry point).
  protect (word) {
    if (typeof word === 'string' && word.length > 0) {
      protectedSet[word.toLowerCase()] = true
    }
    return this
  }
}

module.exports = SafeStemmer
