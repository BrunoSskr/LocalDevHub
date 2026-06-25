import React from 'react'

interface Props {
  text: string
  terms: string[] // must be lowercase — matched case-insensitively against text
  markStyle?: React.CSSProperties
}

export function Highlight({ text, terms, markStyle }: Props) {
  if (!text || terms.length === 0) return <>{text}</>

  const lowerText = text.toLowerCase()
  const ranges: [number, number][] = []

  for (const term of terms) {
    if (!term) continue
    let idx = 0
    while ((idx = lowerText.indexOf(term, idx)) !== -1) {
      ranges.push([idx, idx + term.length])
      idx += 1
    }
  }

  if (ranges.length === 0) return <>{text}</>

  ranges.sort((a, b) => a[0] - b[0])

  const merged: [number, number][] = []
  for (const [s, e] of ranges) {
    const last = merged[merged.length - 1]
    if (last && s <= last[1]) {
      last[1] = Math.max(last[1], e)
    } else {
      merged.push([s, e])
    }
  }

  const nodes: React.ReactNode[] = []
  let cursor = 0
  for (const [s, e] of merged) {
    if (cursor < s) nodes.push(text.slice(cursor, s))
    nodes.push(
      <mark
        key={s}
        style={{
          background: 'transparent',
          color: 'inherit',
          padding: 0,
          fontWeight: 800,
          ...markStyle,
        }}
      >
        {text.slice(s, e)}
      </mark>,
    )
    cursor = e
  }
  if (cursor < text.length) nodes.push(text.slice(cursor))

  return <>{nodes}</>
}
