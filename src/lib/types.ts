export type Board = 'commander' | 'main' | 'side' | 'maybe'

/** 貼り付けテキスト1行を解釈した結果 */
export interface ParsedLine {
  qty: number
  name: string
  set?: string
  collectorNumber?: string
  board: Board
  /** 元の行（エラー表示用） */
  raw: string
  lineNo: number
  /** Moxfield 形式の #タグ */
  tags?: string[]
}

export interface ParseResult {
  entries: ParsedLine[]
  /** 解釈できなかった行 */
  errors: { raw: string; lineNo: number }[]
  /** "Name ..." 行などから得たデッキ名 */
  deckName?: string
}

/** Scryfallから取得してキャッシュするカード情報（oracle_id単位） */
export interface CachedCard {
  oracleId: string
  scryfallId: string
  name: string
  /** 表面の英語名（両面カード用） */
  frontName: string
  jaName?: string
  jaFrontName?: string
  /** 日本語名を検索済みか（見つからなかった場合も true） */
  jaChecked: boolean
  manaCost: string
  cmc: number
  typeLine: string
  colors: string[]
  colorIdentity: string[]
  rarity: string
  set: string
  collectorNumber: string
  image?: string
  imageLarge?: string
  backImage?: string
  /** 検索用：小文字化した名前の一覧（英語名・各面の名前・日本語名） */
  names: string[]
  fetchedAt: number
  /** 独自の呼び名（表示時に aliases から付け足す。キャッシュには保存しない） */
  alias?: string
}

/** カードごとの独自の呼び名（全デッキ共通） */
export interface Alias {
  oracleId: string
  alias: string
  /** 検索用に正規化した呼び名 */
  norm: string
}

export interface Deck {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  sourceText: string
  /** 自由配置がオンか */
  free?: boolean
  /** 自由配置のパイル（並び順どおり） */
  piles?: Pile[]
  /** 読み込めなかった行 */
  unresolved?: { raw: string; lineNo: number; reason: string }[]
}

export interface DeckCard {
  id?: number
  deckId: string
  oracleId: string
  qty: number
  board: Board
  /** 版を指定して読み込んだ場合の画像 */
  image?: string
  imageLarge?: string
  scryfallId?: string
  /** 並び順（自由配置ではパイル内の順番） */
  order: number
  /** 自由配置で入っているパイルのID */
  pile?: string
  /** デッキ内のタグ。先頭が主タグ */
  tags?: string[]
}

export interface DeckCardView extends DeckCard {
  card: CachedCard
}

export interface Pile {
  id: string
  name: string
}
