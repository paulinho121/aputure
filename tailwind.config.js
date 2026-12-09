import animate from 'tailwindcss-animate';
import plugin from 'tailwindcss/plugin';

// As cores de "papel" (canvas, surface, line, ink, muted) vêm de variáveis CSS
// definidas em index.css, o que permite o tema escuro sem duplicar classes.
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

// Escala da marca. 500 é o teal exato do logo MCI (#04B099).
// 600 é o tom mais escuro que ainda dá contraste AA com texto branco (4,9:1).
const brand = {
  50: '#effcf9',
  100: '#d1f7ef',
  200: '#a3ede0',
  300: '#6cdccb',
  400: '#2fc6b4',
  500: '#04b099',
  600: '#067f71',
  700: '#0a665b',
  800: '#0d514a',
  900: '#0f423d',
  950: '#032a27',
};

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    './index.html',
    './*.{ts,tsx}',
    './pages/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './context/**/*.{ts,tsx}',
    './lib/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      colors: {
        brand,
        // Verde-limão do ponto do logo, só para destaques pontuais.
        lime: { 300: '#c4e9a3', 400: '#a0db74', 500: '#84c456' },
        canvas: token('canvas'),
        surface: token('surface'),
        'surface-2': token('surface-2'),
        line: token('line'),
        'line-strong': token('line-strong'),
        ink: token('ink'),
        'ink-2': token('ink-2'),
        muted: token('muted'),
        sidebar: token('sidebar'),
      },
      borderRadius: {
        xl: '0.75rem',
        '2xl': '1rem',
      },
      boxShadow: {
        card: '0 1px 2px rgb(15 23 30 / 0.04), 0 1px 3px rgb(15 23 30 / 0.06)',
        pop: '0 10px 30px -8px rgb(15 23 30 / 0.25), 0 4px 10px -4px rgb(15 23 30 / 0.12)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-up': {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'scale-in': {
          from: { opacity: '0', transform: 'scale(0.97)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 0.15s ease-out',
        'slide-up': 'slide-up 0.2s ease-out',
        'scale-in': 'scale-in 0.15s ease-out',
        shimmer: 'shimmer 1.4s infinite',
      },
    },
  },
  plugins: [
    animate,
    // Telas antigas usam fundos pastel (bg-blue-50, bg-red-100...) e textos escuros
    // (text-red-700). No tema escuro, pastéis viram translúcidos e os textos clareiam.
    plugin(({ addComponents, theme }) => {
      const hex = (h) => {
        const n = parseInt(h.slice(1), 16);
        return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
      };
      const rules = {};
      const hues = ['blue', 'brand', 'amber', 'red', 'green', 'rose', 'purple', 'indigo', 'orange', 'sky', 'teal', 'yellow'];
      for (const hue of hues) {
        const c = (shade) => theme(`colors.${hue}.${shade}`);
        if (!c(500)) continue;
        for (const s of [50, 100]) rules[`.dark .bg-${hue}-${s}`] = { backgroundColor: `rgb(${hex(c(500))} / ${s === 50 ? 0.12 : 0.2})` };
        for (const s of [100, 200]) rules[`.dark .border-${hue}-${s}`] = { borderColor: `rgb(${hex(c(500))} / 0.3)` };
        for (const s of [600, 700, 800, 900]) rules[`.dark .text-${hue}-${s}`] = { color: c(300) };
      }
      addComponents(rules);
    }),
  ],
};
