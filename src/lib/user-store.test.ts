import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { countUsers, createFirstAdmin, generateInvite, registerWithInvite } from './user-store';

const CLOUDFLARE_CONTEXT = Symbol.for('__cloudflare-context__');

describe('createFirstAdmin', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ltv-users-'));
  const prevDir = process.env.LIBRETV_DATA_DIR;
  const prevMode = process.env.LIBRETV_STORAGE;
  process.env.LIBRETV_DATA_DIR = dir;
  process.env.LIBRETV_STORAGE = 'file';

  afterAll(() => {
    if (prevDir === undefined) delete process.env.LIBRETV_DATA_DIR;
    else process.env.LIBRETV_DATA_DIR = prevDir;
    if (prevMode === undefined) delete process.env.LIBRETV_STORAGE;
    else process.env.LIBRETV_STORAGE = prevMode;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('在可写目录里创建唯一管理员', async () => {
    expect(await countUsers()).toBe(0);
    const created = await createFirstAdmin({ username: 'zobby', password: 'secret1' });
    expect(created.ok).toBe(true);
    expect(created.user?.role).toBe('admin');
    expect(await countUsers()).toBe(1);
    expect(fs.existsSync(path.join(dir, 'users.json'))).toBe(true);

    const again = await createFirstAdmin({ username: 'other', password: 'secret1' });
    expect(again.ok).toBe(false);
    expect(await countUsers()).toBe(1);
  });

  it('Workers KV 模式下不复用全局队列，前序请求挂起不阻塞注册', async () => {
    const saved = new Map<string, string>();
    const prevStorage = process.env.LIBRETV_STORAGE;
    const g = globalThis as { __ltvUserQueue?: Promise<unknown>; __ltvInit?: Promise<void> } & Record<symbol, unknown>;
    const prevQueue = g.__ltvUserQueue;
    const prevInit = g.__ltvInit;

    process.env.LIBRETV_STORAGE = 'kv';
    g[CLOUDFLARE_CONTEXT] = {
      env: {
        LIBRETV_DATA: {
          async get(key: string) {
            return saved.get(key) ?? null;
          },
          async put(key: string, value: string) {
            saved.set(key, value);
          },
          async delete(key: string) {
            saved.delete(key);
          },
        },
      },
    };
    // 模拟前一个请求取消/挂起后遗留在 globalThis 的永久 pending Promise
    g.__ltvUserQueue = new Promise(() => {});
    g.__ltvInit = new Promise(() => {});

    try {
      const admin = await createFirstAdmin({ username: 'owner', password: 'secret1' });
      expect(admin.ok).toBe(true);
      const invite = await generateInvite(admin.user!.id, 'test');
      const registered = await registerWithInvite({
        code: invite.code,
        username: 'guest1',
        password: 'password123',
      });
      expect(registered.ok).toBe(true);
      expect(registered.user?.username).toBe('guest1');
      expect(await countUsers()).toBe(2);
    } finally {
      g.__ltvUserQueue = prevQueue;
      g.__ltvInit = prevInit;
      delete g[CLOUDFLARE_CONTEXT];
      if (prevStorage === undefined) delete process.env.LIBRETV_STORAGE;
      else process.env.LIBRETV_STORAGE = prevStorage;
    }
  });
});
