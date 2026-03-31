# Visagismo IA MVP

MVP completo em **pt-BR** para automação de visagismo com:

- coleta guiada estilo chatbot
- upload de foto frontal e lateral
- análise automatizada de rosto, cabelo e barba
- recomendações de corte, barba e estilo
- geração de preview visual
- geração de PDF
- envio automático por e-mail quando SMTP estiver configurado
- deploy simples no Render

## Stack

- Node.js 20
- Express
- Multer
- Sharp
- PDFKit
- Nodemailer
- armazenamento em memória com `Map`

## Como rodar localmente

```bash
npm install
npm start
```

Acesse [http://localhost:3000](http://localhost:3000).

## Variáveis de ambiente

Copie `.env.example` para `.env` e ajuste:

```env
PORT=3000
BASE_URL=http://localhost:3000
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
MAIL_FROM="Visagismo IA <no-reply@visagismoia.com>"
```

Se o SMTP não estiver preenchido, o sistema continua funcionando e entrega o PDF por link de download.

## Estrutura do fluxo

1. O usuário preenche o briefing do chatbot.
2. Envia a foto frontal e a foto de perfil.
3. O backend lê metadados das imagens e monta uma análise facial heurística.
4. O sistema gera recomendações personalizadas.
5. Uma imagem de proposta visual é criada automaticamente.
6. Um PDF é montado com análise, recomendações e preview.
7. O PDF é enviado por e-mail quando houver SMTP configurado.

## Endpoints

- `GET /api/health`
- `POST /api/visagismo`
- `GET /api/jobs/:id`

## Deploy no Render

O projeto já inclui `render.yaml`.

Passos:

1. Criar um novo Web Service no Render apontando para este repositório.
2. Confirmar `Node 20`.
3. Definir `BASE_URL` com a URL pública do serviço.
4. Configurar as variáveis SMTP se quiser envio automático por e-mail.

## Limitações intencionais do MVP

- banco em memória, sem persistência entre reinícios
- motor de análise visual baseado em heurísticas e regras de negócio
- preview visual gerado localmente, pronto para futura integração com um gerador de imagem por IA externa

## Próximos passos sugeridos

- integrar OpenAI ou outro provedor para análise multimodal real
- gerar simulações antes/depois mais fotorealistas
- persistir projetos em PostgreSQL
- adicionar autenticação e histórico por cliente
