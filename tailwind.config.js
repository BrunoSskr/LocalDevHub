/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx,html}', './electron/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontSize: {
        micro: ['11px', { lineHeight: '1.4' }],
        sm:    ['13px', { lineHeight: '1.5' }],
      },
      colors: {
        // Matches the mockup's palette exactly (standard Tailwind slate/gray).
        // Outer shell background (#0d1520) is set on html/body in index.css so
        // bg-gray-900 panels visually lift off it — the "card pop" effect.
        gray: {
          50:  '#f8fafc',
          100: '#e2e8f0', // primary text — soft, not glaring white
          200: '#cbd5e1', // secondary text
          300: '#94a3b8', // muted text
          400: '#64748b', // dim
          500: '#475569', // very dim
          600: '#4b5563', // faint borders
          700: '#374151', // borders, elevated surfaces
          800: '#1f2937', // card/panel surfaces
          900: '#111827', // sidebar / main bg
          950: '#0d1520', // outer shell (set on html/body)
        },
      },
    },
  },
  plugins: [],
}
