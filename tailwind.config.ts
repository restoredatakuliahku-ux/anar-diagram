import type { Config } from 'tailwindcss';

export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        app: 'var(--bg-app)',
        panel: 'var(--bg-panel)',
        canvas: 'var(--bg-canvas)',
        page: 'var(--page)',
        border: 'var(--border)',
        ink: 'var(--text)',
        muted: 'var(--text-muted)',
        primary: {
          DEFAULT: 'var(--primary)',
          soft: 'var(--primary-soft)',
        },
        accent: 'var(--accent)',
        success: 'var(--success)',
        warning: 'var(--warning)',
        danger: 'var(--danger)',
        guide: 'var(--guide)',
      },
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'SF Pro Text', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        control: '6px',
        card: '10px',
        dialog: '14px',
      },
      boxShadow: {
        floating: '0 4px 16px rgba(0, 0, 0, 0.08)',
        dialog: '0 12px 40px rgba(0, 0, 0, 0.18)',
      },
    },
  },
  plugins: [],
} satisfies Config;
