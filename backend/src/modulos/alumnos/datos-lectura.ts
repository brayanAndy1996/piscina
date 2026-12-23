import { type DatosDelAlumno, datosDelAlumnoSchema, type EstadoDeAlumnoEditable } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { type DatosEditables, huellaDe } from './dominio/datos-editables';

/**
 * Lo guardado de un alumno editable (spec 042), sin Nest y con la `tx` de quien llama. Lo usan el `GET`, el `PUT` antes de decidir y su respuesta.
 * El alumno de un id dado es el de la academia de `tx` cuyo estado no es `CLIENTE` (P-1).
 */

export interface CuentaGuardada {
  readonly debeCambiarClave: boolean;
  /** Para comprobar la contraseña fuera de la transacción y que nadie la cambió (criterio 15). Nunca sale de la API. */
  readonly claveHash: string;
}

export interface AlumnoGuardado {
  readonly id: string;
  readonly estado: EstadoDeAlumnoEditable;
  readonly usuarioId: string | null;
  readonly datos: DatosEditables;
  readonly cuenta: CuentaGuardada | null;
}

interface FilaDelAlumno {
  id: string;
  estado: EstadoDeAlumnoEditable;
  usuario_id: string | null;
  dni: string;
  nombres: string;
  apellidos: string;
  fecha_nacimiento: string;
  telefono: string;
  correo: string | null;
  direccion: string | null;
  grado_colegio: DatosEditables['alumno']['gradoColegio'];
}

interface FilaDeFicha {
  tipo_sangre: DatosEditables['fichaMedica']['tipoSangre'];
  enfermedades: string | null;
  alergias: string | null;
  medicamentos: string | null;
  seguro: string | null;
  contacto_nombre: string | null;
  contacto_telefono: string | null;
}

/** El alumno y sus datos editables, o `null` si no existe, es de otra academia o es `CLIENTE`. Con `bloquear`, su fila queda `FOR UPDATE`. */
export async function leerAlumnoGuardado(
  tx: TransaccionAcademia,
  alumnoId: string,
  { bloquear }: { bloquear: boolean },
): Promise<AlumnoGuardado | null> {
  if (bloquear) {
    await tx.cliente.$queryRaw`
      SELECT 1 AS uno FROM alumnos WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid FOR UPDATE`;
  }
  const alumnos = await tx.cliente.$queryRaw<FilaDelAlumno[]>`
    SELECT id::text AS id, estado::text AS estado, usuario_id::text AS usuario_id, dni, nombres, apellidos,
           to_char(fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento, telefono, correo, direccion, grado_colegio::text AS grado_colegio
      FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid AND estado <> 'CLIENTE'::estado_alumno`;
  const alumno = alumnos[0];
  if (!alumno) return null;

  const fichas = await tx.cliente.$queryRaw<FilaDeFicha[]>`
    SELECT tipo_sangre::text AS tipo_sangre, enfermedades, alergias, medicamentos, seguro,
           contacto_emergencia_nombre AS contacto_nombre, contacto_emergencia_telefono AS contacto_telefono
      FROM fichas_medicas
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumno.id}::uuid`;
  const ficha = fichas[0];
  const apoderados = await tx.cliente.$queryRaw<NonNullable<DatosEditables['apoderado']>[]>`
    SELECT nombres, apellidos, dni, telefono, parentesco::text AS parentesco, correo
      FROM apoderados
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumno.id}::uuid`;
  const cuentas =
    alumno.usuario_id === null
      ? []
      : await tx.cliente.$queryRaw<{ debe_cambiar_clave: boolean; clave_hash: string }[]>`
          SELECT debe_cambiar_clave, clave_hash FROM usuarios
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumno.usuario_id}::uuid`;
  const cuenta = cuentas[0];

  return {
    id: alumno.id,
    estado: alumno.estado,
    usuarioId: alumno.usuario_id,
    datos: {
      alumno: {
        dni: alumno.dni,
        nombres: alumno.nombres,
        apellidos: alumno.apellidos,
        fechaNacimiento: alumno.fecha_nacimiento,
        telefono: alumno.telefono,
        correo: alumno.correo,
        direccion: alumno.direccion,
        gradoColegio: alumno.grado_colegio,
      },
      fichaMedica: {
        tipoSangre: ficha?.tipo_sangre ?? null,
        enfermedades: ficha?.enfermedades ?? null,
        alergias: ficha?.alergias ?? null,
        medicamentos: ficha?.medicamentos ?? null,
        seguro: ficha?.seguro ?? null,
        contactoEmergencia:
          ficha?.contacto_nombre != null && ficha.contacto_telefono != null
            ? { nombre: ficha.contacto_nombre, telefono: ficha.contacto_telefono }
            : null,
      },
      apoderado: apoderados[0] ?? null,
    },
    cuenta: cuenta ? { debeCambiarClave: cuenta.debe_cambiar_clave, claveHash: cuenta.clave_hash } : null,
  };
}

/** La respuesta del `GET`, validada: si sobrara una clave, falla en lugar de filtrarla. */
export function respuestaDeDatos(guardado: AlumnoGuardado, hoy: string): DatosDelAlumno {
  return datosDelAlumnoSchema.parse({
    hoy,
    version: huellaDe(guardado.datos),
    alumno: { id: guardado.id, estado: guardado.estado, ...guardado.datos.alumno },
    fichaMedica: guardado.datos.fichaMedica,
    apoderado: guardado.datos.apoderado,
    cuenta: guardado.cuenta ? { debeCambiarClave: guardado.cuenta.debeCambiarClave } : null,
  });
}
