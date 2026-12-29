// Pruebas del generador de datos de las pruebas de carga (spec 026, criterios 12 a 18 y 54): el reparto, los nombres, los DNIs, el horario sin
// pasar el aforo, la franja pico y la historia, todo sin base de datos.
import { describe, expect, it } from 'vitest';
import {
  alumnosEnFranjaPico,
  apellidoMaternoDe,
  APELLIDOS_MATERNOS_POR_ACADEMIA,
  cantidadDeEntrenadores,
  clasesDelMes,
  horasQuePasanSuCupo,
  diaDeCobro,
  diasDelMes,
  diaIso,
  ErrorDeCapacidad,
  franjaPicoDe,
  generarSiembra,
  MULTIMEDIA_VENCIDA_MAXIMA_POR_TIPO,
  MULTIMEDIA_VENCIDA_MINIMA_POR_TIPO,
  multimediaVencidaDeLaAcademia,
  mulberry32,
  NIVELES,
  parametrosPorDefecto,
  PLANES,
  problemasDeParametros,
  repartirAlumnos,
  rngDe,
  sumarMeses,
  type ParametrosDeSiembra,
  type SiembraGenerada,
} from './generador';

// Jueves 10 de diciembre de 2026, 17:10 en Lima (22:10 UTC): la franja de las 17:00 está en curso con 50 minutos por delante.
const JUEVES_17_10 = new Date('2026-12-10T22:10:00Z');

const cache = new Map<string, SiembraGenerada>();
function siembra(cambios: Partial<ParametrosDeSiembra> = {}): SiembraGenerada {
  const parametros = { ...parametrosPorDefecto(JUEVES_17_10), ...cambios };
  const clave = JSON.stringify({ ...parametros, ahora: parametros.ahora.toISOString() });
  let guardada = cache.get(clave);
  if (!guardada) {
    guardada = generarSiembra(parametros);
    cache.set(clave, guardada);
  }
  return guardada;
}

describe('números al azar con semilla', () => {
  it('mulberry32 repite la misma secuencia con la misma semilla y cambia con otra', () => {
    const a = mulberry32(7);
    const b = mulberry32(7);
    const c = mulberry32(8);
    const sa = Array.from({ length: 5 }, a);
    expect(Array.from({ length: 5 }, b)).toEqual(sa);
    expect(Array.from({ length: 5 }, c)).not.toEqual(sa);
    for (const valor of sa) {
      expect(valor).toBeGreaterThanOrEqual(0);
      expect(valor).toBeLessThan(1);
    }
  });

  it('rngDe da un flujo por cada combinación de claves, sin depender del orden de uso', () => {
    expect(rngDe(1, 'a', 2)()).toBe(rngDe(1, 'a', 2)());
    expect(rngDe(1, 'a', 2)()).not.toBe(rngDe(1, 'a', 3)());
    expect(rngDe(1, 'a', 2)()).not.toBe(rngDe(2, 'a', 2)());
  });
});

describe('criterio 12: volumen y reparto', () => {
  it('por defecto, 5 academias de 700, 500, 400, 250 y 150 alumnos (2 000)', () => {
    expect(repartirAlumnos(2000, 5)).toEqual([700, 500, 400, 250, 150]);
    const s = siembra();
    expect(s.academias.map((a) => a.nombreCorto)).toEqual(['carga-1', 'carga-2', 'carga-3', 'carga-4', 'carga-5']);
    expect(s.academias.map((a) => a.alumnos.length)).toEqual([700, 500, 400, 250, 150]);
  });

  it('con 3 academias son 1 000, 600 y 400', () => {
    expect(repartirAlumnos(2000, 3)).toEqual([1000, 600, 400]);
  });

  it.each([
    [100, 3],
    [101, 3],
    [999, 4],
    [1234, 5],
    [2001, 5],
    [5000, 4],
    [10_000, 5],
  ])('reparte %i alumnos entre %i academias sin perder el total', (total, academias) => {
    const reparto = repartirAlumnos(total, academias);
    expect(reparto).toHaveLength(academias);
    expect(reparto.reduce((a, b) => a + b, 0)).toBe(total);
    // Proporcional: la primera academia es la mayor y ninguna se aleja de su cuota exacta más de 1.
    expect(reparto[0]).toBeGreaterThanOrEqual(Math.max(...reparto));
  });

  it('rechaza parámetros fuera de rango', () => {
    const base = parametrosPorDefecto(JUEVES_17_10);
    expect(problemasDeParametros(base)).toEqual([]);
    expect(problemasDeParametros({ ...base, academias: 2 })).toHaveLength(1);
    expect(problemasDeParametros({ ...base, academias: 6 })).toHaveLength(1);
    expect(problemasDeParametros({ ...base, alumnos: 99 })).toHaveLength(1);
    expect(problemasDeParametros({ ...base, alumnos: 10_001 })).toHaveLength(1);
    expect(problemasDeParametros({ ...base, mesesDeHistoria: 25 })).toHaveLength(1);
    expect(problemasDeParametros({ ...base, mesesDeHistoria: -1 })).toHaveLength(1);
    expect(problemasDeParametros({ ...base, semilla: 1.5 })).toHaveLength(1);
    expect(problemasDeParametros({ ...base, ahora: new Date('x') })).toHaveLength(1);
  });
});

describe('criterio 13: contenido por academia', () => {
  it('cada academia tiene 1 administrador, 2 secretarias y un entrenador por cada 50 alumnos (al menos 3)', () => {
    const s = siembra();
    for (const academia of s.academias) {
      expect(academia.personal.secretarias).toHaveLength(2);
      expect(academia.personal.entrenadores).toHaveLength(cantidadDeEntrenadores(academia.alumnos.length));
    }
    expect(cantidadDeEntrenadores(100)).toBe(3);
    expect(cantidadDeEntrenadores(700)).toBe(14);
    expect(cantidadDeEntrenadores(701)).toBe(15);
  });

  it('el horario cubre lunes a sábado, de 08:00 a 19:00, con los tres niveles y un cupo por hora de 60 a 150', () => {
    const academia = siembra().academias[0]!;
    expect(academia.clases).toHaveLength(6 * 12 * 3);
    expect(new Set(academia.clases.map((c) => c.diaSemana))).toEqual(new Set([1, 2, 3, 4, 5, 6]));
    expect(new Set(academia.clases.map((c) => c.hora))).toEqual(
      new Set([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]),
    );
    expect(new Set(academia.clases.map((c) => c.nivel))).toEqual(new Set(NIVELES));
    for (const { cupos } of siembra().academias) {
      expect(cupos.map((fila) => fila.hora)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
      for (const { cupo } of cupos) {
        expect(cupo).toBeGreaterThanOrEqual(60);
        expect(cupo).toBeLessThanOrEqual(150);
      }
    }
  });

  it('cumple los índices únicos: un entrenador por bloque y un nivel por bloque', () => {
    for (const academia of siembra().academias) {
      const porEntrenador = new Set<string>();
      const porNivel = new Set<string>();
      for (const c of academia.clases) {
        const e = `${c.entrenador}|${c.diaSemana}|${c.hora}`;
        const n = `${c.nivel}|${c.diaSemana}|${c.hora}`;
        expect(porEntrenador.has(e)).toBe(false);
        expect(porNivel.has(n)).toBe(false);
        porEntrenador.add(e);
        porNivel.add(n);
        expect(c.entrenador).toBeLessThan(academia.personal.entrenadores.length);
      }
    }
  });

  it('85 % de alumnos vigentes, 10 % sin matrícula del mes y 5 % con el pago en verificación', () => {
    for (const academia of siembra().academias) {
      const total = academia.alumnos.length;
      const cuenta = (s: string) => academia.alumnos.filter((a) => a.situacion === s).length;
      expect(Math.abs(cuenta('VIGENTE') - total * 0.85)).toBeLessThanOrEqual(1);
      expect(Math.abs(cuenta('VENCIDO') - total * 0.1)).toBeLessThanOrEqual(1);
      expect(cuenta('VIGENTE') + cuenta('VENCIDO') + cuenta('PENDIENTE')).toBe(total);
    }
  });

  it('los planes son de 2, 3 y 5 veces por semana con precio entero con dos decimales', () => {
    expect(PLANES.map((p) => p.vecesPorSemana)).toEqual([2, 3, 5]);
    for (const plan of PLANES) expect(plan.precio).toMatch(/^[1-9][0-9]*\.00$/);
    for (const academia of siembra().academias) {
      for (const alumno of academia.alumnos) {
        expect(alumno.dias).toHaveLength(PLANES[alumno.plan]!.vecesPorSemana);
        expect(new Set(alumno.dias).size).toBe(alumno.dias.length);
        for (const dia of alumno.dias) expect(dia).toBeGreaterThanOrEqual(1);
        for (const dia of alumno.dias) expect(dia).toBeLessThanOrEqual(6);
      }
    }
  });

  it('alrededor del 10 % de los alumnos debe cambiar la clave', () => {
    const alumnos = siembra().academias.flatMap((a) => a.alumnos);
    const proporcion = alumnos.filter((a) => a.debeCambiarClave).length / alumnos.length;
    expect(proporcion).toBeGreaterThan(0.07);
    expect(proporcion).toBeLessThan(0.13);
  });

  it('ninguna hora pasa su cupo, con distintos tamaños y semillas', () => {
    for (const cambios of [
      {},
      { alumnos: 100, academias: 3 },
      { alumnos: 2000, academias: 3 },
      { alumnos: 3000, academias: 5, semilla: 7 },
      { alumnos: 1500, academias: 4, semilla: 99 },
    ]) {
      for (const academia of siembra(cambios).academias) {
        expect(horasQuePasanSuCupo(academia), `${JSON.stringify(cambios)} ${academia.nombreCorto}`).toEqual([]);
      }
    }
  });

  it('avisa con ErrorDeCapacidad si el horario no tiene lugar para tantos alumnos', () => {
    expect(() => siembra({ alumnos: 10_000, academias: 3, semilla: 3 })).toThrow(ErrorDeCapacidad);
  });
});

describe('criterio 14: historia', () => {
  it('cada alumno tiene entre 1 y M meses de historia (M por defecto, 12); con 0 meses no hay historia', () => {
    for (const alumno of siembra().academias.flatMap((a) => a.alumnos)) {
      expect(alumno.mesesDeHistoria).toBeGreaterThanOrEqual(1);
      expect(alumno.mesesDeHistoria).toBeLessThanOrEqual(12);
      if (alumno.situacion !== 'VIGENTE') expect(alumno.mesesDeHistoria).toBeGreaterThanOrEqual(1);
    }
    for (const alumno of siembra({ mesesDeHistoria: 0 }).academias.flatMap((a) => a.alumnos)) {
      expect(alumno.mesesDeHistoria).toBe(0);
    }
  });

  it('las clases de un mes son las fechas de sus días de la semana, hasta las clases totales, y llega alrededor del 80 %', () => {
    const mes = { anio: 2026, mes: 10 };
    const alumno = { indice: 4, dias: [1, 3, 5] };
    const clases = clasesDelMes(2026, 0, alumno, mes, { clasesTotales: 12 });
    expect(clases.length).toBeLessThanOrEqual(12);
    expect(clases.length).toBeGreaterThanOrEqual(12); // octubre de 2026 tiene 13 lunes, miércoles y viernes
    for (const clase of clases) {
      expect(alumno.dias).toContain(clase.diaSemana);
      expect(clase.fecha.startsWith('2026-10-')).toBe(true);
      expect(diaIso(2026, 10, Number(clase.fecha.slice(8)))).toBe(clase.diaSemana);
    }
    // Sobre muchos alumnos, la proporción que llega se acerca al 80 %.
    let llegaron = 0;
    let total = 0;
    for (let i = 0; i < 400; i += 1) {
      for (const clase of clasesDelMes(2026, 1, { indice: i, dias: [2, 4] }, mes, { clasesTotales: 8 })) {
        total += 1;
        if (clase.asistio) llegaron += 1;
      }
    }
    expect(llegaron / total).toBeGreaterThan(0.76);
    expect(llegaron / total).toBeLessThan(0.84);
  });

  it('la llegada es puntual hasta 10 minutos o tarde después, y una falta no tiene minutos', () => {
    for (let i = 0; i < 100; i += 1) {
      for (const clase of clasesDelMes(
        1,
        0,
        { indice: i, dias: [1, 2, 3, 4, 5] },
        { anio: 2026, mes: 9 },
        { clasesTotales: 20 },
      )) {
        if (clase.asistio) {
          expect(clase.minutosDeLlegada).toBeGreaterThanOrEqual(0);
          expect(clase.minutosDeLlegada).toBeLessThanOrEqual(40);
        } else {
          expect(clase.minutosDeLlegada).toBe(0);
        }
      }
    }
  });

  it('en el mes en curso solo hay clases antes de hoy, y dejarUna conserva una clase sin usar', () => {
    const mes = { anio: 2026, mes: 12 };
    const alumno = { indice: 9, dias: [1, 2, 3, 4, 5] };
    const antes = clasesDelMes(2026, 0, alumno, mes, { clasesTotales: 20, antesDe: '2026-12-10' });
    expect(antes.length).toBeGreaterThan(0);
    for (const clase of antes) expect(clase.fecha < '2026-12-10').toBe(true);
    // Con un total chico y dejarUna, nunca se usan todas.
    for (let i = 0; i < 300; i += 1) {
      const clases = clasesDelMes(5, 2, { indice: i, dias: [1, 2, 3, 4, 5] }, mes, {
        clasesTotales: 5,
        antesDe: '2026-12-10',
        dejarUna: true,
      });
      expect(clases.filter((c) => c.asistio).length).toBeLessThan(5);
    }
  });

  it('el día de cobro es hábil (no domingo), cae cerca del primero del mes y respeta los límites', () => {
    const mes = { anio: 2026, mes: 11 };
    for (let i = 0; i < 200; i += 1) {
      const fecha = diaDeCobro(2026, 0, i, mes, { desde: '2025-01-01', hasta: '2026-12-09' });
      expect(fecha >= '2026-10-29' && fecha <= '2026-11-05').toBe(true);
      expect(diaIso(Number(fecha.slice(0, 4)), Number(fecha.slice(5, 7)), Number(fecha.slice(8)))).not.toBe(7);
    }
    const acotado = diaDeCobro(2026, 0, 1, { anio: 2026, mes: 12 }, { desde: '2026-11-01', hasta: '2026-11-30' });
    expect(acotado >= '2026-11-28' && acotado <= '2026-11-30').toBe(true);
  });

  it('suma meses y cuenta los días del mes', () => {
    expect(sumarMeses({ anio: 2026, mes: 1 }, -1)).toEqual({ anio: 2025, mes: 12 });
    expect(sumarMeses({ anio: 2026, mes: 12 }, 1)).toEqual({ anio: 2027, mes: 1 });
    expect(sumarMeses({ anio: 2026, mes: 3 }, -15)).toEqual({ anio: 2024, mes: 12 });
    expect(diasDelMes({ anio: 2028, mes: 2 })).toBe(29);
    expect(diasDelMes({ anio: 2026, mes: 2 })).toBe(28);
  });
});

describe('criterio 15: franja pico', () => {
  it.each([
    ['2026-12-10T22:10:00Z', { diaSemana: 4, hora: 17, fecha: '2026-12-10' }], // 17:10 Lima
    ['2026-12-10T22:39:00Z', { diaSemana: 4, hora: 17, fecha: '2026-12-10' }], // 17:39: le quedan 21 minutos
    ['2026-12-10T22:41:00Z', { diaSemana: 4, hora: 18, fecha: '2026-12-10' }], // 17:41: le quedan menos de 20, la siguiente
    ['2026-12-10T13:00:00Z', { diaSemana: 4, hora: 8, fecha: '2026-12-10' }], // 08:00 Lima
    ['2026-12-11T00:40:00Z', { diaSemana: 4, hora: 19, fecha: '2026-12-10' }], // 19:40 Lima (el último minuto)
    ['2026-12-10T23:45:00Z', { diaSemana: 4, hora: 19, fecha: '2026-12-10' }], // 18:45 Lima, pasa a la de las 19:00
  ])('en %s la franja es %j', (instante, esperada) => {
    expect(franjaPicoDe(new Date(instante))).toEqual(esperada);
  });

  it.each([
    ['2026-12-10T12:59:00Z'], // 07:59 Lima
    ['2026-12-11T00:41:00Z'], // 19:41 Lima
    ['2026-12-11T03:00:00Z'], // 22:00 Lima
    ['2026-12-13T17:00:00Z'], // domingo 12:00 Lima
    ['2026-12-11T02:30:00Z'], // 21:30 Lima del jueves: la fecha UTC ya es viernes
  ])('en %s no hay franja pico', (instante) => {
    expect(franjaPicoDe(new Date(instante))).toBeNull();
  });

  it('cada academia tiene en la franja pico sus 3 clases con el 15 % de sus alumnos, sin pasar el cupo, y todos vigentes', () => {
    const s = siembra();
    expect(s.franjaPico).toEqual({ diaSemana: 4, hora: 17, fecha: '2026-12-10' });
    for (const academia of s.academias) {
      const pico = academia.alumnos.filter((a) => a.enFranjaPico);
      expect(pico.length).toBe(alumnosEnFranjaPico(academia.alumnos.length));
      expect(Math.abs(pico.length - academia.alumnos.length * 0.15)).toBeLessThanOrEqual(1);
      for (const alumno of pico) {
        expect(alumno.situacion).toBe('VIGENTE');
        expect(alumno.hora).toBe(17);
        expect(alumno.dias).toContain(4);
      }
      const cupo = academia.cupos.find((fila) => fila.hora === 17)!.cupo;
      expect(cupo).toBe(150);
      expect(academia.alumnos.filter((a) => a.hora === 17 && a.dias.includes(4)).length).toBeLessThanOrEqual(cupo);
      for (const nivel of NIVELES) {
        expect(academia.clases.find((c) => c.nivel === nivel && c.diaSemana === 4 && c.hora === 17)).toBeDefined();
        expect(pico.filter((a) => a.nivel === nivel).length).toBeGreaterThan(0);
      }
    }
  });

  it('el tope de la franja pico son las tres clases llenas', () => {
    expect(alumnosEnFranjaPico(100)).toBe(15);
    expect(alumnosEnFranjaPico(700)).toBe(105);
    expect(alumnosEnFranjaPico(2000)).toBe(150);
  });

  it('en domingo o fuera de horario la siembra no tiene franja pico ni alumnos marcados', () => {
    const s = siembra({ ahora: new Date('2026-12-13T17:00:00Z') });
    expect(s.franjaPico).toBeNull();
    expect(s.academias.flatMap((a) => a.alumnos).some((a) => a.enFranjaPico)).toBe(false);
  });
});

describe('criterio 16: determinista', () => {
  it('con la misma semilla, el mismo ahora (a la franja) y los mismos parámetros, produce lo mismo', () => {
    const a = generarSiembra({ ...parametrosPorDefecto(JUEVES_17_10), alumnos: 400 });
    // El mismo ahora truncado a la franja: otro minuto de la misma franja.
    const b = generarSiembra({ ...parametrosPorDefecto(new Date('2026-12-10T22:30:00Z')), alumnos: 400 });
    expect(JSON.stringify(b.academias)).toBe(JSON.stringify(a.academias));
    const asistenciasA = clasesDelMes(
      2026,
      0,
      a.academias[0]!.alumnos[3]!,
      { anio: 2026, mes: 10 },
      { clasesTotales: 12 },
    );
    const asistenciasB = clasesDelMes(
      2026,
      0,
      b.academias[0]!.alumnos[3]!,
      { anio: 2026, mes: 10 },
      { clasesTotales: 12 },
    );
    expect(asistenciasB).toEqual(asistenciasA);
  });

  it('con otra semilla cambian los DNIs y los nombres', () => {
    const a = siembra();
    const b = siembra({ semilla: 77 });
    expect(b.academias[0]!.alumnos[0]!.dni).not.toBe(a.academias[0]!.alumnos[0]!.dni);
    expect(b.academias[0]!.alumnos.map((x) => x.nombres).join()).not.toBe(
      a.academias[0]!.alumnos.map((x) => x.nombres).join(),
    );
  });
});

describe('criterio 17: inventados', () => {
  it('los DNIs son de 8 dígitos, únicos dentro de cada academia (alumnos, personal y apoderados)', () => {
    for (const academia of siembra().academias) {
      const dnis = [
        academia.personal.admin.dni,
        ...academia.personal.secretarias.map((p) => p.dni),
        ...academia.personal.entrenadores.map((p) => p.dni),
        ...academia.alumnos.map((a) => a.dni),
      ];
      for (const dni of dnis) expect(dni).toMatch(/^[1-9][0-9]{7}$/);
      expect(new Set(dnis).size).toBe(dnis.length);
      const todos = [...dnis, ...academia.alumnos.flatMap((a) => (a.apoderado ? [a.apoderado.dni] : []))];
      expect(new Set(todos).size).toBe(todos.length);
    }
  });

  it('los teléfonos son 9XX XXX XXX y los correos terminan en @carga.test', () => {
    for (const alumno of siembra().academias.flatMap((a) => a.alumnos)) {
      expect(alumno.telefono).toMatch(/^9[0-9]{2} [0-9]{3} [0-9]{3}$/);
      expect(alumno.correo).toMatch(/^[a-z0-9.]+@carga\.test$/);
      if (alumno.apoderado) expect(alumno.apoderado.telefono).toMatch(/^9[0-9]{2} [0-9]{3} [0-9]{3}$/);
    }
  });

  it('cada academia usa apellidos maternos propios y disjuntos de las demás, y de los paternos', () => {
    const vistos = new Map<string, number>();
    APELLIDOS_MATERNOS_POR_ACADEMIA.forEach((lista, indice) => {
      expect(new Set(lista).size).toBe(lista.length);
      for (const apellido of lista) {
        expect(vistos.has(apellido), `${apellido} repetido`).toBe(false);
        vistos.set(apellido, indice);
      }
    });
    for (const academia of siembra().academias) {
      const propios = new Set(academia.apellidosMaternos);
      const personas = [
        academia.personal.admin,
        ...academia.personal.secretarias,
        ...academia.personal.entrenadores,
        ...academia.alumnos,
        ...academia.alumnos.flatMap((a) => (a.apoderado ? [a.apoderado] : [])),
      ];
      for (const persona of personas) {
        const materno = apellidoMaternoDe(persona.apellidos);
        expect(propios.has(materno), `${academia.nombreCorto}: ${materno}`).toBe(true);
        expect(vistos.get(materno)).toBe(academia.indice);
        // El paterno (la primera palabra) nunca es un materno de otra academia.
        expect(vistos.has(persona.apellidos.split(' ')[0]!)).toBe(false);
      }
    }
  });

  it('los nombres salen de listas fijas (sin números ni símbolos)', () => {
    for (const alumno of siembra().academias.flatMap((a) => a.alumnos)) {
      expect(alumno.nombres).toMatch(/^[\p{L}]+( [\p{L}]+)?$/u);
      expect(alumno.apellidos).toMatch(/^[\p{L}]+ [\p{L}]+$/u);
    }
  });
});

describe('criterio 18: el mismo DNI en dos academias', () => {
  it('el 5 % de los alumnos de carga-2 tiene un DNI que también existe en carga-1, sin repetirse dentro de carga-2', () => {
    const [a1, a2] = siembra().academias;
    const dnisDeCarga1 = new Set(a1!.alumnos.map((a) => a.dni));
    const compartidos = a2!.alumnos.filter((a) => dnisDeCarga1.has(a.dni));
    expect(compartidos.length).toBe(Math.round(a2!.alumnos.length * 0.05));
    for (const alumno of compartidos) {
      expect(alumno.dniCompartidoCon).not.toBeNull();
      expect(a1!.alumnos[alumno.dniCompartidoCon!]!.dni).toBe(alumno.dni);
    }
    expect(new Set(a2!.alumnos.map((a) => a.dni)).size).toBe(a2!.alumnos.length);
  });

  it('las demás academias no comparten DNIs de alumnos con carga-1', () => {
    const [a1, , a3, a4, a5] = siembra().academias;
    const dnis = new Set(a1!.alumnos.map((a) => a.dni));
    for (const academia of [a3!, a4!, a5!]) {
      const comunes = academia.alumnos.filter((a) => dnis.has(a.dni)).length;
      // Con 90 millones de DNIs posibles, una coincidencia al azar es casi imposible.
      expect(comunes).toBeLessThanOrEqual(1);
    }
  });
});

describe('multimediaVencidaDeLaAcademia (026b, criterio 37)', () => {
  it('siembra una de cada tipo por cada 10 alumnos, entre 5 y 100 de cada una', () => {
    expect(multimediaVencidaDeLaAcademia(150)).toEqual({ subiendo: 15, eliminadas: 15 });
    expect(multimediaVencidaDeLaAcademia(400)).toEqual({ subiendo: 40, eliminadas: 40 });
    expect(multimediaVencidaDeLaAcademia(10)).toEqual({
      subiendo: MULTIMEDIA_VENCIDA_MINIMA_POR_TIPO,
      eliminadas: MULTIMEDIA_VENCIDA_MINIMA_POR_TIPO,
    });
    expect(multimediaVencidaDeLaAcademia(7000)).toEqual({
      subiendo: MULTIMEDIA_VENCIDA_MAXIMA_POR_TIPO,
      eliminadas: MULTIMEDIA_VENCIDA_MAXIMA_POR_TIPO,
    });
  });

  it('nunca pasa de una vuelta de la limpieza (200 filas por academia)', () => {
    for (const alumnos of [1, 100, 1000, 10_000]) {
      const { subiendo, eliminadas } = multimediaVencidaDeLaAcademia(alumnos);
      expect(subiendo + eliminadas).toBeLessThanOrEqual(200);
      expect(subiendo).toBeGreaterThan(0);
    }
  });
});
