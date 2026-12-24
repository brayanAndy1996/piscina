// spec: 034-reportes-asistencia (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 37; D-43 punto 9, aprobada por Bryan el 22/12/2026): R11 es por día y hora: el porcentaje del conjunto de A es 42 de 510 lugares (8.2).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conexionesInactivasEnTransaccion } from '../../utilidades/caja-historial';
import { cookieDeLargaDuracion } from '../../utilidades/caja-pdf-academias';
import { esperarHasta, pausa } from '../../utilidades/caja-pdf-concurrencia';
import { esperarCondicion, GeneradorConSenal } from '../../utilidades/caja-pdf-senal';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { conLimite, observar } from '../../utilidades/planes-clases';
import {
  type AppReportes,
  codigoDe,
  crearAppReportes,
  exigirGeneradoresInyectables,
  type RespuestaReporte,
} from '../../utilidades/reportes';
import { AHORA_034 } from '../../utilidades/reportes-034';
import {
  consultaDe034b,
  exigirRutasDe034b,
  R10,
  R11,
  R13,
  R15,
  type ReporteDe034b,
  rutaDe034b,
  sembrar034b,
  type Sembrado034b,
} from '../../utilidades/reportes-034b';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { cookieDeSesion } from '../../utilidades/superadmins';
import {
  actualizarUsuario,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  fijarEstadoDeAcademia,
  instantaneaDeUsuarios,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

// Criterio 33 (crítico, 006b criterio 53, 033 criterio 38): la base de la 033, con este permiso. Cuando a una descarga le toca el turno, la sesión se vuelve a comprobar con `VER_REPORTES_ASISTENCIA`, el alcance y el permiso del dato:
// si mientras esperaba la persona fue desactivada, pasó de administrador a secretaria (en R10, R11, R13 o R15), su academia se suspendió, le impusieron el cambio de contraseña o su sesión venció, responde el error de una petición nueva
// o el archivo sale con el alcance vigente.
// Lecturas elegidas: (1) la preparación es la de la 033 y la 034a: dos descargas del administrador de B ocupan los dos lugares; la de quien se prueba espera; y detrás espera otra (de otro administrador de B, con una sesión de larga
// duración: la secretaria de B de la 034a ya no puede pedir estos reportes); (2) en cada caso de error la respuesta debe ser igual, en estado y cuerpo, a la de una petición nueva con la misma cookie hecha justo después, con `no-store`,
// sin `Content-Disposition`, sin llamar al generador, sin cambiar nada más y liberando su lugar (la tercera descarga entra al generador); (3) quien se prueba es el segundo administrador de A (`adminA2`): su rol cambia en la base y
// se restaura siempre; (4) el control con el administrador sin cambios dice que el generador recibe el documento de A con sus cifras (las de R10 y R11).

const HORA_EN_MS = 3600 * 1000;

interface Contexto {
  e: EscenarioPagos;
  s: Sembrado034b;
  cookies: ReturnType<typeof cookiesDePagos>;
  ctx: AppReportes;
}

interface Caso {
  nombre: string;
  reporte: ReporteDe034b;
  cambiar: (c: Contexto) => Promise<void>;
  estado: number;
  codigo: string;
}

const exito = (respuesta: RespuestaReporte, contexto: string) => {
  expect(respuesta.status, `${contexto}: ${respuesta.texto.slice(0, 300)}`).toBeGreaterThanOrEqual(200);
  expect(respuesta.status, `${contexto}: ${respuesta.texto.slice(0, 300)}`).toBeLessThan(300);
};

const aSecretaria = (reporte: ReporteDe034b): Caso => ({
  nombre: `el segundo administrador de A pasa a SECRETARIA (como dueño) y pidió ${reporte}`,
  reporte,
  cambiar: async ({ e }) => {
    await actualizarUsuario(e.A.id, e.adminA2.id, { rol: 'SECRETARIA' });
  },
  estado: 403,
  codigo: 'SIN_PERMISO',
});

const CASOS: Caso[] = [
  aSecretaria(R10),
  aSecretaria(R11),
  aSecretaria(R13),
  aSecretaria(R15),
  {
    nombre: 'el segundo administrador de A pasa a ENTRENADOR (como dueño) y pidió R15 (aquí el alcance solo vale TODO)',
    reporte: R15,
    cambiar: async ({ e }) => {
      await actualizarUsuario(e.A.id, e.adminA2.id, { rol: 'ENTRENADOR' });
    },
    estado: 403,
    codigo: 'SIN_PERMISO',
  },
  {
    nombre: 'desactivan al segundo administrador de A (el administrador de A, por la API) y pidió R13',
    reporte: R13,
    cambiar: async ({ ctx, e, cookies }) => {
      exito(
        await ctx.http.enviar('POST', `/api/usuarios/${e.adminA2.id}/desactivar`, cookies.admin, {}),
        'desactivar al segundo administrador',
      );
    },
    estado: 401,
    codigo: 'NO_AUTENTICADO',
  },
  {
    nombre: 'adelantan RELOJ más allá del vencimiento del token del segundo administrador y pidió R10',
    reporte: R10,
    cambiar: ({ ctx }) => {
      // El token del personal dura 12 horas; a las 13 horas sigue siendo el mismo día de Lima (hoy 23:00).
      ctx.reloj.fijar(new Date(AHORA_034.getTime() + 13 * HORA_EN_MS));
      return Promise.resolve();
    },
    estado: 401,
    codigo: 'NO_AUTENTICADO',
  },
  {
    nombre: 'el Superadmin suspende la academia A (por la API) y pidió R11',
    reporte: R11,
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
    nombre: 'ponen debe_cambiar_clave = true en el segundo administrador de A (como dueño) y pidió R15',
    reporte: R15,
    cambiar: async ({ e }) => {
      await actualizarUsuario(e.A.id, e.adminA2.id, { debe_cambiar_clave: true });
    },
    estado: 403,
    codigo: 'CAMBIO_DE_CLAVE_OBLIGATORIO',
  },
];

describe('la sesión se vuelve a comprobar cuando le toca el turno a la descarga de R10, R11, R13 y R15 (criterio 33)', () => {
  const generador = new GeneradorConSenal();
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034b;
  let c: Contexto;
  let adminDeLaOtraFila: UsuarioDePrueba;
  let lanzadas: Promise<unknown>[] = [];

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034, excel: generador, pdf: generador });
    e = await crearEscenarioDePagos();
    s = await sembrar034b(e);
    adminDeLaOtraFila = await crearUsuarioDePrueba({ academiaId: e.B.id, rol: 'ADMIN' });
    c = { e, s, cookies: cookiesDePagos(e, AHORA_034), ctx };
  });
  beforeEach(async () => {
    exigirRutasDe034b(ctx.app);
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
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const ruta = (formato: 'xlsx' | 'pdf', reporte: ReporteDe034b = R10) =>
    rutaDe034b(reporte, formato, consultaDe034b(reporte));
  const lanzar = (rutaDeLaDescarga: string, cookie: string) => {
    const descarga = observar(ctx.http.get(rutaDeLaDescarga, cookie));
    lanzadas.push(descarga.resultado);
    return descarga;
  };
  const foto = async () => ({
    todo: await instantaneaDeTodasLasTablas([e.A, e.B]),
    usuariosA: await instantaneaDeUsuarios(e.A.id),
    usuariosB: await instantaneaDeUsuarios(e.B.id),
  });

  /** La preparación de la 006b: dos descargas del administrador de B ocupan los dos lugares, la de quien se prueba espera, y detrás espera otra. */
  async function prepararEspera(rutaDeLaDescarga: string, cookie: string) {
    const delAdminB = [lanzar(ruta('xlsx'), c.cookies.adminB), lanzar(ruta('pdf'), c.cookies.adminB)];
    await conLimite(generador.esperarEnCurso(2), 'las dos descargas del administrador de B no llegaron al generador');
    const deQuienSePrueba = lanzar(rutaDeLaDescarga, cookie);
    await pausa(150);
    const otra = lanzar(ruta('xlsx'), cookieDeLargaDuracion(adminDeLaOtraFila, AHORA_034));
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
        const { delAdminB, deQuienSePrueba, otra } = await prepararEspera(direccion, c.cookies.admin2);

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
        const nueva = await ctx.http.get(direccion, c.cookies.admin2);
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

  it('control: sin cambios, la descarga de R10 del segundo administrador que esperaba responde 200 y llama una vez al generador con su documento: las clases particulares de A, sin nada de B', async () => {
    const { delAdminB, deQuienSePrueba } = await prepararEspera(ruta('xlsx', R10), c.cookies.admin2);
    const antes = await foto();

    const terminaron = await generador.soltarHastaQueTerminen([...delAdminB, deQuienSePrueba].map((d) => d.resultado));

    expect(terminaron).toBe(true);
    const respuesta = await deQuienSePrueba.resultado;
    expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
    expect(generador.llamadas).toHaveLength(4);
    const documento = JSON.stringify(generador.llamadas[2]?.datos);
    for (const clase of s.A.particulares)
      expect(documento, `la clase de ${clase.alumno.apellidos}`).toContain(clase.alumno.apellidos);
    for (const clase of s.B.particulares)
      expect(documento, `nada de B (${clase.alumno.apellidos})`).not.toContain(clase.alumno.apellidos);
    expect(documento).not.toContain('Solo las clases de');
    expect(await foto()).toEqual(antes);
    expect(await conexionesInactivasEnTransaccion()).toEqual([]);
  });

  it('control: sin cambios, la descarga de R11 que esperaba lleva al generador las cifras de la grilla de A (8.2 % del conjunto: 42 de 510 lugares) y la de R13, las excepciones de A y no las de B', async () => {
    const r11 = await prepararEspera(ruta('xlsx', R11), c.cookies.admin2);
    expect(
      await generador.soltarHastaQueTerminen([...r11.delAdminB, r11.deQuienSePrueba].map((d) => d.resultado)),
    ).toBe(true);
    const documentoR11 = JSON.stringify(generador.llamadas[2]?.datos);
    expect(documentoR11).toContain('8.2');
    generador.restablecer();
    lanzadas = [];

    const r13 = await prepararEspera(ruta('xlsx', R13), c.cookies.admin2);
    expect(
      await generador.soltarHastaQueTerminen([...r13.delAdminB, r13.deQuienSePrueba].map((d) => d.resultado)),
    ).toBe(true);
    const documentoR13 = JSON.stringify(generador.llamadas[2]?.datos);
    for (const excepcion of s.A.excepciones)
      expect(documentoR13, `la excepción de ${excepcion.alumno.apellidos}`).toContain(excepcion.alumno.apellidos);
    for (const excepcion of s.B.excepciones)
      expect(documentoR13, `nada de B (${excepcion.alumno.apellidos})`).not.toContain(excepcion.alumno.apellidos);
  });

  it('criterio 33: la secretaria que pide R10, R11, R13 o R15 no entra a la cola (403 enseguida, sin llamar al generador) aunque haya descargas esperando', async () => {
    const { delAdminB, deQuienSePrueba } = await prepararEspera(ruta('xlsx', R10), c.cookies.admin2);

    for (const reporte of [R10, R11, R13, R15] as const) {
      const respuesta = await ctx.http.get(ruta('xlsx', reporte), c.cookies.secretaria);
      expect([respuesta.status, codigoDe(respuesta)], reporte).toEqual([403, 'SIN_PERMISO']);
    }
    expect(generador.llamadas, 'ninguna entró al generador').toHaveLength(2);
    expect(await generador.soltarHastaQueTerminen([...delAdminB, deQuienSePrueba].map((d) => d.resultado))).toBe(true);
    expect((await deQuienSePrueba.resultado).status).toBe(200);
  });

  it('criterio 33: la cookie del entrenador y la del alumno no se usan para nada: pedir R10 no los mete a la cola (403 enseguida)', async () => {
    const { delAdminB, deQuienSePrueba } = await prepararEspera(ruta('xlsx', R10), c.cookies.admin2);

    for (const cookie of [c.cookies.entrenador, cookieDeUsuario(e.alumnoA, AHORA_034)]) {
      const respuesta = await ctx.http.get(ruta('xlsx', R10), cookie);
      expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'SIN_PERMISO']);
    }
    expect(await generador.soltarHastaQueTerminen([...delAdminB, deQuienSePrueba].map((d) => d.resultado))).toBe(true);
  });
});
