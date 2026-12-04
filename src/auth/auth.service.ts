import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { LoginDto } from './hashing/dto/login.dto';
import { Repository } from 'typeorm';
import { Pessoa } from 'src/pessoas/entities/pessoa.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { HashingService } from './hashing/hash.service';
import jwtConfig from './config/jwt.config';
import { ConfigType } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(Pessoa)
    private readonly pessoaRepository: Repository<Pessoa>,
    private readonly hashingService: HashingService,
    
    @Inject(jwtConfig.KEY)
    private readonly jwtConfiguration: ConfigType<typeof jwtConfig>,
    private readonly jwtService: JwtService,
  ) {}

  async login(loginDto: LoginDto) {
    const pessoa = await this.pessoaRepository.findOneBy({
      email: loginDto.email,
    });

    if (!pessoa) {
      throw new UnauthorizedException('Pessoa não existe');
    }

    const passwordIsValid = await this.hashingService.compare(
      loginDto.password,
      pessoa.passwordHash,
    );

    if (!passwordIsValid) {
      throw new UnauthorizedException('Senha inválida');
    }
    return this.gerarTokens(pessoa);
  }

  async refresh(refreshToken: string) {
    let payload: { sub: number; email: string; tokenType?: string };

    try {
      payload = await this.jwtService.verifyAsync(refreshToken, this.opcoesDoToken());
    } catch {
      throw new UnauthorizedException('Refresh token inválido');
    }

    if (payload.tokenType !== 'refresh') {
      throw new UnauthorizedException('Envie o refresh token, não o access token');
    }

    const pessoa = await this.pessoaRepository.findOneBy({
      id: payload.sub,
    });

    if (!pessoa) {
      throw new UnauthorizedException('Pessoa não existe');
    }

    return this.gerarTokens(pessoa);
  }

  private async gerarTokens(pessoa: Pessoa) {
    const payload = {
      sub: pessoa.id,
      email: pessoa.email,
    };
    const base = this.opcoesDoToken();

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        { ...payload, tokenType: 'access' },
        { ...base, expiresIn: this.jwtConfiguration.jwtTtl },
      ),
      this.jwtService.signAsync(
        { ...payload, tokenType: 'refresh' },
        { ...base, expiresIn: this.jwtConfiguration.jwtRefreshTtl },
      ),
    ]);

    return { accessToken, refreshToken };
  }

  private opcoesDoToken() {
    return {
      audience: this.jwtConfiguration.audience,
      issuer: this.jwtConfiguration.issuer,
      secret: this.jwtConfiguration.secret,
    };
  }
}