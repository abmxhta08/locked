import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import type { IncomingMessage, ServerResponse } from 'node:http';

// Runs the Netlify edge functions inside `npm run dev`, so the whole app
// (including /api/*) works locally without the Netlify CLI.
function netlifyEdgeDev(env: Record<string, string>): Plugin {
  const routes: Record<string, string> = {
    '/api/ai': '/netlify/edge-functions/ai.ts',
    '/api/food': '/netlify/edge-functions/food.ts',
    '/api/hevy': '/netlify/edge-functions/hevy.ts',
  };
  return {
    name: 'netlify-edge-dev',
    configureServer(server: ViteDevServer) {
      for (const [k, v] of Object.entries(env)) if (!(k in process.env)) process.env[k] = v;
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const path = (req.url || '').split('?')[0];
        const file = routes[path];
        if (!file) return next();
        try {
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const body = chunks.length ? Buffer.concat(chunks) : undefined;
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
          const request = new Request(`http://localhost${req.url}`, {
            method: req.method,
            headers,
            body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
          });
          const mod = await server.ssrLoadModule(file);
          const response: Response = await mod.default(request);
          res.statusCode = response.status;
          response.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(e) }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env } as Record<string, string>;
  // Accept the variable names Netlify's Supabase extension creates, too.
  const supabaseUrl =
    env.VITE_SUPABASE_URL || env.VITE_SUPABASE_DATABASE_URL || env.SUPABASE_URL || env.SUPABASE_DATABASE_URL || '';
  const supabaseAnon =
    env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY || '';

  return {
    optimizeDeps: {
      // pre-bundle libraries that are only used by lazy-loaded screens
      include: ['recharts', '@zxing/browser', '@zxing/library', 'papaparse', '@supabase/supabase-js'],
    },
    define: {
      __SUPABASE_URL__: JSON.stringify(supabaseUrl),
      __SUPABASE_ANON_KEY__: JSON.stringify(supabaseAnon),
    },
    plugins: [
      react(),
      tailwindcss(),
      netlifyEdgeDev(env),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png'],
        manifest: {
          name: 'Platebar — Fitness & Nutrition Coach',
          short_name: 'Platebar',
          description: 'Track food, workouts and cardio with an AI coach.',
          theme_color: '#0b0d10',
          background_color: '#0b0d10',
          display: 'standalone',
          orientation: 'portrait',
          start_url: '/',
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          navigateFallbackDenylist: [/^\/api\//],
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        },
      }),
    ],
  };
});
