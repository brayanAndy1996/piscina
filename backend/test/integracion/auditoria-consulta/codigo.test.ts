// spec: 036-auditoria-avanzada (pruebas protegidas)
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AppReportes } from '../../utilidades/reportes';
import { OPERACIONES, operacion } from './catalogo-de-la-spec';
import {
  cerrarApp036,
  cookieDe,
  crearApp036,
  crearEscenario036,
  exigirRutas036,
  MARZO,
  sembrar,
  todasLasFilas,
} from './utilidades';

// Criterio 15 (crítico, RNF-06): una prueba lee el código y falla si alguna operación que se registra en la auditoría de una academia no está en el
// catálogo, para que cada historia futura la agregue. Lee los argumentos `accion` de `registrarEnAcademia` e `insertarEnAuditoriaDeAcademia` (textos,
// constantes, condicionales y propiedades `accion…` de otros objetos) y, si alguno no se puede resolver, falla: así no se escapa ninguna. Las de la
// plataforma se excluyen por su función, no por su nombre. Luego la API describe un registro de cada una.

const RAIZ = path.resolve(__dirname, '..', '..', '..', 'src');
const DE_ACADEMIA = ['registrarEnAcademia', 'insertarEnAuditoriaDeAcademia'];
const DE_PLATAFORMA = ['registrarEnPlataforma', 'insertarEnAuditoriaPlataforma'];
/** La envoltura que pasa la entrada de quien llama y la inserción: no registran nada propio. */
const LA_PROPIA_AUDITORIA = ['modulos/auditoria/auditoria.service.ts', 'modulos/auditoria/insercion.ts'];

interface Fuente {
  archivo: string;
  texto: string;
}

function fuentes(carpeta = RAIZ): Fuente[] {
  return fs.readdirSync(carpeta, { withFileTypes: true }).flatMap((entrada) => {
    const ruta = path.join(carpeta, entrada.name);
    if (entrada.isDirectory()) return entrada.name === 'generated' ? [] : fuentes(ruta);
    if (!entrada.name.endsWith('.ts') || entrada.name.endsWith('.test.ts')) return [];
    return [{ archivo: path.relative(RAIZ, ruta).split(path.sep).join('/'), texto: fs.readFileSync(ruta, 'utf8') }];
  });
}

function nombreDeLaLlamada(llamada: ts.CallExpression): string {
  const f = llamada.expression;
  if (ts.isIdentifier(f)) return f.text;
  return ts.isPropertyAccessExpression(f) ? f.name.text : '';
}

function operacionesDe(codigo: readonly Fuente[]): { acciones: Set<string>; sinResolver: string[] } {
  const arboles = codigo.map((f) => ({
    ...f,
    arbol: ts.createSourceFile(f.archivo, f.texto, ts.ScriptTarget.Latest, true),
  }));
  /** Constantes `const X = …` por nombre y propiedades `accion…: …` de objetos (salvo las de una llamada de plataforma). */
  const constantes = new Map<string, ts.Expression[]>();
  const propiedades = new Map<string, ts.Expression[]>();
  const agregar = (mapa: Map<string, ts.Expression[]>, clave: string, valor: ts.Expression): void => {
    mapa.set(clave, [...(mapa.get(clave) ?? []), valor]);
  };
  const recorrer = (nodo: ts.Node, visitar: (n: ts.Node) => boolean): void => {
    if (visitar(nodo)) ts.forEachChild(nodo, (hijo) => recorrer(hijo, visitar));
  };
  for (const { arbol } of arboles) {
    recorrer(arbol, (n) => {
      if (ts.isCallExpression(n) && DE_PLATAFORMA.includes(nombreDeLaLlamada(n))) return false;
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer)
        agregar(constantes, n.name.text, n.initializer);
      if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && /^accion/.test(n.name.text))
        agregar(propiedades, n.name.text, n.initializer);
      return true;
    });
  }

  const sinResolver: string[] = [];
  const acciones = new Set<string>();
  const vistas = new Set<ts.Expression>();
  const resolver = (expresion: ts.Expression, donde: string): void => {
    if (vistas.has(expresion)) return;
    vistas.add(expresion);
    if (ts.isStringLiteralLike(expresion)) acciones.add(expresion.text);
    else if (ts.isConditionalExpression(expresion)) {
      resolver(expresion.whenTrue, donde);
      resolver(expresion.whenFalse, donde);
    } else if (
      ts.isParenthesizedExpression(expresion) ||
      ts.isAsExpression(expresion) ||
      ts.isSatisfiesExpression(expresion)
    ) {
      resolver(expresion.expression, donde);
    } else if (ts.isIdentifier(expresion) && constantes.has(expresion.text)) {
      for (const valor of constantes.get(expresion.text)!) resolver(valor, donde);
    } else if (ts.isPropertyAccessExpression(expresion) && propiedades.has(expresion.name.text)) {
      for (const valor of propiedades.get(expresion.name.text)!) resolver(valor, donde);
    } else sinResolver.push(`${donde}: ${expresion.getText()}`);
  };

  for (const { archivo, arbol } of arboles) {
    if (LA_PROPIA_AUDITORIA.includes(archivo)) continue;
    recorrer(arbol, (n) => {
      if (!ts.isCallExpression(n) || !DE_ACADEMIA.includes(nombreDeLaLlamada(n))) return true;
      const entrada = [...n.arguments].reverse().find(ts.isObjectLiteralExpression);
      const propiedad = entrada?.properties.find((p) => p.name?.getText() === 'accion');
      if (propiedad && ts.isPropertyAssignment(propiedad)) resolver(propiedad.initializer, archivo);
      else if (propiedad && ts.isShorthandPropertyAssignment(propiedad)) resolver(propiedad.name, archivo);
      else sinResolver.push(`${archivo}: ${n.getText().slice(0, 120)}`);
      return true;
    });
  }
  return { acciones, sinResolver };
}

const codigo = fuentes();
const { acciones, sinResolver } = operacionesDe(codigo);

describe('criterio 15: cada operación que el código registra está en el catálogo', () => {
  it('el lector encuentra las operaciones y avisa de lo que no puede resolver (no pasa en vacío)', () => {
    const muestra = operacionesDe([
      {
        archivo: 'modulos/x.ts',
        texto: `const accion = a ? 'UNA_COSA' : 'OTRA_COSA';
          registrarEnAcademia(tx, { accion });
          insertarEnAuditoriaDeAcademia(c, id, f, { accion: nombreQueNadieDefine });
          registrarEnAcademia(tx, entrada);
          registrarEnPlataforma(tx, { accion: 'DE_LA_PLATAFORMA' });`,
      },
    ]);
    expect([...muestra.acciones].sort()).toEqual(['OTRA_COSA', 'UNA_COSA']);
    expect(muestra.sinResolver).toHaveLength(2);
    for (const esperada of [
      'CAJA_ABIERTA',
      'ASISTENCIA_ENTRENADOR_REGISTRADA',
      'ASISTENCIA_ENTRENADOR_ANULADA',
      'QR_ENTRENADOR_REGENERADO',
      // Las dos de la 036b (criterios 24 y 28).
      'AUDITORIA_DESCARGADA',
      'DATOS_ANTERIORES_CONSULTADOS',
    ]) {
      expect(acciones).toContain(esperada);
    }
    expect(acciones.size).toBeGreaterThanOrEqual(76);
    expect(acciones).not.toContain('ACADEMIA_SUSPENDIDA');
  });

  it('todas se pueden leer, y nadie escribe en auditoria por otro camino', () => {
    expect(sinResolver).toEqual([]);
    const porSql = codigo
      .filter((f) => f.archivo !== 'modulos/auditoria/insercion.ts')
      .filter((f) =>
        /INSERT\s+INTO\s+(public\.)?"?auditoria"?\b(?!_)|\.auditoria\.(create|createMany|upsert)\b/i.test(f.texto),
      )
      .map((f) => f.archivo);
    expect(porSql).toEqual([]);
  });

  it('cada operación del código está en la tabla «Catálogo» de la spec', () => {
    const faltan = [...acciones].filter((a) => !OPERACIONES.some((o) => o.accion === a)).sort();
    expect(faltan, 'operaciones que el código registra y el catálogo no tiene').toEqual([]);
  });

  describe('y la API las describe', () => {
    let ctx: AppReportes | undefined;
    beforeAll(async () => {
      ctx = await crearApp036();
    });
    afterAll(async () => {
      await cerrarApp036(ctx);
    });

    it('un registro de cada operación que hay en el código sale con su nombre y su tipo, nunca como «Operación sin descripción»', async () => {
      const app = ctx!;
      exigirRutas036(app.app);
      const e = await crearEscenario036();
      const ids = new Map<string, string>();
      for (const accion of [...acciones].sort()) {
        ids.set(await sembrar({ academiaId: e.A.id, accion, actorId: e.adminA.id }), accion);
      }
      const filas = await todasLasFilas(app, cookieDe(e.adminA), MARZO);
      expect(filas).toHaveLength(ids.size);
      const mal = filas
        .map((fila) => ({ accion: ids.get(fila.id)!, fila }))
        .filter(
          ({ accion, fila }) => fila.operacion !== operacion(accion).nombre || fila.tipo !== operacion(accion).tipo,
        )
        .map(({ accion, fila }) => `${accion}: ${fila.tipo} · ${fila.operacion}`);
      expect(mal).toEqual([]);
    });
  });
});
