import { ID_ALUMNO } from '../carnet/pruebas-carnet';

/** Datos de prueba de las fotos y del uso de imagen (spec 014a), compartidos por las pruebas de componentes de 011 a 014. Inventados. */

export const ID_FOTO_1 = 'f1111111-1111-4111-8111-111111111111';
export const ID_FOTO_2 = 'f2222222-2222-4222-8222-222222222222';
export const ID_FOTO_3 = 'f3333333-3333-4333-8333-333333333333';

export const ERNESTO = { nombres: 'Ernesto', apellidos: 'Valdivia Soto' };
export const BEATRIZ = { nombres: 'Beatriz', apellidos: 'Montoya Ríos' };
export const ROSA = { nombres: 'Rosa', apellidos: 'Quispe Mamani' };

export const RUTA_FOTOS_DEL_ALUMNO = `GET /api/multimedia/alumnos/${ID_ALUMNO}`;
export const RUTA_SUBIR_FOTO = `POST /api/multimedia/alumnos/${ID_ALUMNO}`;
export const RUTA_MIS_FOTOS = 'GET /api/mi-panel/multimedia';
export const RUTA_CONSENTIMIENTO = `GET /api/alumnos/${ID_ALUMNO}/consentimiento-imagen`;
export const RUTA_REGISTRAR_CONSENTIMIENTO = `POST /api/alumnos/${ID_ALUMNO}/consentimiento-imagen`;
export const rutaBorrarFoto = (id: string) => `DELETE /api/multimedia/${id}`;

export function foto(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    mes: '2026-11',
    tipo: 'FOTO',
    ancho: 1200,
    alto: 800,
    subidaEn: '2026-11-20T15:00:00.000Z',
    subidoPor: ERNESTO,
    ...extra,
  };
}

/** Una foto en la lista del personal y del entrenador (041b): la de `foto` con su estado y el motivo del rechazo. */
export function fotoDelPersonal(id: string, extra: Record<string, unknown> = {}) {
  return foto(id, { estado: 'VISIBLE', motivoRechazo: null, ...extra });
}

/** `GET /api/multimedia/alumnos/{id}`: las fotos que la sesión ve del alumno, con el mes en curso de la API. */
export function fotosDelAlumno(extra: Record<string, unknown> = {}) {
  return {
    mesEnCurso: '2026-11',
    alumno: { id: ID_ALUMNO, nombres: 'Lucía Fernanda', apellidos: 'Prado Quispe' },
    consentimientoImagen: true,
    subidasDelMes: { usadas: 2, maximo: 20 },
    multimedia: [
      fotoDelPersonal(ID_FOTO_1),
      fotoDelPersonal(ID_FOTO_2, { subidaEn: '2026-11-05T15:00:00.000Z' }),
      fotoDelPersonal(ID_FOTO_3, { mes: '2026-10', subidaEn: '2026-10-28T15:00:00.000Z', subidoPor: BEATRIZ }),
    ],
    ...extra,
  };
}

/** `GET /api/mi-panel/multimedia`. */
export function misFotos(extra: Record<string, unknown> = {}) {
  return {
    consentimientoImagen: true,
    multimedia: [
      foto(ID_FOTO_1),
      foto(ID_FOTO_2, { subidaEn: '2026-11-05T15:00:00.000Z' }),
      foto(ID_FOTO_3, { mes: '2026-10', subidaEn: '2026-10-28T15:00:00.000Z', subidoPor: BEATRIZ }),
    ],
    ...extra,
  };
}

/** `GET /api/alumnos/{id}/consentimiento-imagen`: autorizado desde la inscripción, por el apoderado. */
export function consentimiento(extra: Record<string, unknown> = {}) {
  return {
    esMenor: true,
    vigente: {
      aceptado: true,
      otorgadoPor: 'APODERADO',
      origen: 'INSCRIPCION',
      registradoEn: '2026-11-02T15:00:00.000Z',
    },
    ...extra,
  };
}

export const SIN_CONSENTIMIENTO = { esMenor: true, vigente: null };
