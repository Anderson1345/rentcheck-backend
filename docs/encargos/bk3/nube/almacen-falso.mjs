// Almacenamiento de mentira para las pruebas en la nube. Guarda todo en memoria y no sale a la red.
// Imita lo que usa AlmacenamientoService de Supabase Storage. Uso: node almacen-falso.mjs [puerto]
import http from 'node:http';

const archivos = new Map();
const json = (res, estado, cuerpo) => {
  res.writeHead(estado, { 'content-type': 'application/json' });
  res.end(JSON.stringify(cuerpo));
};
const noEsta = (res) =>
  json(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' });

/** El archivo que viene dentro de un formulario. */
const delFormulario = (cuerpo, tipo) => {
  const corte = '--' + tipo.split('boundary=')[1];
  const parte = cuerpo.toString('latin1').split(corte).filter((p) => /filename|name=""/.test(p)).at(-1);
  const i = parte.indexOf('\r\n\r\n');
  const t = parte.slice(0, i).match(/content-type: *([^\r\n]+)/i);
  return { b: Buffer.from(parte.slice(i + 4, -2), 'latin1'), t: t?.[1] ?? 'application/octet-stream' };
};

http
  .createServer((req, res) => {
    const trozos = [];
    req.on('data', (d) => trozos.push(d));
    req.on('end', () => {
      const b = Buffer.concat(trozos);
      const ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace('/storage/v1', '');
      let x;
      // Firmar en lote: un arreglo en el mismo orden, con el error de cada una.
      if ((x = ruta.match(/^\/object\/sign\/([^/]+)$/)) && req.method === 'POST') {
        return json(res, 200, JSON.parse(b).paths.map((path) =>
          archivos.has(`${x[1]}/${path}`)
            ? { path, error: null, signedURL: `/object/sign/${encodeURI(`${x[1]}/${path}`)}?token=abc` }
            : { path, error: 'Either the object does not exist or you do not have access to it', signedURL: null }));
      }
      if ((x = ruta.match(/^\/object\/sign\/(.+)$/)) && req.method === 'POST') {
        return archivos.has(x[1])
          ? json(res, 200, { signedURL: `/object/sign/${encodeURI(x[1])}?token=abc` })
          : noEsta(res);
      }
      if ((x = ruta.match(/^\/object\/list\/([^/]+)$/))) {
        const { prefix = '' } = JSON.parse(b);
        const p = `${x[1]}/${prefix}`.replace(/\/?$/, '/');
        const hijos = new Map();
        for (const k of archivos.keys()) {
          if (!k.startsWith(p)) continue;
          const [a, ...resto] = k.slice(p.length).split('/');
          hijos.set(a, resto.length ? null : { size: 1 });
        }
        return json(res, 200, [...hijos].map(([name, metadata]) => ({ name, id: metadata ? 'x' : null, metadata })));
      }
      if ((x = ruta.match(/^\/object\/([^/]+)$/)) && req.method === 'DELETE') {
        const { prefixes } = JSON.parse(b);
        for (const k of prefixes) archivos.delete(`${x[1]}/${k}`);
        return json(res, 200, prefixes.map((name) => ({ name })));
      }
      if ((x = ruta.match(/^\/object\/(?:sign\/|authenticated\/|public\/)?(.+)$/))) {
        if (req.method === 'GET') {
          const f = archivos.get(x[1]);
          if (!f) return noEsta(res);
          res.writeHead(200, { 'content-type': f.t, 'content-length': f.b.length });
          return res.end(f.b);
        }
        if (req.method === 'POST' || req.method === 'PUT') {
          const tipo = req.headers['content-type'] ?? 'application/octet-stream';
          const f = tipo.startsWith('multipart/') ? delFormulario(b, tipo) : { b, t: tipo };
          if (archivos.has(x[1]) && req.headers['x-upsert'] !== 'true' && req.method === 'POST') {
            return json(res, 400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
          }
          archivos.set(x[1], f);
          return json(res, 200, { Key: x[1], Id: 'x' });
        }
      }
      json(res, 404, { message: '?' + ruta });
    });
  })
  .listen(Number(process.argv[2] ?? 4999), '127.0.0.1', () => console.log('almacén de mentira listo'));
