import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { extname, join } from 'path';
import { CreatePessoaDto } from './dto/create-pessoa.dto';
import { UpdatePessoaDto } from './dto/update-pessoa.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Pessoa } from './entities/pessoa.entity';
import { Repository } from 'typeorm';
import { HashingService } from 'src/auth/hashing/hash.service';
import type { TokenPayloadDto } from 'src/auth/dto/token-payload.dto';

@Injectable()
export class PessoasService {
  constructor(
    @InjectRepository(Pessoa)
    private readonly pessoaRepository: Repository<Pessoa>,
    private readonly hashingService: HashingService,
  ) { }

  async create(createPessoaDto: CreatePessoaDto) {
    try {
      const passwordHash = await this.hashingService.hash(createPessoaDto.password)
      const dadosPessoa = {
        nome: createPessoaDto.nome,
        //passwordHash: createPessoaDto.password,
        passwordHash,
        email: createPessoaDto.email,
      };

      const novaPessoa = this.pessoaRepository.create(dadosPessoa);
      await this.pessoaRepository.save(novaPessoa);
      return novaPessoa;
    } catch (error) {
      if (error.code === '23505') {
        throw new ConflictException('E-mail já está cadastrado.');
      }

      throw error;
    }
  }

  async findAll() {
    const pessoas = await this.pessoaRepository.find({
      order: {
        id: 'desc',
      },
    });

    return pessoas;
  }

  async findOne(id: number) {
    const pessoa = await this.pessoaRepository.findOneBy({
      id,
    });

    if (!pessoa) {
      throw new NotFoundException('Pessoa não encontrada');
    }

    return pessoa;
  }

  async update(
    id: number,
    updatePessoaDto: UpdatePessoaDto,
    tokenPayload: TokenPayloadDto,
  ) {
    if (id !== tokenPayload.sub) {
      throw new ForbiddenException('Você só pode alterar o próprio usuário');
    }

    const dadosPessoa: Partial<Pessoa> = {};

    if (updatePessoaDto?.nome) {
      dadosPessoa.nome = updatePessoaDto.nome;
    }

    if (updatePessoaDto?.password) {
      dadosPessoa.passwordHash = await this.hashingService.hash(
        updatePessoaDto.password,
      );
    }

    const pessoa = await this.pessoaRepository.preload({
      id,
      ...dadosPessoa,
    });

    if (!pessoa) {
      throw new NotFoundException('Pessoa não encontrada');
    }


    if (pessoa.id !== tokenPayload.sub) {
      throw new ForbiddenException('Você não é essa pessoa')
    }

    return this.pessoaRepository.save(pessoa);
  }

  async remove(id: number, tokenPayload: TokenPayloadDto) {
    if (id !== tokenPayload.sub) {
      throw new ForbiddenException('Você só pode apagar o próprio usuário');
    }
    const pessoa = await this.findOne(id);
    
    if (pessoa.id !== tokenPayload.sub) {
      throw new ForbiddenException('Você não é essa pessoa')
    }



    return this.pessoaRepository.remove(pessoa);
  }

  async uploadPictures(
    files: Express.Multer.File[],
    tokenPayload: TokenPayloadDto,
  ) {
    const extensoesPermitidas = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
    const arquivosValidos = files.map((file) => {
      const fileExtension = extname(file.originalname).toLowerCase();

      if (!file.buffer?.length || !extensoesPermitidas.includes(fileExtension)) {
        throw new BadRequestException(
          'Envie imagens jpeg, png, webp ou gif com conteúdo',
        );
      }

      return { file, fileExtension };
    });

    const pasta = join(process.cwd(), 'uploads', 'pictures');
    await mkdir(pasta, { recursive: true });

    const nomesArquivos: string[] = [];
    for (const { file, fileExtension } of arquivosValidos) {
      const nomeArquivo = `${randomUUID()}${fileExtension}`;
      await writeFile(join(pasta, nomeArquivo), file.buffer);
      nomesArquivos.push(`pictures/${nomeArquivo}`);
    }

    const pessoa = await this.findOne(tokenPayload.sub);
    for (const foto of pessoa.pictures ?? []) {
      await unlink(join(process.cwd(), 'uploads', foto)).catch(() => undefined);
    }

    pessoa.pictures = nomesArquivos;
    await this.pessoaRepository.save(pessoa);

    return {
      id: pessoa.id,
      pictures: nomesArquivos.map((nome) => `/uploads/${nome}`),
    };
  }
}