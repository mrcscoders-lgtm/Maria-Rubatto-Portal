import type { IncomingMessage, ServerResponse } from 'node:http';
import app from '../server.js';

type ExpressLike = (req: IncomingMessage, res: ServerResponse) => unknown;

export default function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const rawUrl = req.url || '/api';
    const urlObj = new URL(rawUrl, 'http://localhost');
    const forwardedPath = urlObj.searchParams.get('__path');

    if (forwardedPath !== null) {
      urlObj.searchParams.delete('__path');
      const qs = urlObj.searchParams.toString();
      const cleanPath = forwardedPath.replace(/^\/+/, '');
      req.url = cleanPath ? `/api/${cleanPath}${qs ? `?${qs}` : ''}` : `/api${qs ? `?${qs}` : ''}`;
    } else if (!rawUrl.startsWith('/api')) {
      req.url = `/api${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
    }

    const resolved =
      (app as unknown as { default?: ExpressLike }).default ?? (app as unknown as ExpressLike);
    return resolved(req, res);
  } catch (err) {
    console.error('Vercel API handler error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: 'API initialization failed on the server.',
        })
      );
    }
  }
}
