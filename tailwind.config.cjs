// Source de css/tailwind.css : `npm run build:css` (à relancer quand des classes Tailwind changent).
module.exports = {
  content: ['./index.html', './js/**/*.js', './src/**/*.js'],
  darkMode: 'class',
  theme: { extend: { fontFamily: { sans: ['"Plus Jakarta Sans"', 'sans-serif'] },
    colors: { brand: { 50: '#f0fdf4', 100: '#dcfce7', 500: '#16a34a', 600: '#15803d', 700: '#166534', 900: '#14532d' } } } }
};
