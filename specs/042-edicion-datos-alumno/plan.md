# 042 · Plan técnico

## Módulos afectados

- `backend/prisma/`: `schema.prisma` y una migración.
- `backend/src/modulos/`:
  - `alumnos/`: `datos.controller.ts`, `datos.service.ts`, `datos-lectura.ts` y `dominio/datos-editables.ts` (nuevos); `errores.ts`;
  - `usuarios/usuarios.service.ts`: `restablecer` repite si el DNI cambió; `identidadDelAlumno` (nueva), el único `UPDATE` de DNI y nombres;
  - `pagos/bloqueos.ts`: la comparación del DNI, solo para un `CLIENTE`; `mensualidades/lectura.ts`: el comentario «no cambia nunca»;
  - `inscripciones/bloqueo-dni.ts` (nuevo): `bloquearDnis(tx, dnis)`, que reúne las cuatro copias del bloqueo consultivo;
  - `auditoria/insercion.ts` y `auditoria.service.ts`: devuelven el id de la entrada.
- `backend/src/infraestructura/prisma/privilegios-app.ts` y `scripts/lib/rol-app.mjs`.
- `packages/contratos/src/`: `datos-alumno.ts` (nuevo), `inscripcion.ts` (exporta los esquemas de cada campo), `index.ts`.
- `frontend/src/modulos/alumnos/`: `PaginaEditarDatos.tsx`, `FormularioDatosAlumno.tsx`, `campos-datos.ts` (nuevos), `SeccionFicha.tsx`, `api.ts`,
  `hooks.ts`; `rutas/Rutas.tsx`.

## Diseño

### 1. La transacción del `PUT`

Antes de abrirla, una lectura corta trae el `usuario_id`, el DNI y el `clave_hash`. Si el DNI va a cambiar, se calcula fuera de la transacción si
la contraseña es N (`verificarClave`, decenas de milisegundos; criterio 15). Después, en `READ COMMITTED`:

1. `bloquearActorVigente` con `objetivoId` = la cuenta del alumno: actor y cuenta en una sentencia, por `id`. Va siempre, también sin cambio de
   DNI, para que el orden sea uno solo.
2. `bloquearDnis(tx, [V, N])`: los dos consultivos, **ordenados por texto** y sin repetir. Con un orden fijo, un intercambio V↔N no se cruza.
3. El alumno `FOR UPDATE` (404 si es `CLIENTE`) y luego la ficha, el apoderado y el consentimiento de imagen vigente.
4. «Ahora» y hoy; las decisiones, en el orden del contrato.
5. Escrituras: solo las filas con cambios; la cuenta; los consentimientos; la auditoría; el historial.

Si en el paso 3 el DNI no es el V leído, o la cuenta tiene otro `clave_hash`, alguien se adelantó: se repite todo, hasta 3 veces, y al final
409 `DATOS_CAMBIARON`. El orden `usuarios` → consultivo → `alumnos` es el de la arquitectura, así que no aparecen ciclos nuevos.

La unicidad se consulta con los consultivos tomados. Los índices únicos de `alumnos` y `usuarios` son la red: su 23505 se traduce a `DNI_EN_USO`
después del `ROLLBACK`, por el nombre de la restricción.

### 2. Dominio puro

`dominio/datos-editables.ts`, sin base ni Nest: `compararDatos(antes, despues)` devuelve los campos que cambiaron con sus dos valores;
`huellaDe(datos)`, el SHA-256 de un JSON con las claves en orden fijo; `reglasDeHoy(antes, despues, hoy)`, los errores de fecha, menor, apoderado y
contacto y si pasa a ser menor. Con pruebas unitarias. Tener una sola función de comparación hace que `cambios`, `campos` y el historial no puedan
decir cosas distintas.

### 3. La cuenta

`UsuariosService.identidadDelAlumno(tx, cuentaId, { dni, nombres, apellidos, exigirCambioDeClave })`: sube `version_token` si cambia el DNI y pone
`debe_cambiar_clave = true` solo si la contraseña es N. No toca `clave_hash`, `estado`, `intentos_fallidos` ni `bloqueado_hasta`.

`restablecer` compara, con la fila bloqueada, el DNI con el que calculó el hash; si cambió, vuelve a su primera transacción (hasta 3 veces).

### 4. Pagos

`bloquearFilas` devuelve `null` (404) si el DNI no es el leído. Queda así solo para un `CLIENTE`, que es cuando el DNI decide el hash y la cuenta; un
trigger garantiza que ese DNI no cambia. Para un alumno, el bloqueo que importa es el de su fila.

### 5. Historial

`cambios_datos_alumno.valores_antes` y `valores_despues` son mapas de campo a valor (`{ "alumno.dni": "…" }`). La app inserta sin `RETURNING`. El
`SELECT` por columnas deja pasar las pruebas genéricas de RLS de la 001, que leen `academia_id`, y cierra los valores.

### 6. Web

- Página y no diálogo: son unos 20 campos y en el celular un diálogo largo se maneja mal.
- Un solo formulario con React Hook Form; valida con las piezas de `editarDatosAlumnoSchema` y la `hoy` de la API. Los campos de texto, celular y
  selección son los de `componentes/ui`; no se reutilizan los pasos de la inscripción, atados a su borrador y a sus textos en segunda persona.
- Los textos para menores salen de `textosConsentimiento` con el nombre de la academia de la sesión.
- Al guardar se invalidan la ficha, los datos, el carnet, la lista, las mensualidades, el uso de imagen, las solicitudes y los pagos.

## Decisiones

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| DT-1. `REGISTRAR_INSCRIPCION_Y_COBRO` | `EDITAR_DATOS_ALUMNO`, nuevo | Tendría las mismas dos celdas y obligaría a reescribir siete pruebas protegidas que cuentan las filas de la matriz, a la vez que la 039 y la 041 |
| DT-2. Tabla propia sin lectura | Los valores en `auditoria.datos_antes` y `datos_despues` | La app lee `auditoria`, y la 036 la listará y exportará: bastaría olvidar un filtro para mostrar una alergia o un DNI |
| DT-2 | Cifrar los valores | Otra clave que guardar y rotar, sin ganar nada sobre un permiso que la base ya niega |
| DT-3. `PUT` completo | `PATCH` con solo lo que cambia | Con `PATCH`, «no vino» y «bórralo» se confunden, y las reglas de menores necesitan el conjunto |
| DT-4. Huella | Una columna `version_datos`, o `actualizado_en` | `actualizado_en` cambia con el nivel, la foto y el cierre de mes: daría 409 falsos; la columna suma migración y se puede olvidar en otra escritura |
| DT-5. Clave sin cambios | Pasarla a N si nunca entró | Contradice la D-43; restablecer ya existe y es un paso consciente |
| Triggers solo para `aquagestion_app` | Para todos, o ninguno | Las utilidades protegidas cambian nombres del personal como dueño; sin trigger, un error de código podría cambiar el usuario de un administrador |
| P-2 en `consentimientos` | Solo una marca en la auditoría | La evidencia de la Ley 29733 vive en esa tabla (D-07) |

## Migraciones

1. **`<marca>_edicion_datos_alumno`:** comprobación del rol; `GRANT UPDATE ("dni")` en `alumnos` y `("dni", "nombres", "apellidos")` en `usuarios`; las dos
   funciones con sus triggers `BEFORE UPDATE` (patrón de `multimedia_estados`: `SECURITY INVOKER`, `search_path` fijo, `REVOKE ALL … FROM PUBLIC`,
   mensaje sin datos); la tabla, sus llaves, CHECK, índice, RLS y permisos; `DROP CONSTRAINT consentimientos_recepcion_solo_imagen`.

Reversible a mano, salvo el CHECK si ya hay filas nuevas. La fecha del nombre va después de la última migración en `main`. No altera
`fichas_medicas` (037).

## Riesgos

- **Otro lugar que suponga que el DNI no cambia.** Hoy son tres: `restablecer`, `bloquearFilas` y los comentarios. El revisor busca `.dni` leído en una
  transacción y usado en otra.
- **Una lectura del historial que se cuela.** `SELECT *` sobre la tabla falla con 42501, y Prisma lo haría con `findMany`: no se usa el delegado del
  modelo. El modelo de `schema.prisma` lleva el aviso.
- **El actor queda con `FOR UPDATE`** durante la edición: sus otras escrituras esperan unos milisegundos. Es lo mismo que al restablecer.
- **Los consultivos se comparten con la inscripción pública.** Se toman tarde y se sueltan al confirmar; el hash se calcula antes.
- **Las listas exactas también las cambian la 037 y la 041:** la segunda en unirse actualiza su rama y corre esas pruebas.
