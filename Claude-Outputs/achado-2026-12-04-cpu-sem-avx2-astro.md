# Achado 2026-12-04: compilador do Astro 7 x CPU sem AVX2/BMI2

Documento para corrigir depois. Registrado durante uma investigação somente leitura: nenhum código, dependência,
lockfile ou configuração foi alterado. Sem número de sequência, para não colidir com os relatórios da Fase 3.

## O que vale para ESTE projeto (MeCusta-Pro)

| Item | Situação em 2026-12-04 |
|---|---|
| astro | 7.4.14 |
| Compilador | `@astrojs/compiler-rs` 0.5.3 + `@astrojs/compiler-binding` 0.5.3 |
| Modo | SSR (`output: 'server'`, adaptador Cloudflare) |
| Quebra no servidor de dev? | **Sim.** O binário nativo 0.5.3 dá `Illegal instruction` (exit 132) no `astro build`. Hoje funciona por causa do script `infra/dev/compilador-astro-wasm.sh`, que precisa ser refeito depois de todo `npm install`/`npm ci`. No CI (CPU com AVX2) o nativo funciona. |
| `npm audit` (lockfile atual) | **0 vulnerabilidades.** |

**Por que não descer o Astro para fugir do 0.5.3:** o 7.4.14 (02/12/2026) corrigiu três alertas que valem para
este projeto, porque ele é SSR com login:
- GHSA-3285-4h5r-3q5x: bypass de autorização no middleware via nomes de action com dupla codificação;
- GHSA-r7x2-725f-h4m9: XSS por valores de objeto não escapados em JSX/MDX;
- GHSA-c335-jqf9-8wmc: XSS refletido via data URI no endpoint de imagem.

O 7.4.12, último que aceita o compilador 0.5.2 sem override, continua vulnerável a esses três.

**Correção recomendada (não aplicada):**
1. Manter o `astro` 7.4.14 e fixar só o compilador, no `package.json`:
   ```json
   "overrides": {
     "@astrojs/compiler-rs": "0.5.2",
     "@astrojs/compiler-binding": "0.5.2"
   }
   ```
   Testado em cópia: build nativo OK em 4,6 s, e `dist/` idêntico ao do build WASM 0.5.3 (só muda a chave
   aleatória `"key"`).
2. Adicionar o check em `predev`/`prebuild` (esboço no relatório abaixo). Ele também deve avisar quando o 0.5.4
   existir e o override ainda estiver lá.
3. Registrar no `Claude-Outputs/DECISOES.md`: o quê (pino em 0.5.2), por quê (BMI2 no 0.5.3, issue #220) e a
   condição de saída (0.5.4).
4. Manter o script WASM só como plano B, **sem** combinar com o override. Com o override o npm aninha o pacote em
   `node_modules/astro/node_modules/...`, e o script usa caminhos fixos na raiz de `node_modules`.
5. Ao sair o 0.5.4: seguir a "condição de saída" da regra abaixo.

O que **não** foi verificado com o pino: vitest, pgTAP e e2e do Pro (só o build e a comparação do `dist/`), e o
`astro dev`.

## Regra decidida (vale para os 4 projetos)

1. **Astro 6 está descartado como plano B**, por segurança. A última versão (6.4.8) é de 17/06/2026 e não recebe
   correções. Alertas publicados depois disso, como o RCE crítico GHSA-26w7-cxv4-gfx2 e vários XSS, têm faixas que
   cobrem o 6 e só foram corrigidos no 7.
2. **A correção é fixar (pinar) o compilador em 0.5.2** via `overrides`, com um check antes de `dev`/`build`.
3. **O plano B é o script WASM** (`infra/dev/compilador-astro-wasm.sh`, no MeCusta-Pro). Ele troca o binário
   nativo pela versão WebAssembly do mesmo pacote, conferindo o hash do lockfile. Só vale para a máquina local e
   precisa ser refeito depois de todo `npm install`/`npm ci`.
4. **Condição de saída: remover o pino quando sair o `@astrojs/compiler-binding` 0.5.4** (ou maior). Passos:
   1. remover o bloco `overrides`;
   2. `npm install`;
   3. rodar o check no servidor e confirmar que sai com código 0 (não 132);
   4. `npm run build`;
   5. comparar o `dist/` com o build anterior, usando `ASTRO_KEY` fixa;
   6. aposentar o script WASM.

   Para acompanhar: `npm view @astrojs/compiler-binding version`.

## Relatório completo

### Resumo

O problema não é do "Astro 7" em geral. Só **um** binário publicado quebra em CPU sem BMI2: o
`@astrojs/compiler-binding` **0.5.3** (publicado em 09/11/2026). Do 0.2.3 ao 0.5.2, todos carregam.

A causa foi confirmada pelos mantenedores na [issue withastro/compiler-rs#220](https://github.com/withastro/compiler-rs/issues/220).
O compilador do Astro 7 é escrito em Rust e embute uma dependência em C, o **mimalloc** (um alocador de memória).
O `cc` usado no build não passava `-march` para x86-64 Linux, então o mimalloc foi compilado com o padrão do GCC
da imagem `ubuntu-latest` do GitHub Actions. Esse padrão gera instruções **BMI2** (nível x86-64-v3), que não
existem em CPUs anteriores a 2013 (Haswell).

A correção está no [PR #223](https://github.com/withastro/compiler-rs/pull/223), mergeado em 03/12/2026. Ela faz
duas coisas: compila com `-march=x86-64` e faz o `NAPI_RS_FORCE_WASI` pular o binário nativo de verdade. Mas, em
04/12/2026, **ainda não tinha sido publicada no npm** (`latest` = 0.5.3).

### CPU do servidor de desenvolvimento

| Item | Valor |
|---|---|
| Modelo | `<CPU_SERVIDOR>` (geração Ivy Bridge, 2012) |
| Tem | `avx`, `f16c`, `sse4_2`, `popcnt` |
| Não tem | `avx2`, `bmi1`, `bmi2`, `fma` |
| SO / Node / npm | Ubuntu 26.04, Node 24.23.0, npm 11.21.3 |

AVX2 e BMI1/BMI2 chegaram juntos na geração Haswell. A instrução que de fato derruba o processo é de **BMI2**,
não de AVX2.

### Versões nos 4 projetos (lockfile = node_modules)

| Projeto | astro | Compilador | Quebra no servidor? |
|---|---|---|---|
| MeCusta-Pro | 7.4.14 | `@astrojs/compiler-rs` + `compiler-binding` 0.5.3 | **sim** (hoje roda pelo script WASM) |
| MeCusta-Astro (calculadora) | 7.0.6 | `compiler-rs` + `compiler-binding` 0.3.0 | não |
| `<CARDAPIO-1>` | 5.18.2 | `@astrojs/compiler` 2.13.1 (antigo, em Go, distribuído como WASM) | não |
| cardapio-digital_astro-sveltia | 5.18.2 | `@astrojs/compiler` 2.13.1 | não |

Versão do compilador que cada Astro exige (dados do registry do npm):

| astro | exige `@astrojs/compiler-rs` |
|---|---|
| 7.0.6 | ^0.3.0 |
| 7.3.0 | ^0.4.0 |
| 7.4.0 a 7.4.7 | ^0.5.1 |
| 7.4.8 a 7.4.12 | ^0.5.2 |
| 7.4.13, 7.4.14 | ^0.5.3 |

Atenção: em versões 0.x, `^0.5.2` aceita 0.5.3. Então "descer o Astro para 7.4.12" **não resolve sozinho**: num
install novo, o npm escolheria o 0.5.3 do mesmo jeito.

### Testes feitos (em cópias temporárias, sem tocar nos repositórios)

**Builds (`npm ci` + `astro build`):**

| Cópia | Resultado | Tempo |
|---|---|---|
| Calculadora (nativo 0.3.0) | OK, 31 páginas | 5,1 s |
| Pro sem o script (nativo 0.5.3) | `Illegal instruction (core dumped)`, exit **132** | 2,4 s |
| Pro com o script WASM (0.5.3) | OK | 5,8 s (pico de RAM 635 MB) |
| Pro com `overrides` para 0.5.2 nativo | OK | 4,6 s (620 MB) |
| `<CARDAPIO-1>` (Astro 5) | OK, testes 181/181 | 5,3 s |
| Cardápio sveltia (Astro 5) | OK, testes 245/245 | 5,7 s |

O exit 132 é 128 + 4, e o sinal 4 é o SIGILL ("instrução ilegal").

**Onde morre.** O processo morre no `require('@astrojs/compiler-binding')`, ao carregar o `.node`, antes de
compilar qualquer arquivo. Por isso `try/catch` não resolve: o kernel mata o processo inteiro. O log do kernel
registrou `trap invalid opcode` no offset `0xa8d7c` do `astro.linux-x64-gnu.node`. Nesse ponto está a instrução
`rorx` (BMI2), dentro de um laço "soma, xor, rotaciona 16/12" típico do ChaCha20, que o mimalloc usa para gerar
aleatoriedade ao iniciar.

**Bisseção do binário nativo.** Baixei cada versão com `npm pack` (sem instalar nada) e testei o `require` direto:

| compiler-binding | `require` | rorx | shlx | andn | lzcnt | instruções com `ymm` |
|---|---|---|---|---|---|---|
| 0.2.3 até 0.5.2 (10 versões) | OK | 0 | 0 | 0 | 0 | 161 |
| **0.5.3** | **132** | 32 | 65 | 9 | 40 | 619 |

Até o 0.5.2, o AVX2 que existe fica atrás de detecção em tempo de execução (`cpuid`): o código só usa a instrução
se a CPU tiver. O `tzcnt` aparece em todas as versões, mas é inofensivo, porque em CPU antiga ele roda como `bsf`.

**O fallback WASM automático não funciona neste caso.** O carregador gerado pelo napi-rs tenta, nesta ordem: o
nativo, depois o `astro.wasi.cjs` local, depois o pacote `-wasm32-wasi`. Isso só cobre o caso de o nativo não
existir ou não abrir. Aqui ele abre e mata o processo. Testado:
- `NAPI_RS_FORCE_WASI=1`: exit 132. No 0.5.3, o `requireNative()` roda antes de olhar a variável (corrigido no
  PR #223). E a doc do napi-rs diz que só `true` e `error` valem.
- `NAPI_RS_NATIVE_LIBRARY_PATH`: também é lida pelo rolldown e pelo satteri. Defini-la no ambiente faria esses
  pacotes carregarem o binário errado. Descartada.
- O npm **não instala** o pacote WASM numa máquina x64, porque ele declara `"cpu": ["wasm32"]`. Como dependência
  normal dá `EBADPLATFORM`; como `optionalDependencies` é ignorado em silêncio. Os dois testados. Por isso o script
  baixa o pacote à parte com `--cpu=wasm32 --force` e confere o hash `integrity` do lockfile.

**Pino 0.5.2 no Pro: saída idêntica.** O `dist/` do build nativo com 0.5.2 saiu idêntico ao do WASM 0.5.3. O único
byte diferente foi o campo `"key"` de `server/entry.mjs`, que é a chave sorteada a cada build (fixável com
`astro create-key` + a variável `ASTRO_KEY`). A única mudança de código entre 0.5.2 e 0.5.3 é a correção `#209`:
não repetir a classe de escopo antiga em atributos espalhados (`{...props}`) com `scopedStyleStrategy: 'attribute'`,
que é o padrão do Astro 7. Hoje ela não afeta o Pro, mas pode passar a afetar se aparecer um componente com spread
de atributos e estilo com escopo. Outro detalhe: com o override, o npm aninhou o pacote em
`node_modules/astro/node_modules/...`. Um script com caminho fixo na raiz de `node_modules` quebra nesse layout.

**Migração dos cardápios para o Astro 7.** Testado com Astro 7.4.12 + compilador 0.5.2, em cópia:
1. O primeiro build falhou com `LegacyContentConfigError`: `src/content/config.ts` precisa virar
   `src/content.config.ts`. A única mudança necessária foi mover o arquivo e trocar `'./x-schema'` por
   `'./content/x-schema'` nos imports. Os projetos já usam loaders `glob()` e `astro/zod`.
2. Depois disso, build OK e vitest OK nos dois (181/181 e 245/245), sem avisos, e sem erro de "HTML inválido" do
   compilador novo.
3. HTML gerado no `<CARDAPIO-1>`, 14 páginas, Astro 5 × 7:
   - árvore de tags, atributos e textos iguais, exceto o nome de um chunk CSS;
   - CSS minificado de outro jeito (ordem de propriedades), com o mesmo efeito;
   - **o Astro 7 remove os nós de espaço em branco entre tags** (até 371 diferenças na `index.html`). Em elementos
     inline ou inline-block lado a lado, isso pode tirar um espaço de ~4 px.
4. A comparação **visual** não foi feita: o Chromium do Playwright não abre no servidor (falta a biblioteca de
   sistema `libatk-1.0.so.0`, e instalar exige sudo).

**Outros binários nativos.** `rolldown`, `lightningcss`, `satteri`, `esbuild` e `workerd` carregam normalmente
nesta CPU.

### Avaliação das ideias de automação

| Ideia | Veredito |
|---|---|
| `postinstall` que aplica o WASM em CPU sem suporte | Funciona, porque o npm 11 roda o `postinstall` do próprio projeto (só bloqueia o de dependências). Mas baixa coisas durante o install e usa `--force`. Melhor não. |
| Check em `predev`/`prebuild` | **Sim.** É barato e pega qualquer estado do `node_modules`. Deve testar o `require` num subprocesso; procurar `avx2` no `/proc/cpuinfo` não serve, porque a falha real é BMI2. |
| Comparar o `dist/` nativo × WASM no CI | Valor baixo. O CI tem AVX2, então precisaria forçar o WASM, e exige `ASTRO_KEY` fixa. |
| Testes visuais Playwright contra o build | **Sim, no CI** (o runner instala as dependências com `--with-deps`). No servidor não rodam hoje. |

Na documentação do Astro e do compilador não existe detecção de CPU nem opção de configuração para isso. O anúncio
do Astro 7 só diz que há "fallback WASM onde necessário".

Esboço do check (não testado; adaptar antes de usar). Ele resolve o binding a partir do pacote `astro`, porque o
npm pode aninhar o pacote:

```js
// scripts/checar-compilador-astro.mjs  (rodar em "predev" e "prebuild")
import { spawnSync } from 'node:child_process';
const codigo = `
  const { createRequire } = require('node:module');
  const rAstro = createRequire(require.resolve('astro/package.json'));
  const rRs = createRequire(rAstro.resolve('@astrojs/compiler-rs'));
  rRs('@astrojs/compiler-binding');`;
// Subprocesso: se o binário tiver instrução que a CPU não conhece, só ele morre (SIGILL), não este script.
const r = spawnSync(process.execPath, ['-e', codigo], { stdio: 'ignore' });
if (r.status !== 0) {
  console.error(`Compilador do Astro não carrega nesta CPU (saída ${r.status ?? r.signal}).`);
  console.error('Correção: pino do compilador em 0.5.2 (overrides) ou script WASM. Ver o documento de achado.');
  process.exit(1);
}
```

### Comandos para verificar sozinho

```bash
# CPU
grep -m1 'model name' /proc/cpuinfo   # não colar a saída em arquivo versionado
grep -m1 -o -w -E 'avx2|bmi2|avx' /proc/cpuinfo | sort -u

# Versões no projeto
npm ls astro @astrojs/compiler-rs @astrojs/compiler-binding @astrojs/compiler

# O binário nativo carrega? (132 = SIGILL)
node -e "require('@astrojs/compiler-binding')"; echo $?

# Bisseção isolada, numa pasta temporária (não mexe no projeto)
cd "$(mktemp -d)" && for v in 0.5.2 0.5.3; do mkdir $v && (cd $v && npm pack @astrojs/compiler-binding-linux-x64-gnu@$v >/dev/null && tar xzf *.tgz); node -e "require('./$v/package/astro.linux-x64-gnu.node')"; echo "$v exit=$?"; done

# A correção já saiu?
gh pr view 223 -R withastro/compiler-rs --json state,mergedAt
npm view @astrojs/compiler-binding version

# Vulnerabilidades (não altera nada)
npm audit
```

### Conceitos para estudar

- **Níveis x86-64** (v1, v2, v3 = Haswell com AVX2/BMI2, v4 = AVX-512): por que um binário "x86-64" pode não
  rodar num x86-64 mais antigo.
- **Sinais no Linux** (SIGILL, SIGSEGV) e o código de saída `128 + sinal`.
- **Binários nativos no npm**: `optionalDependencies`, os campos `cpu`/`os` e o napi-rs.
- **Versionamento semântico em 0.x** (`^0.5.2` aceita 0.5.3) e `overrides` do npm.
- **Builds reproduzíveis**: por que a `ASTRO_KEY` muda o `dist/`.

### Fontes

- Issue com o diagnóstico: https://github.com/withastro/compiler-rs/issues/220
- Correção mergeada: https://github.com/withastro/compiler-rs/pull/223
- Relato parecido no Astro (Sandy Bridge): https://github.com/withastro/astro/issues/18787
- napi-rs, WASI e `NAPI_RS_FORCE_WASI`: https://napi.rs/docs/concepts/webassembly
- CLI do napi-rs, alvos WASI: https://unpkg.com/@napi-rs/cli@3.8.2/docs/wasi.md
- Anúncio do Astro 7 (fallback WASM): https://astro.build/blog/astro-7/
- Guia de upgrade v7: https://docs.astro.build/en/guides/upgrade-to/v7/
- Alertas de segurança do Astro: https://github.com/withastro/astro/security/advisories
