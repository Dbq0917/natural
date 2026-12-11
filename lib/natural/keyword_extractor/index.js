/*
 * Unified keyword extraction entry point.
 * A single shared-lexicon, deterministic pipeline that replaces the three
 * legacy entry points which each held their own copy of the word list.
 */

'use strict'

const KeywordExtractor = require('./keyword_extractor')
const CjkTokenizer = require('./cjk_tokenizer')
const SafeStemmer = require('./safe_stemmer')
const LruCache = require('./lru_cache')
const lexicon = require('./lexicon')

module.exports = {
  KeywordExtractor,
  CjkTokenizer,
  SafeStemmer,
  LruCache,
  KeywordLexicon: lexicon.KeywordLexicon,
  getSharedLexicon: lexicon.getSharedLexicon,
  resetSharedLexicon: lexicon.resetSharedLexicon
}
