// Pruebas de las correcciones de la revisión de la 026b (spec 026, criterios 38, 47 y 49): calentamiento propio de cada escalón del estrés, el QR solo con
// clase para toda la corrida, `carga:dimensionar` que comprueba sus entradas y avisa de lo que no se verificó.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { principal } from '../../carga/dimensionar.mjs';
import {
  CALENTAMIENTO_DEL_ESCALON_SEGUNDOS,
  esperaDelEscalon,
  umbralesDeEscalon,
} from '../../carga/k6/lib/escalones.js';
import { avisosDeLasCorridas, problemasDeLasCorridas } from '../../carga/lib/dimensionamiento.mjs';
import { MARGEN_DEL_QR_MINUTOS, qrCabeEnLaFranja } from '../../carga/lib/hora.mjs';
import {
  duracionDeLaCorridaMinutos,
  NUMERO_DE_ESCALONES_DEL_ESTRES,
  TRAMOS_DE_SUBIDAS,
} from '../../carga/lib/perfiles.mjs';

const carpetaDeScripts = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'carga');
const leer = (...partes) => fs.readFileSync(path.join(carpetaDeScripts, ...partes), 'utf8');
const metasDelArchivo = JSON.parse(leer('metas.json'));

describe('calentamiento de cada escalón del estrés (A1)', () => {
  it('la espera es el inicio del escalón más sus 30 s de calentamiento, porque k6 cuenta desde el inicio de la prueba', () => {
    expect(CALENTAMIENTO_DEL_ESCALON_SEGUNDOS).toBe(30);
    expect(esperaDelEscalon(0)).toBe('30s');
    expect(esperaDelEscalon(120)).toBe('150s');
    expect(esperaDelEscalon(840)).toBe('870s');
    expect(esperaDelEscalon(60, 10)).toBe('70s');
  });

  it('los umbrales de cada escalón llevan su propia espera, escalonada, en todos los que cortan', () => {
    const inicios = [0, 120, 240];
    const esperas = inicios.map((inicio, i) => {
      const u = umbralesDeEscalon(metasDelArchivo, ['lectura'], `x${i}`, esperaDelEscalon(inicio));
      const cortes = [
        ...u[`http_req_duration{tipo:lectura,escalon:x${i}}`],
        ...u[`http_req_failed{tipo:lectura,escalon:x${i}}`],
      ];
      expect(cortes).toHaveLength(3);
      expect(new Set(cortes.map((c) => c.delayAbortEval)).size).toBe(1);
      expect(cortes.every((c) => c.abortOnFail === true)).toBe(true);
      return cortes[0].delayAbortEval;
    });
    expect(esperas).toEqual(['30s', '150s', '270s']);
  });

  it('el QR (solo observación) no lleva espera y los demás tipos no la comparten entre escalones', () => {
    const u = umbralesDeEscalon(metasDelArchivo, ['qr', 'escritura'], 'x3', esperaDelEscalon(120));
    expect(u['http_req_duration{tipo:qr,escalon:x3}']).toEqual(['p(95)>=0']);
    expect(u['http_req_duration{tipo:escritura,escalon:x3}'][0].delayAbortEval).toBe('150s');
  });

  it('mixto.js pasa el inicio de cada escalón a los umbrales', () => {
    expect(leer('k6', 'mixto.js')).toMatch(/umbralesDeEscalon\(TIPOS, t\.nombre, esperaDelEscalon\(t\.inicio\)\)/);
  });
});

describe('el QR solo con clase para toda la corrida (A2)', () => {
  it('se activa si quedan la duración de la corrida más el margen de 2 minutos', () => {
    expect(MARGEN_DEL_QR_MINUTOS).toBe(2);
    expect(qrCabeEnLaFranja(26, 24)).toBe(true);
    expect(qrCabeEnLaFranja(25.9, 24)).toBe(false);
    expect(qrCabeEnLaFranja(15, 24)).toBe(false);
    expect(qrCabeEnLaFranja(12, 10)).toBe(true);
    expect(qrCabeEnLaFranja(11.99, 10)).toBe(false);
  });

  it('la duración de cada escenario es la de su script de k6', () => {
    // subidas: 13 tramos de floor(1440 / 13) = 110 s (23,8 min); el estrés, 8 escalones de `--minutos` cada uno.
    expect(TRAMOS_DE_SUBIDAS).toBe(13);
    expect(NUMERO_DE_ESCALONES_DEL_ESTRES).toBe(8);
    expect(duracionDeLaCorridaMinutos('subidas', 24)).toBeCloseTo(23.83, 2);
    expect(duracionDeLaCorridaMinutos('subidas', 1)).toBeCloseTo((20 * 13) / 60, 5);
    expect(duracionDeLaCorridaMinutos('estres', 2)).toBe(16);
    expect(duracionDeLaCorridaMinutos('mixto-pico', 10)).toBe(10);
    expect(duracionDeLaCorridaMinutos('resistencia', 30)).toBe(30);
  });

  it('las constantes del lanzador coinciden con las de los scripts de k6', () => {
    const subidas = leer('k6', 'subidas.js');
    const vusPorTramo = /const VUS_POR_TRAMO = \[([\d, ]+)\];/.exec(subidas)[1].split(',').length;
    const imagenes = /const IMAGENES = \[([^\]]+)\];/.exec(subidas)[1].split(',').length;
    expect(1 + vusPorTramo * imagenes).toBe(TRAMOS_DE_SUBIDAS);
    const escalones = /const ESCALONES_DEL_ESTRES = \[([\d, ]+)\];/.exec(leer('k6', 'mixto.js'))[1].split(',').length;
    expect(escalones).toBe(NUMERO_DE_ESCALONES_DEL_ESTRES);
  });

  it('subidas.js espera solo 201 en el goteo de QR; escaneo.js acepta 201 y 409 si no se le pide otra cosa', () => {
    expect(leer('k6', 'subidas.js')).toMatch(/esperados: \[201\]/);
    const escaneo = leer('k6', 'lib', 'escaneo.js');
    expect(escaneo).toMatch(/ESPERADOS_DEL_ESCANEO = \[201, 409\]/);
    expect(escaneo).toMatch(/contexto\.esperados \|\| ESPERADOS_DEL_ESCANEO/);
    expect(escaneo).toMatch(/esperados\.includes\(r\.status\)/);
  });

  it('el lanzador activa el QR opcional solo si cabe en la franja', () => {
    const correr = leer('correr.mjs');
    // El lanzador pide el motivo (si lo hay) a `motivoDeCorridaSinQr`, que usa la misma regla de `qrCabeEnLaFranja`.
    expect(correr).toMatch(/motivoDeCorridaSinQr\(new Date\(\), manifiesto\.franjaPico/);
    expect(correr).toMatch(/duracionDeLaCorridaMinutos\(nombre, minutos\)/);
    expect(leer('lib', 'hora.mjs')).toMatch(/qrCabeEnLaFranja\(enCurso\.minutosRestantes, duracionDeLaCorrida\)/);
  });
});

describe('carga:dimensionar comprueba sus entradas y avisa (M1)', () => {
  const capacidad = { ultimoEscalonQueCumple: 20, primeroQueRompe: 40, limitadaPorElArnes: false };
  const informes = () => ({
    mixto: { escenario: 'mixto-pico', parametros: { multiplicador: 1 } },
    'mixto-x3': { escenario: 'mixto-pico', parametros: { multiplicador: 3 } },
    subidas: { escenario: 'subidas', parametros: { multiplicador: 1 } },
    estres: { escenario: 'estres', parametros: { multiplicador: 1 }, capacidad },
  });

  it('con las cuatro carpetas correctas no hay problemas ni avisos', () => {
    expect(problemasDeLasCorridas(informes())).toEqual([]);
    expect(avisosDeLasCorridas(informes())).toEqual([]);
  });

  it('una carpeta de otro escenario o de otro multiplicador se rechaza con el nombre de la opción', () => {
    const i = informes();
    i.mixto = informes()['mixto-x3'];
    i.subidas = { escenario: 'cobros', parametros: { multiplicador: 1 } };
    i.estres = { parametros: {} };
    const problemas = problemasDeLasCorridas(i);
    expect(problemas).toHaveLength(3);
    expect(problemas[0]).toContain('--mixto');
    expect(problemas[0]).toContain('×3');
    expect(problemas[1]).toContain('--subidas');
    expect(problemas[1]).toContain('"cobros"');
    expect(problemas[2]).toContain('--estres');
    // --mixto-x3 con la corrida de ×1.
    const x1 = informes();
    x1['mixto-x3'] = informes().mixto;
    expect(problemasDeLasCorridas(x1)).toEqual([expect.stringContaining('--mixto-x3')]);
  });

  it('avisa de las corridas sin QR y de la capacidad «al menos» (limitada por el arnés o sin escalón que rompa)', () => {
    const i = informes();
    i.subidas.metaDelQr = 'no verificada';
    i['mixto-x3'].metaDelQr = 'no verificada';
    i.estres.capacidad = { ultimoEscalonQueCumple: 10, primeroQueRompe: 20, limitadaPorElArnes: true };
    const avisos = avisosDeLasCorridas(i);
    expect(avisos).toHaveLength(2);
    expect(avisos[0]).toContain('mixto-pico ×3, subidas');
    expect(avisos[1]).toContain('al menos ×10');
    expect(avisos[1]).toContain('arnés');
    i.estres.capacidad = { ultimoEscalonQueCumple: 160, primeroQueRompe: null, limitadaPorElArnes: false };
    expect(avisosDeLasCorridas(i)[1]).toContain('ningún escalón rompió');
  });

  describe('principal', () => {
    const informeCompleto = (escenario, multiplicador, extra = {}) => ({
      escenario,
      parametros: { multiplicador, pool: 10, mesesDeHistoria: 2 },
      duracionDeK6Segundos: 600,
      tipos: [{ tipo: 'lectura', peticiones: 1200 }],
      proceso: { cpuMediaPct: 30, rssMaximaMb: 600 },
      ...extra,
    });
    const correr = (carpetas) => {
      const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'dimensionar-'));
      const salida = [];
      const errores = [];
      const originalLog = console.log;
      const originalError = console.error;
      console.log = (...d) => salida.push(d.join(' '));
      console.error = (...d) => errores.push(d.join(' '));
      try {
        const argumentos = [];
        for (const [opcion, informe] of Object.entries(carpetas)) {
          const carpeta = path.join(raiz, opcion);
          fs.mkdirSync(carpeta);
          fs.writeFileSync(path.join(carpeta, 'informe.json'), JSON.stringify(informe));
          argumentos.push(`--${opcion}`, carpeta);
        }
        const codigo = principal([...argumentos, '--tamano-12-meses-mb', '100'], { NODE_ENV: 'test' });
        return { codigo, salida: salida.join('\n'), errores: errores.join('\n') };
      } finally {
        console.log = originalLog;
        console.error = originalError;
        fs.rmSync(raiz, { recursive: true, force: true });
      }
    };
    const buenas = (extraDelEstres = {}, extraDeSubidas = {}) => ({
      mixto: informeCompleto('mixto-pico', 1),
      'mixto-x3': informeCompleto('mixto-pico', 3),
      subidas: informeCompleto('subidas', 1, extraDeSubidas),
      estres: informeCompleto('estres', 1, {
        capacidad: { ultimoEscalonQueCumple: 20, primeroQueRompe: 40, limitadaPorElArnes: false },
        ...extraDelEstres,
      }),
    });

    it('con carpetas cambiadas termina con código 2 y un mensaje claro, sin imprimir la sección', () => {
      const carpetas = buenas();
      [carpetas.mixto, carpetas['mixto-x3']] = [carpetas['mixto-x3'], carpetas.mixto];
      const r = correr(carpetas);
      expect(r.codigo).toBe(2);
      expect(r.errores).toContain('--mixto debe ser una corrida de mixto-pico ×1');
      expect(r.errores).toContain('--mixto-x3 debe ser una corrida de mixto-pico ×3');
      expect(r.salida).toBe('');
    });

    it('con las carpetas correctas imprime la sección y no avisa de nada', () => {
      const r = correr(buenas());
      expect(r.codigo).toBe(0);
      expect(r.salida).toContain('## Dimensionamiento');
      expect(r.salida).not.toContain('Avisos de las corridas');
      expect(r.errores).not.toContain('QR');
    });

    it('avisa en la salida de las corridas sin QR y de la capacidad «al menos»', () => {
      const r = correr(
        buenas(
          { capacidad: { ultimoEscalonQueCumple: 10, primeroQueRompe: 20, limitadaPorElArnes: true } },
          { metaDelQr: 'no verificada' },
        ),
      );
      expect(r.codigo).toBe(0);
      expect(r.errores).toContain('La meta del QR no se verificó en: subidas');
      expect(r.errores).toContain('al menos ×10');
      expect(r.salida).toContain('### Avisos de las corridas');
      expect(r.salida).toContain('al menos ×10');
    });
  });
});
