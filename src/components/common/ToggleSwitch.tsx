import React from 'react'

interface Props {
  checked: boolean
  onChange: (value: boolean) => void
  label?: string
  disabled?: boolean
}

export function ToggleSwitch({ checked, onChange, label, disabled }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      style={{
        position: 'relative', width: 28, height: 15, borderRadius: 99,
        background: checked ? 'var(--clr-accent-info)' : 'var(--clr-border-faint)',
        border: 'none', cursor: disabled ? 'default' : 'pointer', flexShrink: 0,
        opacity: disabled ? 0.5 : 1, transition: 'background .15s',
      }}
    >
      <span style={{
        position: 'absolute', width: 11, height: 11, background: 'white', borderRadius: '50%',
        top: 2, left: checked ? 15 : 2, transition: 'left .15s',
      }} />
    </button>
  )
}
