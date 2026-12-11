/*
 * Deterministic keyword extractor.
 *
 * The three legacy entry points produced different keyword counts for the
 * same message (30 vs 32, 115/120 mismatching) because each held its own word
 * list and ran an order-dependent pipeline. This extractor runs one fixed,
 * pure pipeline with no per-instance mutable word list:
 *
 *   1. tokenize with the CJK-aware tokenizer
 *   2. merge adjacent CJK characters into words via the shared lexicon trie
 *   3. drop stopwords (English + Chinese)
 *   4. stem Latin tokens with the safe stemmer (CJK words are not stemmed)
 *   5. count frequencies, then sort by a total, deterministic order
 *
 * Two instances over the same input always return byte-identical output.
 */

'use strict'

const CjkTokenizer = require('./cjk_tokenizer')
const SafeStemmer = require('./safe_stemmer')
const LruCache = require('./lru_cache')
const { isCjk } = require('./cjk_tokenizer')
const { getSharedLexicon } = require('./lexicon')
const englishStopwords = require('../util/stopwords').words
const chineseStopwords = require('../util/stopwords_zh').words

function buildStopwordSet () {
  const set = Object.create(null)
  const all = englishStopwords.concat(chineseStopwords)
  for (let i = 0; i < all.length; i++) {
    set[String(all[i]).toLowerCase()] = true
  }
  return set
}

class KeywordExtractor {
  constructor (options) {
    const opts = options || {}
    this.tokenizer = new CjkTokenizer()
    this.stemmer = new SafeStemmer()
    this.lexicon = opts.lexicon || getSharedLexicon(opts.lexiconOptions)
    if (!this.lexicon.built) {
      this.lexicon.build(opts.extraTerms)
    }
    this.stopwords = buildStopwordSet()
    this.cache = new LruCache(opts.cacheCapacity)
  }

  // Group the raw token stream into lexical units. Runs of CJK single
  // characters are segmented against the trie; Latin/digit tokens pass
  // through untouched.
  groupTokens (tokens) {
    const grouped = []
    let cjkRun = []

    const flushRun = () => {
      if (cjkRun.length > 0) {
        const words = this.lexicon.segmentCjk(cjkRun.join(''))
        for (let i = 0; i < words.length; i++) {
          grouped.push(words[i])
        }
        cjkRun = []
      }
    }

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]
      if (token.length === 1 && isCjk(token)) {
        cjkRun.push(token)
      } else {
        flushRun()
        grouped.push(token)
      }
    }
    flushRun()
    return grouped
  }

  isStopword (term) {
    return Object.prototype.hasOwnProperty.call(this.stopwords, term.toLowerCase())
  }

  normalize (term) {
    const lower = term.toLowerCase()
    // CJK words are not stemmed; only Latin/digit tokens go through stemming.
    if (/^[a-z0-9_]+$/.test(lower)) {
      return this.stemmer.stem(lower)
    }
    return lower
  }

  // Pure extraction: same input always yields the same ordered array.
  extract (text, options) {
    const opts = options || {}
    const limit = Number.isInteger(opts.limit) && opts.limit > 0 ? opts.limit : 0
    const useCache = opts.cache !== false
    const cacheKey = useCache ? String(text) + '|' + limit : null

    if (useCache) {
      const cached = this.cache.get(cacheKey)
      if (cached !== undefined) {
        return cached
      }
    }

    const rawTokens = this.tokenizer.tokenize(text)
    const grouped = this.groupTokens(rawTokens)

    const counts = new Map()
    const surface = new Map()
    for (let i = 0; i < grouped.length; i++) {
      const term = grouped[i]
      if (this.isStopword(term)) {
        continue
      }
      const key = this.normalize(term)
      if (key.length === 0) {
        continue
      }
      counts.set(key, (counts.get(key) || 0) + 1)
      if (!surface.has(key)) {
        surface.set(key, term.toLowerCase())
      }
    }

    const keywords = []
    for (const [term, tf] of counts.entries()) {
      keywords.push({
        term,
        surface: surface.get(term),
        tf
      })
    }

    // Total order: frequency desc, then term asc. No ties can remain, so the
    // output is stable across instances and JS engine sort implementations.
    keywords.sort((a, b) => {
      if (b.tf !== a.tf) {
        return b.tf - a.tf
      }
      return a.term < b.term ? -1 : (a.term > b.term ? 1 : 0)
    })

    const result = limit > 0 ? keywords.slice(0, limit) : keywords
    if (useCache) {
      this.cache.set(cacheKey, result)
    }
    return result
  }

  // Convenience returning just the ordered keyword strings.
  keywords (text, options) {
    return this.extract(text, options).map(item => item.term)
  }

  // Releases cached query results so RSS returns toward the idle baseline.
  clearCache () {
    return this.cache.clear()
  }

  cacheStats () {
    return this.cache.stats()
  }
}

module.exports = KeywordExtractor
