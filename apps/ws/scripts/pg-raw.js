const { Client } = require('pg');

async function once(n) {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 60000,
  });
  const t0 = Date.now();
  await client.connect();
  const t1 = Date.now();
  await client.query('SELECT 1');
  const t2 = Date.now();
  await client.query('SELECT 1');
  const t3 = Date.now();
  await client.end();
  console.log(`#${n}  connect: ${t1 - t0} ms | 1st query: ${t2 - t1} ms | 2nd query: ${t3 - t2} ms`);
}

(async () => {
  for (let i = 1; i <= 3; i++) {
    try {
      await once(i);
    } catch (e) {
      console.log(`#${i} FAILED:`, e.message);
    }
  }
  process.exit(0);
})();