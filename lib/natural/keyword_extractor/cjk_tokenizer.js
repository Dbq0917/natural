/*
 * CJK-aware tokenizer.
 *
 * The default WordTokenizer splits on /[^A-Za-zА-Яа-я0-9_]+/ which drops every
 * CJK character, so an entire Chinese sentence produced zero tokens. This
 * tokenizer keeps three token classes in one pass:
 *   - Latin/Greek/Cyrillic letters and digits form word tokens
 *   - each CJK ideograph is emitted as its own single-character token
 *   - everything else (punctuation, whitespace, emoji) acts as a separator
 *
 * Multi-character Chinese words are recovered later by the lexicon through
 * longest-match segmentation, which keeps this tokenizer cheap and stateless.
 */

'use strict'

const Tokenizer = require('../tokenizers/tokenizer')

// Hiragana, Katakana, CJK Unified Ideographs (common + Ext A), CJK Compatibility
const CJK_PATTERN = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
const WORD_PATTERN = /[A-Za-z\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff0-9_]/

function isCjk (char) {
  return CJK_PATTERN.test(char)
}

function isWordChar (char) {
  return WORD_PATTERN.test(char)
}

class CjkTokenizer extends Tokenizer {
  tokenize (text) {
    if (text === null || text === undefined) {
      return []
    }

    const source = String(text)
    const tokens = []
    let buffer = ''

    const flush = function () {
      if (buffer.length > 0) {
        tokens.push(buffer)
        buffer = ''
      }
    }

    for (let i = 0; i < source.length; i++) {
      const char = source[i]
      if (isCjk(char)) {
        flush()
        tokens.push(char)
      } else if (isWordChar(char)) {
        buffer += char
      } else {
        flush()
      }
    }
    flush()

    return tokens
  }
}

module.exports = CjkTokenizer
module.exports.isCjk = isCjk
module.exports.isWordChar = isWordChar
