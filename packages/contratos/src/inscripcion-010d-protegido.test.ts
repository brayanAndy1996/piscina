// spec: 010-mensualidades (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`.
// Actualizada por la 039a (spec 039-cobro, criterio 4; D-43 punto 10, aprobada por Bryan el 23/12/2026): la cotización ya no trae `esProporcional`.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23 y 24; D-43 punto 9, aprobada por Bryan el 22/12/2026): los cuerpos llevan `horario` en vez de `claseIds` y el formulario, `horas` en vez de `clases`.
// Actualizada por la 039c (spec 039-cobro, criterios 29, 30, 37 y 41; D-43 punto 6, aprobada por Bryan el 23/12/2026): sale `mesesInscripcionSchema`; entran `meses`, `mesEnCurso` y `mesesSinCupo`.
// Actualizada por la 049 (spec 049-limite-alumnos, criterio 17; D-47): las respuestas de ejemplo del formulario llevan `recibeInscripciones`. No se quitó ni se cambió nada más.
import { describe, expect, it } from 'vitest';
import * as contratos from './index';

// Criterio 16 (prueba obligatoria; spec 010d, «Contrato»): en `packages/contratos/src/inscripcion.ts`, reexportados en el índice: `cotizarInscripcionSchema` suma `mes: mesSchema` opcional (sigue estricto); `consultaFormularioSchema` (estricto) para la consulta del `GET`.
// Desde la 039c (criterios 29, 30, 37 y 41): `mesesInscripcionSchema` desaparece; la cotización y el envío piden `meses` (entero de 1 a 12); la consulta suma `meses`, y la respuesta del formulario, `mesEnCurso` (`{ mes, enLinea, aviso }`) y `horas[].mesesSinCupo`.
// Los esquemas se leen con una comprobación previa para que, antes de implementarlos, la prueba falle con un mensaje claro y no con un error de tipos.

interface Esquema {
  safeParse: (valor: unknown) => { success: boolean; data?: unknown };
}

function esquema(nombre: string): Esquema {
  const valor = (contratos as unknown as Record<string, unknown>)[nombre];
  if (valor === undefined) {
    throw new Error(`Falta la funcionalidad de la 010d: @aquagestion/contratos no exporta ${nombre}.`);
  }
  return valor as Esquema;
}

const ID = '3f2b8c1e-5d4a-4b6c-8e7f-9a0b1c2d3e4f';

describe('039c, criterio 41: fuera las aperturas', () => {
  it('@aquagestion/contratos ya no exporta los esquemas de los meses de inscripción ni de las aperturas', () => {
    const exportados = contratos as unknown as Record<string, unknown>;
    for (const nombre of [
      'mesesInscripcionSchema',
      'mesInscripcionSchema',
      'aperturasInscripcionSchema',
      'mesDeAperturaSchema',
      'programarAperturaSchema',
    ]) {
      expect(exportados[nombre], nombre).toBeUndefined();
    }
  });
});

describe('consultaFormularioSchema (criterio 2 y 16)', () => {
  it('acepta una consulta sin `mes` y con un `mes` AAAA-MM', () => {
    const { safeParse } = esquema('consultaFormularioSchema');
    expect(safeParse({}).success).toBe(true);
    expect(safeParse({ mes: '2026-12' }).success).toBe(true);
    expect(safeParse({ mes: '2027-01' }).success).toBe(true);
  });

  it('039c, criterio 37: acepta `meses` de 1 a 12 en la consulta, con o sin `mes`, y rechaza otros valores', () => {
    const { safeParse } = esquema('consultaFormularioSchema');
    for (const bien of ['1', '3', '12']) {
      expect(safeParse({ meses: bien }).success, bien).toBe(true);
      expect(safeParse({ mes: '2027-01', meses: bien }).success, bien).toBe(true);
    }
    for (const mal of ['0', '13', '1.5', '', 'tres', ['1', '2']]) {
      expect(safeParse({ meses: mal }).success, JSON.stringify(mal)).toBe(false);
    }
  });

  it('rechaza un `mes` que no es AAAA-MM, vacío, repetido (una lista) o de otro tipo', () => {
    const { safeParse } = esquema('consultaFormularioSchema');
    for (const mal of [
      '202612',
      '2026-13',
      '2026-00',
      '2026-1',
      '2026-12-01',
      'diciembre',
      '',
      ' 2026-12',
      ['2026-11', '2026-12'],
      202612,
      null,
    ]) {
      expect(safeParse({ mes: mal }).success, JSON.stringify(mal)).toBe(false);
    }
  });

  it('es estricto: rechaza otras claves', () => {
    const { safeParse } = esquema('consultaFormularioSchema');
    expect(safeParse({ mes: '2026-12', academiaId: ID }).success).toBe(false);
    expect(safeParse({ planId: ID }).success).toBe(false);
  });
});

describe('cotizarInscripcionSchema con `mes` (criterio 3 y 16)', () => {
  const base = { planId: ID, nivel: 'BASICO', horario: [{ diaSemana: 1, horaInicio: '18:00' }], meses: 1 };

  it('039c, criterio 29: pide `meses`, un entero de 1 a 12', () => {
    const { safeParse } = esquema('cotizarInscripcionSchema');
    for (const bien of [1, 3, 12]) expect(safeParse({ ...base, meses: bien }).success, String(bien)).toBe(true);
    for (const mal of [0, 13, 1.5, -1, '3', null, undefined]) {
      expect(safeParse({ ...base, meses: mal }).success, String(mal)).toBe(false);
    }
  });

  it('sigue aceptando el cuerpo sin `mes` y acepta uno con `mes` AAAA-MM', () => {
    const { safeParse } = esquema('cotizarInscripcionSchema');
    expect(safeParse(base).success).toBe(true);
    expect(safeParse({ ...base, mes: '2026-12' }).success).toBe(true);
    expect(
      safeParse({
        ...base,
        mes: '2026-11',
        horario: [...base.horario, { diaSemana: 3, horaInicio: '07:00' }],
      }).success,
    ).toBe(true);
  });

  it('rechaza un `mes` mal escrito, vacío, nulo, de otro tipo o repetido', () => {
    const { safeParse } = esquema('cotizarInscripcionSchema');
    for (const mal of ['202612', '2026-13', '2026-1', '2026-12-01', 'diciembre', '', null, 202612, ['2026-12']]) {
      expect(safeParse({ ...base, mes: mal }).success, JSON.stringify(mal)).toBe(false);
    }
  });

  it('sigue siendo estricto y sigue pidiendo plan, nivel y clases', () => {
    const { safeParse } = esquema('cotizarInscripcionSchema');
    expect(safeParse({ ...base, mes: '2026-12', x: 1 }).success).toBe(false);
    expect(safeParse({ ...base, academiaId: ID }).success).toBe(false);
    expect(safeParse({ nivel: 'BASICO', horario: base.horario, meses: 1, mes: '2026-12' }).success).toBe(false);
    expect(safeParse({ planId: ID, horario: base.horario, meses: 1, mes: '2026-12' }).success).toBe(false);
    expect(safeParse({ planId: ID, nivel: 'BASICO', meses: 1, mes: '2026-12' }).success).toBe(false);
    expect(safeParse({ ...base, nivel: 'EXPERTO', mes: '2026-12' }).success).toBe(false);
  });
});

describe('los demás esquemas de la inscripción (criterio 16)', () => {
  it('039c: respuestaFormularioInscripcionSchema es estricto y suma `mesEnCurso` y `horas[].mesesSinCupo`', () => {
    const schema = esquema('respuestaFormularioInscripcionSchema');
    const textos = { DATOS_PERSONALES: 'a', DESLINDE: 'b', IMAGEN: 'c' };
    const respuesta = {
      academia: { nombre: 'Los Delfines', telefono: null },
      mes: '2026-12',
      hoy: '2026-11-27',
      mesEnCurso: { mes: '2026-11', enLinea: false, aviso: 'UNA_SEMANA' },
      recibeInscripciones: true,
      planes: [],
      horas: [{ diaSemana: 1, horaInicio: '07:00', cuposRestantes: 0, mesesSinCupo: ['2027-02'] }],
      consentimientos: { version: contratos.VERSION_CONSENTIMIENTOS, textos, textosMenor: textos },
    };

    expect(schema.safeParse(respuesta).success).toBe(true);
    for (const aviso of [null, 'DOS_SEMANAS', 'UNA_SEMANA']) {
      const conAviso = { ...respuesta, mesEnCurso: { ...respuesta.mesEnCurso, aviso } };
      expect(schema.safeParse(conAviso).success, String(aviso)).toBe(true);
    }
    expect(schema.safeParse({ ...respuesta, mesEnCurso: undefined }).success).toBe(false);
    expect(schema.safeParse({ ...respuesta, mesEnCurso: { ...respuesta.mesEnCurso, aviso: 'MANANA' } }).success).toBe(
      false,
    );
    expect(
      schema.safeParse({ ...respuesta, horas: [{ diaSemana: 1, horaInicio: '07:00', cuposRestantes: 0 }] }).success,
      'cada hora trae `mesesSinCupo`',
    ).toBe(false);
    expect(schema.safeParse({ ...respuesta, meses: [] }).success).toBe(false);
  });

  it('enviarInscripcionSchema sigue pidiendo `inscripcion.mes` y rechaza claves nuevas en `inscripcion`', () => {
    const schema = esquema('enviarInscripcionSchema');
    const horario = [{ diaSemana: 1, horaInicio: '18:00' }];
    const inscripcion = { planId: ID, horario, mes: '2026-12', meses: 1, montoMostrado: '120.00' };
    const cuerpo = (insc: unknown) => ({
      claveIdempotencia: ID,
      alumno: {
        nombres: 'Camila',
        apellidos: 'Quispe Rojas',
        dni: '45678912',
        fechaNacimiento: '1995-05-20',
        telefono: '987654321',
        nivel: 'BASICO',
      },
      fichaMedica: {
        tipoSangre: contratos.TIPOS_SANGRE[0],
        contactoEmergencia: { nombre: 'Rosa Quispe', telefono: '912345678' },
      },
      inscripcion: insc,
      consentimientos: { version: contratos.VERSION_CONSENTIMIENTOS, datosPersonales: true, deslinde: true },
    });

    expect(schema.safeParse(cuerpo(inscripcion)).success, 'un envío para diciembre es un cuerpo válido').toBe(true);
    expect(
      schema.safeParse(cuerpo({ planId: ID, horario, meses: 1, montoMostrado: '120.00' })).success,
      'el mes sigue siendo obligatorio',
    ).toBe(false);
    expect(
      schema.safeParse(cuerpo({ planId: ID, horario, mes: '2026-12', montoMostrado: '120.00' })).success,
      'la cantidad de meses es obligatoria (039c, criterio 29)',
    ).toBe(false);
    expect(schema.safeParse(cuerpo({ ...inscripcion, otroMes: '2027-01' })).success).toBe(false);
  });

  it('respuestaInscripcionCreadaSchema sigue llevando solo los campos del 201 y acepta la cotización y el vencimiento del mes siguiente', () => {
    const schema = esquema('respuestaInscripcionCreadaSchema');
    const solicitud = {
      codigo: 'AQ-7F3K9X',
      token: 'A'.repeat(43),
      enlace: `/a/delfines/solicitud/${'A'.repeat(43)}`,
      estado: 'PENDIENTE_PAGO',
      reservaVenceEn: '2026-12-02T03:00:00.000Z',
      cotizacion: {
        periodo: { desde: '2026-12', hasta: '2026-12', cantidad: 1 },
        fechaInicio: '2026-12-01',
        fechaFin: '2026-12-31',
        clasesRestantes: 13,
        clasesTotales: 12,
        clasesPorMes: 12,
        precioPlan: '120.00',
        monto: '120.00',
      },
    };

    expect(schema.safeParse({ solicitud }).success).toBe(true);
    expect(schema.safeParse({ solicitud: { ...solicitud, id: ID } }).success).toBe(false);
  });
});
