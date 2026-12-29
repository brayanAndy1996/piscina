// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  alas,
  asistencias,
  conflicto,
  crearClase,
  crearUsuario,
  type DatosManual,
  enLima,
  type Escenario035,
  faltas,
  leer,
  LUNES,
  manual,
  MARTES,
  prepararEscenario,
  resultado,
  resumenDeFaltas,
  resumenDeValidas,
  sembrarAlumno,
  sembrarParticular,
  vuelta,
} from './utilidades';

// Criterio 15 (crítico, D-42 punto 5, HU-17, P-5): el reemplazo se registra a mano, sin tardanza; el titular conserva su falta; quien ya está en el agua no cubre.
// Criterio 16 (crítico): el titular que llega después del reemplazo marca la siguiente; un reemplazo en medio corta sus seguidas.

describe('el reemplazo (criterios 15 y 16)', () => {
  let ctx: AppCarnet;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const secretaria = (hora: string, fecha = LUNES) => alas(ctx, esc, hora, fecha).secretaria;
  const tarea = (hora: string) => vuelta(ctx, enLima(LUNES, hora));
  const porE2 = (sobre: Partial<DatosManual> = {}): DatosManual => ({
    entrenadorId: esc.e2.id,
    claseId: esc.c1.id,
    reemplazo: true,
    motivo: 'Mario no llegó',
    ...sobre,
  });

  describe('criterio 15', () => {
    it('a las 17:15 queda como REEMPLAZO con su hora y sin tardanza; al terminar, el titular tiene su falta', async () => {
      const marcada = resultado(await manual(ctx, secretaria('17:15'), porE2()));

      expect(marcada.entrenador.id).toBe(esc.e2.id);
      expect(marcada.asistencia).toMatchObject({
        tipo: 'REEMPLAZO',
        estadoLlegada: null,
        horaLlegada: '17:15',
        metodo: 'MANUAL',
      });
      const [fila] = await asistencias(esc.A.id);
      expect(fila).toMatchObject({
        entrenador_id: esc.e2.id,
        clase_id: esc.c1.id,
        tipo: 'REEMPLAZO',
        estado_llegada: null,
        motivo: 'Mario no llegó',
      });

      await tarea('18:00');

      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
      expect(await resumenDeValidas(esc)).toEqual([`e2 ${LUNES} 17:00 REEMPLAZO -`]);
    });

    it('registrado al día siguiente, la falta que ya estaba se mantiene', async () => {
      await tarea('18:00');
      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
      const antes = JSON.stringify(await faltas(esc.A.id));

      resultado(await manual(ctx, secretaria('09:00', MARTES), porE2({ horaLlegada: '17:15' })));

      expect(JSON.stringify(await faltas(esc.A.id))).toBe(antes);
      expect(await resumenDeValidas(esc)).toEqual([`e2 ${LUNES} 17:00 REEMPLAZO -`]);
    });

    it('sin `reemplazo`, quien no es el titular recibe TITULAR_DISTINTO; el titular con `reemplazo`, también', async () => {
      const cookie = secretaria('17:15');

      conflicto(await manual(ctx, cookie, porE2({ reemplazo: false })), 'TITULAR_DISTINTO');
      conflicto(await manual(ctx, cookie, porE2({ entrenadorId: esc.e1.id })), 'TITULAR_DISTINTO');
      expect(await asistencias(esc.A.id)).toEqual([]);
    });

    it('cubrir c1 no cubre c2: el titular tiene las dos faltas y el reemplazo no recibe una seguida', async () => {
      resultado(await manual(ctx, secretaria('17:15'), porE2()));

      await tarea('19:00');

      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`, `e1 ${LUNES} 18:00`]);
      expect(await resumenDeValidas(esc)).toEqual([`e2 ${LUNES} 17:00 REEMPLAZO -`]);
    });

    it('quien tiene su propia clase a esa hora: ENTRENADOR_OCUPADO; con su clase a otra hora, sí cubre', async () => {
      const otra = await crearClase(esc.A.id, esc.e2.id, '17:00', { nivel: 'INTERMEDIO' });
      conflicto(await manual(ctx, secretaria('17:15'), porE2()), 'ENTRENADOR_OCUPADO');

      await ejecutarComo('propietario', 'UPDATE clases SET activo = false WHERE id = $1::uuid', [otra.id], {
        academiaId: esc.A.id,
      });
      await crearClase(esc.A.id, esc.e2.id, '18:00', { nivel: 'AVANZADO' });
      resultado(await manual(ctx, secretaria('17:16'), porE2()));
    });

    it('quien ya cubre otra clase a esa hora: ENTRENADOR_OCUPADO', async () => {
      const e3 = await crearUsuario(esc.A.id, 'ENTRENADOR', 'Hugo', 'Rios');
      const deE3 = await crearClase(esc.A.id, e3.id, '17:00', { nivel: 'INTERMEDIO' });
      resultado(await manual(ctx, secretaria('17:15'), porE2({ claseId: deE3.id })));

      conflicto(await manual(ctx, secretaria('17:16'), porE2()), 'ENTRENADOR_OCUPADO');

      expect(await asistencias(esc.A.id)).toHaveLength(1);
    });

    it('quien da una particular a esa hora: ENTRENADOR_OCUPADO', async () => {
      await sembrarParticular(esc, esc.e2.id, '17:00');

      conflicto(await manual(ctx, secretaria('17:15'), porE2()), 'ENTRENADOR_OCUPADO');
      expect(await asistencias(esc.A.id)).toEqual([]);
    });

    it('una particular cancelada no lo ocupa', async () => {
      await sembrarParticular(esc, esc.e2.id, '17:00', { cancelada: true });

      resultado(await manual(ctx, secretaria('17:15'), porE2()));
    });

    it('con el titular inactivo se registra a quien lo cubre, sin falta para el titular', async () => {
      await ejecutarComo('propietario', `UPDATE usuarios SET estado = 'INACTIVO' WHERE id = $1::uuid`, [esc.e1.id], {
        academiaId: esc.A.id,
      });

      resultado(await manual(ctx, secretaria('17:15'), porE2()));
      await tarea('20:00');

      expect(await faltas(esc.A.id)).toEqual([]);
    });

    it('un reemplazo en una clase suelta: el titular tiene la falta de esa clase', async () => {
      const otra = await crearClase(esc.A.id, esc.e1.id, '08:00');
      await sembrarAlumno(esc, [otra.id]);

      resultado(await manual(ctx, secretaria('08:15'), porE2({ claseId: otra.id })));
      await tarea('09:00');

      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 08:00`]);
    });
  });

  describe('criterio 16', () => {
    it('el titular lee a las 17:30 con c1 cubierta: marca c2, puntual, y c1 sigue con el reemplazo', async () => {
      resultado(await manual(ctx, secretaria('17:15'), porE2()));

      const marcada = resultado(await leer(ctx, secretaria('17:30'), esc.qr.e1));

      expect(marcada.clase.id).toBe(esc.c2.id);
      expect(marcada.asistencia).toMatchObject({ estadoLlegada: 'PUNTUAL', horaLlegada: '17:30', tipo: 'TITULAR' });
      expect(marcada.continuaHasta).toBe('20:00');
      await tarea('20:00');
      expect(await resumenDeValidas(esc)).toEqual([
        `e2 ${LUNES} 17:00 REEMPLAZO -`,
        `e1 ${LUNES} 18:00 TITULAR PUNTUAL`,
        `e1 ${LUNES} 19:00 TITULAR PUNTUAL`,
      ]);
      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
    });

    const reemplazoEnC2 = async () => {
      resultado(await leer(ctx, secretaria('17:05'), esc.qr.e1));
      resultado(await manual(ctx, secretaria('18:05'), porE2({ claseId: esc.c2.id })));
    };

    it('marcó c1 y se fue: se registra el reemplazo en c2 sin anular nada; sin otra marca, falta en c2 y en c3', async () => {
      await reemplazoEnC2();

      await tarea('20:00');

      expect(await resumenDeValidas(esc)).toEqual([
        `e1 ${LUNES} 17:00 TITULAR PUNTUAL`,
        `e2 ${LUNES} 18:00 REEMPLAZO -`,
      ]);
      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 18:00`, `e1 ${LUNES} 19:00`]);
    });

    it('si vuelve, necesita otra marca para c3', async () => {
      await reemplazoEnC2();

      const marcada = resultado(await leer(ctx, secretaria('19:05'), esc.qr.e1));

      expect(marcada.clase.id).toBe(esc.c3.id);
      await tarea('20:00');
      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 18:00`]);
    });
  });
});
