import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

const connectionString = process.env.DATABASE_URL!;

const adapter = new PrismaPg({
  connectionString,
  connectionTimeoutMillis: 30_000,
  idleTimeoutMillis: 5 * 60 * 1000,
  keepAlive: true,
  max: 10,
});

const prisma = new PrismaClient({
  adapter,
});

export { GameStatus, AuthProvider } from "../generated/prisma/enums.js";
export default prisma;