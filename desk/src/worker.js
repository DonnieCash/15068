// NK15068 Desk: the Worker. Two thin handlers around handle() (router.js), which does all the work on plain data.
//   fetch      a request -> plain request -> handle -> plain response -> a Response (or a static file with our headers)
//   scheduled  once a day: the clean-up of old messages, old log rows and long-ended items (admin.js: retention)
import { fromRequest, toResponse, withHeaders, json } from './http.js';
import { handle } from './router.js';
import { retention } from './admin.js';

// A static file of the Desk: the plain response names it (asset) and carries the headers; the ASSETS binding has the file.
async function serveAsset(request, env, plain) {
  const ask = path => env.ASSETS.fetch(new URL(path, request.url).href);
  let file = await ask(plain.asset);
  // wrangler.jsonc sets "html_handling" to "none". Were it ever left on automatic, /desk/index.html would answer with a redirect to /desk/. Passing that on would
  // loop (this Worker asks for the .html file again), so it is followed once here and the visitor never sees it.
  const next = file.status >= 300 && file.status < 400 ? file.headers.get('location') : '';
  if (next) file = await ask(next);
  if (file.status >= 300 && file.status < 400) return toResponse(json(500, { error: 'server' }));
  return withHeaders(file, plain, request.method);
}

export default {
  async fetch(request, env, ctx) {
    try {
      const plain = await handle(await fromRequest(request), env, ctx);
      return plain.asset ? await serveAsset(request, env, plain) : toResponse(plain);
    } catch (e) {
      // handle() never throws; this is for a request that could not be read or a static file that could not be fetched
      return toResponse(json(500, { error: 'server' }));
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(retention(env, Date.now()));
  }
};
export { handle };
