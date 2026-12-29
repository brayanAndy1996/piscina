// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { extraerTextoPdf } from '../../utilidades/pdf';
import { type AppReportes, crearAppReportes, leerExcel, textoDelLibro } from '../../utilidades/reportes';
import {
  en,
  enLima,
  type Escenario035,
  filaDeAsistencia,
  insertar,
  LUNES,
  LUNES_SIGUIENTE,
  prepararEscenario,
} from './utilidades';
import {
  abrirCaja035,
  anulada,
  CLAVES_DE_CIFRAS,
  CLAVES_DE_PERSONA,
  CLAVES_DE_POR_ENTRENADOR,
  CLAVES_DEL_REGISTRO,
  CLAVES_R6,
  cuerpoDe,
  exigirRutas035b,
  lineasDeR6,
  type RespuestaR6,
  RUTA_R6,
  RUTA_R6_PDF,
  RUTA_R6_XLSX,
  rutaR6,
  SIN_CIFRAS,
  sembrarDictada,
  sembrarFaltaDe,
  sembrarParticularDe016,
  sembrarReemplazo,
} from './utilidades-consultar';

// Criterio 24 (crítico, D-23, RNF-05, D-02): R6 trae solo cifras de A, con filtro y RLS en cada tabla; un `entrenadorId` de B o inventado da 200 vacío; de cada persona solo nombres y apellidos: ni DNI, ni QR, ni motivos, ni
// alumnos, ni montos. Tampoco los archivos ni su nombre (criterio 27: el nombre no lleva el del entrenador). Las filas se siembran directamente, con motivos únicos que no pueden salir.

const AHORA = enLima('2027-03-18', '10:00');
const MOTIVOS = [
  'MOTIVO-SECRETO-DEL-REEMPLAZO',
  'MOTIVO-SECRETO-A-MANO',
  'MOTIVO-SECRETO-ANULACION',
  'MOTIVO-SECRETO-DE-B',
];

/** Lo que solo existe en B (los nombres de sus personas; las academias, del encabezado). */
const DE_B = ['Fabian', 'Zegarra', 'Berta', 'Luna', 'Bruno', 'Vega', 'Academia B', 'academia-b'];

describe('R6: aislamiento entre academias y datos que no salen (criterio 24)', () => {
  let ctx: AppReportes;
  let esc: Escenario035;
  let prohibidos: string[];

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA });
  });
  beforeEach(async () => {
    exigirRutas035b(ctx.app);
    esc = await prepararEscenario(ctx);
    // A: c1 con la falta de E1 cubierta por E2; c2, una dictada tarde; c3, una anulada y su falta; el lunes siguiente, una a mano; y una particular realizada de E2.
    await sembrarFaltaDe(esc.c1, LUNES);
    await sembrarReemplazo(esc, esc.c1, LUNES, esc.e2, MOTIVOS[0]);
    await sembrarDictada(esc, esc.c2, LUNES, { llegada: '18:20', tarde: true });
    await insertar(
      'propietario',
      'asistencias_entrenador',
      esc.A.id,
      filaDeAsistencia(esc, esc.c3, anulada(esc, LUNES, MOTIVOS[2] as string)),
    );
    await sembrarFaltaDe(esc.c3, LUNES);
    await sembrarDictada(esc, esc.c1, LUNES_SIGUIENTE, { motivo: MOTIVOS[1] });
    await abrirCaja035(esc);
    await sembrarParticularDe016(esc, esc.e2.id, LUNES_SIGUIENTE, '08:00');
    // B: una falta y una dictada a mano.
    await sembrarFaltaDe(esc.claseB, LUNES);
    await sembrarDictada(esc, esc.claseB, LUNES_SIGUIENTE, { motivo: MOTIVOS[3] });

    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT dni AS valor FROM usuarios UNION SELECT dni FROM alumnos UNION SELECT nombres FROM alumnos UNION SELECT apellidos FROM alumnos
        UNION SELECT token FROM qr_entrenadores`,
    );
    prohibidos = [
      ...(rows as { valor: string | null }[]).map((f) => f.valor).filter((v): v is string => !!v && v.length >= 4),
      ...MOTIVOS,
    ];
    ctx.torcerRls(null);
    ctx.reloj.fijar(AHORA);
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    ctx?.torcerRls(null);
    await ctx?.http.cerrar();
  });

  const leer = (ruta: string, cookie: string) => ctx.http.get(ruta, cookie);
  const cookies = () => en(ctx, esc, AHORA);
  const r6 = (consulta = '', cookie = cookies().admin) => cuerpoDe<RespuestaR6>(leer, rutaR6(consulta), cookie);
  const foto = () => instantaneaDeTodasLasTablas([esc.A, esc.B]);

  const DE_A = [
    'Flores 2027-03-08 17:00 REEMPLAZO 17:00 - MANUAL -',
    'Quispe 2027-03-08 17:00 FALTA - - - Flores',
    'Quispe 2027-03-08 18:00 DICTADA 18:20 TARDE QR -',
    'Quispe 2027-03-08 19:00 FALTA - - - -',
    'Quispe 2027-03-15 17:00 DICTADA 17:00 PUNTUAL MANUAL -',
  ];

  it('la premisa: cada academia ve solo lo suyo', async () => {
    const deA = await r6();
    const deB = await r6('', cookies().adminB);

    expect(lineasDeR6(deA)).toEqual(DE_A);
    expect(lineasDeR6(deB)).toEqual([
      'Zegarra 2027-03-08 17:00 FALTA - - - -',
      'Zegarra 2027-03-15 17:00 DICTADA 17:00 PUNTUAL MANUAL -',
    ]);
  });

  it('la forma es exacta: de cada persona solo nombres y apellidos, y la respuesta no trae DNI, QR, motivos, alumnos, montos ni lo de B', async () => {
    const antes = await foto();
    const respuesta = await ctx.http.get(RUTA_R6, cookies().secretaria);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const cuerpo = respuesta.body as unknown as RespuestaR6;
    expect(Object.keys(cuerpo).sort()).toEqual(CLAVES_R6);
    expect(Object.keys(cuerpo.totales).sort()).toEqual(CLAVES_DE_CIFRAS);
    expect(cuerpo.porEntrenador.length).toBe(2);
    for (const fila of cuerpo.porEntrenador) {
      expect(Object.keys(fila).sort()).toEqual(CLAVES_DE_POR_ENTRENADOR);
      expect(Object.keys(fila.entrenador).sort()).toEqual(CLAVES_DE_PERSONA);
    }
    for (const registro of cuerpo.registros) {
      expect(Object.keys(registro).sort()).toEqual(CLAVES_DEL_REGISTRO);
      expect(Object.keys(registro.entrenador).sort()).toEqual(CLAVES_DE_PERSONA);
      if (registro.reemplazadoPor !== null)
        expect(Object.keys(registro.reemplazadoPor).sort()).toEqual(CLAVES_DE_PERSONA);
    }
    for (const secreto of [...prohibidos, ...DE_B, esc.e1.id, esc.e2.id, esc.secretaria.id])
      expect(respuesta.texto, `no sale «${secreto}»`).not.toContain(secreto);
    expect(respuesta.texto).not.toMatch(/"(motivo|dni|token|monto|precio|alumno|alumnos|registradoPor)"/);
    expect(await foto(), 'leer no escribe ni audita').toEqual(antes);
  });

  it('el filtro por entrenador deja solo lo suyo (quién lo reemplazó se sigue viendo en su falta)', async () => {
    const deE1 = await r6(`?entrenadorId=${esc.e1.id}`);
    const deE2 = await r6(`?entrenadorId=${esc.e2.id}`);

    expect(deE1.filtros).toEqual({ entrenadorId: esc.e1.id });
    expect(lineasDeR6(deE1)).toEqual(DE_A.filter((linea) => linea.startsWith('Quispe')));
    expect(deE1.porEntrenador.map((f) => f.entrenador.apellidos)).toEqual(['Quispe']);
    expect(lineasDeR6(deE2)).toEqual(['Flores 2027-03-08 17:00 REEMPLAZO 17:00 - MANUAL -']);
    expect(deE2.porEntrenador.map((f) => f.entrenador.apellidos)).toEqual(['Flores']);
    expect(deE2.totales).toEqual({ ...SIN_CIFRAS, reemplazos: 1, particulares: 1 });
  });

  it('un entrenadorId de B, de otro rol o inventado da 200 vacío, sin nada de nadie', async () => {
    for (const id of [esc.e1B.id, esc.adminB.id, esc.secretaria.id, esc.alumnoUsuario.id, randomUUID()]) {
      const cuerpo = await r6(`?entrenadorId=${id}`);

      expect(cuerpo.registros, id).toEqual([]);
      expect(cuerpo.porEntrenador, id).toEqual([]);
      expect(cuerpo.totales, id).toEqual(SIN_CIFRAS);
      expect(JSON.stringify(cuerpo), id).not.toMatch(/Zegarra|Quispe|Flores/);
    }
  });

  it('el administrador de B no ve a nadie de A aunque pida el id de un entrenador de A', async () => {
    const cuerpo = await r6(`?entrenadorId=${esc.e1.id}`, cookies().adminB);

    expect(cuerpo.registros).toEqual([]);
    expect(cuerpo.porEntrenador).toEqual([]);
  });

  it.each(['A', 'B'] as const)(
    'RLS y filtro en cada tabla: con la sesión de %s y la transacción torcida hacia la otra academia, el reporte sale vacío',
    async (quien) => {
      const [cookie, otra] = quien === 'A' ? [cookies().admin, esc.B.id] : [cookies().adminB, esc.A.id];
      ctx.torcerRls(otra);

      const respuesta = await ctx.http.get(RUTA_R6, cookie);

      expect(ctx.transaccionesTorcidas(), 'todo se lee en una sola transacción REPEATABLE READ').toBe(1);
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      const cuerpo = respuesta.body as unknown as RespuestaR6;
      expect(cuerpo.registros).toEqual([]);
      expect(cuerpo.porEntrenador).toEqual([]);
      expect(cuerpo.totales).toEqual(SIN_CIFRAS);
      expect(respuesta.texto).not.toMatch(/Quispe|Flores|Zegarra/);
    },
  );

  it('el Excel y el PDF no traen DNI, QR, motivos, alumnos ni ids ni nada de B, y su nombre no lleva el del entrenador', async () => {
    const identificadores = [esc.e1.id, esc.e2.id, esc.secretaria.id, esc.c1.id];
    const nombresEnElArchivo = [/quispe/i, /flores/i, /mario/i, /lucia/i];

    for (const consulta of ['', `?entrenadorId=${esc.e1.id}`]) {
      for (const ruta of [RUTA_R6_XLSX, RUTA_R6_PDF]) {
        const archivo = await ctx.http.get(`${ruta}${consulta}`, cookies().admin);

        expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
        const texto =
          ruta === RUTA_R6_XLSX
            ? textoDelLibro(await leerExcel(archivo.cuerpo))
            : extraerTextoPdf(archivo.cuerpo).texto;
        // Control: el archivo trae el reporte.
        expect(texto, `${ruta}: el reporte trae al entrenador`).toContain('Quispe');
        for (const secreto of [...prohibidos, ...DE_B, ...identificadores])
          expect(texto, `${ruta}${consulta}: «${secreto}»`).not.toContain(secreto);
        const disposicion = archivo.headers.get('content-disposition') ?? '';
        expect(disposicion, ruta).toContain('attachment');
        for (const nombre of nombresEnElArchivo) expect(disposicion, ruta).not.toMatch(nombre);
        for (const secreto of [...prohibidos, ...identificadores]) expect(disposicion, ruta).not.toContain(secreto);
      }
    }
  });
});
