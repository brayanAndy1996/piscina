// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 26 y «Impacto en especificaciones anteriores»; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): la clase desactivada ya no impide pagar otra vez; lo que puede impedirlo es el cupo de la hora (`detalles.horas`).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import { vistaDe } from '../../utilidades/dia-y-hora';
import { en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { type EscenarioMesSiguiente, prepararEscenarioDeMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { cuerpoCobro, rutaCobro } from '../../utilidades/escenario-pagos';
import {
  comprobanteDe,
  instantaneaConArchivos,
  sembrarRechazada,
  vistaDeRespuesta,
} from '../../utilidades/escenario-pagos-007b';
import { abrirCajaPara, DICIEMBRE, resumen } from '../../utilidades/escenario-renovacion';
import { detallesDe, leerMatriculas, type RespuestaApi, sembrarSolicitud } from '../../utilidades/inscripciones';
import type { ClaseDePrueba, PlanDePrueba } from '../../utilidades/planes-clases';
import { contarAuditoria } from '../../utilidades/usuarios';
import { crearClaseConVigencia, crearPlanDeVigencia, MES_ENE_2027, T27_DIC } from '../../utilidades/vigencia-clases';

// Criterio 26 (crítico, RN-28, D-05; cambia el criterio 8 b de la 031a): que la clase de la matrícula esté inactiva ya no impide pagar otra vez una solicitud rechazada: la matrícula queda sin entrenador. Sin lugar en la hora (aquí, llena por otro alumno con cupo 1),
// 409 `SIN_CUPO` con la hora en `detalles.horas`, sin pago, sin archivo, sin caja y sin auditoría; la matrícula sigue `CANCELADA`.
// Lecturas elegidas: (1) los dos meses: diciembre, con «ahora» el 20/12, y enero, con «ahora» el 27/12; (2) la clase x se desactiva de verdad por la API (`PATCH`, 200, porque una matrícula cancelada no ocupa).

const T20_DIC = enLima('2026-12-20', '10:00');

const MESES = [
  { nombre: 'diciembre (ahora el 20/12)', mes: DICIEMBRE, ahora: T20_DIC, fechaOperacion: '2026-12-20' },
  { nombre: 'enero (ahora el 27/12)', mes: MES_ENE_2027, ahora: T27_DIC, fechaOperacion: '2026-12-27' },
];

describe.each(MESES)(
  'el nuevo pago de una solicitud rechazada cuya clase se desactivó (criterio 8 b): $nombre',
  (caso) => {
    let ctx: AppCarnet;
    let esc: EscenarioMesSiguiente;
    let cookies: ReturnType<typeof en>;
    let plan: PlanDePrueba;
    let x: ClaseDePrueba;

    beforeAll(async () => {
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      esc = await prepararEscenarioDeMesSiguiente(ctx);
      cookies = en(ctx, esc, caso.ahora);
      await abrirCajaPara(esc, caso.ahora);
      plan = await crearPlanDeVigencia(esc.e.A.id);
      x = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '10:00' });
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
    });

    const A = () => esc.e.A.id;
    const rechazada = () =>
      sembrarRechazada(esc.e, {
        planId: plan.id,
        claseIds: [x.id],
        mes: caso.mes,
        ahora: caso.ahora,
        clasesTotales: 4,
        clasesPorMesPlan: 4,
        precioPlan: '40.00',
        monto: '40.00',
      });
    const foto = async (): Promise<string> =>
      JSON.stringify({ base: await instantaneaConArchivos(ctx, esc.e), auditoria: await contarAuditoria(A()) });
    const cambiarActivo = (activo: boolean) =>
      ctx.http.enviar('PATCH', `/api/clases/${x.id}`, { cookie: cookies.admin, cuerpo: { activo } });
    const subir = (solicitud: Awaited<ReturnType<typeof rechazada>>): Promise<RespuestaApi> =>
      comprobanteDe(ctx, solicitud, { monto: '40.00', fechaOperacion: caso.fechaOperacion });
    const cobrar = (solicitudId: string): Promise<RespuestaApi> =>
      ctx.http.post(rutaCobro(solicitudId), cuerpoCobro('40.00'), { cookie: cookies.secretaria });

    const sinClase = async (solicitud: Awaited<ReturnType<typeof rechazada>>) =>
      (await vistaDe(A(), solicitud.matriculaId)).map((fila) => fila.clase_id);
    async function desactivar(): Promise<void> {
      const desactivada = await cambiarActivo(false);
      expect(desactivada.status, desactivada.texto).toBe(200);
    }

    it('criterio 26: con la clase desactivada, un nuevo comprobante entra (201, EN_VERIFICACION) y la matrícula queda sin clase', async () => {
      const solicitud = await rechazada();
      await desactivar();

      const respuesta = await subir(solicitud);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(vistaDeRespuesta(respuesta)['estado']).toBe('EN_VERIFICACION');
      expect(await sinClase(solicitud)).toEqual([null]);
    });

    it('criterio 26: con la clase desactivada, el cobro en efectivo entra (201) y la matrícula queda VIGENTE y sin clase', async () => {
      const solicitud = await rechazada();
      await desactivar();

      const respuesta = await cobrar(solicitud.solicitudId);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerMatriculas(A())).map((m) => m.estado)).toEqual(['VIGENTE']);
      expect(await sinClase(solicitud)).toEqual([null]);
    });

    it.each(['comprobante', 'efectivo'] as const)(
      'criterio 26: con la hora llena, el %s responde 409 SIN_CUPO con la hora en `detalles.horas`, sin escribir nada; la matrícula sigue CANCELADA',
      async (puerta) => {
        const solicitud = await rechazada();
        await desactivar();
        await sembrarSolicitud(A(), { planId: plan.id, claseIds: [x.id], mes: caso.mes, ahora: caso.ahora });
        await ponerCupo(A(), '10:00', 1);
        const antes = await foto();

        const respuesta = puerta === 'comprobante' ? await subir(solicitud) : await cobrar(solicitud.solicitudId);

        expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
        expect(detallesDe(respuesta)['horas']).toEqual([{ diaSemana: 4, horaInicio: '10:00' }]);
        expect(await foto()).toBe(antes);
        expect((await leerMatriculas(A())).filter((m) => m.id === solicitud.matriculaId).map((m) => m.estado)).toEqual([
          'CANCELADA',
        ]);
      },
    );
  },
);
