import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseLayout } from './src/game/format';
import { configureObject } from './server/configure-object';
import type { AiSettings } from './server/providers';

const MAX_BODY = 64 * 1024;

/**
 * Local development only. Each AI feature is a POST route; the keys stay on the server (from .env.local).
 */
function aiRoutesPlugin(settings: AiSettings): Plugin {
  const routes: Record<string, (body: unknown) => Promise<{ status: number; json: unknown }>> = {
    '/api/configure-object': (body) => configureObject(body, settings),
  };
  return {
    name: 'cleverplay-ai-routes',
    apply: 'serve',
    configureServer(server) {
      for (const [path, handle] of Object.entries(routes)) {
        server.middlewares.use(path, async (req, res) => {
          res.setHeader('Content-Type', 'application/json');
          const send = (status: number, body: unknown) => {
            res.statusCode = status;
            res.end(JSON.stringify(body));
          };
          if (req.method !== 'POST') return send(405, { error: 'Use POST.' });

          let raw = '';
          for await (const chunk of req) {
            raw += chunk;
            if (raw.length > MAX_BODY) return send(413, { error: 'The request is too large.' });
          }
          let body: unknown;
          try {
            body = JSON.parse(raw);
          } catch {
            return send(400, { error: 'The request body must be JSON.' });
          }
          const result = await handle(body);
          send(result.status, result.json);
        });
      }
    },
  };
}

/**
 * Local development only. POST /api/builtin-level adds or replaces a built-in level in src/game/builtin-levels.json.
 * The id is made from the name, so a name that matches an existing built-in replaces it.
 */
function builtinLevelPlugin(): Plugin {
  const file = path.resolve(process.cwd(), 'src/game/builtin-levels.json');
  return {
    name: 'cleverplay-builtin-levels',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/builtin-level', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.end(JSON.stringify(body));
        };
        if (req.method !== 'POST') return send(405, { error: 'Use POST.' });

        let raw = '';
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > MAX_BODY) return send(413, { error: 'The request is too large.' });
        }
        let body: { name?: unknown; author?: unknown; layout?: unknown };
        try {
          body = JSON.parse(raw);
        } catch {
          return send(400, { error: 'The request body must be JSON.' });
        }

        const name = typeof body.name === 'string' ? body.name.trim().slice(0, 40) : '';
        if (!name) return send(400, { error: 'The level needs a name.' });
        const author = typeof body.author === 'string' && body.author.trim() ? body.author.trim().slice(0, 40) : 'anonymous';
        const layout = parseLayout(body.layout);
        if (!layout) return send(400, { error: 'The level layout is not valid.' });
        const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        if (!id) return send(400, { error: 'The name needs letters or numbers.' });

        const data = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
        const replaced = id in data;
        data[id] = { name, author, layout };
        await writeFile(file, JSON.stringify(data, null, 2) + '\n');
        send(200, { id, name, replaced });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // loadEnv reads .env files without exposing them to the client bundle (only VITE_ names are).
  const env = loadEnv(mode, process.cwd(), '');
  const pick = (name: string) => env[name] || process.env[name];
  // AI_PROVIDER=ollama uses a local model (free, no key). Anything else uses Claude.
  const settings: AiSettings = {
    provider: pick('AI_PROVIDER') === 'ollama' ? 'ollama' : 'claude',
    anthropicApiKey: pick('ANTHROPIC_API_KEY'),
    ollamaUrl: pick('OLLAMA_URL') || 'http://localhost:11434',
    ollamaModel: pick('OLLAMA_MODEL') || 'qwen2.5:7b',
  };
  return {
    plugins: [react(), aiRoutesPlugin(settings), builtinLevelPlugin()],
  };
});
