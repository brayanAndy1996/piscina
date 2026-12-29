// spec: 038-cupo-por-hora (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { ponerHorario, sesionesAsistidas } from '../../utilidades/dia-y-hora';
import {
  type AlumnoDeAsistencia,
  asistenciasDe,
  cambiarMatricula,
  clasesUsadasDe,
  crearAlumnoDeAsistencia,
  en,
  enLima,
  type EscenarioDeAsistencia,
  instantaneaDeAsistencia,
  LUNES,
  marcar,
  ponerPagoEnVerificacion,
  rechazoDe,
  resultadoDe,
  type Via,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { prepararEscenarioDe009b, registrarPosterior } from '../../utilidades/escenario-faltas';
import { crearClaseDePrueba } from '../../utilidades/planes-clases';

// Criterio 7 (crítico, P4, RN-14 a RN-16): un alumno con el lunes 07:00 sin entrenador marca por QR o a mano: 201, descuenta una clase y la fila queda con `clase_id` nulo, nivel y hora 07:00; la respuesta lleva
// `clase.id: null`. Valen igual los rechazos de la 009 en su orden (con `CLASE_CERRADA` de la 017a), la tolerancia, el doble clic, el registro posterior y su auditoría; si la clase se crea entre dos marcados, no se registra dos veces.
// Lecturas elegidas: (1) la ventana es la de la hora del horario, con los mismos bordes de la 009 (07:00:00.000 entra, 08:00:00.000 no); (2) `claseDeHoy` de `FUERA_DE_HORARIO` son las horas del horario;
// (3) la auditoría del registro posterior lleva `claseId` nulo (u omitido).

const DE_07 = { horaInicio: '07:00', horaFin: '08:00' };

describe('marcar sin clase (criterio 7)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe009b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;

  async function alumnoSinClase(
    opciones: Parameters<typeof crearAlumnoDeAsistencia>[2] = {},
  ): Promise<AlumnoDeAsistencia> {
    const alumno = await crearAlumnoDeAsistencia(ctx, esc, opciones);
    await ponerHorario(A(), alumno.matriculaId, [{ dia: 1, hora: '07:00' }]);
    return alumno;
  }

  const secretaria = (hora: string, dia = LUNES) => en(ctx, esc, enLima(dia, hora)).secretaria;
  const guardadas = async (alumnoId: string) => (await sesionesAsistidas(A())).filter((s) => s.alumno_id === alumnoId);
  const crearLaClase = () =>
    crearClaseDePrueba(A(), esc.e.entrenadorA.id, { nivel: 'BASICO', dia_semana: 1, hora_inicio: '07:00' });

  describe.each<Via>(['QR', 'MANUAL'])('por la vía %s', (via) => {
    it('criterio 7: a las 07:05 responde 201 PUNTUAL con `clase.id` null, descuenta una clase y guarda `clase_id` nulo, el nivel y las 07:00', async () => {
      const alumno = await alumnoSinClase();

      const resultado = resultadoDe(await marcar(ctx, via, secretaria('07:05'), alumno));

      expect(resultado.clase).toEqual({ id: null, nivel: 'BASICO', diaSemana: 1, ...DE_07 });
      expect(resultado.asistencia).toMatchObject({ estadoLlegada: 'PUNTUAL', horaLlegada: '07:05' });
      expect(resultado.clases).toEqual({ usadas: 1, totales: 12, restantes: 11 });
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
      expect(await guardadas(alumno.alumnoId)).toEqual([
        { alumno_id: alumno.alumnoId, clase_id: null, nivel: 'BASICO', hora: '07:00', fecha: LUNES, tipo: 'NORMAL' },
      ]);
    });

    it.each([
      ['07:00:00.000', 'PUNTUAL'],
      ['07:10:59.999', 'PUNTUAL'],
      ['07:11:00.000', 'TARDE'],
      ['07:59:59.999', 'TARDE'],
    ])('criterio 7: a las %s llega %s (tolerancia de 10 minutos)', async (hora, estado) => {
      const alumno = await alumnoSinClase();

      const resultado = resultadoDe(await marcar(ctx, via, secretaria(hora), alumno));

      expect(resultado.asistencia.estadoLlegada).toBe(estado);
    });

    it.each(['06:59:59.999', '08:00:00.000'])(
      'criterio 7: a las %s está fuera de horario, con las horas de su horario en `claseDeHoy` y sin escribir',
      async (hora) => {
        const alumno = await alumnoSinClase();
        const cookie = secretaria(hora);
        const antes = await instantaneaDeAsistencia(esc.e);

        const detalles = rechazoDe(await marcar(ctx, via, cookie, alumno), 'FUERA_DE_HORARIO', 'AMARILLA');

        expect(detalles.claseDeHoy).toEqual(DE_07);
        expect(await instantaneaDeAsistencia(esc.e)).toBe(antes);
      },
    );
  });

  describe('los rechazos, en su orden (la primera validación que falla decide)', () => {
    type Condicion =
      'inactivo' | 'yaMarco' | 'enVerificacion' | 'vencida' | 'sinClases' | 'cerrada' | 'noIncluida' | 'fuera';

    const CASOS: [string, readonly Condicion[], string, 'ROJA' | 'AMARILLA'][] = [
      ['inactivo, sin clases y fuera de horario', ['inactivo', 'sinClases', 'fuera'], 'ALUMNO_INACTIVO', 'ROJA'],
      [
        'ya marcó, sin clases y fuera de horario',
        ['yaMarco', 'sinClases', 'fuera'],
        'ASISTENCIA_YA_REGISTRADA',
        'AMARILLA',
      ],
      ['con el pago en verificación y fuera de horario', ['enVerificacion', 'fuera'], 'PAGO_EN_VERIFICACION', 'ROJA'],
      ['vencido y fuera de horario', ['vencida', 'fuera'], 'MENSUALIDAD_NO_VIGENTE', 'ROJA'],
      [
        'sin clases, fuera de horario y no incluida',
        ['sinClases', 'fuera', 'noIncluida'],
        'SIN_CLASES_RESTANTES',
        'ROJA',
      ],
      ['fuera de horario con la hora cerrada', ['fuera', 'cerrada', 'noIncluida'], 'FUERA_DE_HORARIO', 'AMARILLA'],
      ['con la piscina cerrada y la clase no incluida', ['cerrada', 'noIncluida'], 'CLASE_CERRADA', 'AMARILLA'],
      ['con la matrícula creada después de las 07:00', ['noIncluida'], 'CLASE_NO_INCLUIDA', 'AMARILLA'],
    ];

    it.each(CASOS)('criterio 7: un alumno %s', async (_nombre, condiciones, codigo, alerta) => {
      const tiene = (c: Condicion) => condiciones.includes(c);
      const alumno = await alumnoSinClase({
        matriculaCreadaEn: tiene('noIncluida') ? enLima(LUNES, '07:03') : undefined,
      });
      if (tiene('yaMarco')) resultadoDe(await marcar(ctx, 'QR', secretaria('07:01'), alumno));
      if (tiene('sinClases')) await cambiarMatricula(A(), alumno.matriculaId, { clases_usadas: 12 });
      if (tiene('enVerificacion')) {
        await ponerPagoEnVerificacion(esc, { ...alumno, claseId: esc.e.lunes.id });
      }
      if (tiene('vencida')) await cambiarMatricula(A(), alumno.matriculaId, { estado: 'FINALIZADA' });
      if (tiene('inactivo')) await cambiarAlumno(A(), alumno.alumnoId, { estado: 'INACTIVO' });
      if (tiene('cerrada')) await sembrarCierre(esc, { fecha: LUNES, horaInicio: '07:00', horaFin: '08:00' });
      const cookie = secretaria(tiene('fuera') ? '09:30' : '07:05');
      const antes = await instantaneaDeAsistencia(esc.e);

      const respuesta = await marcar(ctx, 'QR', cookie, alumno);

      rechazoDe(respuesta, codigo, alerta);
      expect(await instantaneaDeAsistencia(esc.e), 'un rechazo no escribe ni descuenta').toBe(antes);
    });
  });

  describe('doble clic y simultáneos', () => {
    it('criterio 7: repetir la misma clave responde 200 `repetida` con `clase.id` null, sin otra fila ni otro descuento', async () => {
      const alumno = await alumnoSinClase();
      const cookie = secretaria('07:05');
      const clave = randomUUID();

      resultadoDe(await marcar(ctx, 'QR', cookie, alumno, { claveIdempotencia: clave }));
      const repetida = resultadoDe(await marcar(ctx, 'QR', cookie, alumno, { claveIdempotencia: clave }), 200);

      expect(repetida.repetida).toBe(true);
      expect(repetida.clase.id).toBeNull();
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
    });

    it('criterio 7: seis marcados a la vez con claves distintas dejan una sola asistencia y un descuento; los otros cinco, ya registrada', async () => {
      const alumno = await alumnoSinClase();
      const cookie = secretaria('07:05');

      const respuestas = await Promise.all(
        Array.from({ length: 6 }, (_, i) => marcar(ctx, i % 2 === 0 ? 'QR' : 'MANUAL', cookie, alumno)),
      );

      expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
      for (const r of respuestas.filter((x) => x.status === 409)) {
        expect(r.body?.['codigo']).toBe('ASISTENCIA_YA_REGISTRADA');
      }
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
    });
  });

  describe('la clase se crea entre dos marcados', () => {
    it.each<Via>(['QR', 'MANUAL'])(
      'criterio 7: tras marcar sin clase y crear la clase, volver a marcar por %s no registra otra ni descuenta otra vez',
      async (via) => {
        const alumno = await alumnoSinClase();
        resultadoDe(await marcar(ctx, 'QR', secretaria('07:05'), alumno));
        await crearLaClase();

        rechazoDe(await marcar(ctx, via, secretaria('07:20'), alumno), 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');

        expect((await guardadas(alumno.alumnoId)).map((s) => s.clase_id)).toEqual([null]);
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
      },
    );

    it('criterio 7: el registro posterior después de crear la clase tampoco la duplica', async () => {
      const alumno = await alumnoSinClase();
      resultadoDe(await marcar(ctx, 'QR', secretaria('07:05'), alumno));
      await crearLaClase();

      const respuesta = await registrarPosterior(ctx, secretaria('09:00'), alumno.alumnoId, LUNES, '07:05');

      rechazoDe(respuesta, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
    });

    it('criterio 7: quien marca después de creada la clase ya lleva su `clase.id`', async () => {
      const alumno = await alumnoSinClase();
      const clase = await crearLaClase();

      const resultado = resultadoDe(await marcar(ctx, 'QR', secretaria('07:05'), alumno));

      expect(resultado.clase).toEqual({ id: clase.id, nivel: 'BASICO', diaSemana: 1, ...DE_07 });
      expect((await guardadas(alumno.alumnoId)).map((s) => [s.clase_id, s.hora])).toEqual([[clase.id, '07:00']]);
    });
  });

  describe('el registro posterior', () => {
    it('criterio 7: registra con `clase_id` nulo y la hora del horario, descuenta y lo deja en la auditoría', async () => {
      const alumno = await alumnoSinClase();

      const resultado = resultadoDe(
        await registrarPosterior(ctx, secretaria('09:00'), alumno.alumnoId, LUNES, '07:15'),
      );

      expect(resultado.clase).toEqual({ id: null, nivel: 'BASICO', diaSemana: 1, ...DE_07 });
      expect(resultado.asistencia).toMatchObject({ estadoLlegada: 'TARDE', registroPosterior: true });
      expect((await guardadas(alumno.alumnoId)).map((s) => [s.clase_id, s.nivel, s.hora])).toEqual([
        [null, 'BASICO', '07:00'],
      ]);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
      const auditorias = await leerAuditoriaDeAcademia(A(), 'ASISTENCIA_POSTERIOR_REGISTRADA');
      expect(auditorias).toHaveLength(1);
      expect(auditorias[0]).toMatchObject({ entidad_id: resultado.asistencia.id, actor_id: esc.e.secretariaA.id });
      const datos = auditorias[0]?.datos_despues as Record<string, unknown>;
      expect(datos['claseId'] ?? null).toBeNull();
      expect(datos).toMatchObject({ alumnoId: alumno.alumnoId, fecha: LUNES, horaLlegada: '07:15' });
    });

    it.each([
      ['antes de que termine la hora', '07:30', '07:05', 'CLASE_NO_TERMINADA'],
      ['con una hora de llegada fuera de la sesión', '09:00', '08:00', 'HORA_FUERA_DE_LA_CLASE'],
    ])('criterio 7: %s se rechaza sin escribir', async (_nombre, ahora, llegada, codigo) => {
      const alumno = await alumnoSinClase();
      const cookie = secretaria(ahora);
      const antes = await instantaneaDeAsistencia(esc.e);

      const respuesta = await registrarPosterior(ctx, cookie, alumno.alumnoId, LUNES, llegada);

      rechazoDe(respuesta, codigo, 'AMARILLA');
      expect(await instantaneaDeAsistencia(esc.e)).toBe(antes);
    });

    it('criterio 7: con la piscina cerrada a las 07:00, el registro posterior es CLASE_CERRADA', async () => {
      const alumno = await alumnoSinClase();
      await sembrarCierre(esc, { fecha: LUNES, horaInicio: '07:00', horaFin: '08:00' });

      const respuesta = await registrarPosterior(ctx, secretaria('09:00'), alumno.alumnoId, LUNES, '07:05');

      rechazoDe(respuesta, 'CLASE_CERRADA', 'AMARILLA');
      expect(await asistenciasDe(A(), alumno.alumnoId)).toEqual([]);
    });
  });
});
