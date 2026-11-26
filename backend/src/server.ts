import { app } from './app.js';
import { prisma } from './db.js';

const port = Number(process.env.PORT ?? 4000);
const server = app.listen(port, () => console.log(`Commerce API listening on http://localhost:${port}`));
server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') console.error(`\nPort ${port} is already in use (an old server still running?). Stop it or set PORT in .env.\n`);
  else console.error(error);
  process.exit(1);
});

async function shutdown() {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
