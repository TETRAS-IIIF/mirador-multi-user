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
import { JwtService } from '@nestjs/jwt';

@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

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
  async updateUser(
    @Body() updateProfileDto: UpdateProfileDto,
    @Req() request,
  ) {
    const result = await this.usersService.updateProfile(
      request.user.sub,
      updateProfileDto,
    );
    // A password or email change revokes every token of the user: give this
    // session a new one so that only the other sessions are logged out.
    const user = await this.usersService.findOne(request.user.sub);
    if (user && user.tokenVersion !== (request.user.tv ?? 0)) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { iat, exp, ...claims } = request.user;
      if (typeof claims.email === 'string') claims.email = user.mail;
      const access_token = await this.jwtService.signAsync({
        ...claims,
        tv: user.tokenVersion,
      });
      return { ...result, access_token };
    }
    return result;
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
