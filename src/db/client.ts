import pg from "pg";

const { Pool } = pg;

type PgPool = InstanceType<typeof Pool>;
let _pool: PgPool | null = null;

function getPool(): PgPool {
  if (!_pool) {
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL environment variable is required");
    }
    _pool = new Pool({ connectionString: process.env.DATABASE_URL });
  }
  return _pool;
}

// Proxy so callers use `pool.query(...)` / `pool.end()` unchanged,
// but the actual Pool is created only after dotenv has loaded the env.
export const pool = new Proxy({} as PgPool, {
  get(_target, prop: string | symbol) {
    const p = getPool();
    const val = (p as unknown as Record<string | symbol, unknown>)[prop];
    return typeof val === "function" ? (val as Function).bind(p) : val;
  },
});
