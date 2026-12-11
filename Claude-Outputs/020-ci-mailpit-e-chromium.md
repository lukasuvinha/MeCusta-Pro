# 020 — CI vermelho desde o 3565c68: Mailpit e Chromium faltando no runner

> Data: 2026-12-10 · Branch `fase-3/esqueleto-do-app` · Pedido do Lukas: consertar o job "Testes (pgTAP + Vitest)" do CI, criar um
> teste que pegue esse descompasso no futuro, e mostrar o diff antes de qualquer commit. **Nada commitado e nada enviado.**

## 1. O que estava acontecendo

- **Quando:** desde o commit `3565c68` o job `testes` falha. A última execução verde foi a do `37f780b`, ainda antes do plano 03-05.
  O app não tinha bug. O problema era o **ambiente do runner** do GitHub, que não tinha duas coisas que os testes novos usam.
- **Conferido** nas anotações da execução 47589677283 (2026-12-06, `gh run view`). As duas causas apareceram:

| Causa | Erro no CI | Por quê |
|---|---|---|
| 1. Mailpit desligado | "`supabase status` não trouxe MAILPIT_URL" (`aviso-login.test.ts`); "expected 503 to be 200" | O `ci.yml` subia o Supabase com `-x ...,mailpit,...`, exclusão da Fase 2, quando o `[local_smtp]` estava desligado (D14). O 03-05 religou o e-mail local, mas o CI continuou sem a caixa de e-mail falsa. |
| 2. Chromium ausente | "browserType.launch: Executable doesn't exist" (`xss-saida.test.ts:71`) | O teste de XSS na saída (03-07) abre um Chromium de verdade, mas só o job `app` instalava o navegador. |

**Por que passava aqui e falhava lá:**
- No servidor de dev, o Supabase sobe com todos os serviços (Mailpit incluído) e o Chromium já estava instalado.
- O runner do CI começa vazio a cada execução: só existe o que o workflow instala.
- **Lição:** "verde na minha máquina" não prova que o ambiente do CI tem o mesmo que a máquina.

## 2. O que mudou

| Arquivo | Mudança | Por quê |
|---|---|---|
| `.github/workflows/ci.yml`, job `testes` | `mailpit` saiu da lista do `-x` | Os testes de aviso de login, recuperação de senha, MFA e configuração leem a caixa do Mailpit. |
| `.github/workflows/ci.yml`, job `testes` | Passo novo "Instalar o Chromium do Playwright" (`npx playwright install --with-deps chromium`) antes do Vitest | O `xss-saida.test.ts` abre o navegador. É o mesmo passo que o job `app` já tinha. |
| `.github/workflows/ci.yml`, job `app` | `mailpit` saiu do `-x` também | **O e2e usa e-mail:** `tests/e2e/recuperacao.spec.ts` pede "Esqueci minha senha" e espera o e-mail chegar no Mailpit (`esperarEmailsPara`). |
| `.github/workflows/ci.yml`, topo | Comentário explica o que cada job sobe e quais testes vigiam isso | Para quem ler o workflow depois. |
| `tests/integracao/configuracao.test.ts` | Teste novo: com `[local_smtp]` ligado, nenhum `supabase start` do `ci.yml` pode excluir o `mailpit` | Pega a causa 1 se ela voltar. |
| `tests/unidade/ci-workflow.test.ts` (novo) | Separa o `ci.yml` por job. Todo job que roda o Vitest precisa ter `npx playwright install ... chromium` **antes** | Pega a causa 2 se ela voltar. Também confere que os 3 jobs continuam existindo. |
| `Claude-Outputs/DECISOES.md` | Decisão registrada, com o motivo (D14) | Regra do projeto. |
| `.planning/.../03.1-06-PLAN.md`, `ROADMAP.md`, `STATE.md` | O relatório da Fase 3.1 passa a ser o `021` e a auditoria o `022` | O número `020` ficou com este relatório. |

**Os dois testes novos foram vistos vermelhos antes da correção:**
- "supabase start nº 1 do ci.yml: expected [...] to not include 'mailpit'";
- "job testes: falta "npx playwright install ... chromium"".

Depois da correção, os dois ficaram verdes.

**Detalhe de método:**
- Os testes leem o `ci.yml` como texto, com expressão regular, para não trazer uma dependência nova só para ler YAML.
- A validade do YAML foi conferida à parte com o PyYAML do sistema: os 3 jobs e os passos do `testes` estão na ordem certa.
- Por que o teste do Mailpit ficou na integração e o do Chromium na unidade: o primeiro mora junto dos outros testes do
  `config.toml` (`configuracao.test.ts`, como você sugeriu); o segundo não precisa do Supabase de pé.

## 3. Testes (suíte local, `npm test`)

| Suíte | Antes | Depois |
|---|---|---|
| pgTAP | 34 arquivos / 1066 | 34 / 1066 |
| Vitest | 35 arquivos / 899 | 36 / 902 (+1 em `configuracao`, +2 em `ci-workflow`) |

O e2e não foi rodado de novo: nada do app mudou. **O CI em si não foi conferido**, porque isso só acontece depois de um push, que
depende do seu pedido.

## 4. Conceitos para estudar

- **Ambiente efêmero do CI:** o runner é uma máquina nova a cada execução. O que a máquina de dev tem "de sobra" (navegador
  instalado, serviços ligados) mascara o que falta no workflow.
- **Configuração em dois lugares (drift):** `config.toml` e `ci.yml` descrevem o mesmo stack. Quando um muda e o outro não, nasce
  o descompasso. O remédio é um teste que lê os dois e reprova a combinação errada.
- **Teste de configuração como código:** um arquivo de infraestrutura não tem compilador. Ler o arquivo num teste é a forma de dar
  a ele um "verificador".
- **`-x` do `supabase start`:** exclui contêineres. Sobe mais rápido, mas o serviço some de verdade, inclusive do `supabase status`.

## 5. Pendente, riscos e dúvidas

- **Commit e push:** aguardam o seu ok depois de ver o diff (pedido seu). O CI só confirma a correção depois do push.
- **Risco: o job `app` nunca rodou de verdade desde o 03-05.** Ele depende do `testes` e só começa com ele verde. Pode aparecer
  outra falha de ambiente lá. Este relatório não pode afirmar que o `app` fica verde.
- **Rede no CI:** os testes de login dependem da Cloudflare (Turnstile). Uma queda dela derruba o job, sem bug do app
  (armadilha já registrada).
- **Tempo do job `testes`:** a instalação do Chromium com dependências acrescenta tempo de download a cada execução. Não foi
  medido.

## 6. Comandos para você conferir sozinho

```bash
cd ~/Projetos/MeCusta-Pro; export PATH="$HOME/.nvm/versions/node/v24.23.0/bin:$PATH"
git diff -- .github/workflows/ci.yml                 # as 3 mudanças do workflow
npx vitest run tests/unidade/ci-workflow.test.ts tests/integracao/configuracao.test.ts
npm test                                             # suíte inteira (pgTAP 1066, Vitest 902)
# Ver o teste vermelho: devolva "mailpit," à lista do -x de um dos jobs e rode o configuracao.test.ts; desfaça com git checkout.
gh run list --branch fase-3/esqueleto-do-app --limit 3   # depois do push: o CI novo
```
