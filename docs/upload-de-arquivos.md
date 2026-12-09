# Upload de arquivos no NestJS

O upload de fotos da pessoa ficou em `POST /pessoas/upload-pictures`. A API exige o access token, recebe até 10 imagens no campo `files`, grava cada buffer em `uploads/pictures` e salva os caminhos na coluna `pictures` da pessoa logada.

## O que a requisição carrega

JSON não serve para arquivo. O corpo precisa ser `multipart/form-data`: o Postman ou o curl montam esse formato, e o Multer, usado pelo Nest, separa cada parte em um objeto `Express.Multer.File`. Sem `diskStorage`, o conteúdo fica em `file.buffer` na memória. É esse buffer que o service grava no disco.

## Como a rota foi montada

A rota está no `PessoasController` e passa por quatro camadas antes de chegar no service.

1. **`AuthTokenGuard`**. Sem o header `Authorization: Bearer <access token>`, a resposta é 401 com a mensagem `Não Logado!`. O token de refresh não serve aqui.

2. **`FilesInterceptor('files', 10)`**. O nome `files` é o nome do campo do formulário. O segundo argumento limita a 10 arquivos. Cada um vira um item do array recebido por `@UploadedFiles()`.

3. **`ParseFilePipe`**. Roda em cada arquivo antes do service. `fileIsRequired: true` rejeita a chamada sem arquivo. `MaxFileSizeValidator` limita cada imagem a 2 MB. `FileTypeValidator` aceita só `image/jpeg`, `image/png`, `image/webp` e `image/gif`. Tipo errado responde 400 e nada é gravado.

4. **O controller só encaminha**. `mimeType` e `fileExtension` saíram daqui. O método chama `this.pessoasService.uploadPictures(files, tokenPayload)`. O `tokenPayload.sub` é o id da pessoa logada.

```ts
@UseGuards(AuthTokenGuard)
@UseInterceptors(FilesInterceptor('files', 10))
@Post('upload-pictures')
uploadPictures(
  @UploadedFiles(
    new ParseFilePipe({
      fileIsRequired: true,
      validators: [
        new MaxFileSizeValidator({
          maxSize: 2 * 1024 * 1024,
          message: 'Cada imagem pode ter no máximo 2 MB',
        }),
        new FileTypeValidator({
          fileType: /^image\/(jpeg|png|webp|gif)$/,
        }),
      ],
    }),
  )
  files: Express.Multer.File[],
  @TokenPayloadParam() tokenPayload: TokenPayloadDto,
) {
  return this.pessoasService.uploadPictures(files, tokenPayload);
}
```

## O que o service faz

`uploadPictures` em `src/pessoas/pessoas.service.ts` faz o resto, nesta ordem:

1. Lê a extensão do nome original com `extname` e exige `.jpg`, `.jpeg`, `.png`, `.webp` ou `.gif`, além de um buffer com conteúdo. Essa checagem existe porque o pipe olha o tipo declarado pelo cliente. A extensão é uma segunda conferência.
2. Cria a pasta `uploads/pictures` se ela ainda não existir.
3. Para cada arquivo, gera um nome com `randomUUID()` mais a extensão e grava `file.buffer` com `writeFile`.
4. Busca a pessoa pelo id do token.
5. Apaga do disco as fotos que essa pessoa já tinha.
6. Grava a lista nova em `pessoa.pictures` e salva. A coluna é JSON e guarda caminhos relativos, por exemplo `pictures/uuid.png`.

A resposta é o id e os caminhos públicos:

```json
{
  "id": 7,
  "pictures": [
    "/uploads/pictures/uuid-1.png",
    "/uploads/pictures/uuid-2.png"
  ]
}
```

Um novo envio substitui a lista anterior. As fotos antigas saem do disco.

## Como a imagem fica acessível

O `ServeStaticModule` no `AppModule` publica a pasta `uploads` do projeto no prefixo `/uploads`. O arquivo `uploads/pictures/uuid.png` abre em `http://localhost:3000/uploads/pictures/uuid.png`. As rotas da API não mudam. Só esse prefixo serve arquivo.

```ts
ServeStaticModule.forRoot({
  rootPath: join(process.cwd(), 'uploads'),
  serveRoot: '/uploads',
}),
```

O pacote usado é `@nestjs/serve-static` versão 5, porque a versão 12 pede Nest 12 e o projeto está no Nest 11. Com `DATABASE_SYNCHRONIZE=true`, o TypeORM cria a coluna `pictures` sozinho ao subir a API.

A coluna fica na entidade `Pessoa`:

```ts
@Column({ type: 'json', nullable: true })
pictures?: string[];
```

## Testar no Postman

A coleção está em `postman/crud_nest.postman_collection.json`. Se ela já estava importada, importe de novo para aparecer **Upload pictures**.

1. Confira a variável `base_url`: `http://localhost:3000`.
2. Rode **Auth / Login**. O script da request grava `{{token}}`. O usuário de teste da coleção é `marina.costa@example.com`, senha `senha123`.
3. Abra **Pessoas / Upload pictures**. O método é **POST** e a URL é `{{base_url}}/pessoas/upload-pictures`.
4. Em **Authorization**, o tipo é **Bearer Token** e o valor é `{{token}}`.
5. Em **Body**, marque **form-data**. Cada linha tem a chave `files`, o tipo **File** e uma imagem. Para mandar duas, use duas linhas com a mesma chave.
6. Envie. O esperado é 201 com o JSON de `pictures`.
7. Copie um caminho da resposta e abra `http://localhost:3000` mais esse caminho no navegador. A imagem deve aparecer.

Sem o Login, ou com o método GET, a resposta continua 401.

## Testar no curl

No terminal, com a API no ar:

```bash
TOKEN=$(curl -s -X POST http://localhost:3000/auth \
  -H 'Content-Type: application/json' \
  -d '{"email":"marina.costa@example.com","password":"senha123"}' \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["accessToken"])')

curl -X POST http://localhost:3000/pessoas/upload-pictures \
  -H "Authorization: Bearer $TOKEN" \
  -F "files=@/caminho/foto1.png;type=image/png" \
  -F "files=@/caminho/foto2.jpg;type=image/jpeg"
```

Cada `-F` com a chave `files` é um arquivo. O `type` precisa ser o MIME real da imagem. Para ver a foto salva:

```bash
curl -I http://localhost:3000/uploads/pictures/nome-que-veio-na-resposta.png
```

O status esperado é 200 e o `Content-Type` é o da imagem.
