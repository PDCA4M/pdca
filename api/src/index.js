import { createApp } from './app.js';
import { migrate } from './migrate.js';
import { ensureSuperAdmin, seedDemo } from './seed.js';

const port = process.env.PORT || 4000;
await migrate();
await ensureSuperAdmin();
if (process.env.SEED_DEMO === 'true') await seedDemo();
createApp().listen(port, () => console.log(`pdca.in v3 listening on :${port}`));
