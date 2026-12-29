import { type DuenoDeUnDni, VERSION_CONSENTIMIENTOS } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { leerConsentimientoVigente } from '../multimedia/lectura';
import type { Comparacion, DatosEditables } from './dominio/datos-editables';

/**
 * Las escrituras de la edición de los datos del alumno (spec 042), sin Nest y con la `tx` de quien llama, que ya tiene bloqueadas la cuenta, los
 * DNI y la fila del alumno. La cuenta la escribe `UsuariosService.identidadDelAlumno`.
 */

/** ¿Cambió algún campo cuyo nombre empieza con `prefijo`? */
const cambio = (comparacion: Comparacion, prefijo: string): boolean =>
  comparacion.campos.some((campo) => campo.startsWith(prefijo));

/**
 * Dónde está el DNI que se quiere poner, fuera del propio alumno y su cuenta, o `null` si está libre (criterio 16). Quien llama tiene el bloqueo
 * consultivo de ese DNI, así que nadie más lo toma a la vez.
 */
export async function quienTieneElDni(
  tx: TransaccionAcademia,
  dni: string,
  propio: { alumnoId: string; usuarioId: string | null },
): Promise<DuenoDeUnDni | null> {
  const filas = await tx.cliente.$queryRaw<{ alumno: string | null; rol: string | null }[]>`
    SELECT (SELECT estado::text FROM alumnos
             WHERE academia_id = ${tx.academiaId}::uuid AND dni = ${dni} AND id <> ${propio.alumnoId}::uuid) AS alumno,
           (SELECT rol::text FROM usuarios
             WHERE academia_id = ${tx.academiaId}::uuid AND dni = ${dni}
               AND id IS DISTINCT FROM ${propio.usuarioId}::uuid) AS rol`;
  const { alumno = null, rol = null } = filas[0] ?? {};
  if (alumno !== null && alumno !== 'CLIENTE') return 'ALUMNO';
  if (rol !== null && rol !== 'ALUMNO') return 'PERSONAL';
  if (alumno !== null) return 'INSCRIPCION';
  return rol === null ? null : 'ALUMNO';
}

/** El alumno, la ficha médica y el apoderado: solo las filas que cambian (criterio 9). */
export async function escribirDatos(
  tx: TransaccionAcademia,
  alumnoId: string,
  datos: DatosEditables,
  comparacion: Comparacion,
  ahora: Date,
): Promise<void> {
  const { alumno, fichaMedica, apoderado } = datos;
  if (cambio(comparacion, 'alumno.')) {
    await tx.cliente.$executeRaw`
      UPDATE alumnos
         SET dni = ${alumno.dni}, nombres = ${alumno.nombres}, apellidos = ${alumno.apellidos},
             fecha_nacimiento = ${alumno.fechaNacimiento}::date, telefono = ${alumno.telefono}, correo = ${alumno.correo},
             direccion = ${alumno.direccion}, grado_colegio = ${alumno.gradoColegio}::grado_colegio,
             actualizado_en = ${ahora}::timestamptz
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid`;
  }
  // Sin dato médico que cambiar no se crea una ficha; con alguno, se crea o se actualiza.
  if (cambio(comparacion, 'fichaMedica.')) {
    await tx.cliente.$executeRaw`
      INSERT INTO fichas_medicas (alumno_id, academia_id, tipo_sangre, enfermedades, alergias, medicamentos, seguro,
                                  contacto_emergencia_nombre, contacto_emergencia_telefono, creado_en, actualizado_en)
      VALUES (${alumnoId}::uuid, ${tx.academiaId}::uuid, ${fichaMedica.tipoSangre}::tipo_sangre, ${fichaMedica.enfermedades},
              ${fichaMedica.alergias}, ${fichaMedica.medicamentos}, ${fichaMedica.seguro},
              ${fichaMedica.contactoEmergencia?.nombre ?? null}, ${fichaMedica.contactoEmergencia?.telefono ?? null},
              ${ahora}::timestamptz, ${ahora}::timestamptz)
      ON CONFLICT (academia_id, alumno_id) DO UPDATE
        SET tipo_sangre = EXCLUDED.tipo_sangre, enfermedades = EXCLUDED.enfermedades, alergias = EXCLUDED.alergias,
            medicamentos = EXCLUDED.medicamentos, seguro = EXCLUDED.seguro,
            contacto_emergencia_nombre = EXCLUDED.contacto_emergencia_nombre,
            contacto_emergencia_telefono = EXCLUDED.contacto_emergencia_telefono, actualizado_en = EXCLUDED.actualizado_en`;
  }
  if (!cambio(comparacion, 'apoderado.')) return;
  if (apoderado === null) {
    await tx.cliente.$executeRaw`
      DELETE FROM apoderados WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid`;
    return;
  }
  await tx.cliente.$executeRaw`
    INSERT INTO apoderados (alumno_id, academia_id, nombres, apellidos, dni, telefono, parentesco, correo, creado_en, actualizado_en)
    VALUES (${alumnoId}::uuid, ${tx.academiaId}::uuid, ${apoderado.nombres}, ${apoderado.apellidos}, ${apoderado.dni},
            ${apoderado.telefono}, ${apoderado.parentesco}::parentesco, ${apoderado.correo}, ${ahora}::timestamptz, ${ahora}::timestamptz)
    ON CONFLICT (academia_id, alumno_id) DO UPDATE
      SET nombres = EXCLUDED.nombres, apellidos = EXCLUDED.apellidos, dni = EXCLUDED.dni, telefono = EXCLUDED.telefono,
          parentesco = EXCLUDED.parentesco, correo = EXCLUDED.correo, actualizado_en = EXCLUDED.actualizado_en`;
}

/**
 * La evidencia de quien pasa a ser menor (criterio 22, D-07): `DATOS_PERSONALES` y `DESLINDE` aceptados por el apoderado y registrados por
 * `registradoPor`; y, si el uso de imagen está autorizado, también `IMAGEN`, posterior a la vigente (014, DT-12). Sin autorización vigente no se
 * crea ninguna. Devuelve los tipos agregados; no cambia ninguna fila anterior.
 */
export async function registrarConsentimientosDelApoderado(
  tx: TransaccionAcademia,
  entrada: { alumnoId: string; registradoPor: string; ip: string | null; ahora: Date },
): Promise<string[]> {
  const { alumnoId, registradoPor, ip, ahora } = entrada;
  const vigente = await leerConsentimientoVigente(tx, alumnoId);
  const filas: { tipo: string; aceptadoEn: Date }[] = [
    { tipo: 'DATOS_PERSONALES', aceptadoEn: ahora },
    { tipo: 'DESLINDE', aceptadoEn: ahora },
  ];
  if (vigente?.aceptado) {
    const despuesDelVigente = new Date(vigente.aceptadoEn.getTime() + 1);
    filas.push({ tipo: 'IMAGEN', aceptadoEn: despuesDelVigente > ahora ? despuesDelVigente : ahora });
  }
  for (const { tipo, aceptadoEn } of filas) {
    await tx.cliente.$executeRaw`
      INSERT INTO consentimientos (academia_id, alumno_id, registrado_por, tipo, version, aceptado_en, ip, otorgado_por, aceptado)
      VALUES (${tx.academiaId}::uuid, ${alumnoId}::uuid, ${registradoPor}::uuid, ${tipo}::tipo_consentimiento, ${VERSION_CONSENTIMIENTOS},
              ${aceptadoEn}::timestamptz, ${ip}::inet, 'APODERADO'::otorgante_consentimiento, true)`;
  }
  return filas.map((fila) => fila.tipo);
}

/**
 * Los valores anteriores y nuevos (criterio 26). Sin `RETURNING` y sin el delegado del modelo: el rol de la API no puede leer las columnas de
 * los valores.
 */
export async function guardarValores(
  tx: TransaccionAcademia,
  entrada: { auditoriaId: string; alumnoId: string; comparacion: Comparacion; ahora: Date },
): Promise<void> {
  const { auditoriaId, alumnoId, comparacion, ahora } = entrada;
  await tx.cliente.$executeRaw`
    INSERT INTO cambios_datos_alumno (id, academia_id, auditoria_id, alumno_id, valores_antes, valores_despues, creado_en)
    VALUES (gen_random_uuid(), ${tx.academiaId}::uuid, ${auditoriaId}::uuid, ${alumnoId}::uuid,
            ${JSON.stringify(comparacion.antes)}::jsonb, ${JSON.stringify(comparacion.despues)}::jsonb, ${ahora}::timestamptz)`;
}
