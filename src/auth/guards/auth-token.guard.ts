import { Injectable, CanActivate, ExecutionContext, UnauthorizedException, Inject } from "@nestjs/common";
import { Request } from 'express';
import { JwtService } from "@nestjs/jwt";
import jwtConfig from "../config/jwt.config";
import { ConfigType } from "@nestjs/config";
import { REQUEST_TOKEN_PAYLOAD_KEY } from "../auth.constants";

@Injectable()
export class AuthTokenGuard {
  constructor(
    private readonly jwtService: JwtService,
    @Inject(jwtConfig.KEY)
    private readonly jwtConfiguration: ConfigType<typeof jwtConfig>,
  ){}
  async canActivate(context: ExecutionContext): Promise<boolean>{
    
    
    //throw new Error('Method not implemented')
    const request: Request = context.switchToHttp().getRequest();
    const token = this.extractTokenFromHeader(request);
    
    if(!token){
      throw new UnauthorizedException('Não Logado!');
    }

    try{
      const payload = await this.jwtService.verifyAsync(token, {
        secret: this.jwtConfiguration.secret,
        audience: this.jwtConfiguration.audience,
        issuer: this.jwtConfiguration.issuer,
      });

      if (payload.tokenType === 'refresh') {
        throw new UnauthorizedException('Use o access token nesta rota');
      }

      request[REQUEST_TOKEN_PAYLOAD_KEY] = payload;
      
    }catch(error){
      console.log(error);
      throw new UnauthorizedException(error.message)
    }

    return true;
  
  }
  extractTokenFromHeader(request: Request): string | undefined {
    const authorization = request.headers?.authorization

    if(!authorization || typeof authorization !== 'string'){
      return 
    }
    return authorization.split(' ')[1];
  }
}