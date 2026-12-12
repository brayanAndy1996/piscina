# 024 · Plan técnico

## Módulos afectados

- `packages/contratos/src/clases.ts` y `packages/contratos/src/index.ts`: `crearClasesLoteSchema`,
  `respuestaClasesLoteSchema`, `detallesChoqueDeLoteSchema` y sus tipos.
- `backend/src/modulos/clases/clases.controller.ts`: ruta `POST clases/lote`.
- `backend/src/modulos/clases/clases.service.ts`: método `crearLote` y sus auxiliares.
- `backend/src/modulos/clases/dominio/clase.ts`: `diasDelLoteEnOrden` (pura).
- `frontend/src/modulos/clases/`: `api.ts`, `hooks.ts`, `campos.ts`, `FormularioClase.tsx`, `PaginaClases.tsx` y sus
  pruebas (`Clases.test.tsx`, `campos.test.ts`).
- `docs/guia-de-uso/index.html`, `docs/guia-local-windows.md`, `docs/arquitectura.md` (criterio 20).
- Sin cambios en `backend/prisma/` (ni esquema ni migraciones), en `PRIVILEGIOS_APP` ni en `MATRIZ_PERMISOS`.

## Lo que se reutiliza del alta de una clase (y dónde está)

| Regla | Dónde está hoy | En el lote |
| --- | --- | --- |
| Permiso `CONFIGURAR_PLANES_HORARIOS_AFORO` (solo `ADMIN`) | `clases.controller.ts`, `@Permiso` en `crear` | el mismo decorador |
| Esquemas de nivel, hora, entrenador y aforo | `packages/contratos/src/clases.ts` (`aforoSchema`, `entrenadorIdSchema`) y `horario.ts` (`nivelNatacionSchema`, `diaSemanaSchema`, `horaBloqueSchema`, `horaFinDe`) | los mismos, sin copiarlos |
| Academia de la sesión y RLS | `BaseDatos.conAcademia(actor.academiaId, …)` en `ClasesService.crear` | igual |
| Actor vigente y entrenador bloqueados juntos | `bloquearActorVigente(tx, actor, { objetivoId: entrenadorId })`, primera sentencia de `crearEnTransaccion` (AT-1 de 004) | igual, una sola vez para todo el lote |
| Entrenador `ENTRENADOR` y `ACTIVO` | `esEntrenadorActivo` y `entrenadorNoValido()` en `clases.service.ts` | los mismos |
| Choques del bloque por la base | índices `clases_nivel_bloque_activo_key` y `clases_entrenador_bloque_activo_key` (migración `20261117150000_planes_clases`), `CHOQUE_POR_RESTRICCION`, `restriccionDeUnicidadViolada` (`infraestructura/prisma/errores-base.ts`), `errorDeEscritura` y `hayClaseDelMismoNivel` (20 e, criterio 32) | los mismos, con el día del lote |
| Inserción | `INSERT INTO clases … RETURNING id` de `crearEnTransaccion`, con `ahora` de `RELOJ` | la misma sentencia, una vez por día |
| Lectura de la clase creada | `leerClase` (con el entrenador) | una lectura de todas las del lote |
| Auditoría | `AuditoriaService.registrarEnAcademia` con `CLASE_CREADA` y `datosDeCreacion` | la misma, una por clase |
| Idempotencia | no hay clave: un duplicado lo detiene el índice único (409) | igual (DT-3) |
| Días de cierre | no intervienen en el alta | tampoco |

## Diseño

### Contratos

```ts
// packages/contratos/src/clases.ts (se suman; lo existente no cambia)
const diasSemanaSchema = z
  .array(diaSemanaSchema, 'Los días deben ser una lista.')
  .min(1, 'Elige al menos un día.')
  .max(7, 'Elige como mucho 7 días.')
  .refine((dias) => new Set(dias).size === dias.length, { message: 'Los días no pueden repetirse.' });

export const crearClasesLoteSchema = z.strictObject({
  nivel: nivelNatacionSchema,
  diasSemana: diasSemanaSchema,
  horaInicio: horaBloqueSchema,
  entrenadorId: entrenadorIdSchema,
  aforo: aforoSchema,
});
export const respuestaClasesLoteSchema = z.strictObject({ clases: z.array(claseSchema).min(1).max(7) });
export const detallesChoqueDeLoteSchema = z.strictObject({ diaSemana: diaSemanaSchema });
```

El `refine` de repetidos va en la lista, así su error sale con el campo `diasSemana`; los de cada elemento salen con
`diasSemana.<índice>` (AT-4 de 004, lo arma `ValidarCon`). Se comprueba en la prueba de contratos que el orden de los
mensajes deja el campo correcto.

### Backend

`ClasesController`:

```ts
@Post('lote')
@HttpCode(201)
@Permiso('CONFIGURAR_PLANES_HORARIOS_AFORO')
async crearLote(@SesionActual() sesion, @Body(new ValidarCon(crearClasesLoteSchema)) datos, @Req() solicitud)
  : Promise<RespuestaClasesLote> { return { clases: await this.servicio.crearLote(sesion, datos, solicitud.ip ?? null) }; }
```

`ClasesService.crearLote(sesion, datos, ip)`:

1. `actor = actorDeSesion(sesion)`; `dias = diasDelLoteEnOrden(datos.diasSemana)` (copia ordenada de 1 a 7).
2. Un objeto `progreso = { diaEnCurso: null as DiaSemana | null }`, fuera de la transacción (como `bloque` en
   `actualizar`).
3. `conAcademia(actor.academiaId, tx => …)`:
   1. `bloquearActorVigente(tx, actor, { objetivoId: entrenadorId en minúsculas, registro, ip })` como **primera
      sentencia** (criterio 6, AT-1 de 004). Si el objetivo no es un entrenador activo, `entrenadorNoValido()`
      (criterio 8).
   2. `ahora = reloj.ahora()`, `horaFin = horaFinDe(datos.horaInicio)`.
   3. Por cada día de `dias`, **en orden y con `await`** (nunca `Promise.all`): `progreso.diaEnCurso = dia`; el mismo
      `INSERT INTO clases … RETURNING id` de `crearEnTransaccion` con ese `dia_semana`; guardar el id.
   4. `progreso.diaEnCurso = null`.
   5. Leer las clases creadas con una sola consulta (la de `leerClase` con `c.id = ANY(…)`), ordenadas con
      `ordenDeClases` (todas comparten hora y nivel, así que quedan por día).
   6. Por cada clase, en ese orden, `auditoria.registrarEnAcademia(tx, { actorTipo: 'USUARIO', actorId, accion:
      'CLASE_CREADA', entidad: 'clase', entidadId, datosDespues: datosDeCreacion(clase), ip })`.
   7. Devolver las clases.
4. Si la transacción falla: `errorDeEscrituraDeLote(academiaId, error, datos, progreso.diaEnCurso)`:
   - si `restriccionDeUnicidadViolada(error)` no es una de `CHOQUE_POR_RESTRICCION`, o `diaEnCurso` es `null`, devuelve
     el error tal cual (500 genérico; no se inventa un 409);
   - si es `ENTRENADOR_OCUPADO`, `hayClaseDelMismoNivel(academiaId, { nivel, diaSemana: diaEnCurso, horaInicio }, null)`
     afina a `CLASE_DUPLICADA` (20 e; ante cualquier fallo, se queda en `ENTRENADOR_OCUPADO`, AT-6 de 004);
   - responde `new ErrorNegocio(409, código, mensaje con NOMBRE_DIA[dia] en minúsculas, { diaSemana: dia })`.

`crear` (`POST /api/clases`) no cambia su comportamiento. Si al implementar conviene extraer el `INSERT` a una función
privada común, se puede, siempre que las pruebas de la 004 pasen sin tocarlas y sus 409 sigan sin `detalles`.

### Por qué no hay medio lote ni interbloqueos

- **Una sola transacción:** cualquier error (un `23505` en el día k, un fallo de la auditoría) revierte los `INSERT`
  anteriores. No se usan `SAVEPOINT`s: el primer choque termina el lote.
- **Orden ascendente de días en todos los lotes:** dos escrituras que chocan comparten nivel u entrenador y hora, así
  que chocan en **todos** sus días compartidos. Cada una espera, en el índice único, solo en el menor día compartido;
  la que lo insertó primero no espera nada que tenga la otra (la otra solo tiene días menores, que no comparten). Por eso
  no hay ciclo de esperas entre lotes, ni entre un lote y un `POST /api/clases` (un solo día). Dos lotes con el mismo
  entrenador se ordenan antes, en el bloqueo de su fila de `usuarios` (`FOR UPDATE`, AT-1).
- **Lote frente a `PATCH`:** el `PATCH` bloquea su fila de `clases` y después escribe; el lote no bloquea filas de
  `clases` (solo inserta), así que solo uno espera al otro en el índice.
- **Orden de bloqueos de `docs/arquitectura.md`:** `usuarios` (actor y entrenador, una sentencia) → `clases`. El lote no
  bloquea `usuarios` después de `clases`.

### Frontend

- `api.ts`: `crearClasesEnLote(datos: CrearClasesLote)` → `enviarJson('POST', '/api/clases/lote', datos,
  respuestaClasesLoteSchema, [201])`, devuelve `clases`. `crearClase` se puede dejar (no se usa en la web) o quitar si
  nadie lo importa.
- `hooks.ts`: `useCrearClasesEnLote(alGuardar)` con la misma forma que `useGuardarClase` (confirmar la sesión, cancelar
  consultas, `setQueryData` agregando **todas** las clases y ordenando con `ordenarClases`, invalidar la ocupación). En
  `onError`, si es un 409 de choque, invalida la lista de clases (criterio 18).
- `campos.ts`: `CamposClase` suma `diasSemana: number[]` (solo se usa al crear; `diaSemana` queda para mostrar la clase
  que se edita). `validarClasesNuevas(campos)` valida con `crearClasesLoteSchema` (días en orden ascendente) y da
  "Elige al menos un día." si no hay ninguno. `esCampoClase` reconoce `diasSemana`.
- `FormularioClase.tsx`: al crear, `GrupoCasillas` "Días" con `OPCIONES_DIAS` (lunes a domingo) en lugar del
  `CampoSelect` "Día"; texto del botón según cuántos días; `alFallar` lee `detallesChoqueDeLoteSchema` y pone el mensaje
  del criterio 18 en `diasSemana`, o los de hoy si no hay `detalles` válidos. `alEditar('diasSemana')` borra los
  errores de choque. La edición no cambia.
- `PaginaClases.tsx`: `creadas: Clase[]` en lugar de `creada`; el aviso del criterio 19 (una o varias, días en
  minúsculas unidos con comas e "y").

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| **DT-1.** Un `INSERT` por día, en orden ascendente, en la misma transacción; el día del 409 es el del `INSERT` que violó el índice (`progreso.diaEnCurso`). | Un solo `INSERT` de varias filas y, ante el `23505`, una consulta posterior para averiguar el día. | Con una sola sentencia, la base no dice qué fila chocó (solo la restricción) y releer después no es fiable si la clase que chocó cambia entre medio (criterio 32 de 004, criterio 13). Son a lo sumo 7 sentencias. |
| **DT-2.** Los choques los decide la base (índices únicos parciales), sin consulta previa. | Buscar choques de los 7 días con un `SELECT` antes de insertar. | Dos escrituras simultáneas pasarían las dos la consulta (D4 de 004). El orden ascendente ya da "el primer día que choca" sin consultar. |
| **DT-3.** Sin clave de idempotencia, como `POST /api/clases`. | Una `claveIdempotencia` en el cuerpo, como la 016. | Los índices únicos ya impiden duplicar (criterio 12 a); no hay dinero ni archivos en juego; mantiene el mismo contrato que el alta de una clase. El costo es el 409 tras una respuesta perdida ("Riesgos aceptados"), que la web mitiga volviendo a pedir la lista. |
| **DT-4.** La web usa siempre `POST /api/clases/lote`, también con un día. | `POST /api/clases` con un día y el lote con dos o más. | Un solo camino, un solo manejo de errores y el 409 siempre con el día. `POST /api/clases` sigue en la API (P15). |
| **DT-5.** La auditoría de cada clase es idéntica a la de una clase sola, sin marca de lote. | Sumar `diasDelLote` o un id de lote a `datosDespues`, o un registro `CLASES_CREADAS_EN_LOTE`. | P15 pide `CLASE_CREADA` por clase y las clases son independientes; quien lea la auditoría las trata igual. |
| **DT-6.** Respuesta `{ clases }` ordenada por día. | Devolver solo los ids, o `{ clase }` de la primera. | La web pinta la grilla sin otra consulta, como con `{ clase }`. |
| **DT-7.** Se reutilizan los códigos `CLASE_DUPLICADA` y `ENTRENADOR_OCUPADO`, con `detalles: { diaSemana }` solo en el lote. | Un código nuevo (`CHOQUE_EN_LOTE`) con el tipo de choque dentro. | La web y quien lea los errores ya conocen esos códigos; P15 fija `detalles: { diaSemana }`. |
| **DT-8.** Mismo permiso `CONFIGURAR_PLANES_HORARIOS_AFORO`; `MATRIZ_PERMISOS` sin cambios. | Un permiso nuevo. | Es la misma operación de la sección 2.1 (DT-2 de 004). |

## Migraciones

- Ninguna.

## Riesgos

- **El `refine` de repetidos y los errores por elemento:** si zod no corre el `refine` cuando hay errores en los
  elementos, `[1, 1, 9]` solo informaría `diasSemana.2`. Es aceptable (sigue siendo 400), pero la prueba de contratos
  debe fijar qué campos salen en cada caso.
- **Pruebas de la web de la 004 que eligen el día con el selector:** se actualizan en T9 sin quitar lo que comprueban.
- **Prueba de la falla de auditoría (criterio 9):** necesita sustituir `AuditoriaService` en el módulo de pruebas para
  que falle en la segunda llamada; si la utilidad de pruebas no lo permite, el test-writer usa un disparador temporal en
  `auditoria` dentro de la base de pruebas, que se quita al terminar.
