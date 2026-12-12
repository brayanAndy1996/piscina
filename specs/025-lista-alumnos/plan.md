# 025 · Plan técnico

Dos entregas desde esta carpeta: **025a** (lista, filtros y acciones; criterios 1 a 24) y **025b** (vista por clase,
«Ver alumnos (N)» y asistencia del día del entrenador; criterios 25 a 40).

## Módulos afectados

### 025a

- `packages/contratos/src/lista-alumnos.ts` (nuevo) e `index.ts`: `consultaListaAlumnosSchema`, `alumnoDeLaListaSchema`,
  `claseDeLaListaSchema`, `listaAlumnosSchema`, `ALUMNOS_POR_PAGINA`, `PAGINA_MAXIMA_LISTA` y sus tipos.
- `backend/src/modulos/alumnos/`:
  - `alumnos.controller.ts`: `@Post('lista')`;
  - `lista.service.ts` (nuevo): `ListaDeAlumnosService.listar`;
  - `dominio/lista.ts` (nuevo, puro): coincidencia por nombre, filtros, orden y página;
  - `alumnos.module.ts`: registrar el servicio (importa lo que necesite de `mensualidades` y `configuracion`).
- `backend/src/comun/busqueda/normalizar.ts` (nuevo): `normalizarPalabra` y `escaparParaLike`, movidas desde
  `inscripciones/dominio/busqueda-solicitudes.ts`, que las reexporta para no tocar a sus llamadores ni a sus pruebas.
- `backend/test/integracion/panel-alumno/inventario-de-escrituras.test.ts` (protegida de la 011): solo
  `PERMITIDAS_AL_ALUMNO` y el caso del 403, si Bryan aprueba P-6 (criterio 2).
- `frontend/src/modulos/alumnos/`: `api.ts`, `hooks.ts`, `PaginaAlumnos.tsx` (reescrita), `FiltrosDeLaLista.tsx`,
  `FilaDeAlumno.tsx`, `AccionesDeLaFila.tsx`, `DialogosDeLaFila.tsx` (nuevos), `PaginaCarnetAlumno.tsx` (ids de sección,
  desplazamiento al `#`, enlace de vuelta) y sus pruebas (`Alumnos.test.tsx`, `Lista.test.tsx`).
- `frontend/src/componentes/MenuDeAcciones.tsx` (nuevo, genérico, componente propio, DR-15 de 021; hoy no hay ningún menú
  en `componentes/`) con su prueba.
- Secciones que reciben un `id` estable: `SeccionFicha`, `ProgresoParaRecepcion`, `SeccionMensualidad`,
  `SeccionUsoDeImagen`, `SeccionFotos`, `SeccionRecuperables`, `AsistenciaDelMes` (solo el atributo, sin otra lógica).
- `frontend/src/modulos/mensualidades/SeccionMensualidad.tsx`: extraer la lista «Cambiar horario» de las matrículas de M y
  M+1 (líneas ~112 a 170) a un componente reutilizable, sin cambiar lo que dibuja.
- `e2e/pruebas/lista-alumnos.spec.ts` (nuevo); ajustes en `e2e/pruebas/diseno.spec.ts` y `e2e/capturas/pantallas.ts`.
- Documentación del criterio 24.

### 025b

- `packages/contratos/src/lista-alumnos.ts`: `claseId` y `mes` en la consulta; `clasesDeLaListaSchema`.
  `packages/contratos/src/panel-entrenador.ts`: `asistenciaDeHoySchema` (y `ESTADOS_ASISTENCIA_DE_HOY`).
- `backend/src/modulos/matriculas/ocupacion.ts`: `leerMatriculasQueOcupan(tx, claseIds, mes, ahora)` (filas por persona),
  con la misma condición SQL que `contarMatriculasQueOcupan`; las dos usan un solo fragmento (DT-7).
- `backend/src/modulos/alumnos/`: `lista.service.ts` (rama con clase), `clases-de-la-lista.service.ts` (nuevo),
  `alumnos.controller.ts` (`@Get('clases')`).
- `backend/src/modulos/panel-entrenador/`: `mi-horario.controller.ts` (`@Get('asistencia-de-hoy')`),
  `asistencia-de-hoy.service.ts` (nuevo).
- `frontend/src/modulos/alumnos/`: filtro «Clase», cabecera de la clase, «Mes en curso / Mes siguiente», filas de cliente.
- `frontend/src/modulos/clases/`: `GrillaSemanal.tsx` (enlace «Ver alumnos (N)» como hermano del botón), `hooks.ts` y
  `api.ts` (`useClasesDeLaLista`), `PaginaClases.tsx` (texto de ayuda de P-3).
- `frontend/src/modulos/panel-entrenador/`: `api.ts`, `hooks.ts` (`useAsistenciaDeHoy`), `ListaDeLaClase.tsx`,
  `ClasesDelDia.tsx`, `SemanaDelEntrenador.tsx`, `PaginaMiHorario.tsx`, `etiquetas.ts`.
- `e2e/pruebas/lista-alumnos.spec.ts` (casos de la 025b) y `e2e/utilidades` (semilla de la inscripción con Yape en
  verificación en una clase).

Sin cambios en `backend/prisma/` (esquema ni migraciones), `MATRIZ_PERMISOS`, `PRIVILEGIOS_APP`, `PREFIJOS_SIN_HEAD`,
`POST /api/alumnos/buscar`, `GET /api/mi-horario`, `GET /api/mensualidades` ni `GET /api/clases/ocupacion`.

## Lo que se reutiliza (y dónde está)

| Necesidad | Dónde está hoy | Uso en la 025 |
| --- | --- | --- |
| Alcance `TODO` de `VER_CARNET` | `exigirAlcanceDelCarnet` (`alumnos/alcance.ts`) | antes del cuerpo, en las dos rutas del personal |
| Alcance del entrenador | `exigirAlcanceDelEntrenador(sesion, 'VER_REPORTES_ASISTENCIA')` (`panel-entrenador/alcance.ts`) | ruta de la asistencia de hoy |
| Academia y RLS | `BaseDatos.conAcademia(academiaId, fn, { aislamiento: 'RepeatableRead' })` | todas las lecturas |
| Estado de la mensualidad | `leerMensualidadesParaEstado`, `agruparPorMes` (`mensualidades/lectura-de-estado.ts`), `elegirMensualidades` (`mensualidades/dominio/mensualidad-elegida.ts`), `estaPorVencer` (`dominio/ventana.ts`), `leerConfiguracion` (`configuracion/lectura`) | idéntico a `ListadoDeMensualidadesService.listar` (010b), para M |
| Hoy y mes en Lima | `hoyEnLima`, `anioYMesEnLima`, `horaEnLima` (`comun/fechas`), `mesSiguiente`, `textoDelMes` (`mensualidades/dominio/ventana.ts`), `diaIsoEnLima` (`asistencia/dominio/ventana.ts`) | reloj `RELOJ`, una vez por petición |
| Normalizar nombres | `normalizarPalabra`, `escaparParaLike` (`inscripciones/dominio/busqueda-solicitudes.ts`, 023b) | se mueven a `comun/busqueda/normalizar.ts` |
| Matrícula que ocupa cupo | `contarMatriculasQueOcupan` (`matriculas/ocupacion.ts`) | misma condición para listar y contar (025b) |
| Alumnos y clases del entrenador | `leerAlumnosDelEntrenador`, `leerClasesDelEntrenador` (`alumnos/alumnos-del-entrenador.ts`) | población de la asistencia de hoy |
| Validación del cuerpo | `ValidarCon` (`comun/validacion`) llamado a mano después del alcance, como `buscar` | `POST /api/alumnos/lista` |
| Web: permisos | `puede`, `alcanceDe` (`lib/permisos`), `RequierePermiso`, `veFotosDelAlumno` | menú y página |
| Web: diálogos | `VistaCarnet` + `BotonDescargarPdf` + `useCarnetDelAlumno` (carnet), `DialogoFoto` (foto), `DialogoRenovar` + `useOfertaRenovacion`, `DialogoCambiarHorario` + `useHorarioDelAlumno` (mensualidades), `DialogoRegenerarQr` (alumnos) | las cinco acciones |
| Web: etiquetas | `ETIQUETA_ESTADO_ALUMNO`, `COLOR_ESTADO_ALUMNO` (`carnet/etiquetas.ts`), `ETIQUETA_ESTADO_MENSUALIDAD`, `COLOR_ESTADO_MENSUALIDAD` (`mensualidades/etiquetas.ts`), `NOMBRE_NIVEL`, `NOMBRE_DIA` | filas, filtros y cabecera |

## Diseño

### `POST /api/alumnos/lista` (025a)

```ts
@Post('lista')
@HttpCode(200)
@Permiso('VER_CARNET')
@Header('Cache-Control', 'no-store')
listar(@SesionActual() sesion: SesionVerificada, @Body() cuerpo: unknown): Promise<ListaAlumnos> {
  exigirAlcanceDelCarnet(sesion, 'TODO');
  return this.lista.listar(sesion.usuario.academiaId, this.validarLista.transform(cuerpo));
}
```

`ListaDeAlumnosService.listar(academiaId, consulta)`:

1. `ahora = reloj.ahora()`, `hoy = hoyEnLima(ahora)`, `M = anioYMesEnLima(ahora)` (una sola vez).
2. `conAcademia(academiaId, tx => …, { aislamiento: 'RepeatableRead' })`:
   1. `configuracion = leerConfiguracion(tx)` (para `diasPorVencer`).
   2. Alumnos: `SELECT id, nombres, apellidos, nivel, estado, (foto_clave IS NOT NULL) AS tiene_foto,
      (${dniBuscado}::text IS NOT NULL AND dni = ${dniBuscado}) AS coincide_dni FROM alumnos WHERE academia_id = … AND
      estado <> 'CLIENTE'`. `dniBuscado` es el texto si son 8 dígitos; si no, `NULL`. El DNI nunca sale de la base (DT-5).
   3. Mensualidades: `leerMensualidadesParaEstado(tx, [M−1, M, M+1], null)` y `agruparPorMes`.
3. Fuera de la transacción, con funciones puras de `dominio/lista.ts`:
   - `estado de la mensualidad` por alumno con `elegirMensualidades({ hoy, mes: M, diasPorVencer, meses })` (sin filas,
     `null`);
   - filtro de texto: `coincide_dni` o todas las palabras normalizadas (`normalizarPalabra`, NFC) dentro de
     `normalizarPalabra(nombres + ' ' + apellidos)`; hasta 5 palabras;
   - filtros de estado, nivel, foto y mensualidad (`SIN_MENSUALIDAD` ⇔ `null`);
   - orden con `Intl.Collator('es')` por apellidos, nombres e id;
   - `total` y el corte `[50·(p−1), 50·p)`.
4. `listaAlumnosSchema.parse(…)` antes de devolver: una clave de más falla en vez de filtrarse (criterio 4).

No se registra el cuerpo: el `pino` de la app no registra cuerpos; la prueba del criterio 5 lo comprueba con un
`texto` único y el registro capturado.

### Vista por clase (025b)

Con `claseId`:

1. La clase: `SELECT id, nivel, dia_semana, hora_inicio, hora_fin, activo FROM clases WHERE academia_id = … AND id = …`.
   Sin fila: respuesta vacía con `clase: null` (mismo cuerpo para «no existe» y «es de B», criterio 28).
2. Mes pedido: M o `mesSiguiente(M)`.
3. Personas: `leerMatriculasQueOcupan(tx, [claseId], mes, ahora)` devuelve `{ alumno_id, reservada }` con la condición de
   `contarMatriculasQueOcupan` (`VIGENTE`, o `RESERVADA` con `reserva_vence_en` nula o mayor que `ahora`); se unen con
   `alumnos` sin filtrar el estado (sale el `CLIENTE`, P-1, y el `INACTIVO`).
4. Para quien no es `CLIENTE`, la mensualidad de M como en la 025a; el `CLIENTE` va con `mensualidad: null` y
   `estado: 'CLIENTE'`; `pagoPendiente = reservada`.
5. Mismos filtros, orden y página; un `CLIENTE` no pasa si hay filtro de `estado` o `mensualidad`.

`GET /api/alumnos/clases`: clases activas de la academia y, con `leerMatriculasQueOcupan(tx, ids, M, ahora)`, `total` y
`pagoPendiente` por clase. Las dos rutas leen con la misma función, así que `total` coincide (criterio 25).

### `GET /api/mi-horario/asistencia-de-hoy` (025b)

```ts
@Get('asistencia-de-hoy')
@Permiso('VER_REPORTES_ASISTENCIA')
@Header('Cache-Control', 'no-store')
asistenciaDeHoy(@SesionActual() sesion: SesionVerificada): Promise<AsistenciaDeHoy> {
  exigirAlcanceDelEntrenador(sesion, 'VER_REPORTES_ASISTENCIA');
  return this.asistenciaDeHoy.leer(sesion.usuario.academiaId, sesion.usuario.id);
}
```

`AsistenciaDeHoyService.leer(academiaId, entrenadorId)`, en `RepeatableRead`:

1. `hoy`, `diaSemanaHoy = diaIsoEnLima(hoy)`, `M` del mismo «ahora».
2. `clases = leerClasesDelEntrenador(tx, entrenadorId).filter(diaSemana === diaSemanaHoy)`;
   `alumnos = leerAlumnosDelEntrenador(tx, entrenadorId, M)` filtrados a esas clases.
3. Una lectura de `asistencias` (`clase_id = ANY(ids) AND fecha = hoy AND tipo = 'NORMAL' AND alumno_id = ANY(…)`) y una de
   `inasistencias` (`clase_id = ANY(ids) AND fecha = hoy AND asistencia_id IS NULL`), las dos con `academia_id`.
4. Estado por (clase, alumno): asistencia → `PUNTUAL`/`TARDE` con `horaEnLima(llegada_en)`; si no, falta → `FALTA`; si no,
   `SIN_REGISTRO`. `asistenciaDeHoySchema.parse`.

### Web

- **Página.** `PaginaAlumnos` guarda los filtros (menos el texto) y la página en `useSearchParams`, y el texto en el estado
  del componente; `useListaAlumnos(consulta)` es una `useQuery` con `placeholderData: keepPreviousData` y la clave
  `['alumnos', 'lista', nombreCorto, usuarioId, consulta]` (el texto en la clave solo vive en memoria).
- **Menú «Acciones».** Botón con `aria-haspopup="menu"` y un `role="menu"` con `menuitem` (botones y enlaces), foco
  gestionado por flechas, `Escape` y clic fuera; se dibuja solo abierto (así, con el menú cerrado, la fila tiene un solo
  enlace, criterio 15).
- **Diálogos.** `DialogosDeLaFila` monta el diálogo de la acción elegida con el alumno de la fila; las consultas que
  necesita cada uno (carnet, oferta, horario) se piden al abrir. Al terminar, `invalidateQueries(['alumnos', 'lista'])`.
- **Secciones con `#`.** Un efecto en `PaginaCarnetAlumno` busca `location.hash` cuando la sección ya está en el DOM
  (después de que su consulta respondió), llama `scrollIntoView` y enfoca su título.
- **Clases (025b).** El enlace «Ver alumnos (N)» va debajo del botón de cada clase, dentro de la misma celda, para no
  anidar un enlace en un botón.
- **Mi horario (025b).** `useAsistenciaDeHoy` (con `refetchOnWindowFocus`) se combina en `ListaDeLaClase` con un
  `Map<claseId, Map<alumnoId, Estado>>` opcional; solo se pasa a las clases de `diaSemanaHoy`.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-1.** `POST /api/alumnos/lista` con los filtros en el cuerpo. | `GET /api/alumnos?texto=…`, como `GET /api/solicitudes?buscar=` de la 023b. | Regla de `docs/arquitectura.md`: un DNI u otro dato personal se busca con `POST`, nunca en la dirección (registros del proxy e historial). Tampoco va en la dirección de la página (criterio 15). |
| **DT-2.** `@Permiso('VER_CARNET')` con `exigirAlcanceDelCarnet(…, 'TODO')` antes del cuerpo; suma la ruta a `PERMITIDAS_AL_ALUMNO` de la 011 (P-6). | `REGISTRAR_INSCRIPCION_Y_COBRO` (mismos roles, sin tocar la prueba de la 011). | Es el acceso que fijó Bryan y el que usa la página y el menú; la prueba de la 011 prevé este caso con la aprobación del responsable. Si Bryan prefiere no tocarla, se cambia solo el decorador. |
| **DT-3.** Una lectura (alumnos y matrículas de M−1, M, M+1) en `REPEATABLE READ`; filtros, orden y página en memoria con funciones puras. | Todo en SQL, con `OFFSET`/`LIMIT` y el estado de la mensualidad calculado en la consulta. | El estado tiene una sola fuente (`elegirMensualidades`, compartida con 010b y 011); copiarlo a SQL abre la puerta a que diverjan. El tamaño de una academia lo permite (riesgo aceptado). |
| **DT-4.** Orden con `Intl.Collator('es')`. | `ORDER BY apellidos` en la base. | La base usa la ordenación C (deuda R1-4 de 023b): «Álvarez» quedaría después de «Zúñiga». Es el orden de 010b. |
| **DT-5.** El DNI se compara en la base (`coincide_dni`); el nombre, en la aplicación con `normalizarPalabra` (NFC). | Traer el DNI a la aplicación; o comparar el nombre en SQL con `translate`. | El DNI nunca sale de la base (criterio 4). En la aplicación el NFC resuelve los nombres en NFD (R1-4 de 023b) sin migración. |
| **DT-6.** El esquema de la fila y de la respuesta está completo desde la 025a (`pagoPendiente`, `CLIENTE`, `clase`). | Agregar esas claves en la 025b. | Las pruebas protegidas de la 025a comparan las claves exactas; así la 025b no las rompe. |
| **DT-7.** Vista por clase = matrículas que ocupan cupo (`contarMatriculasQueOcupan`), con un solo fragmento SQL para contar y listar. | Una consulta propia de «inscritos» para la lista. | N y la lista no pueden diferir (criterio 25); «pago pendiente» es exactamente el cupo reservado (RN-28). |
| **DT-8.** `GET /api/alumnos/clases` para las opciones del filtro y N. | Sumar `total` a `GET /api/clases/ocupacion`; o pedir la lista por cada clase. | La ocupación es solo del administrador y su esquema estricto lo fijan pruebas de la 005; la secretaria necesita las clases para el filtro (P-2). |
| **DT-9.** `GET /api/mi-horario/asistencia-de-hoy` aparte, solo con ids y estados. | Sumar la asistencia a cada alumno de `GET /api/mi-horario`. | `miHorarioSchema` y sus claves exactas los fijan pruebas protegidas de la 012 (criterios 10 y 11). Los nombres ya llegan por esa ruta. |
| **DT-10.** La asistencia de hoy es la `NORMAL` de esa clase y esa fecha, o su falta sin cubrir. | Mostrar también la asistencia en otra clase, la recuperación o la autorizada. | DR-3 de 012: el entrenador ve solo lo de sus clases. |
| **DT-11.** Filtros y página en la dirección de la página (`useSearchParams`), el texto solo en memoria. | Todo en memoria; o todo en la dirección. | «Volver» desde la ficha conserva la vista; el DNI no queda en el historial. |
| **DT-12.** Menú «Acciones» propio en `componentes/`, con el patrón de botón de menú de WAI-ARIA. | Una librería de menús. | DR-15 de 021: componentes propios. |
| **DT-13.** Los diálogos se reutilizan tal como están; cada uno pide sus datos al abrir. | Traer el carnet, la oferta y el horario en la fila. | La fila queda pequeña y sin datos sensibles; las reglas de cada acción no cambian. |
| **DT-14.** `id` estables en las secciones de la ficha y desplazamiento al `#`. | Páginas aparte por sección. | P13 pide enlazar a «su sección»; es el cambio más chico. |
| **DT-15.** El menú conserva «Alumnos y carnets»; el título de la página es «Alumnos». | Renombrar el acceso del menú. | Evita romper la costumbre y las pruebas E2E de diseño que lo buscan; el título dice lo nuevo. |
| **DT-16.** Sin migraciones ni índices nuevos. | Un índice por `(academia_id, apellidos)`. | El orden es en memoria (DT-3) y los filtros de la base ya tienen índice (`alumnos (academia_id, estado)`, `matriculas (academia_id, anio, mes, estado)`, `matricula_clases (academia_id, clase_id)`). |
| **DT-17.** «Clase u horario» (P9) es un filtro por clase, que muestra el día, la hora y el nivel. | Filtros de día y de hora que junten varias clases. | Cada clase ya es un horario de un nivel, y la vista por clase de P16 usa la misma población. |
| **DT-18.** 50 por página fijo y `pagina` de 1 a 10 000; una página vacía más allá de la última es 200. | Un `porPagina` del cliente; 400 más allá de la última. | P9 fija 50; la web vuelve sola a la última página sin tratarlo como error. |

## Migraciones

- Ninguna.

## Riesgos

- **Prueba protegida de la 011 (P-6):** si Bryan no aprueba tocarla, se cambia el decorador a
  `REGISTRAR_INSCRIPCION_Y_COBRO` antes de escribir las pruebas (los criterios 1 y 2 se ajustan en la spec).
- **Rendimiento (DT-3):** se mide con 3 000 alumnos en la prueba de integración no protegida (respuesta en menos de 1 s en
  la integración continua); si no alcanza, se filtra en SQL lo que no depende del estado de la mensualidad.
- **E2E protegida de la 023:** depende de los nombres accesibles «Buscar por DNI o nombre», «Buscar» y «Alumnos
  encontrados» y de un solo enlace por fila (criterio 15). El frontend la corre antes de su commit.
- **Desplazamiento al `#`:** las secciones cargan sus datos aparte; si una tarda, el efecto espera a que exista en el DOM
  y no desplaza de nuevo cuando el usuario ya se movió.
- **Prueba de que el texto no se registra (criterio 5):** necesita capturar el `pino` de la app en la prueba; si la
  utilidad no lo permite, el test-writer usa el destino en memoria que ya usan otras pruebas de registro.
