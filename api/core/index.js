import express from 'express';
import { app as coreApp } from '../../services/core-service/src/index.js';

const app = express();

// Strip /api/services/core prefix when called via gateway proxy on Vercel
app.use((req, _res, next) => {
  if (req.url.startsWith('/api/services/core')) {
    req.url = req.url.replace('/api/services/core', '') || '/';
  }
  next();
});

app.use(coreApp);

export default app;
