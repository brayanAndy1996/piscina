// spec: 018-clases-recuperables (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_AGENDADA,
  ACCION_AGENDADA_CANCELADA,
  agendadaDe,
  agendarApi,
  cancelarAgendadaApi,
  cuerpoAgendar,
  cuerpoCancelacionDeAgendada,
  detallesDe,
  INSTANTES_DEL_14,
  instantaneaTotal,
  LUNES_14_DIC,
  LUNES_21_DIC,
  leerAgendadas,
  prepararEscenarioDe018b,
  resumen,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { sembrarAlumnoDeRecuperables, sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import { enLima } from '../../utilidades/caja';
import { IP_RE } from '../../utilidades/inscripciones';

// Criterio 27 (crítico, RNF-12, RN-22): con `RELOJ` fijo y `TZ=Asia/Tokyo`, la clase de los lunes de 19:00 a 20:00 el 14/12/2026: agendar se acepta a `2026-12-14T23:59:59.999Z` y responde `PASADO` a `2026-12-15T00:00:00.000Z`; cancelar, igual con `RECUPERACION_YA_EMPEZO`; con `fecha_limite` 14/12, la fecha 14/12 se acepta y la del 21/12 responde `FECHA_LIMITE`. Auditoría en la misma transacción, con la IP y sin DNI:
// `RECUPERACION_AGENDADA` (entidad `clase_recuperable`, `datosDespues: { recuperacionAgendadaId, claseId, fecha }`) y `RECUPERACION_AGENDADA_CANCELADA` (con `motivo`). Un 200 de reintento o un rechazo no audita.
// Lecturas estrictas elegidas: (1) el alumno tiene su origen de noviembre `FINALIZADA` y una habilitación de 2 clases hasta el 31/12/2026 (la de los bordes de la fecha límite, hasta el 14/12); (2) la fecha límite 14/12 se prueba con el reloj en `2026-12-14T23:59:59.999Z` (las 18:59:59.999 de Lima, todavía el 14/12) y la fecha 21/12 responde `FECHA_LIMITE`; el día siguiente en Lima empieza a las `2026-12-15T05:00:00.000Z`: a `04:59:59.999Z` la fecha 21/12 sigue siendo `FECHA_LIMITE` y a `05:00:00.000Z` es `VENCIDA`; (3) la auditoría de
// agendar es una sola fila con el actor, la IP, `entidad_id` de la habilitación y los tres datos pedidos en `datosDespues`; la de cancelar lleva el `motivo` y el id de la agendada; (4) el instante de las dos agendas del borde es del mismo lunes: la ventana de la clase es la de Lima, sin depender de la zona del proceso.

const ZONA_ORIGINAL = process.env['TZ'];

describe.each(['UTC', 'Asia/Tokyo'])(
  'los bordes en America/Lima de agendar y cancelar con el proceso en TZ=%s (criterio 27)',
  (zona) => {
    let ctx: AppCarnet;
    let esc: EscenarioMesSiguiente;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDe018b(ctx);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const A = () => esc.e.A.id;
    const secretariaEn = (instante: Date) => en(ctx, esc, instante).secretaria;
    async function conHabilitacion(fechaLimite = '2026-12-31') {
      const a = await sembrarAlumnoDeRecuperables(esc);
      const h = await sembrarHabilitacion(esc, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId, fechaLimite });
      return { a, h };
    }
    const agendarEn = (instante: Date, habilitacionId: string, fecha = LUNES_14_DIC, claseId = esc.lunes19.id) =>
      agendarApi(ctx, secretariaEn(instante), habilitacionId, cuerpoAgendar(claseId, fecha));

    it('el proceso corre en la zona de la prueba y a las 19:00 de Lima del lunes 14/12 ya es el 15/12 en UTC', () => {
      expect(process.env['TZ']).toBe(zona);
      expect(enLima(LUNES_14_DIC, '19:00').toISOString()).toBe(INSTANTES_DEL_14.inicio.toISOString());
    });

    describe('agendar', () => {
      it('a 2026-12-14T23:59:59.999Z (18:59:59.999 en Lima) se acepta la clase de las 19:00 de ese lunes (201)', async () => {
        const { h } = await conHabilitacion();

        const respuesta = await agendarEn(INSTANTES_DEL_14.unMsAntes, h.id);

        expect(agendadaDe(respuesta).fecha).toBe(LUNES_14_DIC);
      });

      it('a 2026-12-15T00:00:00.000Z (19:00 en Lima) responde 409 HORARIO_NO_PERMITIDO con motivo PASADO y no escribe', async () => {
        const { h } = await conHabilitacion();
        const antes = await instantaneaTotal(esc);

        const respuesta = await agendarEn(INSTANTES_DEL_14.inicio, h.id);

        expect(resumen(respuesta), respuesta.texto).toEqual([409, 'HORARIO_NO_PERMITIDO']);
        expect(detallesDe(respuesta)['motivo']).toBe('PASADO');
        expect(await instantaneaTotal(esc)).toBe(antes);
      });

      it('con fecha límite 14/12, la fecha 14/12 se acepta y la del 21/12 responde FECHA_LIMITE', async () => {
        const { h } = await conHabilitacion('2026-12-14');
        const otro = await conHabilitacion('2026-12-14');

        const enElLimite = await agendarEn(INSTANTES_DEL_14.unMsAntes, h.id, LUNES_14_DIC);
        const despues = await agendarEn(INSTANTES_DEL_14.unMsAntes, otro.h.id, LUNES_21_DIC);

        expect(enElLimite.status, enElLimite.texto).toBe(201);
        expect(resumen(despues), despues.texto).toEqual([409, 'RECUPERABLE_NO_DISPONIBLE']);
        expect(detallesDe(despues)['motivo']).toBe('FECHA_LIMITE');
      });

      it('el día de Lima cambia a las 05:00Z: a 2026-12-15T04:59:59.999Z la fecha 21/12 con límite 14/12 sigue siendo FECHA_LIMITE y a 05:00:00.000Z es VENCIDA', async () => {
        const { h } = await conHabilitacion('2026-12-14');

        const antes = await agendarEn(new Date('2026-12-15T04:59:59.999Z'), h.id, LUNES_21_DIC);
        const despues = await agendarEn(new Date('2026-12-15T05:00:00.000Z'), h.id, LUNES_21_DIC);

        expect([resumen(antes), detallesDe(antes)['motivo']]).toEqual([
          [409, 'RECUPERABLE_NO_DISPONIBLE'],
          'FECHA_LIMITE',
        ]);
        expect([resumen(despues), detallesDe(despues)['motivo']]).toEqual([
          [409, 'RECUPERABLE_NO_DISPONIBLE'],
          'VENCIDA',
        ]);
      });
    });

    describe('cancelar', () => {
      async function conAgendada() {
        const { a, h } = await conHabilitacion();
        const agendada = await sembrarAgendada(esc, {
          habilitacionId: h.id,
          alumnoId: a.alumnoId,
          claseId: esc.lunes19.id,
          fecha: LUNES_14_DIC,
        });
        return { a, h, agendada };
      }

      it('a 2026-12-14T23:59:59.999Z se cancela (200)', async () => {
        const { agendada } = await conAgendada();

        const respuesta = await cancelarAgendadaApi(ctx, secretariaEn(INSTANTES_DEL_14.unMsAntes), agendada.id);

        expect(respuesta.status, respuesta.texto).toBe(200);
      });

      it('a 2026-12-15T00:00:00.000Z responde 409 RECUPERACION_YA_EMPEZO y no escribe', async () => {
        const { agendada } = await conAgendada();
        const antes = await instantaneaTotal(esc);

        const respuesta = await cancelarAgendadaApi(ctx, secretariaEn(INSTANTES_DEL_14.inicio), agendada.id);

        expect(resumen(respuesta), respuesta.texto).toEqual([409, 'RECUPERACION_YA_EMPEZO']);
        expect(await instantaneaTotal(esc)).toBe(antes);
      });
    });

    describe('auditoría', () => {
      it('agendar audita RECUPERACION_AGENDADA una vez, con el actor, la IP, la habilitación como entidad y { recuperacionAgendadaId, claseId, fecha }, sin DNI', async () => {
        const { a, h } = await conHabilitacion();

        const agendada = agendadaDe(await agendarEn(INSTANTES_DEL_14.unMsAntes, h.id));

        const filas = await leerAuditoriaDeAcademia(A(), ACCION_AGENDADA);
        expect(filas).toHaveLength(1);
        expect(filas[0]).toMatchObject({
          entidad: 'clase_recuperable',
          entidad_id: h.id,
          actor_tipo: 'USUARIO',
          actor_id: esc.e.secretariaA.id,
        });
        expect(filas[0]?.ip).toMatch(IP_RE);
        expect(filas[0]?.datos_despues).toMatchObject({
          recuperacionAgendadaId: agendada.id,
          claseId: esc.lunes19.id,
          fecha: LUNES_14_DIC,
        });
        expect(JSON.stringify(filas[0])).not.toContain(a.dni);
      });

      it('cancelar audita RECUPERACION_AGENDADA_CANCELADA una vez, con el motivo, la IP y el id de la agendada, sin DNI', async () => {
        const { a, h } = await conHabilitacion();
        const agendada = agendadaDe(await agendarEn(INSTANTES_DEL_14.unMsAntes, h.id));

        await cancelarAgendadaApi(
          ctx,
          secretariaEn(INSTANTES_DEL_14.unMsAntes),
          agendada.id,
          cuerpoCancelacionDeAgendada({ motivo: 'La familia viaja ese día' }),
        );

        const filas = await leerAuditoriaDeAcademia(A(), ACCION_AGENDADA_CANCELADA);
        expect(filas).toHaveLength(1);
        expect(filas[0]).toMatchObject({
          actor_tipo: 'USUARIO',
          actor_id: esc.e.secretariaA.id,
          motivo: 'La familia viaja ese día',
        });
        expect(filas[0]?.ip).toMatch(IP_RE);
        expect(JSON.stringify(filas[0])).toContain(agendada.id);
        expect(JSON.stringify(filas[0])).not.toContain(a.dni);
      });

      it('un 200 de reintento (misma clave) y los rechazos no auditan', async () => {
        const { h } = await conHabilitacion();
        const cuerpo = cuerpoAgendar(esc.lunes19.id, LUNES_14_DIC);
        const cookie = secretariaEn(INSTANTES_DEL_14.unMsAntes);
        await agendarApi(ctx, cookie, h.id, { ...cuerpo });

        const repetida = await agendarApi(ctx, cookie, h.id, { ...cuerpo });
        const rechazada = await agendarEn(INSTANTES_DEL_14.inicio, h.id, LUNES_14_DIC);
        const mala = await agendarApi(ctx, cookie, h.id, { ...cuerpo, fecha: 'ayer' });

        expect(repetida.status).toBe(200);
        expect(rechazada.status).toBe(409);
        expect(mala.status).toBe(400);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_AGENDADA)).toHaveLength(1);
        expect(await leerAgendadas(A())).toHaveLength(1);
      });

      it('cancelar una agendada ya cancelada (200) no audita otra vez', async () => {
        const { h } = await conHabilitacion();
        const agendada = agendadaDe(await agendarEn(INSTANTES_DEL_14.unMsAntes, h.id));
        const cookie = secretariaEn(INSTANTES_DEL_14.unMsAntes);
        await cancelarAgendadaApi(ctx, cookie, agendada.id);

        const otra = await cancelarAgendadaApi(ctx, cookie, agendada.id);

        expect(otra.status).toBe(200);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_AGENDADA_CANCELADA)).toHaveLength(1);
      });
    });
  },
);
