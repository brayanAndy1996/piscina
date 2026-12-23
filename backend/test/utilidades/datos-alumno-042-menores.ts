// spec: 042-edicion-datos-alumno (pruebas protegidas)
import { VERSION_CONSENTIMIENTOS } from '@aquagestion/contratos';
import { ejecutarComo } from './base-datos';
import {
  type AlumnoSembrado042,
  type Apoderado042,
  type CambiosDelCuerpo042,
  type DatosPersonales042,
  type FichaMedica042,
  FECHA_DE_MENOR,
  type OpcionesAlumno042,
  sembrarAlumno042,
} from './datos-alumno-042';
import type { EscenarioInscripcion } from './inscripciones';
import { dniInventado } from './usuarios';

/**
 * Complemento de `datos-alumno-042.ts` para los criterios 21 a 28: pasar a ser menor, consentimientos, historial (leído como dueño), fallos
 * provocados en la base y un alumno con textos irrepetibles para buscar fugas.
 */

export const CONTACTO_NUEVO = { nombre: 'Rosa Contacto Nuevo', telefono: '933444555' };

export const apoderadoNuevo = (cambios: Partial<Apoderado042> = {}): Apoderado042 => ({
  nombres: 'Julia',
  apellidos: 'Paredes Soto',
  dni: dniInventado(),
  telefono: '944111222',
  parentesco: 'MADRE',
  correo: 'julia.paredes@ejemplo.test',
  ...cambios,
});

/** Un mayor que pasa a ser menor, con todo lo que exige: fecha, apoderado, contacto y la confirmación con la versión vigente. */
export function cambiosAMenor(extra: CambiosDelCuerpo042 = {}): CambiosDelCuerpo042 {
  return {
    apoderado: apoderadoNuevo(),
    confirmacionDelApoderado: { version: VERSION_CONSENTIMIENTOS },
    ...extra,
    alumno: { fechaNacimiento: FECHA_DE_MENOR, ...extra.alumno },
    fichaMedica: { contactoEmergencia: CONTACTO_NUEVO, ...extra.fichaMedica },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Consentimientos e historial (con el dueño de las tablas)
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaConsentimiento {
  id: string;
  tipo: string;
  version: string;
  aceptado_en: Date;
  ip: string | null;
  otorgado_por: string;
  registrado_por: string | null;
  solicitud_id: string | null;
  aceptado: boolean;
  xmin: string;
}

export async function consentimientosDe(academiaId: string, alumnoId: string): Promise<FilaConsentimiento[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT id, tipo::text AS tipo, version, aceptado_en, host(ip) AS ip, otorgado_por::text AS otorgado_por, registrado_por, solicitud_id,
            aceptado, xmin::text AS xmin
       FROM consentimientos WHERE academia_id = $1::uuid AND alumno_id = $2::uuid ORDER BY aceptado_en, tipo`,
    [academiaId, alumnoId],
    { academiaId },
  );
  return rows as FilaConsentimiento[];
}

/** Una autorización de imagen registrada por recepción (014): sin solicitud y con `registrado_por`. */
export async function registrarImagenEnRecepcion(
  x: AlumnoSembrado042,
  registradoPor: string,
  aceptado: boolean,
  aceptadoEn: Date,
): Promise<void> {
  await ejecutarComo(
    'propietario',
    `INSERT INTO consentimientos (academia_id, alumno_id, registrado_por, tipo, version, aceptado_en, ip, otorgado_por, aceptado)
     VALUES ($1::uuid, $2::uuid, $3::uuid, 'IMAGEN', 'v1-prueba', $4::timestamptz, '203.0.113.7', 'TITULAR', $5)`,
    [x.academiaId, x.id, registradoPor, aceptadoEn, aceptado],
    { academiaId: x.academiaId },
  );
}

export interface FilaCambio {
  id: string;
  auditoria_id: string;
  alumno_id: string;
  valores_antes: Record<string, unknown>;
  valores_despues: Record<string, unknown>;
  creado_en: Date;
}

export async function historialDe(academiaId: string, alumnoId?: string): Promise<FilaCambio[]> {
  const existe = await ejecutarComo(
    'propietario',
    "SELECT pg_catalog.to_regclass('public.cambios_datos_alumno') IS NOT NULL AS existe",
  );
  if (!(existe.rows[0] as { existe: boolean }).existe) {
    throw new Error('Falta la funcionalidad de la 042: no existe la tabla cambios_datos_alumno.');
  }
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT id, auditoria_id, alumno_id, valores_antes, valores_despues, creado_en FROM cambios_datos_alumno
      WHERE academia_id = $1::uuid AND ($2::uuid IS NULL OR alumno_id = $2::uuid)`,
    [academiaId, alumnoId ?? null],
    { academiaId },
  );
  return rows as FilaCambio[];
}

// ---------------------------------------------------------------------------------------------------------------------
// Fallos provocados en la base
// ---------------------------------------------------------------------------------------------------------------------

const comoDueno = (sql: string) => ejecutarComo('propietario', sql);

export async function quitarFallo(): Promise<void> {
  await comoDueno('DROP FUNCTION IF EXISTS public.zz_fallo_042b() CASCADE');
}

/**
 * Un trigger `BEFORE` que hace fallar la escritura. El error lleva en su mensaje y en su detalle la fila entera (la nueva y, si la hay, la
 * anterior), como el «Failing row contains» de PostgreSQL: así se comprueba que ese texto no llega a la respuesta ni al registro técnico.
 */
export async function provocarFallo(
  tabla: string,
  momento: 'INSERT' | 'UPDATE' | 'INSERT OR UPDATE',
  condicion = '',
): Promise<void> {
  await quitarFallo();
  await comoDueno(
    `CREATE FUNCTION public.zz_fallo_042b() RETURNS trigger LANGUAGE plpgsql AS $$
     DECLARE fila text := pg_catalog.to_jsonb(NEW)::text;
     BEGIN
       IF TG_OP = 'UPDATE' THEN fila := fila || pg_catalog.to_jsonb(OLD)::text; END IF;
       RAISE EXCEPTION 'fallo provocado %', fila USING DETAIL = fila;
     END $$`,
  );
  await comoDueno(
    `CREATE TRIGGER zz_fallo_042b BEFORE ${momento} ON public.${tabla} FOR EACH ROW ${condicion} EXECUTE FUNCTION public.zz_fallo_042b()`,
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Un alumno con textos irrepetibles, y sus reemplazos
// ---------------------------------------------------------------------------------------------------------------------

export interface DatosUnicos {
  alumno: DatosPersonales042;
  fichaMedica: FichaMedica042;
  apoderado: Apoderado042;
}

function datosUnicos(cuando: 'Antes' | 'Despues'): DatosUnicos {
  const antes = cuando === 'Antes';
  const marca = cuando.toUpperCase();
  return {
    alumno: {
      dni: dniInventado(),
      nombres: `Zoraida ${cuando}`,
      apellidos: `Quispe ${cuando}`,
      fechaNacimiento: antes ? '1993-07-23' : '1994-08-24',
      telefono: antes ? '973158246' : '984269357',
      correo: `alumna.${cuando.toLowerCase()}.zq@ejemplo.test`,
      direccion: `Jr. Direccion ${cuando} Zq 17`,
      gradoColegio: antes ? 'SECUNDARIA_5' : 'SUPERIOR_TECNICO',
    },
    fichaMedica: {
      tipoSangre: antes ? 'AB_NEGATIVO' : 'O_NEGATIVO',
      enfermedades: `ENFERMEDAD-${marca}-ZQ`,
      alergias: `ALERGIA-${marca}-ZQ`,
      medicamentos: `MEDICAMENTO-${marca}-ZQ`,
      seguro: `SEGURO-${marca}-ZQ`,
      contactoEmergencia: { nombre: `Contacto ${cuando} Zq`, telefono: antes ? '962047135' : '961158246' },
    },
    apoderado: {
      nombres: `Apoderada ${cuando}`,
      apellidos: `Zarate ${cuando}`,
      dni: dniInventado(),
      telefono: antes ? '951736428' : '952847539',
      parentesco: antes ? 'OTRO_APODERADO' : 'PADRE',
      correo: `apoderada.${cuando.toLowerCase()}.zq@ejemplo.test`,
    },
  };
}

/**
 * Siembra un alumno mayor de edad con apoderado y con textos irrepetibles en todos sus campos, y devuelve además los datos nuevos (también
 * irrepetibles) con los que editarlo entero.
 */
export async function sembrarAlumnoUnico(
  e: EscenarioInscripcion,
  opciones: OpcionesAlumno042 = {},
): Promise<{ x: AlumnoSembrado042; antes: DatosUnicos; despues: DatosUnicos }> {
  const antes = datosUnicos('Antes');
  const despues = datosUnicos('Despues');
  const x = await sembrarAlumno042(e, {
    apoderado: true,
    dni: antes.alumno.dni,
    nombres: antes.alumno.nombres,
    apellidos: antes.alumno.apellidos,
    fechaNacimiento: antes.alumno.fechaNacimiento,
    ...opciones,
  });
  const a = antes.alumno;
  const f = antes.fichaMedica;
  const p = antes.apoderado;
  const poner = (sql: string, valores: unknown[]) =>
    ejecutarComo('propietario', sql, [x.id, ...valores], { academiaId: x.academiaId });
  await poner(
    'UPDATE alumnos SET telefono = $2, correo = $3, direccion = $4, grado_colegio = $5::grado_colegio WHERE id = $1::uuid',
    [a.telefono, a.correo, a.direccion, a.gradoColegio],
  );
  await poner(
    `UPDATE fichas_medicas SET tipo_sangre = $2::tipo_sangre, enfermedades = $3, alergias = $4, medicamentos = $5, seguro = $6,
            contacto_emergencia_nombre = $7, contacto_emergencia_telefono = $8 WHERE alumno_id = $1::uuid`,
    [
      f.tipoSangre,
      f.enfermedades,
      f.alergias,
      f.medicamentos,
      f.seguro,
      f.contactoEmergencia?.nombre,
      f.contactoEmergencia?.telefono,
    ],
  );
  await poner(
    `UPDATE apoderados SET nombres = $2, apellidos = $3, dni = $4, telefono = $5, parentesco = $6::parentesco, correo = $7
      WHERE alumno_id = $1::uuid`,
    [p.nombres, p.apellidos, p.dni, p.telefono, p.parentesco, p.correo],
  );
  x.datos.alumno = { ...a };
  x.datos.fichaMedica = structuredClone(f);
  x.datos.apoderado = { ...p };
  return { x, antes, despues };
}

/** Los textos libres de unos datos únicos (nombres, números, fechas, correos y textos médicos), sin los valores de listas cerradas. */
export function textosLibresDe(d: DatosUnicos): string[] {
  const cerradas = [d.alumno.gradoColegio, d.fichaMedica.tipoSangre, d.apoderado.parentesco];
  return [d.alumno, d.fichaMedica, d.fichaMedica.contactoEmergencia ?? {}, d.apoderado]
    .flatMap((bloque): unknown[] => Object.values(bloque))
    .filter((valor): valor is string => typeof valor === 'string' && !cerradas.includes(valor));
}

/** Todos los valores, también los de listas cerradas (tipo de sangre, grado y parentesco). */
export function todosLosValoresDe(d: DatosUnicos): string[] {
  return [...textosLibresDe(d), d.alumno.gradoColegio, d.fichaMedica.tipoSangre, d.apoderado.parentesco].filter(
    (valor): valor is string => typeof valor === 'string',
  );
}
