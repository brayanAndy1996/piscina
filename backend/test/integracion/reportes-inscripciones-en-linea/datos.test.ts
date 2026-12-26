// spec: 044-reporte-inscripciones-en-linea (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { AHORA_033, filasDe, textoDeCelda } from '../../utilidades/reportes';
import { dniInventado } from '../../utilidades/usuarios';
import {
  abrirCaja044,
  abrirLibro044,
  type App044,
  crearApp044,
  entradasDelZip,
  exigirRutasDe044,
  filaPorNumero,
  halladosEnElZip,
  imagen,
  type InscripcionSembrada,
  MARCA_DE_METADATOS,
  reporteDe,
  rutaJson,
  rutaXlsx,
  sembrarInscripciones,
  textoDeFilaDeOperacion,
} from './utilidades';

// Criterio 10 (crítico; RNF-05, Ley 29733, P-2): salen los datos de la tabla y ninguno más, en la respuesta, en las celdas y dentro del `.xlsx` (nombres de las imágenes,
// propiedades, comentarios). Un dato corregido (042) sale como está hoy.

const APODERADO_DNI = dniInventado();

describe('044: qué datos salen y ninguno más (criterio 10)', () => {
  let ctx: App044;
  let e: EscenarioPagos;
  let cookie: string;
  let menor: InscripcionSembrada;
  let adulta: InscripcionSembrada;

  /** Todo lo sensible que se sembró: nada de esto puede salir. */
  const prohibidos = (): string[] => [
    'ASMA-MARCA-044',
    'ALERGIA-MARCA-044',
    'MEDICINA-MARCA-044',
    'SEGURO-MARCA-044',
    'Emergencio Contactado',
    '900111222',
    'O_POSITIVO',
    '2014-03-07',
    '07/03/2014',
    '1990-08-23',
    '23/08/1990',
    'correo-marca-044@ejemplo.test',
    'apoderada-marca-044@ejemplo.test',
    'Jr. Las Palmeras 4521',
    'PRIMARIA_4',
    APODERADO_DNI,
    'MADRE',
    '203.0.113.7',
    '198.51.100.9',
    MARCA_DE_METADATOS,
    // Con apoderado, el celular es el suyo: el de la alumna menor no sale.
    '911222333',
    'academias/',
    'comprobante-',
    'foto-',
    e.A.id,
    e.plan.id,
    e.adminA.id,
    e.adminA.dni,
    ...[menor, adulta].flatMap((s) => [
      s.alumnoId,
      s.pagoId,
      s.cobroId,
      s.solicitudId,
      s.matriculaIds[0] as string,
      s.codigo,
      s.token,
    ]),
  ];

  beforeAll(async () => {
    ctx = await crearApp044();
    e = await crearEscenarioDePagos();
    cookie = cookiesDePagos(e, AHORA_033).admin;
    const caja = await abrirCaja044(e.A.id, e.adminA.id, '2026-11-11');
    [menor, adulta] = (await sembrarInscripciones(
      { academiaId: e.A.id, planId: e.plan.id },
      [
        {
          caja,
          nombres: 'Lucero Fernanda',
          apellidos: 'Quispe Ccahuana',
          telefono: '911222333',
          fechaNacimiento: '2014-03-07',
          correo: 'correo-marca-044@ejemplo.test',
          direccion: 'Jr. Las Palmeras 4521',
          gradoColegio: 'PRIMARIA_4',
          ficha: {
            enfermedades: 'ASMA-MARCA-044',
            alergias: 'ALERGIA-MARCA-044',
            medicamentos: 'MEDICINA-MARCA-044',
            seguro: 'SEGURO-MARCA-044',
            contacto_emergencia_nombre: 'Emergencio Contactado',
            contacto_emergencia_telefono: '900111222',
          },
          apoderado: {
            nombres: 'Rosalinda',
            apellidos: 'Ccahuana Huillca',
            telefono: '955444333',
            dni: APODERADO_DNI,
            parentesco: 'MADRE',
            correo: 'apoderada-marca-044@ejemplo.test',
          },
          monto: '120.00',
          numeroOperacion: 'op-44 001',
          fechaOperacion: '2026-11-09',
          enviadoEn: enLima('2026-11-10', '18:25'),
          aprobadoEn: enLima('2026-11-11', '09:10'),
          voucher: await imagen(0),
          foto: await imagen(1),
        },
        {
          caja,
          nombres: 'Adela',
          apellidos: 'Paucar Vilca',
          telefono: '933555777',
          fechaNacimiento: '1990-08-23',
          metodo: 'TRANSFERENCIA',
          monto: '99.00',
          numeroOperacion: '00440002',
          fechaOperacion: '2026-11-11',
          enviadoPor: e.secretariaA.id,
          enviadoEn: enLima('2026-11-11', '08:00'),
          aprobadoEn: enLima('2026-11-11', '09:20'),
          voucher: await imagen(2),
          foto: await imagen(3),
        },
      ],
      ctx.almacen,
    )) as [InscripcionSembrada, InscripcionSembrada];
  });
  beforeEach(() => {
    exigirRutasDe044(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  it('criterio 10: cada fila de la respuesta lleva exactamente los datos de la tabla, con el celular del apoderado o, sin él, el del alumno', async () => {
    const reporte = reporteDe(await ctx.http.get(rutaJson(), cookie));

    const deLaMenor = filaPorNumero(reporte, 'op-44 001');
    const comun = { fecha: '2026-11-11', plan: 'Plan 3 por semana', conFoto: true };
    const periodo = { desde: '2026-11', hasta: '2026-11', cantidad: 1 };
    const verificadoPor = { nombres: e.adminA.nombres, apellidos: e.adminA.apellidos };
    expect({ ...deLaMenor, enviadoEn: new Date(deLaMenor.enviadoEn).toISOString() }).toEqual({
      ...comun,
      enviadoEn: enLima('2026-11-10', '18:25').toISOString(),
      alumno: { nombres: 'Lucero Fernanda', apellidos: 'Quispe Ccahuana' },
      dni: menor.dni,
      apoderado: { nombres: 'Rosalinda', apellidos: 'Ccahuana Huillca' },
      celular: '955444333',
      periodo,
      metodo: 'YAPE',
      numeroOperacion: 'op-44 001',
      fechaOperacion: '2026-11-09',
      monto: '120.00',
      comprobantePor: 'PERSONA',
      verificadoPor,
    });
    const deLaAdulta = filaPorNumero(reporte, '00440002');
    expect({ ...deLaAdulta, enviadoEn: new Date(deLaAdulta.enviadoEn).toISOString() }).toEqual({
      ...comun,
      enviadoEn: enLima('2026-11-11', '08:00').toISOString(),
      alumno: { nombres: 'Adela', apellidos: 'Paucar Vilca' },
      dni: adulta.dni,
      apoderado: null,
      celular: '933555777',
      periodo,
      metodo: 'TRANSFERENCIA',
      numeroOperacion: '00440002',
      fechaOperacion: '2026-11-11',
      monto: '99.00',
      comprobantePor: 'RECEPCION',
      verificadoPor,
    });
  });

  it('criterio 10: la respuesta no lleva nada sensible, ni ids ni claves', async () => {
    const respuesta = await ctx.http.get(rutaJson(), cookie);

    reporteDe(respuesta);
    expect(prohibidos().filter((valor) => respuesta.texto.includes(valor))).toEqual([]);
  });

  it('criterio 10: cada fila del Excel lleva las mismas columnas que la respuesta', async () => {
    const { hoja } = await abrirLibro044(await ctx.http.get(rutaXlsx(), cookie));

    const deLaMenor = textoDeFilaDeOperacion(hoja, 'op-44 001');
    for (const dato of [
      '2026-11-11', // la fecha de la caja
      '2026-11-10T18:25', // cuándo se envió, en hora de Lima
      '2026-11-09', // la fecha de la operación
      'Lucero Fernanda',
      'Quispe Ccahuana',
      menor.dni,
      'Rosalinda',
      'Ccahuana Huillca',
      '955444333',
      'Plan 3 por semana',
      '120',
      'La persona',
      e.adminA.apellidos,
    ])
      expect(deLaMenor, dato).toContain(dato);
    expect(deLaMenor).toMatch(/yape/i);
    expect(deLaMenor).toMatch(/noviembre de 2026/i);
    expect(deLaMenor, 'con apoderado, el celular es el suyo').not.toContain('911222333');
    const deLaAdulta = textoDeFilaDeOperacion(hoja, '00440002');
    for (const dato of ['Adela', 'Paucar Vilca', adulta.dni, '933555777', '99', 'Recepción'])
      expect(deLaAdulta, dato).toContain(dato);
    expect(deLaAdulta).toMatch(/transferencia/i);
  });

  it('criterio 10: ni las celdas ni el .xlsx por dentro (nombres, propiedades, comentarios, imágenes) llevan nada de más', async () => {
    const respuesta = await ctx.http.get(rutaXlsx(), cookie);
    const { libro, hoja } = await abrirLibro044(respuesta);

    const entradas = await entradasDelZip(respuesta.cuerpo);
    expect(entradas.filter((x) => x.nombre.startsWith('xl/media/') && x.contenido.length > 0)).toHaveLength(4);
    expect(halladosEnElZip(entradas, prohibidos())).toEqual([]);
    expect(entradas.map((x) => x.nombre).filter((nombre) => /comment|custom/i.test(nombre))).toEqual([]);
    expect([libro.creator, libro.lastModifiedBy]).toEqual(['AquaGestión', 'AquaGestión']);
    const textos: string[] = [];
    for (const fila of filasDe(hoja))
      for (const celda of fila.celdas) {
        if (celda.valor instanceof Date)
          expect(celda.valor.toISOString().slice(0, 4), 'ninguna fecha de nacimiento').toBe('2026');
        else textos.push(textoDeCelda(celda.valor));
      }
    // El aviso del criterio 15 habla de «menores de edad»: no es un dato de nadie.
    expect(textos.filter((texto) => !texto.includes('menores de edad')).join('\n')).not.toMatch(
      /nacimiento|\bedad\b|correo|direcci[oó]n|colegio|parentesco|emergencia|m[eé]dic|sangre|alergia/i,
    );
  });

  it('criterio 10: un dato corregido sale como está hoy', async () => {
    const cambiar = (sql: string, valores: unknown[]) =>
      ejecutarComo('propietario', sql, valores, { academiaId: e.A.id });
    await cambiar(`UPDATE alumnos SET apellidos = 'Corregida Hoy' WHERE academia_id = $1::uuid AND id = $2::uuid`, [
      e.A.id,
      menor.alumnoId,
    ]);
    await cambiar(
      `UPDATE apoderados SET telefono = '944000111' WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
      [e.A.id, menor.alumnoId],
    );
    await cambiar(`UPDATE alumnos SET telefono = '944000222' WHERE academia_id = $1::uuid AND id = $2::uuid`, [
      e.A.id,
      adulta.alumnoId,
    ]);

    const reporte = reporteDe(await ctx.http.get(rutaJson(), cookie));
    const { hoja } = await abrirLibro044(await ctx.http.get(rutaXlsx(), cookie));

    expect(filaPorNumero(reporte, 'op-44 001').alumno.apellidos).toBe('Corregida Hoy');
    expect(filaPorNumero(reporte, 'op-44 001').celular).toBe('944000111');
    expect(filaPorNumero(reporte, '00440002').celular).toBe('944000222');
    expect(textoDeFilaDeOperacion(hoja, 'op-44 001')).toContain('Corregida Hoy');
    expect(textoDeFilaDeOperacion(hoja, 'op-44 001')).toContain('944000111');
    expect(textoDeFilaDeOperacion(hoja, 'op-44 001')).not.toContain('Quispe Ccahuana');
  });
});
