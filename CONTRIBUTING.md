# Como contribuir

Obrigado pelo interesse! Este documento explica o que já dá para fazer hoje e o que ainda não dá, e por quê.

## Issues: bem-vindas

Abra uma issue para:
- relatar um bug (passos para reproduzir, o que esperava e o que aconteceu);
- sugerir uma funcionalidade ou melhoria;
- apontar um erro de cálculo ou de texto;
- tirar uma dúvida sobre o projeto ou sobre o método de desenvolvimento.

**Falhas de segurança não vão em issue pública.** Use o botão *Report a vulnerability* na aba *Security* do
repositório (relato privado). Assim a falha é corrigida antes de ficar conhecida.

## Pull requests externos: ainda não são mesclados

Pull requests de quem não é o autor **não serão mesclados enquanto não existir um CLA** (acordo de licença de
contribuidor) assinado. Por isso, hoje, o repositório só aceita **abrir** pull request de colaboradores (opção
*Collaborators only* do GitHub): para propor uma mudança, abra uma issue descrevendo a ideia. Quando o CLA existir,
essa restrição será revista.

### Por quê

O projeto usa **licença dupla**:
- para todo mundo, a [AGPL-3.0](LICENSE): uso livre, mas quem modificar e oferecer o software (inclusive como serviço
  pela internet) precisa abrir o código;
- para quem precisar, uma **licença comercial** à parte, vendida pelo autor, sem essas obrigações.

O autor só pode vender a licença comercial se tiver o direito de licenciar **todo** o código. O código que você
escrever é seu, por lei (no Brasil, pela Lei de Direitos Autorais, Lei 9.610/98). Se ele entrar no projeto só sob a
AGPL, o autor passa a poder usá-lo apenas sob a AGPL e perde a possibilidade de oferecer a licença comercial.

O CLA resolve isso: você continua dono do que escreveu, mas dá ao autor uma licença ampla para usar o seu código,
inclusive em versões comerciais. Ele também confirma que você tem o direito de enviar aquele código. Por exemplo,
que o código não pertence ao seu empregador.

### E o DCO?

Alguns projetos usam só o DCO (o `Signed-off-by` no commit), que é uma declaração de que você tem o direito de enviar
o código **sob a licença do projeto**. Isso basta para projetos com uma licença só, mas **não** dá ao autor o direito de
oferecer o seu código sob outra licença. Por isso, aqui, o DCO sozinho não basta.

## Quando o CLA existir

Ele será baseado no modelo de CLA individual da Apache, adaptado ao direito brasileiro e revisado por advogado. A
assinatura será feita no próprio pull request, por um robô (CLA Assistant), com um clique. Este arquivo será
atualizado nesse dia.

## Se você quiser contribuir com código mesmo assim

Leia o [`CLAUDE.md`](CLAUDE.md): ele tem as regras do projeto (testes primeiro, segurança, marcadores no lugar de
dados reais). Toda mudança precisa de teste, inclusive pelo menos um de integração, e a suíte (`npm test`) precisa
passar.
