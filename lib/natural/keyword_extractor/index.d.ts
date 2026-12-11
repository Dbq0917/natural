/*
 * Type declarations for the unified keyword extractor.
 */

declare interface KeywordTerm {
  term: string
  surface: string
  tf: number
}

declare interface ExtractOptions {
  limit?: number
  cache?: boolean
}

declare interface LexiconBuildResult {
  terms: number
  buildMs: number
  cached: boolean
}

export class CjkTokenizer {
  tokenize (text: string | null | undefined): string[]
}

export class SafeStemmer {
  stem (token: string): string
  protect (word: string): this
}

export class LruCache {
  constructor (capacity?: number)
  readonly capacity: number
  readonly size: number
  get (key: string): KeywordTerm[] | undefined
  set (key: string, value: KeywordTerm[]): this
  has (key: string): boolean
  clear (): number
  stats (): Record<string, number>
}

export class KeywordLexicon {
  constructor (options?: { maxTerms?: number })
  readonly size: number
  readonly built: boolean
  readonly buildMs: number
  addTerm (term: string): boolean
  addTerms (list: string[]): number
  build (extraTerms?: string[]): LexiconBuildResult
  has (term: string): boolean
  segmentCjk (chars: string): string[]
  destroy (): void
}

export class KeywordExtractor {
  constructor (options?: {
    lexicon?: KeywordLexicon
    lexiconOptions?: { maxTerms?: number }
    extraTerms?: string[]
    cacheCapacity?: number
  })
  extract (text: string, options?: ExtractOptions): KeywordTerm[]
  keywords (text: string, options?: ExtractOptions): string[]
  groupTokens (tokens: string[]): string[]
  clearCache (): number
  cacheStats (): Record<string, number>
}

export function getSharedLexicon (options?: { maxTerms?: number }): KeywordLexicon
export function resetSharedLexicon (): void
