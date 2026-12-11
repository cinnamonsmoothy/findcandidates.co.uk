import { createApplication } from './app.js';
const app = createApplication();
const port = Number(process.env.PORT || 3000);
app.server.listen(port, process.env.HOST || '127.0.0.1', () => {
  console.log(`Findcandidates listening on port ${port}`);
  app.startWorker();
});
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await app.close(); process.exit(0); });
