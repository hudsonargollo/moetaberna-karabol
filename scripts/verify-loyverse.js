import { createServer } from 'node:http';
import { LoyverseClient, LoyverseApiError } from '../apps/api/dist/services/loyverseClient.js';

function assert(condition, msg) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${msg}`);
    process.exit(1);
  }
  console.log(`  ✓ ${msg}`);
}

async function run() {
  console.log('--- Starting Loyverse Client Verification Test ---');

  let discountsStore = [
    { id: 'disc-1', name: 'Karaoke Bronze — 10%', discount_percent: 10 },
  ];

  // Start a mock Loyverse API server
  const server = createServer(async (req, res) => {
    const auth = req.headers.authorization;
    if (auth !== 'Bearer test-token') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    if (req.method === 'GET' && req.url === '/stores') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ stores: [{ id: 'store-1', name: 'Bar Santa Cruz' }] }));
      return;
    }

    if (req.method === 'GET' && req.url === '/discounts') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ discounts: discountsStore }));
      return;
    }

    if (req.method === 'POST' && req.url === '/discounts') {
      let bodyStr = '';
      for await (const chunk of req) bodyStr += chunk;
      const body = JSON.parse(bodyStr);

      const newDisc = {
        id: `disc-${Date.now()}`,
        name: body.name,
        discount_percent: body.discount_percent ?? body.percentage ?? body.value ?? 20,
      };
      discountsStore.push(newDisc);

      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(newDisc));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  // Monkeypatch BASE_URL in client by overriding global fetch or testing against mocked base url if needed,
  // or we can test LoyverseClient by mocking global fetch for api.loyverse.com/v1.0
  const originalFetch = global.fetch;
  global.fetch = async (url, init) => {
    const mockUrl = url.toString().replace('https://api.loyverse.com/v1.0', `http://localhost:${port}`);
    return originalFetch(mockUrl, init);
  };

  const client = new LoyverseClient('test-token');

  // 1. List stores
  console.log('\n1. Testing listStores');
  const stores = await client.listStores();
  assert(stores.length === 1 && stores[0].name === 'Bar Santa Cruz', 'Successfully listed Loyverse stores');

  // 2. Ensure existing discount (returns existing id)
  console.log('\n2. Testing ensureDiscount (existing)');
  const existingId = await client.ensureDiscount('Karaoke Bronze — 10%', 10);
  assert(existingId === 'disc-1', 'Successfully returned existing discount id without creating duplicate');

  // 3. Ensure new discount (creates via fallback cascade)
  console.log('\n3. Testing ensureDiscount (new creation)');
  const newId = await client.ensureDiscount('Karaoke Gold — 30%', 30);
  assert(typeof newId === 'string' && newId.startsWith('disc-'), 'Successfully created and returned new discount id');

  global.fetch = originalFetch;
  server.close();

  console.log('\n🎉 ALL LOYVERSE CLIENT VERIFICATION TESTS PASSED!');
  process.exit(0);
}

run().catch((err) => {
  console.error('Fatal error in Loyverse test:', err);
  process.exit(1);
});
