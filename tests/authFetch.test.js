import { test } from 'node:test';
import assert from 'node:assert/strict';
// config.js lee window.location al cargar: en Node se simula un host que no es local
globalThis.window ??= { location: { hostname: 'prueba' } };
const { authFetch } = await import('../js/utils/authFetch.js');

// fetch que no responde nunca, salvo que lo corten
const colgado = (_url, { signal } = {}) => new Promise((_, rechazar) => signal?.addEventListener('abort', () => rechazar(signal.reason)));

test('authFetch: una consulta que no responde se corta con SIN_RESPUESTA', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = colgado;
  try {
    await assert.rejects(authFetch('/agenda', { conSesion: false, limiteMs: 20 }), (e) => e.estado === 0 && e.detalle.codigo === 'SIN_RESPUESTA');
  } finally {
    globalThis.fetch = original;
  }
});

test('authFetch: guardar (POST) no se corta aunque tarde', async () => {
  const original = globalThis.fetch;
  let senal;
  globalThis.fetch = (url, opciones) => { senal = opciones.signal; return Promise.resolve(new Response('{"ok":true}', { status: 200 })); };
  try {
    assert.deepEqual(await authFetch('/ventas', { method: 'POST', cuerpo: {}, conSesion: false, limiteMs: 20 }), { ok: true });
    assert.equal(senal, undefined);
  } finally {
    globalThis.fetch = original;
  }
});
