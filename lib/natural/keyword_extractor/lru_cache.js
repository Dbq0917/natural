/*
 * Bounded LRU cache.
 *
 * The previous pipeline cached every query forever, so RSS only climbed
 * (325 MB -> 515 MB) and never returned to the baseline. This cache has a
 * hard entry cap. Once the cap is reached the least-recently-used entry is
 * evicted on insert, so memory stays flat under load. clear() drops every
 * reference and lets the garbage collector reclaim the retained strings.
 */

'use strict'

const DEFAULT_CAPACITY = 5000

class LruCache {
  constructor (capacity) {
    const cap = Number.isInteger(capacity) && capacity > 0
      ? capacity
      : DEFAULT_CAPACITY
    this.capacity = cap
    // Map preserves insertion order, which gives O(1) LRU bookkeeping.
    this.entries = new Map()
    this.hits = 0
    this.misses = 0
    this.evictions = 0
  }

  get (key) {
    if (!this.entries.has(key)) {
      this.misses++
      return undefined
    }
    const value = this.entries.get(key)
    // Mark as most-recently-used.
    this.entries.delete(key)
    this.entries.set(key, value)
    this.hits++
    return value
  }

  set (key, value) {
    if (this.entries.has(key)) {
      this.entries.delete(key)
    } else if (this.entries.size >= this.capacity) {
      const oldestKey = this.entries.keys().next().value
      this.entries.delete(oldestKey)
      this.evictions++
    }
    this.entries.set(key, value)
    return this
  }

  has (key) {
    return this.entries.has(key)
  }

  get size () {
    return this.entries.size
  }

  clear () {
    const count = this.entries.size
    this.entries.clear()
    this.evictions += count
    return count
  }

  stats () {
    return {
      size: this.entries.size,
      capacity: this.capacity,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions
    }
  }
}

module.exports = LruCache
