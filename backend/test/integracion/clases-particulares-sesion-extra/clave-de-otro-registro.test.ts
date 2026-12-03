import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  asistenciasDe,
  clasesUsadasDe,
  crearAlumnoDeAsistencia,
  enLima,
  LUNES,
  marcar,
  type Via,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { codigoDe, sembrarClase, sesionesEn } from '../../utilidades/escenario-clases-particulares';
import {
  cuerpoAsistenciaParticular,
  type Escenario016b,
  leerAsistenciaDeClase,
  prepararEscenarioDe016b,
  registrarAsistenciaApi,
} from '../../utilidades/escenario-sesion-particular';

// Criterio 30 (clave de idempotencia) con la 009: la clave de la asistencia de una clase particular es de «otro registro» para el marcado de la clase grupal. Sin pruebas protegidas: las escribe quien implementa la 016b.
// Lectura elegida: un marcado (QR o manual) de la misma persona con la clave de la asistencia de su clase particular responde 409 `CLAVE_YA_USADA` y no registra nada; esa asistencia no tiene matrícula ni clase grupal que mostrar,
// así que no puede responder 200 con ella (antes de la 016b, `asistencias.clase_id` no admitía nulos y este caso no existía).

describe('la clave de una asistencia de clase particular en el marcado de la clase grupal (criterio 30)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016b;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it.each(['MANUAL', 'QR'] as const satisfies readonly Via[])(
    'el marcado %s de la misma persona con esa clave responde 409 CLAVE_YA_USADA y no marca ni descuenta',
    async (via) => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc, { clasesUsadas: 4 });
      const clase = await sembrarClase(esc, {
        estado: 'PAGADA',
        alumnoId: alumno.alumnoId,
        fecha: LUNES,
        horaInicio: '18:00',
        entrenadorId: esc.entrenadorA2.id,
      });
      const sesiones = sesionesEn(ctx, esc, enLima(LUNES, '18:05:00.000'));
      const cuerpo = cuerpoAsistenciaParticular();
      const registro = await registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id, cuerpo);
      expect(registro.status, registro.texto.slice(0, 300)).toBe(201);

      const respuesta = await marcar(ctx, via, sesiones.secretaria, alumno, {
        claveIdempotencia: cuerpo['claveIdempotencia'],
      });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([409, 'CLAVE_YA_USADA']);
      expect((await asistenciasDe(esc.e.A.id, alumno.alumnoId)).map((fila) => fila.tipo)).toEqual(['PARTICULAR']);
      expect(await clasesUsadasDe(esc.e.A.id, alumno.matriculaId)).toBe(4);
      expect(await leerAsistenciaDeClase(esc.e.A.id, clase.id)).toHaveLength(1);
    },
  );
});
