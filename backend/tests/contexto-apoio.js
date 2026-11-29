// Apoio dos testes de vazamento de contexto (contexto-pool1 e contexto-concorrencia).
//
// SONDA: intercepta toda consulta que a API (papel maintos_app) faz. Antes de cada SQL de
// negócio, pergunta ao PRÓPRIO PostgreSQL, na MESMA conexão, qual é o contexto gravado, e
// guarda ao lado do contexto esperado da requisição. Não confia na marcação do db.js: é o
// valor real da sessão. Também provoca falhas (ver "interferir").
//
// CENÁRIO: duas empresas cujos dados têm uma marca única no texto. Uma resposta da A que
// contenha a marca da B (ou o contrário) é um vazamento.
import assert from 'node:assert/strict';
import pg from 'pg';

const SQL_CONTEXTO = `SELECT pg_backend_pid() AS pid,
  COALESCE(current_setting('app.empresa_id', true), '') AS empresa,
  COALESCE(current_setting('app.usuario_id', true), '') AS usuario,
  COALESCE(current_setting('app.plataforma', true), '') AS plataforma`;

const ehControle = (sql) => /^\s*(BEGIN|COMMIT|ROLLBACK)\b/i.test(sql);
export const ehSessao = (sql) => sql.includes('fn_sessao(');
export const ehTrocaDeContexto = (sql) => /^\s*SELECT set_config\('app\.empresa_id'/.test(sql);

function instalarSonda(contextoAtual) {
  const original = pg.Client.prototype.query;
  const sonda = {
    conexoes: new Set(),  // conexões usadas pela API
    registros: [],        // { sql, pid, real, esperado } de cada SQL de negócio
    trocas: 0,            // quantas vezes o db.js precisou regravar o contexto
    // (sql) => undefined            deixa passar
    //          'erro-no-banco'      o banco devolve um erro de verdade (1/0)
    //          'resposta-perdida'   o banco EXECUTA, mas a API recebe um erro
    //          'nao-enviar'         a API recebe um erro e o banco não recebe nada
    interferir: () => undefined,
    contextoNoBanco: async (client) => (await original.call(client, SQL_CONTEXTO)).rows[0],
    limpar() {
      sonda.registros.length = 0;
      sonda.trocas = 0;
      sonda.interferir = () => undefined;
    },
  };

  pg.Client.prototype.query = function consultar(...args) {
    const sql = args[0];
    if (this.user !== 'maintos_app' || typeof sql !== 'string') return original.apply(this, args);
    sonda.conexoes.add(this);
    if (ehTrocaDeContexto(sql)) sonda.trocas += 1;

    const acao = sonda.interferir(sql);
    if (acao === 'nao-enviar') return Promise.reject(new Error('falha de teste: não enviado'));
    if (acao === 'erro-no-banco') return original.call(this, 'SELECT 1/0');
    if (acao === 'resposta-perdida') {
      return original.apply(this, args).then(() => { throw new Error('falha de teste: resposta perdida'); });
    }
    // (fn_login é SECURITY DEFINER: não depende do contexto, mas é conferida também)
    if (ehControle(sql) || ehSessao(sql) || ehTrocaDeContexto(sql)) return original.apply(this, args);

    const c = contextoAtual(); // contexto da requisição que está fazendo esta consulta
    const esperado = {
      empresa: c.empresaId ? String(c.empresaId) : '',
      usuario: c.usuarioId ? String(c.usuarioId) : '',
      plataforma: c.plataforma ? 'on' : '',
    };
    // a pergunta entra na fila da mesma conexão imediatamente antes da consulta
    const pergunta = original.call(this, SQL_CONTEXTO);
    const resposta = original.apply(this, args);
    resposta.catch(() => {}); // o erro é tratado por quem recebe a promessa devolvida abaixo
    return pergunta.then(({ rows: [{ pid, ...real }] }) => {
      sonda.registros.push({ sql: sql.trim().slice(0, 80), pid, real, esperado });
      return resposta;
    });
  };
  return sonda;
}

// Monta tudo com um pool de "poolMax" conexões. Os módulos são importados aqui dentro
// porque o db.js cria o pool na importação, lendo DB_POOL_MAX.
export async function montarCenario({ poolMax }) {
  process.env.DB_POOL_MAX = String(poolMax);
  const helpers = await import('./helpers.js');
  const db = await import('../src/db.js');
  const { app } = await import('../src/app.js');
  const { autenticar, autenticarQualquer } = await import('../src/middlewares/auth.js');
  const { tratarErros } = await import('../src/middlewares/erros.js');
  const { default: express } = await import('express');
  const { default: request } = await import('supertest');
  const { default: bcrypt } = await import('bcrypt');

  // Rotas só de teste, com o middleware e o db.js de verdade, para ver TUDO o que uma
  // requisição enxerga no banco (a API não tem rota pública que liste dados).
  const contar = async (_req, res) => {
    const { rows } = await db.query(`
      SELECT (SELECT COUNT(*) FROM usuarios)::int            AS usuarios,
             (SELECT COUNT(*) FROM equipamentos)::int        AS equipamentos,
             (SELECT COUNT(*) FROM pecas)::int               AS pecas,
             (SELECT COUNT(*) FROM ordens_servico)::int      AS ordens,
             (SELECT COUNT(*) FROM empresas)::int            AS empresas,
             (SELECT COUNT(*) FROM solicitacoes_acesso)::int AS solicitacoes`);
    res.json(rows[0]);
  };
  const raiz = express();
  raiz.get('/teste/publica', contar);
  raiz.get('/teste/empresa', autenticar, contar);
  raiz.get('/teste/qualquer', autenticarQualquer, contar);
  raiz.use(app);
  raiz.use(tratarErros); // as rotas de teste respondem o erro 500 em JSON, como a API

  const sufixo = `${process.pid}-${Date.now()}`;
  async function montarEmpresa(empresa, letra) {
    const marca = `MARCA-${letra}-${sufixo}`;
    const usuarios = await helpers.criarUsuarios(empresa, `-ctx${letra.toLowerCase()}`);
    const equipamento = await helpers.criarEquipamento(empresa);
    const peca = await helpers.criarPeca({ estoque: 50 }, empresa);
    const q = (sql, p) => empresa.pool.query(sql, p);
    await q("UPDATE usuarios SET nome = $1 || ' ' || perfil WHERE empresa_id = $2", [marca, empresa.id]);
    await q('UPDATE equipamentos SET nome = $1 WHERE id = $2', [marca, equipamento.id]);
    await q('UPDATE pecas SET descricao = $1 WHERE id = $2', [marca, peca.id]);
    const { rows: [os] } = await q(
      `INSERT INTO ordens_servico (equipamento_id, aberta_por, tipo, descricao)
       VALUES ($1, $2, 'CORRETIVA', $3) RETURNING id`, [equipamento.id, usuarios.OPERADOR.id, marca]);
    const token = await helpers.login(raiz, request, usuarios.SUPERVISOR);
    return { id: empresa.id, pool: empresa.pool, marca, usuarios, equipamento, peca, osId: os.id, token };
  }
  const A = await montarEmpresa({ id: helpers.EMPRESA_ID, pool: helpers.pool }, 'A');
  const B = await montarEmpresa(await helpers.criarEmpresaDeTeste('B'), 'B');

  const { rows: [admin] } = await helpers.pool.query(
    "INSERT INTO usuarios_plataforma (nome, email, senha_hash) VALUES ('Admin contexto', $1, $2) RETURNING id, email",
    [`teste-contexto-${sufixo}@maintos.local`, await bcrypt.hash(helpers.SENHA_TESTE, 4)]);
  const tokenPlataforma = await helpers.login(raiz, request, admin);

  const servidor = raiz.listen(0);
  const base = `http://127.0.0.1:${servidor.address().port}`;
  async function pedir(rota, { token, metodo = 'GET', corpo } = {}) {
    const res = await fetch(base + rota, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const texto = await res.text();
    return { status: res.status, texto, json: texto ? JSON.parse(texto) : null };
  }

  const sonda = instalarSonda(db.contextoAtual);

  async function desmontar() {
    sonda.limpar();
    servidor.close();
    servidor.closeAllConnections();
    await helpers.pool.query('DELETE FROM usuarios_plataforma WHERE id = $1', [admin.id]);
    await helpers.encerrar();
  }

  return { A, B, tokenPlataforma, sonda, pedir, porta: servidor.address().port, db, desmontar };
}

// A resposta tem a marca da própria empresa e não tem a da outra.
export function soDaPropriaEmpresa(res, propria, outra, rotulo) {
  assert.equal(res.status, 200, `${rotulo}: ${res.texto.slice(0, 200)}`);
  assert.ok(res.texto.includes(propria.marca), `${rotulo}: deveria ver os próprios dados`);
  assert.ok(!res.texto.includes(outra.marca), `${rotulo}: VAZAMENTO, viu dados da outra empresa`);
}

// Em TODO SQL de negócio, o contexto real da sessão no banco era o da requisição.
export function conferirRegistros(sonda, minimo = 1) {
  assert.ok(sonda.registros.length >= minimo, `poucos SQL conferidos: ${sonda.registros.length}`);
  for (const r of sonda.registros) assert.deepEqual(r.real, r.esperado, `contexto errado em: ${r.sql}`);
}
