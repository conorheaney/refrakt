import { createServer } from 'vite';
import { createWorldStore, worldFileMiddleware } from './world-store.mjs';

export function worldFilesPlugin() {
  let root;
  async function middleware(server) {
    const { validateWorld, isPlayable } = await server.ssrLoadModule('/src/content/authoredWorlds.ts');
    return worldFileMiddleware(createWorldStore(root, validateWorld, isPlayable, { kind: 'project' }));
  }
  return {
    name: 'refrakt-world-files',
    // Saves must not trigger a full-page reload while the editor is awaiting its response.
    config() {
      return { server: { watch: { ignored: ['**/public/worlds/**', '**/world-backups/**', '**/stats/**'] } } };
    },
    configResolved(config) {
      root = config.root;
      // Vite has compiled the default deny list by this point. Preserve it for all other paths.
      const denied = config.fsDenyGlob;
      config.fsDenyGlob = (file) => /[/\\]stats[/\\](playtests\.json|replays[/\\])/i.test(file) || denied(file);
    },
    async configureServer(server) {
      // The schema is loaded afresh before each request (Vite caches it until a source file changes), so a dev
      // server left running picks up schema changes, such as a new hazard, instead of rejecting worlds that use
      // them as damaged.
      let schema = await server.ssrLoadModule('/src/content/authoredWorlds.ts');
      const handle = worldFileMiddleware(
        createWorldStore(
          root,
          (value) => schema.validateWorld(value),
          (world) => schema.isPlayable(world),
          { kind: 'project' },
        ),
      );
      server.middlewares.use(async (req, res, next) => {
        const pathname = new URL(req.url, 'http://localhost').pathname;
        if (pathname === '/__world-files' || pathname.startsWith('/worlds/')) {
          try {
            schema = await server.ssrLoadModule('/src/content/authoredWorlds.ts');
          } catch (error) {
            // A source file mid-edit that doesn't compile: keep validating with the last good schema.
            server.config.logger.warn(`World schema reload failed; using the previous one. ${error.message}`);
          }
        }
        return handle(req, res, next);
      });
    },
    async configurePreviewServer(server) {
      // Preview serves built assets, but validation uses exactly the same schema as the game/editor.
      const validator = await createServer({
        root,
        configFile: false,
        // Only loads the validator: no file watcher (watching .tmp/ alone cost ~20 s).
        server: { middlewareMode: true, ws: false, watch: null },
        appType: 'custom',
      });
      try {
        server.middlewares.use(await middleware(validator));
      } finally {
        await validator.close();
      }
    },
  };
}
