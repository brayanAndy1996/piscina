import { TIPOS_DE_AUDITORIA } from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import { accionesDelTipo, ACCIONES_DEL_CATALOGO, CATALOGO } from './catalogo';
import { describirDatos, motivoVisible, referenciasDeLosDatos } from './descripcion';
import type { Contexto } from './formato';
import { fechaEnPalabras, instante, monto, periodoDeDatos } from './formato';

// Spec 036, criterios 11 a 16 (unitarias del dominio, no protegidas): el catálogo y la descripción, sin base ni reloj.

const ID = '0199f5c1-1111-7aaa-8bbb-222222222222';

const contexto = (cambios: Partial<Contexto> = {}): Contexto => ({
  nombre: () => 'Nombre de hoy',
  pago: () => ({ concepto: 'MENSUALIDAD', metodo: 'YAPE', monto: '130' }),
  desconocido: () => undefined,
  ...cambios,
});

const describir = (accion: string, antes: unknown, despues: unknown, cambios: Partial<Contexto> = {}) =>
  describirDatos(CATALOGO.get(accion)!, { antes, despues }, contexto(cambios));

describe('el catálogo', () => {
  it('cada operación está en un tipo y en ninguno más, y los tipos suman todo el catálogo', () => {
    const porTipo = TIPOS_DE_AUDITORIA.flatMap(({ valor }) => (valor === 'OTRAS' ? [] : [accionesDelTipo(valor)]));
    expect(porTipo.every((acciones) => acciones.length > 0)).toBe(true);
    expect(porTipo.flat().sort()).toEqual([...ACCIONES_DEL_CATALOGO].sort());
    expect(new Set(porTipo.flat()).size).toBe(ACCIONES_DEL_CATALOGO.length);
  });

  it.each(['__proto__', 'constructor', 'toString', 'CAJA_REABIERTA'])('«%s» no es del catálogo', (accion) => {
    expect(CATALOGO.has(accion)).toBe(false);
  });

  it('ningún dato oculto se nombra también como dato visible', () => {
    for (const [accion, operacion] of CATALOGO) {
      const visibles = operacion.datos.flatMap((dato) => dato.claves);
      for (const oculto of operacion.ocultos) expect(visibles, `${accion}: ${oculto}`).not.toContain(oculto);
    }
  });
});

describe('criterio 11: los formatos', () => {
  it('los montos, exactos, con dos decimales y sin coma flotante', () => {
    const escribir = (valor: unknown) => monto(valor, contexto());
    expect(escribir('100')).toBe('S/ 100.00');
    expect(escribir('0.1')).toBe('S/ 0.10');
    expect(escribir('99999999.99')).toBe('S/ 99999999.99');
    expect(escribir('-4.5')).toBe('-S/ 4.50');
    expect(escribir(50)).toBe('S/ 50.00');
    for (const malo of ['1.005', 'NaN', '', ' 1', '1e3', true, {}, ['1.00'], Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(escribir(malo), JSON.stringify(malo)).toBeNull();
    }
  });

  it('las fechas que no existen no se muestran y los instantes salen con la fecha de Lima', () => {
    expect(fechaEnPalabras('2028-02-29')).toBe('29/02/2028');
    expect(fechaEnPalabras('2027-02-29')).toBeNull();
    expect(fechaEnPalabras('2027-13-01')).toBeNull();
    expect(instante('2027-04-01T04:59:59.999Z', contexto())).toBe('31/03/2027 23:59');
    expect(instante('2027-04-01', contexto())).toBeNull();
    expect(instante('2027-13-01T00:00:00Z', contexto())).toBeNull();
  });

  it('un periodo de uno o varios meses', () => {
    const periodo = (desde: string, hasta: string) =>
      periodoDeDatos({ desde, hasta, cantidad: 1 }, 'periodo', contexto());
    expect(periodo('2027-03', '2027-03')).toBe('Marzo de 2027');
    expect(periodo('2027-03', '2027-04')).toBe('Marzo a abril de 2027');
    expect(periodo('2026-12', '2027-01')).toBe('Diciembre de 2026 a enero de 2027');
  });
});

describe('criterios 12 y 14: lo que no está en el catálogo no sale', () => {
  it('claves sueltas y anidadas: ni el nombre ni el valor en los datos; el nombre queda anotado', () => {
    const { datos, desconocidos } = describir('CAJA_CERRADA', null, {
      esperado: { efectivo: '1.00', nota: 'CanarioUno' },
      desglose: { moneda1: 1, notaDeSalud: 'CanarioDos' },
      otraCosa: 'CanarioTres',
    });
    expect(JSON.stringify(datos)).not.toMatch(/Canario|nota|otraCosa/);
    expect(desconocidos.sort()).toEqual(['desglose.notaDeSalud', 'esperado.nota', 'otraCosa']);
  });

  it('un nombre de dato raro no llega al registro técnico tal como es', () => {
    const { desconocidos } = describir('CAJA_ABIERTA', null, { 'DNI 70707070': 'x' });
    expect(desconocidos).toEqual(['(nombre no válido)']);
  });

  it('lo oculto a propósito no se anota', () => {
    const { datos, desconocidos } = describir('USUARIO_CREADO', null, {
      id: ID,
      dni: '70707070',
      nombres: 'Lucia',
      apellidos: 'Benites',
      rol: 'SECRETARIA',
      estado: 'ACTIVO',
    });
    expect(desconocidos).toEqual([]);
    expect(datos).toEqual([
      { dato: 'Rol', despues: 'Secretaria' },
      { dato: 'Estado', despues: 'Activo' },
    ]);
  });

  it('un campo editado que no se conoce no se nombra', () => {
    const { datos, desconocidos } = describir('ALUMNO_DATOS_EDITADOS', null, {
      campos: ['fichaMedica.alergias', 'fichaMedica.vacunaSecreta', 7],
    });
    expect(datos).toEqual([{ dato: 'Campos que cambiaron', despues: 'Alergias' }]);
    expect(desconocidos).toEqual(['campos']);
  });
});

describe('criterio 16: datos mal formados y cosas que ya no están', () => {
  it.each([[[1, 2]], ['texto'], [42], [true]])('un lado que no es un objeto (%o) no rompe nada', (lado) => {
    expect(describir('CAJA_ABIERTA', null, lado).datos).toEqual([
      { dato: 'Fecha', despues: 'No se puede mostrar' },
      { dato: 'Monto inicial', despues: 'No se puede mostrar' },
    ]);
    expect(describir('CONFIGURACION_ACTUALIZADA', lado, lado).datos).toEqual([
      { dato: 'Datos', despues: 'No se puede mostrar' },
    ]);
    expect(describir('USUARIO_CLAVE_CAMBIADA', lado, lado).datos).toEqual([]);
  });

  it('ninguna operación lanza con datos de cualquier forma', () => {
    const formas: unknown[] = [null, 0, '', [], {}, [null], { horario: [null], clases: 7, cupos: [{}], esperado: [] }];
    for (const accion of ACCIONES_DEL_CATALOGO) {
      for (const antes of formas) {
        for (const despues of formas) {
          expect(() => describir(accion, antes, despues, { pago: () => null, nombre: () => null })).not.toThrow();
        }
      }
    }
  });

  it('un pago o algo referido que ya no existe lo dice', () => {
    expect(
      describir('PAGO_RECHAZADO', null, { estado: 'RECHAZADO' }, { pago: () => 'NO_EXISTE' }).datos,
    ).toContainEqual({ dato: 'Monto', despues: 'Ya no existe' });
    expect(describir('RECUPERACION_AGENDADA', null, { claseId: ID }, { nombre: () => null }).datos).toEqual([
      { dato: 'Clase', despues: 'Ya no existe' },
    ]);
  });

  it('una operación que solo guarda el antes muestra el valor, sin antes', () => {
    expect(describir('PERMISO_SIN_PAGO_RETIRADO', { mes: '2027-03', tope: 4, usadas: 1 }, null).datos).toEqual([
      { dato: 'Mes', despues: 'Marzo de 2027' },
      { dato: 'Tope de clases', despues: '4' },
      { dato: 'Clases usadas', despues: '1' },
    ]);
  });

  it('las referencias de los datos solo llevan ids con forma de UUID', () => {
    const operacion = CATALOGO.get('CAJA_INGRESO_REGISTRADO')!;
    expect(referenciasDeLosDatos(operacion, { antes: null, despues: { cajaId: ID, alumnoId: 'no' } })).toEqual([
      { tipo: 'caja', id: ID },
    ]);
  });
});

describe('criterio 13: el motivo', () => {
  it.each([
    ['CIERRE_ANULADO', { visible: true, texto: 'Motivo' }],
    ['MATRICULA_HORARIO_CAMBIADO', { visible: true, texto: 'Motivo' }],
    ['COMENTARIO_RECHAZADO', { visible: false }],
    ['CAJA_ABIERTA', { visible: false }],
  ])('%s', (accion, esperado) => {
    expect(motivoVisible(CATALOGO.get(accion), 'Motivo')).toEqual(esperado);
  });

  it('sin motivo o con una operación desconocida, nada', () => {
    expect(motivoVisible(CATALOGO.get('CIERRE_ANULADO'), null)).toBeNull();
    expect(motivoVisible(undefined, 'Motivo')).toBeNull();
  });
});
