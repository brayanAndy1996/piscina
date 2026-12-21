// spec: 033-reportes-dinero (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { codigoDe, cookiesDeCaja, crearEscenarioDeCaja, type EscenarioCaja } from '../../utilidades/caja';
import { conexionesInactivasEnTransaccion, rutaPdf } from '../../utilidades/caja-historial';
import {
  crearAcademiaConPersonas,
  crearCajaDeHoyCerrada,
  fotoDeEscrituras,
  type PersonaConCookie,
} from '../../utilidades/caja-pdf-academias';
import { esperarHasta, GeneradorMultiple, pausa } from '../../utilidades/caja-pdf-concurrencia';
import { esErrorDeAborto, esperarCondicion, GeneradorConSenal } from '../../utilidades/caja-pdf-senal';
import { conLimite, observar } from '../../utilidades/planes-clases';
import {
  type AppReportes,
  AHORA_033,
  ARCHIVO_FALSO,
  crearAppReportes,
  exigirGeneradoresInyectables,
  exigirRutasDeReportes,
  MENSAJE_DE_429,
  RANGO_DE_NOVIEMBRE,
  rutaDe,
} from '../../utilidades/reportes';

// Criterio 37 (crítico, 006b criterios 49 y 52; D-23): la cola de generación de las descargas. Las descargas (`/xlsx` y `/pdf`) pasan por una cola propia de la exportación (no la del PDF del cierre), con los mismos límites por proceso que la
// 006b: 2 generaciones a la vez, 8 en espera, 2 por persona y 4 por academia; pasado un límite, 429 DEMASIADAS_SOLICITUDES sin leer nada. El turno se pide antes de abrir la transacción y se libera siempre (200, 4xx, 500 o descarga abandonada).
// Una academia con 4 descargas en curso no impide que otra academia descargue. Los generadores son inyectables (`GENERADOR_EXCEL_REPORTE` y `GENERADOR_PDF_REPORTE`) para que las pruebas reciban el documento.
// Lecturas elegidas: (1) los dos generadores falsos son uno solo (cuenta las llamadas en curso de los dos formatos juntos): la cola es una para el Excel y el PDF; (2) «sin leer nada» es que la API no abre ninguna transacción de lectura
// (`lecturasAbiertas`); «el turno antes de la transacción» es que, con diez descargas, solo las dos que ya tienen turno abrieron su lectura y nadie queda `idle in transaction`; (3) el orden de las comprobaciones de la 006b: sesión y permiso,
// forma de los parámetros, límite por persona, límite por academia, lugar en la cola, turno, nueva comprobación de la sesión (criterio 38), lectura y generación; (4) las descargas abandonadas se cortan con un `AbortController` y el generador
// recibe una `AbortSignal` como segundo parámetro, igual que el del PDF del cierre.

const MENSAJE_RESPUESTA_ENSEGUIDA_MS = 5000;
const ESPERA_DE_UN_TURNO_MS = 500;

describe('la cola de generación de las descargas (criterio 37)', () => {
  const generador = new GeneradorMultiple();
  let ctx: AppReportes;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let cAdmin: PersonaConCookie;
  let cSecretaria: PersonaConCookie;
  let academiaIds: string[];
  let cajaDeA: { id: string };
  let lanzadas: Promise<unknown>[] = [];

  beforeAll(async () => {
    ctx = await crearAppReportes({
      ahora: AHORA_033,
      excel: generador,
      pdf: generador,
      pdfCierre: { proveedor: { generar: () => Promise.resolve(ARCHIVO_FALSO) } },
    });
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e, AHORA_033);
    const c = await crearAcademiaConPersonas('academia-c', 'Academia C', ['ADMIN', 'SECRETARIA']);
    [cAdmin, cSecretaria] = c.personas as [PersonaConCookie, PersonaConCookie];
    academiaIds = [e.A.id, e.B.id, c.academia.id];
    cajaDeA = await crearCajaDeHoyCerrada(e.A.id, e.secretariaA.id, e.adminA.id);
  });
  beforeEach(async () => {
    exigirRutasDeReportes(ctx.app);
    await exigirGeneradoresInyectables();
    generador.restablecer();
    lanzadas = [];
    ctx.reloj.fijar(AHORA_033);
    ctx.reiniciarContadores();
  });
  afterEach(async () => {
    // Pase lo que pase en la prueba, ninguna descarga queda colgada del generador ni ocupando un lugar de la cola del proceso.
    generador.liberar();
    await Promise.race([Promise.allSettled(lanzadas), pausa(15_000)]);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  /** Lanza una descarga sin esperarla (queda registrada para el final de la prueba). Alterna formatos: la cola es una sola. */
  let contador = 0;
  const lanzar = (cookie: string, formato?: 'xlsx' | 'pdf') => {
    contador += 1;
    const elegido = formato ?? (contador % 2 === 0 ? 'xlsx' : 'pdf');
    const descarga = observar(ctx.http.get(rutaDe('ingresos-diarios', elegido, RANGO_DE_NOVIEMBRE), cookie));
    lanzadas.push(descarga.resultado);
    return descarga;
  };
  /** Dos descargas (un doble clic) de cada persona dada. */
  const dosDe = (cookie: string) => [lanzar(cookie), lanzar(cookie)];
  const estado = () => fotoDeEscrituras(academiaIds);

  function esperar429(
    respuesta: Awaited<ReturnType<typeof ctx.http.get>> | undefined,
    contexto: string,
  ): asserts respuesta is Awaited<ReturnType<typeof ctx.http.get>> {
    expect(
      respuesta,
      `${contexto}: no respondió enseguida (el generador recibió ${generador.llamadas.length} llamadas, hasta ${generador.maximoEnCurso} a la vez)`,
    ).toBeDefined();
    const r = respuesta as Awaited<ReturnType<typeof ctx.http.get>>;
    expect(r.status, `${contexto}: ${r.texto.slice(0, 200)}`).toBe(429);
    expect(codigoDe(r)).toBe('DEMASIADAS_SOLICITUDES');
    expect(r.body?.['mensaje']).toBe(MENSAJE_DE_429);
    expect(r.headers.get('content-type') ?? '').toContain('application/json');
    expect(r.cacheControl).toBe('no-store');
    expect(r.headers.get('content-disposition')).toBeNull();
  }

  /** Las diez descargas del criterio: de tres academias, como mucho 4 por academia y 2 por persona (A: dos administradores; B: el administrador y la secretaria; C: el administrador). */
  const lanzarLasDiez = () => [
    ...dosDe(cookies.admin),
    ...dosDe(cookies.admin2),
    ...dosDe(cookies.adminB),
    ...dosDe(cookies.secretariaB),
    ...dosDe(cAdmin.cookie),
  ];

  describe('2 a la vez y 8 en espera', () => {
    it('criterio 37: diez descargas (Excel y PDF juntos) de tres academias con el generador retenido: nunca hay más de dos generando, las ocho que esperan no abrieron su lectura ni dejan una transacción abierta, la 11.ª responde 429 sin leer, sin escribir y sin llamar al generador, y al soltar las diez responden 200', async () => {
      const diez = lanzarLasDiez();
      await conLimite(generador.esperarEnCurso(2), 'el generador nunca tuvo dos llamadas en curso');
      await pausa(500);

      expect(generador.llamadas.length, 'con dos en curso, el generador sigue con dos llamadas').toBe(2);
      expect(generador.maximoEnCurso, 'nunca más de dos a la vez').toBeLessThanOrEqual(2);
      expect(
        ctx.lecturasAbiertas(),
        'el turno se pide antes de abrir la transacción: solo las dos que ya tienen turno leyeron',
      ).toBe(2);
      expect(
        await conexionesInactivasEnTransaccion(),
        'una descarga que espera no tiene ninguna transacción abierta',
      ).toEqual([]);
      expect(
        diez.filter((d) => d.terminada()),
        'las diez esperan: ninguna respondió',
      ).toHaveLength(0);

      const antes = await estado();
      const lecturasAntes = ctx.lecturasAbiertas();
      const undecima = lanzar(cSecretaria.cookie);
      const respuesta = await esperarHasta(undecima.resultado, MENSAJE_RESPUESTA_ENSEGUIDA_MS);

      esperar429(respuesta, 'la 11.ª descarga');
      expect(generador.llamadas.length, 'la 11.ª no llama al generador').toBe(2);
      expect(ctx.lecturasAbiertas(), 'un 429 no lee nada').toBe(lecturasAntes);
      expect(await estado(), 'la 11.ª no escribe ni audita').toEqual(antes);
      expect(await conexionesInactivasEnTransaccion()).toEqual([]);

      const terminaron = await generador.soltarHastaQueTerminen(diez.map((d) => d.resultado));
      expect(terminaron, 'las diez descargas terminan al soltar el generador').toBe(true);
      const respuestas = await Promise.all(diez.map((d) => d.resultado));
      for (const [i, r] of respuestas.entries()) {
        expect(r.status, `descarga ${i + 1}: ${r.texto.slice(0, 200)}`).toBe(200);
        expect(r.cuerpo.equals(ARCHIVO_FALSO)).toBe(true);
      }
      expect(generador.llamadas, 'una llamada al generador por descarga').toHaveLength(10);
      expect(generador.maximoEnCurso).toBeLessThanOrEqual(2);
      expect(ctx.lecturasAbiertas(), 'cada descarga leyó una sola vez').toBe(lecturasAntes + 8);
      expect(await conexionesInactivasEnTransaccion()).toEqual([]);
    });

    it('criterio 37: con la cola llena, un error de forma (400), de permiso (403) o de sesión (401) responde su error y no 429, y una descarga válida que no cabe sí responde 429 (el orden de las comprobaciones)', async () => {
      const diez = lanzarLasDiez();
      await conLimite(generador.esperarEnCurso(2), 'el generador nunca tuvo dos llamadas en curso');
      await pausa(500);

      const malFormada = await esperarHasta(
        ctx.http.get(rutaDe('ingresos-diarios', 'xlsx', `${RANGO_DE_NOVIEMBRE}&x=1`), cSecretaria.cookie),
        MENSAJE_RESPUESTA_ENSEGUIDA_MS,
      );
      const sinPermiso = await esperarHasta(
        ctx.http.get(rutaDe('ingresos-diarios', 'pdf', RANGO_DE_NOVIEMBRE), cookies.entrenador),
        MENSAJE_RESPUESTA_ENSEGUIDA_MS,
      );
      const sinSesion = await esperarHasta(
        ctx.http.get(rutaDe('ingresos-diarios', 'pdf', RANGO_DE_NOVIEMBRE)),
        MENSAJE_RESPUESTA_ENSEGUIDA_MS,
      );
      const personaAjena = await esperarHasta(
        ctx.http.get(
          rutaDe('ingresos-diarios', 'xlsx', `${RANGO_DE_NOVIEMBRE}&personaId=${e.adminA.id}`),
          cSecretaria.cookie,
        ),
        MENSAJE_RESPUESTA_ENSEGUIDA_MS,
      );
      const valida = await esperarHasta(lanzar(cSecretaria.cookie).resultado, MENSAJE_RESPUESTA_ENSEGUIDA_MS);

      expect(
        [malFormada?.status, codigoDe(malFormada ?? { body: null })],
        'un parámetro de más con la cola llena',
      ).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect([sinPermiso?.status, codigoDe(sinPermiso ?? { body: null })], 'sin permiso con la cola llena').toEqual([
        403,
        'SIN_PERMISO',
      ]);
      expect(sinSesion?.status, 'sin sesión con la cola llena: 401, no 429').toBe(401);
      expect(
        [personaAjena?.status, codigoDe(personaAjena ?? { body: null })],
        'personaId ajeno con la cola llena',
      ).toEqual([403, 'SIN_PERMISO']);
      esperar429(valida, 'una descarga válida que no cabe');
      expect(generador.llamadas.length, 'ninguna de estas llegó al generador').toBe(2);
      expect(await generador.soltarHastaQueTerminen(diez.map((d) => d.resultado))).toBe(true);
    });

    it('criterio 37: la cola de las descargas no es la del PDF del cierre: con la de los reportes llena, el PDF del cierre de una caja responde 200', async () => {
      const diez = lanzarLasDiez();
      await conLimite(generador.esperarEnCurso(2), 'el generador nunca tuvo dos llamadas en curso');
      await pausa(500);

      const delCierre = await esperarHasta(
        ctx.http.get(rutaPdf(cajaDeA.id, 1), cookies.admin),
        MENSAJE_RESPUESTA_ENSEGUIDA_MS,
      );

      expect(delCierre?.status, delCierre?.texto.slice(0, 200)).toBe(200);
      expect(delCierre?.cuerpo.equals(ARCHIVO_FALSO)).toBe(true);
      expect(await generador.soltarHastaQueTerminen(diez.map((d) => d.resultado))).toBe(true);
    });
  });

  describe('2 por persona', () => {
    it('criterio 37: el administrador lanza dos descargas y la tercera responde 429 aunque la cola tenga lugar, sin llamar al generador ni leer; otras personas siguen; al terminar las dos, una nueva suya espera su turno', async () => {
      const primera = lanzar(cookies.admin);
      const segunda = lanzar(cookies.admin);
      await conLimite(generador.esperarEnCurso(2), 'las dos descargas del administrador no llegaron al generador');
      const lecturasAntes = ctx.lecturasAbiertas();
      const antes = await estado();

      const tercera = await esperarHasta(lanzar(cookies.admin).resultado, MENSAJE_RESPUESTA_ENSEGUIDA_MS);

      esperar429(tercera, 'la tercera descarga simultánea del administrador');
      expect(generador.llamadas.length, 'la tercera no llama al generador').toBe(2);
      expect(ctx.lecturasAbiertas(), 'la tercera no lee').toBe(lecturasAntes);
      expect(await estado()).toEqual(antes);
      const otraPersona = lanzar(cookies.admin2);
      const deOtraAcademia = lanzar(cookies.adminB);
      await pausa(300);
      expect(otraPersona.terminada(), 'otra persona de la misma academia espera su turno, no recibe 429').toBe(false);
      expect(deOtraAcademia.terminada(), 'otra academia espera su turno, no recibe 429').toBe(false);

      generador.soltarTodo();
      const delAdmin = await conLimite(
        Promise.all([primera.resultado, segunda.resultado]),
        'las dos del administrador no terminaron',
      );
      expect(delAdmin.map((r) => r.status)).toEqual([200, 200]);
      const nueva = lanzar(cookies.admin);
      await pausa(300);
      expect(nueva.terminada(), 'la nueva descarga del administrador espera su turno: ya no tiene dos en curso').toBe(
        false,
      );
      expect(
        await generador.soltarHastaQueTerminen([otraPersona.resultado, deOtraAcademia.resultado, nueva.resultado]),
      ).toBe(true);
      for (const d of [otraPersona, deOtraAcademia, nueva]) expect((await d.resultado).status).toBe(200);
      expect(generador.maximoEnCurso).toBeLessThanOrEqual(2);
    });
  });

  describe('4 por academia', () => {
    it('criterio 37: con cuatro descargas de A (dos personas) en curso o esperando, la quinta de otra persona de A responde 429; una descarga de B sigue esperando su turno y las de A terminan con 200; los rechazos no suman', async () => {
      const deA = [...dosDe(cookies.admin), ...dosDe(cookies.admin2)];
      await conLimite(generador.esperarEnCurso(2), 'el generador no tuvo dos llamadas en curso');
      await pausa(300);
      const antes = await estado();

      const quinta = await esperarHasta(lanzar(cookies.secretaria).resultado, MENSAJE_RESPUESTA_ENSEGUIDA_MS);
      const sexta = await esperarHasta(lanzar(cookies.secretaria).resultado, MENSAJE_RESPUESTA_ENSEGUIDA_MS);

      esperar429(quinta, 'la quinta descarga de A');
      esperar429(sexta, 'la sexta descarga de A (la quinta no sumó)');
      expect(await estado()).toEqual(antes);
      const deB = lanzar(cookies.adminB);
      const deC = lanzar(cAdmin.cookie);
      await pausa(300);
      expect(deB.terminada(), 'B no queda bloqueada por las cuatro de A').toBe(false);
      expect(deC.terminada(), 'C no queda bloqueada por las cuatro de A').toBe(false);

      expect(await generador.soltarHastaQueTerminen([...deA, deB, deC].map((d) => d.resultado))).toBe(true);
      for (const d of [...deA, deB, deC]) expect((await d.resultado).status).toBe(200);
      // Las anteriores ya terminaron: la descarga nueva no necesita que nadie la suelte (con el generador todavía en `retiene` quedaría colgada con cualquier implementación).
      generador.modo = 'falso';
      const nueva = await ctx.http.get(rutaDe('ingresos-diarios', 'xlsx', RANGO_DE_NOVIEMBRE), cookies.secretaria);
      expect(nueva.status, 'al terminar, el cupo de A vuelve').toBe(200);
    });
  });

  describe('se libera siempre', () => {
    it.each(['rechaza', 'lanza'] as const)(
      'criterio 37: después de 12 descargas de cada formato que terminan en 500 (generador que %s), una descarga válida responde 200 y no queda nada en curso',
      async (modo) => {
        generador.modo = modo;
        for (let i = 1; i <= 12; i += 1) {
          for (const formato of ['xlsx', 'pdf'] as const) {
            const falla = await ctx.http.get(rutaDe('ingresos-diarios', formato, RANGO_DE_NOVIEMBRE), cookies.admin);
            expect(
              falla.status,
              `descarga ${i} (${formato}) con el generador que ${modo}: ${falla.texto.slice(0, 200)}`,
            ).toBe(500);
            expect(codigoDe(falla)).toBe('ERROR_INTERNO');
            expect(falla.cacheControl).toBe('no-store');
          }
        }

        generador.modo = 'falso';
        const valida = await ctx.http.get(rutaDe('ingresos-diarios', 'xlsx', RANGO_DE_NOVIEMBRE), cookies.admin);

        expect(valida.status, valida.texto.slice(0, 200)).toBe(200);
        expect(generador.enCurso, 'ninguna llamada queda en curso').toBe(0);
        expect(await conexionesInactivasEnTransaccion()).toEqual([]);
      },
    );

    it('criterio 37: las descargas que terminan en 500 mientras otras esperan también liberan su lugar: al terminar, la cola queda vacía y una descarga nueva responde 200', async () => {
      generador.modo = 'retiene';
      const diez = lanzarLasDiez();
      await conLimite(generador.esperarEnCurso(2), 'el generador nunca tuvo dos llamadas en curso');
      await pausa(500);
      generador.modo = 'rechaza';
      generador.soltarTodo();

      const terminaron = await generador.soltarHastaQueTerminen(diez.map((d) => d.resultado));
      const respuestas = await Promise.all(diez.map((d) => d.resultado));

      expect(terminaron).toBe(true);
      expect(respuestas.filter((r) => r.status === 200).length, 'las dos que ya estaban en curso responden 200').toBe(
        2,
      );
      expect(respuestas.filter((r) => r.status === 500).length, 'las ocho que esperaban responden 500').toBe(8);
      generador.modo = 'falso';
      const nueva = await ctx.http.get(rutaDe('ingresos-diarios', 'pdf', RANGO_DE_NOVIEMBRE), cookies.admin);
      expect(nueva.status, nueva.texto.slice(0, 200)).toBe(200);
    });
  });
});

describe('una descarga abandonada libera su lugar (criterio 37)', () => {
  const generador = new GeneradorConSenal();
  let ctx: AppReportes;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let lanzadas: Promise<unknown>[] = [];

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033, excel: generador, pdf: generador });
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e, AHORA_033);
  });
  beforeEach(async () => {
    exigirRutasDeReportes(ctx.app);
    await exigirGeneradoresInyectables();
    generador.restablecer();
    lanzadas = [];
    ctx.reloj.fijar(AHORA_033);
    ctx.reiniciarContadores();
  });
  afterEach(async () => {
    generador.liberar();
    await Promise.race([Promise.allSettled(lanzadas), pausa(15_000)]);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const ruta = (formato: 'xlsx' | 'pdf') => rutaDe('ingresos-diarios', formato, RANGO_DE_NOVIEMBRE);
  const lanzar = (cookie: string, formato: 'xlsx' | 'pdf' = 'xlsx') => {
    const descarga = observar(ctx.http.get(ruta(formato), cookie));
    lanzadas.push(descarga.resultado);
    return descarga;
  };
  const lanzarCortable = (cookie: string, formato: 'xlsx' | 'pdf' = 'xlsx') => {
    const descarga = ctx.descargaCortable(ruta(formato), cookie);
    lanzadas.push(descarga.resultado);
    return descarga;
  };

  it('criterio 37: dos descargas de la secretaria que esperan turno y se cortan salen de la fila y liberan su cupo de persona: dos nuevas suyas esperan su turno (no 429) y el generador no recibe ninguna de las cortadas', async () => {
    const delAdmin = [lanzar(cookies.admin), lanzar(cookies.admin, 'pdf')];
    await conLimite(generador.esperarEnCurso(2), 'las dos descargas del administrador no llegaron al generador');
    const cortables = [lanzarCortable(cookies.secretaria), lanzarCortable(cookies.secretaria, 'pdf')];
    await pausa(300);
    expect(
      cortables.map((d) => d.terminada()),
      'las dos de la secretaria esperan su turno',
    ).toEqual([false, false]);
    for (const descarga of cortables) descarga.cortar();
    await pausa(1000);

    const nuevas = [lanzar(cookies.secretaria), lanzar(cookies.secretaria, 'pdf')];
    const respuestas = await Promise.all(nuevas.map((d) => esperarHasta(d.resultado, ESPERA_DE_UN_TURNO_MS)));

    for (const respuesta of respuestas)
      expect(
        respuesta === undefined,
        `una descarga nueva debía esperar su turno y respondió ${respuesta?.status} (el cupo de la cortada no se liberó)`,
      ).toBe(true);
    expect(generador.llamadas.length, 'el generador solo tiene las dos del administrador').toBe(2);
    expect(await generador.soltarHastaQueTerminen([...delAdmin, ...nuevas].map((d) => d.resultado))).toBe(true);
    expect(generador.llamadas, 'las dos del administrador y las dos nuevas, ninguna de las cortadas').toHaveLength(4);
    expect(ctx.lecturasAbiertas(), 'las cortadas nunca leyeron').toBe(4);
  });

  it('criterio 37: una descarga que se corta mientras se genera aborta la generación (el generador recibe una AbortSignal que se activa), y su lugar y su cupo se liberan al terminar la llamada', async () => {
    const cortable = lanzarCortable(cookies.admin);
    await conLimite(generador.esperarEnCurso(1), 'la descarga no llegó al generador');
    const llamada = generador.llamadas[0];
    expect(llamada?.senal, 'el generador recibe una AbortSignal como segundo parámetro').toBeInstanceOf(AbortSignal);
    expect(llamada?.senal?.aborted).toBe(false);

    cortable.cortar();

    expect(await esperarCondicion(() => llamada?.senal?.aborted === true, 1000), 'la señal se activa enseguida').toBe(
      true,
    );
    expect(await esperarCondicion(() => llamada?.estado === 'rechazada', 1000), 'la generación termina abortada').toBe(
      true,
    );
    expect(esErrorDeAborto(llamada?.error)).toBe(true);
    // El lugar y los cupos de la persona vuelven: dos descargas nuevas suyas (el límite por persona) entran al generador sin 429.
    const nuevas = [lanzar(cookies.admin), lanzar(cookies.admin, 'pdf')];
    await conLimite(
      generador.esperarEnCurso(2),
      'el lugar de la descarga cortada no se liberó: las nuevas no llegaron al generador',
    );
    expect(await generador.soltarHastaQueTerminen(nuevas.map((d) => d.resultado))).toBe(true);
    for (const d of nuevas) expect((await d.resultado).status).toBe(200);
    expect(await conexionesInactivasEnTransaccion(), 'nadie queda idle in transaction').toEqual([]);
  });
});
