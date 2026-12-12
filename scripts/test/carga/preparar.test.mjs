// Pruebas de lo que no necesita base de la preparación de la base de carga (spec 026, criterios 5, 6 y 22).
import { describe, expect, it } from 'vitest';
import {
  academiasQueFaltan,
  argumentosDeSiembra,
  leerDatosAjenos,
  leerNombresDeAcademias,
  rutaDeTsx,
} from '../../carga/preparar.mjs';

describe('argumentosDeSiembra', () => {
  it('pasa solo los parámetros que se dieron, en orden fijo', () => {
    expect(argumentosDeSiembra({ alumnos: '50', semilla: '7' })).toEqual(['--semilla', '7', '--alumnos', '50']);
    expect(argumentosDeSiembra({ confirmar: 'x_carga' })).toEqual([]);
  });
});

describe('rutaDeTsx', () => {
  it('encuentra la CLI de tsx del backend', () => {
    expect(rutaDeTsx()).toMatch(/tsx/);
  });
});

describe('leerDatosAjenos', () => {
  it('cuenta como vacía una base sin tablas, sin consultar nada más', async () => {
    const consultas = [];
    const cliente = {
      query: async (texto) => {
        consultas.push(texto);
        return { rows: [{ academias: false, superadmins: false }] };
      },
    };
    expect(await leerDatosAjenos(cliente)).toEqual({ academiasAjenas: 0, superadmins: 0, filasSinAcademiaDeCarga: 0 });
    expect(consultas).toHaveLength(1);
  });
});

describe('academiasQueFaltan', () => {
  it('nombra las academias del manifiesto que la base no tiene', () => {
    expect(academiasQueFaltan(['carga-1', 'carga-2', 'carga-3'], ['carga-3', 'carga-1', 'otra'])).toEqual(['carga-2']);
    expect(academiasQueFaltan(['carga-1'], ['carga-1'])).toEqual([]);
  });
});

describe('leerNombresDeAcademias', () => {
  it('con una base sin tablas no consulta nada más', async () => {
    const consultas = [];
    const cliente = {
      query: async (texto) => {
        consultas.push(texto);
        return { rows: [{ academias: false }] };
      },
    };
    expect(await leerNombresDeAcademias(cliente)).toEqual([]);
    expect(consultas).toHaveLength(1);
  });

  it('lee los nombres con el contexto de plataforma, en una transacción de solo lectura que siempre se cierra', async () => {
    const consultas = [];
    const cliente = {
      query: async (texto) => {
        consultas.push(texto);
        if (texto.includes('to_regclass')) return { rows: [{ academias: true }] };
        if (texto.includes('nombre_corto')) return { rows: [{ nombre: 'carga-1' }, { nombre: 'ajena' }] };
        return { rows: [] };
      },
    };
    expect(await leerNombresDeAcademias(cliente)).toEqual(['carga-1', 'ajena']);
    expect(consultas[1]).toBe('BEGIN READ ONLY');
    expect(consultas.at(-1)).toBe('ROLLBACK');
  });
});
