import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SessionsModule } from '../sessions/sessions.module';
import { Invitation } from './entities/invitation.entity';
import { User } from './entities/user.entity';
import { InvitationsService } from './invitations.service';
import { FileClient } from './file.client';
import { StaffClient } from './staff.client';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, Invitation]), SessionsModule],
  controllers: [UsersController],
  providers: [UsersService, InvitationsService, StaffClient, FileClient],
  exports: [UsersService, InvitationsService],
})
export class UsersModule {}
