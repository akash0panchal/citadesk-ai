import { Redis } from 'ioredis';
import mongoose from 'mongoose';
import { Pool } from 'pg';
import { env } from './env.js';

export type ServiceStatus = 'up' | 'down';

export interface DatabaseHealth {
  postgres: ServiceStatus;
  mongo: ServiceStatus;
  redis: ServiceStatus;
}

export const pgPool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 3000,
  idleTimeoutMillis: 30000,
});

function formatErrorMessage(err: unknown): string {
  if (err instanceof AggregateError) {
    const inner = err.errors
      .map((e) => (e instanceof Error ? e.message : String(e)))
      .filter(Boolean)
      .join('; ');
    return inner || err.message || 'AggregateError';
  }
  if (err instanceof Error) {
    return err.message || err.name;
  }
  return String(err);
}

pgPool.on('error', (err: Error) => {
  console.error('[postgres] Unexpected idle client error:', formatErrorMessage(err));
});

export const redis = new Redis(env.REDIS_URL, {
  lazyConnect: true,
  connectTimeout: 3000,
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
  retryStrategy(times) {
    // Backoff up to 5 seconds so reconnects stay gentle in dev
    return Math.min(times * 500, 5000);
  },
});

redis.on('error', (err: Error) => {
  if (env.NODE_ENV !== 'test') {
    console.warn('[redis] Connection error:', formatErrorMessage(err));
  }
});

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export async function connectDatabases(): Promise<void> {
  const connectPostgres = async () => {
    try {
      await pgPool.query('SELECT 1');
      console.info('[postgres] Connected');
    } catch (err) {
      console.warn(`[postgres] Initial connection failed: ${formatErrorMessage(err)}`);
    }
  };

  const connectMongo = async () => {
    try {
      await mongoose.connect(env.MONGO_URI, {
        serverSelectionTimeoutMS: 3000,
        connectTimeoutMS: 3000,
      });
      console.info('[mongo] Connected');
    } catch (err) {
      console.warn(`[mongo] Initial connection failed: ${formatErrorMessage(err)}`);
    }
  };

  const connectRedis = async () => {
    try {
      if (redis.status === 'wait') {
        await redis.connect();
      }
      await redis.ping();
      console.info('[redis] Connected');
    } catch (err) {
      console.warn(`[redis] Initial connection failed: ${formatErrorMessage(err)}`);
    }
  };

  await Promise.allSettled([connectPostgres(), connectMongo(), connectRedis()]);
}

async function checkPostgres(): Promise<ServiceStatus> {
  try {
    await withTimeout(pgPool.query('SELECT 1'), 2000, 'postgres healthcheck');
    return 'up';
  } catch {
    return 'down';
  }
}

async function checkMongo(): Promise<ServiceStatus> {
  try {
    if (mongoose.connection.readyState !== 1) {
      return 'down';
    }
    const db = mongoose.connection.db;
    if (!db) {
      return 'down';
    }
    await withTimeout(db.admin().ping(), 2000, 'mongo healthcheck');
    return 'up';
  } catch {
    return 'down';
  }
}

async function checkRedis(): Promise<ServiceStatus> {
  try {
    if (redis.status === 'wait') {
      await withTimeout(redis.connect(), 2000, 'redis connect');
    }
    const pong = await withTimeout(redis.ping(), 2000, 'redis healthcheck');
    return pong === 'PONG' ? 'up' : 'down';
  } catch {
    return 'down';
  }
}

export async function checkDatabaseHealth(): Promise<DatabaseHealth> {
  const [postgres, mongo, redisStatus] = await Promise.all([
    checkPostgres(),
    checkMongo(),
    checkRedis(),
  ]);

  return {
    postgres,
    mongo,
    redis: redisStatus,
  };
}

export async function closeDatabases(): Promise<void> {
  await Promise.allSettled([
    pgPool.end(),
    mongoose.connection.readyState !== 0 ? mongoose.disconnect() : Promise.resolve(),
    redis.status !== 'end' ? redis.quit() : Promise.resolve(),
  ]);
}
