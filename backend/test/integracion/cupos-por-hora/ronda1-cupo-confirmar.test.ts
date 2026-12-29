// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  AHORA_005,
  type AppInscripciones,
  codigoDe,
  crearAppInscripciones,
  detallesDe,
  llenarClase,
} from '../../utilidades/inscripciones';
import { crearClaseDePrueba, insertarClase } from '../../utilidades/planes-clases';
import { auditoriasDeCupos, exigirTablaDeCuposCreada, filasDeCupo, guardarCupos, horaDe } from './ayudantes';

// Criterio 19 (crítico, D-43 punto 9, DR-5 de 004; ronda 1, F4): abrir una hora cerrada con un cupo menor que sus inscritos también pide confirmar; enviar el mismo valor, no.
// «Cerrada» es tanto una fila con cupo nulo como una hora que nunca se escribió. En cada caso hay 3 matrículas que ocupan el lunes a las 07:00.

describe('abrir una hora cerrada por debajo de sus inscritos (criterio 19)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioPagos;
  let admin: string;

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  beforeEach(async () => {
    await exigirTablaDeCuposCreada();
    e = await crearEscenarioDePagos();
    ctx.reloj.fijar(AHORA_005);
    admin = cookiesDePagos(e).admin;
    // La clase se inserta sin `crearClaseDePrueba`, que escribiría el cupo de las 07:00: aquí la hora empieza sin fila (la app y el
    // dueño no pueden borrarla después: RLS sin política de borrado).
    const claseId = await insertarClase('propietario', e.A.id, e.entrenadorA.id, {
      dia_semana: 1,
      hora_inicio: '07:00',
    });
    await llenarClase(e.A.id, claseId, e.plan.id, 3, { mes: { anio: 2026, mes: 11 } });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  /** Deja las 07:00 cerradas: con la fila en nulo, o sin fila. */
  async function cerrar(forma: 'con cupo nulo' | 'sin fila') {
    if (forma === 'con cupo nulo') await ponerCupo(e.A.id, '07:00', null);
    const filas = await filasDeCupo(e.A.id);
    expect(Object.keys(filas).includes('07:00'), `las 07:00 ${forma}`).toBe(forma === 'con cupo nulo');
    expect(filas['07:00'] ?? null).toBeNull();
  }

  describe.each(['con cupo nulo', 'sin fila'] as const)('hora cerrada %s', (forma) => {
    it('abrirla con cupo 1 sin confirmar: 409 CUPO_MENOR_QUE_INSCRITOS, sin escribir ni auditar', async () => {
      await cerrar(forma);
      const antes = await filasDeCupo(e.A.id);

      for (const extra of [{}, { confirmarCupoMenor: false }]) {
        const respuesta = await guardarCupos(ctx, admin, { '07:00': 1 }, extra);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'CUPO_MENOR_QUE_INSCRITOS']);
        expect(detallesDe(respuesta)).toEqual({ horas: [{ horaInicio: '07:00', inscritos: 3 }] });
      }
      expect(await filasDeCupo(e.A.id)).toEqual(antes);
      expect(await auditoriasDeCupos(e.A.id)).toEqual([]);
    });

    it('confirmado: 200 y auditoría con `inscritos` y `confirmacion`', async () => {
      await cerrar(forma);

      const respuesta = await guardarCupos(ctx, admin, { '07:00': 1 }, { confirmarCupoMenor: true });

      expect(horaDe(respuesta, '07:00')).toMatchObject({ cupo: 1, inscritos: 3 });
      expect((await auditoriasDeCupos(e.A.id))[0]?.datos_despues).toEqual({
        cupos: [{ horaInicio: '07:00', cupo: 1, inscritos: 3, confirmacion: 'CUPO_MENOR_QUE_INSCRITOS' }],
      });
    });

    it('abrirla con un cupo igual a sus inscritos no pide confirmar', async () => {
      await cerrar(forma);

      const respuesta = await guardarCupos(ctx, admin, { '07:00': 3 });

      expect(horaDe(respuesta, '07:00')).toMatchObject({ cupo: 3, inscritos: 3 });
    });

    it('dejarla cerrada (el mismo valor) no pide confirmar, ni escribe ni audita', async () => {
      await cerrar(forma);
      const antes = await filasDeCupo(e.A.id);

      const respuesta = await guardarCupos(ctx, admin, { '07:00': null });

      expect(horaDe(respuesta, '07:00')).toMatchObject({ cupo: null, inscritos: 3 });
      expect(await filasDeCupo(e.A.id)).toEqual(antes);
      expect(await auditoriasDeCupos(e.A.id)).toEqual([]);
    });
  });

  it('con otra hora que se baja en la misma petición, `detalles.horas` trae todas las que fallan y no se escribe ninguna', async () => {
    await cerrar('con cupo nulo');
    const clase = await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { dia_semana: 4, hora_inicio: '18:00' });
    await llenarClase(e.A.id, clase.id, e.plan.id, 4, { mes: { anio: 2026, mes: 11 } });
    await ponerCupo(e.A.id, '18:00', 10);
    await ponerCupo(e.A.id, '08:00', 10);
    const antes = await filasDeCupo(e.A.id);

    const respuesta = await guardarCupos(ctx, admin, { '07:00': 2, '08:00': 9, '18:00': 3 });

    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'CUPO_MENOR_QUE_INSCRITOS']);
    expect(detallesDe(respuesta)).toEqual({
      horas: [
        { horaInicio: '07:00', inscritos: 3 },
        { horaInicio: '18:00', inscritos: 4 },
      ],
    });
    expect(await filasDeCupo(e.A.id)).toEqual(antes);
  });

  it('enviar el mismo cupo, ya menor que los inscritos, no pide confirmar ni audita', async () => {
    await ponerCupo(e.A.id, '07:00', 1);

    const respuesta = await guardarCupos(ctx, admin, { '07:00': 1 });

    expect(horaDe(respuesta, '07:00')).toMatchObject({ cupo: 1, inscritos: 3 });
    expect(await auditoriasDeCupos(e.A.id)).toEqual([]);
  });
});
