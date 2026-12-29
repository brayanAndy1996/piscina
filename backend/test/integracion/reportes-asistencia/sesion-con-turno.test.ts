// spec: 034-reportes-asistencia (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { conexionesInactivasEnTransaccion } from '../../utilidades/caja-historial';
import { cookieDeLargaDuracion } from '../../utilidades/caja-pdf-academias';
import { esperarHasta, pausa } from '../../utilidades/caja-pdf-concurrencia';
import { esperarCondicion, GeneradorConSenal } from '../../utilidades/caja-pdf-senal';
import { ejecutarComo } from '../../utilidades/base-datos';
import { conLimite, observar } from '../../utilidades/planes-clases';
import {
  type AppReportes,
  codigoDe,
  crearAppReportes,
  exigirGeneradoresInyectables,
  type RespuestaReporte,
} from '../../utilidades/reportes';
import {
  AHORA_034,
  exigirRutasDe034a,
  instantanea034,
  R4,
  R7,
  rutaDe034,
  sembrar034,
  type Sembrado034,
} from '../../utilidades/reportes-034';
import { cookieDeSesion } from '../../utilidades/superadmins';
import {
  actualizarUsuario,
  cookieDeUsuario,
  fijarEstadoDeAcademia,
  instantaneaDeUsuarios,
} from '../../utilidades/usuarios';

// Criterio 33 (crítico, 006b criterio 53, 033 criterio 38): la base de la 033, con este permiso. Cuando a una descarga le toca el turno, la sesión se vuelve a comprobar con `VER_REPORTES_ASISTENCIA`, el alcance y el permiso del dato:
// si mientras esperaba la persona fue desactivada, cambió de rol, su academia se suspendió, pasó de administrador a entrenador o la clase pedida dejó de ser del entrenador, responde el error de una petición nueva o el archivo sale con
// el alcance vigente.
// Lecturas elegidas: (1) la preparación es la de la 033: dos descargas del administrador de B ocupan los dos lugares; la de quien se prueba espera; y detrás espera otra (con una sesión de larga duración); (2) en cada caso de error la
// respuesta debe ser igual, en estado y cuerpo, a la de una petición nueva con la misma cookie hecha justo después, con `no-store`, sin `Content-Disposition`, sin llamar al generador, sin cambiar nada más y liberando su lugar (la
// tercera descarga entra al generador); (3) el alcance vigente se mira en el documento que recibe el generador: el archivo de E1 con la clase c1 dice «Solo las clases de Mario Castro» y trae las sesiones de las 18:00; si c1 pasa
// a E2 mientras espera, el archivo sale sin ninguna sesión («Sin datos en el periodo») y sin las horas de c1; (4) cada caso restaura lo que cambió.

const CONSULTA = 'desde=2026-10-01&hasta=2026-11-11';
const HORA_EN_MS = 3600 * 1000;

interface Contexto {
  e: EscenarioPagos;
  s: Sembrado034;
  cookies: ReturnType<typeof cookiesDePagos>;
  ctx: AppReportes;
}

interface Caso {
  nombre: string;
  quien: 'entrenador' | 'secretaria';
  reporte: 'asistencia-general' | 'mensualidades';
  cambiar: (c: Contexto) => Promise<void>;
  estado: number;
  codigo: string;
}

const exito = (respuesta: RespuestaReporte, contexto: string) => {
  expect(respuesta.status, `${contexto}: ${respuesta.texto.slice(0, 300)}`).toBeGreaterThanOrEqual(200);
  expect(respuesta.status, `${contexto}: ${respuesta.texto.slice(0, 300)}`).toBeLessThan(300);
};

const CASOS: Caso[] = [
  {
    nombre: 'desactivan a E1 (el administrador de A, por la API)',
    quien: 'entrenador',
    reporte: R4,
    cambiar: async ({ ctx, e, cookies }) => {
      exito(
        await ctx.http.enviar('POST', `/api/usuarios/${e.entrenadorA.id}/desactivar`, cookies.admin, {}),
        'desactivar a E1',
      );
    },
    estado: 401,
    codigo: 'NO_AUTENTICADO',
  },
  {
    nombre: 'E1 cierra su sesión con su cookie (DELETE /api/sesion, que sube version_token)',
    quien: 'entrenador',
    reporte: R4,
    cambiar: async ({ ctx, cookies }) => {
      exito(await ctx.http.enviar('DELETE', '/api/sesion', cookies.entrenador), 'DELETE /api/sesion');
    },
    estado: 401,
    codigo: 'NO_AUTENTICADO',
  },
  {
    nombre: 'adelantan RELOJ más allá del vencimiento del token de E1',
    quien: 'entrenador',
    reporte: R4,
    cambiar: ({ ctx }) => {
      // El token del personal dura 12 horas; a las 13 horas sigue siendo el mismo día de Lima (hoy 23:00).
      ctx.reloj.fijar(new Date(AHORA_034.getTime() + 13 * HORA_EN_MS));
      return Promise.resolve();
    },
    estado: 401,
    codigo: 'NO_AUTENTICADO',
  },
  {
    nombre: 'el Superadmin suspende la academia A (por la API)',
    quien: 'entrenador',
    reporte: R4,
    cambiar: async ({ ctx, e }) => {
      const cookieDelSuperadmin = cookieDeSesion(e.superadmin, AHORA_034);
      exito(
        await ctx.http.enviar('POST', `/api/plataforma/academias/${e.A.id}/suspender`, cookieDelSuperadmin, {
          motivo: 'Falta de pago',
        }),
        'suspender la academia A',
      );
    },
    estado: 403,
    codigo: 'ACADEMIA_SUSPENDIDA',
  },
  {
    nombre: 'ponen debe_cambiar_clave = true en E1 como dueño',
    quien: 'entrenador',
    reporte: R4,
    cambiar: async ({ e }) => {
      await actualizarUsuario(e.A.id, e.entrenadorA.id, { debe_cambiar_clave: true });
    },
    estado: 403,
    codigo: 'CAMBIO_DE_CLAVE_OBLIGATORIO',
  },
  {
    nombre: 'cambian el rol de E1 a ALUMNO como dueño (su celda pasa a PROPIO)',
    quien: 'entrenador',
    reporte: R4,
    cambiar: async ({ e }) => {
      await actualizarUsuario(e.A.id, e.entrenadorA.id, { rol: 'ALUMNO' });
    },
    estado: 403,
    codigo: 'SIN_PERMISO',
  },
  {
    nombre: 'la secretaria pasa a ENTRENADOR como dueño y pidió R7 (que exige TODO)',
    quien: 'secretaria',
    reporte: R7,
    cambiar: async ({ e }) => {
      await actualizarUsuario(e.A.id, e.secretariaA.id, { rol: 'ENTRENADOR' });
    },
    estado: 403,
    codigo: 'SIN_PERMISO',
  },
  {
    nombre: 'desactivan a la secretaria (el administrador de A, por la API) y pidió R7',
    quien: 'secretaria',
    reporte: R7,
    cambiar: async ({ ctx, e, cookies }) => {
      exito(
        await ctx.http.enviar('POST', `/api/usuarios/${e.secretariaA.id}/desactivar`, cookies.admin, {}),
        'desactivar a la secretaria',
      );
    },
    estado: 401,
    codigo: 'NO_AUTENTICADO',
  },
];

describe('la sesión se vuelve a comprobar cuando le toca el turno a la descarga de R4 y R7 (criterio 33)', () => {
  const generador = new GeneradorConSenal();
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;
  let c: Contexto;
  let lanzadas: Promise<unknown>[] = [];

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034, excel: generador, pdf: generador });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
    c = { e, s, cookies: cookiesDePagos(e, AHORA_034), ctx };
  });
  beforeEach(async () => {
    exigirRutasDe034a(ctx.app);
    await exigirGeneradoresInyectables();
    generador.restablecer();
    lanzadas = [];
    ctx.reloj.fijar(AHORA_034);
  });
  afterEach(async () => {
    // Pase lo que pase en la prueba, ninguna descarga queda colgada del generador ni ocupando un lugar de la cola del proceso.
    generador.liberar();
    await Promise.race([Promise.allSettled(lanzadas), pausa(15_000)]);
    ctx.reloj.fijar(AHORA_034);
    await fijarEstadoDeAcademia(e.A.id, 'ACTIVA');
    for (const usuario of [e.entrenadorA, e.secretariaA, e.adminA2, e.adminA]) {
      await actualizarUsuario(e.A.id, usuario.id, {
        rol: usuario.rol,
        estado: 'ACTIVO',
        debe_cambiar_clave: false,
        version_token: 0,
      });
    }
    await ejecutarComo(
      'propietario',
      'UPDATE clases SET entrenador_id = $3::uuid WHERE academia_id = $1::uuid AND id = $2::uuid',
      [e.A.id, s.A.clases['c1']!.id, e.entrenadorA.id],
      { academiaId: e.A.id },
    );
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const ruta = (formato: 'xlsx' | 'pdf', reporte: string = R4, consulta = CONSULTA) =>
    rutaDe034(reporte, formato, reporte === R7 ? 'mes=2026-11' : consulta);
  const lanzar = (rutaDeLaDescarga: string, cookie: string) => {
    const descarga = observar(ctx.http.get(rutaDeLaDescarga, cookie));
    lanzadas.push(descarga.resultado);
    return descarga;
  };
  const foto = async () => ({
    todo: await instantanea034(e),
    usuariosA: await instantaneaDeUsuarios(e.A.id),
    usuariosB: await instantaneaDeUsuarios(e.B.id),
  });

  /** La preparación de la 006b: dos descargas del administrador de B ocupan los dos lugares, la de quien se prueba espera, y detrás espera otra. */
  async function prepararEspera(rutaDeLaDescarga: string, cookie: string) {
    const delAdminB = [lanzar(ruta('xlsx'), c.cookies.adminB), lanzar(ruta('pdf'), c.cookies.adminB)];
    await conLimite(generador.esperarEnCurso(2), 'las dos descargas del administrador de B no llegaron al generador');
    const deQuienSePrueba = lanzar(rutaDeLaDescarga, cookie);
    await pausa(150);
    const otra = lanzar(ruta('xlsx'), cookieDeLargaDuracion(c.e.secretariaB, AHORA_034));
    await pausa(300);
    expect(deQuienSePrueba.terminada(), 'la descarga de quien se prueba espera su turno').toBe(false);
    expect(otra.terminada(), 'la otra descarga espera su turno').toBe(false);
    expect(generador.llamadas, 'solo las dos del administrador de B están en el generador').toHaveLength(2);
    return { delAdminB, deQuienSePrueba, otra };
  }

  describe.each(CASOS)('si, mientras espera, $nombre', (caso) => {
    it.each(['xlsx', 'pdf'] as const)(
      `responde ${caso.estado} ${caso.codigo} en el %s, igual que una petición nueva con la misma cookie, sin llamar al generador, sin cambiar nada más y liberando su lugar`,
      async (formato) => {
        const direccion = ruta(formato, caso.reporte);
        const { delAdminB, deQuienSePrueba, otra } = await prepararEspera(direccion, c.cookies[caso.quien]);

        await caso.cambiar(c);
        const despuesDelCambio = await foto();
        expect(generador.soltarUno(), 'se suelta la primera descarga del administrador de B').toBe(0);
        const respondio = await esperarHasta(deQuienSePrueba.resultado, 3000);

        expect(
          respondio,
          `la descarga no respondió al llegarle el turno: la sesión no se volvió a comprobar y la descarga siguió hasta el generador (llamadas al generador: ${generador.llamadas.length})`,
        ).toBeDefined();
        const respuesta = respondio as RespuestaReporte;
        expect(
          await esperarCondicion(() => generador.llamadas.length >= 3, 3000),
          `su lugar debe quedar libre: la otra descarga que esperaba no entró al generador (llamadas: ${generador.llamadas.length})`,
        ).toBe(true);
        expect(respuesta.status, `la descarga respondió ${respuesta.status}: ${respuesta.texto.slice(0, 200)}`).toBe(
          caso.estado,
        );
        expect(codigoDe(respuesta)).toBe(caso.codigo);
        expect(respuesta.cacheControl).toBe('no-store');
        expect(respuesta.headers.get('content-disposition')).toBeNull();
        expect(respuesta.headers.get('content-type') ?? '').toContain('application/json');
        expect(
          generador.llamadas,
          'el generador no recibió la llamada de quien se probó: solo las dos del administrador de B y la de la otra',
        ).toHaveLength(3);

        expect(await generador.soltarHastaQueTerminen([...delAdminB, otra].map((d) => d.resultado))).toBe(true);
        expect((await otra.resultado).status, 'la otra descarga responde 200').toBe(200);
        generador.liberar();
        const nueva = await ctx.http.get(
          direccion,
          caso.quien === 'entrenador' ? c.cookies.entrenador : c.cookies.secretaria,
        );
        expect(respuesta.status, 'el mismo estado que una petición nueva').toBe(nueva.status);
        expect(respuesta.body, 'el mismo cuerpo JSON entero que una petición nueva').toEqual(nueva.body);
        expect(respuesta.cacheControl).toBe(nueva.cacheControl);
        expect(await foto(), 'fuera del cambio de la prueba, no cambia ninguna fila ni la auditoría').toEqual(
          despuesDelCambio,
        );
        expect(await conexionesInactivasEnTransaccion()).toEqual([]);
      },
    );
  });

  it('control: sin cambios, la descarga de E1 que esperaba responde 200 y llama una vez al generador con su documento: «Solo las clases de Mario Castro» y las sesiones de sus clases, sin las de c3', async () => {
    const { delAdminB, deQuienSePrueba } = await prepararEspera(ruta('xlsx'), c.cookies.entrenador);
    const antes = await foto();

    const terminaron = await generador.soltarHastaQueTerminen([...delAdminB, deQuienSePrueba].map((d) => d.resultado));

    expect(terminaron).toBe(true);
    const respuesta = await deQuienSePrueba.resultado;
    expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
    expect(generador.llamadas).toHaveLength(4);
    const documento = JSON.stringify(generador.llamadas[2]?.datos);
    expect(documento).toContain('Solo las clases de Mario Castro');
    expect(documento, 'las sesiones de las 18:00 de c1 y c2').toContain('18:00');
    expect(documento, 'nada de c3').not.toContain('Teodoro');
    expect(await foto()).toEqual(antes);
    expect(await conexionesInactivasEnTransaccion()).toEqual([]);
  });

  it('criterio 33: si la clase pedida deja de ser de E1 mientras espera (c1 pasa a E2), el archivo sale con el alcance vigente: sin sesiones («Sin datos en el periodo») y sin las horas de c1', async () => {
    const consulta = `${CONSULTA}&claseId=${s.A.clases['c1']!.id}`;
    const { delAdminB, deQuienSePrueba } = await prepararEspera(ruta('xlsx', R4, consulta), c.cookies.entrenador);
    await ejecutarComo(
      'propietario',
      'UPDATE clases SET entrenador_id = $3::uuid WHERE academia_id = $1::uuid AND id = $2::uuid',
      [e.A.id, s.A.clases['c1']!.id, s.entrenador2.id],
      { academiaId: e.A.id },
    );

    expect(generador.soltarUno()).toBe(0);
    expect(
      await esperarCondicion(() => generador.llamadas.length >= 3, 3000),
      'la descarga no llegó al generador al tocarle el turno',
    ).toBe(true);
    expect(await generador.soltarHastaQueTerminen([...delAdminB, deQuienSePrueba].map((d) => d.resultado))).toBe(true);

    const respuesta = await deQuienSePrueba.resultado;
    expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
    const documento = JSON.stringify(generador.llamadas[2]?.datos);
    expect(documento, 'sigue siendo el archivo de E1').toContain('Solo las clases de Mario Castro');
    expect(documento, 'sin las sesiones de c1 (las de las 18:00)').not.toContain('18:00');
    expect(documento).toContain('Sin datos en el periodo');
  });

  it('criterio 33 (control de la clase pedida): si la clase pedida sigue siendo de E1, el archivo trae sus sesiones', async () => {
    const consulta = `${CONSULTA}&claseId=${s.A.clases['c1']!.id}`;
    const { delAdminB, deQuienSePrueba } = await prepararEspera(ruta('xlsx', R4, consulta), c.cookies.entrenador);

    expect(await generador.soltarHastaQueTerminen([...delAdminB, deQuienSePrueba].map((d) => d.resultado))).toBe(true);

    expect((await deQuienSePrueba.resultado).status).toBe(200);
    const documento = JSON.stringify(generador.llamadas[2]?.datos);
    expect(documento).toContain('18:00');
    expect(documento).not.toContain('Sin datos en el periodo');
  });

  it('criterio 33: un administrador que pasa a entrenador mientras espera recibe el archivo con el alcance vigente (SUS_CLASES): sin las sesiones de la academia y con el aviso de a quién pertenecen', async () => {
    const { delAdminB, deQuienSePrueba } = await prepararEspera(ruta('xlsx'), c.cookies.admin2);
    await actualizarUsuario(e.A.id, e.adminA2.id, { rol: 'ENTRENADOR' });

    expect(generador.soltarUno()).toBe(0);
    // Con permiso todavía, la descarga pasa la nueva comprobación al llegarle el turno y entra al generador (llamada 2, detrás de las dos del administrador de B).
    expect(
      await esperarCondicion(() => generador.llamadas.length >= 3, 3000),
      'la descarga no llegó al generador al tocarle el turno',
    ).toBe(true);
    expect(await generador.soltarHastaQueTerminen([...delAdminB, deQuienSePrueba].map((d) => d.resultado))).toBe(true);
    const respuesta = await deQuienSePrueba.resultado;
    expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
    const documento = JSON.stringify(generador.llamadas[2]?.datos);
    expect(documento, 'el documento de quien pasó a SUS_CLASES no lleva las sesiones de la academia').not.toContain(
      '18:00',
    );
    expect(documento, 'ni las de las 19:00').not.toContain('19:00');
    expect(documento, 'dice de quién son las clases').toContain('Solo las clases de Pedro Ibarra');
  });

  it('criterio 33 (control): un administrador que no cambia recibe el archivo con todo (TODO): las sesiones de la academia, sin «Solo las clases de»', async () => {
    const { delAdminB, deQuienSePrueba } = await prepararEspera(ruta('xlsx'), c.cookies.admin2);

    expect(await generador.soltarHastaQueTerminen([...delAdminB, deQuienSePrueba].map((d) => d.resultado))).toBe(true);

    expect((await deQuienSePrueba.resultado).status).toBe(200);
    const documento = JSON.stringify(generador.llamadas[2]?.datos);
    expect(documento).toContain('18:00');
    expect(documento).toContain('19:00');
    expect(documento).not.toContain('Solo las clases de');
  });

  it('criterio 33: la cookie del alumno no se usa para nada: un alumno que pide R4 no entra a la cola (403 enseguida) aunque haya descargas esperando', async () => {
    const { delAdminB, deQuienSePrueba } = await prepararEspera(ruta('xlsx'), c.cookies.entrenador);

    const respuesta = await ctx.http.get(ruta('xlsx'), cookieDeUsuario(e.alumnoA, AHORA_034));

    expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'SIN_PERMISO']);
    expect(await generador.soltarHastaQueTerminen([...delAdminB, deQuienSePrueba].map((d) => d.resultado))).toBe(true);
  });
});
