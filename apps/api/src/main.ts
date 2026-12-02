import 'reflect-metadata';
import { config, isProd } from './config';
import { NestFactory } from '@nestjs/core';
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { startScheduler } from './modules/jobs';

@Catch()
class ErrorFilter implements ExceptionFilter {
  private log = new Logger('Error');
  catch(err: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (err instanceof HttpException) {
      const body = err.getResponse();
      return res.status(err.getStatus()).json(typeof body === 'string' ? { statusCode: err.getStatus(), message: body } : body);
    }
    // Database constraint violations become meaningful client errors, never stack traces.
    if (err?.code === '23505') return res.status(409).json({ statusCode: 409, message: 'This record already exists or conflicts with another one' });
    if (err?.code === '23P01') return res.status(409).json({ statusCode: 409, message: 'That time slot or room is no longer available' });
    if (err?.code === '23514' || err?.code === '23503') return res.status(400).json({ statusCode: 400, message: 'The request violates a data rule' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ statusCode: 413, message: 'Payload too large' });
    this.log.error(err?.stack ?? err);
    res.status(500).json({ statusCode: 500, message: 'Something went wrong. Please try again.' });
  }
}

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: isProd ? ['error', 'warn', 'log'] : ['error', 'warn', 'log', 'debug'], rawBody: true });
  app.set('trust proxy', /^\d+$/.test(config.TRUST_PROXY) ? Number(config.TRUST_PROXY) : config.TRUST_PROXY === 'false' ? false : config.TRUST_PROXY);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '1mb' });
  app.enableCors({ origin: config.WEB_ORIGIN.split(','), credentials: true });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new ErrorFilter());
  app.enableShutdownHooks();
  return app;
}

async function bootstrap() {
  const app = await createApp();
  await app.listen(config.PORT);
  if (process.env.DISABLE_SCHEDULER !== 'true') startScheduler();
  new Logger('GAMBER').log(`API listening on :${config.PORT} (payments: ${config.PAYMENT_MODE}, live financial services allowed: ${config.ALLOW_LIVE_FINANCIAL_SERVICES})`);
}
if (require.main === module) bootstrap();
