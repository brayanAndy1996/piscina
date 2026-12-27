import { describe, expect, it } from 'vitest';
import type { FilaDeInscripcionEnLinea } from '../../caja';
import { armarInscripcionesEnLinea, partirPorFechas } from './inscripciones-en-linea';

// El dominio puro de «Inscripciones en línea» (spec 044, criterios 8, 10 y 12).

const fila = (cambios: Partial<FilaDeInscripcionEnLinea> = {}): FilaDeInscripcionEnLinea => ({
  fecha: '2026-11-11',
  enviado_en: new Date('2026-11-10T14:00:00.000Z'),
  alumno_nombres: 'Ana',
  alumno_apellidos: 'Inventada',
  dni: '00000001',
  apoderado_nombres: null,
  apoderado_apellidos: null,
  celular: '900000001',
  plan: 'Plan de prueba',
  mes: '2026-11',
  meses: 1,
  metodo: 'YAPE',
  numero_operacion: '1',
  fecha_operacion: '2026-11-10',
  monto: '120.00',
  enviado_por_recepcion: false,
  verificado_por_nombres: 'Rosa',
  verificado_por_apellidos: 'Admin',
  comprobante_clave: 'clave-comprobante',
  foto_clave: null,
  ...cambios,
});

describe('armarInscripcionesEnLinea', () => {
  it('suma por método con decimales exactos, sin coma flotante', () => {
    const { totales } = armarInscripcionesEnLinea([
      fila({ monto: '0.10' }),
      fila({ monto: '0.20' }),
      fila({ monto: '100.20', metodo: 'TRANSFERENCIA' }),
    ]);

    expect(totales).toEqual({ cantidad: 3, yape: '0.30', transferencia: '100.20', monto: '100.50' });
  });

  it('sin filas, ceros', () => {
    expect(armarInscripcionesEnLinea([])).toEqual({
      inscripciones: [],
      totales: { cantidad: 0, yape: '0.00', transferencia: '0.00', monto: '0.00' },
    });
  });

  it('dice quién envió el comprobante, el periodo y si hay foto, y nunca copia las claves de los archivos', () => {
    const [una] = armarInscripcionesEnLinea([
      fila({
        enviado_por_recepcion: true,
        mes: '2026-12',
        meses: 3,
        foto_clave: 'clave-foto',
        apoderado_nombres: 'Rosa',
        apoderado_apellidos: 'Madre',
      }),
    ]).inscripciones;

    expect(una).toMatchObject({
      comprobantePor: 'RECEPCION',
      periodo: { desde: '2026-12', hasta: '2027-02', cantidad: 3 },
      conFoto: true,
      apoderado: { nombres: 'Rosa', apellidos: 'Madre' },
    });
    expect(JSON.stringify(una)).not.toContain('clave-');
  });
});

describe('partirPorFechas', () => {
  const partir = (porDia: [string, number][], desde = '2026-12-01', hasta = '2026-12-31') =>
    partirPorFechas({ porDia: porDia.map(([fecha, cantidad]) => ({ fecha, cantidad })), desde, hasta, tope: 200 });

  it('sin filas, una sola parte con 0', () => {
    expect(partir([])).toEqual([{ desde: '2026-12-01', hasta: '2026-12-31', cantidad: 0 }]);
  });

  it('el ejemplo de la especificación: 150, 60 y 140 salen en dos partes', () => {
    expect(
      partir([
        ['2026-12-01', 150],
        ['2026-12-05', 60],
        ['2026-12-10', 140],
      ]),
    ).toEqual([
      { desde: '2026-12-01', hasta: '2026-12-04', cantidad: 150 },
      { desde: '2026-12-05', hasta: '2026-12-31', cantidad: 200 },
    ]);
  });

  it('200 justas caben en una parte y 201 no', () => {
    expect(
      partir([
        ['2026-12-01', 199],
        ['2026-12-02', 1],
      ]),
    ).toHaveLength(1);
    expect(
      partir([
        ['2026-12-01', 200],
        ['2026-12-02', 1],
      ]),
    ).toEqual([
      { desde: '2026-12-01', hasta: '2026-12-01', cantidad: 200 },
      { desde: '2026-12-02', hasta: '2026-12-31', cantidad: 1 },
    ]);
  });

  it('un día que solo pasa del tope queda en su propia parte, también si es el primero del rango', () => {
    expect(
      partir(
        [
          ['2026-11-01', 201],
          ['2026-11-03', 1],
        ],
        '2026-11-01',
        '2026-11-10',
      ),
    ).toEqual([
      { desde: '2026-11-01', hasta: '2026-11-02', cantidad: 201 },
      { desde: '2026-11-03', hasta: '2026-11-10', cantidad: 1 },
    ]);
  });

  it('el día anterior al primero de la parte siguiente cruza el mes y el año', () => {
    expect(
      partir(
        [
          ['2026-12-30', 150],
          ['2027-01-01', 100],
        ],
        '2026-12-01',
        '2027-01-02',
      ),
    ).toEqual([
      { desde: '2026-12-01', hasta: '2026-12-31', cantidad: 150 },
      { desde: '2027-01-01', hasta: '2027-01-02', cantidad: 100 },
    ]);
  });
});
