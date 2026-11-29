# Guia da apresentação — MaintOS

Para **explicar** o projeto, não para programar. Os trechos foram copiados dos arquivos do
repositório, na versão que está no ar (`main`, commit `e7aa7a5`, conferida em 29/11/2026).

**Como ler:** o número no começo de cada linha é o da linha no arquivo (não faz parte do
código). A tabela abaixo de cada trecho usa os mesmos números. Se o código mudar, os números mudam.

**Sumário**
1. [O projeto em um minuto](#1-o-projeto-em-um-minuto)
2. [Mapa do repositório](#2-mapa-do-repositório)
3. [Banco de dados](#3-banco-de-dados)
4. [Transação de fechar OS](#4-transação-de-fechar-os)
5. [Do clique ao COMMIT: passo a passo](#5-do-clique-ao-commit-passo-a-passo)
6. [Multiempresa e RLS](#6-multiempresa-e-rls)
7. [Autenticação e segurança](#7-autenticação-e-segurança)
8. [Deploy](#8-deploy)
9. [Números conferidos](#9-números-conferidos)
10. [Logins para a demo](#10-logins-para-a-demo)
11. [Respostas antigas que mudaram](#11-respostas-antigas-que-mudaram)

---

## 1. O projeto em um minuto

O MaintOS é um sistema de gestão de manutenção industrial (CMMS). O operador abre uma **ordem de
serviço (OS)** quando a máquina falha. O técnico assume, conserta e fecha a OS, informando as
peças usadas. O supervisor acompanha o estoque e os usuários. Todos veem os indicadores
(MTTR, MTBF, disponibilidade e custo). Várias empresas usam o mesmo sistema, e o banco não deixa
uma ver os dados da outra.

```
Navegador (HTML + JavaScript)
   │  HTTPS, JSON e o token JWT
   ▼
API Node.js + Express  (Render, Virginia)
   rota: valida a entrada  →  serviço: regra de negócio  →  db.js: conexão e empresa
   │  SQL com parâmetros, papel maintos_app
   ▼
PostgreSQL  (Neon, São Paulo)
   tabelas, triggers, função, procedure e RLS
```

| Perfil | O que pode fazer |
|---|---|
| OPERADOR | abrir OS |
| TECNICO | assumir OS e fechar as que ele mesmo assumiu |
| SUPERVISOR | abrir OS, fechar qualquer OS da empresa que já tenha sido assumida, cadastrar equipamentos e peças, dar entrada no estoque, ver alertas e gerenciar usuários |
| PLATAFORMA | aprovar ou recusar pedidos de acesso e ver a lista de empresas. **Não** vê OS, peças, equipamentos nem usuários das empresas |

Os três perfis de empresa veem OS, equipamentos, peças e indicadores, sempre só da própria empresa.

---

## 2. Mapa do repositório

### `database/`: o banco

Ordem de aplicação: 01, 02, 03, 05, 06. O 04 só tem consultas.

| Arquivo | O que tem |
|---|---|
| `01_schema.sql` | As 8 tabelas de negócio, com chaves e regras `CHECK`. **Apaga e recria as tabelas**: não rodar em produção |
| `02_triggers.sql` | As triggers `trg_estoque_minimo` e `trg_auditoria_os` |
| `03_procedures.sql` | A função `sp_kpis_equipamento` e a procedure `sp_entrada_estoque` |
| `04_consultas_bd2.sql` | As 3 consultas de BD2: MTTR acima da média (subconsulta), top 5 peças (JOIN, agregação e HAVING) e Pareto de causas (CTE e função de janela) |
| `05_usuarios_ativo.sql` | A coluna `ativo`: usuário é desativado, nunca apagado |
| `06_multiempresa.sql` | Empresas, `empresa_id`, RLS, o papel `maintos_app` e as funções de login e sessão. **Substitui as funções das duas triggers do 02** |
| `seed.js` | Dados fictícios das duas empresas. **Apaga e recria tudo**: não rodar perto da apresentação |

### `backend/`: a API

| Arquivo ou pasta | O que tem |
|---|---|
| `src/server.js` | Ponto de entrada: confere o papel do banco e liga o servidor |
| `src/app.js` | Monta o Express: cabeçalhos de segurança, páginas, limite de requisições e rotas |
| `src/config.js` | Lê e valida as variáveis de ambiente |
| `src/db.js` | **Único** arquivo que abre conexões. Garante a empresa certa em cada uma e faz `BEGIN`/`COMMIT`/`ROLLBACK` |
| `src/routes/` | Endereços da API (`/api/os`, `/api/pecas`...): conferem perfil e dados de entrada |
| `src/services/` | Regras de negócio. O principal é o `osService.js` (abrir, assumir e fechar OS) |
| `src/middlewares/` | `auth.js` (token e sessão), `perfil.js` (permissão), `erros.js` (respostas de erro) |
| `src/validacao.js`, `src/errors.js` | Validação dos campos e tipos de erro (400, 401, 403, 404, 409) |
| `src/consultasBd2.js` | Lê o `04_consultas_bd2.sql`: a API e o `psql` usam o mesmo SQL |
| `tests/` | 164 testes em 13 arquivos. Os de isolamento são `isolamento-*.test.js` e `contexto-*.test.js` |
| `.env.example` | Modelo das variáveis, sem segredos reais. O `.env` verdadeiro fica fora do git |

### `frontend/`: as telas

| Arquivo ou pasta | O que tem |
|---|---|
| `index.html`, `solicitar-acesso.html`, `privacidade.html` | Páginas públicas: landing, pedido de acesso e aviso de privacidade |
| `login.html`, `trocar-senha.html` | Login e troca obrigatória da senha temporária |
| `os.html`, `os-detalhe.html` | Lista de OS (onde se abre uma) e detalhe (onde se assume e se fecha) |
| `equipamentos.html`, `estoque.html`, `usuarios.html`, `dashboard.html` | Demais telas das empresas |
| `plataforma.html` | Painel do administrador da plataforma |
| `404.html` | Página não encontrada |
| `js/api.js` | Faz as chamadas à API e envia o token |
| `js/ui.js` | Peças comuns das telas: menu, painel lateral, mensagens e criação segura de elementos |
| `js/` (demais) | Um arquivo por tela que precisa de script. A lista de OS usa `os-lista.js` |
| `css/estilo.css` | Todo o visual |
| `fontes/`, `img/`, `vendor/` | Fontes, imagens e Chart.js, todos locais (sem CDN) |
| `scripts/copiar-vendor.js` | Copia o Chart.js para `vendor/` |

### Raiz, `docs/` e `.github/`

| Arquivo | O que tem |
|---|---|
| `render.yaml` | Configuração do deploy |
| `.github/workflows/ci.yml` | CI: banco descartável, testes, cobertura e SonarCloud |
| `.github/dependabot.yml` | PRs semanais de atualização de dependências |
| `sonar-project.properties` | Configuração do SonarCloud |
| `README.md`, `CLAUDE.md` | Visão geral com instruções de uso, e regras do projeto |
| `docs/estudo.md` | Resumo de cada etapa e perguntas de banca (veja também a [seção 11](#11-respostas-antigas-que-mudaram)) |
| `docs/qss-relatorio.md` | Relatório de qualidade e segurança |
| `docs/migracao-producao.md` | Roteiro da migração para multiempresa e como voltar atrás |
| `docs/capturas/` | Capturas de tela |

---

## 3. Banco de dados

**Em uma frase:** o banco não só guarda os dados, ele também aplica regras. `CHECK` barra valores
inválidos, triggers reagem a mudanças, a procedure dá entrada no estoque e a função calcula os
indicadores.

As 8 tabelas de negócio são `usuarios`, `equipamentos`, `pecas`, `ordens_servico`, `os_pecas`
(liga OS e peças, N:N), `movimentacoes`, `alertas_estoque` e `os_auditoria`. O multiempresa criou
mais 3: `empresas`, `usuarios_plataforma` e `solicitacoes_acesso`.

### 3.1 A tabela de peças

`database/01_schema.sql`, linhas 37 a 44:

```sql
37  CREATE TABLE pecas (
38      id           SERIAL PRIMARY KEY,
39      codigo       VARCHAR(20)   NOT NULL UNIQUE,
40      descricao    VARCHAR(150)  NOT NULL,
41      estoque      INTEGER       NOT NULL DEFAULT 0 CHECK (estoque >= 0),
42      estoque_min  INTEGER       NOT NULL DEFAULT 0 CHECK (estoque_min >= 0),
43      custo_unit   NUMERIC(10,2) NOT NULL CHECK (custo_unit >= 0)
44  );
```

| Linha | O que faz |
|---|---|
| 37 | Cria a tabela `pecas` |
| 38 | Número único da peça, gerado pelo banco. É a chave primária |
| 39 | Código obrigatório e sem repetição. O 06 trocou essa regra por "único **em cada empresa**" |
| 40 | Descrição obrigatória |
| 41 | Saldo, que começa em 0. O `CHECK` **impede estoque negativo**, mesmo que a API tenha um erro |
| 42 | Estoque mínimo, que também não pode ser negativo |
| 43 | Custo com 2 casas decimais. `NUMERIC` é exato; `FLOAT` poderia errar centavos |
| 44 | Fim da tabela |

### 3.2 Trigger `trg_estoque_minimo`: cria o alerta

Uma trigger tem duas partes: **quando** disparar e **o que** fazer.

**Quando:**

`database/02_triggers.sql`, linhas 21 a 24:

```sql
21  DROP TRIGGER IF EXISTS trg_estoque_minimo ON pecas;
22  CREATE TRIGGER trg_estoque_minimo
23      AFTER UPDATE OF estoque ON pecas
24      FOR EACH ROW EXECUTE FUNCTION fn_estoque_minimo();
```

| Linha | O que faz |
|---|---|
| 21 | Remove a versão anterior, para o script poder rodar de novo |
| 22 | Cria a trigger |
| 23 | Dispara **depois** de um `UPDATE` que inclua a coluna `estoque`. Cadastrar uma peça ou mudar só o mínimo não dispara |
| 24 | Roda a função uma vez para cada peça alterada |

**O que faz** (a versão em uso está no 06):

`database/06_multiempresa.sql`, linhas 197 a 203:

```sql
197  CREATE OR REPLACE FUNCTION fn_estoque_minimo() RETURNS trigger AS $$
198  BEGIN
199      IF NEW.estoque < NEW.estoque_min AND OLD.estoque >= OLD.estoque_min THEN
200          INSERT INTO alertas_estoque (empresa_id, peca_id) VALUES (NEW.empresa_id, NEW.id);
201      END IF;
202      RETURN NEW;
203  END $$ LANGUAGE plpgsql;
```

| Linha | O que faz |
|---|---|
| 197 | Cria ou substitui a função. `RETURNS trigger` indica que ela é usada por triggers |
| 198 | Início |
| 199 | A regra: agora está **abaixo** do mínimo (`NEW`) e antes **não estava** (`OLD`). O alerta só nasce quando o estoque **cruza** o mínimo |
| 200 | Grava o alerta na **mesma empresa** da peça |
| 201 | Fim do `IF` |
| 202 | Devolve a linha. Numa trigger `AFTER` esse valor é ignorado |
| 203 | Fim. A linguagem é PL/pgSQL |

**Exemplo com mínimo 6:** de 6 para 5, cria um alerta. De 5 para 4, não cria outro. Ficar
**igual** ao mínimo não gera alerta.

### 3.3 Trigger `trg_auditoria_os`: registra quem mudou o status

**Quando:**

`database/02_triggers.sql`, linhas 45 a 50:

```sql
45  DROP TRIGGER IF EXISTS trg_auditoria_os ON ordens_servico;
46  CREATE TRIGGER trg_auditoria_os
47      AFTER UPDATE OF status ON ordens_servico
48      FOR EACH ROW
49      WHEN (OLD.status IS DISTINCT FROM NEW.status)   -- só quando o status muda de fato
50      EXECUTE FUNCTION fn_auditoria_os();
```

| Linha | O que faz |
|---|---|
| 45 | Remove a versão anterior |
| 46 | Cria a trigger |
| 47 | Dispara depois de um `UPDATE` que inclua a coluna `status` |
| 48 | Uma vez para cada OS alterada |
| 49 | Só se o status **realmente mudou** |
| 50 | Chama a função de auditoria |

**O que faz** (a versão em uso está no 06):

`database/06_multiempresa.sql`, linhas 205 a 211:

```sql
205  CREATE OR REPLACE FUNCTION fn_auditoria_os() RETURNS trigger AS $$
206  BEGIN
207      INSERT INTO os_auditoria (empresa_id, os_id, status_de, status_para, usuario_id)
208      VALUES (NEW.empresa_id, NEW.id, OLD.status, NEW.status,
209              NULLIF(current_setting('app.usuario_id', true), '')::INTEGER);
210      RETURN NEW;
211  END $$ LANGUAGE plpgsql;
```

| Linha | O que faz |
|---|---|
| 205 | Cria ou substitui a função |
| 206 | Início |
| 207 | Grava na tabela de auditoria. A data é preenchida sozinha (`DEFAULT now()`) |
| 208 | Guarda a empresa, a OS, o status **anterior** e o **novo** |
| 209 | Lê da conexão **quem está logado**. O `true` evita erro se o valor não existir. Se ele estiver vazio, `NULLIF` o transforma em nulo. `::INTEGER` converte para número |
| 210 | Devolve a linha (ignorada numa trigger `AFTER`) |
| 211 | Fim |

**Cuidado na apresentação:** **abrir** uma OS é um `INSERT`, então não gera linha na auditoria. A
tela mostra a abertura usando os dados da própria OS. As OS do seed também não têm auditoria,
porque já foram inseridas com o status final.

### 3.4 Procedure `sp_entrada_estoque(p_peca_id, p_qtd, p_usuario_id)`

A API a chama com `CALL` quando o **supervisor** dá entrada no estoque
(`entradaEstoque`, em `backend/src/services/pecaService.js`).

**Primeira parte: conferir e somar**

`database/03_procedures.sql`, linhas 134 a 145:

```sql
134      IF p_qtd IS NULL OR p_qtd <= 0 THEN
135          RAISE EXCEPTION 'Quantidade de entrada deve ser maior que zero (recebido: %)', p_qtd;
136      END IF;
137
138      UPDATE pecas
139         SET estoque = estoque + p_qtd
140       WHERE id = p_peca_id
141      RETURNING estoque, estoque_min INTO v_estoque, v_estoque_min;
142
143      IF NOT FOUND THEN
144          RAISE EXCEPTION 'Peça % não encontrada', p_peca_id;
145      END IF;
```

| Linha | O que faz |
|---|---|
| 134 | A quantidade está vazia, é zero ou é negativa? |
| 135 | Então para com um erro e mostra o valor recebido |
| 136 | Fim do `IF` |
| 137 | Linha em branco |
| 138 | Vai alterar a tabela `pecas` |
| 139 | Soma a quantidade ao saldo |
| 140 | Só na peça informada |
| 141 | Guarda o saldo novo e o mínimo em variáveis, sem precisar de outra consulta |
| 142 | Linha em branco |
| 143 | Nenhuma peça foi alterada? |
| 144 | Então ela não existe **ou é de outra empresa** (a RLS a esconde): erro |
| 145 | Fim do `IF` |

**Segunda parte: registrar e resolver o alerta**

`database/03_procedures.sql`, linhas 147 a 157:

```sql
147      -- usuario_id inválido é barrado pela FK de movimentacoes
148      INSERT INTO movimentacoes (peca_id, tipo, qtd, usuario_id)
149      VALUES (p_peca_id, 'ENTRADA', p_qtd, p_usuario_id);
150
151      IF v_estoque >= v_estoque_min THEN
152          UPDATE alertas_estoque
153             SET resolvido = TRUE
154           WHERE peca_id = p_peca_id
155             AND NOT resolvido;
156      END IF;
157  END $$;
```

| Linha | O que faz |
|---|---|
| 147 | Comentário: a chave estrangeira recusa um usuário inválido |
| 148 | Grava no histórico de movimentações |
| 149 | Tipo `ENTRADA`, com a peça, a quantidade e quem fez |
| 150 | Linha em branco |
| 151 | O saldo chegou ao mínimo (maior **ou igual**)? |
| 152 | Se sim, vai alterar os alertas |
| 153 | Marca como resolvido |
| 154 | Só os alertas dessa peça |
| 155 | E só os que ainda estavam pendentes |
| 156 | Fim do `IF`. Se a entrada não chegar ao mínimo, o alerta continua pendente |
| 157 | Fim. Não há `COMMIT`: quem decide é a transação da API |

### 3.5 Função `sp_kpis_equipamento(data_ini, data_fim [, custo_hora])`

**Por que é função e não procedure?** Porque devolve uma **tabela**, usada num `SELECT`. Isso uma
procedure não faz. O prefixo `sp_` vem do enunciado.

**O que conta como falha:**

`database/03_procedures.sql`, linhas 53 a 60:

```sql
53      WITH falhas AS (            -- reparo de cada OS corretiva fechada no período
54          SELECT os.equipamento_id,
55                 EXTRACT(EPOCH FROM (os.fechada_em - os.aberta_em)) / 3600 AS reparo_h
56            FROM ordens_servico os
57           WHERE os.tipo   = 'CORRETIVA'
58             AND os.status = 'FECHADA'
59             AND os.aberta_em >= v_ini AND os.aberta_em < v_fim
60      ),
```

| Linha | O que faz |
|---|---|
| 53 | Começa uma CTE, uma "tabela temporária" que só existe nesta consulta, chamada `falhas` |
| 54 | Pega o equipamento |
| 55 | Calcula as horas entre **abrir e fechar** a OS. `EPOCH` dá segundos, e dividir por 3600 dá horas |
| 56 | Lê as ordens de serviço |
| 57 | Só **corretivas**: preventiva não é falha |
| 58 | Só **fechadas** |
| 59 | Só as **abertas** dentro do período. O dia final entra inteiro |
| 60 | Fim da CTE |

**O cálculo final:**

`database/03_procedures.sql`, linhas 82 a 101:

```sql
 82      base AS (
 83          SELECT e.id, e.tag, e.nome, e.linha,
 84                 COALESCE(rf.n, 0) AS n,
 85                 rf.reparo_total_h / NULLIF(rf.n, 0) AS mttr,
 86                 GREATEST(v_periodo_h - COALESCE(rf.reparo_total_h, 0), 0)
 87                     / NULLIF(rf.n, 0) AS mtbf,
 88                 COALESCE(c.valor, 0) AS custo
 89            FROM equipamentos e
 90            LEFT JOIN resumo_falhas rf ON rf.equipamento_id = e.id
 91            LEFT JOIN custos        c  ON c.equipamento_id  = e.id
 92      )
 93      SELECT b.id, b.tag, b.nome, b.linha, b.n,
 94             ROUND(b.mttr, 2),
 95             ROUND(b.mtbf, 2),
 96             CASE WHEN b.n = 0 THEN 100.00
 97                  ELSE ROUND(b.mtbf / NULLIF(b.mtbf + b.mttr, 0) * 100, 2)
 98             END,
 99             ROUND(b.custo, 2)
100        FROM base b
101       ORDER BY b.tag;
```

| Linha | O que faz |
|---|---|
| 82 | Começa a CTE `base` |
| 83 | Dados do equipamento |
| 84 | Número de falhas. Sem falhas, `COALESCE` troca o nulo por 0 |
| 85 | **MTTR** = total de horas de reparo ÷ falhas. O `NULLIF` evita dividir por zero |
| 86 | Para o MTBF: horas do período − horas em reparo. O `GREATEST` não deixa ficar negativo |
| 87 | **MTBF** = esse resultado ÷ falhas |
| 88 | Custo, ou 0 se não houver |
| 89 | Parte de **todos** os equipamentos |
| 90 | `LEFT JOIN`: equipamento sem falha também aparece |
| 91 | O mesmo para os custos |
| 92 | Fim da CTE |
| 93 | Começa o resultado: dados do equipamento e número de falhas |
| 94 | MTTR com 2 casas |
| 95 | MTBF com 2 casas |
| 96 | Sem falhas, a disponibilidade é 100% |
| 97 | Com falhas, **disponibilidade = MTBF ÷ (MTBF + MTTR) × 100** |
| 98 | Fim do `CASE` |
| 99 | Custo com 2 casas |
| 100 | Lê a CTE `base` |
| 101 | Ordena pela tag |

**Custo** = peças (quantidade × custo na época) + horas do técnico × R$ 80,00. Entram as
corretivas **e as preventivas** fechadas que foram abertas no período. O valor da hora é o
terceiro parâmetro, opcional. As horas do período são corridas (24 h por dia), sem turnos.

**Não confunda:** o MTTR usa o tempo **parado** (da abertura ao fechamento). O custo usa as
**horas trabalhadas** que o técnico informou.

---

## 4. Transação de fechar OS

**Em uma frase:** baixar as peças, registrar as saídas, fechar a OS e atualizar o equipamento é
**tudo ou nada**.

O arquivo é `backend/src/services/osService.js`, exceto no 4.6.

### 4.1 Travar e conferir

`backend/src/services/osService.js`, linhas 117 a 127:

```js
117    try {
118      await transacao(async (client) => {
119        const os = await travarOs(client, id);
120        exigirStatus(os, ['EM_ANDAMENTO', 'AGUARDANDO_PECA'], 'fechar');
121        if (usuario.perfil === 'TECNICO' && os.tecnico_id !== usuario.id) {
122          throw new ErroProibido('Só o técnico que assumiu a OS (ou um supervisor) pode fechá-la');
123        }
124
125        // trava o equipamento: dois fechamentos de OS do mesmo equipamento ficam em fila,
126        // e o segundo já enxerga o primeiro como FECHADA na verificação do passo 4
127        await client.query('SELECT id FROM equipamentos WHERE id = $1 FOR UPDATE', [os.equipamento_id]);
```

| Linha | O que faz |
|---|---|
| 117 | Tenta executar. Se der erro, vai para o `catch` (4.5) |
| 118 | Abre a transação. Todos os comandos usam `client`, a **mesma conexão** |
| 119 | Lê a OS com `FOR UPDATE`: quem mais quiser travar ou alterar essa OS **espera na fila** |
| 120 | Só fecha se ela estiver em andamento ou aguardando peça. Senão, 409 |
| 121 | É técnico, mas não foi quem assumiu a OS? |
| 122 | Então recusa com 403. O supervisor pode fechar |
| 123 | Fim do `if` |
| 124 | Linha em branco |
| 125-126 | Comentário: por que travar também o equipamento |
| 127 | Trava o equipamento. Dois fechamentos da mesma máquina ficam em fila |

Antes disso, a linha 115 ordena as peças por id. Assim, dois fechamentos travam as peças **na
mesma ordem**, sem um esperar pelo outro em círculo por causa delas (*deadlock*).

### 4.2 Baixar uma peça sem deixar o estoque negativo

`backend/src/services/osService.js`, linhas 86 a 102:

```js
 86  async function baixarPeca(client, { pecaId, qtd }) {
 87    const r = await client.query(
 88      `UPDATE pecas SET estoque = estoque - $1
 89        WHERE id = $2 AND estoque >= $1
 90       RETURNING custo_unit`,
 91      [qtd, pecaId],
 92    );
 93    if (r.rowCount) return r.rows[0].custo_unit;
 94
 95    const { rows } = await client.query('SELECT codigo, estoque FROM pecas WHERE id = $1', [pecaId]);
 96    if (!rows.length) throw new ErroNaoEncontrado(`Peça ${pecaId} não encontrada`);
 97    throw new ErroConflito(
 98      'ESTOQUE_INSUFICIENTE',
 99      `Estoque insuficiente da peça ${rows[0].codigo}: solicitado ${qtd}, disponível ${rows[0].estoque}`,
100      { pecaId, codigo: rows[0].codigo, solicitado: qtd, disponivel: rows[0].estoque },
101    );
102  }
```

| Linha | O que faz |
|---|---|
| 86 | Recebe a conexão da transação, a peça e a quantidade |
| 87 | Envia o comando ao banco |
| 88 | Diminui o estoque |
| 89 | Só se a peça existir **e tiver saldo**. Conferir e baixar no **mesmo comando** evita que duas pessoas usem a última peça |
| 90 | Devolve o custo atual da peça |
| 91 | Valores de `$1` e `$2`. Vão **separados do SQL**, o que protege contra SQL injection |
| 92 | Fim do comando |
| 93 | Deu certo? Devolve o custo e termina |
| 94 | Linha em branco |
| 95 | Nada foi alterado: busca a peça para descobrir o motivo |
| 96 | Não existe (ou é de outra empresa): 404 |
| 97 | Existe, mas falta estoque: erro 409 |
| 98 | Código do erro, usado pela tela e pelo `catch` |
| 99 | Mensagem com o que foi pedido e o que há em estoque |
| 100 | Os mesmos dados, para a tela destacar a peça |
| 101-102 | Fim do erro e da função |

### 4.3 Registrar cada peça usada

`backend/src/services/osService.js`, linhas 129 a 140:

```js
129        for (const peca of pecasOrdenadas) {
130          const custoUnit = await baixarPeca(client, peca);
131          await client.query(
132            'INSERT INTO os_pecas (os_id, peca_id, qtd, custo_unit) VALUES ($1, $2, $3, $4)',
133            [id, peca.pecaId, peca.qtd, custoUnit],
134          );
135          await client.query(
136            `INSERT INTO movimentacoes (peca_id, tipo, qtd, os_id, usuario_id)
137             VALUES ($1, 'SAIDA', $2, $3, $4)`,
138            [peca.pecaId, peca.qtd, id, usuario.id],
139          );
140        }
```

| Linha | O que faz |
|---|---|
| 129 | Repete para cada peça |
| 130 | Baixa o estoque (4.2) e guarda o custo. Se o estoque cruzar o mínimo, `trg_estoque_minimo` **dispara aqui** |
| 131 | Próximo comando, na mesma conexão |
| 132 | Liga a peça à OS e guarda o **custo do momento**. Se o preço mudar depois, o custo desta OS não muda |
| 133 | Valores dos parâmetros |
| 134 | Fim do comando |
| 135 | Próximo comando |
| 136 | Grava no histórico de movimentações |
| 137 | Tipo `SAIDA`, sempre ligada à OS e ao usuário |
| 138 | Valores dos parâmetros |
| 139 | Fim do comando |
| 140 | Próxima peça |

### 4.4 Fechar a OS e liberar o equipamento

`backend/src/services/osService.js`, linhas 142 a 157:

```js
142        await client.query(
143          `UPDATE ordens_servico
144              SET status = 'FECHADA', fechada_em = now(), horas = $1, causa = $2, solucao = $3
145            WHERE id = $4`,
146          [horas, causa, solucao, id],
147        );
148
149        await client.query(
150          `UPDATE equipamentos SET status = 'OPERANDO'
151            WHERE id = $1
152              AND NOT EXISTS (SELECT 1 FROM ordens_servico
153                               WHERE equipamento_id = $1 AND id <> $2
154                                 AND status IN ('ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO_PECA'))`,
155          [os.equipamento_id, id],
156        );
157      });
```

| Linha | O que faz |
|---|---|
| 142 | Próximo comando, na mesma conexão |
| 143 | Vai alterar a OS |
| 144 | Muda para FECHADA e grava a hora, as horas trabalhadas, a causa e a solução. `trg_auditoria_os` **dispara aqui** |
| 145 | Só nesta OS |
| 146 | Valores dos parâmetros |
| 147 | Fim do comando |
| 148 | Linha em branco |
| 149 | Próximo comando |
| 150 | Equipamento volta a OPERANDO... |
| 151 | ...só o equipamento desta OS... |
| 152 | ...e só se **não existir** |
| 153 | outra OS da mesma máquina (`<>` significa "diferente") |
| 154 | que ainda esteja pendente |
| 155 | Valores: o equipamento e esta OS |
| 156 | Fim do comando |
| 157 | Fim da função. Se não houve erro, `transacao()` faz o **COMMIT** |

### 4.5 Se faltar estoque

`backend/src/services/osService.js`, linhas 158 a 170:

```js
158    } catch (erro) {
159      if (erro.codigo === 'ESTOQUE_INSUFICIENTE') {
160        await transacao((client) => client.query(
161          `UPDATE ordens_servico SET status = 'AGUARDANDO_PECA'
162            WHERE id = $1 AND status = 'EM_ANDAMENTO'`,
163          [id],
164        ));
165      }
166      throw erro;
167    }
168
169    return buscarOs(id);
170  }
```

| Linha | O que faz |
|---|---|
| 158 | Chega aqui com erro. Se ele aconteceu durante o fechamento, `transacao()` **já fez o ROLLBACK** |
| 159 | O problema foi falta de estoque? |
| 160 | Então abre uma **segunda transação**, separada |
| 161 | Muda a OS para AGUARDANDO_PECA |
| 162 | Só se ela ainda estiver em andamento. Se já estava aguardando, nada muda |
| 163 | Valor do parâmetro |
| 164-165 | Fim da transação e do `if` |
| 166 | Repassa o erro. A API responde 409 |
| 167 | Fim do `catch` |
| 168 | Linha em branco |
| 169 | Se deu certo, busca a OS atualizada e a devolve |
| 170 | Fim da função |

**Por que duas transações?** O ROLLBACK da primeira desfaz **tudo**, até uma mudança de status.
Para guardar "aguardando peça", é preciso outra transação. Outros erros, como peça inexistente,
não mudam o status.

**Exemplo:** a OS pede a peça A, que tem saldo, e a B, que não tem. A baixa da A é desfeita. Se
essa baixa tinha criado um alerta, ele também some.

### 4.6 Quem faz o BEGIN, o COMMIT e o ROLLBACK

`backend/src/db.js`, linhas 132 a 148:

```js
132  export function transacao(fn) {
133    return comConexao(async (client) => {
134      await client.query('BEGIN');
135      try {
136        const resultado = await fn(client);
137        await client.query('COMMIT');
138        return resultado;
139      } catch (erro) {
140        try {
141          await client.query('ROLLBACK');
142        } catch {
143          erro.descartarConexao = true; // não deu para fechar a transação: conexão fora
144        }
145        throw erro;
146      }
147    });
148  }
```

| Linha | O que faz |
|---|---|
| 132 | Recebe `fn`, a função com os comandos da transação |
| 133 | Pega **uma** conexão, já com a empresa e o usuário certos (6.4 e 6.5) |
| 134 | `BEGIN`: começa a transação |
| 135 | Tenta... |
| 136 | ...executar os comandos... |
| 137 | ...e confirmar com `COMMIT`. Os outros só veem as mudanças a partir daqui |
| 138 | Devolve o resultado |
| 139 | Se algo falhar... |
| 140 | ...tenta... |
| 141 | ...desfazer com `ROLLBACK` |
| 142 | Se até o `ROLLBACK` falhar... |
| 143 | ...marca a conexão para ser **descartada** |
| 144 | Fim dessa segunda tentativa |
| 145 | Repassa o erro original |
| 146-148 | Fim dos blocos |

**ACID, se perguntarem:**
- **Atomicidade:** `COMMIT` ou `ROLLBACK`, sem meio-termo.
- **Consistência:** os `CHECK`, as chaves e as regras da API.
- **Isolamento:** o nível é o padrão do PostgreSQL (`READ COMMITTED`). O `FOR UPDATE` e a baixa
  condicional protegem quando há acessos simultâneos.
- **Durabilidade:** depois do `COMMIT`, o PostgreSQL preserva os dados mesmo se o servidor cair.

---

## 5. Do clique ao COMMIT: passo a passo

**Cenário:** o técnico já assumiu a OS, que está EM_ANDAMENTO, e vai fechá-la com uma peça.

### No navegador

| # | O que acontece | Função ou trecho | Arquivo |
|---|---|---|---|
| 1 | A tela mostra "Fechar OS" só para quem pode. É só conforto: quem garante a permissão é a API | `renderAcoes()` | `frontend/js/os-detalhe.js` |
| 2 | O técnico clica em **Fechar OS**. A tela busca as peças (`GET /api/pecas`), se ainda não as tiver, e abre o painel lateral | evento `click` do `#botao-fechar` e `criarDrawer()` | `os-detalhe.js` e `frontend/js/ui.js` |
| 3 | Ele preenche causa, solução e horas e clica em **+ Adicionar peça** | `adicionarLinhaPeca()` | `os-detalhe.js` |
| 4 | Ele clica no **Fechar OS** do painel. O formulário é lido e conferido, e o botão é desativado para evitar clique duplo | evento `submit` do `#form-fechar`, `lerFormulario()` e `validar()` | `os-detalhe.js` |
| 5 | Os dados vão em JSON para `POST /api/os/:id/fechar`, com o token no cabeçalho `Authorization` | `api.post()` e `requisicao()` | `frontend/js/api.js` |

### Na API, antes da transação

| # | O que acontece | Função ou trecho | Arquivo |
|---|---|---|---|
| 6 | A requisição passa pelos cabeçalhos de segurança, pela leitura do JSON (até 100 kB) e pelo limite de 300 a cada 15 min | `criarApp()` | `backend/src/app.js` |
| 7 | A assinatura e a validade do token são conferidas | `autenticar`, que chama `lerToken()` | `backend/src/middlewares/auth.js` |
| 8 | O banco confere se o usuário e a empresa estão ativos e grava a empresa e o usuário na conexão, **na mesma viagem** | `abrirSessao()` e `fn_sessao` | `backend/src/db.js` e `database/06_multiempresa.sql` |
| 9 | A empresa e o usuário passam a acompanhar **esta requisição** | `comContexto()` | `db.js` |
| 10 | O perfil é conferido: TECNICO ou SUPERVISOR. Senão, 403 | `exigirPerfil()` | `backend/src/middlewares/perfil.js` |
| 11 | Todos os dados são validados de novo, porque o navegador pode ser burlado. Se houver erro, 400 | rota `POST /:id/fechar` e `criarValidador()` | `backend/src/routes/os.js` e `backend/src/validacao.js` |
| 12 | A rota chama a regra de negócio, que ordena as peças | `fecharOs()` | `backend/src/services/osService.js` |

### Na transação

| # | O que acontece | Função ou trecho | Arquivo |
|---|---|---|---|
| 13 | Uma conexão é reservada. Se a empresa ou o usuário gravado nela for outro, é regravado **antes** do `BEGIN` | `transacao()`, `comConexao()` e `garantirContexto()` | `db.js` |
| 14 | **`BEGIN`** | `transacao()` | `db.js` |
| 15 | A OS é travada. Status e técnico são conferidos | `travarOs()`, `exigirStatus()` e a conferência do técnico em `fecharOs()` | `osService.js` |
| 16 | O equipamento é travado | `fecharOs()` | `osService.js` |
| 17 | O estoque é baixado, se houver saldo. Se ele cruzar o mínimo, a trigger cria o alerta | `baixarPeca()`, `trg_estoque_minimo` e `fn_estoque_minimo()` | `osService.js`, `02_triggers.sql` e `06_multiempresa.sql` |
| 18 | A peça é gravada em `os_pecas`, e a SAIDA, em `movimentacoes` | `fecharOs()` | `osService.js` |
| 19 | A OS passa a FECHADA. A trigger registra EM_ANDAMENTO → FECHADA e quem fez | `fecharOs()`, `trg_auditoria_os` e `fn_auditoria_os()` | `osService.js`, `02_triggers.sql` e `06_multiempresa.sql` |
| 20 | O equipamento volta a OPERANDO, se não houver outra OS pendente | `fecharOs()` | `osService.js` |
| 21 | **`COMMIT`**: tudo fica gravado, as travas são soltas e a conexão volta ao pool | `transacao()` e `comConexao()` | `db.js` |

### Depois do COMMIT

A API busca a OS atualizada (`buscarOs()`) e responde 200. A tela fecha o painel, recarrega a OS
(`carregarOs()`) e mostra a mensagem de sucesso.

**Se faltar estoque no passo 17:** ocorre o `ROLLBACK`, e uma segunda transação muda a OS para
AGUARDANDO_PECA. A trigger de auditoria registra essa mudança. `tratarErros()`
(`backend/src/middlewares/erros.js`) responde 409. Na tela, `mostrarFaltaDeEstoque()` destaca a
peça, e `recarregarAposErro()` atualiza a OS. Depois da entrada no estoque, dá para fechar.

**Viagens ao banco:** o `POST` faz 8, mais 3 por peça: **11 com uma peça**. Cada conexão que
estava com outra empresa ou outro usuário pode somar mais uma. As triggers não somam viagens,
porque rodam dentro do banco. Cada viagem leva cerca de 110 ms, então o fechamento pode levar mais
de 1 segundo. Isso é uma **estimativa**: o fechamento não foi medido em produção.

---

## 6. Multiempresa e RLS

**Em uma frase:** toda linha das tabelas de negócio tem uma empresa, e o **próprio PostgreSQL**
(*Row-Level Security*) só mostra e só deixa gravar as linhas da empresa logada.

**Por que não só um `WHERE empresa_id = ...` no código?** Porque bastaria esquecer uma vez para
vazar dados. Com RLS, se faltar a empresa, as tabelas de negócio não mostram **nada**.

### 6.1 Empresa automática e chaves compostas

`database/06_multiempresa.sql`, linhas 136 a 140:

```sql
136          EXECUTE format('ALTER TABLE %I ALTER COLUMN empresa_id SET NOT NULL', v_tabela);
137          EXECUTE format($f$ALTER TABLE %I ALTER COLUMN empresa_id
138                            SET DEFAULT NULLIF(current_setting('app.empresa_id', true), '')::INTEGER$f$, v_tabela);
139          PERFORM pg_temp.criar_constraint(v_tabela::regclass, v_tabela || '_empresa_fk',
140                                           'FOREIGN KEY (empresa_id) REFERENCES empresas(id)');
```

Esse trecho se repete para cada uma das 8 tabelas (a variável é `v_tabela`).

| Linha | O que faz |
|---|---|
| 136 | Torna a empresa **obrigatória**. O `%I` é trocado pelo nome da tabela |
| 137 | Começa a definir o valor padrão de `empresa_id` |
| 138 | O padrão é a **empresa gravada na conexão**. Por isso os `INSERT` da API não precisam informá-la |
| 139 | Cria uma chave estrangeira, se ela ainda não existir |
| 140 | A chave liga `empresa_id` à tabela `empresas` |

`database/06_multiempresa.sql`, linha 171:

```sql
171  SELECT pg_temp.criar_constraint('ordens_servico',  'os_equipamento_fk',  'FOREIGN KEY (empresa_id, equipamento_id) REFERENCES equipamentos (empresa_id, id)');
```

| Linha | O que faz |
|---|---|
| 171 | Cria a chave que compara **empresa e equipamento juntos**. Assim, uma OS da empresa A não pode apontar para um equipamento da B. Nem o dono das tabelas, que ignora a RLS, consegue |

### 6.2 A política que separa as empresas

`database/06_multiempresa.sql`, linhas 242 a 253:

```sql
242      FOREACH v_tabela IN ARRAY ARRAY['usuarios', 'equipamentos', 'pecas', 'ordens_servico',
243                                      'os_pecas', 'movimentacoes', 'alertas_estoque', 'os_auditoria']
244      LOOP
245          EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_tabela);
246          EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_tabela);
247          EXECUTE format('DROP POLICY IF EXISTS isolamento_empresa ON %I', v_tabela);
248          -- USING filtra o que se lê, altera e apaga; WITH CHECK barra gravar linha de outra empresa
249          EXECUTE format($p$CREATE POLICY isolamento_empresa ON %I
250                             USING      (empresa_id = NULLIF(current_setting('app.empresa_id', true), '')::INTEGER)
251                             WITH CHECK (empresa_id = NULLIF(current_setting('app.empresa_id', true), '')::INTEGER)$p$,
252                         v_tabela);
253      END LOOP;
```

| Linha | O que faz |
|---|---|
| 242-243 | Percorre as 8 tabelas de negócio |
| 244 | Começa a repetição |
| 245 | Liga a RLS na tabela |
| 246 | `FORCE`: vale também para o dono da tabela. Papéis com `BYPASSRLS` e superusuários continuam ignorando a RLS, e por isso a API não usa nenhum deles |
| 247 | Remove a política anterior, para o script poder rodar de novo |
| 248 | Comentário: a diferença entre `USING` e `WITH CHECK` |
| 249 | Cria a política |
| 250 | `USING`: só dá para **ler, alterar ou apagar** linhas da empresa gravada na conexão. A API nem tem permissão para apagar |
| 251 | `WITH CHECK`: só dá para **gravar** linhas dessa mesma empresa |
| 252 | Nome da tabela que entra no lugar do `%I` |
| 253 | Próxima tabela |

**Por que isso falha de forma segura?** Sem empresa na conexão, o valor fica nulo. Comparar com
nulo nunca dá verdadeiro, então nenhuma linha aparece.

**Por que 404 e não 403?** Para a empresa A, a OS da B não existe. Um 403 revelaria que ela existe.

### 6.3 De onde vem a empresa: `fn_sessao`

A função roda no início de toda requisição autenticada. Ela começa **limpando** o contexto:

`database/06_multiempresa.sql`, linhas 318 a 320:

```sql
318      PERFORM set_config('app.empresa_id', '', false),
319              set_config('app.usuario_id', '', false),
320              set_config('app.plataforma', '', false);
```

| Linha | O que faz |
|---|---|
| 318 | Apaga a empresa anterior. O `false` faz o valor valer para a **sessão**, e não só para a transação |
| 319 | Apaga o usuário anterior |
| 320 | Apaga a marca de administrador da plataforma |

Depois, para um usuário de empresa:

`database/06_multiempresa.sql`, linhas 330 a 340:

```sql
330      ELSE
331          RETURN QUERY
332              SELECT u.nome, u.perfil, u.trocar_senha, u.empresa_id, e.nome
333                FROM usuarios u JOIN empresas e ON e.id = u.empresa_id
334               WHERE u.id = p_usuario_id AND u.empresa_id = p_empresa_id AND u.ativo AND e.ativa;
335          IF FOUND THEN
336              PERFORM set_config('app.empresa_id', p_empresa_id::TEXT, false),
337                      set_config('app.usuario_id', p_usuario_id::TEXT, false);
338          END IF;
339      END IF;
340  END $$;
```

| Linha | O que faz |
|---|---|
| 330 | Caso normal: não é o administrador da plataforma |
| 331 | Devolve o resultado da consulta à API |
| 332 | Nome, perfil, se precisa trocar a senha e a empresa |
| 333 | Junta o usuário à empresa dele |
| 334 | Confere tudo: o usuário **é dessa empresa**, e ambos estão **ativos** |
| 335 | Encontrou? |
| 336 | Só então grava a empresa na conexão |
| 337 | E também o usuário, que a auditoria lê |
| 338-339 | Fim dos dois `IF`. Se não encontrou, o contexto fica vazio, e a API responde 401 |
| 340 | Fim da função |

`fn_sessao` é `SECURITY DEFINER`: roda com os direitos do dono, que ignora a RLS. Ela precisa
disso porque confere o usuário **antes** de a empresa estar definida. Só faz essa tarefa, e só o
`maintos_app` (além do dono) pode executá-la. `fn_login`, `fn_aprovar_solicitacao` e a função do
e-mail único também são `SECURITY DEFINER`, pelo mesmo motivo: precisam ver além de uma empresa.

### 6.4 Conferir a conexão antes de usar

As conexões são reaproveitadas por várias requisições. Esta função evita que uma herde a empresa
da outra:

`backend/src/db.js`, linhas 93 a 104:

```js
 93  async function garantirContexto(client, desejado) {
 94    const gravado = client[CONTEXTO_GRAVADO];
 95    if (gravado && mesmoContexto(gravado, desejado)) return;
 96    client[CONTEXTO_GRAVADO] = undefined; // desconhecido até a confirmação
 97    await client.query(
 98      `SELECT set_config('app.empresa_id', $1, false),
 99              set_config('app.usuario_id', $2, false),
100              set_config('app.plataforma', $3, false)`,
101      [comoTexto(desejado.empresaId), comoTexto(desejado.usuarioId), desejado.plataforma ? 'on' : ''],
102    );
103    client[CONTEXTO_GRAVADO] = desejado;
104  }
```

| Linha | O que faz |
|---|---|
| 93 | Recebe a conexão e o contexto **desta** requisição (empresa, usuário e plataforma) |
| 94 | Vê qual contexto a API marcou nessa conexão |
| 95 | Se for o mesmo, não precisa fazer nada, e economiza uma viagem |
| 96 | Se for outro, marca como "desconhecido" até o banco confirmar |
| 97 | Envia o comando ao banco |
| 98 | Grava a empresa, ou vazio se não houver login |
| 99 | Grava o usuário |
| 100 | Grava a marca da plataforma |
| 101 | Valores dos parâmetros |
| 102 | Fim do comando |
| 103 | O banco confirmou: guarda o novo contexto na marcação |
| 104 | Fim da função |

### 6.5 Pegar e devolver a conexão

`backend/src/db.js`, linhas 111 a 123:

```js
111  async function comConexao(fn, contexto = contextoAtual()) {
112    const client = await pool.connect();
113    let descartar = false;
114    try {
115      await garantirContexto(client, contexto);
116      return await fn(client);
117    } catch (erro) {
118      descartar = client[CONTEXTO_GRAVADO] === undefined || erro.descartarConexao === true;
119      throw erro;
120    } finally {
121      client.release(descartar || undefined);
122    }
123  }
```

| Linha | O que faz |
|---|---|
| 111 | Guarda o contexto **desta requisição** antes de esperar por uma conexão. Ele vem do `AsyncLocalStorage`, que separa requisições simultâneas |
| 112 | Pega uma conexão. Se todas estiverem ocupadas, espera |
| 113 | A princípio, ela poderá ser reaproveitada |
| 114 | Tenta... |
| 115 | ...conferir o contexto (6.4)... |
| 116 | ...e só depois executar a consulta |
| 117 | Se algo der errado... |
| 118 | ...descarta a conexão se o contexto for desconhecido ou se o `ROLLBACK` falhou |
| 119 | Repassa o erro |
| 120 | Com ou sem erro... |
| 121 | ...devolve a conexão ao pool ou a fecha, se o estado dela for incerto |
| 122-123 | Fim dos blocos |

**O que dizer:** a conexão **não é limpa ao ser devolvida**. Ela é conferida **antes de cada
uso**, e o contexto é regravado se for diferente.

**Como foi provado:**
- **Pool de 1:** todos dividem a mesma conexão, o pior caso (`contexto-pool1.test.js`).
- **Pool de 3:** 96 requisições simultâneas, além de escritas e falhas provocadas
  (`contexto-concorrencia.test.js`).
- **Falhas de propósito:** 7 erros foram colocados no código à mão, um por vez, e os testes
  detectaram os 7.

### 6.6 As travas que protegem a RLS

**A API não liga com um papel que ignora a RLS:**

`backend/src/db.js`, linhas 152 a 159:

```js
152  export async function verificarPapelSemBypass(conexao = pool) {
153    const { rows } = await conexao.query(
154      'SELECT current_user AS papel, rolsuper OR rolbypassrls AS ignora_rls FROM pg_roles WHERE rolname = current_user',
155    );
156    if (rows[0].ignora_rls) {
157      throw new Error(`O papel ${rows[0].papel} ignora a Row-Level Security. Use o maintos_app no DATABASE_URL.`);
158    }
159  }
```

| Linha | O que faz |
|---|---|
| 152 | Função chamada antes de o servidor ligar |
| 153 | Faz uma pergunta ao banco |
| 154 | Quem sou eu? Sou superusuário ou posso ignorar a RLS (`BYPASSRLS`)? |
| 155 | Fim da consulta |
| 156 | Se posso ignorar... |
| 157 | ...dá erro, e a API **não sobe** |
| 158-159 | Fim dos blocos |

**O papel da API só tem as permissões necessárias:**

`database/06_multiempresa.sql`, linhas 391 a 395:

```sql
391  GRANT SELECT, INSERT, UPDATE ON usuarios, equipamentos, pecas, ordens_servico, os_pecas,
392                                  movimentacoes, alertas_estoque, os_auditoria TO maintos_app;
393  GRANT SELECT ON empresas TO maintos_app;
394  GRANT SELECT, INSERT, UPDATE ON solicitacoes_acesso TO maintos_app;
395  GRANT SELECT, UPDATE ON usuarios_plataforma TO maintos_app;
```

| Linha | O que faz |
|---|---|
| 391-392 | Nas 8 tabelas, pode ler, inserir e alterar. **Não pode apagar** (`DELETE`) |
| 393 | Nas empresas, só pode ler, e a RLS filtra o resultado. Empresa nova nasce pela função de aprovação |
| 394 | Nos pedidos de acesso, pode ler, criar e alterar. A RLS só deixa o PLATAFORMA ler e decidir |
| 395 | Nos administradores, pode ler e alterar. A RLS só mostra a linha do próprio administrador |

**A API só aceita a conexão direta do Neon:**

`backend/src/config.js`, linhas 41 a 47:

```js
41  export function exigirConexaoDireta(url) {
42    if (new URL(url).hostname.toLowerCase().includes('-pooler')) {
43      throw new Error('A URL do banco usa o endpoint "-pooler" (PgBouncer). Use o endpoint direto do Neon: '
44        + 'o contexto da empresa fica gravado na sessão e vazaria entre requisições no pooler.');
45    }
46    return url;
47  }
```

| Linha | O que faz |
|---|---|
| 41 | Recebe o endereço do banco |
| 42 | O endereço tem `-pooler`? |
| 43-44 | Então dá erro e explica o motivo. O pooler troca a sessão do banco entre os comandos, e o contexto de uma empresa poderia ser usado por outra |
| 45 | Fim do `if` |
| 46 | Se for direto, aceita o endereço |
| 47 | Fim da função |

**O limite da RLS:** ela protege contra **erros da aplicação**. Quem conseguisse executar qualquer
SQL como `maintos_app` poderia trocar a empresa da conexão. Por isso as consultas com parâmetros,
que evitam SQL injection, continuam essenciais.

### 6.7 Desempenho

Cada viagem entre o Render (Virginia) e o Neon (São Paulo) leva cerca de 110 ms. Por isso a
autenticação e a gravação da empresa usam **uma só viagem**, e algumas consultas foram reunidas.

Tempos em produção, do mesmo computador e com o mesmo script (mediana de 7 medições, sem outra
empresa usando o sistema ao mesmo tempo). O "antes" é de 26/11, e o "depois", de 28/11:

| Tela ou rota | Antes | Depois |
|---|---|---|
| Dashboard | 732 ms | 400 ms (−45%) |
| Detalhe da OS (tela) | 488 ms | 372 ms (−24%) |
| `/api/kpis` | 490 ms | 381 ms (−22%) |
| Lista de OS (tela) | 379 ms | 384 ms (praticamente igual) |

**O que dizer:** a melhora veio de **menos viagens ao banco**, não da RLS.

---

## 7. Autenticação e segurança

**Em uma frase:** a senha é guardada como hash bcrypt, o login gera um token JWT assinado que vale
8 horas, e o banco confere o usuário a cada requisição autenticada.

**Autenticação** é saber **quem** é a pessoa (sem isso, 401). **Autorização** é saber **o que** ela
pode fazer (sem permissão, 403).

### 7.1 Login

`backend/src/services/authService.js`, linhas 26 a 42:

```js
26    // compara SEMPRE (mesmo se o usuário não existe ou está inativo): tempo de resposta igual
27    const senhaConfere = await bcrypt.compare(senha, usuario?.senha_hash ?? HASH_FALSO);
28    if (!usuario || !senhaConfere || !usuario.ativo) {
29      // mesma mensagem para e-mail inexistente, senha errada e usuário desativado:
30      // não revela se a conta existe nem se foi desativada
31      throw new ErroNaoAutenticado('E-mail ou senha inválidos');
32    }
33
34    const plataforma = usuario.perfil === 'PLATAFORMA';
35    // "emp" = empresa do usuário; o middleware a grava no contexto (app.empresa_id) e a
36    // fn_sessao confere, a cada requisição, se o usuário ainda é daquela empresa.
37    const token = jwt.sign(
38      plataforma ? { nome: usuario.nome, perfil: usuario.perfil, plat: true }
39        : { nome: usuario.nome, perfil: usuario.perfil, emp: usuario.empresa_id },
40      config.jwtSecret,
41      { subject: String(usuario.id), expiresIn: config.jwtExpiresIn, algorithm: 'HS256' },
42    );
```

| Linha | O que faz |
|---|---|
| 26 | Comentário: por que comparar sempre |
| 27 | Compara a senha com o hash. Se o e-mail não existe, usa um **hash falso**, para as duas respostas levarem **tempo parecido** |
| 28 | O usuário não existe, a senha está errada ou ele está desativado (ou a empresa dele)? |
| 29-30 | Comentário: por que a mensagem é a mesma |
| 31 | Responde 401, com a **mesma mensagem** em todos os casos. Assim não revela quais contas existem |
| 32 | Fim do `if` |
| 33 | Linha em branco |
| 34 | É o administrador da plataforma? |
| 35-36 | Comentário: `emp` é a empresa do usuário |
| 37 | Cria e **assina** o token |
| 38 | Para o PLATAFORMA, o token não tem empresa |
| 39 | Para os demais, leva o id da empresa (`emp`) |
| 40 | Usa o segredo do servidor para assinar |
| 41 | Guarda o id do usuário, vale 8 h (`config.js`) e usa o algoritmo HS256 |
| 42 | Fim da criação do token |

**Atenção:** o JWT é **assinado, não criptografado**. Dá para ler o conteúdo, mas alterá-lo
invalida a assinatura. Ele não contém a senha. No navegador, fica no `sessionStorage` da aba.

### 7.2 Conferir o token

`backend/src/middlewares/auth.js`, linhas 39 a 51:

```js
39    let payload;
40    try {
41      // algorithms fixo impede o ataque de trocar o algoritmo no cabeçalho do token
42      payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
43    } catch (erro) {
44      throw new ErroNaoAutenticado(erro.name === 'TokenExpiredError' ? 'Token expirado' : 'Token inválido');
45    }
46    const usuarioId = Number(payload.sub);
47    const plataforma = payload.plat === true;
48    const empresaId = plataforma ? null : Number(payload.emp);
49    if (!idValido(usuarioId) || (!plataforma && !idValido(empresaId))) throw new ErroNaoAutenticado('Token inválido');
50    return { usuarioId, empresaId, plataforma };
51  }
```

| Linha | O que faz |
|---|---|
| 39 | Variável para guardar o conteúdo do token |
| 40 | Tenta... |
| 41 | Comentário: o ataque de trocar o algoritmo |
| 42 | ...conferir a assinatura e a validade. Só aceita **HS256** |
| 43 | Se não for válido... |
| 44 | ...responde 401 e diz se o token expirou ou é inválido |
| 45 | Fim do `catch` |
| 46 | Pega o id do usuário |
| 47 | Vê se é o administrador da plataforma |
| 48 | Pega a empresa. O PLATAFORMA não tem uma |
| 49 | Se os números não fizerem sentido, 401 |
| 50 | Devolve os dados conferidos |
| 51 | Fim da função |

### 7.3 Conferir o usuário a cada requisição

`backend/src/middlewares/auth.js`, linhas 54 a 65:

```js
54    return async (req, _res, next) => {
55      const token = lerToken(req);
56      const sessao = await abrirSessao(token);
57      if (!sessao) throw new ErroNaoAutenticado('Usuário desativado ou inexistente');
58
59      if (quem === 'EMPRESA' && token.plataforma) {
60        throw new ErroProibido('O administrador da plataforma não acessa os dados das empresas');
61      }
62      if (quem === 'PLATAFORMA' && !token.plataforma) throw new ErroProibido();
63      if (sessao.trocar_senha && !LIBERADAS_NA_TROCA_DE_SENHA.has(`${req.method} ${req.baseUrl}${req.path}`)) {
64        throw new ErroTrocaSenha();
65      }
```

| Linha | O que faz |
|---|---|
| 54 | Código que roda antes das rotas protegidas |
| 55 | Confere o token (7.2) |
| 56 | Chama `fn_sessao` no banco (6.3) |
| 57 | Sem usuário ou empresa ativos: 401. Assim, um usuário desativado perde o acesso **na próxima requisição**, mesmo com o token válido |
| 58 | Linha em branco |
| 59 | A rota é das empresas, mas quem pediu é o PLATAFORMA? |
| 60 | Então 403 |
| 61 | Fim do `if` |
| 62 | Se for o contrário (usuário de empresa numa rota da plataforma), também 403 |
| 63 | A senha é temporária, e a rota não é a de troca de senha nem a de ver os próprios dados? |
| 64 | Então 403: precisa **trocar a senha primeiro** |
| 65 | Fim do `if` |

Depois (linhas 67 a 75), os dados do usuário ficam em `req.usuario`, e a rota roda com o contexto
dele. O perfil vem **do banco**, não do token.

### 7.4 Permissão por perfil

`backend/src/middlewares/perfil.js`, linhas 11 a 15:

```js
11    return (req, _res, next) => {
12      if (!req.usuario) return next(new ErroNaoAutenticado());
13      if (!permitidos.includes(req.usuario.perfil)) return next(new ErroProibido());
14      return next();
15    };
```

| Linha | O que faz |
|---|---|
| 11 | Devolve a função que confere cada requisição |
| 12 | Não há usuário identificado: 401 |
| 13 | O perfil não está entre os permitidos: 403 |
| 14 | Está tudo certo: continua |
| 15 | Fim da função |

Exemplo de uso, na rota de fechar OS:

`backend/src/routes/os.js`, linha 67:

```js
67  router.post('/:id/fechar', exigirPerfil('TECNICO', 'SUPERVISOR'), async (req, res) => {
```

| Linha | O que faz |
|---|---|
| 67 | Só TECNICO e SUPERVISOR chegam ao código da rota. Se o técnico assumiu a OS, quem confere é `fecharOs()` (4.1) |

### 7.5 Limite de tentativas

**Login:**

`backend/src/routes/auth.js`, linhas 14 a 22:

```js
14  const limiteLogin = rateLimit({
15    windowMs: 15 * 60 * 1000,
16    limit: config.loginRateLimitMax,
17    standardHeaders: 'draft-7',
18    legacyHeaders: false,
19    message: {
20      erro: { codigo: 'MUITAS_TENTATIVAS', mensagem: 'Muitas tentativas de login. Tente em 15 minutos.' },
21    },
22  });
```

| Linha | O que faz |
|---|---|
| 14 | Cria o limitador |
| 15 | Janela de 15 minutos, em milissegundos |
| 16 | Máximo de tentativas. Vem de `LOGIN_RATE_LIMIT_MAX`: padrão **10**, e o `render.yaml` também define 10 |
| 17 | Informa o limite num cabeçalho da resposta |
| 18 | Não usa os cabeçalhos antigos |
| 19-21 | Mensagem de erro ao passar do limite (a resposta é 429) |
| 22 | Fim do limitador |

**Pedido de acesso:**

`backend/src/routes/solicitacoes.js`, linhas 35 a 49:

```js
35    router.post('/', rateLimit({
36      windowMs: 60 * 60 * 1000,
37      limit: limite,
38      standardHeaders: 'draft-7',
39      legacyHeaders: false,
40      message: { erro: { codigo: 'MUITAS_SOLICITACOES', mensagem: 'Muitas solicitações deste endereço. Tente mais tarde.' } },
41    }), async (req, res) => {
42      const body = req.body ?? {};
43      const armadilha = body[CAMPO_ARMADILHA];
44      if (armadilha !== undefined && armadilha !== '') {
45        return res.status(202).json(RESPOSTA); // robô: finge que deu certo e não grava nada
46      }
47      await solicitacaoService.criarSolicitacao(validar(body));
48      return res.status(202).json(RESPOSTA);
49    });
```

| Linha | O que faz |
|---|---|
| 35 | Cria a rota pública, com limitador |
| 36 | Janela de 1 hora |
| 37 | Máximo de pedidos (padrão **5**) |
| 38-39 | Mesmos cabeçalhos do login |
| 40 | Mensagem de erro ao passar do limite (429) |
| 41 | Se estiver dentro do limite, executa a rota |
| 42 | Pega os dados enviados |
| 43 | Lê o campo armadilha (*honeypot*). Ele fica escondido, então as pessoas não o preenchem |
| 44 | Foi preenchido? Provavelmente é um robô |
| 45 | Responde 202, como se tivesse dado certo, mas **não grava nada** |
| 46 | Fim do `if` |
| 47 | Valida os dados e o **consentimento LGPD** e grava o pedido. Dados inválidos recebem 400 |
| 48 | Responde 202, mesmo se o e-mail já tiver um pedido pendente. Assim, não revela isso |
| 49 | Fim da rota |

Veja o que se pode afirmar sobre esses limites em produção na [seção 9](#9-números-conferidos).

### 7.6 Cabeçalhos de segurança

`backend/src/app.js`, linhas 46 a 65:

```js
46    app.use(helmet({
47      contentSecurityPolicy: {
48        useDefaults: false,
49        directives: {
50          defaultSrc: ["'self'"],
51          scriptSrc: ["'self'"],
52          scriptSrcAttr: ["'none'"],
53          styleSrc: ["'self'"],
54          imgSrc: ["'self'", 'data:'],
55          fontSrc: ["'self'"],
56          connectSrc: ["'self'"],
57          objectSrc: ["'none'"],
58          baseUri: ["'self'"],
59          formAction: ["'self'"],
60          frameAncestors: ["'none'"],
61          // só em produção (HTTPS): em desenvolvimento quebraria o http://localhost
62          ...(producao ? { upgradeInsecureRequests: [] } : {}),
63        },
64      },
65    }));
```

| Linha | O que faz |
|---|---|
| 46 | Liga o `helmet`, que adiciona cabeçalhos de segurança, como o HSTS |
| 47 | Começa a **CSP**, que diz ao navegador o que a página pode carregar |
| 48 | Não usa as regras padrão do `helmet`, que são menos rígidas |
| 49 | Lista de regras |
| 50 | Por padrão, só arquivos do próprio site |
| 51 | JavaScript só do próprio site: bloqueia `<script>` escrito na página, o que ajuda contra **XSS** |
| 52 | Bloqueia JavaScript em atributos, como `onclick` |
| 53 | CSS só do próprio site |
| 54 | Imagens do próprio site ou embutidas (`data:`) |
| 55 | Fontes só do próprio site |
| 56 | Requisições da página só para o próprio site |
| 57 | Bloqueia plugins antigos (`object` e `embed`) |
| 58 | Não deixa a tag `<base>` apontar para outro site |
| 59 | Formulários só enviam para o próprio site |
| 60 | Nenhum site pode abrir o MaintOS numa moldura (*clickjacking*) |
| 61 | Comentário: por que a próxima regra só vale em produção |
| 62 | Em produção, troca endereços HTTP por HTTPS |
| 63-65 | Fim da configuração |

**Resumo das proteções:**

| Risco | Proteção |
|---|---|
| SQL injection | Valores vindos do usuário vão como parâmetros (`$1`, `$2`), separados do SQL |
| XSS | As telas usam `textContent`, e um teste proíbe `innerHTML`. A CSP também ajuda |
| Vazamento de senhas | bcrypt (custo 10). A API nunca devolve o hash |
| Força bruta | Limite de tentativas e bcrypt lento de propósito |
| Acesso indevido | Perfil conferido na API e empresas separadas no banco |
| Segredos no código | Ficam nas variáveis de ambiente, fora do git |
| Dependências vulneráveis | `npm audit` na CI e Dependabot |
| Dados pessoais (LGPD) | O pedido de acesso coleta o mínimo e guarda a data e a versão do termo aceito |

---

## 8. Deploy

**Em uma frase:** depois do merge na `main`, a CI testa tudo, e o Render só publica se ela passar.

```
Pull request → CI → merge na main → CI de novo → Render publica → https://maintos.com.br
```

O Render hospeda a **API e as telas** juntas, com HTTPS. O Neon hospeda **só o banco**.
**O deploy não aplica os scripts SQL:** isso é feito à parte, com o papel dono.

### 8.1 Como o Render publica

`render.yaml`, linhas 18 a 33:

```yaml
18      rootDir: backend
19      # --omit=dev: sem c8, supertest e cross-env em produção.
20      # --ignore-scripts: nenhum script de instalação roda (mesma regra da CI, Sonar S6505);
21      # o bcrypt já traz o binário pronto (prebuilds).
22      buildCommand: npm ci --omit=dev --ignore-scripts
23      startCommand: npm start
24      healthCheckPath: /api/health
25      # Só publica um commit da main depois que a CI (testes + SonarCloud) passar.
26      autoDeployTrigger: checksPass
27      buildFilter:
28        paths: # relativos à raiz do repositório
29          - backend/**
30          - frontend/**
31          - database/04_consultas_bd2.sql
32        ignoredPaths:
33          - backend/tests/**
```

| Linha | O que faz |
|---|---|
| 18 | Os comandos rodam na pasta `backend` |
| 19-21 | Comentários sobre as opções da instalação |
| 22 | Instala as versões exatas do `package-lock.json`, sem os pacotes de teste e **sem rodar scripts de instalação** (proteção contra pacotes maliciosos) |
| 23 | Liga a API (`node src/server.js`) |
| 24 | Endereço que o Render usa para saber se a API está funcionando. Não consulta o banco |
| 25 | Comentário sobre a regra seguinte |
| 26 | Só publica **depois que as verificações do GitHub passam** |
| 27-28 | Lista de pastas e arquivos que disparam um deploy |
| 29 | Mudanças na API |
| 30 | Mudanças nas telas |
| 31 | Mudanças nas consultas BD2, porque a API lê esse arquivo |
| 32-33 | Mudanças só nos testes não publicam |

Como `docs/` não está na lista, **este guia não dispara um deploy**.

### 8.2 Variáveis e segredos

`render.yaml`, linhas 34 a 50:

```yaml
34      envVars:
35        - key: NODE_ENV
36          value: production
37        # mesma versão da CI (o padrão do Render para serviços novos é outra)
38        - key: NODE_VERSION
39          value: "20"
40        # tentativas de login (e de troca de senha) por IP a cada 15 min
41        - key: LOGIN_RATE_LIMIT_MAX
42          value: "10"
43        # proxies entre o cliente e o Node: o balanceador do Render
44        - key: TRUST_PROXY
45          value: "1"
46        # segredos: o Render pede os valores no painel, na criação do Blueprint
47        - key: DATABASE_URL
48          sync: false
49        - key: JWT_SECRET
50          sync: false
```

| Linha | O que faz |
|---|---|
| 34 | Começa a lista de variáveis de ambiente |
| 35-36 | Modo de produção |
| 37 | Comentário sobre a versão do Node |
| 38-39 | Node 20, como na CI |
| 40 | Comentário sobre o limite |
| 41-42 | 10 tentativas de login |
| 43 | Comentário sobre os proxies |
| 44-45 | Quantos proxies a API considera para descobrir o IP do visitante (veja a [seção 9](#9-números-conferidos)) |
| 46 | Comentário sobre os segredos |
| 47-48 | Endereço do banco. `sync: false` significa que o valor **não fica no git**, só no painel do Render |
| 49-50 | Segredo que assina os tokens, protegido da mesma forma |

### 8.3 O que a CI confere

**Cria um banco do zero:**

`.github/workflows/ci.yml`, linhas 73 a 81:

```yaml
73        - name: Aplicar o banco (01, 02, 03, 05 e 06 duas vezes)
74          run: |
75            psql "$DATABASE_URL_TEST_ADMIN" -v ON_ERROR_STOP=1 \
76              -f database/01_schema.sql \
77              -f database/02_triggers.sql \
78              -f database/03_procedures.sql \
79              -f database/05_usuarios_ativo.sql \
80              -f database/06_multiempresa.sql \
81              -f database/06_multiempresa.sql
```

| Linha | O que faz |
|---|---|
| 73 | Nome da etapa |
| 74 | Comandos a executar |
| 75 | Conecta ao PostgreSQL 18 **descartável** da CI, nunca ao Neon, e para no primeiro erro |
| 76 | Cria as tabelas |
| 77 | Cria as triggers |
| 78 | Cria a função e a procedure |
| 79 | Adiciona a coluna `ativo` |
| 80 | Aplica o multiempresa |
| 81 | Aplica **de novo**, para provar que pode ser repetido sem dar erro |

**Confere as dependências e roda os testes:**

`.github/workflows/ci.yml`, linhas 96 a 102:

```yaml
 96        - name: npm audit (falha com vulnerabilidade alta ou crítica)
 97          working-directory: backend
 98          run: npm audit --audit-level=high
 99
100        - name: Testes com cobertura (c8 => backend/coverage/lcov.info)
101          working-directory: backend
102          run: npm run test:cobertura
```

| Linha | O que faz |
|---|---|
| 96 | Nome da etapa |
| 97 | Roda na pasta `backend` |
| 98 | Falha se houver dependência com vulnerabilidade **alta ou crítica** |
| 99 | Linha em branco |
| 100 | Nome da etapa |
| 101 | Roda na pasta `backend` |
| 102 | Roda os testes e mede a cobertura |

Depois, a CI roda as consultas BD2 e envia a análise ao SonarCloud.

### 8.4 Como a API liga

`backend/src/server.js`, linhas 9 a 13:

```js
 9  await verificarPapelSemBypass();
10
11  app.listen(config.port, () => {
12    console.log(`MaintOS API ouvindo em http://localhost:${config.port}`);
13  });
```

| Linha | O que faz |
|---|---|
| 9 | Confere o papel do banco (6.6). Se ele ignorar a RLS, a API **não liga** |
| 10 | Linha em branco |
| 11 | Começa a receber requisições |
| 12 | Registra que a API está no ar |
| 13 | Fim do comando |

**No dia:** no plano gratuito, o site dorme depois de 15 minutos sem uso e leva cerca de 1 minuto
para acordar. **Abra o site antes de apresentar.**

---

## 9. Números conferidos

Conferidos em 29/11/2026, no código e na
[CI da `main`](https://github.com/dev-DaviGuerra/mini-cmms/actions/runs/46204793332), commit `e7aa7a5`.

| Item | Resultado | O que dizer |
|---|---|---|
| **164 testes** | ✅ Certo | A CI mostra 164 aprovados, 0 falhas e 0 ignorados, em 13 arquivos |
| **~97% de cobertura** | ✅ Certo, no SonarCloud | **97,3%** no total, que combina linhas (98,3%) e ramos (93,6%). O c8, na CI, mede **98,49% das linhas**, 93,64% dos ramos e 100% das funções. Vale **só para `backend/src`**, exceto o `server.js` no c8: telas, SQL e seed não entram |
| **Quality Gate** | ✅ Aprovado | 0 bugs, 0 vulnerabilidades, 0 *code smells* e 0% de duplicação |
| **`trg_estoque_minimo`** | ✅ Regra confirmada | Depois de um `UPDATE` de `estoque`, cria um alerta só se o saldo **cruzar** o mínimo (antes `>=`, depois `<`). Igual ao mínimo não alerta |
| **`trg_auditoria_os`** | ✅ Regra confirmada, com um detalhe | Depois de um `UPDATE` de `status`, registra o anterior, o novo, o usuário e a data, **só se o status mudou**. **A abertura da OS não entra.** Se não houver usuário na conexão, ele fica nulo |
| **`sp_entrada_estoque`** | ✅ Certo | É uma **procedure** com 3 parâmetros (peça, quantidade e usuário). Soma o estoque, grava a `ENTRADA` e resolve os alertas se o saldo ficar `>=` mínimo. Não faz `COMMIT` |
| **`sp_kpis_equipamento`** | ⚠️ Faltava um parâmetro | É uma **função**. Além das 2 datas, tem um **terceiro parâmetro opcional**: o custo da hora (padrão R$ 80,00). Devolve falhas, MTTR, MTBF, disponibilidade e custo por equipamento |
| **10 logins a cada 15 min** | ⚠️ Valor certo, com ressalva | É o limite configurado por IP. **Logins corretos também contam.** A troca de senha tem outro contador, também de 10. Na CI o limite é 100, porque os testes fazem muitos logins |
| **5 pedidos por hora** | ⚠️ Valor certo, com ressalva | É o padrão do código por IP, e o `render.yaml` não o altera. Todo envio até o limite conta, **inclusive os inválidos e os de robôs**; ao passar dele, a resposta é 429 |
| **Limite geral** (extra) | 300 requisições a cada 15 min | Vale por IP para a `/api`. O `/api/health` não conta |

**Sobre os limites:** eles contam **por IP** e ficam na memória da API, então zeram quando ela
reinicia. Em produção, a **identificação do IP atrás dos proxies ainda está em verificação**. Diga:
*"o limite configurado é de 10 por IP a cada 15 minutos, e os testes automatizados conferem o
mecanismo"*. **Não diga** que foi comprovado um bloqueio exato na 11ª tentativa em produção. Isso
não muda o isolamento entre as empresas, que é feito pela RLS.

**Testes por arquivo:**

| Arquivo | Testes | Arquivo | Testes |
|---|---|---|---|
| `auth` | 11 | `kpis` | 17 |
| `cadastros` | 10 | `os-abrir` | 9 |
| `contexto-concorrencia` | 3 | `os-assumir` | 7 |
| `contexto-pool1` | 17 | `os-fechar` | 11 |
| `front` | 23 | `plataforma` | 14 |
| `isolamento-api` | 15 | `usuarios` | 12 |
| `isolamento-sql` | 15 | **Total** | **164** |

**Cobertura não prova que não há bugs.** Ela só mostra que o código foi executado pelos testes.

---

## 10. Logins para a demo

Todos os usuários abaixo vêm do `database/seed.js` e são fictícios. A exceção é o nome do
administrador da plataforma, que é o do autor do projeto. A senha **não está neste guia**:
é o valor de `SEED_PASSWORD` no `backend/.env`, usado quando o seed rodou. Não abra esse arquivo
com a tela compartilhada.

| Empresa | Perfil | Nome | E-mail |
|---|---|---|---|
| Empresa Demonstração | OPERADOR | Olga Operadora | `operador@cmms.local` |
| Empresa Demonstração | TECNICO | Tiago Técnico | `tecnico@cmms.local` |
| Empresa Demonstração | TECNICO | Tânia Técnica | `tecnico2@cmms.local` |
| Empresa Demonstração | SUPERVISOR | Sérgio Supervisor | `supervisor@cmms.local` |
| Metalúrgica Exemplo | OPERADOR | Otávio Operador | `operador@metalurgica.local` |
| Metalúrgica Exemplo | TECNICO | Telma Técnica | `tecnico@metalurgica.local` |
| Metalúrgica Exemplo | SUPERVISOR | Sílvia Supervisora | `supervisor@metalurgica.local` |
| Nenhuma (plataforma) | PLATAFORMA | Davi Guerra | `plataforma@maintos.local` |

**Antes de começar:**
1. Abra o site alguns minutos antes, para ele acordar.
2. Faça os logins com antecedência, **uma aba para cada usuário**, e deixe-as abertas. Abra cada
   aba do zero: **duplicar** uma aba pode copiar o login. Cada sessão vale 8 horas.
3. Evite sair e entrar de novo: logins corretos também contam no limite.
4. Não troque as senhas.

**Roteiro sugerido** (grava dados de verdade, e não há botão para desfazer):

| # | Quem | O que mostrar |
|---|---|---|
| 1 | Olga | Abrir uma OS para o **R-03**. O equipamento passa a PARADO |
| 2 | Tiago | Assumir essa OS. O histórico mostra quem assumiu |
| 3 | Tiago | Tentar fechar com mais unidades de `ROL-6205` do que há em estoque. Aparece o erro 409, o ROLLBACK desfaz tudo, e a OS vai para AGUARDANDO_PECA |
| 4 | Tiago | Tentar de novo com **1 unidade**. A OS fecha. Se o saldo estava no mínimo (6), a trigger cria um alerta |
| 5 | Sérgio | Ver o alerta em Estoque e dar entrada em 1 unidade. Se o saldo voltar a 6, a procedure resolve o alerta |
| 6 | Sílvia | Na Metalúrgica, trocar o número da OS no endereço pelo da OS criada no passo 1. Aparece "OS não encontrada", porque a RLS esconde a OS da outra empresa |
| 7 | Davi (plataforma) | Mostrar os pedidos de acesso e que não há menu para OS, peças ou usuários das empresas |

Logo após o seed, estas peças ficam **exatamente no mínimo**: `ROL-6205` (6), `SEN-IND12` (5) e
`VED-HID50` (3) na Demonstração, e `PAS-FRE` (20) na Metalúrgica. Os valores mudam com o uso:
**confira o estoque antes de apresentar**. Confira também se o R-03 não tem outra OS pendente. Se
tiver, ele continuará PARADO no passo 4, como manda a regra.

No passo 3, peça **no máximo 1000** unidades. Acima disso, a API recusa os dados com 400 antes de
abrir a transação, e o ROLLBACK não aparece.

---

## 11. Respostas antigas que mudaram

O `docs/estudo.md` registra **cada etapa na época em que foi feita**. Alguns textos, inclusive
comentários nos scripts SQL, ficaram desatualizados. Na apresentação, use a coluna "Hoje":

| Texto antigo | Hoje |
|---|---|
| A API usa `SET LOCAL app.usuario_id` em cada transação, e o valor some no `COMMIT` (`estudo.md`, `CLAUDE.md` e comentário do `02_triggers.sql`) | A API grava a empresa e o usuário **na sessão**, com `set_config(..., false)`, **fora** da transação. O valor não some no `COMMIT`: é conferido antes de cada uso (6.4) |
| O servidor é uma VM da Azure com NGINX (primeiras etapas) | É o **Render**, sem NGINX. O Express também entrega as telas |
| O sistema é interno, de uma única fábrica | É **multiempresa**. Continua sem cadastro livre: a plataforma aprova cada empresa, e o supervisor cadastra os usuários |
| O seed cria 4 usuários, 10 equipamentos e cerca de 200 OS | Essa é só a Empresa Demonstração. Há também a Metalúrgica Exemplo, um administrador da plataforma e 2 pedidos pendentes |
| O top 5 de peças considera 30 dias | O período é escolhido por quem consulta. O padrão é de **90 dias** |
| Cobertura de 96,8% no Sonar e 90,7% dos ramos no c8 (etapa da CI e `qss-relatorio.md`) | **97,3%** no Sonar e **93,64%** dos ramos no c8. As linhas continuam em cerca de 98,5% no c8 |
| As medições "depois" em produção ainda não foram feitas | Foram feitas e estão na seção [6.7](#67-desempenho) |
| As funções das triggers estão no `02_triggers.sql` | O **06 as substituiu**, para gravar também a empresa. As triggers continuam definidas no 02 |
