// spec: 049-limite-alumnos (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type FilaAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  cambiosDelLimite,
  CODIGO_CERRADAS,
  exigirRutas049,
  exigirTabla049,
  leerFilaDelLimite,
  ponerLimite,
  rutaLimite,
  sembrarActivos,
} from '../../utilidades/escenario-limite-alumnos';
import { AHORA_007 } from '../../utilidades/escenario-pagos';
import { crearCajaDePrueba, leerMovimientos } from '../../utilidades/caja';
import {
  type AppInscripciones,
  codigoDe,
  conRetencion,
  crearAppInscripciones,
  crearEscenarioInscripcion,
  cuerpoInscripcion,
  type EscenarioInscripcion,
  instantaneaDeInscripciones,
  IP_RE,
  rutaPublica,
  sembrarSolicitud,
} from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { cookieDeUsuario, fijarEstadoDeAcademia, rutasRegistradas } from '../../utilidades/usuarios';

// Criterios 1 a 4 y 5 a, b y c (críticos, D-23, D-29, D-44 punto 10, D-45.9): el límite que pone el Superadmin, su validación, quién puede, su auditoría y que bajarlo
// por debajo del consumo no toca a nadie.

const quitarFallo = async (): Promise<void> => {
  await ejecutarComo('propietario', 'DROP FUNCTION IF EXISTS public.zz_fallo_049() CASCADE');
};

async function provocarFalloDeAuditoria(): Promise<void> {
  await ejecutarComo(
    'propietario',
    `CREATE OR REPLACE FUNCTION public.zz_fallo_049() RETURNS trigger LANGUAGE plpgsql AS
       $$ BEGIN RAISE EXCEPTION 'falla de auditoría provocada por la prueba'; END $$`,
  );
  await ejecutarComo(
    'propietario',
    `CREATE TRIGGER zz_fallo_049 BEFORE INSERT ON public.auditoria FOR EACH ROW
       WHEN (NEW.accion = 'LIMITE_DE_ALUMNOS_CAMBIADO') EXECUTE FUNCTION public.zz_fallo_049()`,
  );
}

const datosDe = (fila: FilaAuditoria) => ({ antes: fila.datos_antes, despues: fila.datos_despues });

describe('el límite de alumnos que pone el Superadmin (criterios 1 a 5)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioInscripcion;
  let superadmin: string;

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  beforeEach(async () => {
    await quitarFallo();
    ctx.reloj.fijar(AHORA_007);
    e = await crearEscenarioInscripcion();
    superadmin = cookieDeSesion(e.superadmin, AHORA_007);
    exigirRutas049(ctx.app);
    await exigirTabla049();
  });
  afterEach(async () => {
    await quitarFallo();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const ver = (academiaId = e.A.id, cookie = superadmin) => ctx.http.get(rutaLimite(academiaId), { cookie });
  const poner = (cuerpo: unknown, academiaId = e.A.id, cookie = superadmin) =>
    ctx.http.put(rutaLimite(academiaId), cookie, cuerpo);

  describe('criterio 1: poner, cambiar y quitar', () => {
    it('una academia sin fila guardada no tiene límite: GET responde { limite: null, activos: 0 }', async () => {
      const respuesta = await ver();

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body).toEqual({ limite: null, activos: 0 });
      expect(await leerFilaDelLimite(e.A.id)).toBeUndefined();
    });

    it('PUT { limite: 150 } responde 200 con { limite: 150, activos }, lo guarda y el GET responde lo mismo', async () => {
      await sembrarActivos(e.A.id, e.lunes.id, e.plan.id, 3);

      const respuesta = await poner({ limite: 150 });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body).toEqual({ limite: 150, activos: 3 });
      expect((await leerFilaDelLimite(e.A.id))?.limite).toBe(150);
      expect((await ver()).body).toEqual({ limite: 150, activos: 3 });
    });

    it('PUT { limite: null } deja la academia sin límite, con y sin fila previa', async () => {
      const sinFila = await poner({ limite: null });
      expect(sinFila.status, sinFila.texto).toBe(200);
      expect(sinFila.body).toEqual({ limite: null, activos: 0 });

      await poner({ limite: 5 });
      const quitado = await poner({ limite: null });

      expect(quitado.status, quitado.texto).toBe(200);
      expect(quitado.body).toEqual({ limite: null, activos: 0 });
      expect((await leerFilaDelLimite(e.A.id))?.limite ?? null).toBeNull();
      expect((await ver()).body).toEqual({ limite: null, activos: 0 });
    });

    it('el límite de A no es el de B', async () => {
      await poner({ limite: 40 }, e.A.id);
      await poner({ limite: 70 }, e.B.id);

      expect((await ver(e.A.id)).body).toEqual({ limite: 40, activos: 0 });
      expect((await ver(e.B.id)).body).toEqual({ limite: 70, activos: 0 });
    });

    it('la respuesta al Superadmin lleva solo { limite, activos }: ningún nombre, DNI ni id (criterio 19, D-29)', async () => {
      const cliente = await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id], nombres: 'Zoraida' });
      await sembrarActivos(e.A.id, e.miercoles.id, e.plan.id, 2);

      for (const respuesta of [await ver(), await poner({ limite: 9 })]) {
        expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['activos', 'limite']);
        for (const oculto of ['Zoraida', 'Relleno', cliente.dni, cliente.alumnoId, e.A.id]) {
          expect(respuesta.texto).not.toContain(oculto);
        }
      }
    });
  });

  describe('criterio 2: entero de 1 a 100 000, o null', () => {
    it.each([1, 100_000])('acepta %i', async (limite) => {
      const respuesta = await poner({ limite });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await leerFilaDelLimite(e.A.id))?.limite).toBe(limite);
    });

    it.each<[string, unknown]>([
      ['cero', { limite: 0 }],
      ['un negativo', { limite: -1 }],
      ['un decimal', { limite: 1.5 }],
      ['un texto', { limite: '150' }],
      ['un booleano', { limite: true }],
      ['un valor mayor que 100 000', { limite: 100_001 }],
      ['el campo ausente', {}],
      ['un campo de más', { limite: 150, activos: 0 }],
      ['un academiaId en el cuerpo', { limite: 150, academiaId: randomUUID() }],
    ])('rechaza %s: 400 SOLICITUD_INVALIDA sin escribir ni auditar', async (_nombre, cuerpo) => {
      await ponerLimite(e.A.id, 33);
      const antes = await leerFilaDelLimite(e.A.id);

      const respuesta = await poner(cuerpo);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await leerFilaDelLimite(e.A.id)).toEqual(antes);
      expect(await cambiosDelLimite(e.A.id)).toEqual([]);
    });
  });

  describe('criterio 3: un límite menor que el consumo', () => {
    it('con 120 activos, poner 100 responde 200 y se guarda; nada de alumnos, matrículas, reservas, solicitudes ni pagos cambia', async () => {
      await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
      await sembrarActivos(e.A.id, e.lunes.id, e.plan.id, 120);
      await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.viernes.id] });
      await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.viernes.id], reservaVenceEn: null });
      const foto = async () => ({
        inscripciones: await instantaneaDeInscripciones(e.A.id),
        pagos: await leerPagos(e.A.id),
        movimientos: await leerMovimientos(e.A.id),
      });
      const antes = await foto();

      const respuesta = await poner({ limite: 100 });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body).toEqual({ limite: 100, activos: 120 });
      expect((await leerFilaDelLimite(e.A.id))?.limite).toBe(100);
      expect(await foto()).toEqual(antes);

      const nueva = await ctx.http.post(rutaPublica('academia-a', '/inscripcion'), await cuerpoInscripcion(e));
      expect([nueva.status, codigoDe(nueva)], nueva.texto).toEqual([409, CODIGO_CERRADAS]);
    });
  });

  describe('criterio 4: la auditoría', () => {
    it('el primer cambio deja una fila en la academia: SUPERADMIN con su id, IP, antes { limite: null } y después { limite: 150 }', async () => {
      await poner({ limite: 150 });

      const filas = await cambiosDelLimite(e.A.id);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ actor_tipo: 'SUPERADMIN', actor_id: e.superadmin.id });
      expect(filas[0]?.ip).toMatch(IP_RE);
      expect(filas[0]?.datos_antes).toEqual({ limite: null });
      expect(filas[0]?.datos_despues).toEqual({ limite: 150 });
      expect(await leerAuditoriaDeAcademia(e.B.id)).toEqual([]);
    });

    it('subir, bajar y quitar auditan cada uno con su antes y su después', async () => {
      await ponerLimite(e.A.id, 10);

      await poner({ limite: 20 });
      await poner({ limite: 15 });
      await poner({ limite: null });

      expect((await cambiosDelLimite(e.A.id)).map(datosDe)).toEqual(
        expect.arrayContaining([
          { antes: { limite: 10 }, despues: { limite: 20 } },
          { antes: { limite: 20 }, despues: { limite: 15 } },
          { antes: { limite: 15 }, despues: { limite: null } },
        ]),
      );
      expect(await cambiosDelLimite(e.A.id)).toHaveLength(3);
    });

    it('enviar el mismo valor responde 200 sin escribir ni auditar (también null en una academia sin fila)', async () => {
      await ponerLimite(e.A.id, 150);
      const antes = await leerFilaDelLimite(e.A.id);

      const mismo = await poner({ limite: 150 });
      const sinFila = await poner({ limite: null }, e.B.id);

      expect([mismo.status, sinFila.status], `${mismo.texto} | ${sinFila.texto}`).toEqual([200, 200]);
      expect(mismo.body).toEqual({ limite: 150, activos: 0 });
      expect(await leerFilaDelLimite(e.A.id)).toEqual(antes);
      expect(await cambiosDelLimite(e.A.id)).toEqual([]);
      expect(await cambiosDelLimite(e.B.id)).toEqual([]);
      expect(await leerFilaDelLimite(e.B.id)).toBeUndefined();
    });

    it('dos cambios a la vez: el «antes» del segundo es el «después» del primero', async () => {
      await ponerLimite(e.A.id, 50);

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: e.A.id,
        retener: async (retenedor) => {
          await retenedor.consultar('SELECT 1 FROM limites_alumnos WHERE academia_id = $1::uuid FOR UPDATE', [e.A.id]);
        },
        enviar: [() => poner({ limite: 100 }), () => poner({ limite: 200 })],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(todasEsperaron, 'los dos cambios debían esperar').toBe(true);
      expect(resultados.map((r) => r.status)).toEqual([200, 200]);
      const datos = (await cambiosDelLimite(e.A.id)).map(datosDe);
      expect(datos).toHaveLength(2);
      expect(datos).toContainEqual({ antes: { limite: 50 }, despues: { limite: 100 } });
      expect(datos).toContainEqual({ antes: { limite: 100 }, despues: { limite: 200 } });
      expect((await leerFilaDelLimite(e.A.id))?.limite).toBe(200);
    });

    it('los dos primeros cambios de una academia sin fila: la cadena parte de null', async () => {
      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: e.A.id,
        retener: async (retenedor) => {
          await retenedor.consultar(
            `INSERT INTO limites_alumnos (academia_id, limite, creado_en, actualizado_en) VALUES ($1::uuid, 7, now(), now())`,
            [e.A.id],
          );
        },
        enviar: [() => poner({ limite: 100 }), () => poner({ limite: 200 })],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(todasEsperaron, 'los dos cambios debían esperar').toBe(true);
      expect(resultados.map((r) => r.status)).toEqual([200, 200]);
      const datos = (await cambiosDelLimite(e.A.id)).map(datosDe);
      expect(datos).toHaveLength(2);
      expect(datos).toContainEqual({ antes: { limite: null }, despues: { limite: 100 } });
      expect(datos).toContainEqual({ antes: { limite: 100 }, despues: { limite: 200 } });
    });

    it('dos cambios iguales a la vez (doble clic): los dos 200 y un solo cambio auditado', async () => {
      await ponerLimite(e.A.id, 50);

      const { resultados } = await conRetencion({
        academiaId: e.A.id,
        retener: async (retenedor) => {
          await retenedor.consultar('SELECT 1 FROM limites_alumnos WHERE academia_id = $1::uuid FOR UPDATE', [e.A.id]);
        },
        enviar: [() => poner({ limite: 100 }), () => poner({ limite: 100 })],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(resultados.map((r) => r.status)).toEqual([200, 200]);
      expect((await cambiosDelLimite(e.A.id)).map(datosDe)).toEqual([
        { antes: { limite: 50 }, despues: { limite: 100 } },
      ]);
    });

    it.each<[string, number | undefined]>([
      ['con un límite ya guardado', 30],
      ['en una academia sin fila', undefined],
    ])('si la auditoría falla, el límite no cambia (%s): 500', async (_nombre, previo) => {
      if (previo !== undefined) await ponerLimite(e.A.id, previo);
      const antes = await leerFilaDelLimite(e.A.id);
      await provocarFalloDeAuditoria();

      const respuesta = await poner({ limite: 99 });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([500, 'ERROR_INTERNO']);
      expect(respuesta.texto).not.toContain('provocada por la prueba');
      expect(await leerFilaDelLimite(e.A.id)).toEqual(antes);
      expect(await cambiosDelLimite(e.A.id)).toEqual([]);
    });
  });

  describe('criterio 5: permisos y aislamiento', () => {
    it('a) sin sesión de plataforma, o con la sesión de un ADMIN, SECRETARIA, ENTRENADOR o ALUMNO, GET y PUT responden 401 sin leer ni escribir', async () => {
      await ponerLimite(e.A.id, 77);
      const antes = await leerFilaDelLimite(e.A.id);
      const cookies: [string, string][] = [
        ['sin sesión', ''],
        ['ADMIN', cookieDeUsuario(e.adminA, AHORA_007)],
        ['SECRETARIA', cookieDeUsuario(e.secretariaA, AHORA_007)],
        ['ENTRENADOR', cookieDeUsuario(e.entrenadorA, AHORA_007)],
        ['ALUMNO', cookieDeUsuario(e.alumnoA, AHORA_007)],
        ['ADMIN de otra academia', cookieDeUsuario(e.adminB, AHORA_007)],
      ];

      for (const [quien, cookie] of cookies) {
        const lectura = await ver(e.A.id, cookie);
        const escritura = await poner({ limite: 1 }, e.A.id, cookie);
        expect([lectura.status, escritura.status], `${quien}: ${lectura.texto} | ${escritura.texto}`).toEqual([
          401, 401,
        ]);
        expect(lectura.texto).not.toContain('77');
      }
      expect(await leerFilaDelLimite(e.A.id)).toEqual(antes);
      expect(await cambiosDelLimite(e.A.id)).toEqual([]);
    });

    it('b) ninguna ruta de la academia cambia el límite: PATCH /api/configuracion con `limite` responde 400 y solo el PUT de plataforma escribe', async () => {
      const admin = cookieDeUsuario(e.adminA, AHORA_007);
      await ponerLimite(e.A.id, 12);

      const configuracion = await ctx.http.patch('/api/configuracion', admin, { limite: 500 });
      const directa = await ctx.http.put('/api/limite-alumnos', admin, { limite: 500 });

      expect([configuracion.status, codigoDe(configuracion)], configuracion.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(directa.status, directa.texto).toBe(404);
      expect((await leerFilaDelLimite(e.A.id))?.limite).toBe(12);
      const rutas = rutasRegistradas(ctx.app)
        .filter(([, ruta]) => ruta.includes('limite-alumnos'))
        .map(([metodo, ruta]) => `${metodo} ${ruta.replace(/:\w+/g, ':id')}`)
        .sort();
      expect(rutas).toEqual(
        [
          'GET /api/limite-alumnos',
          'GET /api/plataforma/academias/:id/limite-alumnos',
          'PUT /api/plataforma/academias/:id/limite-alumnos',
        ].sort(),
      );
    });

    it.each<[string, () => string]>([
      ['un id que no existe', () => randomUUID()],
      ['un id que no es un UUID', () => 'no-es-un-uuid'],
    ])('c) con %s, GET y PUT responden 404 ACADEMIA_NO_ENCONTRADA sin escribir', async (_nombre, id) => {
      const academiaId = id();

      const lectura = await ver(academiaId);
      const escritura = await poner({ limite: 5 }, academiaId);

      expect([lectura.status, codigoDe(lectura)], lectura.texto).toEqual([404, 'ACADEMIA_NO_ENCONTRADA']);
      expect([escritura.status, codigoDe(escritura)], escritura.texto).toEqual([404, 'ACADEMIA_NO_ENCONTRADA']);
      expect(await leerFilaDelLimite(e.A.id)).toBeUndefined();
    });

    it('c) con una academia suspendida, GET y PUT responden 403 ACADEMIA_SUSPENDIDA sin escribir', async () => {
      await ponerLimite(e.A.id, 8);
      await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');

      const lectura = await ver();
      const escritura = await poner({ limite: 5 });

      expect([lectura.status, codigoDe(lectura)], lectura.texto).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
      expect([escritura.status, codigoDe(escritura)], escritura.texto).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
      expect((await leerFilaDelLimite(e.A.id))?.limite).toBe(8);
      expect(await cambiosDelLimite(e.A.id)).toEqual([]);
    });
  });
});
