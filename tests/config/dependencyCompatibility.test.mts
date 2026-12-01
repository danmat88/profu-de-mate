import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
const require = createRequire(import.meta.url);

test('patched decoder keeps the CommonJS contract and Romanian round-trips', () => {
  const decode = require('decode-uri-component') as (value: string) => string;
  assert.equal(decode('Ecua%C8%9Bii%20%C8%99i%20frac%C8%9Bii'), 'Ecuații și fracții');
  assert.equal(decode('%E0%A4%A'), '%E0%A4%A');
  assert.equal(decode(encodeURIComponent('Profu’ de mate')), 'Profu’ de mate');
});

test('patched decoder finishes malformed percent input without recursive decoding blow-up', () => {
  const decode = require('decode-uri-component') as (value: string) => string;
  const value = '%FF%00'.repeat(10_000);
  const result = runInNewContext('decode(value)', { decode, value }, { timeout: 2000 });
  assert.equal(typeof result, 'string');
});

test('UUID security update retains the v4 API used by xcode and gaxios', () => {
  const uuid = require('uuid');
  assert.match(uuid.v4(), /^[a-f0-9-]{36}$/);
  assert.throws(() => uuid.v5('name', uuid.v5.DNS, new Uint8Array(1)), RangeError);
});
