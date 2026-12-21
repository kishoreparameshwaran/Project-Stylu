import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

import { initializeDatabase } from './config/database';
import { ensureSession } from './middleware/auth';

// Routes
import judgesRouter from './routes/judges';
import dresscodesRouter from './routes/dresscodes';
import settingsRouter from './routes/settings';
import wheelRouter from './routes/wheel';
import trialsRouter from './routes/trials';

const app = express();
const PORT = process.env.PORT || 3000;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:3000';

const allowedOrigins = new Set<string>([
  FRONTEND_ORIGIN,
  'http://localhost:3000',
  'http://localhost:5173',
  ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
  ...(process.env.VERCEL_BRANCH_URL ? [`https://${process.env.VERCEL_BRANCH_URL}`] : []),
  ...(process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`]
    : []),
]);

let dbReady: Promise<void> | null = null;
function ensureDatabaseReady(): Promise<void> {
  if (!dbReady) {
    dbReady = initializeDatabase();
  }
  return dbReady;
}

// Security middleware
app.use(helmet({
  contentSecurityPolicy: false, // Allow inline scripts for development
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));

app.use(cors({
  origin: (origin, callback) => {
    if (
      !origin ||
      allowedOrigins.has(origin) ||
      (process.env.VERCEL && origin.endsWith('.vercel.app'))
    ) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true
}));

// Body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Ensure database is initialized before handling requests
app.use(async (req, res, next) => {
  try {
    await ensureDatabaseReady();
    next();
  } catch (err) {
    dbReady = null;
    next(err);
  }
});

// Ensure uploads directory exists
const uploadsDir = process.env.VERCEL
  ? path.join('/tmp', 'stylu-uploads')
  : path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() });
});

// API routes (all require session)
app.use('/api/judges', ensureSession, judgesRouter);
app.use('/api/dresscodes', ensureSession, dresscodesRouter);
app.use('/api/settings', ensureSession, settingsRouter);
app.use('/api/wheel', ensureSession, wheelRouter);
app.use('/api/week-plan', ensureSession, wheelRouter);
app.use('/api/trials', ensureSession, trialsRouter);

// Serve static uploads
app.use('/uploads', express.static(uploadsDir));

// Serve root static prototype only in local standalone mode
if (!process.env.VERCEL) {
  const frontendDir = path.join(__dirname, '../../');
  app.use('/assets', express.static(path.join(frontendDir, 'assets')));
  app.get('/', (req, res) => {
    res.sendFile(path.join(frontendDir, 'index.html'));
  });
}

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Error handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Server error:', err);

  if (process.env.NODE_ENV === 'production') {
    res.status(500).json({ error: 'Internal server error' });
  } else {
    res.status(500).json({
      error: err.message,
      stack: err.stack
    });
  }
});

async function startServer() {
  await ensureDatabaseReady();

  app.listen(PORT, () => {
    console.log(`
╔═══════════════════════════════════════════════════════╗
║                                                       ║
║   🎮 STYLU / OUTFIT COURT - BACKEND ONLINE 🎮       ║
║                                                       ║
║   Server:    http://localhost:${PORT}                   ║
║   Frontend:  http://localhost:${PORT}                   ║
║   Health:    http://localhost:${PORT}/health            ║
║                                                       ║
║   Mode:      ${process.env.MOCK_AI === 'true' ? 'MOCK AI' : 'LIVE AI'}                          ║
║   Database:  SQLite (data/stylu.db)                   ║
║                                                       ║
╚═══════════════════════════════════════════════════════╝
    `);
  });
}

if (!process.env.VERCEL) {
  startServer().catch(err => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

export default app;
