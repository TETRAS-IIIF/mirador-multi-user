import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  HttpException,
} from '@nestjs/common';
import { CreateMediaDto } from './dto/create-media.dto';
import { UpdateMediaDto } from './dto/update-media.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Media } from './entities/media.entity';
import { LessThan, Repository } from 'typeorm';
import { CustomLogger } from '../../utils/Logger/CustomLogger.service';

@Injectable()
export class MediaService {
  private readonly logger = new CustomLogger();

  constructor(
    @InjectRepository(Media)
    private readonly mediaRepository: Repository<Media>,
  ) {}

  async create(createMediaDto: CreateMediaDto) {
    try {
      const media = this.mediaRepository.create({
        ...createMediaDto,
        metadata: { creator: createMediaDto.user_group.title },
      });
      return await this.mediaRepository.save(media);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while creating the media',
        error,
      );
    }
  }

  async findAll() {
    try {
      return await this.mediaRepository.find();
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while finding all medias',
        error,
      );
    }
  }

  /** A media; one in the trash only with `withDeleted`. */
  async findOne(id: number, { withDeleted = false } = {}) {
    try {
      return await this.mediaRepository.findOne({
        where: { id },
        withDeleted,
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while finding the media',
        error,
      );
    }
  }

  async update(id: number, updateMediaDto: UpdateMediaDto) {
    try {
      const media = await this.mediaRepository.findOne({ where: { id } });

      if (!media) {
        throw new NotFoundException(`Media with ID ${id} not found`);
      }

      Object.assign(media, updateMediaDto);

      await this.mediaRepository.save(media);

      return this.findOne(id);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while updating the media',
        error,
      );
    }
  }

  async remove(id: number) {
    try {
      const done = await this.mediaRepository.delete(id);
      if (done.affected != 1) throw new NotFoundException(id);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while removing the media',
        error,
      );
    }
  }

  /** Moves a media to the trash: hidden everywhere, file kept. */
  async softRemove(id: number) {
    const done = await this.mediaRepository.softDelete(id);
    if (done.affected != 1) throw new NotFoundException(id);
  }

  /** Takes a media out of the trash. */
  async restore(id: number) {
    const done = await this.mediaRepository.restore(id);
    if (done.affected != 1) throw new NotFoundException(id);
  }

  /** Media put in the trash before `cutoff`. */
  async findTrashedBefore(cutoff: Date) {
    return this.mediaRepository.find({
      where: { deletedAt: LessThan(cutoff) },
      withDeleted: true,
    });
  }

  async findMediasByPartialStringAndUserGroup(
    partialString: string,
    userGroupId: number,
  ) {
    try {
      const partialStringLength = partialString.length;
      return await this.mediaRepository
        .createQueryBuilder('media')
        .innerJoin('media.linkMediaGroup', 'linkMediaGroup')
        .innerJoin('linkMediaGroup.user_group', 'userGroup')
        .where('userGroup.id = :id', { id: userGroupId })
        .andWhere('LEFT(media.title, :length) = :partialString', {
          length: partialStringLength,
          partialString,
        })
        .distinct(true)
        .limit(3)
        .getMany();
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred: ${error.message}`,
      );
    }
  }

  async findOwnedMedia(userId) {
    try {
      // Media in the trash too: they go with their owner.
      return await this.mediaRepository.find({
        where: { idCreator: userId },
        withDeleted: true,
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(`an error occurred`, error);
    }
  }
}
