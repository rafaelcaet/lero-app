# Lero

Escritório 2D top-down (Next.js + Phaser 3) com cadeiras, chat de mesa e
chamada de voz/vídeo (WebRTC) entre quem senta na mesma mesa.

## Rodar localmente

```bash
pnpm install
pnpm dev                 # http://localhost:3000
pnpm build && pnpm start # produção
```

Um único processo (`server/main.mts`) serve o site **e** o WebSocket do jogo (`/ws`)
na mesma porta.

## Banco de dados (MongoDB)

O servidor do jogo guarda no MongoDB tudo que precisa sobreviver a reinícios.
Configure a conexão num `.env.local` (veja `.env.example`) ou em variáveis de ambiente:

```bash
cp .env.example .env.local   # preencha MONGODB_URI (e MONGODB_DB, padrão "lero")
pnpm db:setup                # cria collections, validadores e índices (o servidor também faz ao subir)
pnpm db:import-wallets       # opcional: importa as carteiras do antigo .data/wallets.json
```

Sem `MONGODB_URI` o jogo funciona, mas os dados ficam só em memória.

| Collection | O que guarda |
|---|---|
| `users` | Contas de login: e-mail, nome, hash da senha (scrypt) e a chave do jogador |
| `players` | Perfil de cada jogador: nome, aparência, última posição, tempo total online |
| `wallets` | Lerocoins, aluguéis ativos e veículo em uso |
| `purchases` | Histórico de compras na loja (aluguel novo ou renovação, preço, saldo depois) |
| `chat_messages` | Chat de cada mesa — as últimas 50 mensagens aparecem para quem senta |
| `direct_messages` | Mensagens diretas (DMs) entre jogadores |
| `sessions` | Cada entrada no escritório: quando conectou, quando saiu, duração |
| `admin_actions` | Histórico do painel de admin e fila de ações para o servidor do jogo |
| `settings` | Ajustes do admin (ex.: ganho de Lerocoins por tempo) |

Todas usam como identificador do jogador a chave da conta (`users.playerKey`). Ela fica
só no servidor e no banco, nunca vai para o navegador nem para outros jogadores.

## Login

Para entrar no escritório é preciso ter conta (`/cadastro`) e fazer login (`/login`).

- O site guarda a sessão num cookie httpOnly assinado (30 dias).
- Ao abrir o escritório, a página entrega ao navegador um **ingresso** assinado (1 dia)
  que vai no `join` do WebSocket. O servidor do jogo confere a assinatura com o mesmo
  `AUTH_SECRET` e usa o nome e a carteira da conta. Ingresso inválido/vencido fecha a
  conexão (código 4001) e a tela pede para entrar de novo.
- Quem já jogava antes do login: ao criar a conta no mesmo navegador, a conta herda a
  carteira antiga (`lero:wallet-key`), com as Lerocoins e compras.

## Admin

Contas com papel **admin** veem o botão **Admin** ao lado da Loja, no jogo, que leva a
`/admin` (para as outras contas a página não existe: 404). Lá dá para:

- **Adicionar ou remover Lerocoins** de qualquer conta;
- **Ajustar o ganho por tempo online** (quantas moedas a cada quantos segundos);
- **Controlar contas**: tornar/remover admin, bloquear/desbloquear o acesso, encerrar
  sessões (força novo login), redefinir senha, renomear e excluir (apaga carteira e itens);
- Ver o **histórico** de tudo que os admins fizeram.

A conta **`leroapp@admin.com`** é criada automaticamente no primeiro acesso às contas,
com a senha inicial configurada no hash do servidor. Ela é sempre administradora e não
pode ser rebaixada, bloqueada ou excluída. A senha pode ser alterada pelo painel e não
é redefinida ao reiniciar. Sem MongoDB, a conta é recriada com a senha inicial ao reiniciar.
Também é possível definir **`ADMIN_EMAILS`** (e-mails separados por vírgula, no site):
essas contas são sempre admin. Depois, um admin pode promover outras pela página.

Mudanças em carteiras e desconexões passam pelo servidor do jogo, que guarda as carteiras
em memória: o site grava a ação em `admin_actions` e o servidor do jogo a aplica em até
~2 s (por isso o site e o servidor do jogo precisam usar o mesmo banco). Sem MongoDB, isso
só funciona com os dois no mesmo processo (`pnpm dev` / `pnpm start`).

Em produção, defina **`AUTH_SECRET`** (32+ caracteres, ex.: `openssl rand -base64 32`)
**com o mesmo valor** no site e no servidor do jogo. Sem ela, os dois se recusam a subir/
assinar. Em desenvolvimento há um segredo padrão.

## Deixar outras pessoas entrarem

Câmera e microfone só funcionam em **HTTPS** (ou `localhost`). Acessar pelo IP da
rede (`http://192.168...`) funciona para andar e conversar por texto, mas o
navegador bloqueia câmera/microfone.

### Opção 1 — Link temporário (túnel, a partir do seu computador)

```bash
pnpm build && pnpm start   # terminal 1
pnpm share                 # terminal 2 → imprime https://xxxx.trycloudflare.com
```

Envie o link `https://...trycloudflare.com`. Funciona enquanto os dois comandos
estiverem rodando. Requer o [`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).

> Também funciona com `pnpm dev` (o domínio `*.trycloudflare.com` já é liberado).
> Para outro túnel (ex.: ngrok), libere o domínio: `ALLOWED_DEV_ORIGINS="*.ngrok-free.app" pnpm dev`.
> Sem isso, o Next bloqueia os scripts (403) e a página abre sem funcionar.

### Opção 2 — Hospedagem permanente (Docker)

Qualquer serviço que rode containers e suporte WebSocket (Railway, Render, Fly.io,
uma VPS…). **A Vercel não serve**: ela não mantém servidores WebSocket.

```bash
docker build -t gather-clone .
docker run -p 3000:3000 gather-clone
```

Coloque HTTPS na frente (a maioria dos serviços já faz isso automaticamente).

### Opção 3 — Site na Vercel + servidor do jogo separado

A Vercel não mantém WebSocket, então o servidor do jogo roda em outro serviço
(Railway, Render, Fly.io…) e o site na Vercel se conecta a ele.

**Servidor do jogo** (no Render: novo *Web Service* apontando para este repositório):

| Campo | Valor |
|---|---|
| Build Command | `pnpm install` |
| Start Command | `pnpm start:realtime` |
| Health Check Path | `/health` |
| Variável `ALLOWED_ORIGINS` | `https://SEU-APP.vercel.app` |
| Variável `ICE_SERVERS` | (opcional) servidores TURN |
| Variável `MONGODB_URI` | string de conexão do MongoDB (veja "Banco de dados") |
| Variável `AUTH_SECRET` | segredo do login (o mesmo da Vercel) |

**Vercel** → *Settings → Environment Variables*:

| Nome | Valor |
|---|---|
| `NEXT_PUBLIC_WS_URL` | `wss://SEU-SERVIDOR.onrender.com/ws` |
| `AUTH_SECRET` | segredo do login (o mesmo do servidor do jogo) |
| `MONGODB_URI` / `MONGODB_DB` | o mesmo banco do servidor do jogo (contas ficam em `users`) |
| `ADMIN_EMAILS` | e-mails das contas que são sempre admin (opcional) |

Depois faça **Redeploy** na Vercel: variáveis `NEXT_PUBLIC_*` entram no build.
As configurações de *Build and Deployment* podem ficar no padrão.

### TURN (recomendado para uso pela internet)

Sem TURN, a chamada se conecta direto entre os navegadores (STUN). Isso funciona na
maioria das redes, mas falha em algumas corporativas ou móveis. Configure um servidor
TURN (ex.: coturn próprio ou um serviço gerenciado) via variável de ambiente:

```bash
ICE_SERVERS='[{"urls":"stun:stun.l.google.com:19302"},{"urls":"turn:turn.exemplo.com:3478","username":"usuario","credential":"senha"}]' pnpm start
```

### Variáveis de ambiente

| Variável | Padrão | Uso |
|---|---|---|
| `PORT` | `3000` | Porta HTTP/WebSocket |
| `HOST` | `0.0.0.0` | Interface de rede |
| `ICE_SERVERS` | STUN do Google | Servidores STUN/TURN (JSON) enviados aos clientes |
| `ALLOWED_ORIGINS` | qualquer | Origens aceitas no WebSocket, separadas por vírgula |
| `AUTH_SECRET` | — (obrigatória em produção) | Assina sessão e ingresso do jogo; igual no site e no servidor do jogo |
| `ADMIN_EMAILS` | — | E-mails (separados por vírgula) das contas que são sempre admin (lido pelo site) |
| `WALLETS_FILE` | `.data/wallets.json` | Onde o servidor salva as Lerocoins (vazio = só memória) |
| `ALLOWED_DEV_ORIGINS` | — | Domínios externos liberados no `pnpm dev` |
| `NEXT_PUBLIC_WS_URL` | mesma origem `/ws` | WebSocket em outro endereço, ex.: site na Vercel (build) |
| `YOUTUBE_API_KEY` | — | Chave da YouTube Data API v3 para a busca da jukebox (sem ela, lê a página de busca do YouTube) |

## Lerocoins e loja

- Cada jogador ganha **1 Lerocoin a cada 10 s online** por padrão — o admin pode mudar em
  `/admin` (contado no servidor; várias abas da mesma carteira não somam em dobro).
- Na **Loja** (canto superior esquerdo do jogo) dá para alugar por 1 hora: **bicicleta**
  (60, 1,6× mais rápido), **carro** (150, 2× mais rápido) e **mascote** (100: Pikachu,
  Squirtle, Charmander ou Bulbasaur, sorteado, que segue o dono). Alugar de novo soma
  mais 1 hora (até 24 h). Veículos podem ser usados/guardados enquanto estiverem alugados.
- A carteira pertence à conta: entrando com o mesmo login em qualquer navegador, as
  Lerocoins vêm junto.
- O servidor salva as carteiras em `WALLETS_FILE` a cada 30 s e ao desligar. No Fly.io o
  disco da máquina é apagado a cada deploy: para manter as moedas, monte um volume e aponte
  `WALLETS_FILE` para ele (ex.: `/data/wallets.json`).

## Jukebox

Na sala à direita do lounge há uma **jukebox** com uma **pista de dança** (6 × 6) logo abaixo.

- Na frente da jukebox, **E** abre a janela de músicas: busca no YouTube (ou cole um link).
- A primeira música custa **550 Lerocoins** e dá a jukebox ao jogador por **1 hora**. O dono
  toca outras músicas ou monta uma fila e, na barra de controle, controla o tempo, pausa, pula
  e ajusta o volume. Ninguém mais usa a jukebox até o dono **encerrar a sessão** (ou ela vencer).
  Se o dono sair do escritório, a música continua e ele recupera o controle ao voltar.
- Na pista, **E** começa a dançar: só quem dança ouve a música, e o personagem só anda dentro
  da pista até parar (**E** de novo ou "Parar de dançar" na barra).
- A busca roda no servidor do jogo. Com `YOUTUBE_API_KEY` usa a API oficial (cota diária do
  Google); sem ela, lê a página de resultados do YouTube, o que pode quebrar se o YouTube mudar.
  O som toca no navegador pelo player oficial do YouTube; vídeos que não permitem incorporação
  são pulados.
- O pagamento entra em `purchases` com `item: "jukebox"`. A sessão em si fica só na memória:
  se o servidor reiniciar, a jukebox volta desligada.

## Limites conhecidos

- O estado (jogadores, cadeiras) fica na memória de **um** processo: rode uma única instância.
- A chamada é em malha (cada pessoa conecta com todas da mesa): ideal até ~4–5 pessoas por mesa.
# lero-app
