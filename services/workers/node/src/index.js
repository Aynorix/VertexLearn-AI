import { Worker } from 'bullmq';
import { createClient } from 'redis';
import fetch from 'node-fetch';
import dotenv from 'dotenv';

dotenv.config();

const REDIS_URL = process.env.REDIS_URL || 'redis://redis:6379';
const AUTH_URL = process.env.AUTH_SERVICE_URL || 'http://auth-service:8001';
const COURSE_URL = process.env.COURSE_SERVICE_URL || 'http://course-service:8002';
const ASSESSMENT_URL = process.env.ASSESSMENT_SERVICE_URL || 'http://assessment-service:8003';
const AI_URL = process.env.AI_SERVICE_URL || 'http://ai-service:8004';
const ENGAGEMENT_URL = process.env.ENGAGEMENT_SERVICE_URL || 'http://engagement-service:8005';
const INTERNAL_KEY = process.env.INTERNAL_API_KEY || 'vertexlearn-internal-key';

const connection = { url: REDIS_URL };

async function internalPost(serviceUrl, path, body) {
  const r = await fetch(`${serviceUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Internal-Key': INTERNAL_KEY },
    body: JSON.stringify(body),
  });
  return r.ok ? await r.json().catch(() => ({})) : null;
}

async function internalGet(serviceUrl, path) {
  const r = await fetch(`${serviceUrl}${path}`, {
    headers: { 'X-Internal-Key': INTERNAL_KEY },
  });
  return r.ok ? await r.json().catch(() => ({})) : null;
}

// Email worker
new Worker('email', async (job) => {
  const { to, subject, body } = job.data;
  console.log(`[email] Sending to ${to}: ${subject}`);
  await internalPost(ENGAGEMENT_URL, '/internal/notify', { user_id: to, title: subject, body });
  return { sent: true };
}, { connection });

// Notification worker
new Worker('notification', async (job) => {
  const { userId, title, body } = job.data;
  console.log(`[notification] User ${userId}: ${title}`);
  await internalPost(ENGAGEMENT_URL, '/internal/notify', { user_id: userId, title, body });
  return { sent: true };
}, { connection });

// Certificate worker
new Worker('certificate', async (job) => {
  const { userId, courseId } = job.data;
  console.log(`[certificate] Generating for user ${userId}, course ${courseId}`);
  const course = await internalGet(COURSE_URL, `/internal/courses/${courseId}`);
  const user = await internalGet(AUTH_URL, `/internal/users/${userId}`);
  if (!course || !user) return { error: 'missing data' };
  await internalPost(ENGAGEMENT_URL, '/internal/notify', {
    user_id: userId,
    title: 'Course completed!',
    body: `You completed "${course.title}". Your certificate is ready.`,
  });
  return { generated: true };
}, { connection });

// Streak evaluation worker
new Worker('streak', async (job) => {
  const { userId } = job.data;
  console.log(`[streak] Evaluating for user ${userId}`);
  await internalPost(ENGAGEMENT_URL, '/internal/streak/touch', { user_id: userId });
  return { evaluated: true };
}, { connection });

console.log('[node-workers] All workers started');