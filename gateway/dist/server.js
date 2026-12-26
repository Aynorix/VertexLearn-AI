"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const app = (0, express_1.default)();
app.use((0, cors_1.default)());
const PORT = Number(process.env.PORT) > 0 ? Number(process.env.PORT) : 4000;
let AUTH_URL = (process.env.AUTH_SERVICE_URL || 'http://127.0.0.1:8001').replace(/\/$/, '');
let COURSE_URL = (process.env.COURSE_SERVICE_URL || 'http://127.0.0.1:8002').replace(/\/$/, '');
let ASSESSMENT_URL = (process.env.ASSESSMENT_SERVICE_URL || 'http://127.0.0.1:8003').replace(/\/$/, '');
let AI_URL = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8004').replace(/\/$/, '');
let ENGAGEMENT_URL = (process.env.ENGAGEMENT_SERVICE_URL || 'http://127.0.0.1:8005').replace(/\/$/, '');
let CORE_URL = (process.env.CORE_SERVICE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const INTERNAL_KEY = process.env.INTERNAL_API_KEY || 'vertexlearn-internal-key';
const SERVICES = {
    'auth-service': AUTH_URL,
    'course-service': COURSE_URL,
    'assessment-service': ASSESSMENT_URL,
    'ai-service': AI_URL,
    'engagement-service': ENGAGEMENT_URL,
    'core-service': CORE_URL,
};
// On Vercel the gateway and the services are sibling serverless functions in
// the same deployment, so proxy to them over the same origin instead of
// localhost service URLs.
if (process.env.VERCEL) {
    const vercelUrl = process.env.VERCEL_URL;
    if (vercelUrl) {
        const origin = vercelUrl.startsWith('http') ? vercelUrl : `https://${vercelUrl}`;
        AUTH_URL = `${origin}/api/services/auth`;
        COURSE_URL = `${origin}/api/services/course`;
        ASSESSMENT_URL = `${origin}/api/services/assessment`;
        AI_URL = `${origin}/api/services/ai`;
        ENGAGEMENT_URL = `${origin}/api/services/engagement`;
        CORE_URL = `${origin}/api/services/core`;
        SERVICES['auth-service'] = AUTH_URL;
        SERVICES['course-service'] = COURSE_URL;
        SERVICES['assessment-service'] = ASSESSMENT_URL;
        SERVICES['ai-service'] = AI_URL;
        SERVICES['engagement-service'] = ENGAGEMENT_URL;
        SERVICES['core-service'] = CORE_URL;
    }
}
function sendError(res, status, code, message) {
    res.status(status).json({ error: { code, message } });
}
async function verifyCaller(req) {
    const auth = req.headers.authorization;
    if (!auth) {
        return { status: 401, body: { error: { code: 'UNAUTHORIZED', message: 'Missing access token' } } };
    }
    try {
        const r = await fetch(`${AUTH_URL}/api/v1/auth/verify`, { headers: { Authorization: auth } });
        const data = await r.json().catch(() => null);
        if (!r.ok) {
            return {
                status: r.status,
                body: data || { error: { code: 'UNAUTHORIZED', message: 'Invalid or expired token' } },
            };
        }
        return { user: data };
    }
    catch {
        return { status: 503, body: { error: { code: 'SERVICE_UNAVAILABLE', message: 'Auth service is not reachable' } } };
    }
}
async function internalJson(url, init = {}) {
    const r = await fetch(url, {
        ...init,
        headers: { 'X-Internal-Key': INTERNAL_KEY, ...(init.headers || {}) },
    });
    if (!r.ok)
        throw new Error(`${url} responded ${r.status}`);
    return r.json();
}
// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------
app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'api-gateway' });
});
app.get('/ready', (_req, res) => {
    res.json({ status: 'ready' });
});
// Prometheus metrics
app.get('/metrics', async (_req, res) => {
    const entries = await Promise.all(Object.entries(SERVICES).map(async ([name, url]) => {
        try {
            const r = await fetch(`${url}/health`);
            return `${name}_up ${r.ok ? 1 : 0}`;
        }
        catch {
            return `${name}_up 0`;
        }
    }));
    res.type('text/plain').send(`# HELP vertexlearn_service_up Service is up\n# TYPE vertexlearn_service_up gauge\n${entries.join('\n')}\n`);
});
app.get('/api/v1/ping', (_req, res) => {
    res.json({ message: 'api-gateway is up' });
});
app.get('/health/services', async (_req, res) => {
    const entries = await Promise.all(Object.entries(SERVICES).map(async ([name, url]) => {
        try {
            const r = await fetch(`${url}/health`);
            return [name, r.ok ? 'ok' : `error ${r.status}`];
        }
        catch {
            return [name, 'unreachable'];
        }
    }));
    res.json({ gateway: 'ok', services: Object.fromEntries(entries) });
});
// ---------------------------------------------------------------------------
// Composed endpoints (data from more than one service)
// ---------------------------------------------------------------------------
app.get('/api/v1/admin/analytics/overview', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller.user)
        return res.status(caller.status || 401).json(caller.body);
    if (!(caller.user.roles || []).includes('super_admin')) {
        return sendError(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
    }
    try {
        const [auth, course, assessment, engagement] = await Promise.all([
            internalJson(`${AUTH_URL}/internal/stats`),
            internalJson(`${COURSE_URL}/internal/stats`),
            internalJson(`${ASSESSMENT_URL}/internal/stats`),
            internalJson(`${ENGAGEMENT_URL}/internal/stats`),
        ]);
        res.json({ ...auth, ...course, ...assessment, ...engagement });
    }
    catch (err) {
        console.error('[overview]', err);
        sendError(res, 502, 'UPSTREAM_ERROR', 'Could not load analytics from all services');
    }
});
app.get('/api/v1/leaderboard/:courseId', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller.user)
        return res.status(caller.status || 401).json(caller.body);
    try {
        const courseId = encodeURIComponent(req.params.courseId);
        const [enrollments, attempts] = (await Promise.all([
            internalJson(`${COURSE_URL}/internal/courses/${courseId}/enrollments`),
            internalJson(`${ASSESSMENT_URL}/internal/courses/${courseId}/quiz-attempts`),
        ]));
        const ids = [...new Set((enrollments || []).map((e) => e.user_id))];
        const users = ids.length
            ? (await internalJson(`${AUTH_URL}/internal/users/batch`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids }),
            }))
            : [];
        const names = new Map();
        for (const u of users || [])
            names.set(u.id, u.full_name);
        const rows = (enrollments || [])
            .map((e) => {
            const mine = (attempts || []).filter((a) => a.user_id === e.user_id);
            const avgQuiz = mine.length
                ? Math.round(mine.reduce((sum, a) => sum + Number(a.score || 0), 0) / mine.length)
                : 0;
            const progress = Number(e.progress_percent || 0);
            return {
                user_id: e.user_id,
                full_name: names.get(e.user_id) || 'Student',
                progress_percent: progress,
                avg_quiz_score: avgQuiz,
                score: Math.round(progress * 0.6 + avgQuiz * 0.4),
            };
        })
            .sort((a, b) => b.score - a.score);
        res.json(rows);
    }
    catch (err) {
        console.error('[leaderboard]', err);
        sendError(res, 502, 'UPSTREAM_ERROR', 'Could not load leaderboard');
    }
});
const ROUTES = [
    { test: /^\/api\/v1\/courses\/[^/]+\/threads(\/|$)/, base: ENGAGEMENT_URL, name: 'engagement' },
    { test: /^\/api\/v1\/courses\/[^/]+\/assignments(\/|$)/, base: ASSESSMENT_URL, name: 'assessment' },
    { test: /^\/api\/v1\/courses\/[^/]+\/quizzes(\/|$)/, base: ASSESSMENT_URL, name: 'assessment' },
    { test: /^\/api\/v1\/courses(\/|$)/, base: COURSE_URL, name: 'course' },
    { test: /^\/api\/v1\/instructor\/courses(\/|$)/, base: COURSE_URL, name: 'course' },
    { test: /^\/api\/v1\/modules\/[^/]+\/lectures(\/|$)/, base: COURSE_URL, name: 'course' },
    { test: /^\/api\/v1\/enrollments(\/|$)/, base: COURSE_URL, name: 'course' },
    { test: /^\/api\/v1\/lectures(\/|$)/, base: COURSE_URL, name: 'course' },
    { test: /^\/api\/v1\/certificates(\/|$)/, base: COURSE_URL, name: 'course' },
    { test: /^\/api\/v1\/uploads(\/|$)/, base: CORE_URL, name: 'core' },
    { test: /^\/api\/v1\/assignments(\/|$)/, base: ASSESSMENT_URL, name: 'assessment' },
    { test: /^\/api\/v1\/submissions(\/|$)/, base: ASSESSMENT_URL, name: 'assessment' },
    { test: /^\/api\/v1\/quizzes(\/|$)/, base: ASSESSMENT_URL, name: 'assessment' },
    { test: /^\/api\/v1\/attempts(\/|$)/, base: ASSESSMENT_URL, name: 'assessment' },
    { test: /^\/api\/v1\/ai(\/|$)/, base: AI_URL, name: 'ai' },
    { test: /^\/api\/v1\/recommendations(\/|$)/, base: AI_URL, name: 'ai' },
    { test: /^\/api\/v1\/notifications(\/|$)/, base: ENGAGEMENT_URL, name: 'engagement' },
    { test: /^\/api\/v1\/users\/me\/(badges|streak)(\/|$)/, base: ENGAGEMENT_URL, name: 'engagement' },
    { test: /^\/api\/v1\/threads(\/|$)/, base: ENGAGEMENT_URL, name: 'engagement' },
    { test: /^\/api\/v1\/posts(\/|$)/, base: ENGAGEMENT_URL, name: 'engagement' },
    { test: /^\/api\/v1\/auth(\/|$)/, base: AUTH_URL, name: 'auth' },
    { test: /^\/api\/v1\/admin\/users(\/|$)/, base: AUTH_URL, name: 'auth' },
    { test: /^\/api\/v1\/admin\/courses\/pending(\/|$)/, base: COURSE_URL, name: 'course' },
    { test: /^\/api\/v1\/admin\/moderation(\/|$)/, base: ENGAGEMENT_URL, name: 'engagement' },
    { test: /^\/api\/v1\/admin\/posts(\/|$)/, base: ENGAGEMENT_URL, name: 'engagement' },
];
function pickRoute(pathname, method) {
    return ROUTES.find((rule) => rule.test.test(pathname) && (!rule.method || (Array.isArray(rule.method) ? rule.method : [rule.method]).includes(method))) || null;
}
app.use(async (req, res) => {
    const pathname = req.originalUrl.split('?')[0];
    const rule = pickRoute(pathname, req.method);
    if (!rule)
        return sendError(res, 404, 'NOT_FOUND', 'Route not found');
    const target = `${rule.base}${req.originalUrl}`;
    const headers = {};
    for (const [key, value] of Object.entries(req.headers)) {
        if (!value)
            continue;
        if (['host', 'connection', 'content-length', 'accept-encoding', 'transfer-encoding'].includes(key.toLowerCase())) {
            continue;
        }
        headers[key] = Array.isArray(value) ? value.join(', ') : value;
    }
    // Buffer the request body so it can be safely forwarded (and re-read) with fetch.
    const chunks = [];
    for await (const chunk of req)
        chunks.push(chunk);
    const bodyBuffer = chunks.length ? Buffer.concat(chunks) : undefined;
    try {
        const init = { method: req.method, headers };
        if (bodyBuffer) {
            init.body = bodyBuffer;
            headers['content-length'] = String(bodyBuffer.length);
        }
        // Streaming passthrough for AI chat
        if (req.headers.accept?.includes('text/event-stream')) {
            const upstream = await fetch(target, init);
            res.status(upstream.status);
            res.setHeader('Content-Type', 'text/event-stream');
            res.setHeader('Cache-Control', 'no-cache');
            res.setHeader('Connection', 'keep-alive');
            if (upstream.body) {
                for await (const chunk of upstream.body) {
                    res.write(chunk);
                }
            }
            res.end();
            return;
        }
        const upstream = await fetch(target, init);
        const buffer = Buffer.from(await upstream.arrayBuffer());
        res.status(upstream.status);
        const contentType = upstream.headers.get('content-type');
        if (contentType)
            res.setHeader('Content-Type', contentType);
        const disposition = upstream.headers.get('content-disposition');
        if (disposition)
            res.setHeader('Content-Disposition', disposition);
        if (upstream.status === 204 || buffer.length === 0)
            return res.end();
        return res.send(buffer);
    }
    catch (err) {
        console.error(`[proxy] ${req.method} ${target}`, err);
        return sendError(res, 503, 'SERVICE_UNAVAILABLE', `The ${rule.name} service is not reachable`);
    }
});
if (!process.env.VERCEL) {
    app.listen(PORT, '127.0.0.1', () => {
        console.log(`API gateway listening on http://127.0.0.1:${PORT}`);
    });
}
exports.default = app;
