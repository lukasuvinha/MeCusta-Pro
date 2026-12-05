// Preparação do Playwright (roda UMA vez antes de todos os testes e devolve a função de limpeza).
//
// Cria no Supabase LOCAL uma dona descartável ligada à confeitaria A do seed, para os testes de login. A senha é
// aleatória, vive só em variável de ambiente deste processo (os workers do Playwright herdam) e nunca vai a arquivo
// ou a log. O cadastro público está fechado (D8): a conta nasce pela service_role, que só existe aqui, no teste.
import { randomBytes, randomUUID } from 'node:crypto';
import { clienteAdmin, limpar } from '../integracao/ambiente';

const A = '00000000-0000-0000-0000-00000000000a';

export default async function preparar(): Promise<() => Promise<void>> {
  const admin = clienteAdmin();
  const email = `e2e-${randomUUID()}@exemplo.test`;
  const senha = randomBytes(18).toString('base64url');

  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária do e2e não criada');
  const id = criada.data.user.id;
  const vinculo = await admin.from('membro').insert({ confeitaria_id: A, user_id: id, papel: 'dona' });
  if (vinculo.error) {
    await admin.auth.admin.deleteUser(id);
    throw vinculo.error;
  }
  const conf = await admin.from('confeitaria').select('nome').eq('id', A).single();
  if (conf.error) throw conf.error;

  process.env.E2E_EMAIL = email;
  process.env.E2E_SENHA = senha;
  process.env.E2E_CONFEITARIA = conf.data.nome;

  return async () => {
    await limpar([
      ['vínculo da dona do e2e', () => admin.from('membro').delete().eq('user_id', id)],
      ['dona do e2e', () => admin.auth.admin.deleteUser(id)],
    ]);
  };
}
