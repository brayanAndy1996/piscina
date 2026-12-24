// spec: 024-clase-varios-dias (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): se retira `aforo` de la clase (criterios 16 y 31): el lote ya no lo lleva ni lo audita. No cambia ninguna otra comprobación.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conFilaRetenida } from '../../utilidades/carreras';
import {
  ACCION_CLASE_CREADA,
  clasesDeLote,
  cuerpoDeLote,
  cuerpoLote,
  estadoDeAcademias,
  exigirRutaDelLote,
} from '../../utilidades/clases-lote';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  type ClientePC,
  crearClaseDePrueba,
  crearPlanDePrueba,
  escucharParaPlanesClases,
  leerClases,
} from '../../utilidades/planes-clases';
import {
  AHORA_PRUEBAS,
  CLAVE_COMUN,
  contarAuditoria,
  cookieDeUsuario,
  crearAppConReloj,
  crearEscenario,
  crearUsuarioDePrueba,
  type Escenario,
  leerUsuario,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

// Criterio 6 (crítico, DT-5 de 002): la escritura del lote llama a `bloquearActorVigente` como primera sentencia de su transacción.
// Carrera determinista, como la del criterio 7 de 004: la prueba abre su propia transacción sobre la fila del ADMIN X, la deja sin
// confirmar (desactivándolo, o subiendo solo su `version_token`), X envía un `POST /api/clases/lote` válido de tres días (que pasa el
// middleware porque su lectura no ve lo no confirmado), la prueba detecta con `pg_blocking_pids` que la conexión de la API quedó
// esperando el bloqueo y entonces confirma. Entonces la respuesta es 401 NO_AUTENTICADO, no se crea ninguna clase y no hay auditoría.
// Sin tiempos ni esperas fijas: el límite de seguridad de `carreras.ts` solo evita que una prueba se cuelgue.

describe('criterio 6: el administrador sigue vigente dentro de la transacción del lote', () => {
  let app: NestExpressApplication;
  let http: ClientePC;
  let e: Escenario;
  let x: UsuarioDePrueba; // ADMIN de A que hace la petición
  let cookieX: string;

  beforeAll(async () => {
    ({ app } = await crearAppConReloj());
    http = await escucharParaPlanesClases(app);
  });
  beforeEach(async () => {
    exigirRutaDelLote(app);
    e = await crearEscenario();
    x = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', clave: CLAVE_COMUN });
    cookieX = cookieDeUsuario(x, AHORA_PRUEBAS);
    // Filas previas en A y en B: "ninguna fila cambia" tiene que poder verse.
    await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { dia_semana: 2, hora_inicio: '16:00' });
    await crearPlanDePrueba(e.B.id, { nombre: 'Plan de B' });
  });
  afterAll(async () => {
    await http?.cerrar();
  });

  const enviarLote = () =>
    http.post(
      '/api/clases/lote',
      cookieX,
      cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3, 5], horaInicio: '10:00' }),
    );

  describe('X deja de estar vigente mientras la petición espera: 401 NO_AUTENTICADO y no se escribe nada', () => {
    it.each([
      { cambio: 'desactivar' as const, estado: 'INACTIVO' },
      { cambio: 'solo-version' as const, estado: 'ACTIVO' },
    ])(
      'criterio 6 ($cambio): X envía un lote válido de tres días, espera el bloqueo y al confirmar la prueba responde 401; no se crea ninguna clase y no hay auditoría',
      async ({ cambio, estado }) => {
        const antes = await estadoDeAcademias(e.A.id, e.B.id);
        const versionAntes = (await leerUsuario(e.A.id, x.id))?.version_token ?? 0;

        const { resultado, esperoElBloqueo } = await conFilaRetenida({
          academiaId: e.A.id,
          actorId: x.id,
          cambio,
          liberar: 'COMMIT',
          enviar: enviarLote,
        });

        expect
          .soft(esperoElBloqueo, 'POST /api/clases/lote: debía quedar esperando el bloqueo de la fila del actor')
          .toBe(true);
        expect.soft(resultado.status, JSON.stringify(resultado.body)).toBe(401);
        expect.soft(cuerpoDeLote(resultado)?.codigo).toBe('NO_AUTENTICADO');
        expect(clasesDeLote(resultado)).toEqual([]);
        const fila = await leerUsuario(e.A.id, x.id);
        expect(fila?.estado, 'X quedó como lo dejó la prueba').toBe(estado);
        expect(fila?.version_token, 'el que dejó la prueba').toBe(versionAntes + 1);
        expect(await leerClases(e.A.id), 'solo queda la clase previa').toHaveLength(1);
        expect(await estadoDeAcademias(e.A.id, e.B.id), 'ninguna clase ni auditoría cambia, en A ni en B').toEqual(
          antes,
        );
        expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_CREADA)).toHaveLength(0);
        expect(await contarAuditoria(e.A.id)).toBe(0);
      },
    );
  });

  describe('control: la prueba bloquea la fila sin cambiarla y hace ROLLBACK', () => {
    it('criterio 6 (control): el lote espera el bloqueo de la fila del actor y, al liberarlo, responde 201 con tres clases y tres auditorías', async () => {
      const { resultado, esperoElBloqueo } = await conFilaRetenida({
        academiaId: e.A.id,
        actorId: x.id,
        cambio: 'bloquear-sin-cambiar',
        liberar: 'ROLLBACK',
        enviar: enviarLote,
      });

      expect
        .soft(
          esperoElBloqueo,
          'POST /api/clases/lote debía pasar por el bloqueo de la fila del actor (bloquearActorVigente)',
        )
        .toBe(true);
      expect.soft(resultado.status, JSON.stringify(resultado.body)).toBe(201);
      expect(clasesDeLote(resultado)).toHaveLength(3);
      expect(await leerClases(e.A.id)).toHaveLength(4);
      expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_CREADA)).toHaveLength(3);
      expect((await leerUsuario(e.A.id, x.id))?.estado).toBe('ACTIVO');
    });
  });
});
