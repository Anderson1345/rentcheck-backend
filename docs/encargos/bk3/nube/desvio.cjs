// Las pruebas revisan que las direcciones firmadas sean de Supabase. Aquí toda petición a `nube-<carril>.supabase.co`,
// que no existe, va al almacén de mentira de esta máquina.
const PUERTO = { a: 4999, b: 4998, p: 4997 };
const original = globalThis.fetch;
globalThis.fetch = (destino, opciones) => {
  const url = String(destino?.url ?? destino);
  const x = url.match(/^https:\/\/nube-([abp])\.supabase\.co(\/.*)$/);
  if (!x) return original(destino, opciones);
  const local = `http://127.0.0.1:${PUERTO[x[1]]}${x[2]}`;
  return original(destino?.url ? new Request(local, destino) : local, opciones);
};
