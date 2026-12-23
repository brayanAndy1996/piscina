// spec: 024-clase-varios-dias (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): el lote lleva de 1 a 6 días (sin domingo): los casos de siete días pasan a seis. No se quitó ninguna comprobación.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  camposConErrorDeLote,
  clasesDeLote,
  cuerpoDeLote,
  cuerpoLote,
  estadoDeAcademias,
  exigirLoteCreado,
  exigirRutaDelLote,
} from '../../utilidades/clases-lote';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  type ClientePC,
  crearClaseDePrueba,
  escucharParaPlanesClases,
  leerClases,
} from '../../utilidades/planes-clases';
import {
  AHORA_PRUEBAS,
  cookieDeUsuario,
  crearAppConReloj,
  crearEscenario,
  type Escenario,
} from '../../utilidades/usuarios';

// Criterio 4 (crítico, RN-11, HU-17): `aforo` es un entero de 20 a 50 con los dos extremos incluidos, con el mismo esquema que
// `crearClaseSchema`: 20 y 50 se aceptan; 19, 51, 0, -20, 20.5, "30", null y la falta del campo responden 400 con el error en `aforo`,
// sin crear ninguna clase ni auditar. Todas las clases del lote se guardan con ese mismo aforo y el CHECK de la base sigue valiendo
// para cada fila. Los valores esperados están escritos a mano.

describe('criterio 4: el aforo de 20 a 50 en el lote', () => {
  let app: NestExpressApplication;
  let http: ClientePC;
  let e: Escenario;
  let admin: string;

  beforeAll(async () => {
    ({ app } = await crearAppConReloj());
    http = await escucharParaPlanesClases(app);
  });
  beforeEach(async () => {
    exigirRutaDelLote(app);
    e = await crearEscenario();
    admin = cookieDeUsuario(e.adminA, AHORA_PRUEBAS);
    // Una clase previa con un aforo propio: "no cambia nada" tiene que poder verse.
    await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { dia_semana: 2, hora_inicio: '16:00', aforo: 45 });
  });
  afterAll(async () => {
    await http?.cerrar();
  });

  const enviar = (cuerpo: unknown) => http.post('/api/clases/lote', admin, cuerpo);

  describe('los extremos se aceptan y todas las clases del lote nacen con ese aforo', () => {
    it.each([20, 50, 35])(
      'criterio 4: con aforo %i, el lote de tres días responde 201 con tres clases del mismo aforo, guardadas y auditadas con ese aforo',
      async (aforo) => {
        const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { aforo, diasSemana: [1, 3, 5] }));

        const clases = exigirLoteCreado(respuesta, 3);
        expect(clases.map((clase) => clase.aforo)).toEqual([aforo, aforo, aforo]);
        const filas = (await leerClases(e.A.id)).filter((fila) => fila.dia_semana !== 2);
        expect(filas).toHaveLength(3);
        expect(filas.map((fila) => fila.aforo)).toEqual([aforo, aforo, aforo]);
        const auditoria = await leerAuditoriaDeAcademia(e.A.id, 'CLASE_CREADA');
        expect(auditoria).toHaveLength(3);
        for (const fila of auditoria) {
          expect((fila.datos_despues as { aforo: number }).aforo).toBe(aforo);
        }
      },
    );

    it('criterio 4: con los seis días y el aforo 50 (el máximo), crea seis clases de 50', async () => {
      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { aforo: 50, diasSemana: [1, 2, 3, 4, 5, 6] }));

      const clases = exigirLoteCreado(respuesta, 6);
      expect(clases.map((clase) => clase.aforo)).toEqual([50, 50, 50, 50, 50, 50]);
    });

    it('criterio 4: con un solo día y el aforo 20 (el mínimo), crea una clase de 20', async () => {
      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { aforo: 20, diasSemana: [6] }));

      const clases = exigirLoteCreado(respuesta, 1);
      expect(clases[0]?.aforo).toBe(20);
    });

    it('criterio 4: el CHECK de la base sigue valiendo para cada fila: ninguna clase de la academia queda fuera de 20 a 50', async () => {
      await enviar(cuerpoLote(e.entrenadorA.id, { aforo: 20, diasSemana: [1, 3, 5] }));
      await enviar(
        cuerpoLote(e.entrenadorA.id, { aforo: 50, diasSemana: [1, 3, 5], horaInicio: '09:00', nivel: 'INTERMEDIO' }),
      );

      const { rows } = await ejecutarComo(
        'propietario',
        'SELECT count(*)::int AS total, count(*) FILTER (WHERE aforo NOT BETWEEN 20 AND 50)::int AS fuera FROM clases WHERE academia_id = $1::uuid',
        [e.A.id],
        { academiaId: e.A.id },
      );
      expect(rows[0]).toEqual({ total: 7, fuera: 0 });
    });

    it('criterio 4: el aforo del lote no cambia el de una clase que ya existía', async () => {
      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { aforo: 25 }));

      exigirLoteCreado(respuesta, 3);
      const previa = (await leerClases(e.A.id)).find((fila) => fila.dia_semana === 2);
      expect(previa?.aforo).toBe(45);
    });
  });

  describe('fuera de 20 a 50: 400 con el error en aforo, sin crear ni auditar nada', () => {
    const INVALIDOS: [string, unknown][] = [
      ['19', 19],
      ['51', 51],
      ['0', 0],
      ['-20', -20],
      ['20.5', 20.5],
      ['100', 100],
      ['"30" (un texto)', '30'],
      ['"" (vacío)', ''],
      ['null', null],
      ['true', true],
      ['una lista', [30]],
    ];

    it.each(INVALIDOS)(
      'criterio 4: el aforo %s responde 400 SOLICITUD_INVALIDA con el error en aforo',
      async (_n, aforo) => {
        const antes = await estadoDeAcademias(e.A.id, e.B.id);

        const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { aforo }));

        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(400);
        expect(cuerpoDeLote(respuesta)?.codigo).toBe('SOLICITUD_INVALIDA');
        expect(camposConErrorDeLote(respuesta)).toContain('aforo');
        expect(clasesDeLote(respuesta)).toEqual([]);
        expect(await estadoDeAcademias(e.A.id, e.B.id)).toEqual(antes);
      },
    );

    it('criterio 4: sin el campo aforo responde 400 con el error en aforo y no crea nada', async () => {
      const antes = await estadoDeAcademias(e.A.id, e.B.id);
      const cuerpo = cuerpoLote(e.entrenadorA.id);
      delete cuerpo['aforo'];

      const respuesta = await enviar(cuerpo);

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(400);
      expect(cuerpoDeLote(respuesta)?.codigo).toBe('SOLICITUD_INVALIDA');
      expect(camposConErrorDeLote(respuesta)).toContain('aforo');
      expect(await estadoDeAcademias(e.A.id, e.B.id)).toEqual(antes);
    });

    it.each([19, 51])(
      'criterio 4: con el aforo %i y los seis días, responde 400 y no crea ninguna de las seis clases',
      async (aforo) => {
        const antes = await estadoDeAcademias(e.A.id, e.B.id);

        const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { aforo, diasSemana: [1, 2, 3, 4, 5, 6] }));

        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(400);
        expect(camposConErrorDeLote(respuesta)).toContain('aforo');
        expect(await estadoDeAcademias(e.A.id, e.B.id)).toEqual(antes);
      },
    );

    it('criterio 4: el aforo inválido responde 400 aunque además un día choque (el cuerpo se valida antes que los choques)', async () => {
      await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { dia_semana: 3, hora_inicio: '08:00', nivel: 'BASICO' });
      const antes = await estadoDeAcademias(e.A.id, e.B.id);

      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { aforo: 19, diasSemana: [1, 3, 5] }));

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(400);
      expect(camposConErrorDeLote(respuesta)).toContain('aforo');
      expect(await estadoDeAcademias(e.A.id, e.B.id)).toEqual(antes);
    });

    it('criterio 4: un aforo válido tras uno inválido sí crea el lote (el rechazo no deja nada a medias)', async () => {
      const rechazada = await enviar(cuerpoLote(e.entrenadorA.id, { aforo: 51 }));
      const aceptada = await enviar(cuerpoLote(e.entrenadorA.id, { aforo: 50 }));

      expect(rechazada.status).toBe(400);
      exigirLoteCreado(aceptada, 3);
      expect(await leerAuditoriaDeAcademia(e.A.id, 'CLASE_CREADA')).toHaveLength(3);
    });
  });
});
