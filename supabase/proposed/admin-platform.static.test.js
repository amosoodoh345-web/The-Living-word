import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('proposed migration preserves least-privilege moderator mapping and legacy policies', async () => {
  const sql = await read('./202612290011_admin_transition_safety.sql');
  assert.match(sql, /set role = 'moderator'/i);
  assert.match(sql, /from public\.moderators m where m\.user_id = ar\.user_id/i);
  assert.match(sql, /Moderators can review all testimony reports/);
  assert.match(sql, /Moderators can resolve testimony reports/);
  assert.doesNotMatch(sql, /role\s*=\s*'super_administrator'/i);
  assert.doesNotMatch(sql, /insert\s+into\s+auth\.users/i);
});

test('Admin Platform Edge Function authenticates callers and checks server-side role permissions', async () => {
  const edge = await read('../functions/admin-platform/index.ts');
  assert.match(edge, /authenticatedUser\(request\)/);
  assert.match(edge, /if\(!auth\.user\)return json\(401/);
  assert.match(edge, /serverClient\(\)/);
  assert.match(edge, /from\('admin_roles'\)/);
  assert.match(edge, /from\('admin_permissions'\)/);
  assert.match(edge, /requirePermission\(/);
});

test('service-role credential is not referenced in frontend source', async () => {
  const { readdir } = await import('node:fs/promises');
  const files = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) await walk(path);
      else if (/\.(jsx?|tsx?)$/.test(entry.name)) files.push(path);
    }
  }
  await walk(fileURLToPath(new URL('../../src', import.meta.url)));
  for (const path of files) {
    const source = await readFile(path, 'utf8');
    assert.doesNotMatch(source, /SUPABASE_SERVICE_ROLE_KEY|service_role_key/i, path);
  }
});
