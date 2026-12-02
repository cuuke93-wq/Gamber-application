import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthGuard } from './common/auth';
import { AuthController } from './modules/auth';
import { GeoController } from './modules/geo';
import { MembersController } from './modules/members';
import { BusinessesController } from './modules/businesses';
import { SystemController } from './modules/system';

export const controllers: any[] = [AuthController, GeoController, MembersController, BusinessesController, SystemController];

@Module({
  imports: [ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }], skipIf: () => process.env.NODE_ENV === 'test' })],
  controllers,
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
