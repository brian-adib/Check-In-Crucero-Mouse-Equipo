import app from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason?.message || reason }, 'Unhandled Rejection capturado (servidor protegido)');
});

process.on('uncaughtException', (err) => {
  logger.error({ err: err?.message || err }, 'Uncaught Exception capturado (servidor protegido)');
});

const server = app.listen(env.PORT, () => {
  logger.info(`Server running on port ${env.PORT} in ${env.NODE_ENV} mode`);
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;