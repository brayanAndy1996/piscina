// spec: 024-clase-varios-dias (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): se retira `aforo` de la clase (criterios 16 y 31): el lote ya no lo lleva ni lo audita. No cambia ninguna otra comprobación.
import { MATRIZ_PERMISOS, puede } from '@aquagestion/contratos';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  clasesDeLote,
  cuerpoDeLote,
  cuerpoLote,
  estadoDeAcademias,
  exigirLoteCreado,
  exigirRutaDelLote,
} from '../../utilidades/clases-lote';
import { insertarAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { crearClaseDePrueba, crearPlanDePrueba } from '../../utilidades/planes-clases';
import { cookieDeSesion } from '../../utilidades/superadmins';
import {
  actualizarUsuario,
  AHORA_PRUEBAS,
  cookieDeUsuario,
  crearAppConReloj,
  crearEscenario,
  crearUsuarioDePrueba,
  type Escenario,
  fijarEstadoDeAcademia,
  pedir,
  type RolUsuario,
} from '../../utilidades/usuarios';

// Criterio 5 (crítico, sección 2.1, D-29): `POST /api/clases/lote` responde 201 al ADMIN y 403 SIN_PERMISO a SECRETARIA, ENTRENADOR y
// ALUMNO, sin crear ni auditar nada; sin sesión, 401 NO_AUTENTICADO; con el cambio de contraseña pendiente, 403
// CAMBIO_DE_CLAVE_OBLIGATORIO; con A suspendida, 403 ACADEMIA_SUSPENDIDA, en el orden de comprobaciones de 002 (sesión -> academia
// activa -> cambio obligatorio -> permiso -> cuerpo -> operación). La cookie del Superadmin (aq_plataforma) responde 401 y el
// Superadmin no tiene esta ruta (D-29). MATRIZ_PERMISOS no cambia: el permiso es CONFIGURAR_PLANES_HORARIOS_AFORO, solo ADMIN.

describe('criterio 5: permisos de POST /api/clases/lote', () => {
  let app: NestExpressApplication;
  let e: Escenario;
  const cookies = {} as Record<RolUsuario, string>;

  beforeAll(async () => {
    ({ app } = await crearAppConReloj());
  });
  beforeEach(async () => {
    exigirRutaDelLote(app);
    e = await crearEscenario();
    cookies.ADMIN = cookieDeUsuario(e.adminA, AHORA_PRUEBAS);
    cookies.SECRETARIA = cookieDeUsuario(e.secretariaA, AHORA_PRUEBAS);
    cookies.ENTRENADOR = cookieDeUsuario(e.entrenadorA, AHORA_PRUEBAS);
    cookies.ALUMNO = cookieDeUsuario(e.alumnoA, AHORA_PRUEBAS);
    // Filas y auditoría previas en A y en B: "no crea ni audita nada" tiene que poder verse.
    await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { dia_semana: 2, hora_inicio: '16:00' });
    await crearPlanDePrueba(e.B.id, { nombre: 'Plan de B' });
    await insertarAuditoria(e.A.id, 'ACCION_PREVIA_A');
  });
  afterAll(async () => {
    await app?.close();
  });

  const enviar = (cookie?: string, cuerpo: unknown = cuerpoLote(e.entrenadorA.id)) =>
    pedir(app, 'post', '/api/clases/lote', { cookie, cuerpo });
  const estado = () => estadoDeAcademias(e.A.id, e.B.id);
  const codigoDe = (respuesta: { body: unknown }) => cuerpoDeLote(respuesta)?.codigo;

  describe('cada rol de A', () => {
    it('criterio 5: el ADMIN recibe 201 con Cache-Control: no-store y una clase por día', async () => {
      const respuesta = await enviar(cookies.ADMIN);

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(201);
      expect(respuesta.headers['cache-control']).toBe('no-store');
      expect(clasesDeLote(respuesta)).toHaveLength(3);
    });

    it('criterio 5: el lote del ADMIN deja una CLASE_CREADA por clase y ninguna otra acción nueva', async () => {
      const respuesta = await enviar(cookies.ADMIN);

      exigirLoteCreado(respuesta, 3);
      const acciones = (await leerAuditoriaDeAcademia(e.A.id))
        .map((fila) => fila.accion)
        .filter((accion) => accion !== 'ACCION_PREVIA_A');
      expect(acciones).toEqual(['CLASE_CREADA', 'CLASE_CREADA', 'CLASE_CREADA']);
    });

    it.each(['SECRETARIA', 'ENTRENADOR', 'ALUMNO'] as const)(
      'criterio 5: %s recibe 403 SIN_PERMISO con Cache-Control: no-store, sin crear ni auditar nada y sin datos',
      async (rol) => {
        const antes = await estado();

        const respuesta = await enviar(cookies[rol]);

        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(403);
        expect(codigoDe(respuesta)).toBe('SIN_PERMISO');
        expect(respuesta.headers['cache-control']).toBe('no-store');
        expect(clasesDeLote(respuesta)).toEqual([]);
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 5: el permiso se comprueba antes que el cuerpo: con un cuerpo inválido, un rol sin permiso recibe 403 y el ADMIN 400', async () => {
      const cuerpos: unknown[] = [
        {},
        { diasSemana: [] },
        { ...cuerpoLote(e.entrenadorA.id), aforo: 5 },
        { ...cuerpoLote(e.entrenadorA.id), academiaId: e.B.id },
      ];
      const antes = await estado();

      for (const cuerpo of cuerpos) {
        for (const rol of ['SECRETARIA', 'ENTRENADOR', 'ALUMNO'] as const) {
          const sinPermiso = await enviar(cookies[rol], cuerpo);
          expect(sinPermiso.status, `${rol} con ${JSON.stringify(cuerpo)}`).toBe(403);
          expect(codigoDe(sinPermiso)).toBe('SIN_PERMISO');
        }
        const admin = await enviar(cookies.ADMIN, cuerpo);
        expect(admin.status, `ADMIN con ${JSON.stringify(cuerpo)}`).toBe(400);
        expect(codigoDe(admin)).toBe('SOLICITUD_INVALIDA');
      }
      expect(await estado()).toEqual(antes);
    });

    it('criterio 5: el rol se lee de la base en cada petición: un ADMIN que pasa a SECRETARIA pierde el permiso al instante', async () => {
      const antes = await enviar(cookies.ADMIN, cuerpoLote(e.entrenadorA.id, { diasSemana: [1] }));
      await actualizarUsuario(e.A.id, e.adminA.id, { rol: 'SECRETARIA' });

      const despues = await enviar(cookies.ADMIN, cuerpoLote(e.entrenadorA.id, { diasSemana: [3] }));

      expect(antes.status).toBe(201);
      expect(despues.status).toBe(403);
      expect(codigoDe(despues)).toBe('SIN_PERMISO');
    });

    it('criterio 5: el ADMIN de otra academia no puede crear clases de A: con el entrenador de A recibe 409 ENTRENADOR_NO_VALIDO y no crea nada', async () => {
      const antes = await estado();

      const respuesta = await enviar(cookieDeUsuario(e.adminB, AHORA_PRUEBAS));

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(409);
      expect(codigoDe(respuesta)).toBe('ENTRENADOR_NO_VALIDO');
      expect(await estado()).toEqual(antes);
    });
  });

  describe('sin sesión', () => {
    it('criterio 5: sin sesión responde 401 NO_AUTENTICADO y no crea nada, ni con un cuerpo inválido', async () => {
      const antes = await estado();

      const valido = await enviar(undefined);
      const invalido = await enviar(undefined, {});

      for (const respuesta of [valido, invalido]) {
        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(401);
        expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
      }
      expect(await estado()).toEqual(antes);
    });

    it('criterio 5: una cookie con un token que no es válido responde 401 NO_AUTENTICADO', async () => {
      const respuesta = await enviar('aq_sesion=no-es-un-token');

      expect(respuesta.status).toBe(401);
      expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
    });
  });

  describe('cambio de contraseña pendiente', () => {
    it('criterio 5: un ADMIN con el cambio pendiente recibe 403 CAMBIO_DE_CLAVE_OBLIGATORIO, con cuerpo válido o inválido, y no crea nada', async () => {
      const pendiente = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', debeCambiarClave: true });
      const cookie = cookieDeUsuario(pendiente, AHORA_PRUEBAS);
      const antes = await estado();

      const valido = await enviar(cookie);
      const invalido = await enviar(cookie, {});

      for (const respuesta of [valido, invalido]) {
        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(403);
        expect(codigoDe(respuesta)).toBe('CAMBIO_DE_CLAVE_OBLIGATORIO');
      }
      expect(await estado()).toEqual(antes);
    });

    it('criterio 5: el cambio pendiente se comprueba antes que el permiso: una secretaria con el cambio pendiente recibe CAMBIO_DE_CLAVE_OBLIGATORIO, no SIN_PERMISO', async () => {
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });

      const respuesta = await enviar(cookies.SECRETARIA);

      expect(respuesta.status).toBe(403);
      expect(codigoDe(respuesta)).toBe('CAMBIO_DE_CLAVE_OBLIGATORIO');
    });
  });

  describe('academia suspendida', () => {
    it('criterio 5: con A suspendida, el ADMIN recibe 403 ACADEMIA_SUSPENDIDA y no se crea nada; B sigue sirviendo', async () => {
      await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');
      const antes = await estado();

      const respuesta = await enviar(cookies.ADMIN);

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(403);
      expect(codigoDe(respuesta)).toBe('ACADEMIA_SUSPENDIDA');
      const deB = await pedir(app, 'get', '/api/planes', { cookie: cookieDeUsuario(e.adminB, AHORA_PRUEBAS) });
      expect(deB.status).toBe(200);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 5: la academia suspendida se comprueba antes que el cambio pendiente y que el permiso', async () => {
      await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });

      for (const cookie of [cookies.SECRETARIA, cookies.ALUMNO]) {
        const respuesta = await enviar(cookie);

        expect(respuesta.status).toBe(403);
        expect(codigoDe(respuesta)).toBe('ACADEMIA_SUSPENDIDA');
      }
    });
  });

  describe('Superadmin (D-29)', () => {
    it('criterio 5: la sesión de plataforma del Superadmin (aq_plataforma) responde 401 NO_AUTENTICADO y no crea nada', async () => {
      const cookie = cookieDeSesion(e.superadmin, AHORA_PRUEBAS);
      const antes = await estado();

      const respuesta = await enviar(cookie);

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(401);
      expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
      expect(await estado()).toEqual(antes);
    });

    it.each([
      ['POST', (id: string) => `/api/plataforma/academias/${id}/clases/lote`],
      ['POST', () => '/api/plataforma/clases/lote'],
    ] as const)(
      'criterio 5: %s %#: el Superadmin no tiene ninguna ruta de plataforma para crear clases de una academia (404) y no se crea nada',
      async (_metodo, ruta) => {
        const cookie = cookieDeSesion(e.superadmin, AHORA_PRUEBAS);
        const antes = await estado();

        const respuesta = await pedir(app, 'post', ruta(e.A.id), { cookie, cuerpo: cuerpoLote(e.entrenadorA.id) });

        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(404);
        expect(await estado()).toEqual(antes);
      },
    );
  });

  describe('la matriz de permisos', () => {
    it('criterio 5: MATRIZ_PERMISOS no cambia: CONFIGURAR_PLANES_HORARIOS_AFORO sigue solo con ADMIN: TODO', () => {
      expect(MATRIZ_PERMISOS['CONFIGURAR_PLANES_HORARIOS_AFORO']).toEqual({ ADMIN: 'TODO' });
      expect(puede('ADMIN', 'CONFIGURAR_PLANES_HORARIOS_AFORO')).toBe(true);
      for (const rol of ['SECRETARIA', 'ENTRENADOR', 'ALUMNO']) {
        expect(puede(rol, 'CONFIGURAR_PLANES_HORARIOS_AFORO'), rol).toBe(false);
      }
    });
  });
});
