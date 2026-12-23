// Orçamentos adicionais de uma obra.
//
// Um adicional é um orçamento comum (mesmos itens, proposta em PDF, revisões e status) ligado à obra pela coluna
// `adicional_obra_id`. A coluna `obra_id` continua sendo só a do orçamento original, o que gerou a obra.
//
// Valor total da obra = valor do contrato original (obras.valor_contrato, que não é alterado) + adicionais APROVADOS.
// Assim, reprovar ou desvincular um adicional desfaz a soma sozinho, sem "consertar" o contrato na mão.

const SUPABASE_URL = 'https://vupjtoeqltzlnplijnzr.supabase.co'
const BASE = SUPABASE_URL + '/rest/v1'
// Chave pública (anon): o acesso real é decidido pelo token do usuário, injetado em lib/authFetch.ts.
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ1cGp0b2VxbHR6bG5wbGlqbnpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2NTE4MzIsImV4cCI6MjA5NTIyNzgzMn0.gPSHIeM_dFQ_dmR1Ui1GSDLTVkFny2LDe2YtASapgPQ'
const H = { 'Content-Type': 'application/json', apikey: ANON, Authorization: 'Bearer ' + ANON }

export const AVISO_SQL_ADICIONAIS = 'Para ativar esta função, rode o arquivo sql/2026-12-22_adicionais_e_anexos_orcamento.sql no Supabase (SQL Editor).'

const num = (v: any) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0 }
const centavos = (v: number) => Math.round(v * 100) / 100

// Mesmo cálculo do "Transformar em Obra": total dos itens (já com o desconto de cada um) menos o desconto geral.
export const valorDoOrcamento = (o: any) => centavos(num(o?.total_geral) * (1 - num(o?.desconto_percentual) / 100))

export function adicionaisDaObra(orcamentos: any[], obraId: string): any[] {
  return orcamentos.filter(o => o.adicional_obra_id === obraId && !o.revisao_de)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
}
export const somaAdicionaisAprovados = (orcamentos: any[], obraId: string) =>
  centavos(adicionaisDaObra(orcamentos, obraId).filter(o => o.status === 'aprovado').reduce((a, o) => a + valorDoOrcamento(o), 0))
export const valorTotalObra = (obra: any, orcamentos: any[]) => centavos(num(obra?.valor_contrato) + somaAdicionaisAprovados(orcamentos, obra?.id))

async function pedir(metodo: string, caminho: string, corpo?: unknown): Promise<any> {
  const r = await fetch(`${BASE}/${caminho}`, { method: metodo, headers: { ...H, Prefer: 'return=representation' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) })
  const d = await r.json().catch(() => null)
  if (!r.ok) throw new Error(d?.message || d?.error || 'Erro ' + r.status)
  return d
}

// Para as telas que não carregam a tabela de orçamentos inteira (Financeiro, Dashboard): soma por obra.
// Antes de o SQL rodar, devolve vazio e a tela mostra só o contrato original.
export async function buscarSomaAdicionais(): Promise<Record<string, number>> {
  try {
    const l: any[] = await pedir('GET', 'orcamentos?adicional_obra_id=not.is.null&revisao_de=is.null&status=eq.aprovado&select=adicional_obra_id,total_geral,desconto_percentual')
    const soma: Record<string, number> = {}
    for (const o of l) soma[o.adicional_obra_id] = centavos((soma[o.adicional_obra_id] || 0) + valorDoOrcamento(o))
    return soma
  } catch { return {} }
}

export async function adicionaisAtivados(): Promise<boolean> {
  try { await pedir('GET', 'orcamentos?select=adicional_obra_id,titulo_adicional&limit=1'); return true } catch { return false }
}

async function proximoCodigo(): Promise<string> {
  const prefixo = 'ORC-' + new Date().getFullYear() + '-'
  const l: any[] = await pedir('GET', `orcamentos?select=codigo&codigo=like.${prefixo}*&limit=2000`)
  const maior = l.reduce((m, o) => { const n = parseInt(String(o.codigo).slice(prefixo.length), 10); return Number.isFinite(n) && n > m ? n : m }, 0)
  return prefixo + String(maior + 1).padStart(3, '0')
}

// Cria o adicional já preenchido com o cliente da obra (rascunho, sem mexer no Pipeline do CRM).
export async function criarAdicional(obra: any, titulo: string, usuarioId: string | null): Promise<any> {
  const criado = await pedir('POST', 'orcamentos', {
    codigo: await proximoCodigo(), cliente_nome: obra.cliente || obra.nome, endereco: obra.endereco || '', condicao_pagamento: '', validade_dias: 30,
    observacao: '', tipo_execucao: obra.tipo_execucao === 'projeto' ? 'projeto' : 'obra', status: 'rascunho', total_material: 0, total_mao_obra: 0, total_geral: 0, desconto: 0,
    ...(obra.cliente_id ? { cliente_id: obra.cliente_id } : {}), ...(obra.contato_id ? { contato_id: obra.contato_id } : {}), ...(obra.contato_nome ? { contato_nome: obra.contato_nome } : {}),
    criado_por: usuarioId, adicional_obra_id: obra.id, titulo_adicional: titulo.trim(),
  })
  const orc = criado[0]
  await pedir('POST', 'orcamento_ambientes', { orcamento_id: orc.id, nome: 'Geral', ordem: 0 }).catch(() => {}) // o ambiente pode ser criado depois
  return orc
}

export async function atualizarOrcamento(id: string, dados: Record<string, unknown>) {
  const d = await pedir('PATCH', `orcamentos?id=eq.${id}`, dados)
  if (!d?.length) throw new Error('Nada foi alterado (sem permissão ou o orçamento não existe mais)')
  return d[0]
}

export async function carregarSolicitacoesAprovadas(usuarioId: string): Promise<string[]> {
  try { return (await pedir('GET', `orcamento_solicitacoes?solicitante_id=eq.${usuarioId}&status=eq.aprovado&select=orcamento_id`)).map((s: any) => s.orcamento_id) } catch { return [] }
}
