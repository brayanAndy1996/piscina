import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  ALERTAS,
  asistenciaDelMesSchema,
  CODIGOS_RECHAZO_ASISTENCIA,
  mesDeAsistenciaSchema,
  rechazoAsistenciaSchema,
  registrarAsistenciaManualSchema,
  registrarAsistenciaPosteriorSchema,
  registrarAsistenciaQrSchema,
  resultadoAsistenciaSchema,
} from './index';

const alumno = { id: randomUUID(), nombres: 'Valeria', apellidos: 'Mendoza Salas', nivel: 'BASICO', foto: null };
const clases = { usadas: 1, totales: 12, restantes: 11 };

describe('contratos de la asistencia (009a)', () => {
  it('el cuerpo del QR es estricto: contenido de hasta 200 caracteres y una clave UUID', () => {
    const clave = randomUUID();
    expect(registrarAsistenciaQrSchema.safeParse({ contenido: '', claveIdempotencia: clave }).success).toBe(true);
    expect(
      registrarAsistenciaQrSchema.safeParse({ contenido: 'x'.repeat(200), claveIdempotencia: clave }).success,
    ).toBe(true);
    expect(
      registrarAsistenciaQrSchema.safeParse({ contenido: 'x'.repeat(201), claveIdempotencia: clave }).success,
    ).toBe(false);
    expect(registrarAsistenciaQrSchema.safeParse({ contenido: 42, claveIdempotencia: clave }).success).toBe(false);
    expect(registrarAsistenciaQrSchema.safeParse({ contenido: 'a', claveIdempotencia: 'no-es-uuid' }).success).toBe(
      false,
    );
    expect(
      registrarAsistenciaQrSchema.safeParse({ contenido: 'a', claveIdempotencia: clave, academiaId: clave }).success,
    ).toBe(false);
  });

  it('el cuerpo manual es estricto: un texto como alumnoId (el 404 lo decide la API) y una clave UUID', () => {
    const clave = randomUUID();
    expect(
      registrarAsistenciaManualSchema.safeParse({ alumnoId: randomUUID(), claveIdempotencia: clave }).success,
    ).toBe(true);
    expect(
      registrarAsistenciaManualSchema.safeParse({ alumnoId: 'no-es-uuid', claveIdempotencia: clave }).success,
    ).toBe(true);
    expect(registrarAsistenciaManualSchema.safeParse({ alumnoId: 42, claveIdempotencia: clave }).success).toBe(false);
    expect(registrarAsistenciaManualSchema.safeParse({ claveIdempotencia: clave }).success).toBe(false);
  });

  it('cada código de rechazo tiene su alerta (criterio 7)', () => {
    expect(CODIGOS_RECHAZO_ASISTENCIA).toEqual({
      ALUMNO_INACTIVO: 'ROJA',
      ASISTENCIA_YA_REGISTRADA: 'AMARILLA',
      PAGO_EN_VERIFICACION: 'ROJA',
      MENSUALIDAD_NO_VIGENTE: 'ROJA',
      SIN_CLASES_RESTANTES: 'ROJA',
      FUERA_DE_HORARIO: 'AMARILLA',
      CLASE_NO_INCLUIDA: 'AMARILLA',
      FECHA_NO_PERMITIDA: 'AMARILLA',
      CLASE_NO_TERMINADA: 'AMARILLA',
      HORA_FUERA_DE_LA_CLASE: 'AMARILLA',
      CLASE_CERRADA: 'AMARILLA',
      // 043b (criterio 27): quien asiste sin pagar y encuentra su hora llena.
      HORA_LLENA: 'ROJA',
    });
    for (const alerta of Object.values(CODIGOS_RECHAZO_ASISTENCIA)) expect(ALERTAS).toContain(alerta);
  });

  it('el resultado y el rechazo son estrictos: ni el DNI ni un campo de más', () => {
    const resultado = {
      asistencia: {
        id: randomUUID(),
        fecha: '2026-11-16',
        horaLlegada: '18:05',
        llegadaEn: '2026-11-16T23:05:00.000Z',
        estadoLlegada: 'PUNTUAL',
        metodo: 'QR',
        registroPosterior: false,
      },
      alumno,
      clase: { id: randomUUID(), nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' },
      clases,
      repetida: false,
    };
    expect(resultadoAsistenciaSchema.safeParse(resultado).success).toBe(true);
    expect(resultadoAsistenciaSchema.safeParse({ ...resultado, alumno: { ...alumno, dni: '47811902' } }).success).toBe(
      false,
    );
    expect(resultadoAsistenciaSchema.safeParse({ ...resultado, token: 'x' }).success).toBe(false);

    const rechazo = { alerta: 'AMARILLA', alumno, claseDeHoy: null, asistenciaDeHoy: null, clases: null };
    expect(rechazoAsistenciaSchema.safeParse(rechazo).success).toBe(true);
    expect(rechazoAsistenciaSchema.safeParse({ ...rechazo, alerta: 'VERDE' }).success).toBe(false);
    expect(rechazoAsistenciaSchema.safeParse({ ...rechazo, dni: '1' }).success).toBe(false);
  });
});

describe('contratos de las faltas, el registro posterior y la consulta del mes (009b)', () => {
  const posterior = {
    alumnoId: randomUUID(),
    fecha: '2026-11-16',
    horaLlegada: '18:05',
    motivo: 'La secretaria no estaba en la entrada',
    claveIdempotencia: randomUUID(),
  };

  it('el registro posterior es estricto: UUID, fecha AAAA-MM-DD, hora HH:MM y un motivo de 3 a 200 caracteres visibles', () => {
    expect(registrarAsistenciaPosteriorSchema.safeParse(posterior).success).toBe(true);
    for (const cambio of [
      { alumnoId: 'no-es-uuid' },
      { fecha: '16/11/2026' },
      { fecha: '2026-02-30' },
      { horaLlegada: '18:5' },
      { horaLlegada: '24:00' },
      { horaLlegada: '18:05:00' },
      { motivo: 'ab' },
      { motivo: 'm'.repeat(201) },
      { motivo: '\u2800\u2800\u2800\u2800' },
      { claveIdempotencia: 'x' },
      { academiaId: randomUUID() },
    ]) {
      expect(
        registrarAsistenciaPosteriorSchema.safeParse({ ...posterior, ...cambio }).success,
        JSON.stringify(cambio),
      ).toBe(false);
    }
  });

  it('el mes de la consulta va de 2000-01 a 9999-12', () => {
    for (const mes of ['2000-01', '2026-11', '9999-12'])
      expect(mesDeAsistenciaSchema.safeParse(mes).success, mes).toBe(true);
    for (const mes of ['1999-12', '10000-01', '2026-13', '2026-00', '2026-1', '2026-11-01', '2026-11x'])
      expect(mesDeAsistenciaSchema.safeParse(mes).success, mes).toBe(false);
  });

  it('la consulta del mes es estricta: asistencias y faltas por fecha, sin DNI ni motivo', () => {
    const clase = { horaInicio: '18:00', horaFin: '19:00' };
    const consulta = {
      mes: '2026-11',
      matricula: { clasesTotales: 12, clasesUsadas: 1, clasesRestantes: 11 },
      registros: [
        {
          tipo: 'ASISTENCIA',
          fecha: '2026-11-02',
          clase,
          horaLlegada: '18:03',
          estadoLlegada: 'PUNTUAL',
          metodo: 'QR',
          registroPosterior: false,
          faltaCubierta: false,
        },
        { tipo: 'FALTA', fecha: '2026-11-09', clase },
      ],
    };
    expect(asistenciaDelMesSchema.safeParse(consulta).success).toBe(true);
    expect(asistenciaDelMesSchema.safeParse({ ...consulta, matricula: null, registros: [] }).success).toBe(true);
    expect(asistenciaDelMesSchema.safeParse({ ...consulta, dni: '1' }).success).toBe(false);
    expect(
      asistenciaDelMesSchema.safeParse({
        ...consulta,
        registros: [{ tipo: 'FALTA', fecha: '2026-11-09', clase, motivo: 'x' }],
      }).success,
    ).toBe(false);
  });
});
