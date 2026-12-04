/**
 * inicioController.js — Ligia Manzano Salón
 * Página de inicio: saluda con el nombre y la fecha.
 */
import { montarLayout } from '../utils/layout.js';

const sesion = montarLayout();

if (sesion) {
  const primerNombre = sesion.usuario.nombreCompleto.split(' ')[0];
  document.getElementById('saludo-nombre').textContent = primerNombre;
  document.getElementById('saludo-fecha').textContent = new Intl.DateTimeFormat('es-SV', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date());
}
