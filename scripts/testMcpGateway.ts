import assert from 'node:assert/strict';
import express from 'express';
import http from 'http';
import {
  ApiKeyManager,
  createApiKeyAuthMiddleware,
  extractApiKey,
} from '../src/server/apiKeyService.js';

async function testTask1ApiKeyService() {
  console.log('\n--- TASK 1: API KEY SERVICE & AUTH MIDDLEWARE TESTS ---');

  const manager = new ApiKeyManager({
    signingSecret: 'unit_test_secret_key_2026',
    masterApiKey: 'vst_master_env_secret_123456',
  });

  // 1. Provision valid scoped key
  const provisioned = manager.createKey({
    name: 'Claude Desktop Agent',
    userId: 'user_alice',
    scopes: ['mcp:read', 'slicer:write'],
    rateLimitPerMin: 2,
  });

  assert.ok(provisioned.key.startsWith('vst_live_'), 'Key must start with vst_live_');
  assert.ok(provisioned.keyId.length >= 8, 'keyId missing');
  assert.equal(provisioned.userId, 'user_alice');
  assert.deepEqual(provisioned.scopes, ['mcp:read', 'slicer:write']);

  // 2. Verify valid key succeeds
  const validCheck = manager.verifyKey(provisioned.key);
  assert.equal(validCheck.valid, true, 'Issued key should validate cleanly');
  assert.equal(validCheck.record?.userId, 'user_alice');
  assert.equal(validCheck.record?.keyId, provisioned.keyId);

  // 3. Reject syntactic forged lookalike key
  const bogusKey = 'vst_live_' + 'a'.repeat(48);
  const forgedCheck = manager.verifyKey(bogusKey);
  assert.equal(forgedCheck.valid, false, 'Unissued synthetic vst_live_ token MUST be rejected');

  // 4. Reject tampered signature on real key
  const tamperedKey = provisioned.key.slice(0, -4) + 'ffff';
  const tamperedCheck = manager.verifyKey(tamperedKey);
  assert.equal(tamperedCheck.valid, false, 'Tampered HMAC key MUST be rejected');

  // 5. Verify stateless verification works on fresh manager with same signingSecret (serverless cold start)
  const coldStartManager = new ApiKeyManager({
    signingSecret: 'unit_test_secret_key_2026',
  });
  const coldCheck = coldStartManager.verifyKey(provisioned.key);
  assert.equal(coldCheck.valid, true, 'Signed key must survive serverless cold start with same secret');
  assert.equal(coldCheck.record?.userId, 'user_alice');

  // 6. List keys hides raw secret
  const listed = manager.listKeys('user_alice');
  assert.equal(listed.length, 1);
  assert.equal((listed[0] as any).key, undefined, 'Raw key must NEVER be exposed in listKeys');
  assert.ok(listed[0].prefix.startsWith('vst_live_'), 'Prefix should be shown');

  // 7. Env master key timing-safe verification
  const masterCheck = manager.verifyKey('vst_master_env_secret_123456');
  assert.equal(masterCheck.valid, true, 'Env master API key must pass');
  assert.equal(masterCheck.isMaster, true);
  assert.equal(manager.listKeys().some((k) => k.prefix.includes('vst_master')), false, 'Master key stays out of mutable list');

  // 8. Revocation blocks subsequent verification immediately
  const revoked = manager.revokeKey(provisioned.keyId, 'user_alice');
  assert.equal(revoked.revoked, true);
  const afterRevoke = manager.verifyKey(provisioned.key);
  assert.equal(afterRevoke.valid, false, 'Revoked key must fail verification');
  assert.equal(afterRevoke.reason, 'revoked');

  // 9. Middleware tests: missing/401, scope/403, rate-limit/429, ?api_key=, Bearer, x-api-key
  const scopedKey = manager.createKey({
    name: 'Read-only MCP Key',
    userId: 'user_bob',
    scopes: ['mcp:read'],
    rateLimitPerMin: 2,
  });

  const testApp = express();
  testApp.get(
    '/read',
    createApiKeyAuthMiddleware(manager, { requiredScope: 'mcp:read' }),
    (req: any, res) => {
      res.json({ ok: true, auth: req.agentAuth });
    }
  );
  testApp.post(
    '/write',
    createApiKeyAuthMiddleware(manager, { requiredScope: 'generations:write' }),
    (req: any, res) => {
      res.json({ ok: true, auth: req.agentAuth });
    }
  );

  const srv = http.createServer(testApp);
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}`;

  try {
    // Missing auth -> 401 + WWW-Authenticate
    const noAuthRes = await fetch(`${baseUrl}/read`);
    assert.equal(noAuthRes.status, 401);
    assert.ok(noAuthRes.headers.get('www-authenticate')?.includes('Bearer'));

    // ?api_key= query extraction works (Request #1 of rate limit)
    const queryRes = await fetch(`${baseUrl}/read?api_key=${encodeURIComponent(scopedKey.key)}`);
    assert.equal(queryRes.status, 200);
    const queryJson = await queryRes.json();
    assert.equal(queryJson.auth.userId, 'user_bob');

    // Insufficient scope -> 403 (Request #2 of rate limit)
    const scopeRes = await fetch(`${baseUrl}/write`, {
      method: 'POST',
      headers: { 'x-api-key': scopedKey.key },
    });
    assert.equal(scopeRes.status, 403);

    // Rate limit exceeded -> 429 + Retry-After (Request #3)
    const rateRes = await fetch(`${baseUrl}/read`, {
      headers: { Authorization: `Bearer ${scopedKey.key}` },
    });
    assert.equal(rateRes.status, 429);
    assert.ok(rateRes.headers.get('retry-after'));

    // extractApiKey helper checks header priority cleanly
    assert.equal(
      extractApiKey({ headers: { authorization: 'Bearer abc123' }, query: {} } as any),
      'abc123'
    );
    assert.equal(
      extractApiKey({ headers: { 'x-vistaro-key': 'xyz789' }, query: {} } as any),
      'xyz789'
    );
  } finally {
    srv.close();
  }

  console.log('✅ Task 1 Tests Passed!\n');
}

async function main() {
  await testTask1ApiKeyService();
}

main().catch((err) => {
  console.error('❌ Test Suite Failed:', err);
  process.exit(1);
});
