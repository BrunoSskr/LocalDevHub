import React from 'react'
import type { SkinMeta } from '../../utils/skin'

interface SkinPreviewProps {
  skin: SkinMeta
}

// Every CSS var used below must be defined in each skin's :not(html)[data-skin="XX"] block in skins.css.
export function SkinPreview({ skin }: SkinPreviewProps) {
  return (
    <div
      data-skin={skin.id}
      style={{
        backgroundColor: skin.bgColor,
        fontFamily: 'var(--font-family-base)',
        height: 120,
        overflow: 'hidden',
        position: 'relative',
        pointerEvents: 'none',
        userSelect: 'none',
        display: 'flex',
        padding: 6,
        flexShrink: 0,
      }}
    >
      {/* Decorative overlay — skins 04 (orbs), 14 (ruled lines), 20 (scanlines) */}
      <div style={{
        position: 'absolute',
        inset: 0,
        background: 'var(--skin-preview-overlay, none)',
        pointerEvents: 'none',
        zIndex: 0,
      }} />

      {/* Sidebar strip */}
      <div style={{
        width: 28,
        flexShrink: 0,
        backgroundColor: 'var(--clr-bg-base)',
        borderRight: '1px solid var(--clr-border)',
        zIndex: 1,
        display: 'flex',
        flexDirection: 'column',
        gap: 5,
        padding: '8px 5px',
      }}>
        {[1, 0.55, 0.7, 0.45].map((opacity, i) => (
          <div key={i} style={{
            height: 3,
            backgroundColor: 'var(--clr-text-dim)',
            borderRadius: 2,
            opacity,
          }} />
        ))}
      </div>

      {/* Main pane */}
      <div style={{
        flex: 1,
        backgroundColor: 'var(--clr-bg-surface)',
        zIndex: 1,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        minWidth: 0,
      }}>
        {/* Banner */}
        <div style={{
          padding: '5px 7px',
          borderBottom: '1px solid var(--clr-border)',
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          flexShrink: 0,
        }}>
          <div style={{ width: 36, height: 3, backgroundColor: 'var(--clr-text-primary)', borderRadius: 1 }} />
          <div style={{ width: 22, height: 3, backgroundColor: 'var(--clr-text-dim)', borderRadius: 1 }} />
        </div>

        {/* Type group header */}
        <div style={{
          padding: '4px 7px',
          backgroundColor: 'var(--clr-bg-elevated)',
          borderLeft: '3px solid var(--clr-accent-info)',
          borderTop: 'var(--skin-preview-type-header-top, none)',
          borderBottom: '1px solid var(--clr-border-faint)',
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          flexShrink: 0,
        } as React.CSSProperties}>
          <div style={{ width: 28, height: 3, backgroundColor: 'var(--clr-text-secondary)', borderRadius: 1 }} />
          <div style={{ width: 16, height: 3, backgroundColor: 'var(--clr-text-dim)', borderRadius: 1 }} />
        </div>

        {/* Resource rows */}
        {[36, 26].map((w, i) => (
          <div key={i} style={{
            padding: '5px 7px',
            backgroundColor: 'var(--clr-bg-surface)',
            borderLeft: '3px solid var(--clr-accent-info)',
            borderBottom: '1px solid var(--clr-border-faint)',
            display: 'flex',
            alignItems: 'center',
            flexShrink: 0,
          }}>
            <div style={{ width: w, height: 3, backgroundColor: 'var(--clr-text-muted)', borderRadius: 1 }} />
          </div>
        ))}

        {/* Tags + button row */}
        <div style={{
          padding: '6px 7px',
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          flexShrink: 0,
        }}>
          {[22, 18].map((w, i) => (
            <div key={i} style={{
              height: 12,
              width: w,
              backgroundColor: 'var(--clr-bg-elevated)',
              border: '1px solid var(--clr-border-faint)',
              borderRadius: 'var(--border-radius-sm)',
            }} />
          ))}
          <div style={{
            marginLeft: 'auto',
            height: 14,
            width: 30,
            backgroundColor: 'var(--clr-accent-info)',
            borderRadius: 'var(--border-radius-md)',
          }} />
        </div>
      </div>
    </div>
  )
}
