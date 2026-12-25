import express from 'express';
import cors from 'cors';
import { Queue } from 'bullmq';
import { createClient } from 'redis';
import jwt from 'jsonwebtoken';
import fetch from 'node-fetch';
import dotenv from 'dotenv';
import multer from 'multer';
import { ListObjectsV2Command } from '@aws-sdk/client-s3';
import { putObject, getObjectUrl, s3, BUCKET } from './s3-client.js';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const JWT_SECRET = process.env.JWT_ACCESS_SECRET || 'dev-access-secret-change-me';
const INTERNAL_KEY = process.env.INTERNAL_API_KEY || 'vertexlearn-internal-key';

const AUTH_URL = process.env.AUTH_SERVICE_URL || 'http://auth-service:8001';
const COURSE_URL = process.env.COURSE_SERVICE_URL || 'http://course-service:8002';
const ASSESSMENT_URL = process.env.ASSESSMENT_SERVICE_URL || 'http://assessment-service:8003';
const AI_URL = process.env.AI_SERVICE_URL || 'http://ai-service:8004';
const ENGAGEMENT_URL = process.env.ENGAGEMENT_SERVICE_URL || 'http://engagement-service:8005';

app.use(cors());
app.use(express.json());

// Multer: memory storage for file uploads (streamed to S3)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

// Neon Data API URL for Postgres metadata over HTTPS
const DATA_API_URL = process.env.NEON_DATA_API_URL;

// Redis client for caching and pub/sub (fails fast when unavailable so
// requests degrade to a direct proxy instead of hanging)
const redis = createClient({
  url: process.env.REDIS_URL || 'redis://redis:6379',
  socket: {
    connectTimeout: 1000,
    commandTimeout: 1000,
    reconnectStrategy: (retries) => (retries > 3 ? new Error('redis giving up') : Math.min(retries * 200, 1000)),
  },
  disableOfflineQueue: true,
});

let redisOk = false;
redis.on('ready', () => { redisOk = true; });
redis.on('error', (e) => { redisOk = false; console.error('[redis] unavailable:', e.message); });

// BullMQ queues (serverless-safe: null when Redis is unavailable)
let emailQueue = null;
let notificationQueue = null;
let certificateQueue = null;
let streakQueue = null;
try {
  emailQueue = new Queue('email', { connection: { url: process.env.REDIS_URL || 'redis://redis:6379' } });
  notificationQueue = new Queue('notification', { connection: { url: process.env.REDIS_URL || 'redis://redis:6379' } });
  certificateQueue = new Queue('certificate', { connection: { url: process.env.REDIS_URL || 'redis://redis:6379' } });
  streakQueue = new Queue('streak', { connection: { url: process.env.REDIS_URL || 'redis://redis:6379' } });
} catch {
  // Queues unavailable on serverless without Redis; jobs are skipped.
}

// Middleware: verify JWT via auth service
async function verifyToken(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Missing access token' } });
  try {
    const r = await fetch(`${AUTH_URL}/api/v1/auth/verify`, { headers: { Authorization: auth } });
    if (!r.ok) return res.status(r.status).json(await r.json().catch(() => ({ error: { code: 'UNAUTHORIZED', message: 'Invalid token' } })));
    req.user = await r.json();
    next();
  } catch {
    res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Auth service unreachable' } });
  }
}

// Middleware: internal service key
function requireInternal(req, res, next) {
  if (req.headers['x-internal-key'] !== INTERNAL_KEY) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Internal only' } });
  next();
}

// Health
app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'core-service' }));
app.get('/ready', (_req, res) => res.json({ status: 'ready', service: 'core-service' }));

// Auth proxy endpoints (centralized auth - other services call verify, core handles token ops)
app.post('/api/v1/auth/refresh', async (req, res) => {
  try {
    const r = await fetch(`${AUTH_URL}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body),
    });
    res.status(r.status).json(await r.json().catch(() => ({})));
  } catch {
    res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Auth service unreachable' } });
  }
});

app.post('/api/v1/auth/logout', verifyToken, async (req, res) => {
  try {
    const r = await fetch(`${AUTH_URL}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: req.headers.authorization || '' },
      body: JSON.stringify(req.body),
    });
    res.status(r.status).end();
  } catch {
    res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Auth service unreachable' } });
  }
});

// Catalog - proxy to course service with caching
app.get('/api/v1/courses', async (req, res) => {
  const cacheKey = `catalog:${JSON.stringify(req.query)}`;
  if (redisOk) {
    try {
      const cached = await redis.get(cacheKey);
      if (cached) return res.json(JSON.parse(cached));
    } catch {}
  }
  try {
    const url = new URL(`${COURSE_URL}/api/v1/courses`);
    if (req.query.category) url.searchParams.set('category', req.query.category);
    if (req.query.difficulty) url.searchParams.set('difficulty', req.query.difficulty);
    if (req.query.q) url.searchParams.set('q', req.query.q);
    const r = await fetch(url.toString(), { headers: req.headers.authorization ? { Authorization: req.headers.authorization } : {} });
    const data = await r.json();
    if (redisOk) { try { await redis.setex(cacheKey, 300, JSON.stringify(data)); } catch {} }
    res.status(r.status).json(data);
  } catch {
    res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Course service unreachable' } });
  }
});

// Invalidate catalog cache on course changes
async function invalidateCatalog() {
  if (!redisOk) return;
  try {
    const keys = await redis.keys('catalog:*');
    if (keys.length) await redis.del(keys);
  } catch {}
}

// Course creation
app.post('/api/v1/courses', verifyToken, async (req, res) => {
  try {
    const r = await fetch(`${COURSE_URL}/api/v1/courses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: req.headers.authorization },
      body: JSON.stringify(req.body),
    });
    const data = await r.json();
    await invalidateCatalog();
    res.status(r.status).json(data);
  } catch {
    res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Course service unreachable' } });
  }
});

// Enrollment
app.post('/api/v1/courses/:courseId/enroll', verifyToken, async (req, res) => {
  try {
    const r = await fetch(`${COURSE_URL}/api/v1/courses/${req.params.courseId}/enroll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: req.headers.authorization },
    });
    res.status(r.status).json(await r.json());
  } catch {
    res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Course service unreachable' } });
  }
});

// Progress - triggers certificate job on completion
app.post('/api/v1/lectures/:lectureId/progress', verifyToken, async (req, res) => {
  try {
    const r = await fetch(`${COURSE_URL}/api/v1/lectures/${req.params.lectureId}/progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: req.headers.authorization },
      body: JSON.stringify(req.body),
    });
    const data = await r.json();
    if (data.enrollment && data.enrollment.progress_percent >= 100 && certificateQueue) {
      await certificateQueue.add('generate', {
        userId: req.user.id,
        courseId: data.enrollment.course_id,
      }, { attempts: 3, backoff: { type: 'exponential', delay: 1000 } });
    }
    res.status(r.status).json(data);
  } catch {
    res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Course service unreachable' } });
  }
});

// AI chat proxy with streaming support
app.post('/api/v1/ai/chat/sessions/:sessionId/messages', verifyToken, async (req, res) => {
  const { sessionId } = req.params;
  const { content } = req.body;
  const accept = req.headers.accept || '';

  if (accept.includes('text/event-stream')) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });
    try {
      const r = await fetch(`${AI_URL}/api/v1/ai/chat/sessions/${sessionId}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: req.headers.authorization,
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({ content }),
      });
      if (!r.ok) {
        res.write(`data: ${JSON.stringify({ error: 'AI service error' })}\n\n`);
        res.end();
        return;
      }
      const reader = r.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value);
        res.write(`data: ${chunk}\n\n`);
      }
      res.write('data: [DONE]\n\n');
      res.end();
    } catch {
      res.write(`data: ${JSON.stringify({ error: 'Stream failed' })}\n\n`);
      res.end();
    }
    return;
  }

  try {
    const r = await fetch(`${AI_URL}/api/v1/ai/chat/sessions/${sessionId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: req.headers.authorization },
      body: JSON.stringify({ content }),
    });
    res.status(r.status).json(await r.json());
  } catch {
    res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'AI service unreachable' } });
  }
});

// Quiz generation via AI service
app.post('/api/v1/ai/lectures/:lectureId/generate-quiz', verifyToken, async (req, res) => {
  try {
    const r = await fetch(`${AI_URL}/api/v1/ai/lectures/${req.params.lectureId}/generate-quiz`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: req.headers.authorization },
      body: JSON.stringify(req.body),
    });
    res.status(r.status).json(await r.json());
  } catch {
    res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'AI service unreachable' } });
  }
});

// Internal: enqueue email job
app.post('/internal/email/send', requireInternal, async (req, res) => {
  if (emailQueue) await emailQueue.add('send', req.body, { attempts: 3 });
  res.json({ ok: true });
});

// Internal: enqueue notification job
app.post('/internal/notify/send', requireInternal, async (req, res) => {
  if (notificationQueue) await notificationQueue.add('send', req.body, { attempts: 3 });
  res.json({ ok: true });
});

// Internal: enqueue certificate job
app.post('/internal/certificate/generate', requireInternal, async (req, res) => {
  if (certificateQueue) await certificateQueue.add('generate', req.body, { attempts: 3 });
  res.json({ ok: true });
});

// Internal: enqueue streak evaluation
app.post('/internal/streak/evaluate', requireInternal, async (req, res) => {
  if (streakQueue) await streakQueue.add('evaluate', req.body, { attempts: 3 });
  res.json({ ok: true });
});

// Internal: invalidate cache
app.post('/internal/cache/invalidate', requireInternal, async (_req, res) => {
  await invalidateCatalog();
  res.json({ ok: true });
});

// File upload: store in Neon object storage + record metadata in Postgres (via Data API)
app.post('/api/v1/uploads', verifyToken, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'No file provided' } });

    const user = req.user;
    const key = `uploads/${user.id}/${Date.now()}_${req.file.originalname.replace(/\s+/g, '_')}`;

    // Upload to Neon object storage (S3-compatible)
    await putObject(key, req.file.buffer);

    const s3Url = `${process.env.AWS_ENDPOINT_URL_S3}/${BUCKET}/${key}`;

    // Record metadata in Postgres via Neon Data API (HTTPS, no TCP 5432 needed)
    if (DATA_API_URL) {
      try {
        await fetch(`${DATA_API_URL}/file_uploads`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: req.headers.authorization || '',
          },
          body: JSON.stringify({
            user_id: user.id,
            filename: key,
            original_name: req.file.originalname,
            bucket: BUCKET,
            key,
            content_type: req.file.mimetype,
            size_bytes: req.file.size,
            s3_url: s3Url,
          }),
        });
      } catch (err) {
        console.error('[uploads] Data API metadata write failed:', err.message);
        // File is already in S3; continue without metadata
      }
    }

    res.status(201).json({
      ok: true,
      file: {
        key,
        original_name: req.file.originalname,
        content_type: req.file.mimetype,
        size_bytes: req.file.size,
        bucket: BUCKET,
        s3_url: s3Url,
      },
    });
  } catch (err) {
    console.error('[uploads] error:', err);
    res.status(500).json({ error: { code: 'UPLOAD_ERROR', message: err.message } });
  }
});

// List the current user's uploads straight from the Neon bucket
app.get('/api/v1/uploads', verifyToken, async (req, res) => {
  try {
    const prefix = `uploads/${req.user.id}/`;
    const out = [];
    let continuation;
    do {
      const page = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, ContinuationToken: continuation }));
      for (const obj of page.Contents ?? []) {
        out.push({
          key: obj.Key,
          size_bytes: obj.Size,
          last_modified: obj.LastModified,
        });
      }
      continuation = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (continuation);
    res.json({ ok: true, items: out });
  } catch (err) {
    console.error('[uploads] list error:', err.message);
    res.status(500).json({ error: { code: 'LIST_ERROR', message: err.message } });
  }
});

// Presigned download URL for an uploaded file (stored in Neon object storage)
app.get('/api/v1/uploads/*', verifyToken, async (req, res) => {
  try {
    const key = req.params[0];
    const url = await getObjectUrl(key, 3600);
    res.json({ ok: true, url });
  } catch (err) {
    console.error('[uploads] presign error:', err.message);
    res.status(500).json({ error: { code: 'PRESIGN_ERROR', message: err.message } });
  }
});

if (!process.env.VERCEL) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Core service listening on http://0.0.0.0:${PORT}`);
  });
}

export { app };