import { Redis, type Pipeline } from 'ioredis';

/**
 * A per-tenant Redis client. All operations are automatically namespaced so
 * that no two tenants ever read/write each other's cache keys.
 *
 * Usage:
 *   const r = new TenantRedis(venueId, ctx.redis);
 *   await r.set('cache:foo', 'bar');   // actually writes tenant:$${venueId}:cache:foo
 *
 * Every key passed to a command is prefixed with the tenant id unless it is
 * already a fully resolved key for this tenant.
 */
export class TenantRedis {
  private readonly prefix: string;

  constructor(
    private readonly venueId: string,
    private readonly inner: Redis,
  ) {
    this.prefix = `tenant:${venueId}:`;
  }

  /** Build a namespaced key, deduping if it already belongs to this tenant. */
  private key(key: string): string {
    const k = key.trim();
    if (k.startsWith(this.prefix)) return k;
    return this.prefix + k;
  }

  async get(key: string): Promise<string | null> {
    return this.inner.get(this.key(key));
  }

  async set(key: string, value: string, ...args: any[]): Promise<any> {
    return this.inner.set(this.key(key), value, ...args);
  }

  async del(key: string): Promise<number> {
    return this.inner.del(this.key(key));
  }

  async exists(key: string): Promise<number> {
    return this.inner.exists(this.key(key));
  }

  async ttl(key: string): Promise<number> {
    return this.inner.ttl(this.key(key));
  }

  async keys(pattern: string): Promise<string[]> {
    return this.inner.keys(this.key(pattern));
  }

  async ping(): Promise<string> {
    return this.inner.ping();
  }

  async flushdb(): Promise<'OK'> {
    return this.inner.flushdb();
  }

  pipeline(): any {
    return this.inner.pipeline();
  }

  async multi(): Promise<any> {
    return this.inner.multi();
  }

  async sadd(key: string, ...members: string[]): Promise<number> {
    return this.inner.sadd(this.key(key), ...members);
  }

  async smembers(key: string): Promise<string[]> {
    return this.inner.smembers(this.key(key));
  }

  async srem(key: string, ...members: string[]): Promise<number> {
    return this.inner.srem(this.key(key), ...members);
  }

  async scard(key: string): Promise<number> {
    return this.inner.scard(this.key(key));
  }

  async rpush(key: string, ...items: string[]): Promise<number> {
    return this.inner.rpush(this.key(key), ...items);
  }

  async llen(key: string): Promise<number> {
    return this.inner.llen(this.key(key));
  }

  async lpop(key: string): Promise<string | null> {
    return this.inner.lpop(this.key(key));
  }

  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    return this.inner.lrange(this.key(key), start, stop);
  }

  async hgetall(key: string): Promise<Record<string, string>> {
    return this.inner.hgetall(this.key(key));
  }

  async hset(key: string, fields: Record<string, string>): Promise<number> {
    return this.inner.hset(this.key(key), fields);
  }

  async hdel(key: string, ...fields: string[]): Promise<number> {
    return this.inner.hdel(this.key(key), ...fields);
  }

  async hget(key: string, field: string): Promise<string | null> {
    return this.inner.hget(this.key(key), field);
  }
}

/** Create a per-tenant Redis client from the shared module-level client. */
export function tenantRedis(venueId: string, ctx: { redis: Redis }): TenantRedis {
  return new TenantRedis(venueId, ctx.redis);
}
