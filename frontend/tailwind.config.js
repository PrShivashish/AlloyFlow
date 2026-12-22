/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)'],
        mono: ['var(--font-mono)'],
      },
      colors: {
        af: {
          primary: 'var(--af-primary)',
          'primary-hover': 'var(--af-primary-hover)',
          'primary-soft': 'var(--af-primary-soft)',
          'primary-ink': 'var(--af-primary-ink)',
          'primary-border': 'var(--af-primary-border)',
          'on-primary': 'var(--af-on-primary)',

          inverse: 'var(--af-inverse)',
          'inverse-plate': 'var(--af-inverse-plate)',
          'inverse-border': 'var(--af-inverse-border)',
          'inverse-rule': 'var(--af-inverse-rule)',
          'inverse-ink': 'var(--af-inverse-ink)',
          'inverse-muted': 'var(--af-inverse-muted)',

          copper: 'var(--af-copper)',
          'copper-accent': 'var(--af-copper-accent)',
          'copper-bright': 'var(--af-copper-bright)',
          'copper-soft': 'var(--af-copper-soft)',
          'copper-ink': 'var(--af-copper-ink)',
          'copper-border': 'var(--af-copper-border)',

          'demo-bg': 'var(--af-demo-bg)',
          'demo-border': 'var(--af-demo-border)',
          'demo-ink': 'var(--af-demo-ink)',

          paper: 'var(--af-surface)',
          subtle: 'var(--af-surface-subtle)',
          hover: 'var(--af-surface-hover)',
          card: 'var(--af-surface-card)',

          ink: 'var(--af-ink)',
          muted: 'var(--af-ink-muted)',
          faint: 'var(--af-ink-subtle)',

          control: 'var(--af-outline)',
          line: 'var(--af-outline-variant)',
          'rule-subtle': 'var(--af-rule-subtle)',

          error: 'var(--af-error)',
          'error-hover': 'var(--af-error-hover)',
          'error-soft': 'var(--af-error-soft)',
          'error-border': 'var(--af-error-border)',

          'info-soft': 'var(--af-info-soft)',
          'info-ink': 'var(--af-info-ink)',
          'info-border': 'var(--af-info-border)',
        },
      },
      borderRadius: {
        ticket: 'var(--radius-sm)',
        control: 'var(--radius-md)',
        panel: 'var(--radius-lg)',
      },
      boxShadow: {
        overlay: 'var(--shadow-overlay)',
      },
    },
  },
  plugins: [],
};
