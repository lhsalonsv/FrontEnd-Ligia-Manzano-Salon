/**
 * inventarioService.js — Ligia Manzano Salón
 * Productos de venta, sus lotes PEPS y los ajustes de existencia. Contrato en docs/contrato-api.md → "Inventario".
 *
 *   GET  /api/productos?buscar=&filtro=&idCategoria=&pagina=0&tamano=50
 *        → { contenido: [resumen], totalElementos, conteos, valorTotal, comisionProducto, ivaPct }
 *   GET  /api/productos/{id}            → ficha: producto + existencia, lotes, ultimoCosto, vendidos30d, ultimosMovimientos
 *   POST /api/productos | PUT /api/productos/{id}   codigo opcional: sin él, la serie V (V386…, 1.11); en el PUT, vacío =
 *                                                    se queda el que tenía, y no cambia si el producto ya se vendió
 *   POST /api/productos/{id}/ajustes    { tipo: 'DANADO' | 'USO_SALON' | 'CONTEO', cantidad, motivo } → ficha
 *   GET  /api/categorias · GET /api/marcas · POST /api/marcas { nombreMarca }
 *   PUT  /api/marcas/{id} { nombreMarca } · DELETE /api/marcas/{id} → 204 · igual con /api/categorias/{id}
 */
import { DATOS_PRUEBA } from '../config.js';
import { authFetch, ApiError } from '../utils/authFetch.js';
import { existencia, valorAlCosto, ordenPeps, salidaPeps, ultimoCosto } from '../utils/peps.js';
import { siguienteCodigo } from '../utils/codigos.js';
import {
  PRODUCTOS_PRUEBA, CATEGORIAS_PRUEBA, MARCAS_PRUEBA, PARAMETROS_INVENTARIO_PRUEBA,
} from '../mocks/inventario.js';

export const TAMANO_PAGINA = 50;

export async function listarProductos({ buscar = '', filtro = 'todos', idCategoria = '', pagina = 0 } = {}) {
  if (DATOS_PRUEBA.inventario) return listarPrueba(buscar, filtro, idCategoria, pagina);
  const params = new URLSearchParams({ filtro, pagina, tamano: TAMANO_PAGINA });
  if (buscar) params.set('buscar', buscar);
  if (idCategoria) params.set('idCategoria', idCategoria);
  return authFetch(`/productos?${params}`);
}

/** Todos los productos activos, página por página (Punto de venta y Promociones los necesitan completos). */
export async function listarTodosProductos() {
  const todos = [];
  for (let pagina = 0; ; pagina++) {
    const r = await listarProductos({ pagina });
    todos.push(...r.contenido);
    if (todos.length >= r.totalElementos || !r.contenido.length) return todos.filter((p) => p.activo);
  }
}

export async function obtenerProducto(idProducto) {
  if (DATOS_PRUEBA.inventario) return fichaPrueba(idProducto);
  return authFetch(`/productos/${idProducto}`);
}

/** Crea (sin idProducto) o actualiza. Un producto nuevo empieza en 0: la existencia llega con las compras. */
export async function guardarProducto(datos, idProducto = null) {
  if (DATOS_PRUEBA.inventario) return guardarPrueba(datos, idProducto);
  return idProducto
    ? authFetch(`/productos/${idProducto}`, { method: 'PUT', cuerpo: datos })
    : authFetch('/productos', { method: 'POST', cuerpo: datos });
}

/** Dañado, uso en el salón o conteo físico. La API descuenta por PEPS y lo deja en el kardex y la bitácora. */
export async function ajustarExistencia(idProducto, ajuste) {
  if (DATOS_PRUEBA.inventario) return ajustarPrueba(idProducto, ajuste);
  return authFetch(`/productos/${idProducto}/ajustes`, { method: 'POST', cuerpo: ajuste });
}

export async function listarCategorias() {
  if (DATOS_PRUEBA.inventario) return structuredClone(categorias);
  return authFetch('/categorias');
}

/** Como la marca: si la categoría no está, se agrega desde el formulario del producto. */
export async function crearCategoria(nombreCategoria) {
  if (DATOS_PRUEBA.inventario) return crearPrueba(categorias, 'idCategoria', 'nombreCategoria', nombreCategoria, 'Esa categoría ya existe.');
  return authFetch('/categorias', { method: 'POST', cuerpo: { nombreCategoria } });
}

export async function listarMarcas() {
  if (DATOS_PRUEBA.inventario) return structuredClone(marcas);
  return authFetch('/marcas');
}

/** "Si la marca no está, se agrega aquí mismo" (mockup Nuevo producto). */
export async function crearMarca(nombreMarca) {
  if (DATOS_PRUEBA.inventario) return crearMarcaPrueba(nombreMarca);
  return authFetch('/marcas', { method: 'POST', cuerpo: { nombreMarca } });
}

/** Renombrar y borrar marcas y categorías (el borrado falla con 409 si algún producto la usa). */
export const renombrarMarca = (id, nombreMarca) => (DATOS_PRUEBA.inventario
  ? renombrarPrueba(marcas, 'idMarca', 'nombreMarca', id, nombreMarca, 'MARCA')
  : authFetch(`/marcas/${id}`, { method: 'PUT', cuerpo: { nombreMarca } }));

export const borrarMarca = (id) => (DATOS_PRUEBA.inventario
  ? borrarPrueba(marcas, 'idMarca', id, 'MARCA')
  : authFetch(`/marcas/${id}`, { method: 'DELETE' }));

export const renombrarCategoria = (id, nombreCategoria) => (DATOS_PRUEBA.inventario
  ? renombrarPrueba(categorias, 'idCategoria', 'nombreCategoria', id, nombreCategoria, 'CATEGORIA')
  : authFetch(`/categorias/${id}`, { method: 'PUT', cuerpo: { nombreCategoria } }));

export const borrarCategoria = (id) => (DATOS_PRUEBA.inventario
  ? borrarPrueba(categorias, 'idCategoria', id, 'CATEGORIA')
  : authFetch(`/categorias/${id}`, { method: 'DELETE' }));

// --- Datos de prueba ---------------------------------------------------------
const esperar = () => new Promise((r) => setTimeout(r, 250));
const productos = PRODUCTOS_PRUEBA; // sin copiar: comprasService le agrega lotes al registrar una compra
const marcas = structuredClone(MARCAS_PRUEBA);
const categorias = structuredClone(CATEGORIAS_PRUEBA);
const sinAcentos = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const categoria = (id) => categorias.find((c) => c.idCategoria === id)?.nombreCategoria ?? '';

function buscarProducto(idProducto) {
  const p = productos.find((x) => x.idProducto === Number(idProducto));
  if (!p) throw new ApiError(404, 'No se encontró el producto.');
  return p;
}

/** Costo PEPS: el del lote que sale primero; si está agotado, el de la última compra. */
const costoPeps = (lotes) => ordenPeps(lotes)[0]?.costoUnitario ?? ultimoCosto(lotes);

function aResumen(p) {
  return {
    idProducto: p.idProducto, codigo: p.codigo, nombreProducto: p.nombreProducto, idMarca: p.idMarca, nombreCategoria: categoria(p.idCategoria),
    existencia: existencia(p.lotes), stockMinimo: p.stockMinimo, costoPeps: costoPeps(p.lotes),
    precioVenta: p.precioVenta, valorCosto: valorAlCosto(p.lotes), activo: p.activo,
  };
}

const enFiltro = (r, filtro) => {
  if (filtro === 'inactivos') return !r.activo;
  if (!r.activo) return false;
  if (filtro === 'bajo-minimo') return r.existencia < r.stockMinimo;
  if (filtro === 'agotados') return r.existencia === 0;
  return true;
};

async function listarPrueba(buscar, filtro, idCategoria, pagina) {
  await esperar();
  const texto = sinAcentos(buscar.trim());
  const resumenes = productos.map(aResumen)
    .filter((r) => !texto || sinAcentos(r.nombreProducto).includes(texto) || r.codigo.includes(texto))
    .filter((r) => !idCategoria || productos.find((p) => p.idProducto === r.idProducto).idCategoria === Number(idCategoria))
    .sort((a, b) => a.nombreProducto.localeCompare(b.nombreProducto, 'es'));
  const filtrados = resumenes.filter((r) => enFiltro(r, filtro));
  const conteos = Object.fromEntries(['todos', 'bajo-minimo', 'agotados', 'inactivos'].map((f) => [f, resumenes.filter((r) => enFiltro(r, f)).length]));
  return {
    contenido: filtrados.slice(pagina * TAMANO_PAGINA, (pagina + 1) * TAMANO_PAGINA),
    totalElementos: filtrados.length,
    conteos,
    valorTotal: valorAlCosto(productos.flatMap((p) => p.lotes)),
    ...PARAMETROS_INVENTARIO_PRUEBA,
  };
}

async function fichaPrueba(idProducto) {
  await esperar();
  const p = structuredClone(buscarProducto(idProducto));
  const { lotes, movimientos, ...datos } = p;
  return {
    ...datos,
    nombreCategoria: categoria(p.idCategoria),
    nombreMarca: marcas.find((m) => m.idMarca === p.idMarca)?.nombreMarca ?? '',
    existencia: existencia(lotes),
    costoPeps: costoPeps(lotes),
    ultimoCosto: ultimoCosto(lotes),
    lotes: ordenPeps(lotes),
    ultimosMovimientos: movimientos.sort((a, b) => b.fechaHora.localeCompare(a.fechaHora)).slice(0, 5),
  };
}

async function guardarPrueba(datos, idProducto) {
  await esperar();
  const anterior = idProducto ? buscarProducto(idProducto) : null;
  // Sin código: en el alta, el siguiente de la serie V (después de V385 del sistema anterior); en la edición, el que tenía
  if (!datos.codigo) datos = { ...datos, codigo: anterior?.codigo ?? siguienteCodigo('V', productos.map((x) => x.codigo)) };
  if (anterior && datos.codigo !== anterior.codigo && anterior.movimientos.some((m) => m.tipo === 'SALIDA_VENTA')) {
    throw new ApiError(400, 'Revise los datos marcados.', { codigo: 'DATOS_INVALIDOS', campos: { codigo: 'Ya se vendió: el código está en sus facturas y no cambia.' } });
  }
  const repetido = productos.find((x) => x.codigo === datos.codigo && x.idProducto !== Number(idProducto));
  if (repetido) {
    throw new ApiError(409, `Ese código ya es de “${repetido.nombreProducto}”.`, {
      codigo: 'PRODUCTO_DUPLICADO', campos: { codigo: 'Ya hay un servicio o producto con este código.' }, idProductoExistente: repetido.idProducto,
    });
  }
  if (idProducto) {
    Object.assign(buscarProducto(idProducto), datos);
    return fichaPrueba(idProducto);
  }
  const nuevo = { ...datos, idProducto: Math.max(...productos.map((x) => x.idProducto)) + 1, vendidos30d: 0, lotes: [], movimientos: [] };
  productos.push(nuevo);
  return fichaPrueba(nuevo.idProducto);
}

async function ajustarPrueba(idProducto, { tipo, cantidad, motivo }) {
  await esperar();
  const p = buscarProducto(idProducto);
  const hay = existencia(p.lotes);
  const ahora = new Date().toISOString();
  const salida = (n, tipoMovimiento) => {
    if (n > hay) {
      throw new ApiError(409, `Solo hay ${hay} en existencia.`, { codigo: 'STOCK_INSUFICIENTE', campos: { cantidad: `Solo hay ${hay}.` } });
    }
    // Una fila del kardex por cada lote que toca, como en tb_movimientos_inventario
    for (const parte of salidaPeps(p.lotes, n).partes) {
      p.lotes.find((l) => l.idLote === parte.idLote).cantidadDisponible -= parte.cantidad;
      p.movimientos.push({ fechaHora: ahora, tipo: tipoMovimiento, cantidad: -parte.cantidad, referencia: null, motivo });
    }
  };

  if (tipo === 'CONTEO') {
    const diferencia = cantidad - hay;
    if (diferencia === 0) throw new ApiError(400, 'El conteo es igual a la existencia: no hay nada que ajustar.', { campos: { cantidad: 'Es igual a la existencia.' } });
    if (diferencia < 0) salida(-diferencia, 'SALIDA_AJUSTE');
    else {
      const costo = ultimoCosto(p.lotes);
      if (costo === null) {
        throw new ApiError(400, 'Este producto nunca se ha comprado: registre una compra para que tenga costo.', { campos: { cantidad: 'Sin compras, no hay costo para la entrada.' } });
      }
      p.lotes.push({ idLote: Math.max(0, ...p.lotes.map((l) => l.idLote)) + 1000, fechaIngreso: ahora, costoUnitario: costo, cantidadInicial: diferencia, cantidadDisponible: diferencia, numeroCompra: null });
      p.movimientos.push({ fechaHora: ahora, tipo: 'ENTRADA_AJUSTE', cantidad: diferencia, referencia: null, motivo });
    }
  } else {
    salida(cantidad, tipo === 'USO_SALON' ? 'USO_SALON' : 'SALIDA_AJUSTE');
  }
  return fichaPrueba(idProducto);
}

const crearMarcaPrueba = (nombreMarca) => crearPrueba(marcas, 'idMarca', 'nombreMarca', nombreMarca, 'Esa marca ya existe.');

/** Agrega a una lista de prueba (marcas o categorías); 409 si el nombre ya está, sin importar mayúsculas ni tildes. */
async function crearPrueba(lista, clave, campoNombre, nombre, yaExiste) {
  await esperar();
  if (lista.some((x) => sinAcentos(x[campoNombre]) === sinAcentos(nombre))) throw new ApiError(409, yaExiste, { campos: { [campoNombre]: yaExiste } });
  const nueva = { [clave]: Math.max(0, ...lista.map((x) => x[clave])) + 1, [campoNombre]: nombre };
  lista.push(nueva);
  return nueva;
}

const DUPLICADA = { MARCA: 'Esa marca ya existe.', CATEGORIA: 'Esa categoría ya existe.' };

async function renombrarPrueba(lista, clave, campoNombre, id, nombre, tipo) {
  await esperar();
  const actual = lista.find((x) => x[clave] === Number(id));
  if (!actual) throw new ApiError(404, 'No se encontró.');
  if (lista.some((x) => x !== actual && sinAcentos(x[campoNombre]) === sinAcentos(nombre))) {
    throw new ApiError(409, DUPLICADA[tipo], { codigo: `${tipo}_DUPLICADA`, campos: { [campoNombre]: DUPLICADA[tipo] } });
  }
  actual[campoNombre] = nombre; // los productos guardan el id: el nombre nuevo se ve en todos
  return { ...actual };
}

async function borrarPrueba(lista, clave, id, tipo) {
  await esperar();
  const usan = productos.filter((p) => p[clave] === Number(id)).length;
  if (usan) {
    throw new ApiError(409, `La usan ${usan} productos: cámbieles ${tipo === 'MARCA' ? 'la marca' : 'la categoría'} antes de borrarla.`, { codigo: `${tipo}_EN_USO` });
  }
  lista.splice(lista.findIndex((x) => x[clave] === Number(id)), 1);
}
