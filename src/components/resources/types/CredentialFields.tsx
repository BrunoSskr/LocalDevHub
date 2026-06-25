import React from 'react'

interface Props {
  content: string
  onChange: (v: string) => void
}

export function CredentialFields({ content, onChange }: Props) {
  return (
    <div>
      <label className="block text-xs text-gray-400 mb-1">Credentials</label>
      <textarea
        value={content}
        onChange={(e) => onChange(e.target.value)}
        rows={6}
        className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 font-mono focus:outline-none focus:border-blue-400 resize-none"
        placeholder={'host: 192.168.1.10\nport: 5432\nuser: admin\nnotes: use prod.pem key'}
      />
    </div>
  )
}
