// Limite do Worker por IP, em NÍVEIS (Fase 3.1, plano 09, D3 da auditoria 022). Vale para o POST de /entrar,
// /esqueci-a-senha e /redefinir-senha.
//
// Cada pedido conta em todos os níveis do endereço (ver `chavesDoIp` em ip.ts) e só passa se TODOS deixarem:
//
//   | Nível     | Binding (wrangler.jsonc) | Por minuto |
//   |-----------|--------------------------|------------|
//   | IPv6 /64  | LIMITE_LOGIN             | 20         |
//   | IPv6 /56  | LIMITE_IP_56             | 60         |
//   | IPv6 /48  | LIMITE_IP_48             | 200        |
//   | IPv4 /32  | LIMITE_LOGIN             | 20         |
//   | IPv4 /24  | LIMITE_IPV4_24           | 60         |
//
// Decisões:
//   - O binding recebe só `<rota>:<HMAC da rede>`: nem o IP em texto passa pelo limitador da Cloudflare.
//   - O prefixo da rota separa os contadores: estourar o /entrar não bloqueia o "esqueci a senha" de quem errou demais.
//   - Todos os níveis são consultados, mesmo depois de um estourar: o pedido barrado pesa nas redes maiores (quem martela
//     de um /64 também gasta a cota do /56 dele), e a decisão não depende da ordem.
//   - Falha fechada: binding ausente, que lança ou que responde algo sem `success` booleano = "indisponivel" (a rota responde
//     503). É a regra que o LIMITE_LOGIN já seguia; esconder um binding faltando abriria o login sem limite nenhum.
import { hashDoIp, hmacHex } from './hash';
import { chavesDoIp, type NivelDoIp } from './ip';

export interface Limitador {
  limit(opcoes: { key: string }): Promise<{ success: boolean }>;
}

export interface BindingsDeLimite {
  LIMITE_LOGIN?: Limitador;
  LIMITE_IP_56?: Limitador;
  LIMITE_IP_48?: Limitador;
  LIMITE_IPV4_24?: Limitador;
}

export type RotaLimitada = 'entrar' | 'recuperar' | 'redefinir';
export type ResultadoDoLimite = 'dentro' | 'excedido' | 'indisponivel';

const BINDING_DO_NIVEL: Record<NivelDoIp, keyof BindingsDeLimite> = {
  v6_64: 'LIMITE_LOGIN',
  v4_32: 'LIMITE_LOGIN',
  v6_56: 'LIMITE_IP_56',
  v6_48: 'LIMITE_IP_48',
  v4_24: 'LIMITE_IPV4_24',
};

/** Pergunta a um limitador; qualquer coisa fora do contrato vira null (indisponível). */
async function consultar(limitador: Limitador | undefined, chave: string): Promise<boolean | null> {
  if (!limitador || typeof limitador.limit !== 'function') return null;
  try {
    const r = await limitador.limit({ key: chave });
    return typeof r?.success === 'boolean' ? r.success : null;
  } catch {
    return null;
  }
}

/**
 * O pedido cabe em todos os níveis do limite por IP desta rota?
 * `ip` é o de `ipDaRequisicao` (null = sem IP confiável: um balde só, "desconhecido", no LIMITE_LOGIN).
 */
export async function dentroDosLimites(
  bindings: BindingsDeLimite,
  rota: RotaLimitada,
  ip: string | null,
  segredo: string,
): Promise<ResultadoDoLimite> {
  const niveis = ip === null ? null : chavesDoIp(ip);
  const consultas: Promise<boolean | null>[] = [];
  if (niveis === null) {
    // Mesmo hash do contador do banco para "sem IP" (hashDoIp com null).
    consultas.push(consultar(bindings.LIMITE_LOGIN, `${rota}:${await hashDoIp(segredo, null)}`));
  } else {
    for (const { nivel, chave } of niveis) {
      // `ip:` + rede: para o 1º nível dá exatamente o hashDoIp de hoje (a chave do /64 e do /32 não muda).
      const hash = await hmacHex(segredo, `ip:${chave}`);
      consultas.push(consultar(bindings[BINDING_DO_NIVEL[nivel]], `${rota}:${hash}`));
    }
  }
  const respostas = await Promise.all(consultas);
  if (respostas.some((r) => r === null)) return 'indisponivel';
  return respostas.every((r) => r === true) ? 'dentro' : 'excedido';
}
