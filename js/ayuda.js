// Páginas de ayuda (ayuda/*.html): el botón Imprimir / PDF. Va aparte porque la CSP no deja scripts en línea.
document.getElementById('imprimir')?.addEventListener('click', () => window.print());
