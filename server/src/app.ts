import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { env } from './config/env.js';
import { callRoutes } from './routes/callRoutes.js';
import { configRoutes } from './routes/configRoutes.js';
import { extensionRoutes } from './routes/extensionRoutes.js';
import { phraseRoutes } from './routes/phraseRoutes.js';
import { translationRoutes } from './routes/translationRoutes.js';
import { webhookRoutes } from './routes/webhookRoutes.js';
import { ClaudeApiError } from './services/claudeService.js';
import { NcvavApiError } from './services/ncvavClient.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientDistDir = path.resolve(__dirname, '../../client/dist');

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: env.clientOrigin,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '10mb' }));

  app.use('/api', configRoutes);
  app.use('/api/extensions', extensionRoutes);
  app.use('/api', callRoutes);
  app.use('/api', translationRoutes);
  app.use('/api', phraseRoutes);
  app.use('/api', webhookRoutes);

  // Tek porttan hızlı ve proxy kayıpsız erişim için derlenmiş arayüzü sun
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  // Merkezi hata yakalayıcı
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof NcvavApiError || err instanceof ClaudeApiError) {
      res.status(err.statusCode).json({
        ok: false,
        error: err.message,
        details: err.details,
      });
      return;
    }

    const message = err instanceof Error ? err.message : 'Beklenmeyen sunucu hatası';
    res.status(500).json({ ok: false, error: message });
  });

  return app;
}
