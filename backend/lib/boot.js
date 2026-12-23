// Imported first by server.js. Native bcrypt and file/crypto work run on libuv's thread pool (4 threads by default),
// and that size is fixed the first time the pool is used, so it must be set before anything else loads.
if (!process.env.UV_THREADPOOL_SIZE) process.env.UV_THREADPOOL_SIZE = String(Math.min(16, Math.max(4, Number(process.env.THREADPOOL_SIZE) || 8)));
