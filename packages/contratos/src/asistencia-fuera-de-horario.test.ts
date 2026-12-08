import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  asistenciaDelMesSchema,
  autorizarAsistenciaSchema,
  CODIGOS_AUTORIZACION,
  CODIGOS_RECHAZO_ASISTENCIA,
  clasesParaAutorizarSchema,
  MOTIVOS_CLASE_NO_EN_CURSO,
  resultadoAsistenciaSchema,
} from './index';

const alumno = { id: randomUUID(), nombres: 'Valeria', apellidos: 'Mendoza Salas', nivel: 'BASICO', foto: null };
const base = { claseId: randomUUID(), motivo: 'Llegó tarde por el tráfico', claveIdempotencia: randomUUID() };

describe('contratos de la asistencia autorizada en otro horario (020, criterio 35)', () => {
  it('el cuerpo es una unión estricta: por QR (contenido) o manual (alumnoId), nunca las dos', () => {
    expect(autorizarAsistenciaSchema.safeParse({ ...base, contenido: 'AQ-abc' }).success).toBe(true);
    expect(autorizarAsistenciaSchema.safeParse({ ...base, contenido: '' }).success).toBe(true);
    expect(autorizarAsistenciaSchema.safeParse({ ...base, alumnoId: 'no-es-uuid' }).success).toBe(true);
    expect(autorizarAsistenciaSchema.safeParse({ ...base, alumnoId: randomUUID() }).success).toBe(true);
    expect(autorizarAsistenciaSchema.safeParse({ ...base, contenido: 'x', alumnoId: randomUUID() }).success).toBe(
      false,
    );
    expect(autorizarAsistenciaSchema.safeParse(base).success).toBe(false);
    expect(autorizarAsistenciaSchema.safeParse({ ...base, contenido: 'x'.repeat(201) }).success).toBe(false);
    expect(autorizarAsistenciaSchema.safeParse({ ...base, contenido: 'x', academiaId: randomUUID() }).success).toBe(
      false,
    );
    expect(autorizarAsistenciaSchema.safeParse({ ...base, alumnoId: 42 }).success).toBe(false);
  });

  it('la clase y la clave son UUID, y el motivo tiene de 3 a 200 caracteres visibles', () => {
    const con = (campos: object) => autorizarAsistenciaSchema.safeParse({ ...base, contenido: 'x', ...campos }).success;
    expect(con({ claseId: 'no-es-uuid' })).toBe(false);
    expect(con({ claveIdempotencia: 'no-es-uuid' })).toBe(false);
    expect(con({ motivo: undefined })).toBe(false);
    expect(con({ motivo: 'ab' })).toBe(false);
    expect(con({ motivo: '          ' })).toBe(false);
    expect(con({ motivo: 'abc' })).toBe(true);
    expect(con({ motivo: 'a'.repeat(200) })).toBe(true);
    expect(con({ motivo: 'a'.repeat(201) })).toBe(false);
    expect(con({ motivo: 42 })).toBe(false);
  });

  it('los códigos propios no están entre los de rechazo de la tarjeta del escaneo', () => {
    expect([...CODIGOS_AUTORIZACION]).toEqual(['EN_SU_HORARIO', 'CLASE_NO_EN_CURSO']);
    expect([...MOTIVOS_CLASE_NO_EN_CURSO]).toEqual(['CLASE_INACTIVA', 'OTRO_DIA', 'NO_EMPIEZA', 'YA_TERMINO']);
    for (const codigo of CODIGOS_AUTORIZACION) expect(Object.keys(CODIGOS_RECHAZO_ASISTENCIA)).not.toContain(codigo);
  });

  it('la consulta de las clases en curso es estricta', () => {
    const clase = {
      id: randomUUID(),
      nivel: 'INTERMEDIO',
      horaInicio: '19:00',
      horaFin: '20:00',
      entrenador: { nombres: 'Carlos', apellidos: 'Rojas' },
      cuposLibres: 0,
      nivelDistinto: true,
    };
    const consulta = { hoy: '2026-12-14', alumno: { nivel: 'BASICO' }, claseNormalPendiente: null, clases: [clase] };
    expect(clasesParaAutorizarSchema.safeParse(consulta).success).toBe(true);
    expect(
      clasesParaAutorizarSchema.safeParse({
        ...consulta,
        claseNormalPendiente: { horaInicio: '18:00', horaFin: '19:00' },
        clases: [],
      }).success,
    ).toBe(true);
    expect(clasesParaAutorizarSchema.safeParse({ ...consulta, dni: '12345678' }).success).toBe(false);
    expect(
      clasesParaAutorizarSchema.safeParse({
        ...consulta,
        clases: [{ ...clase, entrenador: { ...clase.entrenador, dni: '1' } }],
      }).success,
    ).toBe(false);
    expect(clasesParaAutorizarSchema.safeParse({ ...consulta, clases: [{ ...clase, cuposLibres: -1 }] }).success).toBe(
      false,
    );
    expect(clasesParaAutorizarSchema.safeParse({ ...consulta, claseNormalPendiente: undefined }).success).toBe(false);
  });

  it('el resultado lleva fueraDeHorario solo si es opcional y completo', () => {
    const resultado = {
      asistencia: {
        id: randomUUID(),
        fecha: '2026-12-14',
        horaLlegada: '19:05',
        llegadaEn: '2026-12-15T00:05:00.000Z',
        estadoLlegada: 'PUNTUAL',
        metodo: 'QR',
        registroPosterior: false,
      },
      alumno,
      clase: { id: randomUUID(), nivel: 'BASICO', diaSemana: 1, horaInicio: '19:00', horaFin: '20:00' },
      clases: { usadas: 2, totales: 12, restantes: 10 },
      repetida: false,
    };
    const marca = { autorizadoPor: { nombres: 'Rosa', apellidos: 'Quispe' }, nivelDistinto: false };
    expect(resultadoAsistenciaSchema.safeParse(resultado).success).toBe(true);
    expect(resultadoAsistenciaSchema.safeParse({ ...resultado, fueraDeHorario: marca }).success).toBe(true);
    expect(resultadoAsistenciaSchema.safeParse({ ...resultado, fueraDeHorario: { nivelDistinto: true } }).success).toBe(
      false,
    );
    expect(
      resultadoAsistenciaSchema.safeParse({ ...resultado, fueraDeHorario: { ...marca, motivo: 'x' } }).success,
    ).toBe(false);
  });

  it('el registro del mes lleva fueraDeHorario: true o no lo lleva', () => {
    const registro = {
      tipo: 'ASISTENCIA',
      fecha: '2026-12-07',
      clase: { horaInicio: '19:00', horaFin: '20:00' },
      horaLlegada: '19:02',
      estadoLlegada: 'PUNTUAL',
      metodo: 'MANUAL',
      registroPosterior: false,
      faltaCubierta: true,
    };
    const mes = (r: object) => ({
      mes: '2026-12',
      matricula: { clasesTotales: 12, clasesUsadas: 1, clasesRestantes: 11 },
      registros: [r],
    });
    expect(asistenciaDelMesSchema.safeParse(mes(registro)).success).toBe(true);
    expect(asistenciaDelMesSchema.safeParse(mes({ ...registro, fueraDeHorario: true })).success).toBe(true);
    expect(asistenciaDelMesSchema.safeParse(mes({ ...registro, fueraDeHorario: false })).success).toBe(false);
  });
});
