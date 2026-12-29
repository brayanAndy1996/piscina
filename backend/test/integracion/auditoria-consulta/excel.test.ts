// spec: 036-auditoria-avanzada (pruebas protegidas)
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { generarExcelDeReporte } from '../../../src/modulos/reportes/exportacion/excel';
import { ejecutarComo } from '../../utilidades/base-datos';
import { IP_LOCAL } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  type AppReportes,
  codigoDe,
  crearAppReportes,
  GeneradorQueAnota,
  type RespuestaReporte,
} from '../../utilidades/reportes';
import { actualizarUsuario, crearUsuarioDePrueba } from '../../utilidades/usuarios';
import { entradasDelZip, halladosEnElZip } from '../reportes-inscripciones-en-linea/utilidades';
import { OPERACIONES } from './catalogo-de-la-spec';
import {
  AHORA_036,
  cerrarApp036,
  cookieDe,
  crearApp036,
  crearEscenario036,
  type Detalle,
  detalle,
  enLima,
  type Escenario036,
  exigirRutas036,
  IP_036,
  listaDe,
  MARZO,
  PATRON_UUID,
  pedirAuditoria,
  sembrar,
  sinCodigosNiIds,
  sql,
  todasLasFilas,
} from './utilidades';
import {
  ACCION_DESCARGA_AUDITORIA,
  AVISO_DEL_ARCHIVO,
  enHoraDeLima,
  exigirRutaXlsx,
  type FilaDelExcel,
  leerHoja,
  rutaXlsx,
  SIN_DATOS,
} from './utilidades-036b';

// Criterio 26 (crítico, RNF-05): qué lleva el archivo; 12 a 16 también dentro del `.xlsx` descomprimido. Criterio 27 (crítico, RNF-11): dice lo mismo que la
// pantalla. Criterio 28 (crítico, P-3, RNF-06): tope de 5 000, y el registro solo cuando el archivo se entrega.
//
// Lo que fija y la spec no dice: diez columnas en el orden del criterio 26, con fecha y hora en una; «Antes» junta `dato: valor` de los datos con
// «antes» y «Después» el de todos, con «; » y en el orden del detalle; celda vacía si no hay nada; un nombre inactivo lleva «(inactivo)».

let ctx: AppReportes | undefined;
let e: Escenario036;
const app = (): AppReportes => ctx!;
const admin = (): string => cookieDe(e.adminA);

beforeAll(async () => {
  ctx = await crearApp036();
});
afterAll(async () => {
  await cerrarApp036(ctx);
});
beforeEach(async () => {
  await quitarFallo();
  e = await crearEscenario036();
});
afterEach(async () => {
  await quitarFallo();
});

const quitarFallo = () => ejecutarComo('propietario', 'DROP FUNCTION IF EXISTS public.zz_fallo_036x() CASCADE');
const descargas = (academiaId = e.A.id) => leerAuditoriaDeAcademia(academiaId, ACCION_DESCARGA_AUDITORIA);

async function descargar(consulta = MARZO, cookie = admin()): Promise<RespuestaReporte> {
  exigirRutaXlsx(app().app);
  const r = await app().http.get(rutaXlsx(consulta), cookie);
  expect(r.status, r.texto.slice(0, 300)).toBe(200);
  return r;
}
const hojaDe = async (consulta = MARZO) => leerHoja((await descargar(consulta)).cuerpo);

const registrar = (accion: string, datos: Partial<Parameters<typeof sembrar>[0]> = {}): Promise<string> =>
  sembrar({ academiaId: e.A.id, accion, actorId: e.adminA.id, ...datos });

/** Registros de muchas clases, para que el archivo tenga de todo. */
async function sembrarVariado(): Promise<void> {
  const { x } = e;
  await registrar('MATRICULA_MONTO_AJUSTADO', {
    fechaHora: enLima('2027-03-08', '10:15:00.000'),
    entidad: 'cobro',
    entidadId: x.cobroId,
    motivo: 'Descuento por hermanos',
    antes: { montoAjustado: null, total: '120.00' },
    despues: { montoAjustado: '100.00', total: '100.00' },
  });
  await registrar('PAGO_RECHAZADO', {
    entidad: 'pago',
    entidadId: x.pagoId,
    motivo: '=HYPERLINK("http://ejemplo.test","pulsa")',
    antes: { estado: 'PENDIENTE_VERIFICACION' },
    despues: { estado: 'RECHAZADO' },
  });
  await registrar('PAGO_APROBADO', {
    actorId: e.secretariaA.id,
    entidad: 'pago',
    entidadId: x.pagoId,
    antes: { estado: 'PENDIENTE_VERIFICACION' },
    despues: {
      estado: 'CONFIRMADO',
      numeroTicket: 16,
      cobroId: x.cobroId,
      periodo: { desde: '2027-03', hasta: '2027-03', cantidad: 1 },
    },
  });
  await registrar('MATRICULA_HORARIO_CAMBIADO', {
    actorId: e.secretariaA.id,
    entidad: 'matricula',
    entidadId: x.matriculaId,
    motivo: 'CanarioMotivoDePantalla',
    antes: { horario: [{ diaSemana: 1, horaInicio: '18:00', nivel: 'BASICO' }] },
    despues: { horario: [{ diaSemana: 2, horaInicio: '19:00', nivel: 'BASICO' }] },
  });
  await registrar('COMENTARIO_RECHAZADO', {
    entidad: 'comentario_alumno',
    entidadId: x.comentarioId,
    motivo: 'CanarioMotivoReservado',
    antes: { estado: 'PENDIENTE' },
    despues: { estado: 'RECHAZADA', alumnoId: x.alumnoId, entrenadorId: e.entrenadorA.id },
  });
  await registrar('CAJA_ABIERTA', {
    actorTipo: 'SISTEMA',
    actorId: null,
    entidad: 'caja',
    entidadId: e.cajaId,
    motivo: 'CanarioMotivoSinColumna',
    despues: { fecha: '2027-03-08', montoInicial: '50.00' },
  });
  await registrar('SOLICITUD_INSCRIPCION_CREADA', {
    actorTipo: 'PUBLICO',
    actorId: null,
    entidad: 'solicitud_inscripcion',
    entidadId: x.solicitudId,
  });
  await registrar('USUARIO_CLAVE_RESTABLECIDA', {
    actorTipo: 'SUPERADMIN',
    actorId: e.superadmin.id,
    entidad: 'usuario',
    entidadId: e.secretariaA.id,
  });
  await registrar('OPERACION_INVENTADA', {
    motivo: 'CanarioMotivoInventado',
    despues: { nombre: 'CanarioDesconocido' },
  });
  await registrar('CAJA_INGRESO_REGISTRADO', {
    entidad: 'movimiento_caja',
    entidadId: randomUUID(),
    despues: { monto: 'no es un monto', metodo: 'EFECTIVO' },
  });
  await registrar('PLAN_ELIMINADO', {
    entidad: 'plan',
    entidadId: randomUUID(),
    antes: { nombre: 'Plan de verano', precio: '90.00' },
  });
  await registrar('ALUMNO_DATOS_EDITADOS', {
    actorId: e.secretariaA.id,
    entidad: 'alumno',
    entidadId: x.alumnoId,
    despues: {
      campos: ['fichaMedica.alergias', 'alumno.dni'],
      sesionesCerradas: true,
      pasaASerMenor: false,
      consentimientos: [],
    },
  });
}

/** Cómo debe verse en el Excel una fila de la pantalla, a partir de su detalle (criterio 27). */
function filaEsperada(d: Detalle): FilaDelExcel {
  const conMarca = (nombre: string, inactivo: boolean): string =>
    inactivo ? `${nombre.replace(/ \(inactivo\)$/, '')} (inactivo)` : nombre;
  const contrato = OPERACIONES.find((o) => o.nombre === d.operacion);
  const motivo =
    d.motivo === null
      ? ''
      : !d.motivo.visible
        ? 'No se muestra'
        : contrato?.motivo === 'SI'
          ? d.motivo.texto
          : 'Ver en el sistema';
  return {
    fechaHora: enHoraDeLima(d.fechaHora),
    quien: conMarca(d.quien.nombre, d.quien.inactivo),
    rol: d.quien.rol ?? '',
    tipo: d.tipo,
    operacion: d.operacion,
    sobre: d.sobre ?? '',
    alumno: d.alumno ? conMarca(`${d.alumno.nombres} ${d.alumno.apellidos}`, d.alumno.inactivo) : '',
    antes: d.datos
      .filter((x) => x.antes !== undefined)
      .map((x) => `${x.dato}: ${x.antes}`)
      .join('; '),
    despues: d.datos.map((x) => `${x.dato}: ${x.despues}`).join('; '),
    motivo,
  };
}

/** Lo que la pantalla dice con estos filtros: todas las páginas de la lista y el detalle de cada fila, en su orden. */
async function esperadoDeLaPantalla(consulta: string): Promise<FilaDelExcel[]> {
  const filas = await todasLasFilas(app(), admin(), consulta);
  const esperadas: FilaDelExcel[] = [];
  for (const fila of filas) esperadas.push(filaEsperada(await detalle(app(), admin(), fila.id)));
  return esperadas;
}

describe('criterio 27: dice lo mismo que la pantalla', () => {
  it('las filas son las de todas las páginas de la lista, en el mismo orden, y cada una dice lo mismo que su detalle, con cualquier filtro', async () => {
    exigirRutas036(app().app);
    await sembrarVariado();
    // Más de una página, con varios en el mismo instante.
    await sql(
      e.A.id,
      `INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, actor_id, accion, entidad, entidad_id, ip)
       SELECT gen_random_uuid(), $1::uuid, $2::timestamptz, 'USUARIO', $3::uuid, 'USUARIO_CLAVE_CAMBIADA', 'usuario', $4, '192.0.2.10'
         FROM generate_series(1, 55) AS g`,
      [e.A.id, enLima('2027-03-05'), e.adminA.id, e.adminA.id],
    );
    await actualizarUsuario(e.A.id, e.secretariaA.id, { estado: 'INACTIVO' });
    await sql(e.A.id, "UPDATE alumnos SET estado = 'INACTIVO' WHERE id = $1::uuid", [e.x.alumnoId]);

    for (const consulta of [
      MARZO,
      `${MARZO}&tipo=PAGOS`,
      `${MARZO}&tipo=OTRAS`,
      `${MARZO}&quien=${e.secretariaA.id}`,
      `${MARZO}&quien=SISTEMA`,
      `${MARZO}&alumnoId=${e.x.alumnoId}`,
      `${MARZO}&alumnoId=${e.x.alumnoId}&quien=${e.secretariaA.id}&tipo=PAGOS`,
      'desde=2027-03-06&hasta=2027-03-08',
    ]) {
      const pantalla = await esperadoDeLaPantalla(consulta);
      expect(pantalla.length, `${consulta}: no pasa en vacío`).toBeGreaterThan(0);
      if (consulta === MARZO) expect(pantalla.length).toBeGreaterThan(50);
      const { filas } = await hojaDe(consulta);
      expect(filas, consulta).toEqual(pantalla);
    }
  });

  it('criterio 26: «Antes» y «Después» juntan los datos y el motivo sale solo con «Sí», «Pantalla» o «No» como dice la spec', async () => {
    await sembrarVariado();

    const { filas, formulas } = await hojaDe();

    const ajuste = filas.find((f) => f.operacion === 'Ajustó el monto de un cobro')!;
    expect(ajuste).toMatchObject({ motivo: 'Descuento por hermanos', tipo: 'Ajustes de monto', quien: 'Rosa Alvarez' });
    expect(ajuste.fechaHora).toBe('08/03/2027 10:15');
    expect(ajuste.antes).toBe('Monto ajustado: Sin ajuste; Total: S/ 120.00');
    expect(ajuste.despues).toBe('Monto ajustado: S/ 100.00; Total: S/ 100.00');
    expect(filas.find((f) => f.operacion === 'Cambió el horario de un alumno')!.motivo).toBe('Ver en el sistema');
    expect(filas.find((f) => f.operacion === 'Rechazó un comentario')!.motivo).toBe('No se muestra');
    expect(filas.find((f) => f.operacion === 'Abrió la caja')!.motivo).toBe('');
    // Un texto que empieza con `=` es texto.
    expect(filas.find((f) => f.operacion === 'Rechazó un pago')!.motivo).toBe(
      '=HYPERLINK("http://ejemplo.test","pulsa")',
    );
    expect(formulas).toBe(0);
  });

  it('un nombre que empieza con `=` es texto, no una fórmula', async () => {
    await sql(e.A.id, "UPDATE alumnos SET nombres = '=1+1' WHERE id = $1::uuid", [e.x.alumnoId]);
    await registrar('NIVEL_CAMBIADO', {
      entidad: 'alumno',
      entidadId: e.x.alumnoId,
      antes: { nivel: 'BASICO' },
      despues: { nivel: 'INTERMEDIO' },
    });

    const r = await descargar();
    const { filas, formulas } = await leerHoja(r.cuerpo);

    expect(filas[0]!.alumno).toBe('=1+1 Huaman');
    expect(formulas).toBe(0);
    const hojas = (await entradasDelZip(r.cuerpo)).filter((z) => /^xl\/worksheets\/.*\.xml$/.test(z.nombre));
    expect(hojas.filter((z) => /<f[\s>/]/.test(z.texto))).toEqual([]);
  });

  it('el archivo dice lo mismo con el proceso en otra zona horaria', async () => {
    await registrar('CAJA_ABIERTA', { fechaHora: enLima('2027-03-07', '23:59:59.999'), entidad: 'caja' });
    await registrar('CAJA_ABIERTA', { fechaHora: enLima('2027-03-08', '00:00:00.000'), entidad: 'caja' });
    const tzOriginal = process.env['TZ'];
    try {
      for (const zona of ['UTC', 'Asia/Tokyo']) {
        process.env['TZ'] = zona;
        const { filas } = await hojaDe();
        // La primera descarga queda registrada (criterio 28) y sale en la segunda: aquí solo se comparan las dos cajas.
        expect(
          filas.filter((f) => f.operacion !== 'Descargó la auditoría').map((f) => f.fechaHora),
          zona,
        ).toEqual(['08/03/2027 00:00', '07/03/2027 23:59']);
      }
    } finally {
      if (tzOriginal === undefined) delete process.env['TZ'];
      else process.env['TZ'] = tzOriginal;
    }
  });
});

describe('criterios 25 a 27: la hoja, el encabezado y el nombre del archivo', () => {
  it('una hoja «Auditoría», con fechas, filtros en palabras, quién lo generó y el aviso; nombre y tipo del archivo', async () => {
    await sembrarVariado();

    const r = await descargar(`${MARZO}&tipo=PAGOS&quien=${e.secretariaA.id}&alumnoId=${e.x.alumnoId}`);

    expect(r.headers.get('content-disposition')).toBe(
      'attachment; filename="academia-a-auditoria-2027-03-01-al-2027-03-08.xlsx"',
    );
    expect(r.headers.get('content-type')).toContain('spreadsheetml');
    expect(r.cacheControl).toBe('no-store');
    const { nombresDeHojas, encabezado, filas } = await leerHoja(r.cuerpo);
    expect(nombresDeHojas).toEqual(['Auditoría']);
    for (const texto of [
      '01/03/2027',
      '08/03/2027',
      'Pagos',
      'Lucia Benites',
      'Camila Huaman',
      'Rosa Alvarez',
      AVISO_DEL_ARCHIVO,
    ]) {
      expect(encabezado, texto).toContain(texto);
    }
    expect(filas.length).toBeGreaterThan(0);
    expect(encabezado.match(PATRON_UUID) ?? []).toEqual([]);
    expect(encabezado).not.toContain('PAGOS');
  });

  it.each([
    ['WEB', 'Persona desde la web'],
    ['AQUAGESTION', 'AquaGestión'],
    ['SISTEMA', 'Sistema'],
  ])('el filtro «quien=%s» sale en el encabezado como «%s»', async (quien, nombre) => {
    const { encabezado } = await hojaDe(`${MARZO}&quien=${quien}`);

    expect(encabezado).toContain(nombre);
    expect(encabezado).not.toContain(quien === 'WEB' ? 'WEB' : quien === 'SISTEMA' ? 'SISTEMA' : 'AQUAGESTION');
  });

  it('sin parámetros, del día 1 del mes a hoy', async () => {
    const r = await descargar('');

    expect(r.headers.get('content-disposition')).toContain('academia-a-auditoria-2027-03-01-al-2027-03-08.xlsx');
  });

  it('sin registros, el archivo sale con «Sin datos en el periodo»', async () => {
    const { filas, texto, encabezado } = await hojaDe('desde=2027-01-01&hasta=2027-01-31');

    expect(filas).toEqual([]);
    expect(texto).toContain(SIN_DATOS);
    expect(encabezado).toContain(AVISO_DEL_ARCHIVO);
  });

  it('no hay PDF', async () => {
    exigirRutaXlsx(app().app);
    expect((await app().http.get('/api/auditoria/pdf', admin())).status).toBe(404);
  });
});

describe('criterios 12 a 16 y 26: lo que nunca sale, dentro del `.xlsx` descomprimido', () => {
  it('ni DNI, códigos, claves, salud, textos, ids, IP, datos anteriores, motivos reservados ni nada de otra academia', async () => {
    const { x } = e;
    const token = randomBytes(32).toString('base64url');
    const huella = 'c0ffee'.repeat(10) + 'abcd';
    await sql(
      e.A.id,
      `UPDATE fichas_medicas SET alergias = 'CanarioFichaAlergia', enfermedades = 'CanarioFichaEnfermedad', medicamentos = 'CanarioFichaMedicamento',
                                 seguro = 'CanarioFichaSeguro' WHERE alumno_id = $1::uuid`,
      [x.alumnoId],
    );
    await sql(e.A.id, 'UPDATE alumnos SET qr_token = $2, qr_generado_en = now() WHERE id = $1::uuid', [
      x.alumnoId,
      token,
    ]);
    await sembrarVariado();
    await registrar('USUARIO_CREADO', {
      entidad: 'usuario',
      entidadId: e.secretariaA.id,
      despues: {
        id: e.secretariaA.id,
        dni: e.secretariaA.dni,
        nombres: 'CanarioNombreViejo',
        rol: 'SECRETARIA',
        estado: 'ACTIVO',
        claveHash: '$argon2id$CanarioHash',
      },
    });
    await registrar('SOLICITUD_INSCRIPCION_CREADA', {
      entidad: 'solicitud_inscripcion',
      entidadId: x.solicitudId,
      despues: { codigo: x.codigo, tokenSeguimiento: 'CanarioTokenDeSeguimiento', planId: e.planId },
    });
    await registrar('CARNET_QR_REGENERADO', {
      entidad: 'alumno',
      entidadId: x.alumnoId,
      motivo: 'CanarioMotivoQr',
      antes: { qrGeneradoEn: null, qrToken: token },
      despues: { qrGeneradoEn: '2027-03-08T15:00:00.000Z', qrToken: token },
    });
    await registrar('QR_YAPE_ACTUALIZADO', {
      entidad: 'qr_yape_academia',
      entidadId: e.A.id,
      antes: { tieneQr: false },
      despues: { tieneQr: true, ancho: 15971597, alto: 15831583, sha256: huella, clave: 'CanarioClaveDelQr.png' },
    });
    await registrar('COMENTARIO_CONFIRMADO', {
      entidad: 'comentario_alumno',
      entidadId: x.comentarioId,
      antes: { estado: 'PENDIENTE', texto: 'CanarioTextoAntes' },
      despues: { estado: 'CONFIRMADA', alumnoId: x.alumnoId, texto: 'CanarioTextoComentario' },
    });
    const edicion = await registrar('ALUMNO_DATOS_EDITADOS', {
      entidad: 'alumno',
      entidadId: x.alumnoId,
      despues: {
        campos: ['fichaMedica.alergias', 'alumno.telefono'],
        sesionesCerradas: false,
        pasaASerMenor: false,
        consentimientos: [],
        dni: x.dni,
        datoFuturo: 'CanarioValorFuturo',
      },
    });
    await sql(
      e.A.id,
      `INSERT INTO cambios_datos_alumno (id, academia_id, auditoria_id, alumno_id, valores_antes, valores_despues, creado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, '{"fichaMedica.alergias": "CanarioValorAntes", "alumno.telefono": "913579135"}',
               '{"fichaMedica.alergias": "CanarioValorDespues", "alumno.telefono": "924680246"}', now())`,
      [randomUUID(), e.A.id, edicion, x.alumnoId],
    );
    const apoderadoDni = '70707070';
    await sql(
      e.A.id,
      `INSERT INTO apoderados (alumno_id, academia_id, nombres, apellidos, dni, telefono, parentesco, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, 'Apoderada', 'De Camila', $3, '955123456', 'MADRE', now(), now()) ON CONFLICT DO NOTHING`,
      [x.alumnoId, e.A.id, apoderadoDni],
    );
    // Lo de B: nada de ello puede salir.
    const [idDeB] = [
      await sembrar({
        academiaId: e.B.id,
        accion: 'MATRICULA_MONTO_AJUSTADO',
        actorId: e.adminB.id,
        motivo: 'CanarioMotivoDeB',
        antes: { total: '987.65' },
        despues: { total: '876.54' },
      }),
    ];
    const registros = await leerAuditoriaDeAcademia(e.A.id);

    const r = await descargar();
    const entradas = await entradasDelZip(r.cuerpo);
    const contenido = entradas.filter((z) => /^(xl\/(worksheets|sharedStrings)|docProps)/.test(z.nombre));
    expect(contenido.length).toBeGreaterThan(0);

    expect(
      halladosEnElZip(entradas, [
        'Canario',
        '$argon2',
        x.dni,
        e.secretariaA.dni,
        e.adminA.dni,
        e.entrenadorA.dni,
        apoderadoDni,
        '955123456',
        '913579135',
        '924680246',
        token,
        x.codigo,
        huella,
        '15971597',
        '15831583',
        IP_036,
        '127.0.0.1',
        'seguimiento/',
        'fichaMedica',
        'claveHash',
        'tokenSeguimiento',
        'qrToken',
        'datoFuturo',
        'sha256',
        '987.65',
        '876.54',
        e.adminB.dni,
      ]),
    ).toEqual([]);
    const textos = contenido.map((z) => z.texto).join('\n');
    expect(textos.match(PATRON_UUID) ?? [], 'ningún id en la hoja').toEqual([]);
    for (const id of [...registros.map((f) => f.id), idDeB, e.A.id]) expect(textos).not.toContain(id);
    // Controles: la hoja sí lleva lo suyo (no pasa en vacío).
    const { texto, filas } = await leerHoja(r.cuerpo);
    expect(texto).toContain('Descuento por hermanos');
    expect(texto).toContain('Camila Huaman');
    expect(filas.length).toBeGreaterThan(15);
  });
});

describe('criterio 28: el tope de 5 000', () => {
  const generador = new GeneradorQueAnota();
  let conAnota: AppReportes | undefined;

  beforeAll(async () => {
    conAnota = await crearAppReportes({ ahora: AHORA_036, excel: generador });
  });
  afterAll(async () => {
    await cerrarApp036(conAnota);
  });
  beforeEach(() => generador.restablecer());

  const sembrarMuchos = (cuantos: number, accion: string, entidad: string) =>
    sql(
      e.A.id,
      `INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, actor_id, accion, entidad, ip)
       SELECT gen_random_uuid(), $1::uuid, $2::timestamptz - (g || ' milliseconds')::interval, 'USUARIO', $3::uuid, $4, $5, '192.0.2.10'
         FROM generate_series(1, $6::int) AS g`,
      [e.A.id, enLima('2027-03-07'), e.adminA.id, accion, entidad, cuantos],
    );
  const filasDelDocumento = (): number =>
    (generador.documentos.at(-1) as { hojas: { tablas: { filas: unknown[] }[] }[] }).hojas[0]!.tablas[0]!.filas.length;
  const pedir = (consulta = MARZO) => {
    exigirRutaXlsx(conAnota!.app);
    return conAnota!.http.get(rutaXlsx(consulta), admin());
  };

  it('con 5 000 registros, 200 con las 5 000 filas', async () => {
    await sembrarMuchos(5000, 'USUARIO_CLAVE_CAMBIADA', 'usuario');

    const r = await pedir();

    expect(r.status, r.texto.slice(0, 300)).toBe(200);
    expect(generador.documentos).toHaveLength(1);
    expect(filasDelDocumento()).toBe(5000);
  }, 120_000);

  it('con 5 001, 422 REPORTE_DEMASIADO_GRANDE, sin armar nada ni registrar; con un filtro que baja de 5 001, 200', async () => {
    await sembrarMuchos(4999, 'USUARIO_CLAVE_CAMBIADA', 'usuario');
    await sembrarMuchos(2, 'CAJA_ABIERTA', 'caja');

    const r = await pedir();

    expect([r.status, codigoDe(r)], r.texto.slice(0, 300)).toEqual([422, 'REPORTE_DEMASIADO_GRANDE']);
    expect(r.cacheControl).toBe('no-store');
    expect(r.headers.get('content-disposition')).toBeNull();
    expect(generador.documentos).toEqual([]);
    expect(await descargas()).toEqual([]);
    const conFiltro = await pedir(`${MARZO}&tipo=USUARIOS_Y_CONTRASENAS`);
    expect(conFiltro.status, conFiltro.texto.slice(0, 300)).toBe(200);
    expect(filasDelDocumento()).toBe(4999);
    expect(await descargas()).toHaveLength(1);
  }, 120_000);
});

describe('criterio 28: el registro de la descarga', () => {
  async function sembrarDosPagos(): Promise<string> {
    const filtros = `tipo=PAGOS&quien=${e.secretariaA.id}&alumnoId=${e.x.alumnoId}`;
    for (let i = 0; i < 2; i += 1) {
      await registrar('PAGO_APROBADO', {
        actorId: e.secretariaA.id,
        entidad: 'pago',
        entidadId: e.x.pagoId,
        antes: { estado: 'PENDIENTE_VERIFICACION' },
        despues: { estado: 'CONFIRMADO' },
      });
    }
    return filtros;
  }

  it('una, con quién, cuándo, la IP, las fechas, los filtros y la cantidad, ya escrita cuando llega el archivo', async () => {
    const filtros = await sembrarDosPagos();

    await descargar(`desde=2027-03-02&hasta=2027-03-08&${filtros}`);

    const [fila, ...otras] = await descargas();
    expect(otras).toEqual([]);
    expect(fila).toMatchObject({ actor_tipo: 'USUARIO', actor_id: e.adminA.id, fecha_hora: AHORA_036 });
    expect(fila!.ip).toMatch(IP_LOCAL);
    expect(fila!.datos_despues).toMatchObject({ desde: '2027-03-02', hasta: '2027-03-08', cantidad: 2 });
    const texto = JSON.stringify(fila!.datos_despues);
    expect(texto).toContain(e.secretariaA.id);
    expect(texto).toContain(e.x.alumnoId);
    expect(texto).toMatch(/pagos/i);
    expect(await descargas(e.B.id)).toEqual([]);
  });

  it('en la auditoría se lee «Descargó la auditoría», con las fechas, los filtros y la cantidad en palabras', async () => {
    const filtros = await sembrarDosPagos();
    await descargar(`desde=2027-03-02&hasta=2027-03-08&${filtros}`);
    const [fila] = await descargas();

    const d = await detalle(app(), admin(), fila!.id);

    expect(d).toMatchObject({
      tipo: 'Consultas y descargas',
      operacion: 'Descargó la auditoría',
      hayOtrosDatos: false,
      tieneDatosAnteriores: false,
      motivo: null,
      alumno: null,
    });
    const texto = `${d.sobre ?? ''} | ${d.datos.map((x) => `${x.dato}: ${x.antes ?? ''} ${x.despues}`).join(' | ')}`;
    for (const esperado of ['02/03/2027', '08/03/2027', 'Pagos', 'Lucia Benites', 'Camila Huaman']) {
      expect(texto, esperado).toContain(esperado);
    }
    expect(
      d.datos.some((x) => x.despues === '2'),
      `la cantidad: ${texto}`,
    ).toBe(true);
    sinCodigosNiIds(d);
  });

  it('ese registro no sale en el archivo que lo generó, y sí en la lista siguiente y en el archivo siguiente; una por archivo', async () => {
    await registrar('CAJA_ABIERTA', { entidad: 'caja', entidadId: e.cajaId });
    const descargo = (nombre: string) => nombre === 'Descargó la auditoría';

    const primero = await hojaDe();
    expect(primero.filas).toHaveLength(1);
    expect(primero.filas.filter((f) => descargo(f.operacion))).toEqual([]);
    const lista = listaDe(await pedirAuditoria(app(), admin(), MARZO));
    expect(lista.operaciones.filter((f) => descargo(f.operacion))).toHaveLength(1);

    const segundo = await hojaDe();
    expect(segundo.filas).toHaveLength(2);
    expect(segundo.filas.filter((f) => descargo(f.operacion))).toHaveLength(1);
    expect(await descargas()).toHaveLength(2);
  });

  it('una descarga con el filtro de un alumno no es un registro sobre él', async () => {
    await sembrarDosPagos();

    await descargar(`${MARZO}&alumnoId=${e.x.alumnoId}`);
    const { filas } = await hojaDe(`${MARZO}&alumnoId=${e.x.alumnoId}`);

    expect(await descargas()).toHaveLength(2);
    expect(filas.filter((f) => f.operacion === 'Descargó la auditoría')).toEqual([]);
  });

  it('cada administrador, la suya, y nunca la de otra academia', async () => {
    const otro = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN' });

    await descargar();
    await descargar(MARZO, cookieDe(otro));
    await descargar(MARZO, cookieDe(e.adminB));

    expect((await descargas()).map((f) => f.actor_id).sort()).toEqual([e.adminA.id, otro.id].sort());
    expect((await descargas(e.B.id)).map((f) => f.actor_id)).toEqual([e.adminB.id]);
  });

  it('un 4xx no la escribe', async () => {
    exigirRutaXlsx(app().app);
    const respuestas = [
      await app().http.get(rutaXlsx('desde=basura'), admin()),
      await app().http.get(rutaXlsx('despuesDe=' + randomUUID()), admin()),
      await app().http.get(rutaXlsx(), cookieDe(e.secretariaA)),
      await app().http.get(rutaXlsx()),
    ];

    expect(respuestas.map((r) => r.status)).toEqual([400, 400, 403, 401]);
    expect(await descargas()).toEqual([]);
  });

  it('si no se puede escribir, 500 y no hay archivo; la pantalla sigue funcionando y, sin el fallo, sí', async () => {
    exigirRutaXlsx(app().app);
    await registrar('CAJA_ABIERTA', { entidad: 'caja', entidadId: e.cajaId });
    await ejecutarComo(
      'propietario',
      `CREATE FUNCTION public.zz_fallo_036x() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN RAISE EXCEPTION 'fallo de prueba 036b'; END $$`,
    );
    await ejecutarComo(
      'propietario',
      `CREATE TRIGGER zz_fallo_036x BEFORE INSERT ON auditoria FOR EACH ROW
        WHEN (NEW.accion = '${ACCION_DESCARGA_AUDITORIA}') EXECUTE FUNCTION public.zz_fallo_036x()`,
    );

    const r = await app().http.get(rutaXlsx(MARZO), admin());

    expect(r.status, r.texto.slice(0, 300)).toBe(500);
    expect(r.headers.get('content-type')).toContain('application/json');
    expect(r.headers.get('content-disposition')).toBeNull();
    expect(r.cacheControl).toBe('no-store');
    expect(r.cuerpo.subarray(0, 2).toString('latin1'), 'ni un byte del archivo').not.toBe('PK');
    expect(r.texto).not.toContain('fallo de prueba');
    expect((await pedirAuditoria(app(), admin(), MARZO)).status).toBe(200);
    expect(await descargas()).toEqual([]);

    await quitarFallo();
    await descargar();
    expect(await descargas()).toHaveLength(1);
  });

  it('se escribe con el archivo ya armado: al armarlo todavía no está y, si no se puede armar, no queda', async () => {
    const alArmar: number[] = [];
    let fallar = false;
    const otra = await crearAppReportes({
      ahora: AHORA_036,
      excel: {
        proveedor: {
          generar: async (documento: unknown, senal?: AbortSignal) => {
            alArmar.push((await descargas()).length);
            if (fallar) throw new Error('No se pudo armar (prueba).');
            return generarExcelDeReporte(documento as Parameters<typeof generarExcelDeReporte>[0], senal);
          },
        },
      },
    });
    try {
      exigirRutaXlsx(otra.app);
      const bien = await otra.http.get(rutaXlsx(MARZO), admin());
      expect(bien.status, bien.texto.slice(0, 200)).toBe(200);
      expect(alArmar, 'al armar el archivo todavía no hay registro').toEqual([0]);
      expect(await descargas()).toHaveLength(1);

      fallar = true;
      const mal = await otra.http.get(rutaXlsx(MARZO), admin());

      expect(mal.status, mal.texto.slice(0, 200)).toBe(500);
      expect(mal.headers.get('content-disposition')).toBeNull();
      expect(alArmar).toEqual([0, 1]);
      expect(await descargas()).toHaveLength(1);
    } finally {
      await cerrarApp036(otra);
    }
  });
});
