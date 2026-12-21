// spec: 033-reportes-dinero (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  codigoDe,
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearEscenarioDeCaja,
  type EscenarioCaja,
} from '../../utilidades/caja';
import { conexionesInactivasEnTransaccion } from '../../utilidades/caja-historial';
import { cookieDeLargaDuracion, fotoDeEscrituras } from '../../utilidades/caja-pdf-academias';
import { esperarHasta, pausa } from '../../utilidades/caja-pdf-concurrencia';
import { esperarCondicion, GeneradorConSenal } from '../../utilidades/caja-pdf-senal';
import { conLimite, observar } from '../../utilidades/planes-clases';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, AHORA_PRUEBAS } from '../../utilidades/usuarios';
import {
  type AppReportes,
  AHORA_033,
  crearAppReportes,
  exigirGeneradoresInyectables,
  exigirRutasDeReportes,
  ingreso,
  type RespuestaReporte,
  rutaDe,
  sembrarCajasDe,
} from '../../utilidades/reportes';

// Criterio 38 (crítico, 006b criterio 53; DT-7): la sesión se vuelve a comprobar con el turno. Cuando a una descarga le toca el turno, la sesión se comprueba otra vez (token, usuario activo, versión del token, academia activa, cambio
// obligatorio, permiso y alcance) antes de leer: si mientras esperaba la persona fue desactivada, pasó de administrador a secretaria o su academia se suspendió, responde el mismo error que una petición nueva (401 o 403) o, si sigue con permiso pero
// con otro alcance, el archivo sale con el alcance vigente.
// Lecturas elegidas: (1) la preparación es la de la 006b: dos descargas del administrador de B ocupan los dos lugares; la de quien se prueba espera; y detrás espera otra (con una sesión de larga duración para que valga si la prueba adelanta
// `RELOJ`); (2) en cada caso la respuesta debe ser igual, en estado y cuerpo, a la de una petición nueva con la misma cookie hecha justo después, con `no-store`, sin `Content-Disposition`, sin llamar al generador, sin cambiar nada más y liberando
// su lugar (la tercera descarga entra al generador); (3) el alcance vigente se mira en el documento que recibe el generador: dos cajas de S y de AD con montos que no se parecen a nada más (777.77 y 888.88) están en el archivo de quien todavía
// tiene `TODO` y no están en el de quien pasó a `SU_CAJA` sin cajas propias; (4) las pruebas de R8, R9 y R14 (el cambio de alcance que les quita el permiso) son de la 033b.

const AHORA_DE_NOVIEMBRE = AHORA_PRUEBAS.getTime();
const HORA_EN_MS = 3600 * 1000;
const CONSULTA = 'desde=2026-11-10&hasta=2026-11-10';

interface Contexto {
  e: EscenarioCaja;
  cookies: ReturnType<typeof cookiesDeCaja>;
  ctx: AppReportes;
}

interface Caso {
  nombre: string;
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
    nombre: 'desactivan a la secretaria (el administrador de A, por la API)',
    cambiar: async ({ ctx, e, cookies }) => {
      exito(
        await ctx.http.enviar('POST', `/api/usuarios/${e.secretariaA.id}/desactivar`, cookies.admin, {}),
        'desactivar a la secretaria',
      );
    },
    estado: 401,
    codigo: 'NO_AUTENTICADO',
  },
  {
    nombre: 'la secretaria cierra su sesión con su cookie (DELETE /api/sesion, que sube version_token)',
    cambiar: async ({ ctx, cookies }) => {
      exito(await ctx.http.enviar('DELETE', '/api/sesion', cookies.secretaria), 'DELETE /api/sesion');
    },
    estado: 401,
    codigo: 'NO_AUTENTICADO',
  },
  {
    nombre: 'suben version_token de la secretaria como dueño de las tablas',
    cambiar: async ({ e }) => {
      await actualizarUsuario(e.A.id, e.secretariaA.id, { version_token: 1 });
    },
    estado: 401,
    codigo: 'NO_AUTENTICADO',
  },
  {
    nombre: 'adelantan RELOJ más allá del vencimiento del token de la secretaria',
    cambiar: ({ ctx }) => {
      // El token del personal dura 12 horas; a las 13 horas sigue siendo el mismo día de Lima (hoy 23:00).
      ctx.reloj.fijar(new Date(AHORA_DE_NOVIEMBRE + 13 * HORA_EN_MS));
      return Promise.resolve();
    },
    estado: 401,
    codigo: 'NO_AUTENTICADO',
  },
  {
    nombre: 'el Superadmin suspende la academia A (por la API)',
    cambiar: async ({ ctx, e }) => {
      const cookieDelSuperadmin = cookieDeSesion(e.superadmin, AHORA_PRUEBAS);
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
    nombre: 'ponen debe_cambiar_clave = true en la secretaria como dueño',
    cambiar: async ({ e }) => {
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });
    },
    estado: 403,
    codigo: 'CAMBIO_DE_CLAVE_OBLIGATORIO',
  },
  {
    nombre: 'cambian el rol de la secretaria a ENTRENADOR como dueño',
    cambiar: async ({ e }) => {
      await actualizarUsuario(e.A.id, e.secretariaA.id, { rol: 'ENTRENADOR' });
    },
    estado: 403,
    codigo: 'SIN_PERMISO',
  },
];

describe('la sesión se vuelve a comprobar cuando le toca el turno a la descarga (criterio 38)', () => {
  const generador = new GeneradorConSenal();
  let ctx: AppReportes;
  let c: Contexto;
  let lanzadas: Promise<unknown>[] = [];

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033, excel: generador, pdf: generador });
  });
  beforeEach(async () => {
    exigirRutasDeReportes(ctx.app);
    await exigirGeneradoresInyectables();
    generador.restablecer();
    lanzadas = [];
    ctx.reloj.fijar(AHORA_033);
    const e = await crearEscenarioDeCaja();
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Cajera', 'Del cobro');
    await sembrarCajasDe(e.A.id, alumno, [
      {
        clave: 'S',
        persona: e.secretariaA.id,
        fecha: '2026-11-10',
        abiertaA: '08:00',
        ingresos: [ingreso('777.77', 'EFECTIVO', 'MENSUALIDAD')],
        cierre: { por: e.secretariaA.id },
      },
      {
        clave: 'AD',
        persona: e.adminA.id,
        fecha: '2026-11-10',
        abiertaA: '09:00',
        ingresos: [ingreso('888.88', 'YAPE', 'MENSUALIDAD')],
        cierre: { por: e.adminA.id },
      },
    ]);
    c = { e, cookies: cookiesDeCaja(e), ctx };
  });
  afterEach(async () => {
    // Pase lo que pase en la prueba, ninguna descarga queda colgada del generador ni ocupando un lugar de la cola del proceso.
    generador.liberar();
    await Promise.race([Promise.allSettled(lanzadas), pausa(15_000)]);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const ruta = (formato: 'xlsx' | 'pdf', reporte = 'ingresos-diarios') => rutaDe(reporte, formato, CONSULTA);
  const lanzar = (rutaDeLaDescarga: string, cookie: string) => {
    const descarga = observar(ctx.http.get(rutaDeLaDescarga, cookie));
    lanzadas.push(descarga.resultado);
    return descarga;
  };

  /** La preparación de la 006b: dos descargas del administrador de B ocupan los dos lugares, la de quien se prueba espera, y detrás espera otra. */
  async function prepararEspera(rutaDeLaDescarga: string, cookie: string) {
    const delAdminB = [lanzar(ruta('xlsx'), c.cookies.adminB), lanzar(ruta('pdf'), c.cookies.adminB)];
    await conLimite(generador.esperarEnCurso(2), 'las dos descargas del administrador de B no llegaron al generador');
    const deQuienSePrueba = lanzar(rutaDeLaDescarga, cookie);
    await pausa(150);
    const otra = lanzar(ruta('xlsx'), cookieDeLargaDuracion(c.e.secretariaB));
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
        const direccion = ruta(formato);
        const { delAdminB, deQuienSePrueba, otra } = await prepararEspera(direccion, c.cookies.secretaria);

        await caso.cambiar(c);
        const despuesDelCambio = await fotoDeEscrituras([c.e.A.id, c.e.B.id], { incluirUsuarios: true });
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
          'el generador no recibió la llamada de la secretaria: solo las dos del administrador de B y la de la otra',
        ).toHaveLength(3);

        expect(await generador.soltarHastaQueTerminen([...delAdminB, otra].map((d) => d.resultado))).toBe(true);
        expect((await otra.resultado).status, 'la otra descarga responde 200').toBe(200);
        generador.liberar();
        const nueva = await ctx.http.get(direccion, c.cookies.secretaria);
        expect(respuesta.status, 'el mismo estado que una petición nueva').toBe(nueva.status);
        expect(respuesta.body, 'el mismo cuerpo JSON entero que una petición nueva').toEqual(nueva.body);
        expect(respuesta.cacheControl).toBe(nueva.cacheControl);
        expect(
          await fotoDeEscrituras([c.e.A.id, c.e.B.id], { incluirUsuarios: true }),
          'fuera del cambio de la prueba, no cambia ninguna fila ni la auditoría',
        ).toEqual(despuesDelCambio);
        expect(await conexionesInactivasEnTransaccion()).toEqual([]);
      },
    );
  });

  it('control: sin cambios, la descarga que esperaba responde 200 y llama una vez al generador con el documento de la secretaria', async () => {
    const { delAdminB, deQuienSePrueba } = await prepararEspera(ruta('xlsx'), c.cookies.secretaria);
    const antes = await fotoDeEscrituras([c.e.A.id, c.e.B.id], { incluirUsuarios: true });

    const terminaron = await generador.soltarHastaQueTerminen([...delAdminB, deQuienSePrueba].map((d) => d.resultado));

    expect(terminaron).toBe(true);
    const respuesta = await deQuienSePrueba.resultado;
    expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
    expect(generador.llamadas).toHaveLength(4);
    const documento = JSON.stringify(generador.llamadas[2]?.datos);
    expect(documento, 'la secretaria ve su caja').toContain('777.77');
    expect(documento, 'la secretaria no ve la caja del administrador').not.toContain('888.88');
    expect(await fotoDeEscrituras([c.e.A.id, c.e.B.id], { incluirUsuarios: true })).toEqual(antes);
    expect(await conexionesInactivasEnTransaccion()).toEqual([]);
  });

  it('criterio 38 c: un administrador que pasa a secretaria mientras espera recibe el archivo con el alcance vigente (SU_CAJA): sin las cajas de otras personas y con el aviso de a quién pertenecen', async () => {
    const { delAdminB, deQuienSePrueba } = await prepararEspera(ruta('xlsx'), c.cookies.admin2);
    await actualizarUsuario(c.e.A.id, c.e.adminA2.id, { rol: 'SECRETARIA' });

    expect(generador.soltarUno()).toBe(0);
    // Con permiso todavía, la descarga pasa la nueva comprobación al llegarle el turno y entra al generador (llamada 2, detrás de las dos del administrador de B); el generador falso la retiene hasta que se suelte.
    expect(
      await esperarCondicion(() => generador.llamadas.length >= 3, 3000),
      'la descarga no llegó al generador al tocarle el turno',
    ).toBe(true);
    expect(await generador.soltarHastaQueTerminen([...delAdminB, deQuienSePrueba].map((d) => d.resultado))).toBe(true);
    const respuesta = await deQuienSePrueba.resultado;
    expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
    const documento = JSON.stringify(generador.llamadas[2]?.datos);
    expect(documento, 'el documento de quien pasó a SU_CAJA no lleva la caja de la secretaria').not.toContain('777.77');
    expect(documento, 'ni la del administrador').not.toContain('888.88');
    expect(documento, 'dice de quién son las cajas').toContain('Solo las cajas de Pedro Ibarra');
  });

  it('criterio 38 c (control): un administrador que no cambia recibe el archivo con todo (TODO): las dos cajas', async () => {
    const { delAdminB, deQuienSePrueba } = await prepararEspera(ruta('xlsx'), c.cookies.admin2);

    expect(await generador.soltarHastaQueTerminen([...delAdminB, deQuienSePrueba].map((d) => d.resultado))).toBe(true);

    expect((await deQuienSePrueba.resultado).status).toBe(200);
    const documento = JSON.stringify(generador.llamadas[2]?.datos);
    expect(documento).toContain('777.77');
    expect(documento).toContain('888.88');
    expect(documento).not.toContain('Solo las cajas de');
  });
});
