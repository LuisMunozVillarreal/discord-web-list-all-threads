import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

test('all release metadata agrees with the newest changelog entry', () => {
  const versions = ['extension/manifest.json', 'package.json', 'package-lock.json'].map(path => {
    assert.ok(existsSync(path), `missing ${path}`);
    return JSON.parse(readFileSync(path));
  });
  const [, release] = /^## (\d+\.\d+\.\d+)$/m.exec(readFileSync('CHANGELOG.md', 'utf8'));
  assert.equal(release, '0.4.1');
  for (const item of [...versions, versions[2].packages['']]) assert.equal(item.version, release);
});
