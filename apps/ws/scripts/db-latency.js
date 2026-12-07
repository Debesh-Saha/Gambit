const { default: prisma } = require('@repo/db');

async function time(label, fn) {
  const t = Date.now();
  await fn();
  console.log(label.padEnd(36), Date.now() - t, 'ms');
}

(async () => {
  await time('1st query (cold connection)', () => prisma.$queryRaw`SELECT 1`);
  await time('2nd query (warm)', () => prisma.$queryRaw`SELECT 1`);
  await time('3rd query (warm)', () => prisma.$queryRaw`SELECT 1`);

  await time('game + moves + players', () =>
    prisma.game.findFirst({ include: { moves: true, whitePlayer: true, blackPlayer: true } }),
  );

  await time('transaction (2 statements)', () =>
    prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1`;
      await tx.$queryRaw`SELECT 1`;
    }),
  );

  console.log('waiting 15 seconds to test idle connections...');
  await new Promise((r) => setTimeout(r, 15000));
  await time('query after 15 s idle', () => prisma.$queryRaw`SELECT 1`);

  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});