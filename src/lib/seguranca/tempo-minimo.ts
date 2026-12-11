// Tempo mínimo das respostas de falha (Fase 3.1, plano 03, F4 da auditoria 019, decisão P6).
//
// O ataque (canal lateral por tempo, "timing attack"): /entrar responde o MESMO texto para conta que existe e para conta
// que não existe, mas demorava 181 ms com conta (o Auth roda o bcrypt da senha guardada) e 71 ms sem conta. Quem mede o
// tempo descobre quais e-mails têm conta, sem ler resposta nenhuma. /esqueci-a-senha tinha o mesmo problema (o Auth só
// gera link e e-mail para conta que existe).
//
// A correção: toda resposta de FALHA (e o "pedido aceito" do esqueci) só sai depois de PISO + jitter, contados do começo da
// requisição. Se o trabalho de verdade termina antes do piso, o servidor espera o resto. Assim o tempo total fica
// "piso + sorteio", seja qual for o caminho lá dentro.
//   - O PISO precisa ficar ACIMA do tempo mais lento do Auth (o p99), senão a cauda volta a vazar. Na nuvem ele é remedido
//     no 03-09; aqui (Supabase local) o Auth leva ~200 ms.
//   - O JITTER (0 a 200 ms sorteados) espalha as respostas: sem ele, um atacante mediria o piso exato e veria quem passa
//     dele. O sorteio vem de crypto.getRandomValues (Math.random é previsível; para segurança, só a fonte criptográfica).
//   - Login CERTO não espera: quem tem a senha não ganha nada sabendo que a conta existe.
//   - No Worker, setTimeout espera sem gastar CPU (a cobrança é por CPU, não por tempo de relógio).

/** Piso, em milissegundos. Constante única: mudou aqui, remedir a nuvem (03-09) e conferir o enumeracao-tempo.test.ts. */
export const PISO_MS = 800;
/** Maior jitter sorteado, em milissegundos (inclusive). */
export const JITTER_MAX_MS = 200;

/** Um inteiro aleatório de 32 bits da fonte criptográfica do ambiente (Worker e Node têm Web Crypto). */
function aleatorioCripto(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

/** Jitter entre 0 e JITTER_MAX_MS (inclusive). O desvio do módulo (2^32 / 201) é desprezível aqui. */
export function jitterMs(aleatorio: () => number = aleatorioCripto): number {
  return aleatorio() % (JITTER_MAX_MS + 1);
}

/**
 * Quanto ainda falta esperar: `piso + jitter - decorrido`, nunca negativo. Relógio estranho nunca encurta a espera: agora
 * antes do início conta como "nada decorrido", e NaN vira a espera máxima. Na dúvida, esperar mais não vaza; menos, sim.
 */
export function esperaRestante(inicio: number, agora: number, jitter: number): number {
  const decorrido = agora - inicio;
  if (Number.isNaN(decorrido)) return PISO_MS + JITTER_MAX_MS;
  return Math.max(0, PISO_MS + jitter - Math.max(decorrido, 0));
}

interface Relogio {
  agora?: () => number;
  jitter?: () => number;
  dormir?: (ms: number) => Promise<void>;
}

/**
 * Espera até completar o tempo mínimo desde `inicio` (Date.now() do começo da requisição). Chamada UMA vez, no fim do
 * frontmatter da página, em todo POST que não terminou em login certo: um ponto só para nenhum caminho de falha escapar.
 */
export async function comTempoMinimo(inicio: number, relogio: Relogio = {}): Promise<void> {
  const agora = relogio.agora ?? Date.now;
  const jitter = relogio.jitter ?? jitterMs;
  const dormir = relogio.dormir ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const ms = esperaRestante(inicio, agora(), jitter());
  if (ms > 0) await dormir(ms);
}
