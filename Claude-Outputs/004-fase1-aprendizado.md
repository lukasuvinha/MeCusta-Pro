# 004 — Fase 1: o que estudar (com o nosso próprio schema)

> Para o Lukas. Cada conceito vem com o trecho real das migrations em `supabase/migrations/` como exemplo.
> No fim: 10 exercícios para fazer sozinho no Studio (SQL Editor) e, num bloco separado, as respostas
> (todas conferidas no banco local em 2026-12-02).
>
> Como abrir o Studio do seu PC: `ssh -N -L 54323:localhost:54323 -L 54321:localhost:54321 <HOST_SERVIDOR>` e
> `http://localhost:54323` → SQL Editor. Errou e sujou os dados? `npx supabase db reset` no servidor recria tudo.

---

## 1. Migration e seed

**Migration** = um arquivo `.sql` com uma mudança de schema, numerado pela data (`20261202014003_confeitaria.sql`).
O banco guarda quais já rodaram; `db reset` apaga tudo e roda **todas em ordem**, do zero. Isso prova que o banco
inteiro pode ser reconstruído só a partir do git (o Studio nunca é usado para mudar o schema).
Regra de ouro: migration que já foi para produção **não se edita**; cria-se outra.

**Seed** (`supabase/seed.sql`) = dados de exemplo inseridos **depois** das migrations, só no ambiente local.
O nosso é a planilha v1: por isso ele também é o gabarito dos testes.

## 2. Tabela, tipos e `numeric` × `float`

```sql
preco_embalagem  public.dinheiro not null,      -- dinheiro = numeric(12,2)
```
- `numeric(12,2)`: 12 dígitos no total, 2 depois da vírgula. Guarda decimal **exato**.
- `float`/`double precision`: guarda em binário aproximado. `select 0.1::float + 0.2::float` dá `0.30000000000000004`.
  Em dinheiro, esses restos viram centavos errados depois de muitas somas.
- Nas views, as contas usam `numeric` **sem** precisão: a divisão `6.79 / 395` guarda ~20 casas. Só a tela arredonda.

## 3. PRIMARY KEY (PK) e UUID

```sql
id  uuid primary key default gen_random_uuid(),
```
PK = o identificador da linha: obrigatório (`NOT NULL`), único e com índice automático.
Usamos UUID aleatório (D1): não dá para adivinhar o próximo id nem saber quantas receitas existem no sistema.

## 4. FOREIGN KEY (FK) e `ON DELETE`

```sql
confeitaria_id  uuid not null references public.confeitaria (id) on delete restrict,
```
FK = "esta coluna aponta para uma linha que existe lá". O banco recusa apontar para algo inexistente (erro 23503).
- `on delete restrict`: não deixa apagar o pai enquanto houver filhos (ingrediente usado em receita).
- `on delete cascade`: apagar o pai apaga os filhos junto. Só usamos onde o filho é **parte** do pai (composição da
  receita, histórico de preço do ingrediente) — decisão D4, conferida por um meta-teste.

## 5. FK COMPOSTA — a peça central do multi-confeitaria

```sql
-- na tabela referenciada: o PAR precisa ser único para poder ser alvo de FK
constraint ingrediente_confeitaria_id_id_key unique (confeitaria_id, id)

-- na tabela que aponta
constraint receita_ingrediente_ingrediente_fk
  foreign key (confeitaria_id, ingrediente_id)
  references public.ingrediente (confeitaria_id, id) on delete restrict
```
Uma FK simples (`ingrediente_id → ingrediente.id`) só garante que o ingrediente **existe**. A composta garante que ele
existe **e é da mesma confeitaria**. Como `receita_ingrediente` usa a mesma coluna `confeitaria_id` nas duas FKs
(receita e ingrediente), é impossível montar receita da A com ingrediente da B — mesmo que o front mande isso.
Teste: `12_receita.test.sql` ("mesmo mentindo o confeitaria_id (B), a receita da A não casa").

## 6. Relação N:N (muitos para muitos)

Uma receita tem vários ingredientes; um ingrediente está em várias receitas. Isso exige uma **tabela de ligação**:
```sql
create table public.receita_ingrediente (
  confeitaria_id, receita_id, ingrediente_id, quantidade,
  constraint receita_ingrediente_pkey primary key (receita_id, ingrediente_id)  -- PK COMPOSTA
);
```
Cada linha = "a receita X usa Q do ingrediente Y". A PK composta impede o mesmo ingrediente duas vezes na receita.

## 7. CONSTRAINT e CHECK

Constraint = regra que o banco aplica em todo INSERT/UPDATE, venha de onde vier (front, API, Studio).
```sql
constraint receita_massa_e_peso_juntos check ((massa_pronta_g is null) = (peso_por_doce_g is null)),
constraint receita_massa_maior_ou_igual_peso check (massa_pronta_g >= peso_por_doce_g),
constraint receita_tem_rendimento check (massa_pronta_g is not null or rendimento_informado is not null)
```
**Pegadinha do NULL:** um CHECK só recusa quando dá **falso**. `NULL >= 18` dá NULL (desconhecido) → aceito.
Por isso "massa ≥ peso" não atrapalha receitas sem massa, e o "obrigatório" é feito com `NOT NULL` ou com um CHECK explícito.
Outros tipos de constraint usados: `NOT NULL`, `UNIQUE`, `PRIMARY KEY`, `FOREIGN KEY`.

## 8. DOMÍNIO — um tipo com regra embutida

```sql
create domain public.dinheiro as numeric(12, 2)
  check (value >= 0 and value <> 'NaN');
```
Escreve a regra uma vez e usa em 10 colunas. **Achado de estudo:** `numeric` aceita `'NaN'` e o Postgres considera
NaN **maior que qualquer número** — então `check (value >= 0)` sozinho deixa `NaN` passar. Teste em `00_dominios`.

## 9. ÍNDICE ÚNICO PARCIAL

```sql
create unique index ingrediente_nome_unico_ativo
  on public.ingrediente (confeitaria_id, lower(nome))
  where arquivado_em is null;
```
- Índice = estrutura que acelera buscas (como o índice de um livro). Um índice **único** também impede duplicatas.
- `lower(nome)`: "Ovo" e "ovo" contam como iguais.
- `where arquivado_em is null`: a regra vale só para os ativos. Arquivou "Ovo"? Pode criar outro "Ovo".
- `confeitaria_id` no índice: duas confeitarias podem ter "Ovo" (o seed faz isso de propósito).

## 10. TRIGGER

```sql
create trigger produto_confeitaria_imutavel
  before update of confeitaria_id on public.produto
  for each row execute function public.impedir_troca_de_confeitaria();
```
Trigger = função que o banco roda sozinho num evento. `before update of confeitaria_id`: antes de gravar um UPDATE que
mexe nessa coluna. Dentro da função, `OLD` é a linha antes e `NEW` depois; se o dono mudou, `raise exception`.
Fecha o buraco que a FK composta não cobre: mover uma linha **solta** (sem pai nem filhos) para outra confeitaria.

## 11. VIEW, CTE, LATERAL, `coalesce` e `nullif`

View = consulta salva com nome; não guarda dados, recalcula a cada SELECT (custo nunca desatualizado).
```sql
-- CTE: dá nome a um passo intermediário, lido de cima para baixo
with composicao as ( select ..., sum(ri.quantidade * ic.custo_por_unidade) as soma_custos ... group by ... )

-- LATERAL: subconsulta que enxerga a linha de fora (i) — "para cada ingrediente, o preço mais recente"
left join lateral ( select ... where ip.ingrediente_id = i.id and ip.vigente_desde <= now()
                    order by ip.vigente_desde desc limit 1 ) p on true

coalesce(sum(...), 0)                 -- NULL vira 0 (soma de zero linhas é NULL)
lucro / nullif(custo_total, 0)        -- 0 vira NULL: dividir por NULL dá NULL, não erro
count(*) filter (where custo is null) -- conta só as linhas que passam no filtro
```
**Armadilha do `sum()`:** ele ignora NULL. Se um ingrediente não tiver preço, a soma sai **menor** sem aviso. Por isso
`v_receita_custo` devolve custo NULL e a coluna `qtd_ingredientes_sem_preco` (D11).

## 12. `security_invoker` — por que toda view precisa

```sql
create view public.v_produto_preco with (security_invoker = true) as ...
```
Sem isso, a view roda com as permissões do **dono** (postgres, que ignora o RLS). Demonstrado de verdade no teste
`70_acesso`: uma view igual sem `security_invoker` mostrou ao visitante (`anon`) **os 7 produtos**; a nossa mostrou 0.

## 13. RLS, papéis e por que os testes "veem tudo"

- **RLS** (Row Level Security) = filtro por linha aplicado pelo banco em todo SELECT/INSERT/UPDATE/DELETE.
  Ligado **sem policies** = ninguém vê nem grava nada (exceto papéis com `BYPASSRLS`).
- **Papéis** que a API usa: `anon` (visitante, chave pública), `authenticated` (logado), `service_role` (servidor, ignora RLS).
- Os testes conectam como `postgres`, que tem `BYPASSRLS`: por isso conseguem testar contas e constraints com os dados.
  Para testar a segurança, o `70_acesso` troca de papel: `set local role anon;` (vale até o fim da transação).
- **GRANT** (permissão de tabela) e **RLS** (filtro de linha) são camadas diferentes. No Supabase o `anon` recebe GRANT
  de tudo, e quem protege é só o RLS. A auditoria (A1, A2) mostra por que reduzir os GRANTs na Fase 2 — inclusive porque
  **TRUNCATE não passa pelo RLS**.

## 14. Transação

`begin; ... rollback;` = tudo entre os dois é desfeito no fim. Todo arquivo de teste é uma transação: cria dados, testa e
desfaz — os testes não sujam o banco nem dependem um do outro. Use isso nos exercícios para "e se?" (exercício 10).

---

## Exercícios (faça no SQL Editor do Studio)

Dica: a Minha Confeitaria tem id `00000000-0000-0000-0000-00000000000a`. Filtre por ela, senão a Confeitaria Teste B entra junto.

1. **(SELECT, WHERE, ORDER BY)** Liste nome e unidade de todos os ingredientes da Minha Confeitaria em ordem alfabética. Quantos são?
2. **(GROUP BY, COUNT)** Quantos ingredientes existem de cada unidade (g, ml, un)?
3. **(view)** Usando `v_ingrediente_custo_atual`, mostre o preço da embalagem, a quantidade e o custo por grama do Leite condensado (4 casas).
4. **(JOIN em N:N)** Quais receitas usam Leite condensado? (Junte `receita`, `receita_ingrediente` e `ingrediente`.)
5. **(LEFT JOIN + GROUP BY + ORDER BY)** Quantos ingredientes cada receita tem? Do maior para o menor.
6. **(JOIN + cálculo + LIMIT)** Qual ingrediente mais pesa no custo do Brownie Recheado? Mostre os 3 maiores, com o custo em R$.
7. **(agregação sem a view)** Calcule o custo da receita Beijinho **sem usar views**: Σ quantidade × (preço da embalagem ÷ qtd da embalagem).
   Confira com `v_receita_custo`. Depois pense: o que aconteceria com a sua consulta se o leite condensado tivesse **dois** preços no histórico?
8. **(view + WHERE)** Quais produtos têm markup real abaixo de 130%? Mostre o markup em % com 1 casa.
9. **(expressão + ORDER BY)** Qual conta de custo fixo pesa mais para a confeitaria (valor × percentual)?
10. **(transação "e se?")** Se o Leite condensado (395 g) subir para R$ 8,50, qual o novo custo total, preço sugerido e lucro do
    Brigadeiro de Ninho? Faça dentro de `begin; ... rollback;` para não alterar nada. Confira depois do rollback que voltou ao normal.

<br><br><br><br><br><br><br><br><br><br>

---

## Respostas (não espie antes de tentar)

**1.** 14 ingredientes.
```sql
select nome, unidade from ingrediente
where confeitaria_id = '00000000-0000-0000-0000-00000000000a'
order by nome;
```

**2.** g = 12, ml = 1, un = 1.
```sql
select unidade, count(*) from ingrediente
where confeitaria_id = '00000000-0000-0000-0000-00000000000a'
group by unidade order by count(*) desc;
```

**3.** 6,79 / 395 g → 0,0172 por grama.
```sql
select nome, preco_embalagem, qtd_embalagem, round(custo_por_unidade, 4)
from v_ingrediente_custo_atual
where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Leite condensado';
```

**4.** Beijinho, Brigadeiro de Maracujá, Brigadeiro de Ninho, Brigadeiro Tradicional, Brownie Recheado (5 receitas).
```sql
select r.nome
from receita r
join receita_ingrediente ri on ri.receita_id = r.id
join ingrediente i          on i.id = ri.ingrediente_id
where i.nome = 'Leite condensado' and r.confeitaria_id = '00000000-0000-0000-0000-00000000000a'
order by r.nome;
```

**5.** Brownie Recheado 9 · Brigadeiro Tradicional 5 · Brownie Tradicional 5 · Beijinho 4 · Brigadeiro de Maracujá 4 · Brigadeiro de Ninho 3.
```sql
select r.nome, count(ri.ingrediente_id) as qtd
from receita r
left join receita_ingrediente ri on ri.receita_id = r.id
where r.confeitaria_id = '00000000-0000-0000-0000-00000000000a'
group by r.nome
order by qtd desc, r.nome;
```
Por que `LEFT JOIN` e `count(ri.ingrediente_id)` em vez de `count(*)`: uma receita sem ingredientes ainda apareceria, com 0.

**6.** Creme de leite (600 g → R$ 8,97), Leite condensado (395 g → R$ 6,79), Chocolate em pó 50% (140 g → R$ 6,44).
```sql
select i.nome, ri.quantidade, round(ri.quantidade * ic.custo_por_unidade, 2) as custo
from receita r
join receita_ingrediente ri       on ri.receita_id = r.id
join ingrediente i                on i.id = ri.ingrediente_id
join v_ingrediente_custo_atual ic on ic.ingrediente_id = i.id
where r.nome = 'Brownie Recheado' and r.confeitaria_id = '00000000-0000-0000-0000-00000000000a'
order by ri.quantidade * ic.custo_por_unidade desc
limit 3;
```

**7.** R$ 10,91 (igual à `v_receita_custo` e à planilha).
```sql
select round(sum(ri.quantidade * ip.preco_embalagem / ip.qtd_embalagem), 2)
from receita r
join receita_ingrediente ri on ri.receita_id = r.id
join ingrediente_preco ip   on ip.ingrediente_id = ri.ingrediente_id
where r.nome = 'Beijinho' and r.confeitaria_id = '00000000-0000-0000-0000-00000000000a';
```
**A pegadinha:** com dois preços no histórico, o JOIN devolve **duas linhas** para o leite condensado e a soma conta o
ingrediente duas vezes. É exatamente por isso que a view usa `LATERAL ... order by vigente_desde desc limit 1`: pegar
**um** preço (o vigente) por ingrediente antes de somar.

**8.** Brigadeiro Tradicional 104,7% e Beijinho 120,1%.
```sql
select nome, round(markup_real * 100, 1) as markup_pct
from v_produto_preco
where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and markup_real < 1.3
order by markup_real;
```

**9.** Gás: 120,00 × 30% = R$ 36,00 (depois Energia 22,00, Internet 10,00, Aluguel 0,00; total 68,00).
```sql
select nome, valor_mensal, percentual_confeitaria, valor_mensal * percentual_confeitaria as parte
from custo_fixo
where confeitaria_id = '00000000-0000-0000-0000-00000000000a'
order by parte desc;
```

**10.** Custo total 1,74 → **1,79**; sugerido → **3,59**; lucro (preço 4,50) → **2,71**. Depois do `rollback`, volta a 1,74.
```sql
begin;
insert into ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
select confeitaria_id, id, 395, 8.50, now()
from ingrediente
where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Leite condensado';

select nome, round(custo_total, 2), round(preco_sugerido, 2), round(lucro_por_unidade, 2)
from v_produto_preco where nome = 'Brigadeiro de Ninho';
rollback;
```
Repare: não foi preciso "atualizar" nada no produto. O novo preço entrou no histórico, a view escolheu o mais recente e
todos os cálculos mudaram sozinhos — é o "fonte única da verdade" na prática.
