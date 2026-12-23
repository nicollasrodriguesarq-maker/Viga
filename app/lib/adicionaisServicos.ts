// Leva os serviços de um orçamento adicional APROVADO para dentro da obra (aba Serviços, Medições e Cronograma).
//
// Regras:
//  • nunca sobrescreve serviço do contrato: cada serviço do adicional entra como linha própria, "Nome (Adicional: título)";
//  • o serviço guarda em "observação" a marca "Adicional ORC-...": é por ela que o sistema sabe o que já foi levado,
//    então clicar de novo não duplica, e depois de uma revisão aprovada dá para "Atualizar";
//  • a soma dos serviços bate com o valor aprovado (desconto de cada item e desconto geral já aplicados);
//  • nada é apagado: serviço que saiu do adicional só é avisado, porque pode já ter medição ou pagamento.
import { liquidoItem } from './orcamentoCalc'
import { codigoBase } from './revisoes'
import { calcularDatasOrcamento, ritmoValido } from './prazoObra'
import { dataParaISO, hojeISO, modoEfetivoCronograma, type ModoCronograma } from './cronograma'

const BASE = 'https://vupjtoeqltzlnplijnzr.supabase.co/rest/v1'
// Chave pública (anon): o acesso real é decidido pelo token do usuário, injetado em lib/authFetch.ts.
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ1cGp0b2VxbHR6bG5wbGlqbnpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2NTE4MzIsImV4cCI6MjA5NTIyNzgzMn0.gPSHIeM_dFQ_dmR1Ui1GSDLTVkFny2LDe2YtASapgPQ'
const H = { 'Content-Type': 'application/json', apikey: ANON, Authorization: 'Bearer ' + ANON }

const num = (v: any) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0 }
const centavos = (v: number) => Math.round(v * 100) / 100
const quantidadeDe = (i: any) => (i.quantidade === '' || i.quantidade == null ? 1 : num(i.quantidade))

async function pedir(metodo: string, caminho: string, corpo?: unknown): Promise<any> {
  const r = await fetch(`${BASE}/${caminho}`, { method: metodo, headers: { ...H, Prefer: 'return=representation' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) })
  const d = await r.json().catch(() => null)
  if (!r.ok) throw new Error(d?.message || d?.error || 'Erro ' + r.status)
  return d
}

export const marcaDoAdicional = (o: any) => 'Adicional ' + codigoBase(o.codigo)
export const nomeComAdicional = (nome: string, o: any) => `${nome} (Adicional: ${o.titulo_adicional || codigoBase(o.codigo)})`
const nomeOriginal = (nome: string) => String(nome || '').replace(/ \(Adicional:.*\)$/, '')

export function servicosDoAdicional(servicos: any[], o: any): any[] {
  const marca = ` ${marcaDoAdicional(o)} `
  return servicos.filter(s => s.obra_id === o.adicional_obra_id && ` ${s.observacao || ''} `.includes(marca))
}

export interface GrupoServico { nome: string; valor_previsto: number; valor_mao_obra_previsto: number; valor_material_previsto: number; quantidade: number; unidade: string; categoria: string | null; itens: any[] }

// Itens do adicional somados por nome de serviço (o mesmo serviço em dois ambientes vira uma linha só).
export function agruparItens(orc: any, itens: any[]): GrupoServico[] {
  const fator = 1 - num(orc.desconto_percentual) / 100
  const mapa = new Map<string, GrupoServico & { liquido: number }>()
  for (const item of itens) {
    if (item.orcamento_id !== orc.id) continue
    const nome = String(item.servico || '').trim() || 'Item sem nome'
    const g = mapa.get(nome) || { nome, liquido: 0, valor_previsto: 0, valor_mao_obra_previsto: 0, valor_material_previsto: 0, quantidade: 0, unidade: item.unidade || '', categoria: item.categoria || null, itens: [] as any[] }
    const q = quantidadeDe(item)
    g.liquido += liquidoItem(item)
    g.valor_mao_obra_previsto += num(item.preco_mao_obra) * q
    g.valor_material_previsto += num(item.preco_material) * q
    g.quantidade += q
    if (!g.categoria && item.categoria) g.categoria = item.categoria
    g.itens.push(item)
    mapa.set(nome, g)
  }
  const grupos = [...mapa.values()]
  const total = centavos(grupos.reduce((a, g) => a + g.liquido, 0) * fator)
  let soma = 0
  return grupos.map(({ liquido, ...g }, i) => {
    // o último recebe a sobra do arredondamento: a soma das linhas fica igual ao valor aprovado
    const valor = i === grupos.length - 1 ? centavos(total - soma) : centavos(liquido * fator)
    soma = centavos(soma + valor)
    return { ...g, valor_previsto: valor, valor_mao_obra_previsto: centavos(g.valor_mao_obra_previsto), valor_material_previsto: centavos(g.valor_material_previsto), quantidade: Math.round(g.quantidade * 1000) / 1000 }
  })
}

const CAMPOS = ['valor_previsto', 'valor_mao_obra_previsto', 'valor_material_previsto', 'quantidade'] as const
const mudou = (s: any, g: GrupoServico) => CAMPOS.some(c => Math.abs(num(s[c]) - g[c]) > 0.005) || (s.unidade || '') !== g.unidade

export interface PlanoServicos { estado: 'sem_itens' | 'fora' | 'atualizar' | 'ok'; novos: GrupoServico[]; atualizar: { servico: any; grupo: GrupoServico }[]; naObra: any[]; sobrando: any[]; total: number }

export function planejarServicos(orc: any, itens: any[], servicosObra: any[]): PlanoServicos {
  const grupos = agruparItens(orc, itens)
  const naObra = servicosDoAdicional(servicosObra, orc)
  const usados = new Set<string>()
  const novos: GrupoServico[] = []
  const atualizar: { servico: any; grupo: GrupoServico }[] = []
  for (const grupo of grupos) {
    const s = naObra.find(x => !usados.has(x.id) && nomeOriginal(x.nome) === grupo.nome)
    if (!s) { novos.push(grupo); continue }
    usados.add(s.id)
    if (mudou(s, grupo)) atualizar.push({ servico: s, grupo })
  }
  const sobrando = naObra.filter(s => !usados.has(s.id))
  const estado = grupos.length === 0 ? 'sem_itens' : naObra.length === 0 ? 'fora' : novos.length || atualizar.length ? 'atualizar' : 'ok'
  return { estado, novos, atualizar, naObra, sobrando, total: centavos(grupos.reduce((a, g) => a + g.valor_previsto, 0)) }
}

export interface ResultadoLevar { criados: number; atualizados: number; sobrando: string[]; etapas: number; modo: ModoCronograma | null; fimEtapas: string | null; previsaoObra: string | null; falhaCronograma: string | null }

export async function levarServicosParaObra(obraId: string, orcamentoId: string): Promise<ResultadoLevar> {
  // tudo buscado na hora: a tela pode estar desatualizada (outra pessoa mudou o status, por exemplo)
  const orc = (await pedir('GET', `orcamentos?id=eq.${orcamentoId}`))[0]
  if (!orc || orc.adicional_obra_id !== obraId) throw new Error('Este orçamento não é mais um adicional desta obra.')
  if (orc.status !== 'aprovado') throw new Error('Só dá para levar os serviços de um adicional aprovado.')
  const [obras, itens, servicos, etapas] = await Promise.all([
    pedir('GET', `obras?id=eq.${obraId}`),
    pedir('GET', `orcamento_itens?orcamento_id=eq.${orcamentoId}&order=created_at`),
    pedir('GET', `obra_servicos?obra_id=eq.${obraId}`),
    pedir('GET', `cronograma_etapas?obra_id=eq.${obraId}`),
  ])
  const obra = obras[0]
  if (!obra) throw new Error('Obra não encontrada.')
  const plano = planejarServicos(orc, itens, servicos)
  if (plano.estado === 'sem_itens') throw new Error('Este adicional ainda não tem itens.')

  let ordem = Math.max(0, ...servicos.map((s: any) => s.ordem || 0))
  const marca = marcaDoAdicional(orc) + (orc.titulo_adicional ? ' — ' + orc.titulo_adicional : '')
  const criados: any[] = plano.novos.length ? await pedir('POST', 'obra_servicos', plano.novos.map(({ itens: _itens, nome, ...dados }) => ({
    obra_id: obraId, nome: nomeComAdicional(nome, orc), ...dados, valor_realizado: 0, status: 'pendente', observacao: marca, ordem: ++ordem,
  }))) : []
  for (const { servico, grupo } of plano.atualizar) {
    const { itens: _itens, nome: _nome, ...dados } = grupo
    await pedir('PATCH', `obra_servicos?id=eq.${servico.id}`, dados)
  }

  const modo = modoEfetivoCronograma(obra, etapas)
  const resultado: ResultadoLevar = { criados: criados.length, atualizados: plano.atualizar.length, sobrando: plano.sobrando.map(s => s.nome), etapas: 0, modo, fimEtapas: null, previsaoObra: obra.data_previsao || null, falhaCronograma: null }
  if (modo !== 'orcamento' && modo !== 'servicos') return resultado // cronograma manual ou ainda não montado: a pessoa decide

  // Cronograma: os serviços adicionais entram depois da última etapa já marcada (e nunca no passado).
  try {
    const ultimoFim = etapas.map((e: any) => e.data_fim_prevista).filter(Boolean).sort().pop()
    let inicio = obra.data_inicio && obra.data_inicio > hojeISO() ? obra.data_inicio : hojeISO()
    if (ultimoFim && ultimoFim >= inicio) { const d = new Date(ultimoFim + 'T00:00:00'); d.setDate(d.getDate() + 1); inicio = dataParaISO(d) }
    const [banco, ambientes] = await Promise.all([
      pedir('GET', 'banco_itens?select=id,tempo_execucao,tempo_execucao_unidade'),
      pedir('GET', `orcamento_ambientes?orcamento_id=eq.${orcamentoId}`),
    ])
    let ordemEtapa = Math.max(0, ...etapas.map((e: any) => e.ordem || 0))
    const datar = (lista: any[]) => calcularDatasOrcamento(lista, inicio, obra.dias_trabalho || 'seg_sex', banco, ritmoValido(obra.ritmo_execucao), ambientes)
    let novas: any[] = []
    if (modo === 'orcamento') {
      const jaTem = new Set(etapas.map((e: any) => e.orcamento_item_id).filter(Boolean))
      const faltam = itens.filter((i: any) => !jaTem.has(i.id))
      novas = faltam.length ? datar(faltam).map(({ item, inicio: de, fim }) => ({
        obra_id: obraId, orcamento_item_id: item.id, nome: nomeComAdicional(item.servico, orc), categoria: item.categoria || null,
        data_inicio_prevista: de, data_fim_prevista: fim, status: 'pendente', ordem: ++ordemEtapa,
      })) : []
    } else {
      const jaTem = new Set(etapas.map((e: any) => e.servico_id).filter(Boolean))
      const semEtapa = [...criados, ...plano.naObra].filter(s => !jaTem.has(s.id))
      const datas = semEtapa.length ? datar(itens) : []
      novas = semEtapa.flatMap(s => {
        const dele = datas.filter(d => (String(d.item.servico || '').trim() || 'Item sem nome') === nomeOriginal(s.nome))
        if (!dele.length) return []
        return [{ obra_id: obraId, servico_id: s.id, data_inicio_prevista: dele.map(d => d.inicio).sort()[0], data_fim_prevista: dele.map(d => d.fim).sort().pop(), status: 'pendente', ordem: ++ordemEtapa }]
      })
    }
    if (novas.length) {
      await pedir('POST', 'cronograma_etapas', novas)
      resultado.etapas = novas.length
      resultado.fimEtapas = novas.map(e => e.data_fim_prevista).sort().pop() || null
    }
  } catch (e: any) { resultado.falhaCronograma = e?.message || 'erro ao criar as etapas' }
  return resultado
}

// Itens dos adicionais aprovados de uma obra: entram junto quando o cronograma é montado "a partir do orçamento".
export function itensDosAdicionais(orcamentos: any[], orcItens: any[], obraId: string): any[] {
  const aprovados = new Map(orcamentos.filter(o => o.adicional_obra_id === obraId && !o.revisao_de && o.status === 'aprovado').map(o => [o.id, o]))
  return orcItens.filter(i => aprovados.has(i.orcamento_id)).map(i => ({ ...i, servico: nomeComAdicional(i.servico, aprovados.get(i.orcamento_id)) }))
}
