// O contexto da empresa NÃO vaza com requisições CONCORRENTES (#41): dezenas de requisições
// das empresas A e B (e sem login) ao mesmo tempo, disputando um pool de 3 conexões.
// Ver contexto-apoio.js: a sonda confere o contexto REAL no banco antes de cada SQL.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { montarCenario, soDaPropriaEmpresa, conferirRegistros } from './contexto-apoio.js';

const POOL = 3;
const ROTAS = ['/api/os?limit=200', '/api/equipamentos', '/api/pecas', '/api/usuarios', '/api/kpis', '/api/auth/me'];

let c;
let A;
let B;
let sonda;

before(async () => {
  c = await montarCenario({ poolMax: POOL });
  ({ A, B, sonda } = c);
});
after(() => c.desmontar());
beforeEach(() => sonda.limpar());

const semDadosDeNinguem = (res, rotulo) => {
  assert.ok(!res.texto.includes(A.marca) && !res.texto.includes(B.marca), `${rotulo}: VAZAMENTO`);
};

test('96 requisições simultâneas de A, B e sem login: nenhuma resposta tem dados de outra empresa', async () => {
  const pedidos = Array.from({ length: 96 }, (_, i) => {
    const [eu, outra] = i % 2 ? [B, A] : [A, B];
    if (i % 8 === 6) return { rota: '/teste/publica' };
    if (i % 8 === 7) return { rota: `/api/os/${outra.osId}`, eu, outra, alheia: true };
    return { rota: ROTAS[Math.floor(i / 2) % ROTAS.length], eu, outra };
  });
  const respostas = await Promise.all(pedidos.map(({ rota, eu }) => c.pedir(rota, { token: eu?.token })));

  respostas.forEach((res, i) => {
    const { rota, eu, outra, alheia } = pedidos[i];
    const rotulo = `pedido ${i} ${rota}`;
    if (!eu) {
      assert.equal(res.status, 200, rotulo);
      assert.ok(Object.values(res.json).every((n) => n === 0), `${rotulo}: sem login viu ${res.texto}`);
    } else if (alheia) {
      assert.equal(res.status, 404, rotulo);
      semDadosDeNinguem(res, rotulo);
    } else {
      soDaPropriaEmpresa(res, eu, outra, rotulo);
    }
  });

  conferirRegistros(sonda, 70);
  const pids = new Set(sonda.registros.map((r) => r.pid));
  assert.equal(pids.size, POOL, 'as 3 conexões foram usadas');
  for (const pid of pids) {
    const empresas = new Set(sonda.registros.filter((r) => r.pid === pid).map((r) => r.real.empresa));
    assert.ok(empresas.has(String(A.id)) && empresas.has(String(B.id)), 'cada sessão atendeu as DUAS empresas');
  }
  assert.ok(sonda.trocas > 0, 'houve trocas de contexto entre a sessão e a consulta');
});

test('escritas simultâneas: cada OS aberta fica na empresa de quem abriu', async () => {
  const pedidos = Array.from({ length: 20 }, (_, i) => (i % 2 ? [B, A] : [A, B]));
  const respostas = await Promise.all(pedidos.map(([eu], i) => c.pedir('/api/os', {
    token: eu.token, metodo: 'POST', corpo: { equipamentoId: eu.equipamento.id, descricao: `${eu.marca} concorrente ${i}` },
  })));
  respostas.forEach((res, i) => {
    assert.equal(res.status, 201, res.texto);
    const [eu, outra] = pedidos[i];
    assert.ok(res.texto.includes(eu.marca) && !res.texto.includes(outra.marca), `OS ${i}`);
  });
  for (const eu of [A, B]) {
    const { rows } = await eu.pool.query(
      'SELECT empresa_id, aberta_por FROM ordens_servico WHERE descricao LIKE $1', [`${eu.marca} concorrente%`]);
    assert.equal(rows.length, 10);
    for (const r of rows) assert.deepEqual(r, { empresa_id: eu.id, aberta_por: eu.usuarios.SUPERVISOR.id });
  }
  conferirRegistros(sonda, 60);
});

test('com falhas no meio (erro do banco e resposta perdida): há 500, mas nunca dados da outra empresa', async () => {
  let n = 0;
  sonda.interferir = () => {
    n += 1;
    if (n % 11 === 0) return 'resposta-perdida';
    return n % 7 === 0 ? 'erro-no-banco' : undefined;
  };
  const pedidos = Array.from({ length: 72 }, (_, i) => {
    if (i % 6 === 5) return { rota: '/teste/publica' };
    return { rota: ROTAS[i % 4], eu: i % 2 ? B : A, outra: i % 2 ? A : B };
  });
  const respostas = await Promise.all(pedidos.map(({ rota, eu }) => c.pedir(rota, { token: eu?.token })));
  const status = { 200: 0, 500: 0 };
  respostas.forEach((res, i) => {
    const { rota, eu, outra } = pedidos[i];
    assert.ok(res.status in status, `pedido ${i}: ${res.status}`);
    status[res.status] += 1;
    if (res.status === 500) semDadosDeNinguem(res, `pedido ${i}`);
    else if (eu) soDaPropriaEmpresa(res, eu, outra, `pedido ${i} ${rota}`);
    else assert.ok(Object.values(res.json).every((x) => x === 0), `pedido ${i}: sem login viu ${res.texto}`);
  });
  assert.ok(status[500] >= 5 && status[200] >= 20, `o teste precisa de falhas e sucessos: ${JSON.stringify(status)}`);
  conferirRegistros(sonda, 20);

  // depois da confusão, tudo volta ao normal
  sonda.limpar();
  for (const [eu, outra] of [[A, B], [B, A]]) {
    soDaPropriaEmpresa(await c.pedir('/api/equipamentos', { token: eu.token }), eu, outra, 'depois das falhas');
  }
  conferirRegistros(sonda, 2);
});
