/** Tailwind supplies layout utilities; colours/typography come from the ImageFlow design system tokens (design-system.css). */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  corePlugins: { preflight: false },  // the design system provides its own base styles
  theme: {
    extend: {
      colors: {
        accent: { 50: 'var(--accent-50)', 100: 'var(--accent-100)', 500: 'var(--accent-500)', 600: 'var(--accent-600)', 700: 'var(--accent-700)' },
        n: { 0: 'var(--n-0)', 25: 'var(--n-25)', 50: 'var(--n-50)', 100: 'var(--n-100)', 200: 'var(--n-200)', 500: 'var(--n-500)', 700: 'var(--n-700)', 900: 'var(--n-900)' }
      },
      fontFamily: { mono: 'var(--mono)' }
    }
  }
};
