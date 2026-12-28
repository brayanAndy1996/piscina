// spec: 036-auditoria-avanzada (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { MATRIZ_PERMISOS, puede } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conLimite } from '../../utilidades/planes-clases';
import { conClienteComo } from '../../utilidades/base-datos';
import { type AppReportes } from '../../utilidades/reportes';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, crearUsuarioDePrueba, fijarEstadoDeAcademia } from '../../utilidades/usuarios';
import {
  AHORA_036,
  cerrarApp036,
  contarRegistros,
  cookieDe,
  crearApp036,
  crearEscenario036,
  detalle,
  type Escenario036,
  exigirRutas036,
  IP_036,
  listaDe,
  MARZO,
  pedirAuditoria,
  RUTA_AUDITORIA,
  type RespuestaReporte,
  sembrar,
  todasLasFilas,
} from './utilidades';

// Criterio 3 (crítico, sección 2.1, D-42 punto 6, D-29): solo el administrador, con `VER_AUDITORIA` (`ADMIN: TODO`). Orden: sesión → academia → cambio de
// clave → permiso → parámetros → registro. Un rechazo no lee registros ni escribe. `Cache-Control: no-store` siempre; `HEAD`, 404.
// Criterio 5 (crítico, D-29, DR-11 de 002): AquaGestión sin nombre, correo ni IP; la web, «Persona desde la web»; sin persona, «Sistema».

let ctx: AppReportes | undefined;
let e: Escenario036;
let registroId = '';

const app = (): AppReportes => ctx!;
const rutasDeLectura = (): [string, string][] => [
  ['lista', RUTA_AUDITORIA],
  ['opciones', `${RUTA_AUDITORIA}/opciones`],
  ['detalle', `${RUTA_AUDITORIA}/${registroId}`],
  ['detalle de un id que no existe', `${RUTA_AUDITORIA}/${randomUUID()}`],
];
const rutasConParametrosMalos = (): [string, string][] => [
  ['lista', `${RUTA_AUDITORIA}?desde=basura&academiaId=x`],
  ['opciones', `${RUTA_AUDITORIA}/opciones?nada=1`],
];

const codigoDe = (r: RespuestaReporte): unknown => (r.body as { codigo?: unknown } | null)?.codigo;

function esRechazo(r: RespuestaReporte, estado: number, codigo: string, quien: string): void {
  expect([r.status, codigoDe(r)], `${quien}: ${r.texto}`).toEqual([estado, codigo]);
  expect(r.cacheControl, quien).toContain('no-store');
  expect(
    Object.keys(r.body ?? {}).filter((clave) => !['codigo', 'mensaje', 'detalles'].includes(clave)),
    quien,
  ).toEqual([]);
  expect(r.texto).not.toContain('Camila');
}

beforeAll(async () => {
  ctx = await crearApp036();
});
afterAll(async () => {
  await cerrarApp036(ctx);
});
beforeEach(async () => {
  e = await crearEscenario036();
  registroId = await sembrar({
    academiaId: e.A.id,
    accion: 'CAJA_ABIERTA',
    actorId: e.adminA.id,
    despues: { fecha: '2027-03-08', montoInicial: '50.00' },
  });
});

describe('criterio 3: la matriz', () => {
  it('VER_AUDITORIA es solo de ADMIN con TODO', () => {
    expect((MATRIZ_PERMISOS as Record<string, unknown>)['VER_AUDITORIA']).toEqual({ ADMIN: 'TODO' });
    expect(puede('ADMIN', 'VER_AUDITORIA')).toBe(true);
    for (const rol of ['SECRETARIA', 'ENTRENADOR', 'ALUMNO']) expect(puede(rol, 'VER_AUDITORIA'), rol).toBe(false);
  });
});

describe('criterio 3: quién entra', () => {
  it('el administrador lee la lista, las opciones y el detalle, con no-store', async () => {
    exigirRutas036(app().app);
    const admin = cookieDe(e.adminA);
    for (const [nombre, ruta] of rutasDeLectura().slice(0, 3)) {
      const r = await app().http.get(ruta, admin);
      expect(r.status, `${nombre}: ${r.texto}`).toBe(200);
      expect(r.cacheControl, nombre).toContain('no-store');
    }
  });

  it.each(['secretariaA', 'entrenadorA', 'alumnoA'] as const)(
    '%s recibe 403 SIN_PERMISO en las tres rutas, también con parámetros mal escritos, sin escribir',
    async (quien) => {
      exigirRutas036(app().app);
      const antes = await contarRegistros(e.A.id);
      const cookie = cookieDe(e[quien]);
      for (const [nombre, ruta] of [...rutasDeLectura(), ...rutasConParametrosMalos()]) {
        esRechazo(await app().http.get(ruta, cookie), 403, 'SIN_PERMISO', `${quien} en ${nombre}`);
      }
      expect(await contarRegistros(e.A.id)).toBe(antes);
    },
  );

  it('sin sesión, con una cookie falsa o con la del Superadmin, 401 NO_AUTENTICADO', async () => {
    exigirRutas036(app().app);
    const superadmin = cookieDeSesion(e.superadmin, AHORA_036);
    for (const [quien, cookie] of [
      ['sin sesión', undefined],
      ['cookie falsa', 'aq_sesion=basura'],
      ['Superadmin', superadmin],
    ] as const) {
      for (const [nombre, ruta] of [...rutasDeLectura(), ...rutasConParametrosMalos()]) {
        esRechazo(await app().http.get(ruta, cookie), 401, 'NO_AUTENTICADO', `${quien} en ${nombre}`);
      }
    }
  });

  it('un administrador desactivado mientras tenía la sesión abierta recibe 401', async () => {
    exigirRutas036(app().app);
    const cookie = cookieDe(e.adminA);
    await actualizarUsuario(e.A.id, e.adminA.id, { estado: 'INACTIVO', version_token: 1 });
    for (const [nombre, ruta] of rutasDeLectura()) {
      esRechazo(await app().http.get(ruta, cookie), 401, 'NO_AUTENTICADO', nombre);
    }
  });

  it('con la academia suspendida, 403 ACADEMIA_SUSPENDIDA antes que el permiso y que los parámetros', async () => {
    exigirRutas036(app().app);
    await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');
    for (const usuario of [e.adminA, e.secretariaA]) {
      for (const [nombre, ruta] of [...rutasDeLectura(), ...rutasConParametrosMalos()]) {
        esRechazo(
          await app().http.get(ruta, cookieDe(usuario)),
          403,
          'ACADEMIA_SUSPENDIDA',
          `${usuario.rol} en ${nombre}`,
        );
      }
    }
  });

  it('con el cambio de contraseña pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso', async () => {
    exigirRutas036(app().app);
    for (const rol of ['ADMIN', 'SECRETARIA'] as const) {
      const usuario = await crearUsuarioDePrueba({ academiaId: e.A.id, rol, debeCambiarClave: true });
      for (const [nombre, ruta] of [...rutasDeLectura(), ...rutasConParametrosMalos()]) {
        esRechazo(
          await app().http.get(ruta, cookieDe(usuario)),
          403,
          'CAMBIO_DE_CLAVE_OBLIGATORIO',
          `${rol} en ${nombre}`,
        );
      }
    }
  });

  it('un rechazo no lee el registro: con la tabla bloqueada del todo, la respuesta llega igual', async () => {
    exigirRutas036(app().app);
    await conClienteComo('propietario', async (cliente) => {
      await cliente.query('BEGIN');
      try {
        await cliente.query('LOCK TABLE auditoria IN ACCESS EXCLUSIVE MODE');
        for (const [quien, cookie, estado] of [
          ['secretaria', cookieDe(e.secretariaA), 403],
          ['sin sesión', undefined, 401],
        ] as const) {
          for (const [nombre, ruta] of rutasDeLectura()) {
            const r = await conLimite(app().http.get(ruta, cookie), `${quien} en ${nombre} leyó el registro`);
            expect(r.status, `${quien} en ${nombre}: ${r.texto}`).toBe(estado);
          }
        }
      } finally {
        await cliente.query('ROLLBACK');
      }
    });
  });

  it('el 400 y el 404 del administrador también llevan no-store', async () => {
    exigirRutas036(app().app);
    const admin = cookieDe(e.adminA);
    for (const [, ruta] of rutasConParametrosMalos())
      esRechazo(await app().http.get(ruta, admin), 400, 'SOLICITUD_INVALIDA', ruta);
    for (const id of [
      randomUUID(),
      'no-es-un-uuid',
      '00000000-0000-0000-0000-000000000000',
      "1';DROP TABLE auditoria;--",
    ]) {
      esRechazo(await app().http.get(`${RUTA_AUDITORIA}/${encodeURIComponent(id)}`, admin), 404, 'NO_ENCONTRADO', id);
    }
  });

  it('HEAD responde 404 en las tres rutas, también para el administrador', async () => {
    exigirRutas036(app().app);
    for (const [nombre, ruta] of rutasDeLectura()) {
      const r = await app().http.enviar('HEAD', ruta, cookieDe(e.adminA));
      expect(r.status, nombre).toBe(404);
      expect(r.cacheControl, nombre).toContain('no-store');
    }
  });
});

describe('criterio 5: AquaGestión, la web y el sistema', () => {
  const textoDeTodo = async (ids: string[]): Promise<string> => {
    const admin = cookieDe(e.adminA);
    const partes = [(await pedirAuditoria(app(), admin, MARZO)).texto];
    for (const id of ids) partes.push((await app().http.get(`${RUTA_AUDITORIA}/${id}`, admin)).texto);
    return partes.join('\n');
  };

  it('lo que hizo el Superadmin sale como «AquaGestión», sin nombre, correo ni IP (creando y restableciendo de verdad)', async () => {
    exigirRutas036(app().app);
    const superadmin = cookieDeSesion(e.superadmin, AHORA_036);
    const creado = await app().http.enviar('POST', `/api/plataforma/academias/${e.A.id}/administradores`, superadmin, {
      dni: '45678912',
      nombres: 'Nueva',
      apellidos: 'Administradora',
    });
    expect(creado.status, creado.texto).toBe(201);
    const usuarioId = (creado.body as { administrador: { id: string } }).administrador.id;
    const restablecido = await app().http.enviar(
      'POST',
      `/api/plataforma/academias/${e.A.id}/administradores/${usuarioId}/restablecer-clave`,
      superadmin,
      {},
    );
    expect(restablecido.status, restablecido.texto).toBe(200);

    const admin = cookieDe(e.adminA);
    const filas = (await todasLasFilas(app(), admin, MARZO)).filter((f) =>
      ['Creó una cuenta', 'Restableció una contraseña'].includes(f.operacion),
    );
    expect(filas.map((f) => f.operacion).sort()).toEqual(['Creó una cuenta', 'Restableció una contraseña']);
    for (const fila of filas) {
      expect(fila.quien).toEqual({ nombre: 'AquaGestión', rol: null, inactivo: false });
      expect((await detalle(app(), admin, fila.id)).ip).toBeNull();
    }
    const texto = await textoDeTodo(filas.map((f) => f.id));
    for (const oculto of [e.superadmin.nombre, e.superadmin.correo, e.superadmin.id, '127.0.0.1', '45678912']) {
      expect(texto).not.toContain(oculto);
    }
  });

  it('la web dice «Persona desde la web» y un registro sin persona, «Sistema»; ninguno lleva IP', async () => {
    exigirRutas036(app().app);
    const web = await sembrar({
      academiaId: e.A.id,
      accion: 'SOLICITUD_INSCRIPCION_CREADA',
      actorTipo: 'PUBLICO',
      entidad: 'solicitud_inscripcion',
      entidadId: e.x.solicitudId,
      ip: IP_036,
    });
    const sistema = await sembrar({
      academiaId: e.A.id,
      accion: 'CAJA_ABIERTA',
      actorTipo: 'SISTEMA',
      entidad: 'caja',
      entidadId: e.cajaId,
      ip: IP_036,
    });
    const admin = cookieDe(e.adminA);
    const filas = await todasLasFilas(app(), admin, MARZO);
    expect(filas.find((f) => f.id === web)?.quien).toEqual({
      nombre: 'Persona desde la web',
      rol: null,
      inactivo: false,
    });
    expect(filas.find((f) => f.id === sistema)?.quien).toEqual({ nombre: 'Sistema', rol: null, inactivo: false });
    for (const id of [web, sistema]) expect((await detalle(app(), admin, id)).ip).toBeNull();
    expect(await textoDeTodo([web, sistema])).not.toContain(e.superadmin.nombre);
  });

  it('lo que hizo un alumno sale con su nombre y «Alumno», sin IP (la IP es solo del personal)', async () => {
    exigirRutas036(app().app);
    const id = await sembrar({
      academiaId: e.A.id,
      accion: 'USUARIO_CLAVE_CAMBIADA',
      actorId: e.x.usuario.id,
      entidad: 'usuario',
      entidadId: e.x.usuario.id,
    });
    const admin = cookieDe(e.adminA);
    const d = await detalle(app(), admin, id);
    expect(d.quien).toEqual({ nombre: 'Camila Huaman', rol: 'Alumno', inactivo: false });
    expect(d.ip).toBeNull();
  });

  it('nada de auditoria_plataforma sale por estas rutas, aunque diga ser de la academia', async () => {
    exigirRutas036(app().app);
    const plataformaId = randomUUID();
    await conClienteComo('propietario', async (cliente) => {
      await cliente.query('BEGIN');
      await cliente.query("SELECT set_config('app.plataforma', 'si', true)");
      await cliente.query(
        `INSERT INTO auditoria_plataforma (id, fecha_hora, actor_tipo, actor_id, accion, entidad, entidad_id, motivo, ip)
         VALUES ($1::uuid, $2, 'SUPERADMIN', $3::uuid, 'ACADEMIA_REACTIVADA', 'academia', $4, 'Secreto de la plataforma', '198.51.100.7')`,
        [plataformaId, new Date('2027-03-08T15:00:00Z'), e.superadmin.id, e.A.id],
      );
      await cliente.query('COMMIT');
    });
    const admin = cookieDe(e.adminA);
    const lista = listaDe(await pedirAuditoria(app(), admin, MARZO));
    expect(lista.operaciones.map((f) => f.id)).not.toContain(plataformaId);
    expect(JSON.stringify(lista)).not.toContain('Secreto de la plataforma');
    const r = await app().http.get(`${RUTA_AUDITORIA}/${plataformaId}`, admin);
    expect([r.status, codigoDe(r)]).toEqual([404, 'NO_ENCONTRADO']);
  });
});
