/** @type {import('tailwindcss').Config} */
// Design 6 - South Indian Heritage, light + dark matched themes.
// Colors resolve through CSS variables (RGB triplets in index.css)
// switched by [data-theme] on <html>, so every screen adapts.
const v = (name) => `rgb(var(--suvai-${name}) / <alpha-value>)`;
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: { extend: {
    colors: { suvai: {
      cream: v('cream'), surface: v('surface'), ink: v('ink'), muted: v('muted'),
      primary: v('primary'), primaryDark: v('primary-dark'), accent: v('accent'),
      accentSoft: v('accent-soft'), border: v('border'), gold: v('gold'),
      deep: v('deep'), terra: v('terra'),
    } },
    fontFamily: {
      display: ['Fraunces','Georgia','"Times New Roman"','serif'],
      script: ['"Berkshire Swash"','cursive'],
      logo: ['Poppins','Roboto','Arial','sans-serif'],
      sans: ['Roboto','Arial','system-ui','-apple-system','"Segoe UI"','sans-serif'],
    },
    borderRadius: { card: '1.25rem' },
    boxShadow: {
      card: 'var(--suvai-shadow-card)',
      glow: '0 0 0 1px rgb(var(--suvai-gold) / 0.55), 0 12px 36px rgb(var(--suvai-primary) / 0.25)',
    },
  } },
  plugins: [],
};
