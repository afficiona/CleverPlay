import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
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
    plugins: [react(), aiRoutesPlugin(settings)],
  };
});
