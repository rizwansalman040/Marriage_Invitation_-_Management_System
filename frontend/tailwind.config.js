/** Festive wedding theme: royal maroon + emerald, warm ivory, gold accents. */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        maroon: {
          50: '#fbf1f2', 100: '#f6dfe1', 200: '#ecbfc4', 300: '#df939b', 400: '#cc5f6c',
          500: '#b53a4b', 600: '#9b2b3c', 700: '#7a1f2b', 800: '#611a25', 900: '#4a141c',
        },
        emerald: {
          50: '#ecfaf4', 100: '#d0f2e3', 200: '#a3e4cb', 300: '#6fd0ad', 400: '#34b68b',
          500: '#0f8a68', 600: '#0b6b4f', 700: '#095941', 800: '#084733', 900: '#06382a',
        },
        gold: {
          50: '#fbf7e6', 100: '#f6edc4', 200: '#eedb8c', 300: '#e2c354', 400: '#d4af37',
          500: '#c9a227', 600: '#a8821b', 700: '#85651a',
        },
        ivory: {
          50: '#fffdf8', 100: '#fdf6e9', 200: '#f7ebd2', 300: '#eddcb8',
        },
      },
      fontFamily: {
        display: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 1px 2px rgba(74, 20, 28, 0.06), 0 4px 16px rgba(74, 20, 28, 0.06)',
      },
    },
  },
  plugins: [],
};
