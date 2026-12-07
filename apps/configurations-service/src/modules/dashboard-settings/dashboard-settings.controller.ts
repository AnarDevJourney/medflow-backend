import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Authenticated, CurrentUser } from '@medflow/common';
import type { CurrentUserData } from '@medflow/common';
import { UpdateDashboardSettingsDto } from './dto/update-dashboard-settings.dto';
import { DashboardSettingsService } from './dashboard-settings.service';

// Own dashboard layout and period — every signed-in user
@ApiTags('dashboard settings')
@Controller('configurations/dashboard')
@Authenticated()
export class DashboardSettingsController {
  constructor(private readonly dashboard: DashboardSettingsService) {}

  @Get()
  get(@CurrentUser() user: CurrentUserData) {
    return this.dashboard.get(user.id);
  }

  @Patch()
  update(
    @Body() dto: UpdateDashboardSettingsDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.dashboard.update(user.id, dto);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  reset(@CurrentUser() user: CurrentUserData) {
    return this.dashboard.reset(user.id);
  }
}
