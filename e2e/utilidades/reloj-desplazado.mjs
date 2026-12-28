// Se carga con `node --import` antes de la API de una E2E (035b): mueve el reloj del proceso a la fecha que pide la prueba, y deja que siga avanzando desde
// ahí. Solo sirve para pruebas: la API no tiene ninguna opción para fijar la hora. El desfase inicial va en `AQUA_RELOJ_DESFASE_MS` y la prueba lo cambia
// con un mensaje por el canal entre procesos.

const Original = Date;
let desfase = Number(process.env['AQUA_RELOJ_DESFASE_MS'] ?? 0);
const ahora = () => Original.now() + desfase;

// Un Proxy y no una subclase: así `instanceof`, las fechas que ya existen y las clases que heredan de `Date` (`TZDate`) funcionan igual.
globalThis.Date = new Proxy(Original, {
  construct: (destino, argumentos, nuevoDestino) =>
    Reflect.construct(destino, argumentos.length === 0 ? [ahora()] : argumentos, nuevoDestino),
  apply: () => new Original(ahora()).toString(),
  get: (destino, propiedad, receptor) => (propiedad === 'now' ? ahora : Reflect.get(destino, propiedad, receptor)),
});

process.on('message', (mensaje) => {
  if (typeof mensaje?.desfaseMs !== 'number') return;
  desfase = mensaje.desfaseMs;
  process.send?.('reloj-cambiado');
});

// Si Playwright se corta sin detener esta API, se cierra el canal: sin esto quedaría viva escuchando.
process.on('disconnect', () => process.exit(0));
