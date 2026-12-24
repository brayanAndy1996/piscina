// spec: 033-reportes-dinero (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterio 13; D-43 punto 13): `codigos` pasa a `ajustadores` en las opciones.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { crearAlumnoSolo } from '../../utilidades/inscripciones';
import { extraerTextoPdf } from '../../utilidades/pdf';
import {
  type AppReportes,
  AHORA_033,
  claves,
  crearAppReportes,
  cuerpoJson,
  exigirRutasDeReportes,
  ingreso,
  leerExcel,
  RANGO_DE_NOVIEMBRE,
  rutaDe,
  sembrarCajasDe,
  sembrarReportes,
  textoDelLibro,
} from '../../utilidades/reportes';

// Criterio 9 (crítico; RNF-05, Ley 29733, D-35): sin datos personales sensibles. Las respuestas cumplen su esquema estricto. De un alumno o cliente solo llevan nombres y apellidos; de una persona del personal, nombres y apellidos. No llevan
// DNI (P3), fecha de nacimiento, edad, sexo, correo, teléfono, dirección, datos médicos, datos del apoderado, contacto de emergencia, IP, clave o imagen del comprobante, token de seguimiento ni el número de operación normalizado. Los archivos
// llevan solo lo que lleva el JSON, sin ids internos (criterio 35).
// Lecturas elegidas: (1) el sembrado de A trae un alumno con valores sensibles reconocibles (DNI, teléfono, correo, dirección y fecha de nacimiento) con un cobro en Yape; la prueba busca esos valores, los DNI de todas las personas y las claves de
// los comprobantes en cada respuesta y en cada archivo; (2) «esquema estricto» se prueba con las claves exactas de cada objeto (la sección «Contrato» de `spec.md`) y con que ninguna clave, a ninguna profundidad, nombre un dato sensible;
// (3) el número de operación que la persona escribió sí viaja en R2 (es un dato del cobro), no así su forma normalizada, que no tiene clave propia; (4) el sembrado de R8, que tiene comprobantes e IP, es de la 033b.

const CLAVE_SENSIBLE =
  /dni|nacimiento|edad|sexo|correo|telefono|direccion|medic|alergia|apoderado|emergencia|^ip|ip_?origen|clave|comprobante|token|normalizado|password|contrasena|seguro/i;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const clavesDeTodoElArbol = (valor: unknown, acumulado = new Set<string>()): Set<string> => {
  if (Array.isArray(valor)) for (const item of valor) clavesDeTodoElArbol(item, acumulado);
  else if (valor !== null && typeof valor === 'object') {
    for (const [clave, interior] of Object.entries(valor)) {
      acumulado.add(clave);
      clavesDeTodoElArbol(interior, acumulado);
    }
  }
  return acumulado;
};

describe('los reportes no llevan datos personales sensibles (criterio 9)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let sensibles: string[];

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    await sembrarReportes(e);
    cookies = cookiesDePagos(e, AHORA_033);
    const id = await crearAlumnoSolo(e.A.id, {
      nombres: 'Sensible',
      apellidos: 'Reservado',
      dni: '47123456',
      telefono: '987654321',
      correo: 'secreto.alumno@correo.test',
      direccion: 'Jr. Reservado 456 Dpto 7',
      fecha_nacimiento: '2011-02-03',
    });
    await sembrarCajasDe(e.A.id, { id, nombres: 'Sensible', apellidos: 'Reservado', dni: '47123456' }, [
      {
        clave: 'SENSIBLE',
        persona: e.adminA2.id,
        fecha: '2026-11-06',
        abiertaA: '08:00',
        ingresos: [ingreso('25.25', 'YAPE', 'MENSUALIDAD'), ingreso('26.26', 'TRANSFERENCIA', 'INSCRIPCION')],
        cierre: { por: e.adminA2.id },
      },
    ]);
    const filas = await ejecutarComo(
      'propietario',
      `SELECT dni, telefono, correo, direccion, to_char(fecha_nacimiento, 'YYYY-MM-DD') AS nacimiento FROM alumnos WHERE academia_id = $1::uuid`,
      [e.A.id],
      { academiaId: e.A.id },
    );
    const comprobantes = await ejecutarComo(
      'propietario',
      `SELECT comprobante_clave FROM pagos WHERE academia_id = $1::uuid AND comprobante_clave IS NOT NULL`,
      [e.A.id],
      { academiaId: e.A.id },
    );
    const delAlumno = (
      filas.rows as {
        dni: string;
        telefono: string;
        correo: string | null;
        direccion: string | null;
        nacimiento: string;
      }[]
    ).flatMap((fila) => [
      fila.dni,
      fila.telefono,
      fila.correo,
      fila.direccion,
      fila.nacimiento,
      fila.nacimiento.split('-').reverse().join('/'),
    ]);
    sensibles = [
      ...(delAlumno.filter((valor) => valor !== null && valor !== '') as string[]),
      ...(comprobantes.rows as { comprobante_clave: string }[]).map((fila) => fila.comprobante_clave),
      ...[e.adminA, e.adminA2, e.secretariaA, e.secretariaA2, e.entrenadorA, e.alumnoA].map((usuario) => usuario.dni),
      '203.0.113.7',
    ];
  });
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const lectores = () =>
    [
      ['AD', cookies.admin],
      ['S', cookies.secretaria],
    ] as const;

  it('el escenario es válido: hay un alumno con DNI, teléfono, correo, dirección y fecha de nacimiento reconocibles, y su cobro en Yape y en transferencia entra a un reporte', async () => {
    const r2 = cuerpoJson(await ctx.http.get(rutaDe('ingresos-diarios', undefined, RANGO_DE_NOVIEMBRE), cookies.admin));

    expect(sensibles).toEqual(
      expect.arrayContaining(['47123456', '987654321', 'secreto.alumno@correo.test', '2011-02-03', '03/02/2011']),
    );
    const delAlumno = (r2['cobros'] as Objeto[]).filter(
      (cobro) => (cobro['alumno'] as Objeto | null)?.['apellidos'] === 'Reservado',
    );
    expect(delAlumno).toHaveLength(2);
  });

  it('criterio 9: ninguna respuesta JSON (R1, R2, R3 y opciones, de AD y de S) contiene un valor sensible, y ninguna clave, a ninguna profundidad, nombra un dato sensible', async () => {
    for (const [nombre, cookie] of lectores()) {
      for (const ruta of [
        rutaDe('ingresos', undefined, RANGO_DE_NOVIEMBRE),
        rutaDe('ingresos-diarios', undefined, RANGO_DE_NOVIEMBRE),
        rutaDe('cierres-caja', undefined, RANGO_DE_NOVIEMBRE),
        rutaDe('opciones'),
      ]) {
        const respuesta = await ctx.http.get(ruta, cookie);

        expect(respuesta.status, `${nombre} ${ruta}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
        for (const valor of sensibles) expect(respuesta.texto, `${nombre} ${ruta}: «${valor}»`).not.toContain(valor);
        for (const clave of clavesDeTodoElArbol(respuesta.body))
          expect(clave, `${nombre} ${ruta}: una clave sensible`).not.toMatch(CLAVE_SENSIBLE);
      }
    }
  });

  it('criterio 9: del alumno y de la persona de cada cobro solo viajan nombres y apellidos', async () => {
    const r2 = cuerpoJson(await ctx.http.get(rutaDe('ingresos-diarios', undefined, RANGO_DE_NOVIEMBRE), cookies.admin));

    const cobros = r2['cobros'] as Objeto[];
    expect(cobros.length).toBeGreaterThan(0);
    for (const cobro of cobros) {
      expect(claves(cobro['persona'])).toEqual(['apellidos', 'nombres']);
      if (cobro['alumno'] !== null) expect(claves(cobro['alumno'])).toEqual(['apellidos', 'nombres']);
    }
    const delSensible = cobros.find(
      (cobro) => (cobro['alumno'] as Objeto | null)?.['apellidos'] === 'Reservado',
    ) as Objeto;
    expect(delSensible['alumno']).toEqual({ nombres: 'Sensible', apellidos: 'Reservado' });
  });

  it('criterio 9: de quien cerró una caja en R3 solo viajan nombres y apellidos; y las opciones traen, de cada persona, solo id, nombres y apellidos, de cada plan id, nombre y si está activo, y los códigos como texto', async () => {
    const r3 = cuerpoJson(await ctx.http.get(rutaDe('cierres-caja', undefined, RANGO_DE_NOVIEMBRE), cookies.admin));
    const opciones = cuerpoJson(await ctx.http.get(rutaDe('opciones'), cookies.admin));

    for (const caja of r3['cajas'] as Objeto[]) {
      expect(claves(caja['persona'])).toEqual(['apellidos', 'nombres']);
      if (caja['cierre'] !== null)
        expect(claves((caja['cierre'] as Objeto)['cerradoPor'])).toEqual(['apellidos', 'nombres']);
    }
    for (const persona of opciones['personas'] as Objeto[])
      expect(claves(persona)).toEqual(['apellidos', 'id', 'nombres']);
    for (const entrenador of opciones['entrenadores'] as Objeto[])
      expect(claves(entrenador)).toEqual(['apellidos', 'id', 'nombres']);
    for (const plan of opciones['planes'] as Objeto[]) expect(claves(plan)).toEqual(['activo', 'id', 'nombre']);
    for (const persona of opciones['ajustadores'] as Objeto[])
      expect(claves(persona)).toEqual(['apellidos', 'id', 'nombres']);
  });

  it('criterio 9: el número de operación que escribió la persona viaja en R2 en un Yape y en una transferencia, y en efectivo es null; no hay ninguna otra clave de número de operación', async () => {
    const r2 = cuerpoJson(await ctx.http.get(rutaDe('ingresos-diarios', undefined, RANGO_DE_NOVIEMBRE), cookies.admin));

    for (const cobro of r2['cobros'] as Objeto[]) {
      if (cobro['metodo'] === 'EFECTIVO') expect(cobro['numeroOperacion']).toBeNull();
      else expect(typeof cobro['numeroOperacion']).toBe('string');
      expect(Object.keys(cobro).filter((clave) => /operacion/i.test(clave))).toEqual(['numeroOperacion']);
    }
  });

  it('criterios 9 y 35: ni el Excel ni el PDF de R1, R2 y R3 (de AD y de S) contienen un valor sensible ni un id interno', async () => {
    for (const [nombre, cookie] of lectores()) {
      for (const reporte of ['ingresos', 'ingresos-diarios', 'cierres-caja']) {
        const excel = await ctx.http.get(rutaDe(reporte, 'xlsx', RANGO_DE_NOVIEMBRE), cookie);
        const pdf = await ctx.http.get(rutaDe(reporte, 'pdf', RANGO_DE_NOVIEMBRE), cookie);

        expect(excel.status, `${nombre} ${reporte}.xlsx: ${excel.texto.slice(0, 200)}`).toBe(200);
        expect(pdf.status, `${nombre} ${reporte}.pdf: ${pdf.texto.slice(0, 200)}`).toBe(200);
        const textoDelExcel = textoDelLibro(await leerExcel(excel.cuerpo));
        const textoDelPdf = extraerTextoPdf(pdf.cuerpo).texto;
        for (const valor of sensibles) {
          expect(textoDelExcel, `${nombre} ${reporte}.xlsx: «${valor}»`).not.toContain(valor);
          expect(textoDelPdf, `${nombre} ${reporte}.pdf: «${valor}»`).not.toContain(valor);
        }
        expect(textoDelExcel, `${nombre} ${reporte}.xlsx: un id`).not.toMatch(UUID);
        expect(textoDelPdf, `${nombre} ${reporte}.pdf: un id`).not.toMatch(UUID);
      }
    }
  });
});
