import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { CreateUserDto } from './dto/create-user.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { QueryFailedError, Repository, UpdateResult } from 'typeorm';
import { CustomLogger } from '../../utils/Logger/CustomLogger.service';
import { UpdateUserDto } from './dto/update-user.dto';
import * as bcrypt from 'bcrypt';
import { Language } from '../../utils/email/utils';
import { PASSWORD_MINIMUM_LENGTH } from '../../auth/utils';

@Injectable()
export class UsersService {
  private readonly logger = new CustomLogger();

  constructor(
    @InjectRepository(User) private readonly userRepository: Repository<User>,
  ) {}

  async updateUser(userId: number, updateUserDto: UpdateUserDto) {
    try {
      if ('_isAdmin' in updateUserDto || 'admin' in updateUserDto) {
        throw new InternalServerErrorException(
          'Admin field cannot be updated.',
        );
      }
      const { oldPassword, confirmPassword, newPassword, ...newDto } =
        updateUserDto;
      let dto = newDto;
      if (newPassword) {
        const userToUpdate = await this.findOneWithSecrets({ id: userId });
        const isMatch =
          typeof oldPassword === 'string' &&
          Boolean(userToUpdate?.password) &&
          (await bcrypt.compare(oldPassword, userToUpdate.password));
        // The old password is always required; confirmPassword, when sent,
        // must match the new one.
        if (
          !isMatch ||
          (confirmPassword !== undefined && confirmPassword !== newPassword)
        ) {
          throw new UnauthorizedException("Passwords don't match");
        }
        const salt = await bcrypt.genSalt();
        const hashedUpdatedPassword = await bcrypt.hash(newPassword, salt);
        dto = { ...dto, password: hashedUpdatedPassword };
      }
      return await this.userRepository.update(userId, dto);
    } catch (error) {
      this.logger.error(error.message, error.stack);

      if (error instanceof UnauthorizedException) {
        throw error;
      }

      if (error.code === 'ER_DUP_ENTRY') {
        throw new ConflictException(
          'Duplicate entry. The value already exists.',
        );
      }

      throw new InternalServerErrorException(
        'An unexpected error occurred while updating the user.',
      );
    }
  }

  async create(dto: CreateUserDto): Promise<User> {
    try {
      if (dto.password.length < PASSWORD_MINIMUM_LENGTH) {
        throw new BadRequestException(
          `password must be at least ${PASSWORD_MINIMUM_LENGTH} characters`,
        );
      }
      if ('_isAdmin' in dto || 'admin' in dto) {
        throw new InternalServerErrorException('Admin field cannot be set.');
      }
      const saved = await this.userRepository.save(
        Boolean(process.env.SMTP_DOMAIN)
          ? dto
          : { ...dto, isEmailConfirmed: true },
      );
      // save() echoes back what it stored, hash included: drop the secrets
      // so callers can return the result as is.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { password, resetToken, ...safeUser } = saved as Partial<User>;
      return safeUser as User;
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      if (
        error instanceof UnauthorizedException ||
        error instanceof BadRequestException
      ) {
        this.logger.error(error.message, error.stack);
        throw error;
      }
      if (error instanceof QueryFailedError) {
        this.logger.warn(`Conflict during user creation: ${error.message}`);
        throw new ConflictException('A user with this email already exists.');
      }
      this.logger.error(
        `Unexpected error during user creation: ${error.message}`,
        error.stack,
      );
      throw new InternalServerErrorException(
        'An unexpected error occurred while creating the user',
      );
    }
  }

  async findOneByMail(mail: string): Promise<User> {
    try {
      return await this.userRepository.findOneBy({ mail });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new NotFoundException(`User no found ${mail}`);
    }
  }

  /**
   * Same as findOneByMail, plus the password hash and reset token. Only for
   * the code that checks them (login, password reset); never return the
   * result to a client.
   */
  async findOneByMailWithSecrets(mail: string): Promise<User | null> {
    return this.findOneWithSecrets({ mail });
  }

  private findOneWithSecrets(
    where: { id: number } | { mail: string },
  ): Promise<User | null> {
    return this.userRepository
      .createQueryBuilder('user')
      .addSelect(['user.password', 'user.resetToken'])
      .where(where)
      .getOne();
  }

  async findOne(id: number): Promise<User> {
    try {
      return await this.userRepository.findOne({
        where: { id },
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new NotFoundException(`User not found :${id}`);
    }
  }

  async validTermsForUser(mail: string): Promise<UpdateResult> {
    try {
      return this.userRepository.update(
        { mail },
        {
          termsValidatedAt: new Date().toISOString(),
        },
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new InternalServerErrorException(
        'an error occurred while validating terms :',
        error,
      );
    }
  }

  async markEmailAsConfirmed(mail: string) {
    try {
      return this.userRepository.update(
        { mail },
        {
          isEmailConfirmed: true,
        },
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new NotFoundException(`User no found ${mail}`);
    }
  }

  async getByEmail(mail: string) {
    try {
      return await this.userRepository.findOne({ where: { mail: mail } });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new BadGatewayException(
        `Impossible to update user with mail : ${mail}`,
      );
    }
  }

  async deleteUser(userId: number) {
    try {
      return await this.userRepository.delete(userId);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new InternalServerErrorException(
        `An error occurred while deleting user with id : ${userId}: ${error.message}`,
      );
    }
  }

  async findAllUsers(): Promise<User[]> {
    try {
      return await this.userRepository.find();
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new InternalServerErrorException(
        'an error occurred while getting all users',
      );
    }
  }

  async findAdminUser(adminId: number): Promise<User> {
    try {
      return await this.userRepository.findOne({
        where: { id: adminId, _isAdmin: true },
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new InternalServerErrorException(
        `no admin found with id : ${adminId}`,
      );
    }
  }

  async updatePreferredLanguage(userId: number, preferredLanguage: Language) {
    try {
      const updateResult = await this.userRepository.update(userId, {
        preferredLanguage,
      });

      if (updateResult.affected === 0) {
        this.logger.warn(`No user found with ID: ${userId}`);
        throw new NotFoundException(`User with ID ${userId} not found`);
      }

      return updateResult;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new InternalServerErrorException(
        `error while updating language: ${preferredLanguage}`,
        error.message,
      );
    }
  }
}
