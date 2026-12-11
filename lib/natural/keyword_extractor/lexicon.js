/*
 * Process-wide shared keyword lexicon.
 *
 * Each of the three entry points used to build and hold its own copy of the
 * word list (325 MB per process, 983 MB together against a 512 MB container).
 * This module exposes a single lazily-created singleton so every entry point
 * in the same process shares one read-only structure:
 *   - a Trie for longest-match segmentation of continuous CJK runs
 *   - a Set for O(1) membership checks of Latin tokens
 *
 * The structure is append-only and bounded by maxTerms. Built-in customer
 * service vocabulary is seeded deterministically so the lexicon is identical
 * across instances, which is what makes keyword output reproducible.
 */

'use strict'

const Trie = require('../trie/trie')

const DEFAULT_MAX_TERMS = 200000

// Deterministic seed vocabulary. The order here never affects output because
// all structures are content-addressed; it only populates common customer
// service keywords so Chinese text segments into real words out of the box.
const SEED_TERMS = [
  // Chinese customer-service vocabulary
  '客服', '投诉', '退款', '退货', '换货', '订单', '物流', '快递', '配送',
  '发货', '收货', '签收', '运费', '发票', '售后', '质量', '维修', '保修',
  '赔偿', '咨询', '服务', '问题', '故障', '损坏', '缺货', '漏发', '错发',
  '商品', '产品', '价格', '优惠', '折扣', '促销', '支付', '付款', '账户',
  '账号', '登录', '注册', '密码', '会员', '积分', '优惠券', '赠品', '包装',
  '生产日期', '保质期', '假货', '山寨', '差评', '好评', '催单', '取消订单',
  '申请退款', '七天无理由', '客服电话', '人工客服', '物流信息', '发货速度',
  '态度', '速度', '处理', '解决', '回复', '沟通', '体验', '换货', '退款成功',
  '要求', '退货退款', '退款失败', '物流更新', '快递员', '派送', '驿站', '自提', '押金', '定金',
  '尾款', '手续费', '违约金', '投诉建议', '举报', '假货赔偿', '三包', '换新',
  // English vocabulary that must survive stemming / stopword removal
  'refund', 'return', 'exchange', 'order', 'delivery', 'shipping', 'invoice',
  'warranty', 'repair', 'complaint', 'service', 'quality', 'damage', 'fault',
  'payment', 'account', 'login', 'password', 'coupon', 'discount', 'support',
  'news', 'does', 'business', 'price', 'product', 'customer', 'feedback'
]

class KeywordLexicon {
  constructor (options) {
    const opts = options || {}
    this.maxTerms = Number.isInteger(opts.maxTerms) && opts.maxTerms > 0
      ? opts.maxTerms
      : DEFAULT_MAX_TERMS
    this.cjkTrie = new Trie(false)
    this.terms = new Set()
    this.built = false
    this.buildMs = 0
  }

  addTerm (term) {
    if (typeof term !== 'string') {
      return false
    }
    const normalized = term.trim().toLowerCase()
    if (normalized.length === 0 || this.terms.has(normalized)) {
      return false
    }
    if (this.terms.size >= this.maxTerms) {
      return false
    }
    this.terms.add(normalized)
    this.cjkTrie.addString(normalized)
    return true
  }

  addTerms (list) {
    let added = 0
    if (!Array.isArray(list)) {
      return added
    }
    for (let i = 0; i < list.length; i++) {
      if (this.addTerm(list[i])) {
        added++
      }
    }
    return added
  }

  // Builds the lexicon once from the seed list plus any caller-supplied
  // terms. Repeated calls are idempotent and reuse the already-built table.
  build (extraTerms) {
    if (this.built) {
      return { terms: this.terms.size, buildMs: this.buildMs, cached: true }
    }
    const start = Date.now()
    // Seed first, then caller terms; dedup is handled inside addTerm.
    this.addTerms(SEED_TERMS)
    if (Array.isArray(extraTerms)) {
      this.addTerms(extraTerms)
    }
    this.built = true
    this.buildMs = Date.now() - start
    return { terms: this.terms.size, buildMs: this.buildMs, cached: false }
  }

  has (term) {
    if (typeof term !== 'string') {
      return false
    }
    return this.terms.has(term.toLowerCase())
  }

  get size () {
    return this.terms.size
  }

  // Longest-match segmentation of a continuous CJK character sequence using
  // the shared trie. Unknown characters fall back to single-character tokens,
  // so a Chinese sentence always yields tokens instead of nothing.
  segmentCjk (chars) {
    const result = []
    let index = 0
    while (index < chars.length) {
      const slice = chars.slice(index)
      const [match, rest] = this.cjkTrie.findPrefix(slice)
      if (match !== null && match.length > 0) {
        result.push(match)
        index += match.length
      } else {
        // No dictionary entry: keep the single character and move one step.
        result.push(chars[index])
        index += 1
      }
    }
    return result
  }

  // Frees the large structures. Used by teardown / memory-budget tests.
  destroy () {
    this.cjkTrie = new Trie(false)
    this.terms.clear()
    this.built = false
    this.buildMs = 0
  }
}

// The single shared instance. All entry points in the process resolve to it.
let sharedLexicon = null

function getSharedLexicon (options) {
  if (sharedLexicon === null) {
    sharedLexicon = new KeywordLexicon(options)
  }
  return sharedLexicon
}

function resetSharedLexicon () {
  if (sharedLexicon !== null) {
    sharedLexicon.destroy()
  }
  sharedLexicon = null
}

module.exports = {
  KeywordLexicon,
  getSharedLexicon,
  resetSharedLexicon,
  SEED_TERMS,
  DEFAULT_MAX_TERMS
}
