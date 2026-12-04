# MeCusta Pro

[![CI](https://github.com/lukasuvinha/MeCusta-Pro/actions/workflows/ci.yml/badge.svg)](https://github.com/lukasuvinha/MeCusta-Pro/actions/workflows/ci.yml)

Precificação, vendas e metas para confeitarias. O MeCusta Pro substitui a planilha de custos de quem vende doces:
cadastro de ingredientes e receitas, custo real de cada produto, preço sugerido, combos, registro de vendas e
acompanhamento da meta do mês. É a versão completa da calculadora grátis MeCusta.

> **Estado:** em desenvolvimento. O banco está pronto e testado: cálculos iguais aos da planilha, isolamento entre
> confeitarias por RLS e entrada de dados endurecida. O app (telas e login) vem nas próximas fases.

## Stack

- **Banco e autenticação:** Supabase (Postgres + Auth), com regras de negócio no próprio banco (constraints, triggers,
  views com `security_invoker`) e isolamento entre confeitarias por RLS.
- **App:** Astro SSR com ilhas Svelte, `supabase-js` + `@supabase/ssr`, publicado na Cloudflare.
- **Testes:** pgTAP (banco), Vitest (front) e Playwright (fluxos de ponta a ponta).
- **Ambientes:** desenvolvimento com Supabase CLI em Docker; produção no Supabase Cloud + Cloudflare Workers.
  A stack é a mesma; só mudam as variáveis de ambiente.

## Como rodar localmente

Requisitos: Node 24 (ver `.nvmrc`) e Docker.

```bash
npm install
npx supabase start        # sobe Postgres, API e Studio em Docker
npx supabase db reset     # recria o banco com as migrations e o seed (dados fictícios)
npm test                  # testes do banco (pgTAP) + testes da API e de unidade (Vitest)
```

Outros comandos: `npm run test:cobertura` (Vitest com cobertura) e `npm run licencas` (licenças das dependências).
Os testes de integração falam com o Supabase local de verdade e leem as chaves do `supabase status`: nada de
chave em arquivo.

As portas do Supabase local ficam fechadas para a rede (ver `infra/dev/servidor/README.md`); de outro computador,
o acesso é por túnel SSH.

## Como este projeto é desenvolvido

Este projeto também é um estudo: de banco de dados, de segurança e de como trabalhar com IA de forma disciplinada.
O processo é tão parte da vitrine quanto o código.

### Claude Desktop planeja, Claude Code executa

- **Claude Desktop** faz o planejamento e a revisão: discute o escopo, decide o que entra em cada fase, lê os
  relatórios e escreve o pedido da próxima etapa.
- **Claude Code** executa no repositório: escreve migrations, testes e documentação, roda a suíte e relata.
- Cada etapa termina com um **relatório numerado** em `Claude-Outputs/` (`001-…`, `002-…`): o que foi feito, o que
  ficou pendente, riscos e os comandos para conferir sozinho. É por esses relatórios que o planejamento continua.
- Decisões importantes ficam em `Claude-Outputs/DECISOES.md`, com o motivo e a data.

> `Claude-Outputs/` fica público e versionado de propósito, e de forma permanente: é o registro real de como o projeto
> foi planejado, executado e auditado com IA, e é por ele que o contexto inteiro do projeto passa de uma estação de
> trabalho para outra (basta clonar).
> Dados de rede, localização e nomes reais aparecem como marcadores (`<IP_LAN_SERVIDOR>`, `<USUARIO>`…).

### GSD: o motor das fases

O [GSD Core](https://github.com/open-gsd/gsd-core) (`@opengsd/gsd-core`, "Git. Ship. Done.") é um conjunto de
comandos, agentes e hooks para o Claude Code que conduz cada fase pelo mesmo ciclo:
**discutir → planejar → executar → verificar**, com documentos de estado que uma ferramenta consegue conferir.

- **Versão em uso:** 1.24.0, adotada em 2026-12-02 (`Claude-Outputs/006-gsd-instalacao-e-uso.md`) e instalada só neste
  projeto (não no usuário):
  ```bash
  npx -y @opengsd/gsd-core@1.24.0 --claude --local
  ```
  A versão é fixa para a instalação ser reproduzível; a integridade do pacote foi conferida antes de instalar.
- **Por que `.claude/` não é versionada:** a instalação tem cerca de 880 arquivos de terceiros (~18 MB), caminhos
  absolutos da máquina e o arquivo pessoal de configuração dos hooks. Tudo isso se recria com o comando acima, então
  versionar só aumentaria o repositório e misturaria código de terceiros com o do projeto.
- **`.planning/` é versionada** e mostra o método fase a fase: `PROJECT.md` (o que é e por quê), `REQUIREMENTS.md`
  (requisitos com ID), `ROADMAP.md` (fases e critérios de sucesso), `STATE.md` (onde estamos) e `phases/NN-nome/`
  (contexto, planos, resumos e verificação de cada fase).
- O GSD está configurado **sem commits, tags ou branches automáticos**: commit só acontece quando o dono do projeto pede.

### `CLAUDE.md`: a fonte das regras

O `CLAUDE.md` da raiz guarda as regras do projeto: idioma, segurança, testes, quem pode o quê, casos de abuso
conhecidos, convenções de banco e de interface. **Ele prevalece sobre qualquer instrução do GSD.** Se um workflow do
GSD sugerir algo que contraria o `CLAUDE.md` (fazer commit, publicar, mexer em produção), vale o `CLAUDE.md`.

### Segurança desde o início

- **Defesa em profundidade:** a validação existe no front (conforto), no servidor (regra) e no banco (garantia).
  O banco não confia no que vem do cliente: o dono de cada registro vem da sessão autenticada, e preço, custo e lucro
  de uma venda são gravados por trigger, nunca pelo navegador.
- **Isolamento entre confeitarias:** RLS em toda tabela, na mesma migration que a cria, e chaves estrangeiras
  compostas `(confeitaria_id, id)`, para que uma receita de uma confeitaria nunca aponte para o ingrediente de outra.
- **Casos de abuso viram testes:** IDOR, troca de `confeitaria_id`, valores absurdos, divisão por zero, venda
  duplicada, XSS, injeção de fórmula em CSV, sessão após logout.
- **Segredos fora do código:** `.env` fica fora do git, um hook bloqueia a leitura de arquivos `.env` pela IA e um
  hook de pre-commit com [gitleaks](https://github.com/gitleaks/gitleaks) barra segredo antes do commit
  (`infra/git-hooks/`).

### TDD com pgTAP

As regras de negócio moram no banco, então os testes também: cada constraint, trigger, view e policy tem teste em
pgTAP (`supabase/tests/database/`). Os números de referência vêm da planilha original. Se um número não bater, quem
está errada é a fórmula, não o teste. Um teste que falha por um bug real leva à correção do código, nunca a um
teste mais frouxo.

Os testes de ataque (uma dona tentando ler ou alterar os dados de outra confeitaria, valores absurdos, nomes com
caracteres invisíveis) são **validados por mutação**: o furo é aberto de propósito no banco local, o teste precisa
ficar vermelho, e o banco é recriado. Teste que não fica vermelho com o furo aberto não prova nada. Além do pgTAP,
testes de integração em Vitest falam com a API real do Supabase local, com usuárias de teste de verdade.

### Auditoria "aja como atacante"

Ao fim de cada fase, uma auditoria de segurança assume o papel de quem quer quebrar o que foi feito: controle de
acesso, injeção, validação de entrada, race conditions, abuso de regra de negócio, segredos expostos e dependências
(OWASP Top 10). Cada achado sai com severidade, forma de reproduzir e correção sugerida. Só é corrigido depois de
validado, e sempre começando por um teste que reproduz o ataque.

## Contribuindo

**Issues são bem-vindas:** bugs, sugestões, dúvidas. Falha de segurança vai pelo relato privado da aba *Security*,
nunca em issue pública.

**Pull requests externos ainda não são mesclados.** O projeto usa licença dupla (AGPL-3.0 + licença comercial), e para
isso o autor precisa de uma licença ampla sobre cada contribuição, dada por um CLA (acordo de licença de contribuidor)
que ainda está sendo redigido. Enquanto ele não existir, só colaboradores conseguem abrir PR (opção *Collaborators only*
do GitHub); quem quiser propor uma mudança abre uma issue. Detalhes e o porquê em [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Licença

Este projeto é distribuído sob a **GNU Affero General Public License v3.0, só esta versão** (`AGPL-3.0-only`).
O texto oficial está em [`LICENSE`](LICENSE). Em português simples, sem substituir o texto legal:

**Você pode:**
- usar o software para qualquer fim, inclusive comercial;
- estudar e modificar o código;
- redistribuir cópias, modificadas ou não.

**Você precisa, se redistribuir ou modificar:**
- manter a mesma licença (AGPL-3.0) e os avisos de copyright;
- entregar o código-fonte completo junto com o software, incluindo as suas modificações.

**Uso como serviço pela rede (o ponto que diferencia a AGPL):** se você rodar uma versão **modificada** deste software
num servidor e deixar outras pessoas usarem pela internet (como um site ou app online), precisa oferecer a essas pessoas
o código-fonte da sua versão, sob a mesma licença. Na GPL comum isso só vale quando você entrega o programa; na AGPL vale
também quando você só o disponibiliza pela rede. É o que impede alguém de pegar o projeto, fechar o código e vendê-lo
como serviço.

**Sem garantia:** o software é fornecido "como está".

**Licença comercial:** o autor pode oferecer, à parte, uma licença comercial para quem precisar usar o software sem as
obrigações da AGPL (por exemplo, para manter modificações fechadas). Para isso, abra uma issue pedindo contato.
