import {
  Body,
  Controller,
  Patch,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { ApiBearerAuth, ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import { AuthGuard } from '../../auth/auth.guard';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ForbidImpersonationGuard } from '../../auth/forbid-impersonation.guard';

@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @ApiOperation({
    summary: 'Update your own name, mail or password',
    description:
      'Only name, mail, oldPassword, newPassword and confirmPassword are accepted; any other field is refused (400).',
  })
  @ApiOkResponse({
    description:
      'mailConfirmationRequired is true when the new mail must be confirmed before the next login',
  })
  // An impersonating admin must not change the user's credentials.
  @UseGuards(AuthGuard, ForbidImpersonationGuard)
  @Patch('update')
  @UsePipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  )
  updateUser(@Body() updateProfileDto: UpdateProfileDto, @Req() request) {
    return this.usersService.updateProfile(request.user.sub, updateProfileDto);
  }

  @UseGuards(AuthGuard)
  @Patch('validTerms')
  async validTerms(@Req() request) {
    const user = await this.usersService.findOne(request.user.sub);
    return this.usersService.validTermsForUser(user.mail);
  }

  // this actions should only be possible if you are the super Admin of the platform, for now I disable this routes
  //
  // @UseGuards(AuthGuard)
  // @Get(':id')
  // @UsePipes(new ValidationPipe({ transform: true }))
  // findOne(@Param('id') id: number) {
  //   return this.usersService.findOne(id);
  // }
  // //
  // // @Get('groups/:userId')
  // // @UseGuards(AuthGuard)
  // // findAllGroups(@Param('userId') userId: number) {
  // //   return this.usersService.getUserGroupsByUserId(userId);
  // // }
  // @UseGuards(AuthGuard)
  // @Patch(':id')
  // @UsePipes(new ValidationPipe({ transform: true }))
  // update(@Param() params: UpdateParams, @Body() updateUserDto: UpdateUserDto) {
  //   return this.usersService.update(params.id, updateUserDto);
  // }
  //
  // @UseGuards(AuthGuard)
  // @Delete(':id')
  // @HttpCode(204)
  // @UsePipes(new ValidationPipe({ transform: true }))
  // remove(@Param() params: DeleteParams) {
  //   return this.usersService.remove(params.id);
  // }
}
