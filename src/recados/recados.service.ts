import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Recado } from './entities/recados.entity';
import { CreateRecadoDto } from './dto/create-recado.dto';
import { UpdateRecadoDto } from './dto/update-recado.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PessoasService } from 'src/pessoas/pessoas.service';
import { PaginationDto } from 'src/common/dto/pagination.dto';
import { RecadosUtils } from './recados.utils';
import type { TokenPayloadDto } from 'src/auth/dto/token-payload.dto';

@Injectable()
export class RecadosService {
  constructor(
    @InjectRepository(Recado)
    private readonly recadoRepository: Repository<Recado>,
    private readonly pessoasService: PessoasService,
    private readonly recadosUtils: RecadosUtils // aqui ja injeta a dependencia
  ) {}

  throwNotFoundError() {
    throw new NotFoundException('Recado não encontrado');
  }

  async findAll(paginationDto?: PaginationDto) {
    const { limit = 10, offset = 0 } = paginationDto || {}; // 🔹 Garante que paginationDto nunca seja undefined
    console.log(this.recadosUtils.invertString('Ismael'));
    
    const recados = await this.recadoRepository.find({
      take: limit,
      skip: offset,
      order: { id: 'desc' },
      select: {
        de: { id: true, nome: true },
        para: { id: true, nome: true },
      },
    });
  
    return recados;
  }
  

  async findOne(id: number) {
    // const recado = this.recados.find(item => item.id === id);
    const recado = await this.recadoRepository.findOne({
      where: {
        id,
      },
      relations: ['de', 'para'],
      order: {
        id: 'desc',
      },
      select: {
        de: {
          id: true,
          nome: true,
        },
        para: {
          id: true,
          nome: true,
        },
      },
    });

    if (recado) return recado;

    this.throwNotFoundError();
  }

  async create(createRecadoDto: CreateRecadoDto, tokenPayload: TokenPayloadDto) {
    const { paraId } = createRecadoDto;

  

    // Encontrar a pessoa para quem o recado está sendo enviado
    const para = await this.pessoasService.findOne(paraId);

      // Encontrar a pessoa que está criando o recado, modificado apos o 
      // jwtToken
    const de = await this.pessoasService.findOne(tokenPayload.sub);

    const novoRecado = {
      texto: createRecadoDto.texto,
      de,
      para,
      lido: false,
      data: new Date(),
    };

    const recado = await this.recadoRepository.create(novoRecado);
    await this.recadoRepository.save(recado);

    return {
      ...recado,
      de: {
        id: recado.de.id,
        nome: recado.de.nome
      },
      para: {
        id: recado.para.id,
        nome: recado.para.nome
      },
    };
  }

  async update(id: number, updateRecadoDto: UpdateRecadoDto, tokenPayload: TokenPayloadDto) {
    const recado = await this.findOne(id);

    if (!recado) {
      throw new Error(`Recado com ID ${id} não encontrado.`);
    }

    // Só o remetente (campo "de") pode alterar o recado.
    if (recado.de.id !== tokenPayload.sub) {
      throw new ForbiddenException('Você só pode alterar o recado que você enviou');
    }

    // createdAt é gravado pelo banco na criação. A edição vale só no primeiro minuto.
    const umMinutoEmMs = 60 * 1000;
    const criadoEm = new Date(recado.createdAt ?? recado.data).getTime();
    const tempoDesdeACriacao = Date.now() - criadoEm;

    if (tempoDesdeACriacao > umMinutoEmMs) {
      throw new ForbiddenException(
        'O recado só pode ser editado até 1 minuto depois de criado',
      );
    }

    recado.texto = updateRecadoDto?.texto ?? recado.texto;
    recado.lido = updateRecadoDto?.lido ?? recado.lido;

    await this.recadoRepository.save(recado);
    return recado;
  }

  async remove(id: number, tokenPayload: TokenPayloadDto) {
    const recado = await this.findOne(id);

    if (!recado) return this.throwNotFoundError();

    // A mesma regra de dono do update: o id do token tem de ser o de quem enviou.
    if (recado.de.id !== tokenPayload.sub) {
      throw new ForbiddenException('Você só pode apagar o recado que você enviou');
    }

    return this.recadoRepository.remove(recado);
  }
}