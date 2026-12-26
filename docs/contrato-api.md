# Contrato entre el frontend y el backend

Acuerdo entre Julio (frontend) y Katherine (backend, Spring Boot). Si algo cambia, se cambia aquí primero.

## Reglas generales

- Base: `/api` (local `http://localhost:8080/api`; producción, la URL de Render).
- **JSON en camelCase**, que es lo que Jackson hace por defecto: `idCliente`, `numDocumento`, `fechaHoraInicio`. Los nombres salen de las columnas de `modelo_completo.sql` pasadas a camelCase (`num_documento` → `numDocumento`).
- Fechas: `"2026-12-15"`; fecha y hora: ISO 8601 con zona, `"2026-12-15T16:00:00-06:00"`.
- Dinero: número con 2 decimales (`56.50`), nunca texto.
- Autenticación: cabecera `Authorization: Bearer <token>` en todo, excepto el login.
- CORS: el backend permite el dominio de Vercel y `http://localhost:5500` / `http://127.0.0.1:5500` (Live Server).
- El usuario que hace la acción sale del token; ninguna petición manda `idUsuario`.
- Los cálculos de dinero (comisiones, IVA, totales) los hace el backend. El frontend puede mostrarlos antes de guardar, pero vale el de la API.

### Paginación

Todos los listados largos (clientes, productos, ventas, bitácora…) usan la misma forma:

- Petición: `?pagina=0&tamano=50`. `pagina` empieza en 0.
- `tamano` máximo **100**: si se pide más, la API devuelve 100.
- Respuesta: `{ "contenido": [ … ], "totalElementos": 1248 }`, más `conteos` solo donde la pantalla tiene pestañas con números.
- Una página fuera de rango responde **200** con `contenido` vacío (no 404).
- **Solo cinco listas se paginan** (confirmado 10 dic): `/clientes`, `/productos`, `/compras` y `/contabilidad/partidas` de 50 en 50, y `/bitacora` de 100 en 100. Los catálogos (`/servicios`, `/especialidades`, `/empleados`, `/usuarios`, `/proveedores`, `/categorias`, `/marcas`, `/formas-pago`), `/inventario-fisico` y `/dtes` por fecha o rango vienen completos, sin tope. `/dtes?buscar=` devuelve como máximo 50, sin páginas.

## Errores

Toda respuesta de error usa la misma forma, para que el frontend muestre el mensaje tal cual:

```json
{ "mensaje": "Texto para la persona usuaria", "codigo": "CLIENTE_DUPLICADO", "campos": { "dui": "Ya existe un cliente con ese DUI" } }
```

- `mensaje`: siempre. Es lo que se muestra en pantalla.
- `codigo` y `campos`: opcionales. `campos` sirve para marcar los campos de un formulario.

| Estado | Cuándo |
|---|---|
| 400 | Datos inválidos (con `campos`) |
| 401 | Sin sesión, token vencido o sesión cerrada (`codigo: "NO_AUTENTICADO"`) → el frontend vuelve al login |
| 403 | Con sesión, pero su rol no tiene permiso. Con `codigo: "CAMBIO_CONTRASENA_REQUERIDO"`: la contraseña es temporal → el frontend manda a cambiarla |
| 404 | No existe |
| 409 | Conflicto (duplicado, horario ocupado, stock insuficiente) |

Cuando una función o un trigger de la base rechaza algo ("La partida no cuadra…", "El mes 11/2026 está cerrado…", "Solo se puede cerrar el mes abierto más antiguo…"), la API responde **409 con `codigo: "REGLA_DE_LA_BASE"`** y el `mensaje` de la base tal cual: el frontend lo muestra sin cambiarlo. Excepciones con su propio código: la devolución al proveedor (`STOCK_INSUFICIENTE`) y los duplicados (`COMPRA_DUPLICADA`, `PROVEEDOR_DUPLICADO`, `MARCA_DUPLICADA`).

### Reglas que agregó el QA del 8 dic (Katherine, 8 dic)

Todos los mensajes de la API van **de usted**. Las cantidades son siempre enteras.

| Dónde | Regla | Error |
|---|---|---|
| Ventas, compras, inventario físico | Cantidad con decimales | 400 en `lineas`, `detalle` o el conteo: "La línea N: la cantidad tiene que ser un número entero." |
| Inventario físico | El mismo producto dos veces en el conteo | 400 |
| Partidas: anular | Fecha anterior a la de la partida | 400 `campos.fecha`; en la base, `fn_anular_partida` (migración 1.12) |
| Cuentas contables | Desactivar una cuenta que está en Parámetros | 409 `CUENTA_EN_USO` con `parametros: ["ctaCaja", …]` |
| Compras: NC o ND del proveedor | Fecha anterior a la compra que corrige | 400 `campos.fechaCompra` |
| Compras: línea | Producto y además descripción o cuenta | 400 `campos.detalle` |
| Liquidaciones | Fecha futura / período de IVA de un mes cerrado | 400 `campos.fecha` / `campos.periodoIva` |
| Liquidaciones | Editar o borrar una de un mes cerrado | 409 `PERIODO_CERRADO` |
| Liquidaciones | Cuenta del banco que no es subcuenta de 110103 | 400 "Elija una cuenta de bancos (110103…)." |
| Agenda | Agendar o mover una cita a un día que ya pasó | 400 `campos.inicio-N` |
| Agenda | "Llegó" otro día que no sea el de la cita; "No se presentó" antes del día | 409 `ESTADO_INVALIDO` |
| Servicios y productos | Precio negativo, más de 2 decimales, textos largos | 400: "No puede ser negativo", "Hasta 2 decimales", "Hasta N caracteres". El precio 0 de un servicio **sí** se acepta ("precio a consultar") |
| Caja | Fondo inicial de más de $2,000.00 (la pantalla también lo frena) | 400 |
| Facturación: anular tipo 1 | Sin la clienta de reemplazo | 400 `campos.cliente`: "Elija la clienta correcta." |
| Facturación: corregir CCF | `receptor: null` vuelve a leer la ficha del cliente | 400 `campos.cliente` si a la ficha le falta algo |

**`emisor` puede venir `null`** en los libros de IVA, el registro de inventarios, el acta del inventario físico, las partidas y los reportes contables mientras no esté cargada la fila de `tb_emisores` (necesita los catálogos CAT-019 y CAT-008). Las hojas impresas no fallan: en lugar del nombre, el NIT y el NRC muestran "Faltan los datos del negocio" (`htmlHoja` en `js/utils/hojas.js`).

## Autenticación

### `POST /api/auth/login`

Petición:

```json
{ "nombreUsuario": "ligia.manzano", "contrasena": "••••••••" }
```

200:

```json
{
  "token": "eyJhbGciOi…",
  "usuario": { "idUsuario": 1, "nombreUsuario": "ligia.manzano", "nombreCompleto": "Ligia Manzano", "rol": "ADMINISTRADOR", "debeCambiarContrasena": false }
}
```

- `rol`: `ADMINISTRADOR`, `RECEPCIONISTA`, `CONTADOR` o `AUDITOR` (los 4 roles fijos).
- `debeCambiarContrasena`: `true` mientras la contraseña sea temporal (la puso la administradora). El frontend va directo a cambiarla.
- 401, **igual para cualquier fallo** (usuario que no existe, contraseña mala, cuenta bloqueada o desactivada), para no revelar qué usuarios existen:
  `{ "mensaje": "Usuario o contraseña incorrectos. Después de 5 intentos seguidos la cuenta se bloquea 15 minutos.", "codigo": "CREDENCIALES_INVALIDAS" }`
- Se bloquea al quinto intento fallido seguido (`tb_usuarios.intentos_fallidos`, `bloqueado_hasta`); un inicio de sesión correcto pone `intentos_fallidos` en 0.
- Cada inicio de sesión crea una fila en `tb_sesiones` y el token lleva su id. Cerrar sesión, cambiar la contraseña o desactivar al usuario revoca la sesión: el token deja de servir en la siguiente petición (401).
- La API también cierra la sesión a los 30 minutos sin uso, igual que el frontend.

### `POST /api/auth/logout`

Con el token. Sin cuerpo. 204. El frontend lo llama al tocar "Salir" y después borra la sesión local, aunque la llamada falle.

### `GET /api/auth/me`

Con el token. 200 con el mismo objeto `usuario` del login. Sirve para refrescar los datos del usuario (por ahora el frontend no lo usa).

### `POST /api/auth/cambiar-contrasena`

Con el token. Se permite aunque la contraseña sea temporal.

```json
{ "contrasenaActual": "••••••••", "contrasenaNueva": "••••••••••••" }
```

- 204: contraseña cambiada. La API pone `debe_cambiar_contrasena` en `false` y **revoca todas las sesiones del usuario, incluida la actual**. El frontend vuelve al login para entrar con la nueva.
- 400 con `campos`: `contrasenaActual` ("La contraseña actual no es correcta.") o `contrasenaNueva` (muy corta, igual a la actual o que contiene el usuario).
- Largo mínimo: **12 caracteres** (propuesta; falta que el salón lo confirme). Se aceptan espacios, para poder usar frases.

## Clientes (`tb_clientes`)

**Roles (confirmado por Katherine el 4 dic; la API lo hacía desde el Sprint 1):** todos consultan; crean y editan la **Administradora y Recepción**, porque Recepción registra a las clientas nuevas en el mostrador. Contador y auditor solo consultan. La pantalla ya esconde "Nuevo cliente" y "Editar ficha" a los demás.

### `GET /api/clientes?buscar=&filtro=&pagina=0&tamano=50`

- `buscar` (opcional): busca en nombre + apellido (sin importar tildes ni mayúsculas), teléfono y DUI. Desde 3 dígitos busca también en teléfono y DUI.
- `filtro`: `todos` · `este-mes` (última visita en el mes actual) · `sin-venir-60` (última visita hace más de 60 días) · `cumple-mes` (`mes_cumple` = mes actual).
- Solo clientes con `activo = true`. Orden: última visita más reciente primero.
- Paginación como en Reglas generales: `contenido`, `totalElementos` y `conteos`.

200:

```json
{
  "contenido": [
    {
      "idCliente": 1, "nombre": "Carmen", "apellido": "Aguilar", "telefono": "7000-0012",
      "tieneAlergia": true, "ultimaVisita": "2026-12-12", "visitas12m": 14, "gastado12m": 684.00,
      "proximaCita": { "fechaHoraInicio": "2026-12-19T10:00:00-06:00", "servicio": "Tratamiento", "empleado": "Sofía" }
    }
  ],
  "totalElementos": 1248,
  "conteos": { "todos": 1248, "este-mes": 312, "sin-venir-60": 186, "cumple-mes": 41 }
}
```

- `conteos` respeta `buscar` pero no `filtro` (son los números de las pestañas).
- `ultimaVisita`, `visitas12m` y `gastado12m` salen de las ventas pagadas de los últimos 12 meses; `proximaCita` es la próxima cita no cancelada (o `null`). `empleado` es el primer nombre.

### `GET /api/clientes/{id}`

Todas las columnas de `tb_clientes` en camelCase, más lo calculado para la ficha:

```json
{
  "idCliente": 1, "nombre": "Carmen", "apellido": "Aguilar", "telefono": "7000-0012", "correo": "carmen@ejemplo.com",
  "diaCumple": 23, "mesCumple": 1, "alergias": "Sensible al amoníaco.", "tipoDocumento": "13", "numDocumento": "00000001-8",
  "razonSocial": null, "nit": null, "nrc": null, "nombreComercial": null, "codActividad": null, "idDistrito": null, "complemento": null,
  "activo": true, "creadoEn": "2025-03-08T10:00:00-06:00",
  "ultimaVisita": "2026-12-12", "visitas12m": 14, "gastado12m": 684.00, "empleadoFrecuente": "Karla Méndez",
  "ultimaFormula": { "fecha": "2026-11-14", "empleado": "Karla", "formula": "6.1 + 6.0 (1:1) · 20 vol · 35 min", "observaciones": "Sin amoníaco." },
  "ultimasVisitas": [ { "fecha": "2026-12-12", "descripcion": "Keratina + 2 productos", "empleado": "Karla Méndez", "total": 91.00 } ],
  "proximaCita": null
}
```

- `empleadoFrecuente`: el empleado que más la atendió en 12 meses (o `null`). `ultimaFormula`: la más reciente de `tb_formulas_color`. `ultimasVisitas`: las 3 últimas ventas.
- 404 si no existe.

### `POST /api/clientes` y `PUT /api/clientes/{id}`

Cuerpo: las columnas editables de `tb_clientes` (todas, con `null` en las vacías):

```json
{
  "nombre": "Valeria", "apellido": "Campos", "telefono": "7000-0058", "correo": null,
  "diaCumple": null, "mesCumple": null, "alergias": null, "tipoDocumento": "13", "numDocumento": "00000000-0",
  "razonSocial": "Empresa, S.A. de C.V.", "nombreComercial": null, "nit": "00000000000001", "nrc": "0000010",
  "codActividad": "82300", "idDistrito": 1, "complemento": "Colonia, calle, número"
}
```

Respuesta: 201 (POST) o 200 (PUT) con la ficha completa, igual que el GET.

Validaciones (el frontend las hace y el backend las repite; error 400 con `campos`):

| Campo | Regla |
|---|---|
| `nombre` | obligatorio, hasta 80 |
| `telefono` | obligatorio; 8 dígitos (`7000-0000`) o de 8 a 15 con `+` si es extranjero |
| `correo` | correo válido, en minúsculas |
| `diaCumple`, `mesCumple` | los dos o ninguno; día válido para el mes (29 de febrero sí) |
| `numDocumento` | DUI `00000000-0`; si viene, `tipoDocumento` = `"13"` (CAT-022). el último dígito es **verificador**: los 8 primeros × 9, 8, 7, 6, 5, 4, 3 y 2, sumados; verificador = (10 − suma % 10) % 10 (21415455 → 126 → 4). Hacienda lo revisa (rechazo 096) aunque el esquema no lo diga, así que la API responde 400 "Ese DUI no existe: revisa el último dígito." (7 dic) con `campos.numDocumento`. Lo mismo con un `nit` de 9 dígitos (`campos.nit`) |
| crédito fiscal | si viene uno de `razonSocial`, `nit`, `nrc`, `codActividad`, `idDistrito`, `complemento`, vienen todos (`nombreComercial` siempre opcional) |
| `nit` | solo dígitos: 14, o 9 si es el DUI homologado |
| `nrc` | solo dígitos, de 2 a 8 (como lo pide el DTE) |
| `codActividad` | existe en `tb_cat_actividades` |

No se puede exigir DUI ni correo para facturarle a un consumidor final.

## Servicios (`tb_servicios`)

**Roles (11 dic):** todos consultan; crean, editan, activan y desactivan servicios y especialidades la **Administradora y Recepción** (antes solo la Administradora; el salón lo pidió el 11 dic); contador y auditor, 403. La pantalla esconde esos botones a los demás.

**Códigos (migración 1.11, 4 dic; propuesta de Katherine con un cambio):** como en el sistema actual del salón, un servicio lleva una letra y un número (`C001`, `S104`) y un producto la **V** (`V385`). La letra sale de la especialidad (`tb_especialidades.letra`), pero **varias especialidades pueden compartirla** (Cabello, Color, Tratamientos y Maquillaje van con S) y **la serie es de la letra**: el siguiente es `fn_siguiente_codigo(letra)`, el mayor `<letra>` seguido de números entre servicios, productos y los códigos del sistema anterior (parámetro `CODIGOS_SISTEMA_ANTERIOR`) + 1, con al menos 3 dígitos (`S105`; después de `S999` sigue `S1000`). Por ese parámetro, una alta desde la pantalla **nunca toma un código real** del salón aunque todavía no se hayan cargado. La función bloquea la serie hasta el final de la transacción, así que se llama en la misma del insert. **Un código no cambia nunca** (queda en las facturas) y **no se repite entre servicios y productos** (trigger `fn_codigo_libre`). Para Hacienda, `cuerpoDocumento[].codigo` acepta `null`: un servicio sin código va con `null`, nunca `""`. Los códigos actuales se cargan con `modelo/carga_codigos_salon.sql`, antes de empezar a vender: cambia por el real el código de lo que se cargó desde la pantalla y todavía no se vendió.

### `GET /api/servicios`

Todos los servicios, activos e inactivos (el catálogo es corto; el frontend filtra y busca). Incluye los parámetros que la pantalla necesita para calcular la comisión (`tb_parametros`):

```json
{
  "comisionServicioPct": 10,
  "ivaPct": 13,
  "servicios": [
    { "idServicio": 10, "codigo": "S076", "nombreServicio": "Keratina", "descripcion": "Alisado con keratina y sellado.", "idEspecialidad": 3,
      "duracionMin": 120, "precio": 60.00, "precioDesde": false, "activo": true }
  ]
}
```

### `GET /api/servicios/{id}`

El servicio, más:

```json
{
  "vecesEsteMes": 9,
  "tieneVentas": true,
  "quienes": [ { "idEmpleado": 1, "nombreCompleto": "Karla Méndez", "puesto": "Estilista", "vecesEsteMes": 5 } ]
}
```

- `vecesEsteMes`: líneas de venta pagadas de este servicio en el mes actual. `tieneVentas`: si aparece en alguna venta.
- `quienes`: empleados activos con la especialidad del servicio (`tb_empleado_especialidad`), con cuántas veces lo hicieron este mes.

### `POST /api/servicios` y `PUT /api/servicios/{id}`

```json
{ "codigo": null, "nombreServicio": "Alisado express", "idEspecialidad": 3, "descripcion": null, "duracionMin": 90, "precio": 35.00, "precioDesde": true }
```

Respuesta: 201 / 200 con el servicio como en el GET por id. Cambiar el precio no toca ventas pasadas (cada línea de venta guarda su precio).

| Campo | Regla |
|---|---|
| `codigo` | **opcional** (1.11). Si viene: hasta 25 letras, números o guiones; se guarda en mayúsculas y sin espacios (400 `campos.codigo`: "Hasta 25 letras, números o guiones"); único entre servicios y productos (409 `SERVICIO_DUPLICADO` con `campos.codigo`; el mensaje dice de quién es: "Ese código ya es de «Facial básico»." o "Ese código ya es del producto «…»."). Si viene vacío o `null`: en el `POST`, `fn_siguiente_codigo(letra de la especialidad)`; si la especialidad no tiene letra, queda `null`. En el `PUT`, **conserva el que tenía** (no se cambia: el formulario lo muestra de solo lectura al editar); si no tenía y la especialidad ahora tiene letra, se le asigna uno. La API revisa el repetido antes de guardar, con la serie bloqueada: el trigger de la base solo saltaría con códigos cargados por fuera |
| `nombreServicio` | obligatorio, hasta 80; **no se repite** (sin importar mayúsculas) → 409 con `campos.nombreServicio` |
| `idEspecialidad` | obligatorio, existe en `tb_especialidades` |
| `descripcion` | hasta 300 |
| `duracionMin` | opcional; entero de 5 a 600 (es la sugerida; la cita guarda la real) |
| `precio` | obligatorio, con IVA, de 0 a 9999.99, 2 decimales |

### `PATCH /api/servicios/{id}/activo`

`{ "activo": false }` → 200 con el servicio. Los servicios no se borran (tienen ventas); inactivo = no sale en la agenda ni en el POS.

### Comisión por servicio

`round(round(precio / (1 + ivaPct/100), 2) × comisionServicioPct / 100, 2)`: primero el precio sin IVA a 2 decimales (`tb_comisiones.base_sin_iva`) y luego el porcentaje. Ejemplos: $60.00 → $53.10 → $5.31; $35.00 → $30.97 → $3.10. En precios "desde" se calcula con el precio cobrado en la venta. El frontend usa la misma fórmula (`js/utils/calculos.js`, probada con `npm test`).

### `GET /api/especialidades`

```json
[ { "idEspecialidad": 3, "nombreEspecialidad": "Tratamientos", "letra": "S",
    "empleados": [ { "idEmpleado": 1, "nombreCompleto": "Karla Méndez", "puesto": "Estilista" } ] } ]
```

Solo empleados activos. La usan Servicios (y después Agenda y Empleados).

### `POST /api/especialidades` · `PUT` y `DELETE /api/especialidades/{id}`

`{ "nombreEspecialidad": "Maquillaje", "letra": "S" }` → 201 `{ "idEspecialidad": 5, "nombreEspecialidad": "Maquillaje", "letra": "S", "empleados": [] }`. Se agrega desde el formulario del servicio ("+ Agregar una especialidad"), por si el salón abre otra área. Roles: los que editan servicios (Administradora). 400 `campos.nombreEspecialidad` si viene vacío o pasa de 40 caracteres; 409 `ESPECIALIDAD_DUPLICADA` si ya existe (sin importar mayúsculas ni tildes), con `campos.nombreEspecialidad`. Bitácora: `SERVICIOS` · `CREAR`.

`letra` (1.11, también en el `PUT`): **opcional**; una letra de la A a la Z **sin la V** (es de los productos), se guarda en mayúscula; vacía o `null` = sin letra (400 `campos.letra`: "Una letra de la A a la Z, sin la V (es de los productos)"). **Un `PUT` sin `letra` la borra:** al renombrar, el frontend manda también la letra actual. **No es única:** varias especialidades pueden tener la misma, y comparten su serie. Cambiar o quitar la letra no toca los códigos que ya existen; solo cambia los de los servicios que se creen después.

## Empleados (`tb_empleados`, `tb_empleado_especialidad`, `tb_horarios_empleado`)

**Roles (2 dic):** `GET /api/empleados`: todos los roles (el Punto de venta elige quién realizó o vendió); a Recepción le llegan `sueldoBaseMensual`, `comisionesQuincena` y `dui` en `null`. `GET /api/empleados/{id}`: Administradora, contador y auditor (403 a Recepción). Crear, editar y dar de baja: solo la Administradora. La pantalla Empleados no sale en el menú de Recepción.


**Renombrar y borrar** (2 dic, Servicios → "Especialidades"): `PUT /api/especialidades/{id}` `{ "nombreEspecialidad": "Uñas y pedicura" }` → 200 con el mismo objeto del `GET`; 400 `campos.nombreEspecialidad`, 404, 409 `ESPECIALIDAD_DUPLICADA`. `DELETE /api/especialidades/{id}` → 204; 409 `ESPECIALIDAD_EN_USO` si la usa algún servicio (también los inactivos) o empleado (`mensaje`: "La usan 6 servicios (con los inactivos) y 2 empleadas: cámbiales la especialidad antes de borrarla."). Bitácora: `SERVICIOS` · `EDITAR` / `BORRAR`.

### `GET /api/empleados`

Todos, activos y de baja (la lista es corta; el frontend filtra y busca).

```json
{
  "quincena": { "inicio": "2026-12-01", "fin": "2026-12-15" },
  "horarioSalon": [ { "diaSemana": 1, "abierto": true, "horaAbre": "08:00", "horaCierra": "18:00" } ],
  "empleados": [
    { "idEmpleado": 1, "nombreEmpleado": "Karla", "apellido": "Méndez", "puesto": "Estilista", "dui": "00000004-2",
      "rol": null, "sueldoBaseMensual": 408.80, "recibeComision": true, "comisionesQuincena": 178.00,
      "activo": true, "fechaBaja": null }
  ]
}
```

- `horarioSalon`: las 7 filas de `tb_horarios` (1 = lunes). `rol`: el del usuario ligado (`id_usuario`) o `null` si no tiene.
- `comisionesQuincena`: suma de `tb_comisiones.monto` de la quincena en curso (con las devoluciones restando).

### `GET /api/empleados/{id}`

Todas las columnas de `tb_empleados` en camelCase, más:

```json
{
  "especialidades": [1, 2, 3],
  "horarios": [ { "diaSemana": 1, "horaInicio": "08:00", "horaFin": "12:00" }, { "diaSemana": 1, "horaInicio": "13:00", "horaFin": "17:00" } ],
  "usuario": { "nombreUsuario": "ligia.manzano", "rol": "ADMINISTRADOR" }
}
```

`usuario` es `null` si no entra al sistema. Horas en `"HH:MM"`.

### `POST /api/empleados` y `PUT /api/empleados/{id}`

```json
{
  "nombreEmpleado": "Paola Andrea", "apellido": "Guzmán Flores", "dui": "00000007-6", "telefono": "7000-0063",
  "correoEmpleado": null, "fechaIngreso": "2026-12-15", "puesto": "Estilista", "sueldoBaseMensual": 408.80,
  "recibeComision": true, "afpAdministradora": "CONFIA", "nupAfp": "000000003390", "numeroIsss": "000000472",
  "especialidades": [1, 3],
  "horarios": [ { "diaSemana": 1, "horaInicio": "08:00", "horaFin": "17:00" } ]
}
```

`especialidades` y `horarios` reemplazan los que tenía (borrar e insertar en la misma transacción). El usuario no se toca aquí: se crea en Configuración → Usuarios y roles.

| Campo | Regla |
|---|---|
| `nombreEmpleado`, `apellido` | obligatorios, hasta 80 |
| `dui` | obligatorio, `00000000-0`, **único** → 409 con `campos.dui`. el último dígito es **verificador**: los 8 primeros × 9, 8, 7, 6, 5, 4, 3 y 2, sumados; verificador = (10 − suma % 10) % 10 (21415455 → 126 → 4). Hacienda lo revisa (rechazo 096) aunque el esquema no lo diga, así que la API responde 400 "Ese DUI no existe: revisa el último dígito." (7 dic) con `campos.dui` |
| `telefono` | obligatorio, 8 dígitos (`7000-0000`) o de 8 a 15 con `+` |
| `fechaIngreso`, `puesto` | obligatorios; puesto hasta 40 (texto libre: Estilista, Manicurista, Recepcionista, Dueña) |
| `sueldoBaseMensual` | obligatorio, ≥ 0, 2 decimales; 0 = no está en planilla (la dueña) |
| `afpAdministradora`, `nupAfp` | los dos o ninguno; `CRECER` o `CONFIA`; NUP de 12 dígitos |
| `numeroIsss` | opcional, 9 dígitos |
| `horarios` | por día, 1 o 2 bloques; `horaFin > horaInicio`; dentro de `tb_horarios` de ese día; el salón abierto; los bloques no se cruzan (pueden tocarse: 12:00–12:00) |

### `PATCH /api/empleados/{id}/baja`

`{ "fechaBaja": "2026-12-20" }` → 200 con la ficha. Pone `fecha_baja` y `activo = false`, y borra su horario (deja de aparecer en la agenda). No se borra nada más: ventas y comisiones quedan. 400 si `fechaBaja` es antes de `fechaIngreso` o después de hoy (no se programan bajas a futuro), y 400 «Este empleado ya está de baja» si ya lo estaba.

**Si el empleado tiene un usuario activo** (19 dic), la baja también lo desactiva y cierra todas sus sesiones (motivo `DESACTIVADO`): el token que tenía abierto deja de servir. 400 sin `campos`, y no cambia nada, si ese usuario es el de quien hace la baja («No puede dar de baja al empleado de su propio usuario.») o si es el último administrador activo («El sistema tiene que quedar con al menos un administrador activo.»). La pantalla muestra el mensaje en el formulario de la baja.

## Inventario (`tb_productos`, `tb_lotes`, `tb_movimientos_inventario`, `tb_marcas`, `tb_categorias`)

**Roles (11 dic):** todos consultan; crean y editan productos, marcas y categorías la **Administradora y Recepción** (antes solo la Administradora); contador y auditor, 403. Ajustar existencia: Administradora, Recepción y contador; el auditor recibe 403 (Katherine, 4 dic). La pantalla esconde los botones a quien no puede.

Existencia y costo no se guardan en `tb_productos`: salen de los lotes (PEPS). La API los calcula en cada respuesta.

### `GET /api/productos?buscar=&filtro=todos&idCategoria=&pagina=0&tamano=50`

- `buscar` (opcional): en `nombre_producto` (sin importar tildes ni mayúsculas) y en `codigo`.
- `filtro`: `todos` (activos) · `bajo-minimo` (activos con existencia < `stock_minimo`; incluye los agotados) · `agotados` (activos con existencia 0) · `inactivos`.
- `idCategoria` (opcional). Orden: nombre. Paginación como en Reglas generales.

200:

```json
{
  "contenido": [
    { "idProducto": 1, "codigo": "7410000000123", "nombreProducto": "Shampoo hidratante 400 ml", "idMarca": 1, "nombreCategoria": "Cabello",
      "existencia": 2, "stockMinimo": 6, "costoPeps": 6.50, "precioVenta": 13.00, "valorCosto": 13.30, "activo": true }
  ],
  "totalElementos": 14,
  "conteos": { "todos": 14, "bajo-minimo": 3, "agotados": 1, "inactivos": 1 },
  "valorTotal": 667.50,
  "comisionProducto": 2.00,
  "ivaPct": 13
}
```

- `existencia`: suma de `cantidad_disponible` de sus lotes.
- `costoPeps`: `costo_unitario` del lote que sale primero (el más antiguo con existencia). Si está agotado, el de la última compra; `null` si nunca se compró. Costo **sin IVA**, 2 decimales al mostrarlo (en la base son 4).
- `valorCosto`: Σ `cantidad_disponible × costo_unitario` de sus lotes.
- `conteos` respeta `buscar` e `idCategoria` pero no `filtro`. `valorTotal`: valor al costo de todo el inventario (sin filtros).
- `comisionProducto` (`COMISION_PRODUCTO`) e `ivaPct` (`IVA_PCT`) de `tb_parametros`: el formulario propone la comisión y muestra el precio sin IVA.

### `GET /api/productos/{id}`

Todas las columnas de `tb_productos` en camelCase, más lo calculado para el detalle:

```json
{
  "idProducto": 1, "codigo": "7410000000123", "nombreProducto": "Shampoo hidratante 400 ml", "descripcion": "Para cabello seco o maltratado.",
  "idMarca": 1, "idCategoria": 1, "codUnidadMedida": 59, "precioVenta": 13.00, "comisionFija": 2.00, "stockMinimo": 6, "activo": true,
  "nombreMarca": "Aurora Pro", "nombreCategoria": "Cabello",
  "existencia": 2, "costoPeps": 6.50, "ultimoCosto": 6.80, "vendidos30d": 15,
  "lotes": [
    { "idLote": 1, "fechaIngreso": "2026-09-18T10:00:00-06:00", "costoUnitario": 6.50, "cantidadInicial": 12, "cantidadDisponible": 1, "numeroCompra": "C-0142" },
    { "idLote": 2, "fechaIngreso": "2026-10-21T10:00:00-06:00", "costoUnitario": 6.80, "cantidadInicial": 12, "cantidadDisponible": 1, "numeroCompra": "C-0157" }
  ],
  "ultimosMovimientos": [
    { "fechaHora": "2026-12-12T15:20:00-06:00", "tipo": "SALIDA_VENTA", "cantidad": -1, "referencia": "DTE-01-…0412", "motivo": null },
    { "fechaHora": "2026-12-05T09:10:00-06:00", "tipo": "SALIDA_AJUSTE", "cantidad": -1, "referencia": null, "motivo": "Producto dañado: frasco roto" }
  ]
}
```

- `lotes`: solo los que tienen existencia, en orden PEPS (`fecha_ingreso`, `id_lote`). `numeroCompra` es `null` si el lote nació de un ajuste.
- `ultimoCosto`: costo del lote más nuevo, tenga o no existencia (`null` si nunca se compró). Es el costo de un ajuste de entrada.
- `vendidos30d`: unidades vendidas (ventas pagadas, menos devoluciones) en los últimos 30 días. El frontend calcula "alcanza para unos N días".
- `ultimosMovimientos`: los 5 más recientes del kardex. `tipo` es el de `tb_movimientos_inventario`; `referencia` es el número de compra o de DTE.

### `POST /api/productos` y `PUT /api/productos/{id}`

```json
{ "nombreProducto": "Shampoo matizador 400 ml", "codigo": "7410000000451", "descripcion": null, "idMarca": 1, "idCategoria": 1,
  "codUnidadMedida": 59, "precioVenta": 14.00, "comisionFija": 2.00, "stockMinimo": 6, "activo": true }
```

| Campo | Regla |
|---|---|
| `nombreProducto` | obligatorio, hasta 100 |
| `codigo` | **opcional** (decisión del 2 dic: el salón no usa códigos de barra). Si viene vacío o `null`, la API pone `fn_siguiente_codigo('V')`: `V386`, `V387`… como en el sistema actual (1.11, 4 dic; antes era `P-0001`, y los que ya lo tienen lo conservan). Si viene: hasta 25 letras, números o guiones, en mayúsculas; **único entre productos y servicios** (409 `PRODUCTO_DUPLICADO` con `campos.codigo`; el trigger dice de quién es). En la base sigue `not null unique` porque va en `cuerpoDocumento[].codigo` del DTE. **No cambia nunca** una vez vendido: el `PUT` puede corregirlo solo si el producto no tiene ventas (si ya se vendió, 400 `DATOS_INVALIDOS` con `campos.codigo`); vacío o `null` en el `PUT` = se queda el que tenía |
| `idMarca`, `idCategoria`, `codUnidadMedida` | obligatorios; que existan |
| `precioVenta` | obligatorio, con IVA, ≥ 0, 2 decimales |
| `comisionFija` | obligatoria, ≥ 0, 2 decimales, no mayor que el precio sin IVA |
| `stockMinimo` | entero ≥ 0 (0 = nunca avisa) |

- 201 / 200 con el mismo objeto de `GET /api/productos/{id}`. Un producto nuevo empieza sin lotes: existencia 0.
- 409 si el código ya existe: `{ "mensaje": "Ese código ya es de “Shampoo hidratante 400 ml”.", "codigo": "PRODUCTO_DUPLICADO", "campos": { "codigo": "Ya hay un producto con este código." }, "idProductoExistente": 1 }`. El frontend ofrece ir a ese producto.
- Los productos no se borran (tienen kardex): `activo = false` los saca del punto de venta.
- Cambiar el precio no toca ventas pasadas. Va a la bitácora.

### `POST /api/productos/{id}/ajustes`

```json
{ "tipo": "DANADO", "cantidad": 1, "motivo": "Frasco roto al acomodar el estante." }
```

| `tipo` | `cantidad` | Kardex |
|---|---|---|
| `DANADO` (dañado o vencido) | cuántos salen (1 a la existencia) | `SALIDA_AJUSTE`, por PEPS |
| `USO_SALON` (se usó en un servicio) | cuántos salen | `USO_SALON`, por PEPS |
| `CONTEO` (conteo físico) | **cuántos hay** en el estante | si hay menos: `SALIDA_AJUSTE` por PEPS; si hay más: `ENTRADA_AJUSTE` con un lote nuevo al `ultimoCosto` |

- `motivo`: obligatorio, hasta 150. Va a `tb_movimientos_inventario.motivo` y a la bitácora con el usuario del token.
- La salida toca los lotes en orden PEPS: una fila del kardex por lote (bloqueados con `SELECT … FOR UPDATE`).
- 200 con el producto actualizado (igual que `GET /api/productos/{id}`).
- 409 `STOCK_INSUFICIENTE` si se pide sacar más de lo que hay. 400 con `campos.cantidad` si el conteo es igual a la existencia, o si es mayor y el producto nunca se compró (no hay costo para la entrada).

### `GET /api/categorias` · `POST /api/categorias` · `GET /api/marcas` · `POST /api/marcas` · renombrar y borrar

- `GET /api/categorias` → `[{ "idCategoria": 1, "nombreCategoria": "Cabello" }]`
- `POST /api/categorias` `{ "nombreCategoria": "Maquillaje" }` → 201 `{ "idCategoria": 4, "nombreCategoria": "Maquillaje" }`. Igual que la marca: se agrega desde el formulario del producto. 400 `campos.nombreCategoria` si viene vacío o pasa de 40 caracteres; 409 `CATEGORIA_DUPLICADA` (sin importar mayúsculas ni tildes), con `campos.nombreCategoria`.
- `GET /api/marcas` → `[{ "idMarca": 1, "nombreMarca": "Aurora Pro" }]`, por nombre.
- `POST /api/marcas` `{ "nombreMarca": "Aurora Pro" }` → 201 `{ "idMarca": 5, "nombreMarca": "Aurora Pro" }`. Se agrega desde el formulario de producto. 409 `MARCA_DUPLICADA` si ya existe (sin importar mayúsculas ni tildes), con `campos.nombreMarca` e `idMarcaExistente`.

**Renombrar y borrar** (decisión del 2 dic: submódulo Inventario → "Marcas y categorías", para corregir lo que se creó mal). Mismos roles que editar productos:

| Endpoint | Cuerpo → respuesta | Errores |
|---|---|---|
| `PUT /api/marcas/{id}` | `{ "nombreMarca": "Aurora Professional" }` → 200 `{ idMarca, nombreMarca }` | 400 `campos.nombreMarca`; 404; 409 `MARCA_DUPLICADA` |
| `DELETE /api/marcas/{id}` | → 204 | 404; 409 `MARCA_EN_USO` si algún producto la usa (`mensaje`: "La usan N productos: cámbiales la marca antes de borrarla.") |
| `PUT /api/categorias/{id}` | `{ "nombreCategoria": "Cuidado capilar" }` → 200 `{ idCategoria, nombreCategoria }` | 400 `campos.nombreCategoria`; 404; 409 `CATEGORIA_DUPLICADA` |
| `DELETE /api/categorias/{id}` | → 204 | 404; 409 `CATEGORIA_EN_USO` si algún producto la usa |

El duplicado se compara sin mayúsculas ni tildes, como al crear. Borrar solo se permite sin productos (la llave foránea ya lo impide; la API lo revisa antes para dar el mensaje). Renombrar no cambia ventas ni compras pasadas: guardan el `id`. Bitácora: `INVENTARIO` · `EDITAR` / `BORRAR`.

## Proveedores (`tb_proveedores`)

### `GET /api/proveedores`

Todos (activos e inactivos), por `nombre_comercial`. Son pocos: el frontend busca y filtra sin volver a pedir.

```json
[
  { "idProveedor": 1, "nombreComercial": "Distribuidora Aurora", "razonSocial": "Aurora Distribuciones, S.A. de C.V.",
    "nit": "00000000000011", "nrc": "0000011", "nacionalidad": "El Salvador", "contactoNombre": "Andrea López", "telefono": "7000-0031",
    "diasCredito": 30, "activo": true,
    "ultimaCompra": { "fechaCompra": "2026-11-20", "total": 318.40 } }
]
```

- `nit` y `nrc` van sin guiones (el frontend los muestra con guiones). `ultimaCompra` es `null` si nunca se le compró; no cuenta las anuladas ni las notas de crédito o débito (2 dic).

### `GET /api/proveedores/{id}`

Todas las columnas en camelCase, más:

```json
{
  "ultimasCompras": [
    { "idCompra": 160, "numeroCompra": "C-0160", "fechaCompra": "2026-11-20", "tipoDocumentoProveedor": "CCF", "productos": 5, "gastos": 0,
      "total": 318.40, "fechaVencimientoPago": "2026-12-20" }
  ],
  "comprasAnio": { "cantidad": 9, "total": 1684.20 }
}
```

- `ultimasCompras`: las 3 más recientes, sin anuladas. `gastos` = líneas sin producto; `tipoDocumentoProveedor` deja que la ficha marque una `NC`.
- `comprasAnio`: las de este año, sin anuladas. **Una nota de crédito resta** del total, igual que en el total del mes de `GET /api/compras`.

### `POST /api/proveedores` y `PUT /api/proveedores/{id}`

```json
{ "nombreComercial": "Belleza Pro Distribuidora", "razonSocial": "Belleza Profesional, S.A. de C.V.", "nit": "00000000000051",
  "nrc": "0000051", "nacionalidad": "El Salvador", "contactoNombre": null, "telefono": null, "correo": null, "direccion": null, "diasCredito": 30, "notas": null }
```

| Campo | Regla |
|---|---|
| `nombreComercial` | obligatorio, hasta 150 |
| `razonSocial` | obligatoria, hasta 250 |
| `nit` | obligatorio: 14 dígitos (o 9 si es un DUI homologado); **único** |
| `nrc` | obligatorio: 2 a 8 dígitos; **único**. Sin NRC no se acredita el IVA de las compras |
| `nacionalidad` | obligatoria, hasta 40; país del proveedor, por defecto `El Salvador`. Sale en el registro de control de inventarios (art. 81 del Reglamento). Columna `tb_proveedores.nacionalidad` (modelo v1.4) |
| `contactoNombre` (100), `telefono` (30), `correo` (100, formato de correo), `direccion` (200), `notas` (300) | opcionales |
| `diasCredito` | entero de 0 a 120; 0 = contado |

- 201 / 200 con el mismo objeto de `GET /api/proveedores/{id}`. Un proveedor nuevo queda activo.
- 409 `PROVEEDOR_DUPLICADO` si el NIT o el NRC ya son de otro: `campos.nit` o `campos.nrc`, e `idProveedorExistente`. El frontend ofrece ir a ese proveedor.
- Va a la bitácora.

### `PATCH /api/proveedores/{id}/activo`

`{ "activo": false }` → 200 con la ficha. Un proveedor inactivo no sale al registrar compras; sus compras quedan. Los proveedores no se borran.

## Compras (`tb_compras`, `tb_detalle_compras`, `tb_lotes`)

Una línea es un **producto** (crea un lote PEPS y una entrada en el kardex `ENTRADA_COMPRA`) o un **gasto** del local sin producto (alquiler, luz, agua: no toca el inventario). Las compras no se editan **ni se anulan** (decisión del 29 nov): si algo llegó mal o dañado, se corrige con la nota de crédito del proveedor (con devolución si regresan productos) o con un ajuste en Inventario. Lo único que se cambia después son las cuentas contables (`PATCH /api/compras/{id}/cuentas`). Por eso `tb_compras.anulada_en` queda nulo y la reversión `ANULACION_COMPRA` de la migración 1.10 no se usa por ahora.

**Roles (25 dic, respuesta del salón; reemplaza lo del 11 dic):** registran compras (`POST /api/compras`) y proveedores la **administradora y el contador**; el auditor solo las consulta (`GET`). Las cuentas contables de una compra registrada (`PATCH /cuentas`) las corrigen **administradora, contador y auditor**. **Recepción recibe 403 en todo**: `/api/compras/*` y `/api/proveedores/*`, también en los `GET`. Una **nota de crédito (`NC`)** puede llevar líneas de producto: son las unidades que se devuelven al proveedor (migración 1.5, ver abajo). Desde la migración 1.3 llevan los datos del libro de compras de IVA (ver "Libros de IVA").

### `GET /api/compras?buscar=&filtro=todas&idProveedor=&pagina=0&tamano=50` · `?codigoGeneracion=`

- `buscar` (opcional): `numero_compra` o nombre del proveedor (sin importar tildes ni mayúsculas).
- `filtro`: `todas` · `este-mes` (`fecha_compra` en el mes actual). `idProveedor` opcional. Orden: la más nueva primero (`fecha_compra`, `id_compra`).

```json
{
  "contenido": [
    { "idCompra": 157, "numeroCompra": "C-0157", "fechaCompra": "2026-10-21", "idProveedor": 1, "nombreProveedor": "Distribuidora Aurora",
      "tipoDocumentoProveedor": "CCF", "numeroDocumentoProveedor": "DTE-03-M001P001-000000000002291",
      "productos": 3, "unidades": 30, "gastos": 0, "primerGasto": null, "total": 248.83, "estado": "REGISTRADA" }
  ],
  "totalElementos": 24,
  "conteos": { "todas": 24, "este-mes": 1 },
  "mes": { "cantidad": 1, "total": 256.48 }
}
```

- `conteos` respeta `buscar` e `idProveedor`. `mes`: las compras del mes actual, sin filtros (sin anuladas); **una nota de crédito resta** del total.
- `productos` y `unidades` cuentan solo las líneas de producto; `gastos` las líneas sin producto y `primerGasto` es la descripción de la primera (la lista la muestra cuando no hay productos).

**Buscar por código de generación** (2 dic, para "Cargar JSON": que una NC o ND del proveedor encuentre su CCF por `documentoRelacionado[].numeroDocumento`):

- `GET /api/compras?codigoGeneracion=0A1B2C3D-0000-4000-8000-000000000157`: la compra **no anulada** con ese `codigo_generacion_proveedor`. El código se compara sin importar mayúsculas.
- Misma respuesta que la lista, con `contenido` de 0 o 1 compra y `totalElementos` 0 o 1. Con `codigoGeneracion` se ignoran `buscar`, `filtro`, `idProveedor`, `pagina` y `tamano`. `conteos` y `mes` salen igual que sin filtros.
- No encontrar nada no es error: 200 con `contenido` vacío. El frontend revisa que sea un `CCF` del mismo proveedor antes de ligarlo (el `POST` lo vuelve a revisar: `campos.idCompraRelacionada`).
- 400 `campos.codigoGeneracion` si no es un UUID ("El código de generación tiene 36 caracteres: 8-4-4-4-12.").
- Mismos roles que la lista.

### `GET /api/compras/{id}`

```json
{
  "idCompra": 157, "numeroCompra": "C-0157", "idProveedor": 1, "nombreProveedor": "Distribuidora Aurora",
  "fechaCompra": "2026-10-21", "tipoDocumentoProveedor": "CCF", "numeroDocumentoProveedor": "DTE-03-M001P001-000000000002291",
  "claseDocumento": 4, "codigoGeneracionProveedor": "0A1B2C3D-0000-4000-8000-000000000157",
  "idCompraRelacionada": null, "numeroCompraRelacionada": null, "periodoIva": "2026-10-01",
  "subtotalSinIva": 220.20, "comprasExentas": 0, "iva": 28.63, "ivaPercibido": 0, "total": 248.83,
  "tipoOperacionRenta": 1, "clasificacionRenta": 1, "sectorRenta": 4, "tipoCostoGasto": 5,
  "fechaVencimientoPago": "2026-11-20", "estado": "REGISTRADA",
  "nombreUsuario": "Ligia Manzano", "creadoEn": "2026-10-21T10:42:00-06:00",
  "detalle": [
    { "idProducto": 1, "nombreProducto": "Shampoo hidratante 400 ml", "cantidad": 12, "costoUnitario": 6.80, "subtotal": 81.60, "cantidadDisponible": 1 },
    { "idDetalleCompra": 512, "idProducto": null, "descripcion": "Bolsas para clientas", "cantidad": 1, "costoUnitario": 12.00, "subtotal": 12.00, "codigoCuenta": "51010201" }
  ],
  "codigoCuentaExentas": null
}
```

- `cantidadDisponible`: lo que queda del lote que creó esa línea ("quedan 1 de 12"). Una línea de gasto trae `descripcion` y no tiene lote.
- Desde la migración 1.10, cada línea de gasto trae `idDetalleCompra` y `codigoCuenta` (null si recepción la registró sin cuenta), y la compra trae `codigoCuentaExentas`.
- `numeroCompraRelacionada`: en una NC o ND, el número de la compra que corrige (el panel lo muestra como enlace).

### `POST /api/compras`

```json
{
  "idProveedor": 1, "fechaCompra": "2026-12-12", "tipoDocumentoProveedor": "CCF", "numeroDocumentoProveedor": "DTE-03-M001P001-000000000003105",
  "claseDocumento": 4, "codigoGeneracionProveedor": "5E1C9B2A-7D4F-4A3B-9C2E-1F0A6B8D3E21", "idCompraRelacionada": null,
  "periodoIva": "2026-12-01", "comprasExentas": 0, "percepcion": false,
  "tipoOperacionRenta": 1, "clasificacionRenta": 1, "sectorRenta": 4, "tipoCostoGasto": 5,
  "detalle": [
    { "idProducto": 1, "cantidad": 12, "costoUnitario": 7.00 },
    { "descripcion": "Bolsas para clientas", "codigoCuenta": "51010201", "cantidad": 1, "costoUnitario": 12.00 }
  ],
  "codigoCuentaExentas": null
}
```

| Campo | Columna | Regla |
|---|---|---|
| `idProveedor` | `id_proveedor` | obligatorio, activo |
| `fechaCompra` | `fecha_compra` | obligatoria, no en el futuro. Es la fecha del documento del proveedor |
| `tipoDocumentoProveedor` | `tipo_documento_proveedor` | `CCF` · `FACTURA` · `NC` · `ND` · `OTRO` |
| `numeroDocumentoProveedor` | `numero_documento_proveedor` | número de control del DTE (o número impreso); obligatorio salvo en `OTRO`; hasta 40. **En `CCF`, `NC` y `ND` electrónicos** (2 dic): `^DTE-(03\|05\|06)-[A-Z0-9]{8}-[0-9]{15}$` (31 caracteres) con el tipo que corresponde (CCF → `03`, NC → `05`, ND → `06`); si no, 400 `campos.numeroDocumentoProveedor`. Se guarda en mayúsculas |
| `claseDocumento` | `clase_documento` | `4` DTE (normal) · `1` impreso |
| `codigoGeneracionProveedor` | `codigo_generacion_proveedor` | UUID de 36 caracteres; **obligatorio en `CCF`, `NC` y `ND` electrónicos** (lo pide el anexo de compras). Único entre las compras no anuladas |
| `idCompraRelacionada` | `id_compra_relacionada` | obligatorio en `NC` y `ND` (el CCF que corrigen); nulo en los demás |
| `periodoIva` | `periodo_iva` | primer día del mes en que se declara el crédito fiscal: el de `fechaCompra` o hasta 3 meses después (art. 63 Ley de IVA). Sin IVA aparte, el mes de `fechaCompra` |
| `comprasExentas` | `compras_exentas` | exento o no sujeto, ≥ 0, 2 decimales; normalmente 0 |
| `percepcion` | → `iva_percibido` | `true` si el proveedor (gran contribuyente) cobró la percepción de 1 % |
| `tipoOperacionRenta` · `clasificacionRenta` · `sectorRenta` · `tipoCostoGasto` | columnas `*_renta` y `tipo_costo_gasto` | códigos del anexo (MODELO_DATOS.md → "Códigos de renta"). La pantalla propone: productos = `1/1/4/5`; gastos = `1/2/4/2`; una nota, los de la compra que corrige. **La API guarda los que manda la pantalla** (no los copia de `tb_parametros`) |
| `detalle` | | al menos 1 línea. Producto: `idProducto` activo, no se repite. Gasto: `descripcion` (hasta 200) sin `idProducto`. **`ND`: solo líneas sin producto.** **`NC`: puede llevar líneas con producto = unidades devueltas** (ver "Nota de crédito con devolución"); una `NC` sin líneas de producto es una rebaja de precio y no mueve unidades |
| `cantidad` | | entero de 1 a 9999 (un gasto lleva 1). En una línea de producto de una `NC`, además `≤` lo que trajo la compra relacionada y `≤` lo que queda de su lote |
| `costoUnitario` | | sin IVA, ≥ 0, hasta 4 decimales (en una `FACTURA` u `OTRO`, el costo que se pagó) |
| `detalle[].codigoCuenta` | `tb_detalle_compras.codigo_cuenta` | migración 1.10. **Obligatorio en cada línea sin producto** (400 con `campos.detalle`): la cuenta contable del gasto, que elige quien registra. Cualquier cuenta activa que acepte movimiento (casi siempre 5xxx; un mueble va al activo). En una línea de producto va nulo: se usa `cta_compras_productos` |
| `codigoCuentaExentas` | `codigo_cuenta_exentas` | migración 1.10. Obligatorio si `comprasExentas > 0`; si no, `null` |

`codigoCuenta` es obligatorio siempre: los que registran (administradora y contador) ven el catálogo. Ya no hay excepción para recepción, que no registra compras (29 nov). Las compras de antes de la migración 1.10 no tienen cuenta: se completan con `PATCH /cuentas`, y `fn_contabilizar` avisa cuál falta.

### `PATCH /api/compras/{id}/cuentas`
La contadora completa o cambia la cuenta contable de los gastos de una compra ya registrada. **Es lo único de una compra que se edita.**
```json
{ "detalle": [ { "idDetalleCompra": 512, "codigoCuenta": "51010201" } ], "codigoCuentaExentas": null }
```
- Actualiza `tb_detalle_compras.codigo_cuenta` de esas líneas (deben ser líneas sin producto de esa compra) y `tb_compras.codigo_cuenta_exentas`. Después de guardar, cada línea de gasto debe tener cuenta, y la de exentas si `comprasExentas > 0` (400 con `campos` si no). Cada cuenta, activa y con movimiento.
- 409 `REGLA_DE_LA_BASE` si la compra está anulada o **ya contabilizada** (`fn_contabilizado('COMPRA', id)`): primero se borra el borrador o se anula la partida.
- 200 con el mismo objeto de `GET /api/compras/{id}`. Bitácora: módulo `COMPRAS`, acción `EDITAR` (las cuentas antes y después). Roles: **Administrador, Contador y Auditor** (el auditor lleva casi toda la contabilidad del salón; 29 nov).

**No hay endpoint para anular una compra** (decisión del 29 nov): `anulada_en` queda nulo.

### `GET /api/proveedores/{id}/ultima-cuenta`
La cuenta para proponer en las líneas de gasto: la última `tb_detalle_compras.codigo_cuenta` no nula de ese proveedor, por `fecha_compra` desc. → `{ "codigoCuenta": "51010302" }` o `{ "codigoCuenta": null }`. Roles: **administradora y contador** (los que registran compras).

Lo calcula la API (igual que `totalesCompra` en `js/utils/calculos.js`):

- `subtotal` de cada línea = `cantidad × costoUnitario` a 2 decimales; `subtotalSinIva` (compras gravadas) = suma de las líneas.
- `iva` = `subtotalSinIva × IVA_PCT` a 2 decimales, **solo con `CCF`, `NC` y `ND`** (crédito fiscal); con `FACTURA` u `OTRO` es 0.
- `ivaPercibido` = `subtotalSinIva × 1 %` si `percepcion`, solo con IVA aparte.
- `total` = `subtotalSinIva + comprasExentas + iva + ivaPercibido` (un check de la base lo exige). `fechaVencimientoPago` = `fechaCompra + diasCredito` del proveedor (`null` si es de contado). `numeroCompra` = el siguiente (`C-0163`).
- Cada línea **de producto** → un `tb_lotes` con `fecha_ingreso = now()` (se vende después de los lotes que ya hay) y su `tb_movimientos_inventario` `ENTRADA_COMPRA`. Las de gasto no tocan el inventario. Todo en una transacción, con la bitácora.

Respuestas:

- 201 con el mismo objeto de `GET /api/compras/{id}`.
- 400 con `campos` (`idProveedor`, `fechaCompra`, `numeroDocumentoProveedor`, `codigoGeneracionProveedor`, `idCompraRelacionada`, `periodoIva`, `comprasExentas`, `detalle`). Un error de una línea: `campos.detalle` con el texto ("La línea 2: la cantidad tiene que ser mayor que 0.").
- 409 `STOCK_INSUFICIENTE` si una `NC` devuelve más unidades de las que le quedan al lote de la compra relacionada (ya se vendieron): `mensaje` con el texto de la base ("De Shampoo hidratante 400 ml solo quedan 1 unidades del lote de esa compra: no se pueden devolver 3", migración 1.9). Nada se guarda.
- 409 `COMPRA_DUPLICADA` si ya hay una compra no anulada con ese `numeroDocumentoProveedor` del mismo proveedor o con ese `codigoGeneracionProveedor`: `campos.numeroDocumentoProveedor`, e `idCompraExistente`.

### Nota de crédito con devolución (migración 1.5)

En una `NC` las líneas **con producto** son las unidades que se devuelven al proveedor; las líneas **sin producto** son rebajas de precio y no mueven unidades. Una `ND` solo lleva líneas sin producto.

- `idProducto` tiene que ser uno de los productos de la compra relacionada (`idCompraRelacionada`) y `cantidad` no puede pasar de lo que esa compra trajo. Si no, **400** con `campos.detalle`.
- Si `cantidad` pasa de lo que queda del lote (`cantidadDisponible`: el resto ya se vendió), **409 `STOCK_INSUFICIENTE`**. Lo decide la función de la base, en la misma transacción.
- No crean lote. La API guarda la `NC` y sus líneas y, **en la misma transacción**, llama `fn_registrar_devolucion_proveedor(idCompra, idUsuario)`: cada línea con producto saca sus unidades del lote que creó la compra relacionada, **al costo de ese lote**, y deja un movimiento `DEVOLUCION_PROVEEDOR` (negativo, con `id_detalle_compra` de la línea de la `NC`) en el kardex. Desde la migración 1.9 ese movimiento va a las 12:00 del día de la `NC` o, si eso queda antes, un segundo después de la entrada del lote: el registro de control nunca muestra la devolución antes de su compra.
- Si el lote ya no tiene las unidades (se vendieron), la función se detiene, la transacción se revierte y la API responde 409 `STOCK_INSUFICIENTE`.
- La `NC` sigue restando del total del mes y del libro de compras; el kardex trae la `NC` como documento (ver "Registro de control de inventarios").

## Libros de IVA (vistas `v_anexo_*`, migración 1.3)

Solo lectura, para administradora, contador y auditor (403 a recepción). Fuente: *Manual de usuario para carga de archivo de los anexos de la declaración del IVA* (Hacienda). Las reglas están en `modelo/MODELO_DATOS.md` → "Libros de IVA y anexos del F-07".

### `GET /api/libros-iva?periodo=2026-11`

Cada lista son las filas de su vista, con las columnas en camelCase y en el orden de `correlativo`:

| Lista | Vista | Filtro |
|---|---|---|
| `ventasContribuyentes` | `v_anexo_ventas_contribuyentes` | `periodo = '2026-11-01'` |
| `consumidorFinal` | `v_anexo_ventas_consumidor_final` | igual |
| `compras` | `v_anexo_compras` | igual (`periodo` es `periodo_iva`) |
| `anulados` | `v_anexo_anulados` | igual (mes de la invalidación) |
| `anticipos` (migración 1.14) | `v_anexo_anticipo_iva` | igual (`periodo` es `periodo_iva`) |

```json
{
  "periodo": "2026-11",
  "emisor": { "nombre": "Ligia Manzano", "nit": "00000000000017", "nrc": "0000017" },
  "ventasContribuyentes": [
    { "correlativo": 1, "idDte": 529, "fecha": "2026-11-05", "claseDocumento": 4, "tipoDocumento": "03",
      "numeroResolucion": "DTE03M001P001000000000000529", "serie": "<sello de 40>", "numeroDocumento": "A1B2C3D4…",
      "nitNrc": "00000000000081", "nrc": "0000081", "dui": "", "nombre": "Eventos Lumière, S.A. de C.V.",
      "ventasExentas": 0, "ventasNoSujetas": 0, "ventasGravadas": 200.00, "debitoFiscal": 26.00, "totalVentas": 226.00,
      "tipoOperacionRenta": 1, "tipoIngresoRenta": 2, "ivaRetenido": 0, "ivaPercibido": 0, "signo": 1,
      "lineaCsv": "05/11/2026;4;03;DTE03M001P001000000000000529;…;1;2;1" }
  ],
  "consumidorFinal": [
    { "correlativo": 1, "fecha": "2026-11-02", "establecimiento": "M001P001", "esAnulacion": false, "documentos": 5,
      "delDocumento": "…", "alDocumento": "…", "numeroControlDel": "DTE-01-M001P001-000000000000501", "numeroControlAl": "DTE-01-M001P001-000000000000505",
      "ventasExentas": 0, "ventasNoSujetas": 0, "ventasGravadas": 167.00, "ivaIncluido": 19.22, "totalVentas": 167.00,
      "tipoOperacionRenta": 1, "tipoIngresoRenta": 2, "lineaCsv": "…" },
    { "correlativo": 2, "fecha": "2026-11-02", "establecimiento": "M001P001", "esAnulacion": true, "documentos": 1,
      "delDocumento": "…", "alDocumento": "…", "numeroControlDel": "DTE-01-M001P001-000000000000511", "numeroControlAl": "DTE-01-M001P001-000000000000511",
      "fechaDocumento": "2026-10-31", "ventasExentas": 0, "ventasNoSujetas": 0, "ventasGravadas": -3.39, "ivaIncluido": -0.39, "totalVentas": -3.39,
      "tipoOperacionRenta": 1, "tipoIngresoRenta": 2, "lineaCsv": null } ],
  "compras": [ { "correlativo": 1, "idCompra": 158, "fecha": "2026-11-05", "tipoDocumento": "03", "numeroDocumento": "…", "nitNrc": "…", "nrc": "…", "dui": "",
      "nombre": "…", "comprasExentas": 0, "comprasGravadas": 85.40, "creditoFiscal": 11.10, "totalCompras": 85.40, "ivaPercibido": 0,
      "totalDocumento": 96.50, "tipoOperacionRenta": 1, "clasificacionRenta": 2, "sectorRenta": 4, "tipoCostoGasto": 2, "signo": 1, "lineaCsv": "…" } ],
  "anulados": [ { "correlativo": 1, "idDte": 511, "fecha": "2026-11-02", "fechaDocumento": "2026-10-31", "numeroResolucion": "DTE-01-M001P001-000000000000511",
      "tipoDocumento": "01", "serie": "…", "codigoGeneracion": "A1B2C3D4-0000-4000-8000-0000000001FF", "lineaCsv": "…" } ],
  "anticipos": [ { "correlativo": 1, "idLiquidacion": 1, "fecha": "2026-11-03", "nit": "06140000000108", "dui": "", "nrc": "0000108", "nombre": "Banco de Ejemplo, S.A.",
      "numeroLiquidacion": "LIQ-2026-000118", "serie": "<sello de 40, o vacío>", "numeroDocumento": "A1B2C3D4…", "montoSujeto": 745.58, "anticipoIva": 14.91,
      "lineaCsv": "06140000000108;03/11/2026;<sello>;A1B2C3D4…;745.58;14.91;;6" } ],
  "pendientes": { "sinSello": 1 }
}
```

- **`lineaCsv` la arma la base** (funciones `fn_anexo_*`): la API la pasa tal cual. La pantalla une las líneas con `\r\n` y descarga el archivo para "Subir detalle de ventas y compras" del F-07.
- **El archivo se descarga en Windows-1252** (15 dic), como los que el auditor ya sube a Hacienda: la ñ y las tildes son un solo byte. Lo convierte el frontend; la API sigue mandando JSON en UTF-8.
- **`anticipos` (15 dic, migración 1.14):** el anexo 6 del F-07, anticipo a cuenta del 2 % que retienen los bancos en el DTE 09 (casilla 161). Una fila por liquidación con anticipo. Mientras la API no mande la lista, la pantalla no muestra esa pestaña.
- **Filas que solo van en el libro legal:** las arma el frontend con estas mismas listas (`js/utils/librosIva.js`); la API no manda nada más. En ventas a contribuyentes, los CCF y NC de `anulados` emitidos en el mismo mes salen como «ANULADO» en 0, y el total de cada fila lleva restado `ivaRetenido` (auditor, 15 dic): `totalVentas` de la API y el del anexo siguen sin restarlo. En compras, cada fila de `anticipos` sale como DTE 09 con todo en 0 y el 2 % en «Anticipo a cuenta», que no suma al total. «IVA retenido» va siempre en 0 (el salón no les retiene a sus proveedores). Ninguna va en los archivos de Hacienda.
- `pendientes.sinSello`: DTE de producción del mes en contingencia (`estado = 'CONTINGENCIA'`). **Sí van en el libro** aunque no tengan sello (art. 141 del Código Tributario); la columna `serie` queda vacía y la pantalla avisa que hay que transmitirlos a Hacienda antes de declarar.
- Filas con `esAnulacion: true` (consumidor final, art. 87 del Reglamento): factura invalidada en un mes posterior al de su emisión; se resta en el mes de la invalidación (`fecha`), con montos en negativo, `fechaDocumento` = su emisión y `lineaCsv: null`. La pantalla las omite del CSV (el anexo no admite negativos) y las muestra en la lista y el Excel.
- `nrc` (solo dígitos) es para el libro en Excel; el anexo usa `nitNrc`. Las filas de consumidor final se agrupan por `fecha` + `establecimiento` (`numeroControl.slice(7, 15)`) + renta; `numeroControlDel`/`numeroControlAl` son el primero y el último número de control.
- `emisor` (`tb_emisores`: nombre, NIT y NRC, solo dígitos) va en el encabezado de cada hoja del libro impreso (`libro-iva-imprimir.html`, art. 82 del Reglamento).
- `periodo` inválido o en el futuro → 400 `campos.periodo`.

## Registro de control de inventarios (vista `v_registro_inventario`, modelo v1.4)

Registro de control de inventarios del art. 142-A del Código Tributario (contenido del art. 81 del Reglamento): por producto, cada movimiento del kardex con unidades y costos PEPS. Solo lectura. Roles `ADMINISTRADOR`, `CONTADOR` y `AUDITOR` (los demás reciben 403).

### `GET /api/inventario/registro?periodo=2026-11[&idProducto=3]`

Los datos salen de la vista SQL `v_registro_inventario` (modelo v1.4): una fila por lote tocado, igual que `tb_movimientos_inventario`. Si no se manda `idProducto` vienen todos los productos con movimientos en el mes o con saldo inicial distinto de 0, por nombre.

```json
{
  "emisor": { "nombre": "Ligia Manzano", "nit": "00000000000017", "nrc": "0000017" },
  "periodo": "2026-11",
  "productos": [
    { "idProducto": 1, "codigo": "7410000000123", "nombreProducto": "Shampoo hidratante 400 ml", "marca": "Aurora Pro", "unidadMedida": "Unidad",
      "saldoInicial": { "unidades": 12, "valor": 78.00 },
      "movimientos": [
        { "idMovimiento": 1001, "correlativo": 1, "fecha": "2026-11-05", "tipo": "ENTRADA_COMPRA", "descripcionOperacion": "Compra a proveedor",
          "tipoDocumento": "CCF", "numeroDocumento": "DTE-03-M001P001-000000000000157", "proveedor": "Aurora Distribuciones, S.A. de C.V.",
          "nacionalidadProveedor": "El Salvador", "referenciaCosto": "Libro de compras 11/2026, compra C-0157", "idLote": 2, "costoUnitario": 6.80,
          "entradaUnidades": 12, "salidaUnidades": 0, "entradaValor": 81.60, "salidaValor": 0, "saldoUnidades": 24, "saldoValor": 159.60 },
        { "idMovimiento": 1002, "correlativo": 2, "fecha": "2026-11-09", "tipo": "SALIDA_VENTA", "descripcionOperacion": "Venta a cliente",
          "tipoDocumento": "FACTURA", "numeroDocumento": "DTE-01-M001P001-000000000000412", "proveedor": null, "nacionalidadProveedor": null,
          "referenciaCosto": "Lote 1 (compra C-0142)", "idLote": 1, "costoUnitario": 6.50,
          "entradaUnidades": 0, "salidaUnidades": 1, "entradaValor": 0, "salidaValor": 6.50, "saldoUnidades": 23, "saldoValor": 153.10 }
      ] }
  ]
}
```

- `saldoInicial` = el saldo (`saldoUnidades`, `saldoValor`) de la última fila del producto **antes** del mes; `0` y `0` si no hay ninguna.
- `movimientos`: solo las filas del mes, por fecha y luego por `idMovimiento`. `correlativo` es por producto y vuelve a 1 cada año (no cada mes). Cada salida trae una fila por lote que toca (PEPS), con el `costoUnitario` de ese lote.
- Entradas: `proveedor`, `nacionalidadProveedor` (de `tb_proveedores.nacionalidad`), `tipoDocumento` y `numeroDocumento` son los de la compra; en ventas, el documento es el DTE y no hay proveedor; en ajustes son `null`, salvo la devolución al proveedor, que trae la nota de crédito del proveedor. `descripcionOperacion` lleva el motivo del ajuste después de dos puntos (`Ajuste: producto dañado`, `Ajuste por inventario físico: …`). `referenciaCosto`: en compras, el libro de compras del mes en que se declaró (`Libro de compras MM/AAAA, compra C-0157`); en las demás filas, el lote PEPS y su compra (`Lote 1 (compra C-0142)`, o solo `Lote 7` si nació de un ajuste).
- `tipo`: los del kardex (`ENTRADA_COMPRA` · `ENTRADA_AJUSTE` · `SALIDA_VENTA` · `SALIDA_AJUSTE` · `USO_SALON` · `DEVOLUCION_ANULACION` · `DEVOLUCION_NC` · `DEVOLUCION_FACTURA` · `DEVOLUCION_PROVEEDOR`). `DEVOLUCION_PROVEEDOR` ("Devolución a proveedor", migración 1.5) es una salida al costo del lote de la compra que corrige la nota: trae como documento la `NC` del proveedor (`tipoDocumento` `NC`, su `numeroDocumento` y `proveedor`). `tipoDocumento`: `CCF`, `FACTURA`, `NC`, `ND` u `OTRO`. Las unidades y los valores van siempre como número (0 donde no aplica); valores en dólares con 2 decimales. Los saldos son acumulados: la última fila coincide con la suma de `cantidadDisponible` de los lotes (y su valor al costo) al cierre del mes.
- `emisor` (`tb_emisores`, NIT y NRC solo dígitos) va en el encabezado de cada folio impreso (`registro-inventario-imprimir.html`).
- `periodo` inválido o en el futuro → 400 `campos.periodo`. `idProducto` que no existe → 404.

## Inventario físico (`tb_inventarios_fisicos`, `tb_inventario_fisico_conteo`, vistas `v_acta_inventario_fisico` y `v_existencia_al_corte`, modelo v1.5)

Conteo físico del inventario al inicio del negocio y al cierre de cada ejercicio (31 de diciembre) con su acta firmada (art. 142 del Código Tributario); el comparativo contra el registro de control es el del art. 81 del Reglamento. Roles (25 dic, respuesta del salón): **los cuatro** consultan, crean, guardan el conteo y cierran (`RECEPCIONISTA` recibía 403 hasta el 25 dic).

### `GET /api/inventario-fisico`

```json
[ { "idInventarioFisico": 1, "fechaCorte": "2025-12-31", "estado": "CERRADO", "productosContados": 14, "creadoEn": "2025-12-31T18:05:00-06:00", "cerradoEn": "2025-12-31T20:40:00-06:00" } ]
```

Por `fechaCorte`, del más nuevo al más viejo. `estado`: `BORRADOR` o `CERRADO`. `cerradoEn` es `null` mientras sea borrador. `productosContados` = productos con `cantidadContada` guardada.

### `POST /api/inventario-fisico`

Body `{ "fechaCorte": "2026-12-31" }`. 201 con el conteo nuevo (`BORRADOR`, forma del `GET /{id}`).

- 409 si ya existe un conteo con esa `fechaCorte` (es `unique`).
- 400 `campos.fechaCorte` si la fecha es futura o inválida, o si ya hay otro conteo en `BORRADOR` (se cierra o se deja uno solo abierto).

### `GET /api/inventario-fisico/{id}`

```json
{
  "idInventarioFisico": 1, "fechaCorte": "2025-12-31", "estado": "CERRADO", "cerradoEn": "2025-12-31T20:30:00-06:00", "observaciones": "Conteo con la contadora; sin faltantes graves.",
  "emisor": { "nombre": "Ligia Manzano", "nit": "00000000000017", "nrc": "0000017" },
  "conteo": [
    { "idProducto": 1, "codigo": "7410000000123", "nombreProducto": "Shampoo hidratante 400 ml", "marca": "Aurora Pro", "categoria": "Cabello", "unidadMedida": "Unidad",
      "existenciaSistema": 2, "valorSistema": 13.60, "cantidadContada": 3, "nota": "Un frasco estaba en bodega" }
  ],
  "acta": [
    { "categoria": "Cabello", "codigo": "7410000000123", "nombreProducto": "Shampoo hidratante 400 ml", "nombreMarca": "Aurora Pro", "unidadMedida": "Unidad",
      "idLote": 2, "cantidad": 3, "costoUnitario": 6.80, "valor": 20.40, "referenciaCosto": "Libro de compras 12/2026, compra C-0157" }
  ],
  "ajustes": [ { "idProducto": 1, "cantidad": 1, "valor": 6.80 } ]
}
```

- `conteo`: un elemento por producto activo, por categoría y nombre. `existenciaSistema` y `valorSistema` (valor al costo de esa existencia, sin IVA) son la **existencia al final del día de `fechaCorte`** (`v_existencia_al_corte`, calculada desde el kardex sin contar los ajustes del propio conteo), **no la de hoy**, tanto en `BORRADOR` como `CERRADO`; al cerrar quedan **congelados** (`tb_inventario_fisico_conteo.existencia_sistema`) y un conteo `CERRADO` no vuelve a cambiar. `cantidadContada` es `null` si aún no se cuenta; `nota` puede ser `null`.
- `acta` (solo `CERRADO`): filas de `v_acta_inventario_fisico` en camelCase, una por lote vivo al final del día de `fechaCorte`, por categoría y producto. `costoUnitario` sin IVA; `valor` = `cantidad × costoUnitario`; `referenciaCosto`: `Libro de compras 12/2026, compra C-0157` o `Lote 7 (ajuste)`.
- `ajustes` (solo `CERRADO`): por cada producto con diferencia, `cantidad` firmada (`cantidadContada − existenciaSistema`) y `valor` firmado (PEPS: lo que sale se toma de los lotes más viejos; lo que entra, al último costo).
- 404 si no existe.

### `PUT /api/inventario-fisico/{id}/conteo`

Body: `[ { "idProducto": 1, "cantidadContada": 3, "nota": "Un frasco estaba en bodega" } ]` (puede traer solo los productos que cambiaron; `cantidadContada` entero ≥ 0, `nota` opcional hasta 150). Responde 200 con el `GET /{id}`. 409 si el conteo ya está `CERRADO`; 400 `campos` si una cantidad es inválida o un `idProducto` no existe.

### `POST /api/inventario-fisico/{id}/cerrar`

Body `{ "observaciones": "..." }` (opcional). Una sola llamada a `fn_cerrar_inventario_fisico(id, idUsuario, observaciones)`, en **una transacción**: guarda `existencia_sistema`, inserta un ajuste PEPS en el kardex por cada diferencia (fechado `fechaCorte` 23:59:59, hora de El Salvador, con `id_inventario_fisico`) y pasa a `CERRADO` (`cerradoEn`, `id_usuario_cierra`). Responde 200 con el `GET /{id}`.

- 400 `campos.conteo` con la lista de productos activos sin contar (`[{ "idProducto": 4, "nombreProducto": "..." }]`) si falta alguno.
- 409 si ya está `CERRADO`.
- 409 si lo que hay que sacar ya se vendió o ajustó después del corte ("Producto 3: faltan 2 unidades que ya se vendieron o ajustaron después del corte; revise esos movimientos antes de cerrar"). No cambia nada.

**Cerrar después de la fecha de corte está permitido** (p. ej. contar el 31 de diciembre y cerrar en enero, con ventas en medio): la diferencia se calcula contra la existencia del día de corte y los ajustes quedan fechados ese día a las 23:59:59, así que el kardex y el acta cuadran con lo contado. Un faltante sale por PEPS de los lotes que tenían existencia al corte, sin pasar de lo que les queda hoy; un sobrante entra como lote nuevo al costo del último lote anterior al corte (si nunca se compró antes del corte, 409 por falta de costo).

## Contabilidad: parámetros (`tb_cuentas_contables`, `tb_ejercicios`, `tb_periodos_contables`, `tb_tipos_partida`, `tb_config_contable`, migración 1.6)

Todo `/api/contabilidad/*`: **Administrador, Contador y Auditor** leen y escriben (decisión del 1 dic: el auditor externo también es contador y lleva casi toda la contabilidad); los demás roles, 403. El plan de cuentas del salón (718 cuentas) se carga con `modelo/catalogo_cuentas_salon.sql`. Los errores de los triggers y funciones de la base llegan como 400 (con `campos` si se sabe cuál) o 409 (con el mensaje de la función).

### `GET /api/contabilidad/cuentas`
Lista plana ordenada por `codigo` (el árbol lo arma el frontend con `codigoPadre`; la hija va después de su padre).
```json
[{ "codigo": "110101", "nombre": "Caja general", "tipo": "ACTIVO", "naturaleza": "D", "nivel": 2, "codigoPadre": "1101", "aceptaMovimiento": true, "activa": true }]
```
`tipo`: `ACTIVO`, `PASIVO`, `CAPITAL`, `INGRESO`, `COSTO_GASTO`, `LIQUIDADORA`, `ORDEN_DEUDORA`, `ORDEN_ACREEDORA`. `naturaleza`: `D` o `A`.

### `POST /api/contabilidad/cuentas`
Body: `{ codigo, nombre, tipo, naturaleza, nivel, codigoPadre, aceptaMovimiento }` (`codigoPadre` null para nivel 0). Responde 201 con la cuenta (`activa: true`). 400 con `campos` si: el código no son 1 a 12 dígitos o ya existe; la hija no empieza con el código del padre o no es más larga; el padre acepta movimiento (`La cuenta X acepta movimiento: no puede tener subcuentas`); nivel fuera de 0 a 9, o no **mayor que el del padre** (nivel 0 solo sin padre). No se exige padre + 1: en el catálogo del salón, 1101030101, 1101030102 y 1101030103 son de nivel 6 y su padre 11010301 es de nivel 4. El frontend sugiere tipo, naturaleza y nivel (padre + 1) desde el padre.

### `PUT /api/contabilidad/cuentas/{codigo}`
Body: `{ nombre, aceptaMovimiento, activa }`. **El código, el padre, el tipo y la naturaleza no cambian** (`El código de una cuenta no se cambia`). 400 si una cuenta con subcuentas pasa a aceptar movimiento (`La cuenta X tiene subcuentas: no puede aceptar movimiento`) o si el nombre va vacío. Responde la cuenta.

### `DELETE /api/contabilidad/cuentas/{codigo}`
Solo si no tiene subcuentas ni líneas de partida; si no, 409 ("tiene subcuentas / partidas: desactívela"). Lo normal es desactivar con el PUT; la pantalla de esta fase no borra.

### `GET /api/contabilidad/ejercicios`
```json
[{ "anio": 2026, "fechaInicio": "2026-01-01", "fechaFin": "2026-12-31", "estado": "ABIERTO",
   "periodos": [{ "mes": 1, "estado": "CERRADO", "cerradoEn": "2026-02-05T09:00:00-06:00" }, { "mes": 11, "estado": "ABIERTO", "cerradoEn": null }] }]
```
Por año, `periodos` trae los 12 meses ordenados.

### `POST /api/contabilidad/ejercicios`
Body: `{ "anio": 2027 }`. Llama a `fn_crear_ejercicio`: crea el ejercicio con sus 12 meses abiertos. 409 si el año ya existe; 400 si no está entre 2000 y 2100. Responde 201 con el ejercicio.

### `POST /api/contabilidad/periodos/{anio}/{mes}/cerrar` y `/reabrir`
Sin body. `cerrar` llama a `fn_cerrar_periodo` (con el usuario del token); `reabrir`, a `fn_reabrir_periodo` y **queda en la bitácora**. Responde el ejercicio actualizado. 409 con el mensaje de la función:
- `Solo se puede cerrar el mes abierto más antiguo (11/2026)`
- `El mes 11/2026 tiene partidas en borrador: aplíquelas o bórrelas antes de cerrarlo`
- `Solo se puede reabrir el último mes cerrado (10/2026)`
- `El ejercicio 2026 está cerrado`

### `GET /api/contabilidad/tipos-partida` · `POST` · `PUT /api/contabilidad/tipos-partida/{codigo}`
`[{ "codigo": "PDA", "nombre": "Partida de diario", "predeterminado": true, "activo": true }]`. `POST` y `PUT` reciben ese mismo objeto (el `codigo` del PUT no cambia). `codigo`: 3 letras mayúsculas. Hay **exactamente un** predeterminado: marcar uno quita la marca al anterior en la misma transacción; quitarle la marca al único predeterminado o desactivarlo es 400. 409 si el código ya existe.

### `GET /api/contabilidad/configuracion` · `PUT /api/contabilidad/configuracion`
Un solo registro (`tb_config_contable`):
```json
{ "ctaUtilidadEjercicio": null, "ctaUtilidadesAnteriores": null, "ctaPerdidaEjercicio": null, "ctaPerdidasAnteriores": null,
  "ctaPerdidasGanancias": null, "ctaReservaLegal": null, "ctaClientes": null, "ctaProveedores": null,
  "tipoPartidaVentas": "ING", "tipoPartidaCompras": "COM", "modoVentas": "DETALLE", "modoCompras": "DETALLE" }
```
Las cuentas arrancan en `null` hasta que la contadora las confirme. En el PUT, cada cuenta debe existir y aceptar movimiento; los tipos de partida deben estar activos; `modo*` es `DETALLE` o `RESUMEN` (400 con `campos` si no).

**Campos de la fase 3 (migración 1.10)**, en el mismo objeto: `fechaInicio` (fecha, no se contabiliza nada anterior), `ctaCaja`, `ctaIngresoVentas`, `ctaComprasProductos`, `ctaIvaDebitoCcf`, `ctaIvaDebitoCf`, `ctaIvaCredito`, `ctaIvaPercibido`, `ctaIvaRetenido`, `ctaAnticipoIva`, `ctaRemanenteIva`, `ctaIvaPorPagar`, `ctaPagoCuenta`, `ctaPagoCuentaPorPagar`, `ctaSueldos`, `ctaComisiones`, `ctaIsssLaboral`, `ctaAfpLaboral`, `ctaRentaRetenida`, `ctaOtrosDescuentos`, `ctaSalariosPorPagar`, `ctaCapitalSocial` y `ctaGastoIsr`. Las columnas son las mismas en snake_case (`cta_caja`…). **`ctaCapitalSocial` y `ctaGastoIsr` aceptan agrupadoras** (3101 y 53); las demás, solo cuentas con movimiento. `config_contable_salon.sql` ya llenó las que confirmó el auditor.

### Contabilidad: cierre del ejercicio (migración 1.8)
Roles: **Administrador, Contador y Auditor** (1 dic); los demás, 403. Orden: 1) la contadora aplica sus ajustes de diciembre (depreciación, provisiones, impuesto sobre la renta; el sistema no los calcula). **La reserva legal sí** (migración 1.10): `partida-cierre` agrega el 7 % de la utilidad antes del ISR, hasta la quinta parte del capital social, si están configuradas `ctaReservaLegal` y `ctaCapitalSocial`; 2) `partida-cierre`; 3) se cierran los 12 meses; 4) `cerrar`. Fuentes: Código de Comercio arts. 435-446, 123 y 295.

#### `POST /api/contabilidad/ejercicios/{anio}/partida-cierre`
Sin body. Llama a `fn_generar_partida_cierre(anio, usuario)`: crea en **BORRADOR**, al 31 de diciembre, tipo `PDA`, origen `CIERRE`, la partida que deja en cero cada cuenta de resultado (ingresos, costos y gastos) contra Pérdidas y Ganancias y lleva el resultado a la utilidad (haber) o pérdida (debe) del ejercicio. Responde 201 con la partida (formato de `GET /partidas/{id}`); la contadora la revisa y la aplica con `POST /partidas/{id}/aplicar`. 409 con el mensaje de la función:
- `Configure en Contabilidad > Parámetros las cuentas de Pérdidas y Ganancias, utilidad del ejercicio y pérdida del ejercicio`
- `El ejercicio 2026 ya tiene su partida de cierre (bórrela si está en borrador, o anúlela)`
- `El ejercicio 2026 tiene partidas en borrador: aplíquelas o bórrelas antes del cierre`
- `El ejercicio 2026 no tiene saldos en cuentas de resultado`

#### `POST /api/contabilidad/ejercicios/{anio}/cerrar`
Sin body. Llama a `fn_cerrar_ejercicio(anio, usuario)`: marca el ejercicio `CERRADO` (ya no se reabre ningún mes) y, si enero del año siguiente existe y está abierto y la cuenta de utilidades (o pérdidas) anteriores está configurada, deja en BORRADOR (origen `APERTURA`, 1 de enero) el traslado de la utilidad del ejercicio a utilidades anteriores (o de pérdidas anteriores contra pérdida del ejercicio). Responde `{ "idPartidaTraslado": 123 }`, o `null` en ese campo si no se pudo crear. 409 con el mensaje de la función:
- `El ejercicio 2026 no existe o ya está cerrado`
- `Cierre primero los 12 meses del ejercicio 2026`
- `Falta aplicar la partida de cierre del ejercicio 2026`
- `Quedan cuentas de resultado con saldo en el ejercicio 2026: revise la partida de cierre`

## Contabilidad: partidas (`tb_partidas`, `tb_partida_detalle`, vista `v_libro_diario`, migración 1.6)

Mismos roles que "Contabilidad: parámetros": **Administrador, Contador y Auditor** leen y escriben; los demás, 403. **Todo cambio va en una sola transacción** (encabezado + líneas) y la API **nunca hace UPDATE ni DELETE sobre una partida APLICADA**: la base lo impide con `fn_partida_valida` y `fn_partida_detalle_valida` (art. 139 del Código Tributario); se corrige anulándola con su inversa. Los errores de esos triggers y de las funciones llegan como 409 con el mensaje (o 400 con `campos` si es de un campo). Los montos van en dólares con 2 decimales.

Reglas de la base que el frontend repite para avisar antes: el mes de la `fecha` debe estar ABIERTO (`El mes 10/2026 está cerrado o no existe`); las líneas solo usan cuentas activas que aceptan movimiento (`La cuenta 1101 no acepta movimiento o está inactiva`); cada línea lleva el monto en el `debe` o en el `haber`, no en los dos ni en cero; aplicar exige 2 o más líneas y `debe = haber` al centavo (`La partida no cuadra: debe 10.00, haber 9.00 (2 líneas)`). El `numero` (`char(6)`) es **MM + correlativo de 4 dígitos por tipo y mes** (`110001`: la primera de noviembre de ese tipo) y se asigna al aplicar, no al crear: un borrador tiene `numero: null`.

### `GET /api/contabilidad/partidas?anio=2026&mes=&tipo=&estado=&buscar=&pagina=0&tamano=50`
Todos los filtros son opcionales. `estado`: `BORRADOR` o `APLICADA`; `buscar`: parte del `numero` o del `concepto` (sin distinguir mayúsculas ni tildes). Orden: `fecha` descendente, luego `idPartida` descendente. Paginación estándar (`{ contenido, totalElementos }`), sin las líneas:
```json
{ "contenido": [{ "idPartida": 5, "anio": 2026, "mes": 11, "numero": "110002", "fecha": "2026-11-13", "codigoTipo": "PDA", "concepto": "Anulación de la partida PDA 110001: …",
    "estado": "APLICADA", "origen": "ANULACION", "totalDebe": 25.00, "totalHaber": 25.00,
    "idPartidaAnula": 4, "numeroAnula": "110001", "idPartidaAnuladaPor": null, "numeroAnuladaPor": null,
    "creadoPor": "Mario Pérez", "creadoEn": "2026-11-13T18:00:00-06:00", "aplicadaPor": "Mario Pérez", "aplicadaEn": "2026-11-13T18:00:00-06:00" }],
  "totalElementos": 6 }
```
`origen`: `MANUAL` (las de esta pantalla) o `ANULACION`; los demás orígenes de la base (`VENTAS`, `PLANILLA`…) los usarán las partidas automáticas de una fase posterior. `idPartidaAnula`/`numeroAnula`: en una anulación, la partida que revierte. `idPartidaAnuladaPor`/`numeroAnuladaPor`: en la original, su anulación (`a.id_partida` de `v_libro_diario`). La pantalla muestra **Borrador**, **Aplicada**, **Anulada por XXXXXX** (tiene `numeroAnuladaPor`) o **Anulación de XXXXXX** (tiene `numeroAnula`).

### `GET /api/contabilidad/partidas/{id}`
Lo mismo y además `nombreTipo`, `lineas` y `emisor` (para imprimir; los mismos datos del emisor de Configuración). 404 si no existe.
```json
{ "idPartida": 1, "numero": "110001", "fecha": "2026-11-03", "codigoTipo": "ING", "nombreTipo": "Partida de ingresos", "concepto": "Ventas del día 03/11/2026", "estado": "APLICADA",
  "totalDebe": 113.00, "totalHaber": 113.00, "idPartidaAnula": null, "idPartidaAnuladaPor": null,
  "lineas": [{ "linea": 1, "codigoCuenta": "110101", "nombreCuenta": "Caja General", "concepto": null, "debe": 113.00, "haber": 0 },
             { "linea": 2, "codigoCuenta": "61010107", "nombreCuenta": "Servicios de Salón", "concepto": "Servicios de salón sin IVA", "debe": 0, "haber": 100.00 },
             { "linea": 3, "codigoCuenta": "210702", "nombreCuenta": "IVA Por Ventas Facturas Consumidor Final", "concepto": "IVA 13 % de las ventas", "debe": 0, "haber": 13.00 }],
  "emisor": { "nombre": "Ligia Manzano", "nit": "00000000000017", "nrc": "0000017" } }
```
`concepto` de una línea es opcional (`null`); `v_libro_diario` usa entonces el de la partida.

### `POST /api/contabilidad/partidas`
Crea un **borrador** (`estado: BORRADOR`, `origen: MANUAL`, `numero: null`, `id_usuario_crea` del token). Body:
```json
{ "fecha": "2026-11-05", "codigoTipo": "PDA", "concepto": "Provisión de planilla",
  "lineas": [{ "codigoCuenta": "51010101", "concepto": "Sueldos de noviembre", "debe": 800.00, "haber": 0 }, { "codigoCuenta": "210301", "concepto": null, "debe": 0, "haber": 800.00 }] }
```
`anio` y `mes` salen de `fecha`; `linea` se numera desde 1 en el orden recibido. **Se guarda aunque no cuadre, e incluso sin líneas** (solo `aplicar` exige 2 o más y que cuadre). Ojo: un borrador vacío también cuenta como borrador, así que impide cerrar su mes y generar la partida de cierre; la pantalla de Parámetros enlaza a `partidas.html?anio=…&mes=…&estado=BORRADOR` para encontrarlos. Responde 201 con la partida completa. 400 con `campos` (`fecha`, `codigoTipo` —activo—, `concepto` —obligatorio, hasta 300—, `lineas` con `Línea 2: …`); 409 con el mensaje del trigger si el mes está cerrado o una cuenta no acepta movimiento.

### `PUT /api/contabilidad/partidas/{id}`
**Solo BORRADOR**: mismo body que el POST; **reemplaza las líneas** (borra las anteriores e inserta las nuevas, en la misma transacción). Responde la partida. Si está aplicada, 409 `La partida 110001 está aplicada: no se modifica (art. 139 del Código Tributario)`.

### `DELETE /api/contabilidad/partidas/{id}`
**Solo BORRADOR** (las líneas se borran en cascada). 204. Si está aplicada, 409 `La partida 110001 está aplicada: no se borra (art. 139 del Código Tributario). Anúlela con una partida inversa`.

### `POST /api/contabilidad/partidas/{id}/aplicar`
Sin body. Llama a `fn_aplicar_partida(id, idUsuario)`: pasa el borrador a APLICADA, le asigna el número y guarda quién y cuándo. Responde `{ "numero": "110001" }`. 409 con el mensaje: `La partida no cuadra: debe …, haber … (n líneas)`, `El mes 10/2026 está cerrado o no existe`, `La partida 7 no existe o ya está aplicada`.

### `POST /api/contabilidad/partidas/{id}/anular`
Body `{ "motivo": "Registrada por error", "fecha": "2026-11-13" }`. `motivo`: obligatorio, **hasta 250** (con el prefijo de 36 caracteres entra en los 300 del `concepto`). Llama a `fn_anular_partida(id, idUsuario, motivo, fecha)`: crea la partida inversa (mismas cuentas, `debe` y `haber` cambiados, mismo tipo, `origen: ANULACION`, `idPartidaAnula` = la original, `concepto` = `Anulación de la partida PDA 110001: <motivo>`), **ya aplicada** y fechada `fecha`, que debe caer en un mes abierto (puede ser distinto al de la original). La original no cambia. Responde 201 con la partida inversa completa. 409 con el mensaje de la función: `Solo se anulan partidas aplicadas; un borrador se borra`, `La partida 110001 ya es una anulación`, `La partida 110001 ya fue anulada`, `Escriba el motivo de la anulación`, `El mes 10/2026 está cerrado o no existe`. **Una partida se anula una sola vez** y una anulación no se anula (si fue un error, se registra otra partida).

Cerrar un mes (`POST /periodos/{anio}/{mes}/cerrar`) cuenta ahora las partidas en BORRADOR reales del mes: `El mes 11/2026 tiene partidas en borrador: aplíquelas o bórrelas antes de cerrarlo`.

## Contabilidad: reportes (funciones `fn_saldos_cuentas` y `fn_mayor_cuenta`, vista `v_libro_diario`, migración 1.7)

Solo lectura: **Administrador, Contador y Auditor** leen (GET); los demás roles, 403. Todo sale de las partidas **APLICADAS** (las anulaciones cuentan: están aplicadas); un borrador no cuenta. Cada respuesta trae el `emisor` (los mismos datos del emisor de Configuración) para el encabezado de las hojas impresas. Montos en dólares con 2 decimales; las fechas, `AAAA-MM-DD`. Los errores de las funciones llegan como 409 con el mensaje (`La cuenta 999 no existe`, `La fecha final es anterior a la inicial`); un parámetro que falta o no tiene forma, 400.

### `GET /api/contabilidad/reportes/saldos?anio=2026&mes=11&nivel=6`
Llama a `fn_saldos_cuentas(anio, mes, nivel)`. `nivel` va de 0 a 6 (si falta, 6) y deja las cuentas de nivel menor o igual; `mes` de 1 a 12. Una fila por cuenta, ordenada por `codigo`:
```json
{ "emisor": { "nombre": "Ligia Manzano", "nit": "00000000000017", "nrc": "0000017" },
  "filas": [{ "codigo": "110101", "nombre": "Caja General", "tipo": "ACTIVO", "naturaleza": "D", "nivel": 3, "aceptaMovimiento": true,
              "saldoInicial": 1063.00, "debe": 113.00, "haber": 0.00, "saldoFinal": 1176.00 }] }
```
Reglas (están en la función, el frontend no las repite): cada cuenta **suma sus subcuentas** (las de detalle cuyo código empieza con el suyo); el saldo va según la naturaleza (`D`: debe − haber; `A`: haber − debe); `saldoInicial` es lo anterior al mes; activo, pasivo, capital y cuentas de orden acumulan **desde el primer movimiento**; ingresos, costos y gastos y la liquidadora acumulan **solo desde el 1 de enero del año** (vuelven a cero cada ejercicio aunque no se haya hecho la partida de cierre). Un saldo negativo es un saldo contrario a su naturaleza (por ejemplo, una depreciación acumulada de naturaleza deudora).

Con este endpoint el frontend arma, **sin otro endpoint**, el Balance de comprobación (las filas tal cual; cuadra Σ `debe` = Σ `haber` de las cuentas de nivel 0), el **Balance General** (cuentas de activo, pasivo y capital con `saldoFinal`, más la línea "Utilidad (pérdida) del ejercicio" = Σ ingresos − Σ costos y gastos de nivel 0, dentro del capital; cuadra activo = pasivo + capital), el **Estado de Resultados** (ingresos, costos y gastos de enero al mes) y el **Resumen** (con `nivel=0` de cada uno de los últimos 6 meses: ingresos y costos y gastos del mes = `haber − debe` y `debe − haber` de las cuentas de nivel 0, del año = `saldoFinal`).

### `GET /api/contabilidad/reportes/mayor?cuenta=1101&desde=2026-11-01&hasta=2026-11-30`
Llama a `fn_mayor_cuenta(cuenta, desde, hasta)`. Cualquier cuenta del plan: una **agrupadora incluye todas sus subcuentas** (como el "Libro Diario Mayor" de ERP Cloud por cuenta mayor). `cuenta` obligatoria; 409 si no existe o `hasta < desde`.
```json
{ "emisor": { "nombre": "Ligia Manzano", "nit": "00000000000017", "nrc": "0000017" },
  "cuenta": { "codigo": "1101", "nombre": "EFECTIVO Y EQUIVALENTE DE EFECTIVO", "naturaleza": "D", "aceptaMovimiento": false },
  "filas": [{ "fila": 0, "fecha": null, "idPartida": null, "numero": null, "codigoTipo": null, "codigoCuenta": null, "concepto": "Saldo anterior", "debe": null, "haber": null, "saldo": 10215.00 },
            { "fila": 1, "fecha": "2026-11-03", "idPartida": 1, "numero": "110001", "codigoTipo": "ING", "codigoCuenta": "110101", "concepto": "Ventas del día 03/11/2026", "debe": 113.00, "haber": 0.00, "saldo": 10328.00 }] }
```
**La fila 0 es el saldo anterior** (en las cuentas de resultado cuenta solo desde el 1 de enero del año de `desde`); las demás van por fecha, tipo, número y línea con el **saldo corrido** en la naturaleza de la cuenta pedida. `concepto` es el de la línea o, si no tiene, el de la partida. El formato "Por día" lo arma el frontend agrupando por `fecha`.

### `GET /api/contabilidad/reportes/diario?desde=2026-11-01&hasta=2026-11-30&tipo=ING`
Filas de `v_libro_diario` entre las fechas, **agrupadas por partida** y ordenadas por fecha, tipo y número. `desde` y `hasta` obligatorias; `tipo` opcional (código de tipo de partida; vacío = todos).
```json
{ "emisor": { "nombre": "Ligia Manzano", "nit": "00000000000017", "nrc": "0000017" },
  "partidas": [{ "idPartida": 1, "numero": "110001", "fecha": "2026-11-03", "codigoTipo": "ING", "tipo": "Partida de ingresos", "concepto": "Ventas del día 03/11/2026",
                 "lineas": [{ "linea": 1, "codigoCuenta": "110101", "nombreCuenta": "Caja General", "concepto": "Ventas del día 03/11/2026", "debe": 113.00, "haber": 0.00 }],
                 "totalDebe": 113.00, "totalHaber": 113.00 }],
  "totalDebe": 113.00, "totalHaber": 113.00 }
```
`totalDebe` y `totalHaber` de la respuesta son los del rango y deben ser iguales. En la pantalla y en Excel el debe se llama **Cargo** y el haber **Abono**.

El libro legal es uno solo, el **Libro Diario Mayor** (auditor, 15 dic): el frontend lo arma con `/reportes/saldos` (nivel 6) y `/reportes/diario` del mismo mes, sin endpoint nuevo. Va foliado y con la firma del contador; el Libro de Estados Financieros también va foliado. El Libro diario y el Libro mayor quedan como reportes de consulta. Los folios se imprimen antes, en `hojas-foliadas-imprimir.html`; el frontend recuerda el folio y el contador en el navegador. Las firmas de los estados financieros (Representante legal, Contador y Auditor) están por confirmar con el Código de Comercio.

## Contabilidad: contabilizar (vistas `v_contable_lineas` y `v_contable_pendientes`, `fn_contabilizar`, `fn_resumen_iva`, `fn_generar_impuestos_mes`, migración 1.10)

Todo se genera en **BORRADOR**; la contadora lo revisa en Partidas, lo completa si hace falta (cuota patronal, ISR) y lo aplica con `POST /partidas/{id}/aplicar`. Pantallas: `contabilizar.html`, `liquidaciones-tarjeta.html` y el cuadro "Para el F-07" de `libros-iva.html`. Diseño: `modelo/PLAN_CONTABILIDAD.md` §5.

### `GET /api/contabilidad/contabilizar/{origen}?desde=2026-11-01&hasta=2026-11-30`
`origen`: `VENTAS`, `COMPRAS`, `PLANILLA` o `TARJETAS`. La vista previa: `select * from v_contable_pendientes where origen = ? and fecha between ? and ?`, con el nombre de la cuenta.
```json
{ "lineas": [
  { "grupo": "2026-11-04", "fecha": "2026-11-04", "tipoDocumento": "DTE", "idDocumento": 101, "documento": "DTE-01-M001P001-000000000000101",
    "codigoCuenta": "110101", "nombreCuenta": "Caja General", "falta": null, "monto": 113.00 },
  { "grupo": "2026-11-08", "fecha": "2026-11-08", "tipoDocumento": "COMPRA", "idDocumento": 170, "documento": "C-0170 CCF 00871",
    "codigoCuenta": null, "nombreCuenta": null, "falta": "Falta la cuenta contable de la línea \"Varios\" de la compra C-0170", "monto": 40.00 }
] }
```
- `monto`: positivo va al Debe, negativo al Haber. `grupo` = una partida (un día en ventas y compras; un documento en planilla y tarjetas).
- **Tarjetas (migración 1.15, 15 dic):** lo cobrado con tarjeta va a `ctaClientes` y no a `ctaCaja`; la liquidación lo abona ahí mismo. Lo decide la vista: la API no cambia.
- `codigoCuenta: null` con `falta`: qué hay que configurar o completar; la pantalla bloquea "Generar borradores".
- Roles: Administrador, Contador y Auditor.

### `POST /api/contabilidad/contabilizar/{origen}`
Cuerpo `{ "desde": "2026-11-01", "hasta": "2026-11-30" }` → `select fn_contabilizar(origen, desde, hasta, usuario)` → **200** `{ "ids": [41, 42, 43] }` (vacío si no había nada). 409 `REGLA_DE_LA_BASE` con el texto de la base si falta una cuenta o la fecha de inicio, o si el mes está cerrado. Bitácora: módulo `CONTABILIDAD`, acción `CONTABILIZAR` (origen, rango, ids). Roles: Administrador, Contador y Auditor.

**Descontabilizar** no tiene endpoint propio: es `DELETE /api/contabilidad/partidas/{id}` del borrador (el cascade de `tb_partida_documentos` libera sus documentos). Anular una partida aplicada también los libera.

### `POST /api/contabilidad/impuestos/{anio}/{mes}`
`select fn_generar_impuestos_mes(anio, mes, usuario)` → **201** `{ "idPartida": 44 }`: el borrador al último día del mes con la liquidación de IVA (a pagar o remanente nuevo) y el pago a cuenta. 409 si el mes ya tiene una vigente o si faltan las cuentas del IVA. Bitácora: `CONTABILIDAD` · `GENERAR_IMPUESTOS`. Roles: Administrador, Contador y Auditor.

### `GET /api/libros-iva/{periodo}/resumen-f07`
`periodo` = `2026-11`. `select * from fn_resumen_iva(anio, mes)`:
```json
{ "debitoCcf": 24.70, "debitoCf": 321.31, "creditoFiscal": 15.65, "ivaPercibido": 0.00, "ivaRetenido": 0.00,
  "anticipoIva": 0.00, "remanenteAnterior": 0.00, "ingresosBrutos": 2660.69, "pagoACuenta": 46.56 }
```
Casillas del F-07: 161 = `anticipoIva`, 162 = `ivaRetenido`, 163 = `ivaPercibido`, 164 = `remanenteAnterior`. Sale de los libros (vistas `v_anexo_*`), no de los saldos. Roles: los de Libros de IVA.

### `GET /api/liquidaciones-tarjeta?desde=2026-11-01&hasta=2026-11-30`
`tb_liquidaciones_tarjeta` (el DTE 09 del banco):
```json
{ "contenido": [
  { "idLiquidacion": 1, "fecha": "2026-11-03", "idProveedor": 8, "nombreProveedor": "Banco de Ejemplo", "numeroDocumento": "LIQ-2026-000118",
    "codigoGeneracion": "a1b2c3d4-0000-4000-8000-000000000118", "selloRecibido": "<40 caracteres o null>", "periodoIva": "2026-11-01", "montoLiquidado": 842.50,
    "montoSujeto": 745.58, "anticipoIva": 14.91,
    "comisionTotal": 13.56, "montoDepositado": 814.03, "codigoCuentaBanco": "1101030101", "nombreCuentaBanco": "Banco Agrícola Cta. Cte. #…",
    "idCompraComision": null, "contabilizada": true }
] }
```
`contabilizada` = `fn_contabilizado('LIQUIDACION_TARJETA', id)`. Roles: Administrador, Contador y Auditor, los tres leen y escriben (1 dic).

### `POST /api/liquidaciones-tarjeta` · `PUT /api/liquidaciones-tarjeta/{id}` · `DELETE /api/liquidaciones-tarjeta/{id}`
Cuerpo: `fecha`, `idProveedor`, `numeroDocumento`, `codigoGeneracion` (uuid, **obligatorio desde la 1.14**), `selloRecibido` (opcional: 40 letras mayúsculas y números), `periodoIva` (`AAAA-MM-01`), `montoLiquidado` (> 0), `montoSujeto` (obligatorio, > 0 y no mayor que `montoLiquidado`), `anticipoIva`, `comisionTotal`, `montoDepositado` (≥ 0, 2 decimales), `codigoCuentaBanco` (cuenta con movimiento), `idCompraComision` (opcional). La pantalla propone `montoSujeto` = lo cobrado sin IVA y el anticipo = 2 % de ese monto, y calcula el depositado. `anticipoIva` tiene que ser el 2 % de `montoSujeto` redondeado a 2 decimales (medio centavo hacia arriba), **o 0 si el banco no lo retuvo**; si no, 400 `campos.anticipoIva`. Al editar una liquidación vieja hay que llenar el código de generación y el monto sujeto. En las liquidaciones anteriores a la 1.14, `selloRecibido` y `montoSujeto` llegan en `null`.
- 201 / 200 con el objeto de la lista; DELETE → 204.
- 400 con `campos` (mismas claves) si falta algo.
- 409 `REGLA_DE_LA_BASE` si `montoDepositado ≠ montoLiquidado − anticipoIva − comisionTotal` (check de la tabla) o si ya está contabilizada (trigger: "La liquidación LIQ-… ya está contabilizada: borre el borrador o anule la partida primero").
- Bitácora: módulo `COMPRAS`, acciones `CREAR`, `EDITAR`, `BORRAR`. Roles: Administrador, Contador y Auditor.

## Configuración (`tb_emisores`, `tb_parametros`, `tb_horarios`, `tb_formas_pago`, `tb_usuarios`)

Todo `/api/configuracion/*` y `/api/usuarios/*` es **solo para el rol Administrador** (403 para los demás). Cada cambio va a la bitácora con el usuario del token.

`ultimoCambio` (en Negocio y en Reglas) sale de la bitácora: `{ "fechaHora": "2026-12-02T09:15:00-06:00", "nombreUsuario": "Ligia Manzano" }`, o `null` si nunca se cambió.

### `GET /api/configuracion/negocio`

La fila de `tb_emisores` (el salón como emisor de las facturas) y el estado de la conexión con Hacienda.

```json
{
  "nombreComercial": "Ligia Manzano Salón", "nombre": "Ligia Manzano", "nit": "00000000000017", "nrc": "0000017",
  "codActividad": "96020", "tipoEstablecimiento": "02", "idDistrito": 1, "complemento": "Calle Ficticia 200, San Salvador",
  "telefono": "7000-0140", "correo": "salon@ligiamanzano.example", "codEstable": "M001", "codPuntoVenta": "P001",
  "codEstableMH": null, "codPuntoVentaMH": null, "ambiente": "00", "certificadoVence": "2028-03-14",
  "ultimoEnvio": { "fechaHora": "2026-12-12T14:04:00-06:00", "estado": "PROCESADO", "numeroControl": "DTE-01-M001P001-000000000000412" },
  "ultimoCambio": { "fechaHora": "2026-12-02T09:15:00-06:00", "nombreUsuario": "Ligia Manzano" }
}
```

- `ambiente` (`00` pruebas, `01` producción) y `certificadoVence` **no se editan aquí**: los pone el equipo en el servidor junto con la contraseña de Hacienda y la llave del certificado (variables de entorno, nunca en la base ni en esta pantalla).
- `ultimoEnvio`: el DTE más reciente transmitido (`null` si todavía no hay).

### `PUT /api/configuracion/negocio`

Los mismos campos menos `ambiente`, `certificadoVence`, `ultimoEnvio` y `ultimoCambio`. Responde 200 con el `GET`.

| Campo | Regla |
|---|---|
| `nombreComercial` | hasta 150 (opcional en Hacienda; en la factura sale si está) |
| `nombre` | obligatorio, hasta 250: el nombre o razón social que tiene el NIT |
| `nit` | 14 dígitos (o 9 si es DUI homologado), sin guiones |
| `nrc` | 2 a 8 dígitos, sin guion |
| `codActividad` | obligatorio, de CAT-019 |
| `tipoEstablecimiento` | CAT-009: `01` sucursal, `02` casa matriz, `04` bodega, `07` predio o patio, `20` otro |
| `idDistrito` | obligatorio, de CAT-008 |
| `complemento` | obligatorio, hasta 200 (la dirección sin el distrito) |
| `telefono` | obligatorio, hasta 30. `correo` obligatorio, hasta 100 |
| `codEstable` | `M001`: una letra `M`, `B`, `S` o `P` y 3 dígitos. Va en el número de control |
| `codPuntoVenta` | `P001`: `P` y 3 dígitos |
| `codEstableMH` · `codPuntoVentaMH` | **opcionales** (`null` mientras no se sepan); si vienen, exactamente 4 letras o números, en mayúsculas. Los **asigna Hacienda** al registrar el establecimiento y no son los dos de arriba (esos los pone el salón). Columnas `cod_estable_mh` y `cod_punto_venta_mh` de `tb_emisores` (ya existen, sin migración). La factura y el CCF no los llevan; el evento de invalidación sí (`invalidacion-schema-v3`, obligatorios), así que **sin ellos no se puede anular** (409 `EMISOR_FALTANTE`). Se ven en el portal de Hacienda, entre los establecimientos registrados (2 dic, respuesta del auditor) |

Cambiar `nit`, `nrc` o `codEstable` solo afecta las facturas nuevas; las emitidas no se tocan.

### `GET /api/configuracion/reglas` y `PUT /api/configuracion/reglas`

Lo que el salón decide y cambia sin tocar el código. Se guarda **todo junto** en una transacción (una entrada de bitácora).

```json
{
  "horarios": [ { "diaSemana": 1, "abierto": true, "horaAbre": "08:00", "horaCierra": "18:00" }, { "diaSemana": 7, "abierto": false, "horaAbre": null, "horaCierra": null } ],
  "comisionServicioPct": 10, "comisionProducto": 2.00,
  "isssEmpleadoPct": 3, "isssTopeMensual": 1000.00, "afpEmpleadoPct": 7.25,
  "formasPago": [ { "idFormaPago": 1, "nombre": "Efectivo", "pideReferencia": false, "activo": true } ],
  "ultimoCambio": null
}
```

- Los números salen de `tb_parametros` (`COMISION_SERVICIO_PCT`, `COMISION_PRODUCTO`, `ISSS_EMPLEADO_PCT`, `ISSS_TOPE_MENSUAL`, `AFP_EMPLEADO_PCT`), convertidos a número. `IVA_PCT` no se cambia desde aquí.
- El `PUT` manda `horarios` (los 7 días), los 5 números y `formasPago` solo con `{ idFormaPago, activo }`.

| Campo | Regla |
|---|---|
| `horarios` | los 7 días; si `abierto`, `horaCierra > horaAbre`; al menos un día abierto |
| `comisionServicioPct`, `isssEmpleadoPct`, `afpEmpleadoPct` | de 0 a 100, hasta 2 decimales |
| `comisionProducto`, `isssTopeMensual` | ≥ 0, 2 decimales |
| `formasPago` | al menos una activa; **Efectivo** no se desactiva (abre y cierra la caja) |

- Las comisiones nuevas aplican desde la siguiente venta; lo ya cobrado no se recalcula. Cambiar `comisionProducto` no cambia la comisión de los productos que ya existen (cada uno tiene la suya).
- 409 `HORARIO_FUERA` si el horario nuevo deja fuera el turno de una empleada activa (`tb_horarios_empleado`): `{ "mensaje": "Karla Méndez trabaja el sábado hasta las 4:00 p. m. Cambie primero su horario.", "codigo": "HORARIO_FUERA" }`.

### `GET /api/usuarios`

```json
[
  { "idUsuario": 1, "nombreUsuario": "ligia.manzano", "nombreCompleto": "Ligia Manzano", "rol": "ADMINISTRADOR", "activo": true,
    "debeCambiarContrasena": false, "ultimoAcceso": "2026-12-12T07:43:00-06:00", "idEmpleado": 5 }
]
```

- `rol`: `ADMINISTRADOR` · `RECEPCIONISTA` · `CONTADOR` · `AUDITOR` (los 4 de `tb_roles`). `idEmpleado`: el empleado ligado (`tb_empleados.id_usuario`) o `null`.

### `POST /api/usuarios`

`{ "nombreUsuario": "paola.gomez", "nombreCompleto": "Paola Gómez", "rol": "RECEPCIONISTA", "idEmpleado": null }`

- `nombreUsuario`: obligatorio, 3 a 50, solo minúsculas, números, punto, guion y guion bajo; **único** (409 `USUARIO_DUPLICADO` con `campos.nombreUsuario`). No se cambia después.
- `nombreCompleto`: obligatorio, hasta 150. `idEmpleado`: opcional; un empleado activo que no tenga usuario.
- La API genera una **contraseña temporal** al azar (al menos `CONTRASENA_MINIMA` caracteres), guarda solo su hash y pone `debe_cambiar_contrasena = true`.
- 201: `{ "usuario": { …como en GET… }, "contrasenaTemporal": "k7Rm-2pQx-9Lwd" }`. **Es la única vez que la API devuelve la contraseña**; la administradora se la entrega a la persona en persona.

### `PUT /api/usuarios/{id}`

`{ "nombreCompleto": "Paola Gómez", "rol": "RECEPCIONISTA", "idEmpleado": null }` → 200 con el usuario.

- Si cambia el rol, se cierran sus sesiones (`tb_sesiones`, motivo `ADMIN`): vuelve a entrar con el rol nuevo.
- 400 si la administradora se quita a sí misma el rol de Administrador, o si deja al sistema sin ningún administrador activo.

### `POST /api/usuarios/{id}/restablecer-contrasena`

Sin cuerpo → 200 `{ "contrasenaTemporal": "…" }`. Pone `debe_cambiar_contrasena = true`, limpia `intentos_fallidos` y `bloqueado_hasta` (también sirve para desbloquear) y cierra sus sesiones (motivo `ADMIN`).

### `PATCH /api/usuarios/{id}/activo`

`{ "activo": false }` → 200 con el usuario. Desactivar cierra sus sesiones (motivo `DESACTIVADO`) y ya no puede entrar; no se borra (su nombre queda en la bitácora, ventas y compras). 400 si es el propio usuario o el último administrador activo.

## Bitácora (`tb_bitacora`)

Solo lectura: no hay endpoints para crear, editar ni borrar. Cada registro lo escribe el backend en la misma transacción de la acción (venta, ajuste, cambio de configuración…), con el usuario del token, o `id_usuario` nulo si lo hizo el sistema (respuesta de Hacienda, contingencia…). `salon_app` no tiene `update` ni `delete` sobre la tabla.

Quién la ve: **solo el Administrador** (25 dic, respuesta del salón; antes también el Auditor); 403 para los demás.

### `GET /api/bitacora?fecha=2026-12-12&modulo=&idUsuario=&buscar=&pagina=0&tamano=100` · `GET /api/bitacora?desde=2026-12-01&hasta=2026-12-12&…`

- `fecha` (un día) **o** `desde` + `hasta` (varios días, los dos incluidos; 10 dic) — hora de El Salvador. `fecha=X` es lo mismo que `desde=X&hasta=X`. 400 con `campos.desde` / `campos.hasta` si falta una, `desde` es después de `hasta` o son más de 366 días.
- La respuesta repite **`desde` y `hasta`** (con `fecha` también): el frontend los compara para saber que se filtró el rango. `modulo` (opcional): uno de la tabla de abajo. `idUsuario` (opcional): un usuario, o `sistema` para los registros sin usuario.
- `buscar` (opcional): en `descripcion` y `entidad_id`, sin importar tildes ni mayúsculas ("0406", "Carmen", "C-0158").
- Orden: el más reciente primero (`fecha_hora`, `id_bitacora`). Paginación como en Reglas generales (aquí `tamano` 100).

```json
{
  "desde": "2026-12-12", "hasta": "2026-12-12",
  "contenido": [
    { "idBitacora": 9120, "fechaHora": "2026-12-12T13:15:00-06:00", "idUsuario": 1, "nombreUsuario": "Ligia Manzano",
      "modulo": "ANULACIONES", "accion": "ANULAR", "entidad": "DTE", "entidadId": "DTE-01-M001P001-000000000000406",
      "descripcion": "Anuló la factura DTE-01-…0406 de Lucía Pérez, $75.00" }
  ],
  "totalElementos": 10,
  "conteos": { "todo": 10, "VENTAS": 2, "ANULACIONES": 1, "HACIENDA": 2, "CLIENTES": 1, "SEGURIDAD": 1, "SESION": 1, "CAJA": 1, "AGENDA": 1 },
  "personas": [ { "idUsuario": 1, "nombreCompleto": "Ligia Manzano" } ]
}
```

- `conteos`: por módulo **de las fechas pedidas**, con `buscar` e `idUsuario` aplicados pero sin `modulo`; solo los módulos que tienen registros. `personas`: quienes tienen registros en esas fechas (para el filtro). `nombreUsuario` es `null` si lo hizo el sistema.
- `descripcion` la arma el backend al guardar, en pasado y con los datos que identifican (cliente, número, monto): es lo que se lee en la lista.

| `modulo` | Ejemplos de `accion` |
|---|---|
| `SESION` | `ENTRAR`, `SALIR`, `CAMBIAR_CONTRASENA` |
| `SEGURIDAD` | `CONTRASENA_INCORRECTA`, `CUENTA_BLOQUEADA` |
| `VENTAS` · `ANULACIONES` · `HACIENDA` · `CAJA` | `COBRAR` · `ANULAR`, `NOTA_CREDITO` · `ACEPTADO`, `RECHAZADO`, `CONTINGENCIA`, `REENVIAR`, `EMITIR_NUEVO` · `ABRIR`, `CERRAR` (sin usuario si se cerró sola), `CONTAR` |
| `AGENDA` · `CLIENTES` · `SERVICIOS` · `EMPLEADOS` | `CREAR`, `EDITAR`, `MOVER`, `CANCELAR`, `DAR_DE_BAJA` |
| `INVENTARIO` · `COMPRAS` | `CREAR`, `EDITAR`, `AJUSTAR`, `REGISTRAR` |
| `PROMOCIONES` | `CREAR`, `EDITAR`, `ACTIVAR`, `DESACTIVAR`, `PROGRAMAR`, `QUITAR_FECHAS` (migración 1.17) |
| `CONTABILIDAD` | `CREAR`, `EDITAR`, `BORRAR`, `APLICAR`, `ANULAR` (partidas) · `CERRAR_MES`, `REABRIR_MES` · `GENERAR_CIERRE`, `CERRAR_EJERCICIO` · `CONTABILIZAR`, `GENERAR_IMPUESTOS` (migración 1.10) |
| `PLANILLA` · `CONFIGURACION` · `USUARIOS` | `AJUSTAR`, `CERRAR_QUINCENA`, `REABRIR_QUINCENA`, `PAGAR_PRESTACION` · `EDITAR`, `CREAR`, `RESTABLECER_CONTRASENA`, `DESACTIVAR` |

### `GET /api/bitacora/{id}`

El registro completo: lo de la lista más `datosAntes`, `datosDespues` (JSON de las columnas que cambiaron, en camelCase; `null` si la acción no cambia datos) y `equipo` ("Chrome en Windows", del `User-Agent`).

```json
{ "…": "…", "datosAntes": { "estado": "ACEPTADA" }, "datosDespues": { "estado": "ANULADA", "motivo": "La clienta no quedó conforme con el tono." }, "equipo": "Chrome en Windows" }
```

- Nunca se guardan contraseñas, tokens ni la llave del certificado en `datos_antes` / `datos_despues`.
- Exportar el día: el frontend pide todas las páginas y arma el Excel (.xlsx) él mismo (`js/utils/xlsx.js`); no hay endpoint aparte.

## Catálogos de Hacienda

- `GET /api/catalogos/actividades` → `[{ "codActividad": "96020", "descripcion": "Peluquería y otros tratamientos de belleza" }]` (CAT-019 completo).
- `GET /api/catalogos/distritos` → `[{ "idDistrito": 1, "distrito": "San Salvador", "municipio": "San Salvador Centro", "departamento": "San Salvador" }]` (CAT-008 unido a municipios y departamentos).
- `GET /api/catalogos/unidades-medida` → `[{ "codUnidadMedida": 59, "nombre": "Unidad" }]` (CAT-014). Para productos; los servicios usan siempre 99.

## Promociones (`tb_promociones`, `tb_promocion_articulos`, `tb_promocion_fechas`, migración 1.17)

Pantalla `promociones.html` (calendario y plantillas) y el Punto de venta. Roles: **Administradora y Recepción**; los demás, 403. Interruptor del frontend: `DATOS_PRUEBA.promociones`; mientras esté en `true` en Vercel, la pantalla no sale en el menú y el Punto de venta manda la venta como antes.

Una **plantilla** dice qué se descuenta y a qué; sus **fechas** dicen cuándo rige. Una plantilla puede tener varias fechas (la misma en diciembre y en mayo) o ninguna (no se aplica).

### `GET /api/promociones`
Todas, activas e inactivas (son pocas: el frontend filtra, arma el calendario y saca las de hoy).
```json
[ { "idPromocion": 1, "nombre": "Martes de tratamientos", "tipo": "PORCENTAJE", "valor": 20, "lleva": null, "paga": null,
    "alcance": "ESPECIALIDAD", "ids": [3], "activo": true,
    "fechas": [ { "idFecha": 1, "desde": "2026-12-01", "hasta": null, "dias": [2] } ] },
  { "idPromocion": 3, "nombre": "2x1 en ampollas", "tipo": "LLEVA_PAGA", "valor": null, "lleva": 2, "paga": 1,
    "alcance": "PRODUCTO", "ids": [7], "activo": true,
    "fechas": [ { "idFecha": 3, "desde": "2026-12-21", "hasta": "2026-12-27", "dias": [] } ] } ]
```
| Campo | Regla |
|---|---|
| `nombre` | obligatorio, hasta 80 |
| `tipo` | `PORCENTAJE` (`valor` > 0 y < 100) · `MONTO` (`valor` = dólares menos **por unidad**) · `PRECIO_ESPECIAL` (`valor` = precio de la unidad) · `LLEVA_PAGA` (`lleva` de 2 a 12, `paga` de 1 a `lleva` − 1; `valor` en `null`). Montos **con IVA**, 2 decimales, hasta 9999.99. En los otros tres tipos, `lleva` y `paga` en `null` |
| `alcance` · `ids` | `PRODUCTO`, `MARCA`, `SERVICIO` o `ESPECIALIDAD`, y al menos un id de ese catálogo, sin repetir. Por marca o especialidad entran también los artículos que se agreguen después |
| `fechas[].hasta` | `null` = sin fecha de fin; si viene, igual o después de `desde` (los dos días incluidos) |
| `fechas[].dias` | 1 = lunes … 7 = domingo, en orden; `[]` = todos los días. En la base, `tb_promocion_fechas.dias` es un texto con los números seguidos (`[2,4]` ↔ `'24'`, `[]` ↔ `''`) |

### Los demás
| Endpoint | Cuerpo → respuesta | Errores |
|---|---|---|
| `POST /api/promociones` | `{ nombre, tipo, valor, lleva, paga, alcance, ids }` → **201** con la promoción (`activo: true`, `fechas: []`) | 400 con `campos` (`nombre`, `valor`, `lleva`, `paga`, `ids`) |
| `PUT /api/promociones/{id}` | lo mismo → 200 con la promoción. No toca sus fechas ni las ventas ya hechas | 400; 404 |
| `PATCH /api/promociones/{id}/activo` | `{ "activo": false }` → 200 con la promoción. No hay `DELETE`: las ventas la usan | 404 |
| `POST /api/promociones/{id}/fechas` | `{ "desde": "2026-12-01", "hasta": null, "dias": [2] }` → **201** con **la promoción completa** | 400 `campos.desde`, `campos.hasta`, `campos.dias`; 404 |
| `PUT /api/promociones/{id}/fechas/{idFecha}` | lo mismo → 200 con la promoción completa | 400; 404 |
| `DELETE /api/promociones/{id}/fechas/{idFecha}` | → 200 con la promoción completa | 404 |

- **En el `PUT`, primero borrar los artículos y después cambiar el `alcance`:** la llave foránea `(id_promocion, alcance)` no deja mezclar productos con servicios. Hibernate ordena los borrados al final, así que hace falta un `flush()` después de quitarlos.
- `GET /api/productos` agrega **`idMarca`** a cada producto del listado (el Punto de venta lo necesita para las promociones por marca). `GET /api/servicios` ya manda `idEspecialidad`.
- Bitácora: `PROMOCIONES` · `CREAR`, `EDITAR`, `ACTIVAR`, `DESACTIVAR`, `PROGRAMAR` (fechas nuevas o cambiadas), `QUITAR_FECHAS`.

### Cómo se calcula (`js/utils/promociones.js`; el backend lo repite y es el que vale)
Todo **con IVA**, también en crédito fiscal. Redondeo a 2 decimales en cada línea.
1. **Rige hoy** si está activa y alguna de sus fechas cumple `desde` ≤ hoy ≤ `hasta` y hoy es uno de sus `dias`. "Hoy" es el día en que **se cobra**, hora de El Salvador (también al cobrar una cita).
2. **Descuento de la línea:**
   - `PORCENTAJE`: precio × cantidad × valor ÷ 100.
   - `MONTO`: valor × cantidad, solo si el precio es mayor que el valor; si no, 0.
   - `PRECIO_ESPECIAL`: (precio **del catálogo** − valor) × cantidad, solo si es mayor que 0. En un servicio con precio "desde" se rebaja lo mismo aunque se haya cobrado más: catálogo $45, especial $30, cobrado $60 → $15 menos, queda en $45.
   - `LLEVA_PAGA`: cuentan las unidades del **mismo** producto o servicio, sumando todas sus líneas. Gratis = ⌊unidades ÷ lleva⌋ × (lleva − paga), las de menor precio. Lo gratis se reparte entre esas líneas en proporción a precio × cantidad (la última recibe el resto de centavos): así ninguna línea va a Hacienda en $0.
3. **Una sola promoción por artículo:** la que más le baja (si empatan, la de menor `idPromocion`). No se suman.

## Punto de venta (`tb_cajas`, `tb_ventas`, `tb_detalle_ventas`, `tb_pagos`, `tb_comisiones`, `tb_movimientos_inventario`, `tb_dtes`)

Pantalla `pos.html`. Roles: **Administradora y Recepción** (el contador no cobra; los demás, 403). Interruptor del frontend: `DATOS_PRUEBA.ventas`. Fuera por ahora: anular una venta, nota de crédito, imprimir y enviar la factura (Facturación).

### `GET /api/cajas/actual`
```json
{ "caja": { "idCaja": 12, "abiertaEn": "2026-11-29T07:45:00-06:00", "fondoInicial": 50.00, "usuarioApertura": "Ligia Manzano",
            "ventas": 8, "totalVentas": 418.20,
            "porFormaPago": [ { "idFormaPago": 1, "nombre": "Efectivo", "monto": 368.20 }, { "idFormaPago": 2, "nombre": "Tarjeta de débito", "monto": 50.00 } ],
            "efectivoEsperado": 418.20, "cierreAutomatico": "2026-11-29T19:00:00-06:00", "cerradaEn": null },
  "porContar": [ { "idCaja": 11, "abiertaEn": "2026-11-28T07:50:00-06:00", "fondoInicial": 50.00, "usuarioApertura": "Ligia Manzano",
                   "ventas": 5, "totalVentas": 210.00, "porFormaPago": [], "efectivoEsperado": 260.00,
                   "cierreAutomatico": null, "cerradaEn": "2026-11-28T19:00:00-06:00" } ] }
```
`"caja": null` si no hay una abierta (solo puede haber una: `ux_una_caja_abierta`). `efectivoEsperado` = fondo + pagos en efectivo de sus ventas − reembolsos en efectivo con esa `id_caja` (comentario de `tb_cajas.efectivo_esperado`).

**Cierre automático (25 dic, sin migración).** La caja se cierra sola **una hora después del cierre del salón**, según el horario de Configuración del día en que se abrió; si ese día no abre, o la caja se abrió después de esa hora, a la medianoche. Guarda `efectivo_esperado` y deja el conteo pendiente: no inventa el contado ni la diferencia.
- `cierreAutomatico`: a qué hora se cerrará sola la caja abierta (`null` en `porContar`). También viene en `POST /api/cajas`.
- `porContar`: las cajas que se cerraron solas y nadie ha contado, de la más vieja a la más nueva; `[]` si no hay. No impiden abrir otra.
- Pantallas: Inicio avisa por cada una en «Requiere atención»; el Punto de venta avisa con «Contar efectivo», con la caja abierta o sin ella. Si el cierre llega durante un cobro, la venta responde 409 `CAJA_CERRADA`: se abre otra caja y la venta sigue armada.

### `POST /api/cajas`
`{ "fondoInicial": 50.00 }` (≥ 0 y hasta $2,000.00, 2 decimales; QA 8 dic) → **201** con la caja como en el GET. 409 `CAJA_ABIERTA` si ya hay una. Bitácora: `CAJA` · `ABRIR`.

### `POST /api/cajas/{id}/cerrar`
`{ "efectivoContado": 415.00 }` → **200** `{ "idCaja": 12, "efectivoEsperado": 418.20, "efectivoContado": 415.00, "diferencia": -3.20, "cerradaEn": "2026-11-29T19:05:00-06:00" }`. Guarda `efectivo_esperado`, `efectivo_contado`, `diferencia` (= contado − esperado), `id_usuario_cierre`, `cerrada_en` y `estado = 'CERRADA'`. 409 si ya está cerrada. Bitácora: `CAJA` · `CERRAR`.

También recibe una caja de `porContar` (25 dic): guarda el conteo, la diferencia y quién contó; `cerradaEn` no cambia. Si ya está contada, 409 `CAJA_CERRADA`. Bitácora: `CAJA` · `CONTAR`. El cierre automático registra `CAJA` · `CERRAR` sin usuario (sale como Sistema).

### `GET /api/formas-pago`
`[ { "idFormaPago": 1, "nombre": "Efectivo", "codFormaPagoMh": "01", "pideReferencia": false }, … ]`: las activas de `tb_formas_pago` (débito `02`, crédito `03` y transferencia `05` piden referencia). "Mixto" no es una forma: son varios pagos.

### `GET /api/cuentas-banco` — nuevo, 11 dic (API: commit cc8e47b)
El salón tiene tres POS, cada uno de un banco con su cuenta: **Banco Agrícola, Banco Cuscatlán y BAC** (la cuenta `1101030103` era del Hipotecario; el salón la cambió al BAC en el catálogo). Al cobrar con tarjeta o transferencia, el Punto de venta pregunta en cuál cayó.
```json
[ { "codigoCuenta": "1101030101", "nombre": "Banco Agrícola", "numero": "••••1331" },
  { "codigoCuenta": "1101030102", "nombre": "Banco Cuscatlan", "numero": "••••9649" },
  { "codigoCuenta": "1101030103", "nombre": "Banco BAC", "numero": "••••5758" } ]
```
Así responde con los datos de development (11 dic).
- Las cuentas activas con movimiento hijas de `11010301` (Cuentas corrientes), en orden de código.
- `nombre`: el nombre de la cuenta en el catálogo, cortado desde "Cta. Cte.", "Cuenta" o "#". Para que diga "BAC" o "Banco Cuscatlán" con tilde se cambia el nombre en el catálogo, no la API.
- `numero`: los dígitos que siguen a "#" en el nombre, **solo los últimos 4**; `null` si no hay "#" o hay menos de 4 dígitos (la pantalla muestra solo el nombre). Lo leen Administradora y Recepción, y Recepción no ve el catálogo completo (los números enteros solo los ven Administrador, Contador y Auditor).
- Roles: los cuatro (`GET`).
- Si respondiera 403, 404 o 405, el Punto de venta carga igual, como con la lista vacía; con la lista, no cobra tarjeta ni transferencia sin banco.
- **Lista vacía (14 dic):** si responde 200 con `[]` (por ejemplo, en production antes de la migración 1.13 y de copiar las cuentas), la API rechaza todo pago con tarjeta o transferencia con "Elija el banco…". El Punto de venta muestra en su lugar "No hay cuentas bancarias configuradas: este pago no se podrá registrar. Avise a la administración." En production: correr la 1.13 y copiar las cuentas **antes** de cobrar con tarjeta.

### `POST /api/ventas`
```json
{
  "tipoDte": "01", "idCliente": null, "idCita": null,
  "detalle": [
    { "idServicio": 1, "cantidad": 1, "precioUnitario": 12.00, "idEmpleado": 2,
      "idPromocion": null, "descuentoTipo": "PORCENTAJE", "descuentoValor": 10, "motivoDescuento": "Clienta frecuente" },
    { "idProducto": 7, "cantidad": 2, "precioUnitario": 5.00, "idEmpleado": 4,
      "idPromocion": 3, "descuentoTipo": null, "descuentoValor": null, "motivoDescuento": null }
  ],
  "pagos": [
    { "idFormaPago": 2, "monto": 10.80, "referencia": "004512", "montoRecibido": null, "codigoCuentaBanco": "1101030101" },
    { "idFormaPago": 1, "monto": 5.00, "referencia": null, "montoRecibido": 10.00, "codigoCuentaBanco": null }
  ]
}
```
| Campo | Regla |
|---|---|
| `tipoDte` | `01` factura o `03` crédito fiscal. **`03` exige `idCliente` con los datos de crédito fiscal completos**: `razon_social`, `nit`, `nrc`, `cod_actividad`, `id_distrito` y `complemento`, porque el esquema `fe-ccf-v4` pide del receptor nombre, NIT, NRC, actividad y dirección con distrito (teléfono, correo y nombre comercial pueden ir `null`). Si falta alguno: 400 `campos.cliente` con los que faltan. La ficha de Clientes ya los exige juntos, pero la base no lo impide (datos cargados a mano o importados), así que el POS lo revisa otra vez |
| `idCliente` | opcional en factura (consumidor final) |
| `idCita` | opcional: la cita que se cobra (Agenda → "Cobrar cita", `pos.html?idCita=`). Tiene que estar `AGENDADA` o `EN_CURSO` y sin venta; si no, 409 `ESTADO_INVALIDO`, y 409 `CITA_COBRADA` si ya tiene una (`tb_ventas.id_cita` es UNIQUE). Las líneas no tienen que ser iguales a los servicios de la cita: en el salón se agregan o se quitan cosas |
| `detalle` | al menos una línea; cada una con `idServicio` **o** `idProducto` activos. `precioUnitario` **con IVA**: el del catálogo o, en un servicio con precio "desde", uno mayor (nunca menor). `idEmpleado` obligatorio: quien realizó el servicio o vendió el producto (de ahí sale su comisión) |
| `detalle[].idPromocion` | **nuevo (1.17):** la promoción que el Punto de venta le aplicó a la línea, o `null`. La API revisa que rija hoy y cubra ese artículo (si no, 409 `PROMOCION_NO_VIGENTE`) y **calcula ella** cuánto baja ("Promociones" → "Cómo se calcula"); no confía en montos del navegador. Las líneas del mismo artículo con la misma promoción se cuentan juntas (2x1) |
| `detalle[].descuentoTipo` · `descuentoValor` · `motivoDescuento` | **nuevo (1.17):** el descuento a mano de **esa línea**, tenga o no promoción. `MONTO` (dólares de toda la línea, con IVA) o `PORCENTAJE` (> 0 y < 100), 2 decimales. Se aplica sobre lo que queda **después** de la promoción y tiene que ser menor que eso (la línea nunca queda en $0). Con descuento, el motivo es obligatorio (hasta 100). Los tres en `null` si no hay |
| ~~`descuento` · `motivoDescuento`~~ | uno por venta (**así era antes de la 1.17**; en crédito fiscal, sin IVA). El Punto de venta los sigue mandando mientras `DATOS_PRUEBA.promociones` esté en `true`: `descuento` = la suma de las líneas. Mantener los dos cuerpos hasta que el frontend cambie el interruptor |
| `pagos` | suman exactamente el total (trigger `tg_pagos_cuadran`). `referencia` obligatoria si la forma la pide, texto libre de hasta 40 caracteres (el número de autorización del POS puede traer letras; Hacienda no lo valida); `montoRecibido` solo en efectivo y ≥ `monto` (`tg_pago_valido`); `cambio` = recibido − monto |
| `pagos[].codigoCuentaBanco` | **nuevo (11 dic):** obligatorio si la forma pide referencia (débito, crédito, transferencia): la cuenta de `GET /api/cuentas-banco` donde cae el voucher o la transferencia; `null` en efectivo. Si falta o no es una de esas: 400 `campos.pago-<i>` "Elija el banco del voucher o de la transferencia." (la API revisa antes la referencia). En efectivo se guarda `null` aunque venga un valor. Migración 1.13 (corrida en development el 11 dic; falta production). Se guarda en `tb_pagos` (columna nueva `codigo_cuenta_banco`, FK a `tb_cuentas_contables`; las ventas anteriores quedan con `null`). Pendiente de confirmar con la contadora si la partida de ventas (`TARJETAS`/`VENTAS`) usa esta cuenta o sigue igual; por ahora sirve para cuadrar cada liquidación con los vouchers de su banco |

**Cálculo** (igual que `calcularVenta` en `js/utils/venta.js`; el backend lo repite y es el que vale):
- **Descuento de cada línea (1.17):** promoción + descuento a mano, con IVA. Ejemplo: tratamiento de $25.00 con 20 % de promoción (−$5.00) y 10 % a mano (sobre $20.00, −$2.00) → descuento $7.00, queda en $18.00.
- **Factura:** bruto de cada línea = precio × cantidad (con IVA); neto = bruto − descuento. `subtotal_sin_iva` de la línea = neto ÷ 1.13 a 2 decimales; `iva` = neto − subtotal. Total = suma de los netos.
- **Crédito fiscal:** precio sin IVA = precio ÷ 1.13 a 2 decimales; bruto = eso × cantidad; descuento de la línea = su descuento con IVA ÷ 1.13 a 2 decimales (sin pasar del bruto); IVA = 13 % del total gravado a 2 decimales (como el DTE), repartido por línea con el resto en la última. Total = gravado + IVA.
- **Qué se guarda (1.17):** en `tb_detalle_ventas`, `descuento` = todo lo rebajado en la línea (en crédito fiscal, sin IVA), `id_promocion`, `descuento_promocion` = la parte de la promoción (misma base que `descuento`), `descuento_pct` = `descuentoValor` si fue en porcentaje (`null` en dólares) y `motivo_descuento`. `tb_ventas.descuento` = la suma, y `tb_ventas.motivo_descuento` = los motivos distintos unidos con " · " (hasta 100) o `null`. En el DTE, `montoDescu` de cada ítem = `tb_detalle_ventas.descuento`.
- **Un 2x1 y el inventario:** salen **las dos** unidades por PEPS, cada una con el costo de su lote; `costo_peps` es el de las dos y lo cobrado, el de una. La comisión del producto es fija × cantidad, así que también son dos (por confirmar con el salón).

**Lo que hace el backend, en una transacción:**
1. Revisa que haya caja abierta (409 `CAJA_CERRADA` si no) y guarda la venta con `id_caja`, sus líneas y sus pagos.
2. Productos: sale de los lotes por PEPS (`SELECT … FOR UPDATE`, `SALIDA_VENTA` en el kardex, `costo_peps` en la línea; MODELO_DATOS.md → "PEPS en el modelo"). Sin existencia: **409 `STOCK_INSUFICIENTE`** con "De <producto> solo quedan N unidades" y nada se guarda. **El inventario baja al cobrar, sin importar el estado del DTE** (`PENDIENTE`, `CONTINGENCIA` o `RECHAZADO` también): la salida es de la venta, no de Hacienda. Solo regresa al lote si la venta se anula (invalidación tipo 2) o con una nota de crédito (2 dic).
3. Comisiones: servicio = `COMISION_SERVICIO_PCT` sobre el subtotal sin IVA de la línea; producto = `comision_fija` del producto × cantidad (`tb_comisiones`, motivo `VENTA`). **Solo si el empleado de la línea tiene `tb_empleados.recibe_comision = true`**: con `false` (la dueña) la línea se guarda con su `id_empleado`, pero sin comisión.
4. Emite el DTE (correlativo con bloqueo, firma, transmisión; MODELO_DTE.md). En `cuerpoDocumento[].codigo` va el código del producto o del servicio (1.11); un servicio sin código va con `null`, nunca `""`. **`ivaItem` de la factura (13 dic, commit 750dcec):** si el IVA de la línea redondeado a 2 decimales da 0 (líneas de $0.04 o menos), va el IVA exacto con 8 decimales (`0.00115044` por $0.01); Hacienda rechazaba la factura de un centavo con "El iva calculado es diferente al proporcionado". Las demás líneas no cambian; la pantalla no muestra `ivaItem`. **DUI del receptor en la factura (10 dic, probado en el ambiente de pruebas):** si la clienta tiene DUI, va con `tipoDocumento` `13` y `numDocumento` de **9 dígitos sin guion** (`071478420`). Es el único formato que Hacienda aceptó sin observación: con `13` y guion (`07147842-0`) lo rechaza por formato, y como NIT `36` lo acepta pero con "VALOR NO VALIDO" (así se hizo del 7 al 10 dic). `tb_dtes` guarda lo mismo. En Clientes, en el formulario de corregir y reenviar y en el solicitante de la anulación se escribe con guion (`13`); la API le quita el guion. En la anulación, el responsable y el solicitante van con `13` y con guion. La pantalla lo muestra como DUI con guion (también los `36` de 9 dígitos de antes). Render: `HACIENDA_DUI_COMO_NIT` en `false` o sin definir. Si Hacienda no responde, queda en contingencia: la venta igual se cobra. **Mientras no se transmita de verdad** (sin emisor, certificado o credenciales de Hacienda), el DTE queda `PENDIENTE` con `selloRecibido` y `fhProcesamiento` en `null`; nunca `PROCESADO` sin un sello real (2 dic).
5. Con `idCita`: guarda `tb_ventas.id_cita` y pone la cita en `ATENDIDA`, en la misma transacción.
6. Bitácora (los módulos de la tabla de "Bitácora", que son los que filtra la pantalla): `VENTAS` · `COBRAR`; y con la respuesta de Hacienda, `HACIENDA` · `ACEPTADO`, `RECHAZADO` o `CONTINGENCIA`.

**201:**
```json
{ "idVenta": 158, "tipoDte": "01", "subtotalSinIva": 48.67, "iva": 6.33, "descuento": 5.00, "total": 55.00, "cambio": 5.00,
  "dte": { "idDte": 158, "tipoDte": "01", "numeroControl": "DTE-01-M001P001-000000000000158", "codigoGeneracion": "8F2C…", "estado": "PROCESADO",
           "selloRecibido": "2026B5C8…", "fecEmi": "2026-11-29", "horEmi": "10:42:15" } }
```
Errores: 400 con `campos` (`lineas` = el arreglo `detalle` del cuerpo, `empleado-<i>`, `cliente` (también si la clienta tiene guardado un DUI que no pasa el verificador, 8 dic), `descuento`, `motivoDescuento`, `pago-<i>` por cada pago con error, `pagos` si no suman el total; `<i>` = posición en el arreglo, desde 0); 409 `CAJA_CERRADA`; 409 `STOCK_INSUFICIENTE`; 409 `CITA_COBRADA` · `ESTADO_INVALIDO` (con `idCita`). Desde la 1.17: 400 `campos.descuento-<i>` si el descuento de la línea no cumple la regla, y 409 `PROMOCION_NO_VIGENTE` (el Punto de venta vuelve a pedir las promociones y muestra el total nuevo antes de cobrar).

## Agenda (`tb_citas`, `tb_cita_servicios`, vista `v_citas`, `tb_horarios`, `tb_horarios_empleado`)

Pantalla `agenda.html` (vista por día; `?fecha=2026-11-30`, `?idCliente=5` abre "Nueva cita" con esa clienta, lo usa Clientes). Roles: **Administradora y Recepción** todo; **Auditor** solo `GET`; los demás, 403. Interruptor del frontend: `DATOS_PRUEBA.agenda`. Cálculos y validaciones del frontend: `js/utils/agenda.js` (el backend repite las reglas y es el que vale).

Horas: instantes ISO con la zona de El Salvador (`2026-11-30T09:00:00-06:00`). Fuera por ahora: vista de semana o mes, bloqueos (almuerzo, permisos: no tienen tabla), recordatorios por WhatsApp.

### `GET /api/agenda?fecha=2026-11-30`
Todo lo del día en una llamada:
```json
{
  "fecha": "2026-11-30",
  "horario": { "abierto": true, "horaAbre": "08:00", "horaCierra": "18:00" },
  "estilistas": [
    { "idEmpleado": 1, "nombre": "Karla Méndez", "especialidades": [1, 2, 3],
      "bloques": [ { "horaInicio": "08:00", "horaFin": "12:00" }, { "horaInicio": "13:00", "horaFin": "17:00" } ] }
  ],
  "citas": [
    { "idCita": 318, "estado": "AGENDADA", "notas": null, "idVenta": null,
      "cliente": { "idCliente": 1, "nombre": "Carmen", "apellido": "Aguilar", "telefono": "7000-0012", "alergias": "Sensible al amoníaco." },
      "inicio": "2026-11-30T09:00:00-06:00", "fin": "2026-11-30T11:00:00-06:00",
      "servicios": [
        { "idCitaServicio": 501, "idServicio": 7, "nombreServicio": "Tinte de raíz", "precio": 45.00, "idEmpleado": 1, "empleado": "Karla Méndez",
          "inicio": "2026-11-30T09:00:00-06:00", "fin": "2026-11-30T10:30:00-06:00" },
        { "idCitaServicio": 502, "idServicio": 12, "nombreServicio": "Manicure", "precio": 10.00, "idEmpleado": null, "empleado": null,
          "inicio": "2026-11-30T10:30:00-06:00", "fin": "2026-11-30T11:15:00-06:00" }
      ] }
  ]
}
```
- `horario`: la fila de `tb_horarios` de ese día de la semana (`abierto: false` y horas `null` si cierra).
- `estilistas`: empleadas activas (sin `fecha_baja`) con bloques en `tb_horarios_empleado` ese día; `especialidades` = sus `id_especialidad`. Orden por nombre.
- `citas`: todas las del día, **también las canceladas** (la pantalla las cuenta aparte). `inicio`/`fin` = `v_citas`. `idVenta` = la venta que la cobró. `precio` = el del catálogo hoy (informativo: el cobro usa el del POS).

### `GET /api/citas/{id}`
Una cita con la misma forma que en `citas` de arriba. La usa el POS para "Cobrar cita". 404 si no existe.

### `POST /api/citas`
```json
{ "idCliente": 1, "notas": "Trae foto del color",
  "servicios": [
    { "idServicio": 7, "idEmpleado": 1, "inicio": "2026-11-30T09:00:00-06:00", "fin": "2026-11-30T10:30:00-06:00" },
    { "idServicio": 12, "idEmpleado": null, "inicio": "2026-11-30T10:30:00-06:00", "fin": "2026-11-30T11:15:00-06:00" }
  ] }
```
→ **201** con la cita. `fin` lo calcula el frontend con la duración que escribió la recepcionista (la del catálogo solo se sugiere).

| Campo | Regla (clave de `campos` en el 400) |
|---|---|
| `idCliente` | obligatorio, cliente activo (`cliente`) |
| `servicios` | al menos uno (`servicios`); cada uno con `idServicio` activo (`servicio-<i>`) |
| `inicio` · `fin` | mismo día; dentro del horario del salón de ese día (`inicio-<i>`); duración de 5 a 600 minutos (`duracion-<i>`) |
| `idEmpleado` | opcional (`null` = "sin asignar"). Si viene: activa, con la especialidad del servicio y con un bloque de `tb_horarios_empleado` que cubra todo el tramo (`empleado-<i>`) |
| `notas` | opcional, hasta 300 |

Choques: si una estilista ya tiene otro servicio activo que se cruza (el `exclude using gist` de `tb_cita_servicios` lo impide igual), **409 `HORARIO_OCUPADO`** con `campos: { "empleado-<i>": "Karla ya tiene a Carmen Aguilar de 9:00 a 10:30." }`. Dos servicios de la misma cita con la misma estilista tampoco se pueden cruzar. Los tramos que solo se tocan (uno termina 10:30 y el otro empieza 10:30) no chocan. Bitácora: `AGENDA` · `CREAR`.

### `PUT /api/citas/{id}`
Reprogramar: el mismo cuerpo que el POST (reemplaza los servicios de la cita; la clienta puede cambiar). Solo si está `AGENDADA` (409 `ESTADO_INVALIDO` si no). Mismos 400 y 409; el choque no cuenta los servicios de la misma cita. Bitácora: `AGENDA` · `MOVER` (con `datosAntes`/`datosDespues` de los tramos).

### `PATCH /api/citas/{id}/estado`
`{ "estado": "EN_CURSO" }` → **200** con la cita.

| De | A | En pantalla |
|---|---|---|
| `AGENDADA` | `EN_CURSO` | "Llegó" (solo el mismo día de la cita; otro día, 409 `ESTADO_INVALIDO`) |
| `AGENDADA` | `NO_VINO` | "No se presentó" (el horario **sigue** ocupado; no antes del día de la cita, 409 `ESTADO_INVALIDO`) |
| `AGENDADA` · `EN_CURSO` | `CANCELADA` | "Cancelar" (el trigger `tg_cita_estado` pone `activo = false` y libera el horario) |

`ATENDIDA` no se pone aquí: la pone el cobro (`POST /api/ventas` con `idCita`). Otra transición: 409 `ESTADO_INVALIDO`. Bitácora: `AGENDA` · `EDITAR` (`CANCELAR` si cancela).

## Reportes de ventas (`tb_ventas`, `tb_detalle_ventas`, `tb_pagos`, `tb_reembolsos`, `tb_horarios`)

Pantalla `reportes.html` (`?vista=resumen|contador&mes=2026-11`). Roles: **Administradora, Contador y Auditor** (recepción no; los demás, 403). Interruptor del frontend: `DATOS_PRUEBA.reportes`. La vista "Para el contador" solo enlaza las pantallas que ya tienen su Excel e impresión (libros de IVA, registro de inventarios, inventario físico, reportes contables): no llama endpoints propios. Los cálculos de la pantalla (comparación, porcentajes, Excel) están en `js/utils/reportesVentas.js`.

### `GET /api/reportes/ventas?desde=2026-11-01&hasta=2026-11-30`
Todo el resumen en una llamada (fechas en hora de El Salvador, `hasta` incluido):
```json
{
  "desde": "2026-11-01", "hasta": "2026-11-30",
  "ventas": 5945.60, "servicios": 4825.10, "productos": 1120.50, "reembolsos": 0.00,
  "gananciaProductos": 479.19, "numeroVentas": 96, "ticketPromedio": 61.93,
  "comparacion": { "desde": "2026-10-01", "hasta": "2026-10-30", "ventas": 5505.18 },
  "porDia": [ { "fecha": "2026-11-01", "total": 0.00, "abierto": false }, { "fecha": "2026-11-02", "total": 214.50, "abierto": true } ],
  "formasPago": [ { "idFormaPago": 1, "nombre": "Efectivo", "monto": 3100.00 }, { "idFormaPago": 2, "nombre": "Tarjeta de débito", "monto": 1950.60 } ],
  "porPersona": [ { "idEmpleado": 1, "nombre": "Karla Méndez", "servicios": 38, "montoServicios": 1520.00, "productos": 6, "montoProductos": 140.00 } ],
  "masVendidos": {
    "servicios": [ { "idServicio": 7, "nombre": "Tinte de raíz", "veces": 22, "monto": 990.00 } ],
    "productos": [ { "idProducto": 3, "nombre": "Shampoo sin sulfatos", "veces": 14, "monto": 210.00 } ]
  }
}
```
| Campo | Cómo se calcula (solo ventas `COBRADA`; las `ANULADA` no cuentan en nada) |
|---|---|
| `servicios` · `productos` | Σ (`subtotal_sin_iva` + `iva`) de las líneas de cada tipo: el neto con IVA, ya con su parte del descuento |
| `reembolsos` | Σ `tb_reembolsos.monto` con `creado_en` en el rango (netea las notas de crédito e invalidaciones con devolución) |
| `ventas` | `servicios` + `productos` − `reembolsos` (ventas netas, MODELO_DATOS.md → "los reportes de ventas netas restan `tb_reembolsos`") |
| `gananciaProductos` | Σ (`subtotal_sin_iva` − `costo_peps`) de las líneas de producto (`costo_peps` = costo total de los lotes que consumió la línea) |
| `numeroVentas` · `ticketPromedio` | cuántas ventas; (`servicios` + `productos`) ÷ `numeroVentas` a 2 decimales (0 si no hubo) |
| `comparacion` | el mismo tramo de días del mes anterior, recortado al último día si no existe (31 mar → 28 feb), con su `ventas` calculado igual. Misma regla que `periodoComparacion` del frontend |
| `porDia` | **todos** los días del rango, también los de total 0; `total` = Σ `tb_ventas.total` de ese día; `abierto` = `tb_horarios` de ese día de la semana. **A propósito no resta los reembolsos**: la gráfica muestra lo cobrado cada día (un reembolso no es una venta de ese día y daría barras negativas). Por eso Σ `porDia.total` − `reembolsos` = `ventas` |
| `formasPago` | Σ `tb_pagos.monto` por forma, solo las que tienen monto; mayor primero |
| `porPersona` | por `tb_detalle_ventas.id_empleado`: cuántas líneas (`servicios`) y Σ `cantidad` (`productos`), con su monto neto con IVA; mayor `montoServicios` primero. Incluye a quien no recibe comisión (Ligia) |
| `masVendidos` | top 5 por monto; `veces` = Σ `cantidad` |

Errores: 400 con `campos.desde` / `campos.hasta` (fecha inválida, `desde` después de `hasta`, más de 366 días). Montos con 2 decimales.

## Facturación (`tb_dtes`, `tb_dtes_invalidaciones`, `tb_contingencias`, `tb_nc_detalle`, `tb_reembolsos`, `tb_dtes_transmisiones`)

Pantallas `facturacion.html` (`?fecha=2026-12-12`, `?id=412` abre el detalle, `?buscar=`) y `dte-imprimir.html?id=412` (la hoja impresa con el QR). Interruptor del frontend: `DATOS_PRUEBA.facturacion`. Cálculos y validaciones del frontend: `js/utils/dte.js` (el backend repite las reglas y es el que vale). Reglas de Hacienda y columnas: `MODELO_DTE.md`.

**Roles:** los cuatro hacen `GET`. **Administradora:** todo, menos anular. **Recepción:** anula, reenvía el correo, corrige y reenvía un rechazado y reintenta la contingencia. **Contador (25 dic, respuesta del salón):** todo, menos anular: nota de crédito, correo, reenviar, emitir de nuevo y reintentar la contingencia. **Auditor:** solo consulta, imprime y descarga el JSON. **Anular: solo Recepción** (respuesta del salón, 2 dic: la recepcionista es quien dio su nombre y DUI y la única que anula; 403 a los demás, también a la Administradora). **Emitir notas de crédito: la Administradora y el Contador** (403 a los demás).

**Lo que hace el backend solo, sin pantalla:** transmitir, reintentar cuando Hacienda no responde, mandar el evento de contingencia y el lote, y mandar el correo con el PDF y el JSON al emitir. El PDF del correo lleva los mismos campos que la hoja impresa del frontend (`js/controllersWeb/dteImprimirController.js`).

### `GET /api/dtes?fecha=2026-12-12` · `GET /api/dtes?desde=2026-12-01&hasta=2026-12-12` · `GET /api/dtes?buscar=aguilar`
Con `fecha`: los documentos de ese día (por `fec_emi`), más reciente primero. **Con `desde` + `hasta` (10 dic):** los de esos días, los dos incluidos, más reciente primero; la pantalla pide como máximo 31 días (la lista no se pagina). 400 con `campos.desde` / `campos.hasta` si falta una, `desde` es después de `hasta` o son más de 31 días. La respuesta repite **`desde` y `hasta`** (con `fecha` = un día también vienen, iguales; con `buscar` van `null`): el frontend los compara para saber que se filtró el rango. Con `buscar` (3 letras o más): nombre del receptor, número de control o código de generación, de cualquier día, máximo 50, más reciente primero; `fecha` va `null`.
```json
{
  "fecha": "2026-12-12", "desde": "2026-12-12", "hasta": "2026-12-12",
  "documentos": [
    { "idDte": 412, "tipoDte": "01", "numeroControl": "DTE-01-M001P001-000000000000412", "codigoGeneracion": "7C3E9A21-4B8D-4F6A-9E2C-1D5B8A0F3E64",
      "estado": "PROCESADO", "fecEmi": "2026-12-12", "horEmi": "14:04:10", "receptorNombre": "Carmen Aguilar", "totalPagar": 91.00,
      "idVenta": 158, "idDteRelacionado": null }
  ],
  "hacienda": { "enLinea": false, "ultimoIntento": "2026-12-12T14:08:00-06:00", "proximoIntento": "2026-12-12T14:12:00-06:00" },
  "contingencia": { "inicio": "2026-12-12T13:20:00-06:00", "fin": null, "tipoContingencia": 1, "motivo": null, "documentos": 3, "total": 144.00,
                    "eventoRecibido": null, "venceEvento": null, "venceLote": null },
  "rechazados": [
    { "idDte": 409, "…": "lo mismo que en documentos", "descripcionMsg": "El correo del receptor no tiene un formato válido",
      "observaciones": ["receptor.correo: formato inválido"], "rechazadoEn": "2026-12-12T13:31:40-06:00", "corregirHasta": "2026-12-13T13:31:40-06:00" }
  ]
}
```
| Campo | De dónde sale |
|---|---|
| `estado` | `tb_dtes.estado`: `PENDIENTE`, `PROCESADO` (aceptado), `RECHAZADO`, `CONTINGENCIA`, `INVALIDADO` |
| `receptorNombre` | `tb_dtes.receptor_nombre`; `null` = consumidor final sin datos |
| `hacienda` | el último intento contra Hacienda (`tb_dtes_transmisiones`) y cuándo será el próximo reintento automático |
| `contingencia` | la contingencia abierta (`tb_contingencias` sin lote completo) o `null`. `fin` = cuándo volvió la conexión. **`venceEvento` = `fin` + 24 h** (`null` mientras no vuelva). `eventoRecibido` = `fh_recepcion` del sello del evento. **`venceLote` = `eventoRecibido` + 72 h** (Normativa V2.0, Cuadro 7 y 13.2.2) |
| `rechazados` | todos los `RECHAZADO` que siguen sin corregir, de cualquier día, con la respuesta de Hacienda (`tb_dtes_transmisiones.descripcion_msg` y `observaciones`). **`corregirHasta` = rechazo + 24 h** (Normativa V2.0, regla 10). **Los vencidos siguen en la lista** hasta que se emita el documento nuevo (`emitir-nuevo`) y después salen solos; la pantalla compara `corregirHasta` con la hora para cambiar «Corregir y reenviar» por «Emitir nuevo» |

### `GET /api/dtes/{id}`
Un documento con todo lo que pide el panel y la hoja impresa: lo de la lista más
```json
{
  "idCliente": 1, "ambiente": "00", "selloRecibido": "2026B41F8C0D6E2A4B9C7F1E3D5A8B0C6E2F1A3B", "fhProcesamiento": "2026-12-12T14:04:12-06:00",
  "receptorCorreo": "carmen.prueba@ejemplo.com", "correoEnviadoEn": "2026-12-12T14:04:20-06:00", "cobradoPor": "Recepción",
  "totalGravada": 91.00, "totalIva": 10.47, "ivaRetenido": 0,
  "lineas": [ { "idDetalleVenta": 801, "tipo": "SERVICIO", "descripcion": "Keratina", "cantidad": 1, "precioUni": 60.00, "montoDescu": 0,
                "venta": 60.00, "empleado": "Karla Méndez", "acreditada": 0 } ],
  "pagos": [ { "idFormaPago": 3, "nombre": "Tarjeta de crédito", "monto": 91.00, "pideReferencia": true } ],
  "anulacion": { "hasta": "2027-03-12", "bloqueo": null },
  "notaCredito": null,
  "notasCredito": [],
  "relacionado": null,
  "invalidacion": null,
  "reemplazaA": null,
  "emitidoDeNuevo": null,
  "rechazo": null,
  "responsable": { "nombre": "Ligia Manzano", "tipoDocumento": "13", "numDocumento": "00000000-0" },
  "ubicacion": { "emisor": "San Salvador Centro, San Salvador, San Salvador", "receptor": null },
  "json": { "identificacion": { "version": 2, "ambiente": "00", "tipoDte": "01", "…": "…" }, "emisor": { "…": "…" }, "receptor": { "…": "…" },
            "otrosDocumentos": null, "ventaTercero": null, "cuerpoDocumento": [ "…" ], "resumen": { "…": "…" }, "apendice": null,
            "firmaElectronica": "eyJhbGciOi…", "selloRecibido": "2026B41F…" }
}
```
| Campo | Regla |
|---|---|
| `idCliente` | `tb_dtes.id_cliente` (`null` = consumidor final sin ficha). El reemplazo de una anulación tipo 1 tiene que ser otra clienta |
| `totalGravada`, `totalIva`, `ivaRetenido` | columnas de `tb_dtes`. En factura `totalGravada` incluye el IVA; en CCF y NC no |
| `lineas` | `cuerpoDocumento` del JSON más `tb_detalle_ventas` (`id_detalle_venta`, `id_empleado` → `empleado`). En la NC, sus líneas de `tb_nc_detalle`. `precioUni` y `venta` como en el DTE: con IVA en factura, sin IVA en CCF y NC. **`acreditada`** (solo CCF): Σ `tb_nc_detalle.cantidad` de sus NC que no estén `INVALIDADO` ni `RECHAZADO` |
| `pagos` | `tb_pagos` de la venta con su forma (`pide_referencia`); `[]` en la NC |
| `anulacion.hasta` | **factura: 3 meses desde la fecha del sello; CCF y NC: el 10.º día hábil del mes siguiente al del sello** (días hábiles = lunes a viernes sin asuetos, Semana Santa incluida). **La API los calcula, sin tabla:** los asuetos nacionales del art. 190 del Código de Trabajo (1 ene, jueves y viernes santos, 1 may, 10 may, 17 jun, 6 ago, 15 sep, 2 nov, 25 dic), con la Semana Santa sacada de la fecha de Pascua. Si faltara algún asueto (por ejemplo, las fiestas locales de agosto), el plazo calculado cae antes que el real, nunca después: el salón tiene menos tiempo, pero nunca anula fuera de plazo. `null` si no tiene sello |
| `anulacion.bloqueo` | `FUERA_DE_PLAZO` · `TIENE_NC` (CCF con una NC `PROCESADO` o `CONTINGENCIA`) · `SIN_SELLO` (no está `PROCESADO`) · `ANULADO` (ya hay una invalidación viva, `ux_invalidacion_viva`) · `NOTA_CREDITO` (la NC no se anula desde la pantalla, por ahora) · `null` si se puede |
| `notaCredito` | solo en CCF: `hasta` = **fecha de emisión del CCF + 3 meses** (Normativa V2.0, Anexo IV); `bloqueo`: `FUERA_DE_PLAZO`, `SIN_SELLO`, `ANULADO`, `TODO_ACREDITADO` o `null` |
| `notasCredito` | solo en CCF: sus NC (`id_dte_relacionado`) con `idDte`, `numeroControl`, `estado`, `fecEmi`, `totalPagar` |
| `relacionado` | solo en NC: el CCF que corrige (`idDte`, `tipoDte`, `numeroControl`, `codigoGeneracion`, `fecEmi`) |
| `invalidacion` | la invalidación más reciente (`tb_dtes_invalidaciones`): `tipoAnulacion`, `motivo`, `estado`, `fecha` (`creado_en`), `responsable` y `solicitante` (nombres), `reemplazo` (`id_dte_reemplazo` → `idDte`, `numeroControl`) |
| `reemplazaA` | en un documento de reemplazo: el que reemplazó (la invalidación cuyo `id_dte_reemplazo` es este), o el rechazado vencido del que salió con `emitir-nuevo` (10 dic) → `idDte`, `numeroControl` |
| `emitidoDeNuevo` | en un rechazado vencido: el documento nuevo que se emitió para su venta con `emitir-nuevo` (`idDte`, `numeroControl`), o `null`. Sigue `RECHAZADO` (nunca tuvo sello), pero ya no sale en `rechazados` |
| `rechazo` | si está `RECHAZADO`: `descripcionMsg`, `observaciones`, `rechazadoEn`, `corregirHasta` |
| `responsable` | **el usuario que consulta**: nombre, tipo y número de documento de su empleado (`tb_empleados` por `id_usuario`). Es lo que va en `motivo.*Responsable` del evento de invalidación. `null` si su usuario no es un empleado con documento (entonces no puede anular) |
| `ubicacion` | distrito, municipio y departamento del emisor y del receptor en palabras (el JSON solo trae los códigos CAT-012/013) |
| `json` | el documento **como se le entrega a la clienta**: `json_dte` más `firmaElectronica` (el JWS de `dte_firmado`) y `selloRecibido`. Es lo que baja "Descargar JSON" y lo que lee la hoja impresa |

### `POST /api/dtes/{id}/invalidar` (solo Recepción)
```json
{ "tipoAnulacion": 2, "motivo": "Cobro duplicado: la tarjeta se pasó dos veces.",
  "solicitante": { "nombre": "Carmen Aguilar", "tipoDocumento": "13", "numDocumento": "00000001-8" },
  "idClienteReemplazo": null,
  "reembolsos": [ { "idFormaPago": 3, "monto": 91.00, "referencia": "Anulación voucher 004512" } ] }
```
- **`tipoAnulacion` 1 o 2** (CAT-024). El 3 no se usa: si cambió el servicio, se anula con 2 y se hace una venta nueva.
- **Tipo 1, "Error en los datos de la clienta":** `idClienteReemplazo` = la clienta correcta (`null` = consumidor final sin datos, solo en factura; en CCF tiene que tener NIT y NRC). La API **emite primero el reemplazo** (mismo tipo, misma venta y mismas líneas, otro receptor), espera su sello y después manda la invalidación con `codigoGeneracionR` = el código del reemplazo y `tb_dtes_invalidaciones.id_dte_reemplazo`. La venta sigue `COBRADA`; no se toca inventario, comisiones ni dinero. `reembolsos` va vacío. Si la invalidación falla después de emitir el reemplazo, al reintentar se usa ese mismo reemplazo (el de la última invalidación `RECHAZADO` del documento), no se emite otro.
- **Tipo 2, "Se deshizo la venta":** `codigoGeneracionR` = `null`. Con el sello del evento, en una transacción: `tb_ventas.estado = 'ANULADA'` con `motivo_anulacion`; los productos regresan a su lote (`DEVOLUCION_*` en el kardex); comisiones negativas (`tb_comisiones`); y `tb_reembolsos` con `id_invalidacion`, **una fila por forma de pago, por el mismo monto que se pagó con ella** (el frontend los manda así), `referencia` obligatoria si la forma la pide, `id_caja` = la caja abierta (409 `CAJA_CERRADA` si no hay). El efectivo devuelto se resta del `efectivoEsperado` de esa caja.
- **Siempre:** `motivo` de 5 a 200 caracteres (va en `motivo.motivoAnulacion`); `solicitante` completo (los 3 campos de `motivo.*Solicita` son obligatorios; en una factura sin receptor, `documento.tipoDocumento`/`numDocumento`/`nombre` del evento van `null`); si el solicitante es DUI (`13`), con su dígito verificador como en Clientes (400 `campos.solicitante-numero`); `responsable` del usuario (ver arriba). Fecha del evento: en CCF y NC, **la misma fecha de generación del documento** (Manual Funcional V2.0, cap. VII).
- El documento pasa a `INVALIDADO` solo cuando el evento recibe su sello.

**200:** el `Detalle` del documento anulado (con `invalidacion` y, en tipo 1, `invalidacion.reemplazo`).
Errores: 400 con `campos` (`motivo`, `solicitante-nombre`, `solicitante-tipo`, `solicitante-numero`, `cliente`, `reembolso-<i>`); 403 si no es Recepción o no tiene `responsable`; 409 `FUERA_DE_PLAZO`, `TIENE_NC` (primero se anula la NC), `ESTADO_INVALIDO` (sin sello, ya anulado o es una NC), `CAJA_CERRADA`, `EMISOR_FALTANTE` (falta `codEstableMH` o `codPuntoVentaMH` en Configuración → Negocio), `RECHAZADO_MH` (Hacienda rechazó el evento: `mensaje` y `observaciones`; el documento sigue vigente); 503 `HACIENDA_SIN_RESPUESTA` (no se anuló nada; se reintenta).

### `POST /api/dtes/{id}/nota-credito` (Administradora y Contador; `{id}` = el CCF)
```json
{ "motivo": "Una invitada canceló su peinado.",
  "lineas": [ { "idDetalleVenta": 822, "cantidad": 1 } ],
  "reembolso": { "idFormaPago": 4, "referencia": "Transferencia 88812" } }
```
- Solo sobre un **CCF `PROCESADO`**, **dentro de 3 meses desde su fecha de emisión** (409 `FUERA_DE_PLAZO`; Normativa V2.0, Anexo IV). Nunca sobre una factura (la factura se corrige anulándola).
- Por línea: `cantidad` entera, de 1 a lo vendido − lo ya acreditado (400 `linea-<i>`). Monto sin IVA = `venta` de la línea × cantidad ÷ cantidad vendida, a 2 decimales; **IVA = 13 % del subtotal**; total = subtotal + IVA. Puede ser parcial.
- JSON `fe-nc-v4`, versión 4: **`totalIva` va en `0` en cada línea de `cuerpoDocumento` y en `resumen`; el IVA va solo en `resumen.tributos` (código `20`)** (11 dic, commit f1d6f26: con el IVA en `totalIva` Hacienda la rechazaba con "[resumen.totalIva] CALCULO INCORRECTO"; así la aceptó con sello, …0042). `montoTotalOperacion` y `totalPagar` siguen siendo gravada + IVA. «Reenviar a Hacienda» corrige solas las NC emitidas con el formato anterior. `tb_dtes.total_iva` y el `totalIva` del detalle de la API siguen con el IVA (libros de IVA y pantalla). `documentoRelacionado` = `[{ "tipoDocumento": "03", "tipoGeneracion": 2, "numeroDocumento": <código de generación del CCF>, "fechaEmision": <fecEmi del CCF> }]`; cada línea repite ese código en `cuerpoDocumento[].numeroDocumento`; `motivo` va en `resumen.observaciones` (los esquemas de 2026 ya no tienen `extension`); el receptor va con `tipoDocumento` `36` y `numDocumento` = NIT (no `nit`, como en el CCF); `identificacion.fusion` = `null`. El número de control sale del mismo consecutivo que las facturas.
- En la misma transacción: `tb_dtes` (`tipo_dte = '05'`, `id_dte_relacionado`, `id_venta` nulo), `tb_nc_detalle`, productos de vuelta a su lote (`DEVOLUCION_NC`), comisión negativa proporcional y **un** `tb_reembolsos` con `id_dte_nc` por el total, con la forma elegida (una de las de la venta), `referencia` si la pide y la caja abierta (409 `CAJA_CERRADA`).
- Mientras la NC esté vigente, el CCF no se puede anular (`anulacion.bloqueo = TIENE_NC`).

**201:** el `Detalle` de la NC. Errores: 400 con `campos` (`motivo` de 5 a 3000, `lineas` si no hay ninguna, `linea-<i>`, `reembolso`); 409 `FUERA_DE_PLAZO`, `ESTADO_INVALIDO`, `CAJA_CERRADA`. Si Hacienda no responde, la NC queda en `CONTINGENCIA`, como una factura.

### `POST /api/dtes/{id}/correo` (Administradora, Recepción y Contador)
`{ "correo": null }` manda el PDF y el JSON al `receptorCorreo`; con un correo, a ese (consumidor final que lo pide en el momento; no cambia el DTE). Adjuntos: `<numeroControl>.pdf` (hoja carta, mismos campos y orden que `dte-imprimir.html?formato=carta`, con el QR a la consulta pública y el aviso de documento de prueba en ambiente 00; el DUI, tanto el de tipo 13 como el que va como NIT de 9 dígitos, sale como "DUI" con guion; API commit 7eae72d) y `<codigoGeneracion>.json`. Texto corto, sin publicidad (Normativa), con el enlace de consulta de Hacienda. **200:** `{ "correoEnviadoEn": "2026-12-12T15:02:00-06:00", "correo": "c…@gmail.com" }` y guarda `tb_dtes.correo_enviado_en`. Errores: 400 `campos.correo` (formato o falta); 409 `ESTADO_INVALIDO` (solo se mandan `PROCESADO` y `CONTINGENCIA`: `RECHAZADO`, `PENDIENTE` e `INVALIDADO` no); 503 `CORREO_NO_DISPONIBLE` (el servidor de correo no está configurado o no aceptó el envío; la pantalla muestra el `mensaje`). API: commit 642f784 (Katherine, 8 dic).

**Envío automático (8 dic):** al cobrar, al emitir una NC y al reenviar, si Hacienda acepta el documento y la clienta tiene correo, la API lo manda sola en segundo plano; la respuesta no espera al correo y, si falla, queda el botón. Los que salen de contingencia por lote todavía no se mandan solos (van con el botón).

**Render:** el salón está en el plan Starter (11 dic): la API no se duerme y puede mandar correos. Variables: `MAIL_HOST=smtp.gmail.com`, `MAIL_PUERTO=587`, `MAIL_USUARIO=lhsalonsv@gmail.com` y `MAIL_CLAVE` (contraseña de aplicación de Gmail). Con Gmail no se usa `MAIL_REMITENTE`: el remitente tiene que ser la misma cuenta. El 503 `CORREO_NO_DISPONIBLE` queda solo para cuando Gmail rechaza un envío.

### `POST /api/dtes/{id}/reenviar` (Administradora, Recepción y Contador; solo `RECHAZADO`)
```json
{ "receptor": { "nombre": "Ana Ramírez", "tipoDocumento": "13", "numDocumento": "00000005-0", "correo": "ana.prueba@ejemplo.com" } }
```
El DUI se manda como en Clientes (`13` y con guion): la API lo manda con `13` y 9 dígitos sin guion (ver "DUI del receptor en la factura" en Punto de venta). Corrige los datos del receptor (o `"receptor": null` si el error era de otra cosa, por ejemplo del emisor, y ya se arregló en Configuración), vuelve a firmar. **Crédito fiscal y NC (QA 8 dic, hallazgo #14):** se corrige la ficha del cliente en Clientes (NIT, NRC, actividad, dirección) y se manda `{ "receptor": null }`: la API vuelve a leer la ficha y arma el receptor de nuevo; si a la ficha le falta algo, 400 `campos.cliente` ("Empresa no tiene razón social: complételos en Clientes."). La pantalla muestra un enlace a la ficha y el botón "Reenviar a Hacienda" (falta confirmar que la NC hace lo mismo). Luego firma y transmite **con el mismo código de generación** (Normativa V2.0, regla 10: dentro de 24 h) y el mismo número de control (la Normativa no lo dice; confirmarlo en las pruebas con Hacienda). **200:** el `Detalle`; puede volver a salir `RECHAZADO` con `rechazo` nuevo. En factura, nombre y documento del receptor son opcionales (consumidor final de menos de $25,000), pero tipo y número van juntos; en CCF y NC son obligatorios. Errores: 400 `receptor-nombre`, `receptor-tipo`, `receptor-numero`, `receptor-correo`; 409 `ESTADO_INVALIDO`; **409 `FUERA_DE_PLAZO`** si ya pasó `corregirHasta`: "Venció el plazo para corregir este documento (24 h)." (10 dic; antes salía `ESTADO_INVALIDO` con "anúlelo y emita uno nuevo", pero un rechazado no tiene sello y no se anula). Bitácora: `HACIENDA` · `REENVIAR`.

### `POST /api/dtes/{id}/emitir-nuevo` (Administradora, Recepción y Contador; solo `RECHAZADO` vencido) — 10 dic
Para un rechazado al que se le pasaron las 24 h: **emite un documento nuevo para la misma venta**, del mismo tipo y con las mismas líneas, con **otro código de generación y otro número de control**. El rechazado nunca tuvo validez fiscal, así que no se anula ni se toca la venta (la clienta pagó: la caja, el inventario y la comisión se quedan como están). `tb_dtes` no tiene un único por `id_venta`, así que no hace falta migración.

Solo **factura o CCF** (11 dic): una NC vencida responde 409, porque su devolución de inventario, la reversión de comisión y el reembolso ya quedaron ligados a ella y se repetirían; si pasa, se ve aparte.

Cuerpo: el mismo que `reenviar`. Con `{ "receptor": null }`, en CCF vuelve a leer la ficha del cliente y en factura deja el receptor que tenía; con `{ "receptor": { … } }` lo corrige con las mismas validaciones (`receptor-nombre`, `receptor-tipo`, `receptor-numero`, `receptor-correo`), y si a la ficha le falta algo, 400 `campos.cliente`. Firma, transmite y responde **201** con el `Detalle` **del nuevo** (`idDteRelacionado` y `reemplazaA` = el rechazado); el rechazado queda con `emitidoDeNuevo` y sale de `rechazados`, pero sigue en la lista del día como `RECHAZADO`. El nuevo puede salir `PROCESADO`, `CONTINGENCIA` o `RECHAZADO` (entonces se corrige con `reenviar`: es otro documento, con sus propias 24 h). El correo sale solo, igual que al cobrar.

Errores: los 400 de `reenviar`; **409 `EN_PLAZO`** si todavía no pasa `corregirHasta` ("Todavía está a tiempo de corregirlo: use «Corregir y reenviar»."); 409 `ESTADO_INVALIDO` si no está `RECHAZADO`, si es una NC o si ya se emitió el nuevo ("Ya se emitió de nuevo como DTE-…"); 404 si no existe. `reenviar` sobre un vencido: 409 `FUERA_DE_PLAZO` ("Venció el plazo para corregir este documento (24 h)."). Publicado en Render el 11 dic. Bitácora: `HACIENDA` · `EMITIR_NUEVO` (rechazado → nuevo). Pendiente de confirmar con Hacienda: que el número de control del rechazado pueda quedar sin usar.

### `POST /api/contingencia/reintentar` (Administradora, Recepción y Contador)
Fuerza el reintento que el backend hace solo. **200:** `{ "hacienda": …, "contingencia": … }` como en el `GET /api/dtes`. Si Hacienda respondió: manda el evento de contingencia (`/fesv/contingencia`, esquema v4, máximo 1000 DTE por evento, CAT-005) y después el lote; con cada sello, el DTE pasa a `PROCESADO`.

**Bitácora:** `ANULACIONES` · `ANULAR` (con tipo, motivo y reemplazo), `NOTA_CREDITO`; `HACIENDA` · `ACEPTADO`, `RECHAZADO`, `CONTINGENCIA`, `REENVIAR`, `EMITIR_NUEVO`.

**Fuera por ahora:** anular una nota de crédito desde la pantalla, la invalidación tipo 3, el evento de retorno (el salón no recibe devoluciones de clientas), la nota de débito, el informe técnico de una contingencia de más de 3 días y exportar la lista.

## Comisiones y planilla (`tb_planillas`, `tb_detalle_planillas`, `tb_planilla_ajustes`, `tb_comisiones`, `tb_prestaciones`, migración 1.16)

Entran **Administrador, Contador y Auditor**; Recepción recibe 403. El cálculo de referencia, con los casos de abajo como pruebas, está en `js/utils/planilla.js` y `tests/planilla.test.js`; las reglas (orden, 409), en `js/mocks/planilla.js`. Todo en `BigDecimal`, `HALF_UP`, y **se redondea a 2 decimales solo al final de cada renglón**.

### Cómo se calcula la quincena

Las quincenas van del **1 al 15** y del **16 al último día del mes** (la base no acepta otras).

| Renglón | Regla |
|---|---|
| `diasTrabajados` | 15 en toda quincena completa, también del 16 al 31 y del 16 al 28 de febrero. Si entró a media quincena se restan los días anteriores; si salió, los posteriores. El día 31 no cuenta |
| `salario` | `sueldo_base_mensual / 30 × días` |
| `vacacion` | `sueldo_base_mensual / 2 × 0.30`, solo si el ajuste tiene `conVacacion` |
| `comisiones` | suma de `tb_comisiones.monto` de la quincena (abajo) |
| `devengado` | `salario + vacacion + comisiones` |
| `isss` | `ISSS_EMPLEADO_PCT` × min(`devengado`, `ISSS_TOPE_MENSUAL / 2`). 0 si no tiene `numero_isss` |
| `afp` | `AFP_EMPLEADO_PCT` × `devengado`, sin tope. 0 si no tiene `afp_administradora` |
| `renta` | tabla quincenal sobre `devengado − isss − afp` |
| `liquido` | `devengado − isss − afp − renta − otrosDescuentos` |

**Tabla quincenal de renta** (Decreto 10/2025), fija en el código:

| Gravado | Retención |
|---|---|
| hasta 275.00 | 0 |
| 275.01 a 447.62 | 8.83 + 10 % de lo que pasa de 275.00 |
| 447.63 a 1,019.05 | 30.00 + 20 % de lo que pasa de 447.62 |
| desde 1,019.06 | 144.28 + 30 % de lo que pasa de 1,019.05 |

**Casos para probar** (montos inventados; las reglas se comprobaron aparte con una planilla real de la contadora):

| Sueldo | Vacación | Comisiones | Otros | Devengado | ISSS | AFP | Renta | Líquido |
|---|---|---|---|---|---|---|---|---|
| 408.80 | 0 | 0 | 0 | 204.40 | 6.13 | 14.82 | 0.00 | 183.45 |
| 600.00 | 0 | 0 | 15.00 | 300.00 | 9.00 | 21.75 | 0.00 | 254.25 |
| 600.00 | 90.00 | 40.00 | 0 | 430.00 | 12.90 | 31.18 | 19.92 | 366.00 |
| 600.00 | 0 | 250.00 | 0 | 550.00 | 15.00 (tope) | 39.88 | 39.50 | 455.62 |
| 500.00 | 0 | 90.00 | 0 | 340.00 | 10.20 | 24.65 | 11.85 | 293.30 |

En la segunda quincena de junio y de diciembre la renta lleva un **recálculo** que todavía no se programa (falta una respuesta del auditor): la pantalla lo avisa y la contadora escribe la renta en el ajuste.

**Qué comisiones entran.** En una quincena cerrada, las que tienen su `id_planilla`. En una abierta, las que tienen `id_planilla` nulo y `fecha` (hora de El Salvador) hasta el último día. Si la quincena es la que toca cerrar entran también las atrasadas (una anulación de algo ya pagado se descuenta ahí); si es una posterior, solo las de sus fechas.

**Quién sale.** Quien tiene `sueldo_base_mensual > 0` y al menos un día en la quincena, más quien ya salió y tiene comisiones pendientes a favor. La dueña (sueldo 0) no. Orden: por nombre.

### `GET /api/planillas/quincena?inicio=2026-12-01`

Sin `inicio`: la que toca cerrar si ya empezó; si nunca se ha cerrado ninguna, la de hoy. 400 con `campos.inicio` si no es 1 o 16, o si todavía no empieza. No guarda nada: mientras está abierta, los montos se calculan cada vez.

```json
{
  "idPlanilla": null, "inicio": "2026-12-01", "fin": "2026-12-15", "estado": "ABIERTA",
  "cerradaPor": null, "cerradaEn": null, "contabilizada": false, "reabrible": false,
  "porCerrar": "2026-12-01",
  "revision": { "facturasRechazadas": 1, "cajaAbierta": null },
  "emisor": { "nombre": "…", "nit": "…", "nrc": "…" },
  "empleados": [ {
    "idEmpleado": 1, "nombre": "Karla Méndez", "puesto": "Estilista", "sueldoBaseMensual": 408.80, "cotizaIsss": true,
    "serviciosSinIva": 747.77, "comisionServicios": 74.78, "productosVendidos": 3, "comisionProductos": 6.00,
    "diasSistema": 15, "diasTrabajados": 15, "salario": 204.40, "vacacion": 0.00, "comisiones": 80.78, "devengado": 285.18,
    "isss": 8.56, "afp": 20.68, "afpAdministradora": "CRECER", "renta": 0.00, "rentaSistema": 0.00, "rentaManual": false,
    "otrosDescuentos": 0.00, "liquido": 255.94, "ajuste": null
  } ],
  "totales": { "serviciosSinIva": 747.77, "comisionServicios": 74.78, "productosVendidos": 3, "comisionProductos": 6.00, "salario": 204.40, "vacacion": 0.00,
    "comisiones": 80.78, "devengado": 285.18, "isss": 8.56, "afp": 20.68, "renta": 0.00, "otrosDescuentos": 0.00, "liquido": 255.94 }
}
```

- `porCerrar`: el inicio de la quincena que sigue a la última cerrada, o `null` si no hay ninguna cerrada (entonces se puede empezar por cualquiera).
- `reabrible`: es la última cerrada y no está contabilizada. `cerradaPor`: nombre completo.
- `revision`: `facturasRechazadas` = DTE en `RECHAZADO` con `fec_emi` en la quincena; `cajaAbierta` = fecha de una caja abierta de esos días, o `null`. Solo avisan, no impiden cerrar.
- `diasSistema` y `rentaSistema`: lo que calcula el sistema aunque haya ajuste. `ajuste`: `{ diasTrabajados, conVacacion, otrosDescuentos, renta, motivo }` o `null`.
- `productosVendidos`: unidades; las de una reversión restan.
- Cerrada: los montos salen de `tb_detalle_planillas`, no se recalculan (`vacacion`, `renta_manual` y `motivo_ajuste` están ahí). El ajuste sigue en `tb_planilla_ajustes`.

### `GET /api/planillas/quincena/{inicio}/empleados/{idEmpleado}/comisiones`

Sus movimientos, del más nuevo al más viejo:

```json
[ { "idComision": 81, "fecha": "2026-12-01T11:40:00-06:00", "descripcion": "Tinte completo", "tipo": "SERVICIO", "motivo": "ANULACION",
    "cantidad": 1, "baseSinIva": -66.37, "porcentaje": 10, "monto": -6.64 } ]
```

`descripcion` y `cantidad` salen de `tb_detalle_ventas`.

### `PUT /api/planillas/quincena/{inicio}/empleados/{idEmpleado}`

`{ "diasTrabajados": null, "conVacacion": true, "otrosDescuentos": 11.00, "renta": null, "motivo": "Anticipo del 5 de diciembre" }` → 200 con la quincena completa, como el `GET`. Crea la fila `ABIERTA` de `tb_planillas` si no existe y guarda en `tb_planilla_ajustes`. Todo vacío (`null`, `false`, 0) borra el ajuste.

| Campo | Regla |
|---|---|
| `diasTrabajados` | entero de 0 a 15, o `null` (los calcula el sistema) |
| `otrosDescuentos` | ≥ 0, 2 decimales |
| `renta` | ≥ 0, 2 decimales, o `null` (la calcula el sistema) |
| `motivo` | hasta 150; obligatorio si cambia los días, los descuentos o la renta (la vacación sola no lo pide) |

409 `PLANILLA_CERRADA` si ya se cerró.

### `POST /api/planillas/quincena/{inicio}/cerrar`

`{ "totalLiquido": 895.09 }` (el que se ve en la pantalla) → 200 con la quincena cerrada. En **una transacción**, con la planilla bloqueada:

1. Calcular de nuevo. Si el total no es `totalLiquido` → 409 `PLANILLA_CAMBIO` y no se guarda nada (entró una venta o una anulación).
2. Insertar `tb_detalle_planillas` (con `afp_administradora` copiada).
3. Poner `id_planilla` a las comisiones que entraron.
4. Pasar `tb_planillas` a `CERRADA` con los totales, `cerrada_por` y `cerrada_en`.

**En ese orden**: la base rechaza cerrar si los totales o las comisiones no coinciden, y después ya no deja tocar nada de esa planilla. Otros 409: `PLANILLA_EN_ORDEN` (falta la anterior), `PLANILLA_VACIA`, `LIQUIDO_NEGATIVO` (a alguien los descuentos le pasan de lo devengado), `PLANILLA_CERRADA`.

### `POST /api/planillas/quincena/{inicio}/reabrir`

`{ "motivo": "Faltó un descuento" }` → 200 con la quincena abierta. Pasar `tb_planillas` a `ABIERTA` (totales y cierre en nulo), quitar `id_planilla` a sus comisiones y borrar el detalle; los ajustes se quedan. 400 sin motivo. 409 `REGLA_DE_LA_BASE` si no es la última cerrada o ya está contabilizada (lo decide el trigger).

### `GET /api/prestaciones?tipo=AGUINALDO&anio=2026`

`tipo`: `AGUINALDO` o `QUINCENA_25`. `anio`: el año en que se paga. Lo no pagado se calcula al pedirlo; lo pagado sale de `tb_prestaciones`.

```json
{ "tipo": "AGUINALDO", "anio": 2026, "corte": "2026-12-12", "pagoDesde": "2026-12-12", "pagoHasta": "2026-12-20", "emisor": { "…": "…" },
  "empleados": [ { "idEmpleado": 1, "nombre": "Karla Méndez", "puesto": "Estilista", "fechaIngreso": "2023-03-06", "sueldoBaseMensual": 408.80,
    "diasComputados": 365, "factor": 19, "completo": true, "monto": 258.91, "aplica": true, "estado": "CALCULADA", "fechaPago": null } ],
  "total": 258.91, "totalPendiente": 258.91 }
```

Salen quienes tienen sueldo y siguen en el salón después del `corte`. Sin comisiones, sin ISSS, AFP ni renta.

| | Aguinaldo | Quincena 25 |
|---|---|---|
| `corte` | 12 de diciembre | 14 de enero |
| Se paga | 12 al 20 de diciembre | 15 al 25 de enero |
| `factor` | días de salario: 15 (de 1 a 3 años), 19 (de 3 a 10), 21 (10 o más). Con menos de un año: `round(días × 15 / 365, 2)` | 0.5 |
| `diasComputados` | del ingreso al corte, sin contar el primero (365 o 366 si tiene el año) | del ingreso (o del 15 de enero anterior) al corte, contando los dos |
| `monto` | `sueldo / 30 × factor` | `sueldo / 2`; con menos de un año, `sueldo / 2 / 365 × días` |
| `aplica: false` | — | sueldo mayor de $1,500 (`monto` 0) |

Casos: 408.80 con 19 días → 258.91; 15 → 204.40; ingreso 2026-02-03 → 312 días, 12.82, **174.69**. Quincena 25 de 2027 con ingreso 2026-02-03 → 346 días, **193.76**. El aguinaldo no paga renta hasta dos salarios mínimos (817.60): si pasa, `exento_renta` va en `false` y la pantalla lo avisa.

### `POST /api/prestaciones`

`{ "tipo": "AGUINALDO", "anio": 2026, "fechaPago": "2026-12-16", "total": 872.11 }` → 200 con lo mismo que el `GET`. Inserta en `tb_prestaciones` una fila `PAGADA` por cada persona que falte. 400 `campos.fechaPago` si es antes de `pagoDesde` o después de hoy. 409 `PRESTACION_CAMBIO` si `total` no es el `totalPendiente` recalculado; 409 `PRESTACION_PAGADA` si no falta nadie.

**Bitácora:** `PLANILLA` · `AJUSTAR` (antes y después del ajuste), `CERRAR_QUINCENA`, `REABRIR_QUINCENA` (con el motivo), `PAGAR_PRESTACION`.

**Contabilidad:** no cambia nada en la API: `v_contable_lineas` ya lleva la vacación a su cuenta. `GET`/`PUT /api/contabilidad/configuracion` suma **`ctaVacaciones`** (`cta_vacaciones`, puede ir nula: entonces va a `ctaSueldos`). La pantalla la muestra cuando la API la mande.

**Fuera por ahora:** los aportes del salón, horas extras, la liquidación de quien se va, la partida del aguinaldo y de la Quincena 25 (la contadora la hace a mano) y el recálculo de renta de junio y diciembre.

## Siguientes endpoints

Se agregan aquí a medida que se programan las pantallas (agenda, facturación…). Para cada uno: método, ruta, cuerpo, respuesta y errores.
