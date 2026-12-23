// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 31 y 41; D-43 punto 9): las clases se siembran sin aforo, el horario se elige por día y hora y el cupo es por hora. No cambia lo que comprueba.
import { hash } from '@node-rs/argon2';
import sharp from 'sharp';
import { dniInventado } from '../ayudas-caja';
import { sembrarCupos } from './sembrar-cupos';
import { conLaAcademia, type DatosDeLasEvaluaciones, sembrarEvaluaciones } from './sembrar-evaluaciones';

// Sembrador y ayudas de la E2E de las fotos, el consentimiento y la galería (historia 014a, criterio 31; DT-19 de 013). Escribe por SQL, como dueño de
// las tablas, en la base de pruebas (nunca la de desarrollo). Parte del escenario de las evaluaciones (`sembrar-evaluaciones.ts`): una academia propia
// con nombre único por corrida, Ernesto (entrenador de Valentina), Beatriz (otra entrenadora, con Camilo y sin Valentina), la secretaria y la cuenta
// `ALUMNO` de Valentina, que no tiene ninguna autorización de uso de imagen (como si no hubiera marcado la casilla de la inscripción). A eso le suma
// un administrador con su cuenta (clave inicial igual al DNI y cambio obligatorio). Las imágenes se generan en el código con `sharp`: nada de fotos
// reales ni archivos versionados. Lo que se lee de vuelta filtra siempre por `academia_id` (en la CI el dueño de la base es superusuario y no pasa por
// la seguridad a nivel de fila).

export interface DatosDeLasFotos extends DatosDeLasEvaluaciones {
  administrador: { dni: string; nombres: string; apellidos: string };
}

/** Siembra el escenario de las evaluaciones y le suma el administrador. */
export async function sembrarMultimedia(hoy?: string): Promise<DatosDeLasFotos> {
  const base = await sembrarEvaluaciones(hoy);
  const usados = new Set<string>([
    base.entrenador.dni,
    base.otroEntrenador.dni,
    base.secretaria.dni,
    base.alumnoConAlergia.dni,
    base.alumnoSinAviso.dni,
    base.alumnoAjeno.dni,
    base.apoderado.dni,
  ]);
  let dni = dniInventado();
  while (usados.has(dni)) dni = dniInventado();
  const administrador = { dni, nombres: 'Ana', apellidos: 'Castillo Vega' };
  const claveHash = await hash(administrador.dni);
  await conLaAcademia(base.academiaId, async (cliente) => {
    await cliente.query(
      `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
       VALUES ($1::uuid, $2, $3, $4, 'ADMIN'::rol_usuario, $5, true)`,
      [base.academiaId, administrador.dni, administrador.nombres, administrador.apellidos, claveHash],
    );
    // Todas las horas abiertas: sin cupo escrito, nadie podría inscribirse, renovar ni cambiar de horario (038b, criterio 16).
    const horas = Array.from({ length: 15 }, (_, posicion) => `${String(posicion + 6).padStart(2, '0')}:00`);
    await sembrarCupos(cliente, base.academiaId, horas);
  });
  return { ...base, administrador };
}

/** Texto único que va dentro de los metadatos de la foto de prueba: no debe aparecer en nada de lo que la API guarda o sirve. */
export const TEXTO_EN_LOS_METADATOS = 'ubicacion-secreta-e2e';

/**
 * Una foto JPEG de 1 200 × 800 inventada (un degradado) con metadatos EXIF: la descripción marcada y coordenadas GPS. La API la recodifica sin ellos
 * (criterio 9); la E2E lo comprueba con los bytes que sirve.
 */
export async function fotoConUbicacion(): Promise<Buffer> {
  const ancho = 1200;
  const alto = 800;
  const pixeles = Buffer.alloc(ancho * alto * 3);
  for (let y = 0; y < alto; y += 1) {
    for (let x = 0; x < ancho; x += 1) {
      const i = (y * ancho + x) * 3;
      pixeles[i] = Math.round((x / ancho) * 255);
      pixeles[i + 1] = Math.round((y / alto) * 255);
      pixeles[i + 2] = 160;
    }
  }
  return sharp(pixeles, { raw: { width: ancho, height: alto, channels: 3 } })
    .jpeg({ quality: 80 })
    .withExif({
      IFD0: { ImageDescription: TEXTO_EN_LOS_METADATOS },
      IFD3: {
        GPSLatitudeRef: 'S',
        GPSLatitude: '12/1 2/1 30/1',
        GPSLongitudeRef: 'W',
        GPSLongitude: '77/1 1/1 40/1',
      },
    })
    .toBuffer();
}

/** Lado mayor, en píxeles, de la foto muy ancha: pasa de los 4 000 desde los que la web achica antes de subir (DT-11). */
export const LADO_DE_LA_FOTO_MUY_ANCHA = 4400;

/** Una foto JPEG de 4 400 × 300 inventada: pesa poco pero pasa de 4 000 píxeles, así que el navegador la achica a 2 400 antes de subirla. */
export async function fotoMuyAncha(): Promise<Buffer> {
  return sharp({
    create: { width: LADO_DE_LA_FOTO_MUY_ANCHA, height: 300, channels: 3, background: { r: 30, g: 120, b: 200 } },
  })
    .jpeg({ quality: 70 })
    .toBuffer();
}

export interface EstadoDeLasFotos {
  /** Las fotos del alumno, de la más vieja a la más nueva. */
  fotos: {
    id: string;
    estado: string;
    mes: number;
    subido_por: string;
    eliminada_por: string | null;
    archivos_borrados_en: Date | null;
  }[];
  /** Los consentimientos de imagen del alumno, del más viejo al más nuevo. */
  consentimientos: {
    aceptado: boolean;
    otorgado_por: string;
    solicitud_id: string | null;
    registrado_por: string | null;
  }[];
  /** Las entradas de auditoría del consentimiento y del borrado de fotos de la academia de la corrida, en orden. */
  auditoria: string[];
}

/** Lo que quedó en la base para un alumno de la corrida. Todas las consultas filtran por `academia_id`. */
export async function leerEstadoDeLasFotos(academiaId: string, alumnoId: string): Promise<EstadoDeLasFotos> {
  return conLaAcademia(academiaId, async (cliente) => {
    const fotos = await cliente.query<EstadoDeLasFotos['fotos'][number]>(
      `SELECT id::text AS id, estado::text AS estado, mes::int AS mes, subido_por::text AS subido_por,
              eliminada_por::text AS eliminada_por, archivos_borrados_en
         FROM multimedia WHERE academia_id = $1::uuid AND alumno_id = $2::uuid ORDER BY creado_en, id`,
      [academiaId, alumnoId],
    );
    const consentimientos = await cliente.query<EstadoDeLasFotos['consentimientos'][number]>(
      `SELECT aceptado, otorgado_por::text AS otorgado_por, solicitud_id::text AS solicitud_id, registrado_por::text AS registrado_por
         FROM consentimientos
        WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND tipo = 'IMAGEN'::tipo_consentimiento
        ORDER BY aceptado_en, id`,
      [academiaId, alumnoId],
    );
    // En la academia de la corrida solo se registra el consentimiento de este alumno y solo se borran sus fotos.
    const auditoria = await cliente.query<{ accion: string }>(
      `SELECT accion FROM auditoria
        WHERE academia_id = $1::uuid AND accion IN ('CONSENTIMIENTO_IMAGEN_REGISTRADO', 'MULTIMEDIA_ELIMINADA')
        ORDER BY fecha_hora, id`,
      [academiaId],
    );
    return {
      fotos: fotos.rows,
      consentimientos: consentimientos.rows,
      auditoria: auditoria.rows.map((entrada) => entrada.accion),
    };
  });
}
