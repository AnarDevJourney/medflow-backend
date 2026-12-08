import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Authenticated, CurrentUser } from '@medflow/common';
import type { CurrentUserData } from '@medflow/common';
import { ImportProfileDto } from './dto/import-profile.dto';
import { ProfileService } from './profile.service';

// Portable profile: own UI settings out as a file, and back in on another
// account — every signed-in user, own settings only
@ApiTags('profile')
@Controller('configurations/profile')
@Authenticated()
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get('export')
  export(@CurrentUser() user: CurrentUserData) {
    return this.profile.export(user.id);
  }

  @Post('import')
  @HttpCode(HttpStatus.OK)
  import(@Body() dto: ImportProfileDto, @CurrentUser() user: CurrentUserData) {
    return this.profile.import(user.id, dto);
  }
}
