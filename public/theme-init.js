// Aplica o tema antes da primeira pintura, para não piscar branco no modo escuro.
// Fica em arquivo próprio (e não inline no index.html) para a política de segurança (CSP) poder proibir scripts inline.
(function () {
  try {
    var t = localStorage.getItem('mci-theme');
    var dark = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
  } catch (e) {}
})();
