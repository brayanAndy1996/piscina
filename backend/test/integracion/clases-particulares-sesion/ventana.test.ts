// spec: 016-clases-particulares (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fijarConfiguracion } from '../../utilidades/configuracion';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  claseDe,
  codigoDe,
  leerClasePorId,
  sembrarClase,
  sesionesEn,
} from '../../utilidades/escenario-clases-particulares';
import {
  ACCION_ASISTENCIA_PARTICULAR,
  asistenciaDe,
  cuerpoAsistenciaParticular,
  DIA_DE_LA_SESION,
  type Escenario016b,
  HORA_DE_LA_SESION,
  leerAsistenciaDeClase,
  MOTIVO_POSTERIOR,
  prepararEscenarioDe016b,
  registrarAsistenciaApi,
} from '../../utilidades/escenario-sesion-particular';

// Criterio 31 (crítico, D-11, D-16, RNF-12): con la ventana `[inicio, fin)` de la 009 (`ventanaDeLaClase`) y `RELOJ`: antes del inicio, 409 `CLASE_NO_INICIADA`; dentro, sin `horaLlegada` ni `motivo` (si vienen, 400), `llegada_en` «ahora» y `registro_posterior` falso; desde el fin, registro posterior (D-16): `motivo`
// obligatorio (si falta, 409 `MOTIVO_OBLIGATORIO`) y `horaLlegada` dentro de `[inicio, fin)` de la clase (si no, 409 `HORA_FUERA_DE_LA_CLASE`), `llegada_en` = fecha + `horaLlegada` en Lima, `registro_posterior` verdadero, sin límite de días. Pruebas con `TZ=Asia/Tokyo` y la clase del 1/12/2026 de 19:00 a 20:00: a `2026-12-02T00:00:00.000Z`,
// `PUNTUAL`; a `00:10:59.999Z`, `PUNTUAL`; a `00:11:00.000Z`, `TARDE`; a `2026-12-01T23:59:59.999Z`, `CLASE_NO_INICIADA`; a `2026-12-02T01:00:00.000Z`, registro posterior.
// Lecturas estrictas elegidas: (1) todo con el proceso en UTC y en Asia/Tokyo; (2) el estado de llegada se compara por minuto, como en el criterio 10 de la 009 (19:10:59.999 es puntual y 19:11:00.000 es tarde con 10 minutos de tolerancia), con la tolerancia de la academia leída en el momento (0 y 30 minutos); en el registro posterior se calcula con la `horaLlegada`;
// (3) `horaLlegada` del posterior vale en `[inicio, fin)` por minuto: 19:00 y 19:59 valen; 18:59 y 20:00 no; (4) `horaLlegada` es `HH:MM`; la respuesta trae `horaLlegada` como `HH:MM` de Lima y `fecha` la de la clase; (5) el `motivo` del posterior se guarda tal cual (un texto ya recortado); (6) la ventana de una clase de 30 minutos (08:00 a 08:30) se comporta igual;
// (7) un rechazo (400 o 409) no cambia la clase, no deja asistencia y no audita; (8) «sin límite de días»: se registra meses después de la fecha de la clase; (9) cada prueba siembra su propia clase PAGADA.

const ZONA_ORIGINAL = process.env['TZ'];
const MOTIVO = MOTIVO_POSTERIOR;

describe.each(['UTC', 'Asia/Tokyo'])(
  'la ventana de la clase particular en America/Lima con el proceso en TZ=%s (criterio 31)',
  (zona) => {
    let ctx: AppCarnet;
    let esc: Escenario016b;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
      esc = await prepararEscenarioDe016b(ctx);
    });
    beforeEach(() => {
      process.env['TZ'] = zona;
    });
    afterEach(async () => {
      await fijarConfiguracion(esc.e.A.id, { toleranciaTardanzaMinutos: 10 });
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const A = () => esc.e.A.id;
    const pagada = (sobre: Parameters<typeof sembrarClase>[1] = {}) =>
      sembrarClase(esc, { estado: 'PAGADA', fecha: DIA_DE_LA_SESION, horaInicio: HORA_DE_LA_SESION, ...sobre });

    /** Siembra una clase PAGADA y pide el registro con la sesión de la secretaria firmada en `instante` (el reloj de la API queda en `instante`). */
    async function registrarEn(
      instante: string,
      cuerpo = cuerpoAsistenciaParticular(),
      sobre: Parameters<typeof sembrarClase>[1] = {},
    ) {
      const clase = await pagada(sobre);
      const cookie = sesionesEn(ctx, esc, new Date(instante)).secretaria;
      const respuesta = await registrarAsistenciaApi(ctx, cookie, clase.id, cuerpo);
      return { clase, respuesta };
    }

    /** La clase sigue PAGADA, sin asistencia y sin auditoría. */
    async function sinCambios(claseId: string): Promise<void> {
      expect((await leerClasePorId(A(), claseId)).estado).toBe('PAGADA');
      expect(await leerAsistenciaDeClase(A(), claseId)).toEqual([]);
      expect(
        (await leerAuditoriaDeAcademia(A(), ACCION_ASISTENCIA_PARTICULAR)).filter((f) => f.entidad_id === claseId),
      ).toEqual([]);
    }

    describe('durante la clase de 19:00 a 20:00 del martes 1/12/2026', () => {
      it.each([
        ['2026-12-02T00:00:00.000Z', 'justo al inicio (19:00:00.000)', '19:00', 'PUNTUAL'],
        ['2026-12-02T00:05:30.000Z', 'a los 5 minutos y medio (19:05:30)', '19:05', 'PUNTUAL'],
        ['2026-12-02T00:10:00.000Z', 'a los 10 minutos (19:10:00.000)', '19:10', 'PUNTUAL'],
        ['2026-12-02T00:10:59.999Z', 'un milisegundo antes de los 11 minutos (19:10:59.999)', '19:10', 'PUNTUAL'],
        ['2026-12-02T00:11:00.000Z', 'justo a los 11 minutos (19:11:00.000)', '19:11', 'TARDE'],
        ['2026-12-02T00:30:00.000Z', 'a mitad de la clase (19:30)', '19:30', 'TARDE'],
        ['2026-12-02T00:59:59.999Z', 'un milisegundo antes del fin (19:59:59.999)', '19:59', 'TARDE'],
      ])(
        '%s, %s: 201 %s %s, con la llegada «ahora» y sin registro posterior',
        async (instante, _nombre, hora, estado) => {
          const { clase, respuesta } = await registrarEn(instante);

          expect(respuesta.status, respuesta.texto).toBe(201);
          expect(claseDe(respuesta)).toMatchObject({ id: clase.id, estado: 'REALIZADA' });
          expect(asistenciaDe(respuesta)).toEqual({
            fecha: DIA_DE_LA_SESION,
            horaLlegada: hora,
            estadoLlegada: estado,
            registroPosterior: false,
          });
          const [fila] = await leerAsistenciaDeClase(A(), clase.id);
          expect(fila).toMatchObject({
            fecha: DIA_DE_LA_SESION,
            estado_llegada: estado,
            registro_posterior: false,
            motivo: null,
            metodo: 'MANUAL',
            tipo: 'PARTICULAR',
          });
          expect(fila?.llegada_en.toISOString(), 'la llegada es «ahora», con los milisegundos').toBe(instante);
          expect(fila?.registrado_en.toISOString()).toBe(instante);
        },
      );

      it.each([
        ['con una hora de llegada', { horaLlegada: '19:30' }],
        ['con un motivo', { motivo: MOTIVO }],
        ['con la hora de llegada y el motivo', { horaLlegada: '19:30', motivo: MOTIVO }],
      ])('%s responde 400 SOLICITUD_INVALIDA y no registra nada', async (_nombre, sobre) => {
        const { clase, respuesta } = await registrarEn('2026-12-02T00:30:00.000Z', cuerpoAsistenciaParticular(sobre));

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
        await sinCambios(clase.id);
      });
    });

    describe('antes del inicio: 409 CLASE_NO_INICIADA', () => {
      it.each([
        ['2026-12-01T23:59:59.999Z', 'un milisegundo antes del inicio (18:59:59.999)'],
        ['2026-12-01T23:00:00.000Z', 'una hora antes (18:00)'],
        ['2026-12-01T18:00:00.000Z', 'a mediodía (13:00)'],
        ['2026-12-01T05:00:00.000Z', 'a la medianoche de Lima del día de la clase (00:00)'],
        [
          '2026-12-01T04:59:59.999Z',
          'el día anterior, un milisegundo antes de medianoche de Lima (23:59:59.999 del 30/11)',
        ],
        ['2026-11-20T15:00:00.000Z', 'once días antes'],
      ])('a %s, %s, responde 409 y no registra nada', async (instante) => {
        const { clase, respuesta } = await registrarEn(instante);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'CLASE_NO_INICIADA']);
        await sinCambios(clase.id);
      });
    });

    describe('desde el fin: registro posterior con motivo y hora de llegada', () => {
      it.each([
        ['2026-12-02T01:00:00.000Z', 'justo al fin (20:00:00.000 del 1/12; ya es 2/12 en UTC)'],
        ['2026-12-02T03:00:00.000Z', 'a las 22:00 del mismo día'],
        ['2026-12-02T15:00:00.000Z', 'al día siguiente'],
        ['2026-12-20T15:00:00.000Z', 'diecinueve días después'],
        ['2027-02-01T15:00:00.000Z', 'dos meses después (sin límite de días)'],
      ])('a %s, %s: 201 registro posterior con la hora y el motivo', async (instante) => {
        const { clase, respuesta } = await registrarEn(
          instante,
          cuerpoAsistenciaParticular({ horaLlegada: '19:30', motivo: MOTIVO }),
        );

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(claseDe(respuesta).estado).toBe('REALIZADA');
        expect(asistenciaDe(respuesta)).toEqual({
          fecha: DIA_DE_LA_SESION,
          horaLlegada: '19:30',
          estadoLlegada: 'TARDE',
          registroPosterior: true,
        });
        const [fila] = await leerAsistenciaDeClase(A(), clase.id);
        expect(fila).toMatchObject({
          fecha: DIA_DE_LA_SESION,
          registro_posterior: true,
          motivo: MOTIVO,
          metodo: 'MANUAL',
          tipo: 'PARTICULAR',
          estado_llegada: 'TARDE',
        });
        expect(
          fila?.llegada_en.toISOString(),
          'la llegada es fecha + horaLlegada en Lima (19:30 = 00:30 UTC del 2/12)',
        ).toBe('2026-12-02T00:30:00.000Z');
        expect(fila?.registrado_en.toISOString(), 'el registro es «ahora»').toBe(instante);
      });

      it('sin motivo responde 409 MOTIVO_OBLIGATORIO y no registra nada', async () => {
        const { clase, respuesta } = await registrarEn(
          '2026-12-02T01:00:00.000Z',
          cuerpoAsistenciaParticular({ horaLlegada: '19:30' }),
        );

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'MOTIVO_OBLIGATORIO']);
        await sinCambios(clase.id);
      });

      it.each([
        ['18:59', 'un minuto antes del inicio'],
        ['00:00', 'a medianoche'],
        ['20:00', 'justo al fin'],
        ['23:59', 'a última hora del día'],
      ])('con la hora de llegada %s (%s) responde 409 HORA_FUERA_DE_LA_CLASE y no registra nada', async (hora) => {
        const { clase, respuesta } = await registrarEn(
          '2026-12-02T03:00:00.000Z',
          cuerpoAsistenciaParticular({ horaLlegada: hora, motivo: MOTIVO }),
        );

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'HORA_FUERA_DE_LA_CLASE']);
        await sinCambios(clase.id);
      });

      it.each([
        ['19:00', 'PUNTUAL'],
        ['19:10', 'PUNTUAL'],
        ['19:11', 'TARDE'],
        ['19:59', 'TARDE'],
      ])(
        'la hora de llegada %s vale en [inicio, fin) y es %s con la tolerancia de 10 minutos',
        async (hora, estado) => {
          const { clase, respuesta } = await registrarEn(
            '2026-12-02T03:00:00.000Z',
            cuerpoAsistenciaParticular({ horaLlegada: hora, motivo: MOTIVO }),
          );

          expect(respuesta.status, respuesta.texto).toBe(201);
          expect(asistenciaDe(respuesta)).toMatchObject({
            horaLlegada: hora,
            estadoLlegada: estado,
            registroPosterior: true,
          });
          expect((await leerAsistenciaDeClase(A(), clase.id))[0]?.estado_llegada).toBe(estado);
        },
      );

      it.each([
        ['un motivo de 2 caracteres', { motivo: 'ab' }],
        ['un motivo de 201 caracteres', { motivo: 'm'.repeat(201) }],
        ['una hora de llegada mal escrita', { motivo: MOTIVO, horaLlegada: '7:5' }],
      ])('con %s responde 400 SOLICITUD_INVALIDA y no registra nada', async (_nombre, sobre) => {
        const { clase, respuesta } = await registrarEn(
          '2026-12-02T03:00:00.000Z',
          cuerpoAsistenciaParticular({ horaLlegada: '19:30', ...sobre }),
        );

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
        await sinCambios(clase.id);
      });
    });

    describe('la tolerancia es la de la academia, leída en el momento', () => {
      it.each([
        [30, '2026-12-02T00:30:59.999Z', 'PUNTUAL'],
        [30, '2026-12-02T00:31:00.000Z', 'TARDE'],
        [0, '2026-12-02T00:00:59.999Z', 'PUNTUAL'],
        [0, '2026-12-02T00:01:00.000Z', 'TARDE'],
        [5, '2026-12-02T00:05:59.999Z', 'PUNTUAL'],
        [5, '2026-12-02T00:06:00.000Z', 'TARDE'],
      ])('con %i minutos de tolerancia, la llegada a las %s es %s', async (tolerancia, instante, estado) => {
        await fijarConfiguracion(A(), { toleranciaTardanzaMinutos: tolerancia });

        const { respuesta } = await registrarEn(instante);

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(asistenciaDe(respuesta).estadoLlegada).toBe(estado);
      });

      it('en el registro posterior se aplica la misma tolerancia a la hora de llegada: con 30 minutos, 19:30 es PUNTUAL y 19:31 es TARDE', async () => {
        await fijarConfiguracion(A(), { toleranciaTardanzaMinutos: 30 });

        const puntual = await registrarEn(
          '2026-12-02T03:00:00.000Z',
          cuerpoAsistenciaParticular({ horaLlegada: '19:30', motivo: MOTIVO }),
        );
        const tarde = await registrarEn(
          '2026-12-02T03:00:00.000Z',
          cuerpoAsistenciaParticular({ horaLlegada: '19:31', motivo: MOTIVO }),
        );

        expect(asistenciaDe(puntual.respuesta).estadoLlegada).toBe('PUNTUAL');
        expect(asistenciaDe(tarde.respuesta).estadoLlegada).toBe('TARDE');
      });
    });

    describe('una clase corta de 08:00 a 08:30', () => {
      const CORTA = { horaInicio: '08:00', duracionMinutos: 30 };

      it.each([
        ['2026-12-01T12:59:59.999Z', 409, 'CLASE_NO_INICIADA'],
        ['2026-12-01T13:00:00.000Z', 201, 'PUNTUAL'],
        ['2026-12-01T13:29:59.999Z', 201, 'TARDE'],
        ['2026-12-01T13:30:00.000Z', 409, 'MOTIVO_OBLIGATORIO'],
      ])('a %s responde %i %s', async (instante, estado, esperado) => {
        const { respuesta } = await registrarEn(instante, cuerpoAsistenciaParticular(), CORTA);

        expect(respuesta.status, respuesta.texto).toBe(estado);
        if (estado === 201) expect(asistenciaDe(respuesta).estadoLlegada).toBe(esperado);
        else expect(codigoDe(respuesta)).toBe(esperado);
      });

      it('la hora de llegada de un registro posterior debe estar dentro de [08:00, 08:30): 08:29 vale y 08:30 no', async () => {
        const dentro = await registrarEn(
          '2026-12-01T20:00:00.000Z',
          cuerpoAsistenciaParticular({ horaLlegada: '08:29', motivo: MOTIVO }),
          CORTA,
        );
        const fuera = await registrarEn(
          '2026-12-01T20:00:00.000Z',
          cuerpoAsistenciaParticular({ horaLlegada: '08:30', motivo: MOTIVO }),
          CORTA,
        );

        expect([dentro.respuesta.status, fuera.respuesta.status, codigoDe(fuera.respuesta)]).toEqual([
          201,
          409,
          'HORA_FUERA_DE_LA_CLASE',
        ]);
      });
    });
  },
);
