import { createRouter } from './router.js';
import type { WorkerEnv } from './types.js';

const router = createRouter();

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return router(request, env);
  }
};
