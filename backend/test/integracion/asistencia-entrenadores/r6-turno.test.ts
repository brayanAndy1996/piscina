// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cookieDeLargaDuracion } from '../../utilidades/caja-pdf-academias';
import { esperarHasta, pausa } from '../../utilidades/caja-pdf-concurrencia';
import { esperarCondicion, GeneradorConSenal } from '../../utilidades/caja-pdf-senal';
import { conLimite, observar } from '../../utilidades/planes-clases';
import {
  type AppReportes,
  codigoDe,
  crearAppReportes,
  exigirGeneradoresInyectables,
  type RespuestaReporte,
} from '../../utilidades/reportes';
import { actualizarUsuario, type UsuarioDePrueba } from '../../utilidades/usuarios';
import { crearUsuario, en, enLima, type Escenario035, LUNES, prepararEscenario } from './utilidades';
import { exigirRutas035b, RUTA_R6_PDF, RUTA_R6_XLSX, sembrarDictada } from './utilidades-consultar';

// Criterio 23 (crítico, 006b criterio 53, 034 criterio 33): la descarga de R6 vuelve a mirar la sesión cuando le toca el turno. Dos descargas del administrador de B ocupan los dos lugares del proceso; la de quien se prueba
// espera; mientras espera cambia su situación y, al llegarle el turno, responde el error de una petición nueva, sin llamar al generador.

const AHORA = enLima('2027-03-18', '10:00');

interface Caso {
  nombre: string;
  cambiar: (esc: Escenario035) => Promise<void>;
  estado: number;
  codigo: string | null;
}

const CASOS: Caso[] = [
  {
    nombre: 'la secretaria de A pasa a ENTRENADOR',
    cambiar: (esc) => actualizarUsuario(esc.A.id, esc.secretaria.id, { rol: 'ENTRENADOR' }),
    estado: 403,
    codigo: 'SIN_PERMISO',
  },
  {
    nombre: 'desactivan a la secretaria de A',
    cambiar: (esc) => actualizarUsuario(esc.A.id, esc.secretaria.id, { estado: 'INACTIVO', version_token: 1 }),
    estado: 401,
    codigo: 'NO_AUTENTICADO',
  },
  {
    nombre: 'a la secretaria de A le imponen el cambio de clave',
    cambiar: (esc) => actualizarUsuario(esc.A.id, esc.secretaria.id, { debe_cambiar_clave: true }),
    estado: 403,
    codigo: 'CAMBIO_DE_CLAVE_OBLIGATORIO',
  },
  // Control: sin cambios, la descarga sale.
  { nombre: 'no cambia nada', cambiar: () => Promise.resolve(), estado: 200, codigo: null },
];

describe('la sesión se vuelve a comprobar cuando le toca el turno a la descarga de R6 (criterio 23)', () => {
  const generador = new GeneradorConSenal();
  let ctx: AppReportes;
  let esc: Escenario035;
  let otroAdminDeB: UsuarioDePrueba;
  let lanzadas: Promise<unknown>[] = [];

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA, excel: generador, pdf: generador });
  });
  beforeEach(async () => {
    exigirRutas035b(ctx.app);
    await exigirGeneradoresInyectables();
    esc = await prepararEscenario(ctx);
    otroAdminDeB = await crearUsuario(esc.B.id, 'ADMIN', 'Carla', 'Paz');
    await sembrarDictada(esc, esc.c1, LUNES);
    generador.restablecer();
    lanzadas = [];
    ctx.reloj.fijar(AHORA);
  });
  afterEach(async () => {
    generador.liberar();
    await Promise.race([Promise.allSettled(lanzadas), pausa(15_000)]);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const lanzar = (ruta: string, cookie: string) => {
    const descarga = observar(ctx.http.get(ruta, cookie));
    lanzadas.push(descarga.resultado);
    return descarga;
  };

  describe.each(CASOS)('si, mientras espera, $nombre', (caso) => {
    it.each([
      ['xlsx', RUTA_R6_XLSX],
      ['pdf', RUTA_R6_PDF],
    ] as const)(`el %s responde ${caso.estado} ${caso.codigo ?? ''}`, async (_formato, ruta) => {
      const cookies = en(ctx, esc, AHORA);
      const delAdminB = [lanzar(RUTA_R6_XLSX, cookies.adminB), lanzar(RUTA_R6_PDF, cookies.adminB)];
      await conLimite(generador.esperarEnCurso(2), 'las dos descargas del administrador de B no llegaron al generador');
      const deQuienSePrueba = lanzar(ruta, cookies.secretaria);
      await pausa(150);
      const otra = lanzar(RUTA_R6_XLSX, cookieDeLargaDuracion(otroAdminDeB, AHORA));
      await pausa(300);
      expect(deQuienSePrueba.terminada(), 'la descarga de quien se prueba espera su turno').toBe(false);

      await caso.cambiar(esc);
      expect(generador.soltarUno()).toBe(0);

      if (caso.codigo === null) {
        expect(await esperarCondicion(() => generador.llamadas.length >= 3, 3000)).toBe(true);
        generador.liberar();
        expect((await deQuienSePrueba.resultado).status).toBe(200);
      } else {
        const respondio = await esperarHasta(deQuienSePrueba.resultado, 3000);
        expect(
          respondio,
          `la descarga no respondió al llegarle el turno: la sesión no se volvió a comprobar (llamadas al generador: ${generador.llamadas.length})`,
        ).toBeDefined();
        const respuesta = respondio as RespuestaReporte;
        expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(caso.estado);
        expect(codigoDe(respuesta)).toBe(caso.codigo);
        expect(respuesta.cacheControl).toBe('no-store');
        expect(respuesta.headers.get('content-disposition')).toBeNull();
        expect(await esperarCondicion(() => generador.llamadas.length >= 3, 3000), 'libera su lugar').toBe(true);
        expect(generador.llamadas, 'quien se probó no llegó al generador').toHaveLength(3);
        generador.liberar();
      }
      await Promise.all([...delAdminB, otra].map((d) => d.resultado));
    });
  });
});
