const SYMBOL_CLASS: Record<string, string> = { W: 'w', U: 'u', B: 'b', R: 'r', G: 'g', C: 'c' }

/** "{2}{U}{U}" を色付きの丸記号で表示する */
export function ManaCost({ cost }: { cost: string }) {
  if (!cost) return null
  const parts = cost.match(/\{[^}]+\}|\/\//g) ?? []
  return (
    <span className="mana">
      {parts.map((p, i) => {
        if (p === '//') return <span key={i} className="mana-sep">/</span>
        const sym = p.slice(1, -1)
        const cls = sym
          .split('/')
          .map((s) => SYMBOL_CLASS[s])
          .filter(Boolean)
          .join(' ')
        return (
          <span key={i} className={`ms ${cls || 'generic'}`}>
            {sym.replace('/', '')}
          </span>
        )
      })}
    </span>
  )
}
