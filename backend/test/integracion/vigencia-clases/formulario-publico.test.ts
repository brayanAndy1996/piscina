// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23, 24 y 26 y «Pruebas protegidas que cambian»; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): el formulario público ofrece `horas` y no `clases`, y un horario sin clase vigente ya no se rechaza: queda «sin entrenador» hasta que la clase exista. Reemplaza el criterio 6 de la 031a en la oferta, la cotización y el envío.
// Actualizada por la 039c (spec 039-cobro, criterio 37; aprobada por Bryan el 23/12/2026): cada hora del formulario suma `mesesSinCupo`.
// Actualizada por la 039c (spec 039-cobro, criterios 28 a 30; D-43 puntos 6 y 7, aprobada por Bryan el 23/12/2026): el envío de diciembre va con la sesión de recepción. No cambia lo que comprueba.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { horarioDeClases, ponerCupo } from '../../utilidades/cupos-por-hora';
import { vistaDe } from '../../utilidades/dia-y-hora';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  cotizarPublico,
  cuerpoDeCotizacion,
  cuerpoParaMes,
  cuposDe,
  enviarPublico,
  type EscenarioMesSiguiente,
  horasDelFormulario,
  pedirFormulario,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import { leerMatriculas, leerSolicitudes, solicitudDe } from '../../utilidades/inscripciones';
import type { ClaseDePrueba, PlanDePrueba } from '../../utilidades/planes-clases';
import { crearClaseConVigencia, crearPlanDeVigencia, T27_DIC } from '../../utilidades/vigencia-clases';

// Criterios 24 y 26 (críticos) sobre el escenario de la vigencia: con `RELOJ` fijo el 27/12/2026 (ventana abierta, N = 5), v (`BASICO`, jueves 08:00, vigencia de 2027-01 a
// 2027-03), d (jueves 09:00, fin 2026-12), una clase inactiva (jueves 10:00) y una sin vigencia (jueves 11:00). Las horas del formulario son las abiertas, sin mirar ninguna clase, y se puede elegir
// cualquiera para cualquier mes: la matrícula se une a la clase vigente de ese nivel, día y hora, o queda sin clase.

describe('formulario, cotización y envío públicos con la vigencia de las clases (038b, criterios 24 y 26)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let plan: PlanDePrueba;
  let v: ClaseDePrueba;
  let d: ClaseDePrueba;
  let inactiva: ClaseDePrueba;
  let sinVigencia: ClaseDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  let deRecepcion: string;

  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    deRecepcion = en(ctx, esc, T27_DIC).secretaria;
    plan = await crearPlanDeVigencia(esc.e.A.id);
    v = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '08:00', inicio: '2027-01-01', fin: '2027-03-31' });
    d = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '09:00', fin: '2026-12-31' });
    inactiva = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '10:00', activo: false });
    sinVigencia = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '11:00' });
    // El mismo cupo en las cuatro horas (el escenario ya había escrito el de algunas).
    for (const hora of ['08:00', '09:00', '10:00', '11:00']) await ponerCupo(esc.e.A.id, hora, 50);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cotizar = (claseId: string, mes: string) =>
    cotizarPublico(ctx, cuerpoDeCotizacion({ planId: plan.id, claseIds: [claseId], mes }));
  /** Desde el día 15, el mes en curso (diciembre) solo se envía desde recepción (039, criterio 30); enero sigue en línea. */
  const enviar = async (clase: ClaseDePrueba, mes: string) =>
    enviarPublico(
      ctx,
      await cuerpoParaMes(esc.e, mes, { plan, clases: [clase], ...(mes === '2026-12' ? { ahoraDeM: T27_DIC } : {}) }),
      mes === '2026-12' ? { cookie: deRecepcion } : {},
    );

  describe('la oferta del formulario', () => {
    it.each(['2026-12', '2027-01'])(
      'criterio 24: `?mes=%s` trae la hora de las cuatro clases, vigentes o no, con el mismo cupo y ningún dato de clases',
      async (mes) => {
        const respuesta = await pedirFormulario(ctx, `?mes=${mes}`);

        for (const clase of [v, d, inactiva, sinVigencia]) expect(cuposDe(respuesta, clase.id)).toBe(50);
        expect(Object.keys(respuesta.body ?? {})).not.toContain('clases');
        for (const hora of horasDelFormulario(respuesta)) {
          expect(Object.keys(hora).sort()).toEqual(['cuposRestantes', 'diaSemana', 'horaInicio', 'mesesSinCupo']);
        }
      },
    );
  });

  describe('la cotización y el envío', () => {
    it.each([
      ['la clase que empieza en enero, para diciembre', () => v, '2026-12'],
      ['la clase que termina en diciembre, para enero', () => d, '2027-01'],
      ['la clase inactiva, para diciembre', () => inactiva, '2026-12'],
    ])('criterios 24 y 26: la hora de %s se cotiza (200) y se envía (201), sin clase', async (_nombre, clase, mes) => {
      const cotizacion = await cotizar(clase().id, mes);
      const respuesta = await enviar(clase(), mes);

      expect(cotizacion.status, cotizacion.texto).toBe(200);
      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(solicitudDe(respuesta).estado).toBe('PENDIENTE_PAGO');
      const [matricula] = await leerMatriculas(A());
      const filas = await vistaDe(A(), matricula?.id ?? '');
      expect(filas.map((fila) => [fila.dia, fila.hora, fila.nivel, fila.clase_id])).toEqual([
        [4, horarioDeClases([clase().id])[0]?.horaInicio, 'BASICO', null],
      ]);
    });

    it.each([
      ['v, para enero', () => v, '2027-01'],
      ['d, para diciembre', () => d, '2026-12'],
    ])('criterio 24 (control): la hora de %s entra (201) y queda unida a su clase', async (_nombre, clase, mes) => {
      const respuesta = await enviar(clase(), mes);

      expect(respuesta.status, respuesta.texto).toBe(201);
      const [matricula] = await leerMatriculas(A());
      expect((await vistaDe(A(), matricula?.id ?? '')).map((fila) => fila.clase_id)).toEqual([clase().id]);
      expect(await leerSolicitudes(A())).toHaveLength(1);
    });
  });
});
