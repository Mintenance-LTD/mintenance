// Standalone disposable PostgreSQL for trial-subscriptions.mjs. Never use an existing DSN.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  mkdtemp,
  rm,
  realpath,
  writeFile,
  unlink,
  readFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

export async function withLocalPostgres(test) {
  const pg = createRequire(import.meta.url)('pg');
  const bin = process.argv[2] && path.resolve(process.argv[2]);
  const host = '127.0.0.1';
  const listener = createServer();
  await new Promise((resolve, reject) =>
    listener.once('error', reject).listen(0, host, resolve)
  );
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  const parent = await realpath(tmpdir());
  const temp = await mkdtemp(path.join(parent, 'mintenance-trial-'));
  const directory = path.join(temp, 'data');
  const password = randomUUID();
  const run = (binary, args) =>
    execFileSync(
      bin
        ? path.join(bin, binary + (process.platform === 'win32' ? '.exe' : ''))
        : binary,
      args,
      {
        windowsHide: true,
        cwd: parent,
        timeout: 30000,
        stdio: ['ignore', 'ignore', 'inherit'],
        env: Object.fromEntries(
          Object.entries(process.env).filter(([key]) => !/^PG/i.test(key))
        ),
      }
    );
  const clients = [];
  let started = false;
  async function connect() {
    const db = new pg.Client({
      host,
      port,
      password,
      user: 'postgres',
      database: 'postgres',
      ssl: false,
      connectionTimeoutMillis: 5000,
      statement_timeout: 8000,
      lock_timeout: 5000,
      options: '-c search_path=public',
      application_name: 'mintenance-trial-test',
    });
    await db.connect();
    clients.push(db);
    return db;
  }
  try {
    const pwfile = path.join(temp, 'pwfile');
    await writeFile(pwfile, password + '\n', { mode: 0o600, flag: 'wx' });
    run('initdb', [
      '-D',
      directory,
      '-U',
      'postgres',
      '-E',
      'UTF8',
      '--no-locale',
      '--no-sync',
      '--auth=scram-sha-256',
      '--pwfile=' + pwfile,
    ]);
    await unlink(pwfile);
    try {
      run('pg_ctl', [
        '-D',
        directory,
        '-l',
        path.join(temp, 'startup.log'),
        '-o',
        '-h 127.0.0.1 -p ' + port + ' -F',
        '-w',
        '-t',
        '20',
        'start',
      ]);
    } catch (error) {
      console.error(
        await readFile(path.join(temp, 'startup.log'), 'utf8').catch(
          () => 'No PostgreSQL output'
        )
      );
      throw error;
    }
    started = true;
    const db = await connect();
    const settings = (await db.query('SHOW data_directory')).rows[0];
    assert.equal(
      await realpath(settings.data_directory),
      await realpath(directory)
    );
    await test(db, connect);
  } finally {
    await Promise.allSettled(clients.map((client) => client.end()));
    if (started)
      run('pg_ctl', ['-D', directory, '-m', 'fast', '-w', '-t', '15', 'stop']);
    assert.equal(path.dirname(await realpath(temp)), parent);
    assert.ok(path.basename(temp).startsWith('mintenance-trial-'));
    await rm(temp, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 200,
    });
  }
}
