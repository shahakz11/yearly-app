/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./docs/**/*.html'],
  safelist: [
    'hidden',
    'block',
    'inline-flex',
    'md:inline-flex',
    'opacity-0',
    'opacity-100',
    'pointer-events-none',
    'bg-emerald-100',
    'text-emerald-800',
    'border-emerald-200',
    'bg-amber-100',
    'text-amber-800',
    'border-amber-200',
    'bg-orange-100',
    'text-orange-800',
    'border-orange-200',
    'bg-rose-100',
    'text-rose-800',
    'border-rose-200',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
      },
      colors: {
        rose: {
          50: '#fff1f2',
          100: '#ffe4e6',
          200: '#fecdd3',
          500: '#f43f5e',
          600: '#e11d48',
          700: '#be123c',
          800: '#9f1239',
          900: '#881337',
        },
        indigo: {
          50: '#eef2ff',
          100: '#e0e7ff',
          600: '#4f46e5',
          700: '#4338ca',
        },
      },
      boxShadow: {
        '2xs': '0 1px rgb(0 0 0 / 0.05)',
        xs: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
      },
      backdropBlur: {
        xs: '2px',
      },
      keyframes: {
        pulseGlow: {
          '0%, 100%': { transform: 'scale(1)', opacity: '0.6' },
          '50%': { transform: 'scale(1.05)', opacity: '0.9' },
        },
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'pulse-slow': 'pulseGlow 6s ease-in-out infinite',
        'fade-in': 'fadeIn 0.35s ease-out forwards',
      },
    },
  },
  plugins: [],
};
