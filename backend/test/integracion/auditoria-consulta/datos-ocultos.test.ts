// spec: 036-auditoria-avanzada (pruebas protegidas)
import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { crearAppConReloj, pedir } from '../../utilidades/usuarios';
import {
  AHORA_036,
  cookieDe,
  crearEscenario036,
  type Detalle,
  type Escenario036,
  exigirRutas036,
  type Fila,
  MARZO,
  NOMBRE_DESCONOCIDA,
  PATRON_UUID,
  RUTA_AUDITORIA,
  sembrar,
  sinCodigosNiIds,
  sql,
} from './utilidades';

// Criterio 12 (crítico, RNF-05, Ley 29733): aunque esté guardado, ni la lista ni el detalle llevan contraseñas, DNI, QR, códigos ni enlaces de una
// solicitud, claves, huellas ni medidas de archivos, datos de salud, textos de evaluaciones o comentarios, ni ids. Cada lugar lleva un texto único.
// Criterio 14 (crítico): un dato que el catálogo no conoce no sale (ni nombre ni valor), `hayOtrosDatos` y el registro técnico lo anota sin el valor.
// Criterio 15 (crítico, RNF-06): una operación desconocida sale en «Otras» con «Operación sin descripción», sin datos ni motivo.

// La primera aplicación del proceso fija el destino del registro: este archivo crea una sola.
const { destino, lineas } = crearDestinoDeRegistro();

let app: NestExpressApplication;
let e: Escenario036;
let admin = '';

beforeAll(async () => {
  ({ app } = await crearAppConReloj(AHORA_036, { nivelRegistro: 'trace', destinoRegistro: destino }));
});
afterAll(async () => {
  await app?.close();
});
beforeEach(async () => {
  e = await crearEscenario036();
  admin = cookieDe(e.adminA);
});

const get = async (ruta: string): Promise<{ status: number; text: string; body: unknown }> => {
  const r = await pedir(app, 'get', ruta, { cookie: admin });
  return { status: r.status, text: r.text, body: r.body as unknown };
};
const lista = async (consulta = MARZO): Promise<{ texto: string; operaciones: Fila[] }> => {
  const r = await get(`${RUTA_AUDITORIA}?${consulta}`);
  expect(r.status, r.text).toBe(200);
  return { texto: r.text, operaciones: (r.body as { operaciones: Fila[] }).operaciones };
};
const detalle = async (id: string): Promise<{ texto: string; d: Detalle }> => {
  const r = await get(`${RUTA_AUDITORIA}/${id}`);
  expect(r.status, r.text).toBe(200);
  return { texto: r.text, d: r.body as Detalle };
};

const registrar = (accion: string, datos: Partial<Parameters<typeof sembrar>[0]>): Promise<string> =>
  sembrar({ academiaId: e.A.id, accion, actorId: e.adminA.id, ...datos });

/** Líneas del registro técnico de nivel aviso o más. */
const avisos = (): string[] =>
  lineas.filter((linea) => {
    try {
      return (JSON.parse(linea) as { level: number }).level >= 40;
    } catch {
      return true;
    }
  });

describe('criterio 12: lo que nunca sale', () => {
  it('ni en la lista, ni en las opciones, ni en ningún detalle', async () => {
    exigirRutas036(app);
    const { x } = e;
    const token = randomBytes(32).toString('base64url');
    const huella = 'c0ffee'.repeat(10) + 'abcd';
    await sql(
      e.A.id,
      `UPDATE fichas_medicas SET alergias = 'CanarioFichaAlergia', enfermedades = 'CanarioFichaEnfermedad', medicamentos = 'CanarioFichaMedicamento',
                                 seguro = 'CanarioFichaSeguro' WHERE alumno_id = $1::uuid`,
      [x.alumnoId],
    );
    await sql(e.A.id, 'UPDATE alumnos SET qr_token = $2, qr_generado_en = now(), foto_clave = $3 WHERE id = $1::uuid', [
      x.alumnoId,
      token,
      `academias/${e.A.id}/alumnos/${x.alumnoId}/CanarioClaveDeLaFoto.jpg`,
    ]);
    await sql(
      e.A.id,
      `INSERT INTO comentarios_alumno (id, academia_id, alumno_id, entrenador_id, texto, estado, clave_idempotencia, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'CanarioComentarioGuardado', 'PENDIENTE', $5::uuid, now(), now())`,
      [randomUUID(), e.A.id, x.alumnoId, e.paola.id, randomUUID()],
    );
    const comentario = await sql<{ id: string }>(
      e.A.id,
      "SELECT id FROM comentarios_alumno WHERE texto = 'CanarioComentarioGuardado'",
    );

    const prefijos = ['Canario'];
    const ids: string[] = [];
    const nuevo = async (accion: string, datos: Partial<Parameters<typeof sembrar>[0]>): Promise<void> => {
      ids.push(await registrar(accion, datos));
    };

    await nuevo('USUARIO_CREADO', {
      entidad: 'usuario',
      entidadId: e.secretariaA.id,
      despues: {
        id: e.secretariaA.id,
        dni: e.secretariaA.dni,
        nombres: 'CanarioNombreViejo',
        apellidos: 'CanarioApellidoViejo',
        rol: 'SECRETARIA',
        estado: 'ACTIVO',
        claveHash: '$argon2id$CanarioHash',
        clave: e.secretariaA.dni,
      },
    });
    await nuevo('USUARIO_CLAVE_RESTABLECIDA', {
      entidad: 'usuario',
      entidadId: e.secretariaA.id,
      despues: { claveTemporal: 'CanarioClaveTemporal', dni: e.secretariaA.dni },
    });
    await nuevo('USUARIO_CLAVE_CAMBIADA', {
      entidad: 'usuario',
      entidadId: e.adminA.id,
      antes: { claveAnterior: 'CanarioClaveAnterior' },
    });
    await nuevo('SOLICITUD_INSCRIPCION_CREADA', {
      entidad: 'solicitud_inscripcion',
      entidadId: x.solicitudId,
      despues: {
        codigo: x.codigo,
        tokenSeguimiento: 'CanarioTokenDeSeguimiento',
        enlace: 'https://ejemplo.test/seguimiento/CanarioEnlace',
        planId: e.planId,
        horario: [{ diaSemana: 1, horaInicio: '18:00', dni: x.dni }],
        mes: '2027-03',
        periodo: { desde: '2027-03', hasta: '2027-03', cantidad: 1, nota: 'CanarioAnidadoPeriodo' },
        clasesTotales: 8,
        montoCalculado: '120.00',
        menorDeEdad: false,
        reservaVenceEn: '2027-03-09T23:00:00.000Z',
      },
    });
    await nuevo('CARNET_QR_REGENERADO', {
      entidad: 'alumno',
      entidadId: x.alumnoId,
      antes: { qrGeneradoEn: null, qrToken: token },
      despues: { qrGeneradoEn: '2027-03-08T15:00:00.000Z', qrToken: token, contenidoQr: `AQ1:${token}` },
    });
    await nuevo('QR_ENTRENADOR_REGENERADO', {
      entidad: 'usuario',
      entidadId: e.entrenadorA.id,
      despues: { generadoEn: '2027-03-08T15:00:00.000Z', token: 'CanarioTokenEntrenador' },
    });
    await nuevo('QR_YAPE_ACTUALIZADO', {
      entidad: 'qr_yape_academia',
      entidadId: e.A.id,
      antes: { tieneQr: false, ancho: null, alto: null, sha256: null },
      despues: {
        tieneQr: true,
        ancho: 1597,
        alto: 1583,
        sha256: huella,
        clave: 'academias/z/qr-yape/CanarioClaveDelQr.png',
        bytes: 987654321,
      },
    });
    await nuevo('ALUMNO_FOTO_ACTUALIZADA', {
      entidad: 'alumno',
      entidadId: x.alumnoId,
      antes: { tieneFoto: false },
      despues: { tieneFoto: true, origen: 'PANEL_ALUMNO', fotoClave: 'CanarioClaveDeLaFoto', bytes: 987654321 },
    });
    await nuevo('ALUMNO_DATOS_EDITADOS', {
      entidad: 'alumno',
      entidadId: x.alumnoId,
      despues: {
        campos: ['fichaMedica.alergias', 'alumno.dni'],
        sesionesCerradas: true,
        pasaASerMenor: false,
        consentimientos: [],
        valoresAntes: { 'fichaMedica.alergias': 'CanarioAlergiaVieja' },
        alergias: 'CanarioAlergiaSuelta',
        dni: x.dni,
      },
    });
    await sql(
      e.A.id,
      `INSERT INTO cambios_datos_alumno (id, academia_id, auditoria_id, alumno_id, valores_antes, valores_despues, creado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, '{"fichaMedica.alergias": "CanarioValorAntes"}',
               '{"fichaMedica.alergias": "CanarioValorDespues"}', now())`,
      [randomUUID(), e.A.id, ids.at(-1), x.alumnoId],
    );
    await nuevo('COMENTARIO_CONFIRMADO', {
      entidad: 'comentario_alumno',
      entidadId: comentario[0]!.id,
      antes: { estado: 'PENDIENTE', texto: 'CanarioTextoAntes' },
      despues: {
        estado: 'CONFIRMADA',
        alumnoId: x.alumnoId,
        entrenadorId: e.paola.id,
        texto: 'CanarioTextoComentario',
      },
    });
    await nuevo('COMENTARIO_RECHAZADO', {
      entidad: 'comentario_alumno',
      entidadId: x.comentarioId,
      motivo: 'CanarioMotivoRechazo',
      antes: { estado: 'PENDIENTE' },
      despues: {
        estado: 'RECHAZADA',
        alumnoId: x.alumnoId,
        entrenadorId: e.entrenadorA.id,
        motivo: 'CanarioMotivoRechazo',
      },
    });
    await nuevo('EVALUACION_CONFIRMADA', {
      entidad: 'propuesta_evaluacion',
      entidadId: x.evaluacionId,
      antes: { estado: 'PENDIENTE' },
      despues: {
        estado: 'CONFIRMADA',
        alumnoId: x.alumnoId,
        entrenadorId: e.entrenadorA.id,
        observaciones: 'CanarioObservacionDeEvaluacion',
      },
    });
    await nuevo('ASISTENCIA_ENTRENADOR_REGISTRADA', {
      entidad: 'asistencia_entrenador',
      entidadId: randomUUID(),
      motivo: 'CanarioMotivoEntrenador',
      despues: {
        entrenadorId: e.entrenadorA.id,
        claseId: e.claseId,
        fecha: '2027-03-08',
        horaInicio: '18:00',
        tipo: 'TITULAR',
        horaLlegada: '17:55',
        estadoLlegada: 'PUNTUAL',
        motivo: 'CanarioMotivoEntrenador',
      },
    });
    await nuevo('PAGO_COMPROBANTE_REGISTRADO', {
      entidad: 'pago',
      entidadId: x.pagoId,
      despues: {
        matriculaId: x.matriculaId,
        metodo: 'YAPE',
        monto: '120.00',
        numeroOperacionNormalizado: '12345678901',
        fechaOperacion: '2027-03-07',
        comprobanteClave: 'CanarioComprobante',
      },
    });
    await nuevo('CAJA_CERRADA', {
      entidad: 'caja',
      entidadId: e.cajaId,
      despues: {
        numeroCierre: 1,
        esperado: { efectivo: '1.00', yape: '0.00', transferencia: '0.00', nota: 'CanarioAnidadoEsperado' },
        desglose: { moneda1: 1, notaDeSalud: 'CanarioAnidadoDesglose' },
        montoDeclarado: '1.00',
        diferencia: '0.00',
        resultado: 'CUADRA',
        recibidoPor: 'Rosa Alvarez',
        observacion: null,
        tardio: false,
      },
    });
    await nuevo('CLASES_EXTRA_ASIGNADAS', {
      entidad: 'matricula',
      entidadId: x.matriculaId,
      despues: {
        alumnoId: x.alumnoId,
        clases: [
          {
            recuperacionAgendadaId: randomUUID(),
            claseId: e.claseId,
            fecha: '2027-03-10',
            horaInicio: '18:00',
            dni: x.dni,
            nota: 'CanarioAnidadoExtra',
          },
        ],
      },
    });
    await nuevo('MATRICULA_HORARIO_CAMBIADO', {
      entidad: 'matricula',
      entidadId: x.matriculaId,
      antes: { horario: [{ diaSemana: 1, horaInicio: '18:00', nivel: 'BASICO', alergias: 'CanarioAnidadoHorario' }] },
      despues: { horario: [{ diaSemana: 2, horaInicio: '19:00', nivel: 'BASICO' }] },
    });
    await nuevo('CUPOS_POR_HORA_ACTUALIZADOS', {
      entidad: 'cupos_por_hora',
      entidadId: e.A.id,
      antes: { cupos: [{ horaInicio: '18:00', cupo: 10, nota: 'CanarioAnidadoCupo' }] },
      despues: { cupos: [{ horaInicio: '18:00', cupo: 12 }] },
    });
    // Un motivo en una operación que no tiene columna de motivo.
    await nuevo('CAJA_ABIERTA', {
      entidad: 'caja',
      entidadId: e.cajaId,
      motivo: 'CanarioMotivoSinColumna',
      despues: { fecha: '2027-03-08', montoInicial: '50.00' },
    });

    const apoderadoDni = '70707070';
    await sql(
      e.A.id,
      `INSERT INTO apoderados (alumno_id, academia_id, nombres, apellidos, dni, telefono, parentesco, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, 'Apoderada', 'De Camila', $3, '955123456', 'MADRE', now(), now()) ON CONFLICT DO NOTHING`,
      [x.alumnoId, e.A.id, apoderadoDni],
    );

    const textos: string[] = [(await lista()).texto];
    const opciones = await get(`${RUTA_AUDITORIA}/opciones`);
    expect(opciones.status, opciones.text).toBe(200);
    textos.push(opciones.text);
    for (const id of ids) {
      const { texto, d } = await detalle(id);
      textos.push(texto);
      sinCodigosNiIds(d);
    }
    // Sin los ids de registro y de alumno, que son aleatorios y podrían contener por azar alguna de las cifras.
    const todo = textos.join('\n').replace(PATRON_UUID, '');

    for (const prohibido of [
      ...prefijos,
      '$argon2',
      x.dni,
      e.secretariaA.dni,
      e.adminA.dni,
      e.entrenadorA.dni,
      apoderadoDni,
      token,
      x.codigo,
      huella,
      '1597',
      '1583',
      '987654321',
      '.jpg',
      '.png',
      'seguimiento/',
      // Nombres de datos que el catálogo no conoce.
      'claveHash',
      'claveTemporal',
      'claveAnterior',
      'tokenSeguimiento',
      'qrToken',
      'contenidoQr',
      'fotoClave',
      'comprobanteClave',
      'valoresAntes',
      'notaDeSalud',
      'observaciones',
      'sha256',
    ]) {
      expect(todo, prohibido).not.toContain(prohibido);
    }
  });

  it('ALUMNO_DATOS_EDITADOS dice qué campo cambió («Alergias»), no qué decía', async () => {
    exigirRutas036(app);
    await sql(e.A.id, "UPDATE fichas_medicas SET alergias = 'Penicilina' WHERE alumno_id = $1::uuid", [e.x.alumnoId]);
    const id = await registrar('ALUMNO_DATOS_EDITADOS', {
      entidad: 'alumno',
      entidadId: e.x.alumnoId,
      despues: { campos: ['fichaMedica.alergias'], sesionesCerradas: false, pasaASerMenor: false, consentimientos: [] },
    });
    const { texto } = await detalle(id);
    expect(texto).toContain('Alergias');
    expect(texto).not.toContain('Penicilina');
    expect(texto).not.toContain('fichaMedica');
  });
});

describe('criterio 14: un dato que el catálogo no conoce', () => {
  it('no sale ni su nombre ni su valor, el detalle avisa y el registro técnico anota operación y dato, sin el valor', async () => {
    exigirRutas036(app);
    const id = await registrar('CAJA_ABIERTA', {
      entidad: 'caja',
      entidadId: e.cajaId,
      antes: { datoFuturoAnterior: 'CanarioValorAnterior' },
      despues: { fecha: '2027-03-08', montoInicial: '50.00', datoFuturo: 'CanarioValorFuturo' },
    });
    lineas.length = 0;

    const { texto, d } = await detalle(id);

    expect(d.hayOtrosDatos).toBe(true);
    expect(d.datos).toEqual(
      expect.arrayContaining([
        { dato: 'Fecha', despues: '08/03/2027' },
        { dato: 'Monto inicial', despues: 'S/ 50.00' },
      ]),
    );
    expect(d.datos).toHaveLength(2);
    for (const prohibido of ['datoFuturo', 'CanarioValor']) expect(texto).not.toContain(prohibido);
    const aviso = avisos().filter((linea) => linea.includes('datoFuturo'));
    expect(aviso.length, 'falta el aviso en el registro técnico').toBeGreaterThanOrEqual(1);
    expect(aviso.join('\n')).toContain('CAJA_ABIERTA');
    expect(avisos().join('\n')).toContain('datoFuturoAnterior');
    expect(lineas.join('\n')).not.toContain('CanarioValor');
  });

  it('lo que el catálogo conoce y oculta a propósito (ids, DNI, código, medidas) no da ese aviso', async () => {
    exigirRutas036(app);
    const casos: [string, Partial<Parameters<typeof sembrar>[0]>][] = [
      [
        'CAJA_INGRESO_REGISTRADO',
        {
          entidad: 'movimiento_caja',
          entidadId: e.x.movimientoId,
          despues: {
            cajaId: e.cajaId,
            numero: 1,
            concepto: 'MENSUALIDAD',
            metodo: 'EFECTIVO',
            monto: '10.00',
            alumnoId: e.x.alumnoId,
            pagoId: e.x.pagoId,
          },
        },
      ],
      [
        'USUARIO_CREADO',
        {
          entidad: 'usuario',
          entidadId: e.secretariaA.id,
          despues: {
            id: e.secretariaA.id,
            dni: e.secretariaA.dni,
            nombres: 'Lucia',
            apellidos: 'Benites',
            rol: 'SECRETARIA',
            estado: 'ACTIVO',
          },
        },
      ],
      [
        'SOLICITUD_INSCRIPCION_CREADA',
        {
          entidad: 'solicitud_inscripcion',
          entidadId: e.x.solicitudId,
          despues: {
            codigo: e.x.codigo,
            planId: e.planId,
            horario: [{ diaSemana: 1, horaInicio: '18:00' }],
            mes: '2027-03',
            periodo: { desde: '2027-03', hasta: '2027-03', cantidad: 1 },
            clasesTotales: 8,
            montoCalculado: '120.00',
            menorDeEdad: false,
            reservaVenceEn: '2027-03-09T23:00:00.000Z',
          },
        },
      ],
      [
        'LOGO_ACADEMIA_ACTUALIZADO',
        {
          entidad: 'logo_academia',
          entidadId: e.A.id,
          antes: { tieneLogo: false, ancho: null, alto: null },
          despues: { tieneLogo: true, ancho: 256, alto: 256 },
        },
      ],
    ];
    for (const [accion, datos] of casos) {
      const id = await registrar(accion, datos);
      lineas.length = 0;
      const { d } = await detalle(id);
      expect(d.hayOtrosDatos, accion).toBe(false);
      expect(avisos(), accion).toEqual([]);
    }
  });
});

describe('criterio 15: una operación que no está en el catálogo', () => {
  it('sale en «Otras» como «Operación sin descripción», con fecha y quién; el detalle no trae datos ni motivo', async () => {
    exigirRutas036(app);
    const ids = [
      await registrar('OPERACION_INVENTADA', {
        entidad: 'prueba',
        entidadId: randomUUID(),
        motivo: 'CanarioMotivo',
        antes: { monto: 'CanarioAntes' },
        despues: { monto: '99.00', nombre: 'CanarioNombre', alumnoId: e.x.alumnoId },
      }),
      // Operaciones de historias ya retiradas, y datos que ni son un objeto.
      await registrar('CAJA_REABIERTA', { entidad: 'caja', entidadId: e.cajaId, despues: ['CanarioLista'] }),
      await registrar('__proto__', { despues: 'CanarioTexto' }),
      await registrar('constructor', { entidad: 'constructor', entidadId: 'toString' }),
    ];
    const { texto, operaciones } = await lista();
    for (const id of ids) {
      const fila = operaciones.find((f) => f.id === id);
      expect(fila, 'una operación desconocida no se esconde').toBeDefined();
      expect(fila).toMatchObject({
        tipo: 'Otras',
        operacion: NOMBRE_DESCONOCIDA,
        quien: { nombre: 'Rosa Alvarez', rol: 'Administrador' },
        fechaHora: '2027-03-08T15:00:00.000Z',
      });
      const { texto: textoDelDetalle, d } = await detalle(id);
      expect(d).toMatchObject({ tipo: 'Otras', operacion: NOMBRE_DESCONOCIDA, datos: [] });
      expect(d.motivo === null || d.motivo.visible === false).toBe(true);
      expect(textoDelDetalle).not.toContain('Canario');
      expect(textoDelDetalle).not.toContain('99.00');
    }
    for (const prohibido of ['Canario', 'OPERACION_INVENTADA', 'CAJA_REABIERTA', '__proto__']) {
      expect(texto).not.toContain(prohibido);
    }
  });
});
