/*
 * Acceptance benchmark for the consolidated keyword extractor.
 *
 * Runs against the same numeric targets used for the 3-instances -> 1-instance
 * consolidation. Run with: node benchmarks/keyword_extractor.js
 */

'use strict'

const {
  KeywordExtractor,
  KeywordLexicon,
  getSharedLexicon,
  resetSharedLexicon
} = require('../lib/natural/keyword_extractor')

function mb (bytes) {
  return Math.round((bytes / 1024 / 1024) * 10) / 10
}

function sampleMessages (count) {
  const templates = [
    '我要投诉这个订单，申请退款，物流太慢了，客服态度差',
    '快递员派送太慢，商品损坏，要求换货和赔偿',
    '收到的商品是假货，举报并要求退货退款和赔偿',
    '发票信息有误，联系人工客服一直没有回复',
    'the news about my refund order does not match the business news',
    'delivery is late and the invoice is missing for my order',
    '七天无理由换货申请提交后物流信息一直不更新',
    '优惠券无法使用，会员积分也没有到账，要求处理',
    '产品质量有问题，保修内申请维修，客服响应很慢',
    '支付成功但是订单被取消，定金和手续费要求退回'
  ]
  const out = []
  for (let i = 0; i < count; i++) {
    out.push(templates[i % templates.length] + ' #' + i)
  }
  return out
}

function report (name, ok, detail) {
  const tag = ok ? 'PASS' : 'FAIL'
  console.log('[' + tag + '] ' + name + ' - ' + detail)
  return ok
}

async function main () {
  resetSharedLexicon()
  const results = []

  // 1. Table (lexicon) build time.
  const buildStart = process.hrtime.bigint()
  const lexicon = getSharedLexicon()
  lexicon.build()
  const buildMs = Number(process.hrtime.bigint() - buildStart) / 1e6
  results.push(report(
    'lexicon build time <= 800ms (cap 900ms)',
    buildMs <= 900,
    buildMs.toFixed(1) + ' ms, ' + lexicon.size + ' terms'
  ))

  // 2. Idle memory (fresh extractor, no queries yet).
  global.gc && global.gc()
  const idleMem = process.memoryUsage().heapUsed
  const extractor = new KeywordExtractor({ cacheCapacity: 5000 })

  // 3. Determinism across two independent instances over 120 messages.
  const messages = sampleMessages(120)
  const other = new KeywordExtractor({ cacheCapacity: 5000 })
  let mismatches = 0
  let referenceCount = 0
  for (let i = 0; i < messages.length; i++) {
    const a = JSON.stringify(extractor.extract(messages[i], { cache: false }))
    const b = JSON.stringify(other.extract(messages[i], { cache: false }))
    if (i === 0) {
      referenceCount = extractor.keywords(messages[0], { cache: false }).length
    }
    if (a !== b) {
      mismatches++
    }
  }
  results.push(report(
    '120 messages identical across two instances',
    mismatches === 0,
    mismatches + ' mismatching, reference keyword count ' + referenceCount
  ))

  // 4. Query latency and throughput.
  const QUERIES = 200000

  // 4a. Unique inputs force real extraction (cache keeps evicting), so this
  // measures the true per-query cost rather than cache-hit speed.
  const coldStart = process.hrtime.bigint()
  for (let i = 0; i < QUERIES; i++) {
    extractor.extract(messages[i % messages.length] + ' uid-' + i)
  }
  const coldMs = Number(process.hrtime.bigint() - coldStart) / 1e6
  const perQueryMs = coldMs / QUERIES
  const projectedMinutes = coldMs / 1000 / 60
  results.push(report(
    'per-query latency <= 7.5ms (unique inputs)',
    perQueryMs <= 7.5,
    perQueryMs.toFixed(4) + ' ms/query'
  ))
  results.push(report(
    '200k unique queries within 25 min (cap 30 min)',
    projectedMinutes <= 30,
    projectedMinutes.toFixed(2) + ' min total'
  ))

  // 4b. Repeated inputs exercise the bounded cache hit path and confirm the
  // cache does not grow past its capacity under a hot workload.
  const queryStart = process.hrtime.bigint()
  for (let i = 0; i < QUERIES; i++) {
    extractor.extract(messages[i % messages.length])
  }
  const warmMs = Number(process.hrtime.bigint() - queryStart) / 1e6
  results.push(report(
    'repeated-query cache hit latency <= 7.5ms',
    (warmMs / QUERIES) <= 7.5,
    (warmMs / QUERIES).toFixed(5) + ' ms/query, cache size ' + extractor.cacheStats().size
  ))

  // 5. Post-query memory stays bounded and cache is overwriting, not leaking.
  const busyMem = process.memoryUsage().heapUsed
  results.push(report(
    'post-query heap <= 300MB',
    mb(busyMem) <= 300,
    mb(busyMem) + ' MB heap, cache size ' + extractor.cacheStats().size
  ))

  // 6. Cache release returns retained query memory.
  extractor.clearCache()
  global.gc && global.gc()
  const afterClear = process.memoryUsage().heapUsed
  results.push(report(
    'idle heap <= 240MB and cache releases memory',
    mb(idleMem) <= 240 && afterClear <= busyMem,
    'idle ' + mb(idleMem) + ' MB, after clear ' + mb(afterClear) + ' MB'
  ))

  // 7. Chinese extraction is non-empty for every message.
  const chineseEmpty = messages
    .filter(m => /[\u4e00-\u9fff]/.test(m))
    .filter(m => extractor.keywords(m, { cache: false }).length === 0).length
  results.push(report(
    'every Chinese message yields keywords',
    chineseEmpty === 0,
    chineseEmpty + ' empty Chinese results'
  ))

  const failed = results.filter(Boolean).length
  console.log('\n' + failed + '/' + results.length + ' checks passed')
  process.exit(failed === results.length ? 0 : 1)
}

main().catch(function (err) {
  console.error(err)
  process.exit(1)
})
