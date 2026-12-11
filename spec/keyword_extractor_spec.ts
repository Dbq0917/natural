/*
 * Specs for the unified, single-instance keyword extractor.
 * These cover the consolidation acceptance criteria:
 *  - CJK text yields keywords instead of an empty result
 *  - protected English words are not over-stemmed
 *  - extraction is deterministic and identical across instances
 *  - the lexicon is a single shared, bounded structure
 *  - the LRU cache stays bounded and can be released
 */

'use strict'

import {
  KeywordExtractor,
  CjkTokenizer,
  SafeStemmer,
  LruCache,
  KeywordLexicon,
  getSharedLexicon,
  resetSharedLexicon
} from 'lib/natural'

describe('CJK tokenizer', function () {
  const tokenizer = new CjkTokenizer()

  it('keeps CJK ideographs instead of dropping them', function () {
    const tokens = tokenizer.tokenize('我要投诉订单')
    expect(tokens).toContain('投')
    expect(tokens).toContain('诉')
    expect(tokens.length).toBeGreaterThan(0)
  })

  it('tokenizes mixed Chinese and English in one pass', function () {
    const tokens = tokenizer.tokenize('客服 reply order 123 退款')
    expect(tokens).toEqual(['客', '服', 'reply', 'order', '123', '退', '款'])
  })

  it('returns an empty array for nullish input', function () {
    expect(tokenizer.tokenize(null)).toEqual([])
    expect(tokenizer.tokenize(undefined)).toEqual([])
  })
})

describe('Safe stemmer', function () {
  const stemmer = new SafeStemmer()

  it('does not over-stem protected words', function () {
    expect(stemmer.stem('news')).toEqual('news')
    expect(stemmer.stem('does')).toEqual('does')
    expect(stemmer.stem('business')).toEqual('business')
  })

  it('still stems ordinary English words', function () {
    expect(stemmer.stem('running')).toEqual('run')
    expect(stemmer.stem('orders')).toEqual('order')
  })

  it('accepts extra protected words', function () {
    const local = new SafeStemmer().protect('news')
    expect(local.stem('NEWS')).toEqual('news')
  })
})

describe('Bounded LRU cache', function () {
  it('evicts the oldest entry once capacity is reached', function () {
    const cache = new LruCache(2)
    cache.set('a', [{ term: 'a', surface: 'a', tf: 1 }])
    cache.set('b', [{ term: 'b', surface: 'b', tf: 1 }])
    // Touch "a" so "b" becomes the least-recently-used entry.
    cache.get('a')
    cache.set('c', [{ term: 'c', surface: 'c', tf: 1 }])
    expect(cache.has('b')).toBe(false)
    expect(cache.has('a')).toBe(true)
    expect(cache.size).toBe(2)
  })

  it('clears all entries on demand', function () {
    const cache = new LruCache(2)
    cache.set('a', [{ term: 'a', surface: 'a', tf: 1 }])
    expect(cache.clear()).toBe(1)
    expect(cache.size).toBe(0)
  })
})

describe('Shared lexicon', function () {
  beforeEach(function () {
    resetSharedLexicon()
  })

  it('returns the same singleton for every entry point', function () {
    const first = getSharedLexicon()
    const second = getSharedLexicon()
    expect(second).toBe(first)
  })

  it('dedupes terms and enforces the term cap', function () {
    const lexicon = new KeywordLexicon({ maxTerms: 3 })
    expect(lexicon.addTerm('退款')).toBe(true)
    expect(lexicon.addTerm('退款')).toBe(false)
    lexicon.addTerms(['订单', '物流', '客服'])
    expect(lexicon.size).toBe(3)
  })

  it('builds once and reports a cached build on reuse', function () {
    const lexicon = new KeywordLexicon()
    const first = lexicon.build()
    expect(first.cached).toBe(false)
    const second = lexicon.build()
    expect(second.cached).toBe(true)
    expect(second.terms).toBe(first.terms)
  })

  it('segments CJK runs with longest match and single-character fallback', function () {
    const lexicon = new KeywordLexicon()
    lexicon.build()
    const words = lexicon.segmentCjk('客服态度龘')
    expect(words).toContain('客服')
    expect(words).toContain('态度')
    expect(words).toContain('龘')
  })
})

describe('Keyword extractor', function () {
  beforeEach(function () {
    resetSharedLexicon()
  })

  it('extracts keywords from a full Chinese sentence', function () {
    const extractor = new KeywordExtractor()
    const keywords = extractor.keywords('我要投诉这个订单，申请退款，物流太慢了，客服态度差')
    expect(keywords.length).toBeGreaterThan(0)
    expect(keywords).toContain('投诉')
    expect(keywords).toContain('订单')
    expect(keywords).toContain('申请退款')
    expect(keywords).toContain('客服')
  })

  it('keeps protected English words intact in output', function () {
    const extractor = new KeywordExtractor()
    const keywords = extractor.keywords('the news about the business news')
    expect(keywords).toContain('news')
    expect(keywords).toContain('business')
    expect(keywords).not.toContain('new')
    expect(keywords).not.toContain('busi')
  })

  it('produces byte-identical output from two independent instances', function () {
    const messages = [
      '我要投诉订单，申请退款，物流太慢，客服态度差',
      'news does business running orders news refund',
      '快递员派送太慢，商品损坏，要求换货和赔偿',
      'the delivery is late and the invoice is missing order order'
    ]
    const first = new KeywordExtractor()
    const second = new KeywordExtractor()
    messages.forEach(function (message) {
      expect(JSON.stringify(second.extract(message))).toEqual(
        JSON.stringify(first.extract(message))
      )
    })
  })

  it('counts frequencies and applies a total deterministic order', function () {
    const extractor = new KeywordExtractor()
    const result = extractor.extract('refund refund refund order order news')
    expect(result[0].term).toEqual('refund')
    expect(result[0].tf).toEqual(3)
    expect(result[1].term).toEqual('order')
    expect(result[1].tf).toEqual(2)
  })

  it('honours the result limit', function () {
    const extractor = new KeywordExtractor()
    const result = extractor.extract('alpha alpha beta gamma delta', { limit: 2 })
    expect(result.length).toBe(2)
  })

  it('reuses cached results and releases them on clear', function () {
    const extractor = new KeywordExtractor({ cacheCapacity: 4 })
    extractor.extract('订单退款物流客服')
    extractor.extract('订单退款物流客服')
    expect(extractor.cacheStats().hits).toBe(1)
    expect(extractor.clearCache()).toBe(1)
    expect(extractor.cacheStats().size).toBe(0)
  })
})
