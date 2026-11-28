// O contexto da empresa NÃO vaza entre requisições (#41), com um pool de UMA conexão: todas
// as requisições são obrigadas a reaproveitar a mesma sessão do PostgreSQL (pior caso).
// Ver contexto-apoio.js: a sonda confere o contexto REAL no banco antes de cada SQL.
import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { montarCenario, soDaPropriaEmpresa, conferirRegistros, ehSessao, ehTrocaDeContexto } from './contexto-apoio.js';

const VAZIO = { usuarios: 0, equipamentos: 0, pecas: 0, ordens: 0, empresas: 0, solicitacoes: 0 };
const LISTAS = ['/api/os?limit=200', '/api/equipamentos', '/api/pecas', '/api/usuarios'];

let c;
let A;
let B;
let sonda;

before(async () => {
  c = await montarCenario({ poolMax: 1 });
  ({ A, B, sonda } = c);
});
after(() => c.desmontar());
beforeEach(() => sonda.limpar());

// Interfere só na primeira consulta que casar com a condição
function falharUmaVez(condicao, acao) {
  let feito = false;
  sonda.interferir = (sql) => {
    if (feito || !condicao(sql)) return undefined;
    feito = true;
    return acao;
  };
  return () => feito;
}

// Faz uma requisição da empresa e devolve o pid da sessão do PostgreSQL que a atendeu
async function pidUsadoPor(empresa) {
  sonda.limpar();
  assert.equal((await c.pedir('/api/equipamentos', { token: empresa.token })).status, 200);
  return sonda.registros.at(-1).pid;
}

async function conferirEmpresaB() {
  sonda.interferir = () => undefined;
  sonda.registros.length = 0;
  for (const rota of LISTAS) soDaPropriaEmpresa(await c.pedir(rota, { token: B.token }), B, A, `B em ${rota}`);
  assert.equal((await c.pedir(`/api/os/${A.osId}`, { token: B.token })).status, 404, 'OS da A para a B');
  assert.equal((await c.pedir('/teste/empresa', { token: B.token })).json.empresas, 1, 'a B só vê a si mesma');
  conferirRegistros(sonda, LISTAS.length + 2);
}

describe('pool de 1 conexão: A e depois B', () => {
  test('a mesma sessão atende as duas empresas, e cada uma só vê os próprios dados', async () => {
    const pidA = await pidUsadoPor(A);
    for (const rota of LISTAS) soDaPropriaEmpresa(await c.pedir(rota, { token: A.token }), A, B, `A em ${rota}`);
    await conferirEmpresaB();
    const pids = new Set(sonda.registros.map((r) => r.pid));
    assert.deepEqual([...pids], [pidA], 'B reaproveitou exatamente a sessão que tinha servido a A');
    soDaPropriaEmpresa(await c.pedir('/api/equipamentos', { token: A.token }), A, B, 'A de volta');
  });

  test('comportamento documentado: ao voltar ao pool o contexto fica gravado e é SOBRESCRITO no próximo uso', async () => {
    const pidA = await pidUsadoPor(A);
    const ociosa = [...sonda.conexoes].at(-1);
    assert.deepEqual(await sonda.contextoNoBanco(ociosa), {
      pid: pidA, empresa: String(A.id), usuario: String(A.usuarios.SUPERVISOR.id), plataforma: '',
    });
    await c.pedir('/api/equipamentos', { token: B.token });
    assert.equal((await sonda.contextoNoBanco(ociosa)).empresa, String(B.id));
    await c.pedir('/teste/publica');
    assert.deepEqual(await sonda.contextoNoBanco(ociosa), { pid: pidA, empresa: '', usuario: '', plataforma: '' });
  });

  test('intercaladas NO MEIO da requisição (a sessão da B abre entre a sessão e a consulta da A)', async () => {
    const pedidos = Array.from({ length: 24 }, (_, i) => (i % 2 ? [B, A] : [A, B]));
    const respostas = await Promise.all(pedidos.map(([eu]) => c.pedir('/api/equipamentos', { token: eu.token })));
    respostas.forEach((res, i) => soDaPropriaEmpresa(res, pedidos[i][0], pedidos[i][1], `pedido ${i}`));
    conferirRegistros(sonda, pedidos.length);
    assert.ok(sonda.trocas > 0, 'o teste precisa ter forçado trocas de contexto entre a sessão e a consulta');
    assert.equal(new Set(sonda.registros.map((r) => r.pid)).size, 1, 'uma única sessão do banco');
  });
});

describe('pool de 1 conexão: falha no meio da requisição da A, depois a B', () => {
  const abrirOsDaA = () => c.pedir('/api/os', {
    token: A.token, metodo: 'POST', corpo: { equipamentoId: A.equipamento.id, descricao: `${A.marca} que deve falhar` },
  });
  const osDaA = async () => (await A.pool.query(
    'SELECT COUNT(*)::int AS n FROM ordens_servico WHERE empresa_id = $1', [A.id])).rows[0].n;
  const ehUpdateEquipamento = (sql) => sql.startsWith('UPDATE equipamentos');

  test('erro do banco numa leitura: 500, e a B usa a MESMA sessão sem ver nada da A', async () => {
    const pid = await pidUsadoPor(A);
    const falhou = falharUmaVez((sql) => sql.includes('FROM equipamentos'), 'erro-no-banco');
    assert.equal((await c.pedir('/api/equipamentos', { token: A.token })).status, 500);
    assert.ok(falhou());
    await conferirEmpresaB();
    assert.equal(sonda.registros.at(-1).pid, pid, 'mesma sessão');
  });

  test('erro do banco no meio da TRANSAÇÃO: 500, ROLLBACK, e a B usa a MESMA sessão', async () => {
    const pid = await pidUsadoPor(A);
    const antes = await osDaA();
    const falhou = falharUmaVez(ehUpdateEquipamento, 'erro-no-banco');
    assert.equal((await abrirOsDaA()).status, 500);
    assert.ok(falhou());
    assert.equal(await osDaA(), antes, 'a OS inserida antes do erro foi desfeita');
    await conferirEmpresaB();
    assert.equal(sonda.registros.at(-1).pid, pid, 'mesma sessão');
  });

  test('o ROLLBACK também falha: a conexão (com transação aberta) é descartada', async () => {
    const pid = await pidUsadoPor(A);
    const antes = await osDaA();
    sonda.interferir = (sql) => {
      if (ehUpdateEquipamento(sql)) return 'erro-no-banco';
      return sql.startsWith('ROLLBACK') ? 'nao-enviar' : undefined;
    };
    assert.equal((await abrirOsDaA()).status, 500);
    await conferirEmpresaB();
    assert.notEqual(sonda.registros.at(-1).pid, pid, 'sessão nova');
    assert.equal(await osDaA(), antes);
  });

  test('o banco grava o contexto da A em fn_sessao, mas a resposta se perde: a conexão é descartada', async () => {
    const pid = await pidUsadoPor(B);
    const falhou = falharUmaVez(ehSessao, 'resposta-perdida');
    assert.equal((await c.pedir('/api/equipamentos', { token: A.token })).status, 500);
    assert.ok(falhou());
    // sem login logo depois: se a conexão tivesse voltado ao pool marcada como "B", estaria com a A
    assert.deepEqual((await c.pedir('/teste/publica')).json, VAZIO);
    await conferirEmpresaB();
    assert.notEqual(sonda.registros.at(-1).pid, pid, 'sessão nova');
  });

  test('o banco regrava o contexto (set_config), mas a resposta se perde: a conexão é descartada', async () => {
    const pid = await pidUsadoPor(A);
    const falhou = falharUmaVez(ehTrocaDeContexto, 'resposta-perdida');
    assert.equal((await c.pedir('/teste/publica')).status, 500, 'a rota pública precisa zerar o contexto da A');
    assert.ok(falhou());
    await conferirEmpresaB();
    assert.notEqual(sonda.registros.at(-1).pid, pid, 'sessão nova');
  });
});

describe('pool de 1 conexão: sem login depois de uma requisição autenticada', () => {
  test('a consulta sem login não vê nenhuma linha, na mesma sessão que servia a A', async () => {
    const pid = await pidUsadoPor(A);
    assert.ok((await c.pedir('/teste/empresa', { token: A.token })).json.equipamentos > 0, 'a A vê os dados dela');
    sonda.registros.length = 0;
    assert.deepEqual((await c.pedir('/teste/publica')).json, VAZIO);
    conferirRegistros(sonda);
    assert.equal(sonda.registros[0].pid, pid, 'mesma sessão');
  });

  test('rotas da API sem token ou com token inválido: 401, sem dados e sem consultar o banco', async () => {
    await pidUsadoPor(A);
    sonda.registros.length = 0;
    for (const rota of [...LISTAS, `/api/os/${A.osId}`, '/api/kpis', '/api/auth/me', '/api/plataforma/empresas']) {
      for (const token of [undefined, 'token.invalido.mesmo']) {
        const res = await c.pedir(rota, { token });
        assert.equal(res.status, 401, rota);
        assert.ok(!res.texto.includes(A.marca), rota);
      }
    }
    assert.equal(sonda.registros.length, 0);
  });

  test('na MESMA conexão HTTP (keep-alive), o contexto da requisição anterior não passa para a seguinte', async () => {
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const pelaMesmaConexao = (path, token) => new Promise((resolve, reject) => {
      http.get({ port: c.porta, host: '127.0.0.1', path, agent, headers: token ? { Authorization: `Bearer ${token}` } : {} }, (res) => {
        const porta = res.socket.localPort;
        let texto = '';
        res.on('data', (d) => { texto += d; });
        res.on('end', () => resolve({ porta, json: JSON.parse(texto) }));
      }).on('error', reject);
    });
    const comLogin = await pelaMesmaConexao('/teste/empresa', A.token);
    const semLogin = await pelaMesmaConexao('/teste/publica');
    agent.destroy();
    assert.ok(comLogin.json.equipamentos > 0);
    assert.equal(semLogin.porta, comLogin.porta, 'mesma conexão HTTP');
    assert.deepEqual(semLogin.json, VAZIO);
  });

  test('usuário desativado com token ainda válido: 401, e quem vem depois não vê nada', async () => {
    await pidUsadoPor(B);
    await A.pool.query('UPDATE usuarios SET ativo = false WHERE id = $1', [A.usuarios.SUPERVISOR.id]);
    try {
      assert.equal((await c.pedir('/api/equipamentos', { token: A.token })).status, 401);
      assert.deepEqual((await c.pedir('/teste/publica')).json, VAZIO);
    } finally {
      await A.pool.query('UPDATE usuarios SET ativo = true WHERE id = $1', [A.usuarios.SUPERVISOR.id]);
    }
    await conferirEmpresaB();
  });

  test('PLATAFORMA e empresa se alternam: nenhum herda o que o outro podia ver', async () => {
    await pidUsadoPor(A);
    const admin = (await c.pedir('/teste/qualquer', { token: c.tokenPlataforma })).json;
    assert.deepEqual([admin.usuarios, admin.equipamentos, admin.pecas, admin.ordens], [0, 0, 0, 0]);
    assert.ok(admin.empresas >= 2, 'o PLATAFORMA vê a lista de empresas');
    const daEmpresa = (await c.pedir('/teste/empresa', { token: A.token })).json;
    assert.deepEqual([daEmpresa.empresas, daEmpresa.solicitacoes], [1, 0]);
    await c.pedir('/teste/qualquer', { token: c.tokenPlataforma });
    assert.deepEqual((await c.pedir('/teste/publica')).json, VAZIO);
    conferirRegistros(sonda, 4);
  });
});

describe('proteções da conexão', () => {
  test('o pool é privado: só o db.js importa o driver pg, e ele não exporta o pool', async () => {
    const src = new URL('../src/', import.meta.url);
    const arquivos = readdirSync(src, { recursive: true }).map(String).filter((f) => f.endsWith('.js'));
    assert.ok(arquivos.length > 15);
    for (const arquivo of arquivos.filter((f) => f !== 'db.js')) {
      const codigo = readFileSync(new URL(arquivo.replaceAll('\\', '/'), src), 'utf8');
      assert.doesNotMatch(codigo, /from 'pg'|import\('pg'\)|require\('pg'\)|new (pg\.)?(Pool|Client)\(/, arquivo);
    }
    for (const proibido of ['pool', 'comConexao', 'garantirContexto']) assert.equal(proibido in c.db, false, proibido);
  });

  test('endpoint "-pooler" do Neon é recusado; o direto e o localhost são aceitos', async () => {
    const { exigirConexaoDireta } = await import('../src/config.js');
    for (const url of ['postgres://u:s@ep-x-1-pooler.sa-east-1.aws.neon.tech/cmms', 'postgres://u:s@EP-X-1-POOLER.neon.tech/cmms']) {
      assert.throws(() => exigirConexaoDireta(url), /endpoint "-pooler"/);
    }
    for (const url of ['postgres://u:s@ep-x-1.sa-east-1.aws.neon.tech/cmms', 'postgres://u:s@localhost:5432/cmms_test']) {
      assert.equal(exigirConexaoDireta(url), url);
    }
  });

  test('a API de verdade não sobe com o "-pooler" (para antes de conectar)', () => {
    const r = spawnSync(process.execPath, ['src/server.js'], {
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: '0',
        DATABASE_URL: 'postgres://maintos_app:x@ep-teste-pooler.invalid/cmms',
        JWT_SECRET: 'x'.repeat(40),
      },
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /endpoint "-pooler"/);
  });

  test('DB_POOL_MAX: padrão 10; aceita inteiro de 1 a 50; recusa valor inválido', async () => {
    const { lerPoolMax } = await import('../src/config.js');
    assert.deepEqual([lerPoolMax(undefined), lerPoolMax(''), lerPoolMax('1'), lerPoolMax('50')], [10, 10, 1, 50]);
    for (const ruim of ['0', '51', '-1', '1.5', 'x']) assert.throws(() => lerPoolMax(ruim), /DB_POOL_MAX/, ruim);
  });
});
