'use client'
import { useState, useEffect, Fragment } from 'react'
import { paginasLevantamentoEncarte } from '../lib/propostaLevantamento'
import { escreverRelatorio } from '../lib/imagem'
import Layout from '../components/Layout'
import { obterMinhasPermissoes, temAcessoModulo } from '../lib/permissoes'
import SeletorClienteCrm from '../components/SeletorClienteCrm'
import ResponsavelDoDocumento from '../components/ResponsavelDoDocumento'
import { rotuloRev, codigoBase, codigoComRev, compararRevisoes, dataBRts } from '../lib/revisoes'
import { brutoItem, descontoItem, liquidoItem, custoItem, pctDescontoItem, fatorDesconto, tipoDescontoItem, ratearDescontoGeral } from '../lib/orcamentoCalc'
import { CLIENTE_CRM_VAZIO, registrarClienteNoCrmInterativo, validarClienteCrm, type ValorClienteCrm } from '../lib/clienteCrm'
import { CHAVE, prepararAlvo, useAbrirAlvo } from '../lib/abrirAlvo'
import AnexosOrcamento from '../components/AnexosOrcamento'
import { enviarAnexoOrcamento, listarAnexosOrcamento, removerArquivosDoOrcamento, tipoPeloArquivo } from '../lib/anexosOrcamento'
import { atualizarPipelineDaProposta } from '../lib/propostaPipeline'
import AvisoAutomatico from '../components/AvisoAutomatico'
import { calcularDatasOrcamento, calcularPrazoProposta, RITMOS, ritmoValido, tipoDoItem, type Ritmo } from '../lib/prazoObra'

const BASE = 'https://vupjtoeqltzlnplijnzr.supabase.co/rest/v1'
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ1cGp0b2VxbHR6bG5wbGlqbnpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2NTE4MzIsImV4cCI6MjA5NTIyNzgzMn0.gPSHIeM_dFQ_dmR1Ui1GSDLTVkFny2LDe2YtASapgPQ'
const H = { 'Content-Type': 'application/json', 'apikey': ANON, 'Authorization': 'Bearer ' + ANON }

const fmt = (v: number) => Number(v||0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const fmtN = (v: number) => Number(v||0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })

async function buscar(tabela: string, q = '') {
  try { const r = await fetch(BASE + '/' + tabela + q, { headers: H }); const d = await r.json(); return Array.isArray(d) ? d : [] } catch { return [] }
}
async function criar(tabela: string, dados: object) {
  try { const r = await fetch(BASE + '/' + tabela, { method: 'POST', headers: { ...H, 'Prefer': 'return=representation' }, body: JSON.stringify(dados) }); const d = await r.json(); return Array.isArray(d) ? d[0] : d } catch { return null }
}
async function editar(tabela: string, id: string, dados: object): Promise<boolean> {
  try { const r = await fetch(BASE + '/' + tabela + '?id=eq.' + id, { method: 'PATCH', headers: H, body: JSON.stringify(dados) }); return r.ok } catch { return false }
}
async function remover(tabela: string, id: string) {
  try { await fetch(BASE + '/' + tabela + '?id=eq.' + id, { method: 'DELETE', headers: H }) } catch {}
}

// Gravações que NÃO engolem erro — usadas na criação de revisões, que precisa ser tudo-ou-nada.
async function gravar(tabela: string, dados: object): Promise<any> {
  const r = await fetch(BASE + '/' + tabela, { method: 'POST', headers: { ...H, 'Prefer': 'return=representation' }, body: JSON.stringify(dados) })
  const d = await r.json().catch(() => null)
  if (!r.ok) throw new Error(d?.message || ('erro ' + r.status))
  return Array.isArray(d) ? d[0] : d
}
async function gravarVarios(tabela: string, dados: object[]): Promise<any[]> {
  const r = await fetch(BASE + '/' + tabela, { method: 'POST', headers: { ...H, 'Prefer': 'return=representation' }, body: JSON.stringify(dados) })
  const d = await r.json().catch(() => null)
  if (!r.ok || !Array.isArray(d)) throw new Error(d?.message || ('erro ' + r.status))
  return d
}
async function gravarEdicao(tabela: string, id: string, dados: object) {
  const r = await fetch(BASE + '/' + tabela + '?id=eq.' + id, { method: 'PATCH', headers: H, body: JSON.stringify(dados) })
  if (!r.ok) { const d = await r.json().catch(() => null); throw new Error(d?.message || ('erro ' + r.status)) }
}

const STATUS_ORC: Record<string, string> = {
  rascunho: 'Rascunho',
  enviado: 'Enviado',
  aprovado: 'Aprovado',
  reprovado: 'Reprovado',
  expirado: 'Expirado',
}
const STATUS_BADGE: Record<string, string> = {
  rascunho: 'bg-on-surface-variant/10 text-on-surface-variant border-on-surface-variant/20',
  enviado: 'bg-primary/10 text-primary border-primary/20',
  aprovado: 'bg-primary-container/10 text-primary-container border-primary-container/20',
  reprovado: 'bg-error/10 text-error border-error/20',
  expirado: 'bg-tertiary/10 text-tertiary border-tertiary/20',
}
const TIPOS_EXECUCAO = [{ v: 'obra', l: '🏗️ Execução de Obra' }, { v: 'projeto', l: '📐 Execução de Projeto' }]
const EXECUCAO_NOME: Record<string, string> = { obra: '🏗️ Obra', projeto: '📐 Projeto' }
const EXECUCAO_BADGE: Record<string, string> = {
  obra: 'bg-primary/10 text-primary border-primary/20',
  projeto: 'bg-secondary/10 text-secondary border-secondary/20',
}
const UNIDADES = ['m²', 'm³', 'ml', 'un', 'vb', 'cj', 'kg', 'hr']
// Ordem = sequência real de execução de obra (usada para ordenar/agrupar itens e etapas).
const CATEGORIAS = ['Serviços Preliminares', 'Demolição e Remoção', 'Terraplanagem e Fundação', 'Estrutura', 'Alvenaria', 'Cobertura', 'Impermeabilização', 'Instalações Elétricas', 'Instalações Hidráulicas', 'Instalações de Gás', 'Instalações de Incêndio', 'Climatização (AC)', 'Revestimento de Parede', 'Revestimento de Piso', 'Forro', 'Esquadrias', 'Vidraçaria', 'Serralheria', 'Marmoraria', 'Louças e Metais', 'Marcenaria', 'Pintura', 'Mobiliário', 'Paisagismo', 'Limpeza Pós-Obra', 'Outros']

function ordemCategoria(categoria: string | null | undefined) {
  const idx = CATEGORIAS.indexOf(categoria || '')
  return idx === -1 ? CATEGORIAS.length : idx
}
function ordenarPorCategoria(itensList: any[]) {
  return [...itensList].sort((a, b) => ordemCategoria(a.categoria) - ordemCategoria(b.categoria))
}

function calcularValorUnitario(precoMaterial: number, precoMaoObra: number, lucroPct: number, impostoPct: number) {
  return (precoMaterial + precoMaoObra) * (1 + (lucroPct || 0) / 100) * (1 + (impostoPct || 0) / 100)
}
// Total do item JÁ com o desconto próprio do item (preço de tabela − desconto). Tudo (totais, obra, proposta) usa este valor.
function calcularTotalItem(item: any) {
  return liquidoItem(item)
}
// Para documentos voltados ao cliente: material e mão de obra já com lucro/imposto embutidos,
// distribuídos proporcionalmente para que a soma bata exatamente com o total do item.
function valoresProposta(item: any, embutirDesconto = false) {
  const qtd = parseFloat(item.quantidade || 1)
  const mult = (1 + (parseFloat(item.lucro_percentual || 0)) / 100) * (1 + (parseFloat(item.imposto_percentual || 0)) / 100) * (embutirDesconto ? fatorDesconto(item) : 1)
  return {
    material: parseFloat(item.preco_material || 0) * qtd * mult,
    maoObra: parseFloat(item.preco_mao_obra || 0) * qtd * mult,
  }
}
const rotuloDesconto = (item: any) => (tipoDescontoItem(item) === 'percentual' ? parseFloat(item.desconto_item_valor || 0) : pctDescontoItem(item)).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + '%'

// classes reutilizáveis
const inputCls = 'w-full bg-surface-container-low border border-outline-variant rounded-lg text-on-surface px-3.5 py-2.5 text-sm outline-none focus:border-primary transition-all placeholder:text-on-surface-variant/50'
const labelCls = 'text-[11px] text-on-surface-variant font-semibold uppercase tracking-wide block mb-1.5'
const btnPrimaryCls = 'bg-primary text-on-primary rounded-lg px-4 py-2.5 text-sm font-bold hover:opacity-90 transition-all cursor-pointer'
const btnSecondaryCls = 'bg-surface-container-low border border-outline-variant text-on-surface-variant rounded-lg px-4 py-2.5 text-sm hover:bg-surface-variant transition-all cursor-pointer'
const btnDangerSmCls = 'bg-error/10 border border-error/30 text-error rounded-md px-2.5 py-1 text-xs hover:bg-error/20 transition-all cursor-pointer'
const btnEditSmCls = 'bg-primary/10 border border-primary/30 text-primary rounded-md px-2.5 py-1 text-xs hover:bg-primary/20 transition-all cursor-pointer'
const cardCls = 'bg-surface-container border border-outline-variant rounded-xl p-5'
const sectionCls = 'bg-surface-container border border-outline-variant rounded-xl p-5 mb-4'
const tabActiveCls = 'px-4 py-2 rounded-lg border border-primary bg-primary/10 text-primary text-sm font-semibold cursor-pointer transition-all'
const tabInactiveCls = 'px-4 py-2 rounded-lg border border-outline-variant bg-surface-container text-on-surface-variant text-sm font-semibold cursor-pointer hover:bg-surface-variant/50 transition-all'

export default function Orcamento() {
  const [orcamentos, setOrcamentos] = useState<any[]>([])
  const [ambientes, setAmbientes] = useState<any[]>([])
  const [itens, setItens] = useState<any[]>([])
  const [bancoItens, setBancoItens] = useState<any[]>([])
  const [obras, setObras] = useState<any[]>([])
  const [crmLeads, setCrmLeads] = useState<any[]>([])
  const [clienteCrm, setClienteCrm] = useState<ValorClienteCrm>(CLIENTE_CRM_VAZIO)
  const [loading, setLoading] = useState(true)
  const [avisoAuto, setAvisoAuto] = useState('')
  const [ritmo, setRitmo] = useState<Ritmo>('equilibrado')
  const [detalhe, setDetalhe] = useState<any>(null)
  const [abaDetalhe, setAbaDetalhe] = useState('itens')
  const [qtdArquivos, setQtdArquivos] = useState(0)
  const [arquivosNovos, setArquivosNovos] = useState<File[]>([])
  const [criando, setCriando] = useState(false)
  const [ambienteAtivo, setAmbienteAtivo] = useState<any>(null)
  // o ritmo de execução escolhido fica salvo na proposta (e vai para a obra); sem escolha, vale o recomendado
  useEffect(() => { setRitmo(ritmoValido(detalhe?.ritmo_execucao)) }, [detalhe?.id])
  const [janela, setJanela] = useState<string | null>(null)
  const [busca, setBusca] = useState('')
  const [buscaBanco, setBuscaBanco] = useState('')
  const [userEmail, setUserEmail] = useState('')
  const [filtro, setFiltro] = useState('todos')
  const [filtroExecucao, setFiltroExecucao] = useState('todos')
  const [meuId, setMeuId] = useState('')
  const [souAdmin, setSouAdmin] = useState(false)
  const [solicitacoes, setSolicitacoes] = useState<any[]>([])

  const [telaBanco, setTelaBanco] = useState(false)
  const [abaBanco, setAbaBanco] = useState<'obras' | 'house_flipping'>('obras')
  const [mostrarSugestoes, setMostrarSugestoes] = useState(false)

  const [fOrc, setFOrc] = useState({ codigo: '', cliente_nome: '', endereco: '', condicao_pagamento: '', validade_dias: '30', observacao: '', tipo_execucao: 'obra', crm_lead_id: '' })
  const [fItem, setFItem] = useState({ servico: '', descricao: '', categoria: '', banco_item_id: '', quantidade: '', unidade: 'm²', preco_material: '', preco_mao_obra: '', lucro_percentual: '20', imposto_percentual: '0', tempo_execucao: '', tempo_execucao_unidade: 'dias' })
  const [editItem, setEditItem] = useState<any>(null)
  const [fBanco, setFBanco] = useState({ nome: '', unidade: 'm²', categoria: '', preco_material: '', preco_mao_obra: '', lucro_percentual: '20', imposto_percentual: '0', tempo_execucao: '', tempo_execucao_unidade: 'dias', tipo_banco: 'obras' })
  const [composicao, setComposicao] = useState<any[]>([])
  const [fComp, setFComp] = useState({ material_nome: '', quantidade: '1', unidade: 'un', preco_unitario: '' })
  const [usarComposicao, setUsarComposicao] = useState(false)
  const [editBanco, setEditBanco] = useState<any>(null)
  const [fAmb, setFAmb] = useState('')
  const [dupAmb, setDupAmb] = useState<null | { origem: any; nome: string; salvando: boolean }>(null)
  const [fTransformar, setFTransformar] = useState({ data_inicio: '', dias_trabalho: 'seg_sex', periodo_trabalho: 'comercial' })
  const [regimeProposta, setRegimeProposta] = useState('seg_sex')
  const [observacaoProposta, setObservacaoProposta] = useState('')
  const [motivoRevisao, setMotivoRevisao] = useState('')
  const [descTipo, setDescTipo] = useState<'percentual' | 'valor'>('percentual')
  const [descValor, setDescValor] = useState('')
  const [descMotivo, setDescMotivo] = useState('')
  const [criandoRev, setCriandoRev] = useState(false)
  const [cmp, setCmp] = useState<{ de: string; para: string }>({ de: '', para: '' })

  useEffect(() => {
    if (!localStorage.getItem('viga_token')) { window.location.href = '/'; return }
    setUserEmail(localStorage.getItem('viga_email') || '')
    obterMinhasPermissoes().then(perm => {
      if (!temAcessoModulo(perm, 'orcamento')) { window.location.href = '/'; return }
      if (perm) { setMeuId(perm.id); setSouAdmin(perm.role === 'admin') }
    })
    carregar()
  }, [])

  const idArquivos = detalhe ? (detalhe.revisao_de || detalhe.id) : ''
  useEffect(() => {
    setQtdArquivos(0)
    if (idArquivos) listarAnexosOrcamento(idArquivos).then(l => setQtdArquivos(l?.length || 0)).catch(() => {})
  }, [idArquivos])

  // abre o orçamento apontado por um alerta (ou vindo do Levantamento)
  useAbrirAlvo(CHAVE.orcamento, !loading, async id => {
    const r = await buscar('orcamentos', '?id=eq.' + id)
    if (r[0]) { setDetalhe(r[0]); setAmbienteAtivo(null); setAbaDetalhe('itens') }
  })

  function sair() {
    localStorage.removeItem('viga_token')
    localStorage.removeItem('viga_refresh_token')
    localStorage.removeItem('viga_email')
    window.location.href = '/'
  }

  async function carregar() {
    setLoading(true)
    const [o, a, it, b, ob, s, cl] = await Promise.all([
      buscar('orcamentos', '?order=created_at.desc'),
      buscar('orcamento_ambientes', '?order=ordem'),
      buscar('orcamento_itens', '?order=created_at'),
      buscar('banco_itens', '?order=nome'),
      buscar('obras', '?select=id,nome,dias_trabalho&order=nome'),
      buscar('orcamento_solicitacoes', '?order=created_at.desc'),
      buscar('crm_leads', '?select=id,codigo,nome&order=nome'),
    ])
    setOrcamentos(o); setAmbientes(a); setItens(it); setBancoItens(b); setObras(ob); setSolicitacoes(s); setCrmLeads(cl)
    setLoading(false)
  }

  // Usa o maior número já usado (não a contagem) — se algum orçamento do ano foi
  // excluído, contar de novo geraria um código repetido e o insert seria rejeitado (409).
  function gerarCodigo(lista: any[]) {
    const a = new Date().getFullYear()
    const prefixo = 'ORC-' + a + '-'
    const maior = lista.reduce((m, l) => {
      if (!l.codigo?.startsWith(prefixo)) return m
      const n = parseInt(l.codigo.slice(prefixo.length), 10)
      return Number.isFinite(n) && n > m ? n : m
    }, 0)
    return prefixo + String(maior + 1).padStart(3, '0')
  }

  async function salvarOrcamento() {
    const erroCrm = validarClienteCrm(clienteCrm, fOrc.cliente_nome)
    if (erroCrm) return alert(erroCrm)
    const codigo = fOrc.codigo || gerarCodigo(orcamentos)
    // Cadastra o cliente na Agenda de Clientes e o lead no Pipeline (ou vincula o lead escolhido)
    const crm = await registrarClienteNoCrmInterativo(clienteCrm, {
      origem: 'orcamento', rotulo: 'Orçamento ' + codigo, nome: fOrc.cliente_nome,
      telefone: clienteCrm.telefone, email: clienteCrm.email, endereco: fOrc.endereco, responsavelId: meuId || null,
    })
    if (!crm) return
    const dados = {
      codigo,
      cliente_nome: crm.nomeCliente || fOrc.cliente_nome,
      endereco: fOrc.endereco,
      condicao_pagamento: fOrc.condicao_pagamento,
      validade_dias: parseInt(fOrc.validade_dias || '30'),
      observacao: fOrc.observacao,
      tipo_execucao: fOrc.tipo_execucao,
      crm_lead_id: crm.leadId,
      cliente_id: crm.clienteId,
      contato_id: crm.contatoId,
      contato_nome: crm.contatoNome,
      status: 'rascunho',
      total_material: 0,
      total_mao_obra: 0,
      total_geral: 0,
      desconto: 0,
      criado_por: meuId || null,
    }
    const orc = await criar('orcamentos', dados)
    let orcId = orc?.id
    if (orcId) {
      await criar('orcamento_ambientes', { orcamento_id: orcId, nome: 'Geral', ordem: 0 })
      const falhas: string[] = []
      for (const f of arquivosNovos) {
        try { await enviarAnexoOrcamento(orcId, f, tipoPeloArquivo(f), meuId || null) } catch (e: any) { falhas.push(e?.message || f.name) }
      }
      if (falhas.length) alert('O orçamento foi criado, mas houve problema com arquivo(s):\n' + falhas.join('\n') + '\n\nVocê pode anexar depois na aba Arquivos.')
    }
    setArquivosNovos([])
    setJanela(null)
    setFOrc({ codigo: '', cliente_nome: '', endereco: '', condicao_pagamento: '', validade_dias: '30', observacao: '', tipo_execucao: 'obra', crm_lead_id: '' })
    setClienteCrm(CLIENTE_CRM_VAZIO)
    buscar('crm_leads', '?select=id,codigo,nome&order=nome').then(setCrmLeads)
    const [o, a, it, b] = await Promise.all([
      buscar('orcamentos', '?order=created_at.desc'),
      buscar('orcamento_ambientes', '?order=ordem'),
      buscar('orcamento_itens', '?order=created_at'),
      buscar('banco_itens', '?order=nome'),
    ])
    setOrcamentos(o); setAmbientes(a); setItens(it); setBancoItens(b); setLoading(false)
    if (orc?.id) {
      setDetalhe(orc); setAmbienteAtivo(null); setAbaDetalhe('itens')
    } else {
      const encontrado = o.find((x: any) => x.codigo === codigo)
      if (encontrado) {
        setDetalhe(encontrado); setAmbienteAtivo(null); setAbaDetalhe('itens')
      }
    }
  }

  // ── Permissão de edição ──────────────────────────────────────
  function solicitacoesDoOrcamento(orcId: string) {
    return solicitacoes.filter(s => s.orcamento_id === orcId)
  }
  function podeEditarOrcamento(orc: any) {
    if (orc.revisao_de) return false // revisão anterior: só leitura
    if (!meuId || souAdmin || orc.criado_por == null || orc.criado_por === meuId) return true
    return solicitacoesDoOrcamento(orc.id).some(s => s.solicitante_id === meuId && s.status === 'aprovado')
  }
  async function solicitarPermissao() {
    if (!detalhe || !meuId) return
    const jaTemPedido = solicitacoesDoOrcamento(detalhe.id).some(s => s.solicitante_id === meuId && s.status !== 'negado')
    if (jaTemPedido) return alert('Você já tem uma solicitação pendente ou aprovada para este orçamento.')
    await criar('orcamento_solicitacoes', {
      orcamento_id: detalhe.id,
      solicitante_id: meuId,
      solicitante_nome: userEmail.split('@')[0],
      status: 'pendente',
    })
    alert('Solicitação enviada! O criador ou um admin vai aprovar.')
    carregar()
  }
  async function responderSolicitacao(id: string, status: 'aprovado' | 'negado') {
    await editar('orcamento_solicitacoes', id, { status, respondido_em: new Date().toISOString() })
    carregar()
  }
  // ── Revisões (REV00, REV01...) ────────────────────────────────
  function revisoesAnteriores(orcId: string) {
    return orcamentos.filter(o => o.revisao_de === orcId).sort((a, b) => (a.revisao || 0) - (b.revisao || 0))
  }
  function totalFinalDe(orc: any) {
    const soma = itens.filter(i => i.orcamento_id === orc.id).reduce((a, i) => a + calcularTotalItem(i), 0)
    return soma - soma * (parseFloat(orc.desconto_percentual || 0) || 0) / 100
  }
  // Guarda o estado atual como cópia somente-leitura (REVnn) e abre a próxima revisão para edição.
  async function criarRevisao() {
    if (!detalhe || criandoRev) return
    const motivo = motivoRevisao.trim()
    if (!motivo) return alert('Descreva o que vai mudar nesta revisão (ex.: "Cliente pediu troca do piso da sala")')
    setCriandoRev(true)
    let snapId: string | null = null
    try {
      const [orcRows, ambs, its] = await Promise.all([
        buscar('orcamentos', '?id=eq.' + detalhe.id),
        buscar('orcamento_ambientes', '?orcamento_id=eq.' + detalhe.id + '&order=ordem'),
        buscar('orcamento_itens', '?orcamento_id=eq.' + detalhe.id + '&order=created_at'),
      ])
      const orc = orcRows[0]
      if (!orc) throw new Error('Orçamento não encontrado')
      const comps = its.length ? await buscar('orcamento_itens_composicao', '?orcamento_item_id=in.(' + its.map((i: any) => i.id).join(',') + ')&order=created_at') : []
      const { id: _id, created_at: _criado, ...resto } = orc
      const atual = Number(orc.revisao) || 0
      const snap = await gravar('orcamentos', {
        ...resto, codigo: codigoBase(orc.codigo) + '-' + rotuloRev(atual), revisao: atual, revisao_de: orc.id,
        revisao_data: orc.revisao_data || orc.created_at, levantamento_id: null, obra_id: null, crm_lead_id: null,
        ...('adicional_obra_id' in resto ? { adicional_obra_id: null } : {}),
      })
      snapId = snap.id
      const mapaAmb = new Map<string, string>()
      for (const a of ambs) {
        const n = await gravar('orcamento_ambientes', { orcamento_id: snap.id, nome: a.nome, ordem: a.ordem, levantamento_ambiente_id: null })
        mapaAmb.set(a.id, n.id)
      }
      const novos = its.length ? await gravarVarios('orcamento_itens', its.map(({ id: _i, created_at: _c, ...r }: any) => ({
        ...r, orcamento_id: snap.id, ambiente_id: r.ambiente_id ? (mapaAmb.get(r.ambiente_id) || null) : null, banco_item_id: null, levantamento_item_id: null,
      }))) : []
      if (comps.length) {
        const mapaItem = new Map<string, string>(its.map((i: any, idx: number) => [i.id, novos[idx].id]))
        await gravarVarios('orcamento_itens_composicao', comps.map(({ id: _i, created_at: _c, ...r }: any) => ({ ...r, orcamento_item_id: mapaItem.get(r.orcamento_item_id) })))
      }
      // a proposta vigente passa a ser a próxima revisão, de volta a rascunho (precisa ser reenviada)
      await gravarEdicao('orcamentos', orc.id, { revisao: atual + 1, revisao_motivo: motivo, revisao_data: new Date().toISOString(), status: 'rascunho' })
      snapId = null
      setJanela(null); setMotivoRevisao('')
      const [o, a, it] = await Promise.all([buscar('orcamentos', '?order=created_at.desc'), buscar('orcamento_ambientes', '?order=ordem'), buscar('orcamento_itens', '?order=created_at')])
      setOrcamentos(o); setAmbientes(a); setItens(it)
      const novo = o.find((x: any) => x.id === orc.id)
      if (novo) { setDetalhe(novo); setAmbienteAtivo(null); setAbaDetalhe('revisoes') }
    } catch (e: any) {
      if (snapId) await remover('orcamentos', snapId) // desfaz a cópia incompleta
      alert('Não foi possível criar a revisão: ' + (e?.message || 'tente novamente') + '. Nada foi alterado na proposta.')
    } finally { setCriandoRev(false) }
  }

  async function excluirOrcamento(orc: any) {
    const nRevs = revisoesAnteriores(orc.id).length
    if (!confirm(`Excluir o orçamento ${orc.codigo} (${orc.cliente_nome})${nRevs > 0 ? ' e as ' + nRevs + ' revisão(ões) anterior(es)' : ''}? Esta ação não pode ser desfeita.`)) return
    const anexos = await listarAnexosOrcamento(orc.id).catch(() => null)
    await remover('orcamentos', orc.id)
    // só apaga os arquivos se o orçamento saiu mesmo (a exclusão pode ser negada pela permissão)
    if (anexos?.length && (await buscar('orcamentos', `?id=eq.${orc.id}&select=id`)).length === 0) await removerArquivosDoOrcamento(anexos)
    carregar()
  }

  async function salvarItem() {
    if (!fItem.servico || !ambienteAtivo) return alert('Preencha o serviço')
    const mat = usarComposicao ? somaComposicao() : parseFloat(fItem.preco_material || '0')
    const mao = parseFloat(fItem.preco_mao_obra || '0')
    const qtd = parseFloat(fItem.quantidade || '1')
    const lucro = parseFloat(fItem.lucro_percentual || '0')
    const imposto = parseFloat(fItem.imposto_percentual || '0')
    const dVal = parseFloat(descValor.replace(',', '.') || '0') || 0
    const itemCalc = { preco_material: mat, preco_mao_obra: mao, quantidade: qtd, lucro_percentual: lucro, imposto_percentual: imposto, desconto_item_tipo: descTipo, desconto_item_valor: dVal }
    if (dVal < 0) return alert('O desconto não pode ser negativo')
    if (descTipo === 'percentual' && dVal > 100) return alert('O desconto em % não pode passar de 100')
    if (descTipo === 'valor' && dVal > brutoItem(itemCalc) + 0.005) return alert('O desconto em R$ não pode ser maior que o valor do item (' + fmt(brutoItem(itemCalc)) + ')')
    const total = liquidoItem(itemCalc)
    const dados = {
      desconto_item_tipo: descTipo, desconto_item_valor: dVal, desconto_item_motivo: dVal > 0 ? (descMotivo.trim() || null) : null,
      orcamento_id: detalhe.id,
      ambiente_id: ambienteAtivo.id,
      servico: fItem.servico,
      descricao: fItem.descricao,
      quantidade: qtd,
      unidade: fItem.unidade,
      preco_material: mat,
      preco_mao_obra: mao,
      lucro_percentual: lucro,
      imposto_percentual: imposto,
      total_item: total,
      banco_item_id: fItem.banco_item_id || null,
      categoria: fItem.categoria || null,
      tempo_execucao: fItem.tempo_execucao ? parseFloat(fItem.tempo_execucao) : null,
      tempo_execucao_unidade: fItem.tempo_execucao_unidade,
    }
    let itemId = editItem?.id
    if (editItem) { await editar('orcamento_itens', editItem.id, dados) }
    else {
      const novo = await criar('orcamento_itens', dados)
      itemId = novo?.id
      const existe = bancoItens.find(b => b.nome.toLowerCase() === fItem.servico.toLowerCase())
      if (!existe && fItem.servico) {
        await criar('banco_itens', { nome: fItem.servico, unidade: fItem.unidade, preco_material: mat, preco_mao_obra: mao, lucro_percentual: lucro, imposto_percentual: imposto, categoria: fItem.categoria || '', tempo_execucao: fItem.tempo_execucao ? parseFloat(fItem.tempo_execucao) : null, tempo_execucao_unidade: fItem.tempo_execucao_unidade })
      }
    }
    if (itemId) {
      const existentesComp = await buscar('orcamento_itens_composicao', '?orcamento_item_id=eq.' + itemId)
      for (const e of existentesComp) await remover('orcamento_itens_composicao', e.id)
      if (usarComposicao) {
        for (const c of composicao) {
          await criar('orcamento_itens_composicao', { orcamento_item_id: itemId, material_nome: c.material_nome, quantidade: parseFloat(c.quantidade||0), unidade: c.unidade, preco_unitario: parseFloat(c.preco_unitario||0) })
        }
      }
    }
    await atualizarTotais(detalhe.id)
    if (detalhe.obra_id) await sincronizarServicosObra(detalhe.id, detalhe.obra_id)
    setJanela(null); setEditItem(null)
    setFItem({ servico: '', descricao: '', categoria: '', banco_item_id: '', quantidade: '', unidade: 'm²', preco_material: '', preco_mao_obra: '', lucro_percentual: '20', imposto_percentual: '0', tempo_execucao: '', tempo_execucao_unidade: 'dias' })
    setComposicao([]); setUsarComposicao(false)
    setDescTipo('percentual'); setDescValor(''); setDescMotivo('')
    carregar()
  }

  async function atualizarTotais(orcId: string) {
    const todosItens = await buscar('orcamento_itens', '?orcamento_id=eq.' + orcId)
    const tMat = todosItens.reduce((a: number, i: any) => a + parseFloat(i.preco_material||0) * parseFloat(i.quantidade||1), 0)
    const tMao = todosItens.reduce((a: number, i: any) => a + parseFloat(i.preco_mao_obra||0) * parseFloat(i.quantidade||1), 0)
    const tGeral = todosItens.reduce((a: number, i: any) => a + calcularTotalItem(i), 0)
    await editar('orcamentos', orcId, { total_material: tMat, total_mao_obra: tMao, total_geral: tGeral })
  }

  // Agrupa orcamento_itens por nome exato de servico e sincroniza obra_servicos.
  // Nunca apaga linha orfa: pode ter valor_realizado/status preenchido manualmente depois.
  async function sincronizarServicosObra(orcamentoId: string, obraId: string, descontoGeral?: number) {
    const itensOrc = await buscar('orcamento_itens', '?orcamento_id=eq.' + orcamentoId)
    // o desconto geral do orçamento vale também para os serviços da obra (senão a soma passa do contrato)
    const pct = descontoGeral ?? (await buscar('orcamentos', '?id=eq.' + orcamentoId))[0]?.desconto_percentual
    const grupos = new Map<string, { previsto: number; maoObra: number; material: number; qtd: number; unidade: string; categoria: string }>()
    for (const item of itensOrc) {
      if (!item.servico) continue
      const qtd = parseFloat(item.quantidade || 1)
      const atual = grupos.get(item.servico) || { previsto: 0, maoObra: 0, material: 0, qtd: 0, unidade: item.unidade || '', categoria: item.categoria || '' }
      atual.previsto += calcularTotalItem(item)
      atual.maoObra += parseFloat(item.preco_mao_obra || 0) * qtd
      atual.material += parseFloat(item.preco_material || 0) * qtd
      atual.qtd += qtd
      if (!atual.categoria && item.categoria) atual.categoria = item.categoria
      grupos.set(item.servico, atual)
    }
    const servicosExistentes = await buscar('obra_servicos', '?obra_id=eq.' + obraId)
    let maxOrdem = Math.max(0, ...servicosExistentes.map((s: any) => s.ordem || 0))
    let criouNovo = false
    const previstos = ratearDescontoGeral([...grupos.values()].map(g => g.previsto), pct)
    let indice = 0
    for (const [nome, totais] of grupos) {
      const existente = servicosExistentes.find((s: any) => s.nome === nome)
      const dados = { valor_previsto: previstos[indice++], valor_mao_obra_previsto: totais.maoObra, valor_material_previsto: totais.material, unidade: totais.unidade, quantidade: totais.qtd, categoria: totais.categoria || null }
      if (existente) await editar('obra_servicos', existente.id, dados)
      else {
        maxOrdem += 1
        await criar('obra_servicos', { obra_id: obraId, nome, ...dados, valor_realizado: 0, status: 'pendente', observacao: '', ordem: maxOrdem })
        criouNovo = true
      }
    }
    if (criouNovo) await distribuirCronogramaObra(obraId)
  }

  // Preenche automaticamente as datas do cronograma a partir do periodo da obra (mesma logica
  // usada em app/obras/page.tsx) — so cria etapa pra servico que ainda nao tem uma.
  async function distribuirCronogramaObra(obraId: string) {
    const obraRows = await buscar('obras', '?id=eq.' + obraId)
    const obra = obraRows[0]
    if (!obra?.data_inicio || !obra?.data_previsao) return
    // obra com cronograma por itens do orçamento já tem as etapas (com datas calculadas): não duplica por serviço
    if (obra.cronograma_modo === 'orcamento') return
    const svsObra = (await buscar('obra_servicos', '?obra_id=eq.' + obraId))
      .sort((a: any, b: any) => (a.ordem ?? 0) - (b.ordem ?? 0))
    if (svsObra.length === 0) return
    const etapasAtuais = await buscar('cronograma_etapas', '?obra_id=eq.' + obraId)
    const inicio = new Date(obra.data_inicio + 'T00:00:00')
    const fim = new Date(obra.data_previsao + 'T00:00:00')
    const totalDias = Math.max(Math.round((fim.getTime() - inicio.getTime()) / 86400000), svsObra.length)
    const fatia = totalDias / svsObra.length
    for (let i = 0; i < svsObra.length; i++) {
      const s = svsObra[i]
      if (etapasAtuais.find((e: any) => e.servico_id === s.id)) continue
      const dIni = new Date(inicio.getTime() + Math.round(i * fatia) * 86400000)
      const dFim = new Date(inicio.getTime() + (Math.round((i + 1) * fatia) - 1) * 86400000)
      await criar('cronograma_etapas', {
        obra_id: obraId,
        servico_id: s.id,
        data_inicio_prevista: dIni.toISOString().slice(0, 10),
        data_fim_prevista: dFim.toISOString().slice(0, 10),
        status: 'pendente',
      })
    }
  }

  function somaComposicao() {
    return composicao.reduce((a, c) => a + parseFloat(c.quantidade || 0) * parseFloat(c.preco_unitario || 0), 0)
  }
  function adicionarComposicao() {
    if (!fComp.material_nome) return
    setComposicao([...composicao, { ...fComp, id: 'tmp_' + Date.now() }])
    setFComp({ material_nome: '', quantidade: '1', unidade: 'un', preco_unitario: '' })
  }
  function removerComposicao(idx: number) {
    setComposicao(composicao.filter((_, i) => i !== idx))
  }
  function abrirNovoBanco() {
    setEditBanco(null)
    setFBanco({ nome: '', unidade: 'm²', categoria: '', preco_material: '', preco_mao_obra: '', lucro_percentual: '20', imposto_percentual: '0', tempo_execucao: '', tempo_execucao_unidade: 'dias', tipo_banco: abaBanco })
    setComposicao([]); setUsarComposicao(false)
    setFComp({ material_nome: '', quantidade: '1', unidade: 'un', preco_unitario: '' })
    setJanela('banco')
  }
  async function abrirEditarBanco(item: any) {
    setEditBanco(item)
    setFBanco({ nome: item.nome, unidade: item.unidade, categoria: item.categoria || '', preco_material: String(item.preco_material||0), preco_mao_obra: String(item.preco_mao_obra||0), lucro_percentual: String(item.lucro_percentual||0), imposto_percentual: String(item.imposto_percentual||0), tempo_execucao: item.tempo_execucao != null ? String(item.tempo_execucao) : '', tempo_execucao_unidade: item.tempo_execucao_unidade || 'dias', tipo_banco: item.tipo_banco || 'obras' })
    const comp = await buscar('banco_itens_composicao', '?banco_item_id=eq.' + item.id + '&order=created_at')
    setComposicao(comp)
    setUsarComposicao(comp.length > 0)
    setFComp({ material_nome: '', quantidade: '1', unidade: 'un', preco_unitario: '' })
    setJanela('banco')
  }

  async function salvarBancoItem() {
    if (!fBanco.nome) return alert('Preencha o nome')
    if (!fBanco.categoria) return alert('Selecione a categoria')
    const precoMaterial = usarComposicao ? somaComposicao() : parseFloat(fBanco.preco_material || '0')
    const dados = {
      nome: fBanco.nome,
      unidade: fBanco.unidade,
      categoria: fBanco.categoria,
      preco_material: precoMaterial,
      preco_mao_obra: parseFloat(fBanco.preco_mao_obra || '0'),
      lucro_percentual: parseFloat(fBanco.lucro_percentual || '0'),
      imposto_percentual: parseFloat(fBanco.imposto_percentual || '0'),
      tempo_execucao: fBanco.tempo_execucao ? parseFloat(fBanco.tempo_execucao) : null,
      tempo_execucao_unidade: fBanco.tempo_execucao_unidade,
      tipo_banco: fBanco.tipo_banco,
    }
    let bancoId = editBanco?.id
    if (editBanco) { await editar('banco_itens', editBanco.id, dados) }
    else { const novo = await criar('banco_itens', dados); bancoId = novo?.id }
    if (bancoId) {
      const existentes = await buscar('banco_itens_composicao', '?banco_item_id=eq.' + bancoId)
      for (const e of existentes) await remover('banco_itens_composicao', e.id)
      if (usarComposicao) {
        for (const c of composicao) {
          await criar('banco_itens_composicao', { banco_item_id: bancoId, material_nome: c.material_nome, quantidade: parseFloat(c.quantidade||0), unidade: c.unidade, preco_unitario: parseFloat(c.preco_unitario||0) })
        }
      }
    }
    setJanela(null); setEditBanco(null); setComposicao([]); setUsarComposicao(false)
    setFBanco({ nome: '', unidade: 'm²', categoria: '', preco_material: '', preco_mao_obra: '', lucro_percentual: '20', imposto_percentual: '0', tempo_execucao: '', tempo_execucao_unidade: 'dias', tipo_banco: abaBanco })
    carregar()
  }

  async function salvarAmbiente() {
    if (!fAmb.trim() || !detalhe) return alert('Preencha o nome do ambiente')
    const ordem = ambientes.filter(a => a.orcamento_id === detalhe.id).length
    await criar('orcamento_ambientes', { orcamento_id: detalhe.id, nome: fAmb.trim(), ordem })
    setJanela(null); setFAmb(''); carregar()
  }

  // Copia um ambiente inteiro (itens, preços, descontos e composições) com outro nome — para reaproveitar tudo e só
  // ajustar as metragens. Tudo-ou-nada: se algo falhar, a cópia incompleta é desfeita.
  async function duplicarAmbiente() {
    if (!dupAmb || !detalhe || dupAmb.salvando) return
    const nome = dupAmb.nome.trim()
    if (!nome) return alert('Informe o nome do novo ambiente')
    const jaExiste = ambientes.some(a => a.orcamento_id === detalhe.id && a.nome.trim().toLowerCase() === nome.toLowerCase())
    if (jaExiste && !confirm('Já existe um ambiente chamado "' + nome + '" neste orçamento. Criar mesmo assim?')) return
    setDupAmb({ ...dupAmb, salvando: true })
    let novoId: string | null = null
    try {
      const origem = dupAmb.origem
      const its = await buscar('orcamento_itens', '?ambiente_id=eq.' + origem.id + '&order=created_at')
      const comps = its.length ? await buscar('orcamento_itens_composicao', '?orcamento_item_id=in.(' + its.map((i: any) => i.id).join(',') + ')&order=created_at') : []
      const ordem = ambientes.filter(a => a.orcamento_id === detalhe.id).length
      const novo = await gravar('orcamento_ambientes', { orcamento_id: detalhe.id, nome, ordem, levantamento_ambiente_id: null })
      novoId = novo.id
      if (its.length) {
        const novos = await gravarVarios('orcamento_itens', its.map(({ id: _i, created_at: _c, ...r }: any) => ({ ...r, ambiente_id: novo.id, levantamento_item_id: null })))
        if (comps.length) {
          const mapaItem = new Map<string, string>(its.map((i: any, idx: number) => [i.id, novos[idx].id]))
          await gravarVarios('orcamento_itens_composicao', comps.map(({ id: _i, created_at: _c, ...r }: any) => ({ ...r, orcamento_item_id: mapaItem.get(r.orcamento_item_id) })))
        }
      }
      await atualizarTotais(detalhe.id)
      if (detalhe.obra_id) await sincronizarServicosObra(detalhe.id, detalhe.obra_id)
      setDupAmb(null); setJanela(null)
      const [a, it, o] = await Promise.all([buscar('orcamento_ambientes', '?order=ordem'), buscar('orcamento_itens', '?order=created_at'), buscar('orcamentos', '?order=created_at.desc')])
      setAmbientes(a); setItens(it); setOrcamentos(o)
      const atualizado = o.find((x: any) => x.id === detalhe.id)
      if (atualizado) setDetalhe(atualizado)
      setAmbienteAtivo(a.find((x: any) => x.id === novo.id) || null) // já abre o novo ambiente para ajustar as quantidades
    } catch (e: any) {
      if (novoId) await remover('orcamento_ambientes', novoId) // desfaz a cópia incompleta
      setDupAmb(d => d ? { ...d, salvando: false } : d)
      alert('Não foi possível duplicar o ambiente: ' + (e?.message || 'tente novamente') + '. Nada foi alterado.')
    }
  }

  async function vincularObra(obraId: string) {
    await editar('orcamentos', detalhe.id, { obra_id: obraId || null })
    setDetalhe({ ...detalhe, obra_id: obraId || null })
    if (obraId) {
      const itensOrc = itens.filter(i => i.orcamento_id === detalhe.id)
      const etapasExistentes = await buscar('cronograma_etapas', `?obra_id=eq.${obraId}`)
      const itemIdsComEtapa = new Set(etapasExistentes.map((e: any) => e.orcamento_item_id))
      const novasEtapas = itensOrc.filter(i => !itemIdsComEtapa.has(i.id))
      for (const item of novasEtapas) {
        await criar('cronograma_etapas', { orcamento_item_id: item.id, obra_id: obraId, status: 'pendente' })
      }
    }
    carregar()
  }

  // ── Transformar orçamento aprovado em Obra + cronograma automático ──
  // O prazo vem de lib/prazoObra: tempo por unidade × quantidade, com as especialidades de cada fase em paralelo.
  function escolherRitmo(r: Ritmo) {
    setRitmo(r)
    if (detalhe) { editar('orcamentos', detalhe.id, { ritmo_execucao: r }); setDetalhe({ ...detalhe, ritmo_execucao: r }) } // melhor esforço
  }
  function resumoPrazo(regime: string) {
    if (!detalhe) return null
    const lista = ordenarPorCategoria(itens.filter(i => i.orcamento_id === detalhe.id))
    const p = calcularPrazoProposta(lista, bancoItens, regime, ritmo, new Date(), ambientes.filter(a => a.orcamento_id === detalhe.id))
    const est = p.estimativa
    return (
      <div className="bg-primary/5 border border-primary/20 rounded-lg px-3.5 py-3 mb-5 text-sm" data-testid="resumo-prazo">
        <div className="font-bold text-primary">Prazo estimado: {p.prazoDias} dia{p.prazoDias === 1 ? '' : 's'} corrido{p.prazoDias === 1 ? '' : 's'} ({p.diasUteis} dia{p.diasUteis === 1 ? '' : 's'} de trabalho)</div>
        <div className="text-[12px] text-on-surface-variant mt-0.5">{ritmo === 'sequencial' ? 'Uma equipe só, tudo em fila.' : `Em fila (uma equipe só) seriam ${p.diasUteisSequencial} dias de trabalho — equipes e ambientes em paralelo economizam ${Math.max(0, p.diasUteisSequencial - p.diasUteis)}.`} Jornada de 8 h.</div>
        {ritmo !== 'sequencial' && est.especialidades.length > 0 && (
          <div className="text-[11px] text-on-surface-variant mt-2" data-testid="gargalos-prazo">
            <span className="font-semibold">Onde está o tempo: </span>
            {est.especialidades.slice(0, 4).map(e => `${e.categoria} ${e.dias} d (${Math.round(e.horas)} h${e.equipes > 1 ? ', ' + e.equipes + ' equipes' : ''})`).join(' · ')}
          </div>
        )}
        {est.apoio.length > 0 && <div className="text-[11px] text-on-surface-variant mt-1.5">Não entram na fila (acompanham a obra): {est.apoio.length} {est.apoio.length === 1 ? 'item' : 'itens'} de apoio — gerenciamento, ART/RRT, caçamba.</div>}
        {est.semTempo > 0 && <div className="text-[11px] text-tertiary mt-1.5">⚠️ {est.semTempo} {est.semTempo === 1 ? 'item sem tempo cadastrado conta' : 'itens sem tempo cadastrado contam'} 1 dia cada.</div>}
        {est.longos.length > 0 && <div className="text-[11px] text-tertiary mt-1.5" data-testid="aviso-longos">⚠️ Confira o tempo cadastrado: {est.longos.map(l => `${l.servico.slice(0, 48)} (${Math.round(l.horas / 8 * 10) / 10} dias)`).join('; ')}.</div>}
      </div>
    )
  }
  function seletorRitmo() {
    return (
      <div className="mb-3.5">
        <label className={labelCls}>Ritmo de execução</label>
        <select className={inputCls} value={ritmo} onChange={e => escolherRitmo(e.target.value as Ritmo)} data-testid="select-ritmo">
          {RITMOS.map(r => <option key={r.id} value={r.id}>{r.titulo}</option>)}
        </select>
        <div className="text-[11px] text-on-surface-variant mt-1">{RITMOS.find(r => r.id === ritmo)?.descricao}</div>
      </div>
    )
  }

  async function transformarEmObra() {
    if (!detalhe || !fTransformar.data_inicio) return alert('Selecione a data de início')
    const anoAtual = new Date().getFullYear()
    const todasObras = await buscar('obras', '?select=codigo')
    const prefixoObra = 'OBR-' + anoAtual + '-'
    const maiorObra = todasObras.reduce((m: number, o: any) => {
      if (!o.codigo?.startsWith(prefixoObra)) return m
      const n = parseInt(o.codigo.slice(prefixoObra.length), 10)
      return Number.isFinite(n) && n > m ? n : m
    }, 0)
    const codigo = prefixoObra + String(maiorObra + 1).padStart(3, '0')

    const itensOrc = ordenarPorCategoria(itens.filter(i => i.orcamento_id === detalhe.id))
    const totalGeral = itensOrc.reduce((a, i) => a + calcularTotalItem(i), 0)
    const descontoPct = parseFloat(detalhe.desconto_percentual || 0)
    const valorContrato = totalGeral * (1 - descontoPct / 100)

    // datas das etapas: tempo por unidade × quantidade, com as especialidades de cada fase em paralelo (ritmo escolhido)
    const etapasCalculadas = calcularDatasOrcamento(itensOrc, fTransformar.data_inicio, fTransformar.dias_trabalho, bancoItens, ritmo, ambientes.filter(a => a.orcamento_id === detalhe.id))
    const dataFimFinal = etapasCalculadas.reduce((m, e) => (e.fim > m ? e.fim : m), fTransformar.data_inicio)

    const novaObra = await criar('obras', {
      codigo,
      nome: detalhe.cliente_nome + (detalhe.endereco ? ' — ' + detalhe.endereco : ''),
      tipo: 'Reforma',
      cliente: detalhe.cliente_nome,
      ...(detalhe.cliente_id ? { cliente_id: detalhe.cliente_id } : {}),
      ...(detalhe.contato_id ? { contato_id: detalhe.contato_id } : {}),
      ...(detalhe.contato_nome ? { contato_nome: detalhe.contato_nome } : {}),
      endereco: detalhe.endereco || '',
      responsavel: '',
      status: 'em_execucao',
      data_inicio: fTransformar.data_inicio,
      cronograma_modo: 'orcamento',
      data_previsao: itensOrc.length > 0 ? dataFimFinal : fTransformar.data_inicio,
      valor_contrato: valorContrato,
      dias_trabalho: fTransformar.dias_trabalho,
      periodo_trabalho: fTransformar.periodo_trabalho,
    })
    if (!novaObra?.id) return alert('Falha ao criar a obra. Tente novamente.')

    await editar('orcamentos', detalhe.id, { obra_id: novaObra.id })
    setDetalhe({ ...detalhe, obra_id: novaObra.id })
    editar('obras', novaObra.id, { ritmo_execucao: ritmo }) // melhor esforço: o cronograma da obra herda o ritmo

    for (const { item, inicio, fim } of etapasCalculadas) {
      await criar('cronograma_etapas', {
        orcamento_item_id: item.id,
        obra_id: novaObra.id,
        status: 'pendente',
        data_inicio_prevista: inicio,
        data_fim_prevista: fim,
      })
    }

    await sincronizarServicosObra(detalhe.id, novaObra.id)

    setJanela(null)
    alert('Obra ' + codigo + ' criada com sucesso! Cronograma gerado automaticamente com ' + etapasCalculadas.length + ' etapa(s).')
    carregar()
  }

  function verObraVinculada() {
    if (!detalhe?.obra_id) return
    localStorage.setItem('viga_obra_abrir', detalhe.obra_id)
    window.location.href = '/obras'
  }

  async function usarItemBanco(item: any) {
    if (!ambienteAtivo) return alert('Selecione um ambiente primeiro')
    setFItem({ servico: item.nome, descricao: '', categoria: item.categoria || '', banco_item_id: item.id, quantidade: '1', unidade: item.unidade, preco_material: String(item.preco_material), preco_mao_obra: String(item.preco_mao_obra), lucro_percentual: String(item.lucro_percentual||0), imposto_percentual: String(item.imposto_percentual||0), tempo_execucao: item.tempo_execucao != null ? String(item.tempo_execucao) : '', tempo_execucao_unidade: item.tempo_execucao_unidade || 'dias' })
    setComposicao([]); setUsarComposicao(false)
    setDescTipo('percentual'); setDescValor(''); setDescMotivo('')
    setJanela('item')
  }

  function abrirNovoItem() {
    setFItem({ servico: '', descricao: '', categoria: '', banco_item_id: '', quantidade: '1', unidade: 'm²', preco_material: '', preco_mao_obra: '', lucro_percentual: '20', imposto_percentual: '0', tempo_execucao: '', tempo_execucao_unidade: 'dias' })
    setEditItem(null); setMostrarSugestoes(false)
    setComposicao([]); setUsarComposicao(false)
    setDescTipo('percentual'); setDescValor(''); setDescMotivo('')
    setJanela('item')
  }

  async function abrirEditarItem(item: any) {
    setFItem({ servico: item.servico, descricao: item.descricao||'', categoria: item.categoria || '', banco_item_id: item.banco_item_id || '', quantidade: String(item.quantidade||1), unidade: item.unidade, preco_material: String(item.preco_material||0), preco_mao_obra: String(item.preco_mao_obra||0), lucro_percentual: String(item.lucro_percentual||0), imposto_percentual: String(item.imposto_percentual||0), tempo_execucao: item.tempo_execucao != null ? String(item.tempo_execucao) : '', tempo_execucao_unidade: item.tempo_execucao_unidade || 'dias' })
    setEditItem(item); setMostrarSugestoes(false)
    setDescTipo(tipoDescontoItem(item)); setDescValor(parseFloat(item.desconto_item_valor || 0) > 0 ? String(item.desconto_item_valor) : ''); setDescMotivo(item.desconto_item_motivo || '')
    const comp = await buscar('orcamento_itens_composicao', '?orcamento_item_id=eq.' + item.id + '&order=created_at')
    setComposicao(comp)
    setUsarComposicao(comp.length > 0)
    setJanela('item')
  }

  function gerarPDF() {
    if (!detalhe) return
    const ambsOrc = ambientes.filter(a => a.orcamento_id === detalhe.id).sort((a, b) => a.ordem - b.ordem)
    const itensDoOrc = itens.filter(i => i.orcamento_id === detalhe.id)
    const totalMat = itensDoOrc.reduce((a, i) => a + valoresProposta(i, detalhe.mostrar_desc_itens === false).material, 0)
    const totalMao = itensDoOrc.reduce((a, i) => a + valoresProposta(i, detalhe.mostrar_desc_itens === false).maoObra, 0)
    const totalGeral = itensDoOrc.reduce((a, i) => a + calcularTotalItem(i), 0)
    const descontoPct = parseFloat(detalhe.desconto_percentual || 0)
    const desconto = totalGeral * descontoPct / 100
    const totalFinal = totalGeral - desconto
    const mostrarDesc = detalhe.mostrar_desc_itens !== false
    const descItensTotal = itensDoOrc.reduce((a, i) => a + descontoItem(i), 0)

    const ambContent = ambsOrc.map(amb => {
      const itensAmb = ordenarPorCategoria(itens.filter(i => i.ambiente_id === amb.id))
      if (itensAmb.length === 0) return ''
      const matAmb = itensAmb.reduce((a, i) => a + valoresProposta(i, !mostrarDesc).material, 0)
      const maoAmb = itensAmb.reduce((a, i) => a + valoresProposta(i, !mostrarDesc).maoObra, 0)
      const totalAmb = itensAmb.reduce((a, i) => a + calcularTotalItem(i), 0)
      const rows = itensAmb.map((item, idx) => {
        const { material: mat, maoObra: mao } = valoresProposta(item, !mostrarDesc)
        const dI = descontoItem(item)
        const categoriaAtual = item.categoria || 'Outros'
        const categoriaAnterior = idx > 0 ? (itensAmb[idx - 1].categoria || 'Outros') : null
        const headerCategoria = categoriaAtual !== categoriaAnterior
          ? `<tr><td colspan="5" style="padding:6px 10px;background:#eef3f8;color:#1B3A5C;font-weight:700;font-size:11px;text-transform:uppercase">${categoriaAtual}</td></tr>`
          : ''
        return `${headerCategoria}<tr>
          <td style="padding:8px 10px;border-bottom:1px solid #eee">${item.servico}${item.descricao ? '<br><small style="color:#666">' + item.descricao + '</small>' : ''}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #eee;text-align:center">${fmtN(parseFloat(item.quantidade||1))} ${item.unidade}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #eee;text-align:right">${fmt(mat)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #eee;text-align:right">${fmt(mao)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #eee;text-align:right;font-weight:600">${fmt(dI > 0 && mostrarDesc ? brutoItem(item) : calcularTotalItem(item))}</td>
        </tr>${dI > 0 && mostrarDesc ? `<tr><td colspan="4" style="padding:3px 10px 8px;text-align:right;color:#c0392b;font-size:12px;border-bottom:1px solid #eee">Desconto especial neste item (${rotuloDesconto(item)})</td><td style="padding:3px 10px 8px;text-align:right;color:#c0392b;font-weight:600;border-bottom:1px solid #eee">- ${fmt(dI)}</td></tr>` : ''}`
      }).join('')
      return `
        <div style="margin-bottom:24px">
          <div style="background:#1B3A5C;color:white;padding:10px 14px;border-radius:6px;font-weight:700;margin-bottom:8px;font-size:14px">🏠 ${amb.nome}</div>
          <table style="width:100%;border-collapse:collapse;font-size:13px">
            <thead>
              <tr style="background:#f5f5f5">
                <th style="padding:8px 10px;text-align:left;border-bottom:2px solid #ddd">Serviço</th>
                <th style="padding:8px 10px;text-align:center;border-bottom:2px solid #ddd">Qtd</th>
                <th style="padding:8px 10px;text-align:right;border-bottom:2px solid #ddd">Material</th>
                <th style="padding:8px 10px;text-align:right;border-bottom:2px solid #ddd">Mão de Obra</th>
                <th style="padding:8px 10px;text-align:right;border-bottom:2px solid #ddd">Total</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
            <tfoot>
              <tr style="background:#f9f9f9">
                <td colspan="2" style="padding:8px 10px;font-weight:600;color:#1B3A5C">Subtotal ${amb.nome}</td>
                <td style="padding:8px 10px;text-align:right;font-weight:600">${fmt(matAmb)}</td>
                <td style="padding:8px 10px;text-align:right;font-weight:600">${fmt(maoAmb)}</td>
                <td style="padding:8px 10px;text-align:right;font-weight:700;color:#1B3A5C">${fmt(totalAmb)}</td>
              </tr>
            </tfoot>
          </table>
        </div>`
    }).join('')

    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
    <title>Proposta ${codigoComRev(detalhe)} — Inverso</title>
    <style>
      * { margin:0; padding:0; box-sizing:border-box; }
      body { font-family: Arial, sans-serif; color: #333; font-size: 13px; }
      @media print { body { -webkit-print-color-adjust: exact; } }
    </style></head><body>
    <div style="max-width:800px;margin:0 auto;padding:40px 30px">
      <!-- CABEÇALHO -->
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:32px;padding-bottom:20px;border-bottom:3px solid #1B3A5C">
        <div>
          <div style="font-size:32px;font-weight:900;color:#1B3A5C;letter-spacing:-1px">INVERSO</div>
          <div style="font-size:12px;color:#666;margin-top:2px">Construção e Reforma</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:20px;font-weight:700;color:#1B3A5C">${codigoComRev(detalhe)}</div>
          <div style="font-size:12px;color:#666;margin-top:4px">Data: ${new Date().toLocaleDateString('pt-BR')}</div>
          <div style="font-size:12px;color:#666">Validade: ${detalhe.validade_dias || 30} dias</div>
        </div>
      </div>

      <!-- CLIENTE -->
      <div style="background:#f0f4f8;border-radius:8px;padding:16px 20px;margin-bottom:28px">
        <div style="font-size:11px;color:#666;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px">Proposta para</div>
        <div style="font-size:18px;font-weight:700;color:#1B3A5C">${detalhe.cliente_nome}</div>
        ${detalhe.contato_nome ? '<div style="font-size:13px;color:#555;margin-top:4px">A/C: ' + detalhe.contato_nome + '</div>' : ''}
        ${detalhe.endereco ? '<div style="font-size:13px;color:#555;margin-top:4px">📍 ' + detalhe.endereco + '</div>' : ''}
      </div>

      <!-- ITENS POR AMBIENTE -->
      <div style="margin-bottom:28px">${ambContent}</div>

      <!-- TOTAIS -->
      <div style="border:2px solid #1B3A5C;border-radius:8px;overflow:hidden;margin-bottom:24px">
        <div style="background:#1B3A5C;color:white;padding:12px 16px;font-weight:700;font-size:14px">Resumo Financeiro</div>
        <table style="width:100%;border-collapse:collapse">
          <tr><td style="padding:10px 16px">Total Material</td><td style="padding:10px 16px;text-align:right;font-weight:600">${fmt(totalMat)}</td></tr>
          <tr style="background:#f9f9f9"><td style="padding:10px 16px">Total Mão de Obra</td><td style="padding:10px 16px;text-align:right;font-weight:600">${fmt(totalMao)}</td></tr>
          ${descItensTotal > 0 && mostrarDesc ? '<tr><td style="padding:10px 16px">Descontos especiais nos itens</td><td style="padding:10px 16px;text-align:right;color:#e74c3c;font-weight:600">- ' + fmt(descItensTotal) + '</td></tr>' : ''}
          ${desconto > 0 ? '<tr><td style="padding:10px 16px">Desconto (' + fmtN(descontoPct) + '%)</td><td style="padding:10px 16px;text-align:right;color:#e74c3c;font-weight:600">- ' + fmt(desconto) + '</td></tr>' : ''}
          <tr style="background:#1B3A5C;color:white">
            <td style="padding:14px 16px;font-size:16px;font-weight:700">TOTAL GERAL</td>
            <td style="padding:14px 16px;text-align:right;font-size:20px;font-weight:900">${fmt(totalFinal)}</td>
          </tr>
        </table>
      </div>

      <!-- CONDIÇÕES -->
      ${detalhe.condicao_pagamento ? `<div style="margin-bottom:24px;padding:14px 16px;background:#f0f4f8;border-radius:8px">
        <div style="font-size:11px;color:#666;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px">Forma de Pagamento</div>
        <div style="font-weight:600;color:#1B3A5C">${detalhe.condicao_pagamento}</div>
      </div>` : ''}

      <!-- OBSERVAÇÕES -->
      ${detalhe.observacao ? `<div style="margin-bottom:24px;padding:14px 16px;border:1px solid #ddd;border-radius:8px">
        <div style="font-size:11px;color:#666;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px">Observações</div>
        <div style="color:#555">${detalhe.observacao}</div>
      </div>` : ''}

      <!-- RODAPÉ -->
      <div style="margin-top:32px;padding-top:20px;border-top:1px solid #ddd;text-align:center;color:#999;font-size:11px">
        <div>Esta proposta é válida por ${detalhe.validade_dias || 30} dias a partir da data de emissão.</div>
        <div style="margin-top:4px">INVERSO Construção e Reforma — contato@inversoconstrucao.com.br</div>
      </div>
    </div>
    <script>window.onload = () => { window.print() }</script>
    </body></html>`

    const win = window.open('', '_blank')
    if (win) escreverRelatorio(win, html) // imagens otimizadas antes de montar o PDF
  }

  // ════════════════════════════════════════════════════════════════════
  // PROPOSTA COMPLETA — modelo de marca Inverso (capa + história + portfólio
  // fixos, depois levantamento (se houver) + resumo/orçamento/condições reais).
  // Fontes Cambria/Calibri (nativas do Windows, sem depender de web font) e
  // paleta extraída do material de marketing da própria Inverso.
  // ════════════════════════════════════════════════════════════════════
  function paginaCapaInversa(tituloProjeto: string, subtitulo: string, cliente: string, local: string, dataStr: string, validadeDias: number, cfg: any, origin: string, responsavel?: string | null, revisao?: string | null) {
    return `
    <div class="page" style="background:#1A1A1A;color:#fff;display:flex">
      <div style="width:55%;padding:60px 56px;display:flex;flex-direction:column;justify-content:center">
        ${cfg.logo_url ? `<img src="${cfg.logo_url}" style="width:110px;height:110px;object-fit:contain;background:#DEDBD6;border-radius:4px;padding:16px;margin-bottom:28px" />` : `<div style="width:110px;height:110px;background:#DEDBD6;border-radius:4px;display:flex;align-items:center;justify-content:center;color:#1A1A1A;font-weight:900;font-family:Cambria,serif;margin-bottom:28px">${(cfg.nome_empresa||'INVERSO').toUpperCase()}</div>`}
        <div style="border-top:1px solid #555;width:280px;margin-bottom:14px"></div>
        <div style="font-size:11px;letter-spacing:0.2em;color:#999;margin-bottom:10px">PROPOSTA COMERCIAL</div>
        <div style="font-family:Cambria,Georgia,serif;font-style:italic;font-weight:700;font-size:42px;line-height:1.1;margin-bottom:14px">${tituloProjeto}</div>
        <div style="font-size:16px;color:#ccc;margin-bottom:32px">${subtitulo}</div>
        <table style="font-size:12px;border-collapse:collapse">
          <tr><td style="color:#999;letter-spacing:0.1em;padding:5px 24px 5px 0;vertical-align:top">CLIENTE</td><td style="font-weight:700;padding:5px 0">${cliente}</td></tr>
          ${responsavel ? `<tr><td style="color:#999;letter-spacing:0.1em;padding:5px 24px 5px 0;vertical-align:top">A/C</td><td style="font-weight:700;padding:5px 0">${responsavel}</td></tr>` : ''}
          <tr><td style="color:#999;letter-spacing:0.1em;padding:5px 24px 5px 0;vertical-align:top">LOCAL</td><td style="font-weight:700;padding:5px 0">${local || '—'}</td></tr>
          ${revisao ? `<tr><td style="color:#999;letter-spacing:0.1em;padding:5px 24px 5px 0;vertical-align:top">REVISÃO</td><td style="font-weight:700;padding:5px 0">${revisao}</td></tr>` : ''}
          <tr><td style="color:#999;letter-spacing:0.1em;padding:5px 24px 5px 0;vertical-align:top">DATA</td><td style="font-weight:700;padding:5px 0">${dataStr}</td></tr>
          <tr><td style="color:#999;letter-spacing:0.1em;padding:5px 24px 5px 0;vertical-align:top">VALIDADE</td><td style="font-weight:700;padding:5px 0">${validadeDias} dias</td></tr>
        </table>
      </div>
      <div style="width:45%;position:relative;background:#2a2a2a">
        <img src="${origin}/proposta/capa.jpg" style="width:100%;height:100%;object-fit:cover;display:block;opacity:0.9" />
        <div style="position:absolute;left:24px;bottom:24px;right:24px;font-family:Cambria,Georgia,serif;font-style:italic;color:#fff;font-size:13px;text-align:right;text-shadow:0 2px 8px rgba(0,0,0,0.7)">Construindo mais do que edifícios —<br/>construindo legados duradouros.</div>
      </div>
    </div>`
  }

  function paginaHistoriaInversa(cfg: any) {
    const areas = ['Residencial', 'Comercial', 'Varejo', 'Projetos', 'Regularização', 'Gestão de Obra']
    const cards = [
      ['MISSÃO', 'Viabilizar a construção para todos os públicos com qualidade e economia.'],
      ['VISÃO', 'Ser referência nacional, trazendo excelência em projetos e obras.'],
      ['VALORES', 'Transparência, Criatividade, Comprometimento e Ética.'],
      ['OBJETIVOS', 'Consolidar e quebrar paradigmas no setor de Projetos e Obras.'],
    ]
    return `
    <div class="page" style="background:#fff;display:flex;flex-direction:column">
      <div style="background:#1A1A1A;color:#fff;padding:14px 40px;font-weight:700;letter-spacing:0.05em">${(cfg.nome_empresa||'INVERSO').toUpperCase()}</div>
      <div style="flex:1;display:flex">
        <div style="width:62%;padding:40px 44px">
          <div style="font-size:11px;letter-spacing:0.15em;color:#888;margin-bottom:6px">QUEM SOMOS</div>
          <div style="font-family:Cambria,Georgia,serif;font-weight:700;font-size:32px;color:#1A1A1A;margin-bottom:6px">Nossa História</div>
          <div style="width:48px;border-top:3px solid #1A1A1A;margin-bottom:18px"></div>
          <p style="color:#444;line-height:1.7;margin-bottom:14px;font-size:13px">Somos uma empresa líder em Projetos e Construção, destacando-nos por oferecer excelência na gestão de obras e na elaboração de projetos inovadores. Com sede estratégica em São Paulo, a ${cfg.nome_empresa||'Inverso'} atende a todo o território brasileiro.</p>
          <p style="color:#444;line-height:1.7;margin-bottom:22px;font-size:13px">Nossas práticas se fundamentam nos princípios inabaláveis do Custo × Benefício, Comprometimento e Design Inovador — garantindo que cada projeto ultrapasse as expectativas e proporcione resultados duradouros.</p>
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px">
            ${cards.map(([t, d]) => `
              <div style="background:#F5F4F1;border-radius:4px;padding:14px 12px">
                <div style="font-size:9px;letter-spacing:0.1em;color:#999;border-bottom:1px solid #DEDBD6;padding-bottom:8px;margin-bottom:8px">${t}</div>
                <div style="font-size:11px;color:#333;line-height:1.4">${d}</div>
              </div>`).join('')}
          </div>
        </div>
        <div style="width:38%;background:#1A1A1A;color:#fff;padding:40px 32px">
          <div style="font-size:10px;letter-spacing:0.15em;color:#999;border-bottom:1px solid #444;padding-bottom:10px;margin-bottom:18px">ÁREAS DE ATUAÇÃO</div>
          ${areas.map(a => `<div style="border-left:3px solid #fff;padding:8px 0 8px 14px;margin-bottom:14px;font-size:14px">${a}</div>`).join('')}
        </div>
      </div>
      <div style="background:#ECEAE5;color:#666;font-size:10px;padding:10px 40px;text-align:right">${[cfg.emails_gerais, cfg.telefone, cfg.site].filter(Boolean).join(' | ')}</div>
    </div>`
  }

  function paginaDivisorPortfolio(cfg: any) {
    return `
    <div class="page" style="background:#1A1A1A;color:#fff;display:flex;flex-direction:column;justify-content:center;padding:0 64px;position:relative">
      <div style="font-family:Cambria,Georgia,serif;font-weight:700;font-size:48px;line-height:1.15;text-transform:uppercase">PROJETOS<br/>REALIZADOS</div>
      <div style="font-family:Cambria,Georgia,serif;font-style:italic;color:#999;margin-top:24px;font-size:14px">Cada projeto é uma oportunidade única de inovação e excelência.</div>
      <div style="position:absolute;left:32px;bottom:24px;font-weight:700;letter-spacing:0.05em">${(cfg.nome_empresa||'INVERSO').toUpperCase()}</div>
    </div>`
  }

  function paginaPortfolioItem(categoria: string, titulo: string, descricao: string, tags: string[], fotos: string[], origin: string, cfg: any) {
    const foto = (src: string) => `<div style="flex:1;height:100%;background:#171c23"><img src="${origin}${src}" style="width:100%;height:100%;object-fit:cover;display:block" /></div>`
    return `
    <div class="page" style="background:#F5F4F1;display:flex;flex-direction:column">
      <div style="background:#1A1A1A;color:#fff;padding:14px 40px;display:flex;justify-content:space-between;font-weight:700;letter-spacing:0.05em">
        <span>${(cfg.nome_empresa||'INVERSO').toUpperCase()}</span><span style="color:#999;font-size:11px;letter-spacing:0.15em">PORTFÓLIO</span>
      </div>
      <div style="display:flex;height:250px">${fotos.map(foto).join('')}</div>
      <div style="padding:28px 40px;flex:1">
        <div style="font-size:11px;letter-spacing:0.15em;color:#888;margin-bottom:8px">${categoria}</div>
        <div style="font-family:Cambria,Georgia,serif;font-style:italic;font-weight:700;font-size:30px;color:#1A1A1A;margin-bottom:12px">${titulo}</div>
        <p style="color:#444;line-height:1.7;font-size:13px;max-width:640px">${descricao}</p>
        <div style="display:flex;gap:10px;margin-top:20px">
          ${tags.map(t => `<div style="background:#1A1A1A;color:#fff;font-weight:700;font-size:12px;padding:10px 18px;border-radius:4px">${t}</div>`).join('')}
        </div>
      </div>
    </div>`
  }

  function paginasPortfolioInverso(origin: string, cfg: any) {
    return paginaPortfolioItem('COMERCIAL / CORPORATIVO', 'Makmo Infraestrutura',
      'Reforma e implantação de infraestrutura do escritório corporativo Makmo. O projeto contemplou layout de open space, divisórias em vidro, painéis de madeira, iluminação linear e área de recepção. Ambiente projetado para estimular a colaboração e produtividade, com acabamentos premium e identidade visual integrada.',
      ['Open Space', 'Painéis de Madeira', 'Infraestrutura'],
      ['/proposta/makmo-1.jpg', '/proposta/makmo-2.jpg', '/proposta/makmo-3.jpg', '/proposta/makmo-4.jpg', '/proposta/makmo-5.jpg', '/proposta/makmo-6.jpg'], origin, cfg) +
      paginaPortfolioItem('RESIDENCIAL / CONSTRUÇÃO', 'Apartamento Sabará',
      'Projeto de interiores completo com imagens 3D fotorrealistas. Conceito contemporâneo com madeira, neutros quentes e iluminação cuidadosamente projetada. Ambientes integrados e personalizados para máximo conforto e funcionalidade.',
      ['Projeto Arq.', 'Interiores', 'Imagens 3D'],
      ['/proposta/sabara-1.jpg', '/proposta/sabara-2.jpg', '/proposta/sabara-3.jpg'], origin, cfg) +
      paginaPortfolioItem('RESIDENCIAL / CONSTRUÇÃO', 'Residência Aclimação',
      'Construção residencial completa no bairro Aclimação. Piso em parquet de taco, banheiros com revestimento premium, cozinha integrada e acabamentos de alto padrão. A obra foi gerenciada do início ao fim com controle de prazos e qualidade, entregando um resultado sofisticado e funcional.',
      ['Construção', 'House Flipping', 'Reforma'],
      ['/proposta/aclimacao-1.jpg', '/proposta/aclimacao-2.jpg', '/proposta/aclimacao-3.jpg', '/proposta/aclimacao-4.jpg', '/proposta/aclimacao-5.jpg', '/proposta/aclimacao-6.jpg'], origin, cfg) +
      paginaPortfolioItem('RESIDENCIAL / CONSTRUÇÃO', 'Cobertura Marajoara',
      'Reforma e projeto de interiores de cobertura com terraço gourmet. Teto de madeira, cozinha integrada com adega embutida, piso de concreto e vista panorâmica da cidade.',
      ['Projeto', 'Construção', 'Reforma'],
      ['/proposta/marajoara-1.jpg', '/proposta/marajoara-2.jpg', '/proposta/marajoara-3.jpg', '/proposta/marajoara-4.jpg'], origin, cfg)
  }

  // Página de Investimento em formato "flow" (sem altura/overflow fixos): itens grandes
  // demais para uma única página A4 paisagem simplesmente continuam na próxima, em vez de
  // serem cortados. break-inside:avoid em cada linha evita que uma linha seja partida ao meio.
  function paginaInvestimentoInverso(itensOrc: any[], ambientesOrc: any[], codigo: string, cfg: any) {
    const mostrarDesc = detalhe.mostrar_desc_itens !== false
    // Agrupa primeiro por ambiente (ordem cadastrada) e, dentro de cada ambiente, por
    // categoria — antes só agrupava por categoria, misturando itens de cômodos diferentes
    // sob o mesmo cabeçalho (ex.: "Demolição de piso cerâmico" de 5 ambientes diferentes,
    // sem indicar qual é qual). Itens sem ambiente (ou de um ambiente já excluído) caem
    // num grupo "Geral" no final, pra nenhum item sumir da proposta.
    const ambientesOrdenados = [...ambientesOrc].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
    const idsAmbientesValidos = new Set(ambientesOrc.map(a => a.id))
    const semAmbiente = itensOrc.filter(i => !i.ambiente_id || !idsAmbientesValidos.has(i.ambiente_id))
    const grupos = [
      ...ambientesOrdenados.map(amb => ({ nome: amb.nome, itens: ordenarPorCategoria(itensOrc.filter(i => i.ambiente_id === amb.id)) })),
      ...(semAmbiente.length ? [{ nome: 'Geral', itens: ordenarPorCategoria(semAmbiente) }] : []),
    ].filter(g => g.itens.length > 0)

    const rows = grupos.map(grupo => {
      const headerAmbiente = `<tr style="break-inside:avoid"><td colspan="5" style="padding:10px 16px;background:#1A1A1A;border-top:2px solid #fff;color:#fff;font-weight:700;font-size:12px;letter-spacing:0.08em;text-transform:uppercase">🏠 ${grupo.nome}</td></tr>`
      let categoriaAnterior: string | null = null
      const itensHtml = grupo.itens.map(item => {
        const dI = descontoItem(item)
        const qtdI = parseFloat(item.quantidade || 1) || 1
        const categoriaAtual = item.categoria || 'Outros'
        const headerCategoria = categoriaAtual !== categoriaAnterior
          ? `<tr style="break-inside:avoid"><td colspan="5" style="padding:8px 16px;background:#F5F4F1;color:#1A1A1A;font-weight:700;font-size:11px;letter-spacing:0.05em;text-transform:uppercase">${categoriaAtual}</td></tr>`
          : ''
        categoriaAnterior = categoriaAtual
        return `${headerCategoria}
      <tr style="break-inside:avoid">
        <td style="padding:12px 16px;border-bottom:1px solid #333;color:#eee">${item.servico}${item.descricao ? `<br/><span style="color:#999;font-size:11px">${item.descricao}</span>` : ''}</td>
        <td style="padding:12px 16px;border-bottom:1px solid #333;text-align:center;color:#ccc">${item.unidade}</td>
        <td style="padding:12px 16px;border-bottom:1px solid #333;text-align:center;color:#ccc">${fmtN(parseFloat(item.quantidade || 1))}</td>
        <td style="padding:12px 16px;border-bottom:1px solid #333;text-align:right;color:#ccc">${fmt(dI > 0 && !mostrarDesc ? calcularTotalItem(item) / qtdI : calcularValorUnitario(parseFloat(item.preco_material||0), parseFloat(item.preco_mao_obra||0), parseFloat(item.lucro_percentual||0), parseFloat(item.imposto_percentual||0)))}</td>
        <td style="padding:12px 16px;border-bottom:1px solid #333;text-align:right;font-weight:700;color:#fff">${fmt(dI > 0 && mostrarDesc ? brutoItem(item) : calcularTotalItem(item))}</td>
      </tr>${dI > 0 && mostrarDesc ? `<tr style="break-inside:avoid"><td colspan="4" style="padding:4px 16px 10px;border-bottom:1px solid #333;text-align:right;color:#f4a09a;font-size:11px">Desconto especial neste item (${rotuloDesconto(item)})</td><td style="padding:4px 16px 10px;border-bottom:1px solid #333;text-align:right;color:#f4a09a;font-weight:700">- ${fmt(dI)}</td></tr>` : ''}`
      }).join('')
      return headerAmbiente + itensHtml
    }).join('')
    const totalGeral = itensOrc.reduce((a, i) => a + calcularTotalItem(i), 0)
    const descGlobalPct = parseFloat(detalhe.desconto_percentual || 0) || 0
    const descGlobal = totalGeral * descGlobalPct / 100
    const totalFinalProposta = totalGeral - descGlobal
    const linhasResumo = [
      descGlobal > 0 ? `<div style="display:flex;justify-content:space-between;gap:40px;font-size:13px;color:#ccc;margin-bottom:4px"><span>Subtotal</span><span>${fmt(totalGeral)}</span></div><div style="display:flex;justify-content:space-between;gap:40px;font-size:13px;color:#f4a09a;margin-bottom:8px"><span>Desconto (${fmtN(descGlobalPct)}%)</span><span>- ${fmt(descGlobal)}</span></div>` : '',
    ].join('')
    return `
    <div class="page-flow" style="background:#1A1A1A;color:#fff;padding:36px 40px">
      <div style="display:flex;justify-content:space-between;font-weight:700;letter-spacing:0.05em;border-bottom:1px solid #333;padding-bottom:14px;margin-bottom:22px">
        <span>${(cfg.nome_empresa||'INVERSO').toUpperCase()}</span><span style="color:#999;font-size:11px;letter-spacing:0.15em">INVESTIMENTO</span>
      </div>
      <div style="font-size:11px;letter-spacing:0.15em;color:#999;margin-bottom:6px">ORÇAMENTO DETALHADO</div>
      <div style="font-family:Cambria,Georgia,serif;font-style:italic;font-weight:700;font-size:32px;margin-bottom:6px">Investimento</div>
      <div style="width:48px;border-top:3px solid #fff;margin-bottom:22px"></div>
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr style="background:#F5F4F1;color:#1A1A1A">
          <th style="padding:10px 16px;text-align:left">Descrição do Serviço</th>
          <th style="padding:10px 16px;text-align:center">Unid.</th>
          <th style="padding:10px 16px;text-align:center">Qtd.</th>
          <th style="padding:10px 16px;text-align:right">Valor Unit.</th>
          <th style="padding:10px 16px;text-align:right">Total</th>
        </tr></thead>
        <tbody>${rows || `<tr><td colspan="5" style="padding:24px;text-align:center;color:#999">Nenhum item cadastrado ainda.</td></tr>`}</tbody>
      </table>
      <div style="display:flex;flex-direction:column;align-items:flex-end;margin-top:18px;break-inside:avoid">
        ${linhasResumo}
        <div style="background:#fff;color:#1A1A1A;padding:14px 28px;display:flex;align-items:center;gap:18px">
          <span style="font-size:12px;letter-spacing:0.1em;color:#666">TOTAL GERAL</span>
          <span style="font-family:Cambria,Georgia,serif;font-weight:700;font-size:22px">${fmt(totalFinalProposta)}</span>
        </div>
      </div>
    </div>`
  }

  function paginaCondicoesInverso(prazoDias: number, condicaoPagamento: string, validadeDias: number, cfg: any, observacoes?: string) {
    return `
    <div class="page" style="background:#fff;display:flex;flex-direction:column">
      <div style="background:#1A1A1A;color:#fff;padding:14px 40px;display:flex;justify-content:space-between;font-weight:700;letter-spacing:0.05em">
        <span>${(cfg.nome_empresa||'INVERSO').toUpperCase()}</span><span style="color:#999;font-size:11px;letter-spacing:0.15em">CONDIÇÕES COMERCIAIS</span>
      </div>
      <div style="padding:36px 40px;flex:1">
        <div style="font-size:11px;letter-spacing:0.15em;color:#888;margin-bottom:6px">PRAZOS E PAGAMENTO</div>
        <div style="font-family:Cambria,Georgia,serif;font-weight:700;font-size:32px;color:#1A1A1A;margin-bottom:6px">Condições Comerciais</div>
        <div style="width:48px;border-top:3px solid #1A1A1A;margin-bottom:22px"></div>
        <div style="display:flex;gap:16px">
          <div style="flex:1;background:#F5F4F1;border-radius:4px;padding:22px 24px">
            <div style="font-size:10px;letter-spacing:0.1em;color:#888;border-bottom:1px solid #DEDBD6;padding-bottom:10px;margin-bottom:16px">PRAZO DE ENTREGA</div>
            <div style="color:#333;font-size:13px;margin-bottom:10px">Execução dos serviços descritos nesta proposta</div>
            <div style="font-family:Cambria,Georgia,serif;font-weight:700;font-size:20px;color:#1A1A1A">${prazoDias} dia${prazoDias === 1 ? '' : 's'} corrido${prazoDias === 1 ? '' : 's'}<br/>(após o briefing)</div>
          </div>
          <div style="flex:1;background:#1A1A1A;color:#fff;border-radius:4px;padding:22px 24px">
            <div style="font-size:10px;letter-spacing:0.1em;color:#999;border-bottom:1px solid #444;padding-bottom:10px;margin-bottom:16px">FORMAS DE PAGAMENTO</div>
            ${condicaoPagamento ? `<div style="font-size:13px;color:#eee;white-space:pre-line;line-height:1.7">${condicaoPagamento}</div>` : `<div style="font-size:13px;color:#777;font-style:italic">A combinar — preencha em "Forma de Pagamento" no orçamento.</div>`}
          </div>
        </div>
        ${observacoes ? `<div style="margin-top:20px;background:#F5F4F1;border-radius:4px;padding:20px 24px">
          <div style="font-size:10px;letter-spacing:0.1em;color:#888;border-bottom:1px solid #DEDBD6;padding-bottom:10px;margin-bottom:14px">OBSERVAÇÕES</div>
          <div style="font-size:13px;color:#333;white-space:pre-line;line-height:1.7">${observacoes}</div>
        </div>` : ''}
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:26px">
          <div style="background:#1A1A1A;color:#fff;font-weight:700;font-size:12px;padding:12px 20px;border-radius:4px">✦ Validade desta proposta: ${validadeDias} dias</div>
          <div style="font-size:11px;color:#888;font-style:italic;max-width:420px;text-align:right">* Quaisquer serviços não descritos nesta proposta deverão ser acordados separadamente.</div>
        </div>
      </div>
    </div>`
  }

  function paginaFechamentoInverso(cfg: any) {
    return `
    <div class="page" style="background:#1A1A1A;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 40px">
      <div style="font-family:Cambria,Georgia,serif;font-style:italic;font-weight:700;font-size:38px;line-height:1.25;margin-bottom:28px">Bora começar a<br/>projetar esse sonho?</div>
      <div style="width:340px;border-top:1px solid #555;margin-bottom:22px"></div>
      <div style="font-weight:700;font-size:14px;margin-bottom:12px">${cfg.emails_gerais || ''}</div>
      <div style="color:#999;font-size:13px;margin-bottom:8px">${cfg.telefone || ''}</div>
      <div style="color:#999;font-size:13px;margin-bottom:32px">${cfg.site || ''}</div>
      <div style="color:#666;font-size:11px">${(cfg.nome_empresa||'INVERSO').toUpperCase()} STUDIO ${cfg.cnpj ? '| CNPJ: ' + cfg.cnpj : ''}</div>
    </div>`
  }

  function envolverPropostaInversa(titulo: string, paginas: string) {
    return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
    <title>${titulo}</title>
    <style>
      * { margin:0; padding:0; box-sizing:border-box; }
      body { font-family:Calibri,'Segoe UI',Arial,sans-serif; }
      @page { size: A4 landscape; margin:0; }
      .page { width:297mm; height:210mm; overflow:hidden; }
      .page-flow { width:297mm; min-height:210mm; }
      @media print {
        body { -webkit-print-color-adjust:exact; print-color-adjust:exact; }
        .page { break-after:page; }
        .page:last-child { break-after:auto; }
        .page-flow { break-before:page; break-after:page; }
        .page-flow:last-child { break-after:auto; }
      }
    </style></head><body>
    ${paginas}
    <script>window.onload = () => { window.print() }</script>
    </body></html>`
  }

  // O layout do levantamento dentro da proposta fica em lib/propostaLevantamento.ts (duas fotos por linha).

  function abrirRegimeProposta() {
    if (!detalhe) return
    const obraVinculada = obras.find(o => o.id === (detalhe.obra_id || detalhe.adicional_obra_id))
    setRegimeProposta(obraVinculada?.dias_trabalho || 'seg_sex')
    setObservacaoProposta('')
    setJanela('regimeProposta')
  }

  async function gerarPropostaCompleta() {
    if (!detalhe) return
    const cfg = (await buscar('empresa_config', '?limit=1'))[0] || {}
    const itensDoOrc = ordenarPorCategoria(itens.filter(i => i.orcamento_id === detalhe.id))
    const ambientesDoOrc = ambientes.filter(a => a.orcamento_id === detalhe.id)
    const origin = window.location.origin

    let paginasLev = ''
    if (detalhe.levantamento_id) {
      const [levRows, ambsLev, itensLev] = await Promise.all([
        buscar('levantamentos', '?id=eq.' + detalhe.levantamento_id),
        buscar('levantamento_ambientes', '?levantamento_id=eq.' + detalhe.levantamento_id),
        buscar('levantamento_itens', '?levantamento_id=eq.' + detalhe.levantamento_id),
      ])
      if (levRows[0]) paginasLev = paginasLevantamentoEncarte(levRows[0], ambsLev, itensLev, cfg)
    }

    const prazoDias = calcularPrazoProposta(itensDoOrc, bancoItens, regimeProposta, ritmo, new Date(), ambientesDoOrc).prazoDias
    const obraNome = obras.find(o => o.id === (detalhe.obra_id || detalhe.adicional_obra_id))?.nome

    const paginas =
      paginaCapaInversa(obraNome || detalhe.cliente_nome, detalhe.adicional_obra_id ? 'Orçamento Adicional' : detalhe.tipo_execucao === 'projeto' ? 'Projeto' : 'Proposta de Obra', detalhe.cliente_nome, detalhe.endereco, new Date().toLocaleDateString('pt-BR'), parseInt(detalhe.validade_dias || '30'), cfg, origin, detalhe.contato_nome, rotuloRev(detalhe.revisao)) +
      paginaHistoriaInversa(cfg) +
      paginaDivisorPortfolio(cfg) +
      paginasPortfolioInverso(origin, cfg) +
      paginasLev +
      paginaInvestimentoInverso(itensDoOrc, ambientesDoOrc, codigoComRev(detalhe), cfg) +
      paginaCondicoesInverso(prazoDias, detalhe.condicao_pagamento, parseInt(detalhe.validade_dias || '30'), cfg, observacaoProposta) +
      paginaFechamentoInverso(cfg)

    const html = envolverPropostaInversa(`Proposta ${codigoComRev(detalhe)} — ${cfg.nome_empresa || 'Inverso'}`, paginas)
    const win = window.open('', '_blank')
    if (win) escreverRelatorio(win, html) // imagens otimizadas antes de montar o PDF
  }

  const vigentes = orcamentos.filter(o => !o.revisao_de)
  const lista = vigentes.filter(o =>
    (filtro === 'todos' || o.status === filtro) &&
    (filtroExecucao === 'todos' || (o.tipo_execucao || 'obra') === filtroExecucao) &&
    (!busca || [o.cliente_nome, o.codigo, o.endereco].some(v => v?.toLowerCase().includes(busca.toLowerCase())))
  )

  if (loading) return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <div className="text-primary text-lg">Carregando orçamentos...</div>
    </div>
  )

  const modalBancoJsx = janela === 'banco' && (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[1000] p-4" onClick={e => e.target === e.currentTarget && setJanela(null)}>
      <div className="bg-surface-container border border-outline-variant rounded-2xl p-7 w-full max-w-[640px] max-h-[92vh] overflow-y-auto">
        <div className="text-base font-bold text-on-surface mb-5">📦 {editBanco ? 'Editar Item do Banco' : 'Novo Item no Banco'}</div>
        <div className="mb-3.5">
          <label className={labelCls}>Nome do Serviço/Item *</label>
          <input className={inputCls} placeholder="Ex: Pintura interna, Instalação elétrica..." value={fBanco.nome} onChange={e => setFBanco({ ...fBanco, nome: e.target.value })} />
        </div>
        <div className="mb-3.5">
          <label className={labelCls}>Base de Preços *</label>
          <select className={inputCls} value={fBanco.tipo_banco} onChange={e => setFBanco({ ...fBanco, tipo_banco: e.target.value })}>
            <option value="obras">🏗️ Obras</option>
            <option value="house_flipping">🏠 House Flipping</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3 mb-3.5">
          <div>
            <label className={labelCls}>Unidade</label>
            <select className={inputCls} value={fBanco.unidade} onChange={e => setFBanco({ ...fBanco, unidade: e.target.value })}>
              {UNIDADES.map(u => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Categoria *</label>
            <select className={inputCls} value={fBanco.categoria} onChange={e => setFBanco({ ...fBanco, categoria: e.target.value })}>
              <option value="">Selecione</option>
              {CATEGORIAS.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>
        <div className="mb-3.5">
          <label className={labelCls}>Tempo de execução <span className="normal-case font-normal">(horas ou dias POR {fBanco.unidade || 'unidade'} — ou os dias do serviço completo)</span></label>
          <div className="grid grid-cols-2 gap-3">
            <input className={inputCls} type="number" placeholder="0" value={fBanco.tempo_execucao} onChange={e => setFBanco({ ...fBanco, tempo_execucao: e.target.value })} />
            <select className={inputCls} value={fBanco.tempo_execucao_unidade} onChange={e => setFBanco({ ...fBanco, tempo_execucao_unidade: e.target.value })}>
              <option value="horas">horas por {fBanco.unidade || 'unidade'}</option>
              <option value="dias_un">dias por {fBanco.unidade || 'unidade'}</option>
              <option value="dias">dias (serviço completo)</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between mb-2 mt-4">
          <label className={labelCls + ' mb-0'}>Custo de Material</label>
          <div className="flex gap-1 bg-surface-container-low rounded-lg p-1">
            <button type="button" className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${!usarComposicao ? 'bg-primary text-on-primary' : 'text-on-surface-variant'}`} onClick={() => setUsarComposicao(false)}>Valor direto</button>
            <button type="button" className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${usarComposicao ? 'bg-primary text-on-primary' : 'text-on-surface-variant'}`} onClick={() => setUsarComposicao(true)}>Composição</button>
          </div>
        </div>

        {!usarComposicao ? (
          <div className="mb-3.5">
            <input className={inputCls + ' text-primary'} type="number" placeholder="0,00" value={fBanco.preco_material} onChange={e => setFBanco({ ...fBanco, preco_material: e.target.value })} />
          </div>
        ) : (
          <div className="bg-surface-container-low rounded-lg p-3.5 mb-3.5">
            <div className="text-[11px] text-on-surface-variant mb-2">Ex: 1m² de forro drywall — tabica 1m, perfil U de 3m, tirante de 30cm...</div>
            {composicao.length > 0 && (
              <div className="flex flex-col gap-1.5 mb-3">
                {composicao.map((c, idx) => (
                  <div key={c.id || idx} className="flex justify-between items-center bg-surface-container px-3 py-2 rounded-md text-xs">
                    <span className="text-on-surface">{c.material_nome} — {fmtN(parseFloat(c.quantidade||0))} {c.unidade} × {fmt(parseFloat(c.preco_unitario||0))}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-primary">{fmt(parseFloat(c.quantidade||0) * parseFloat(c.preco_unitario||0))}</span>
                      <button className={btnDangerSmCls} onClick={() => removerComposicao(idx)}>×</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-[1fr_70px_70px_90px_auto] gap-1.5 items-end">
              <div>
                <label className={labelCls}>Material</label>
                <input className={inputCls} placeholder="Ex: Tabica 1m" value={fComp.material_nome} onChange={e => setFComp({ ...fComp, material_nome: e.target.value })} />
              </div>
              <div>
                <label className={labelCls}>Qtd</label>
                <input className={inputCls} type="number" value={fComp.quantidade} onChange={e => setFComp({ ...fComp, quantidade: e.target.value })} />
              </div>
              <div>
                <label className={labelCls}>Un</label>
                <input className={inputCls} placeholder="un" value={fComp.unidade} onChange={e => setFComp({ ...fComp, unidade: e.target.value })} />
              </div>
              <div>
                <label className={labelCls}>Preço unit.</label>
                <input className={inputCls} type="number" placeholder="0,00" value={fComp.preco_unitario} onChange={e => setFComp({ ...fComp, preco_unitario: e.target.value })} onKeyDown={e => e.key === 'Enter' && adicionarComposicao()} />
              </div>
              <button className={btnSecondaryCls} onClick={adicionarComposicao}>+</button>
            </div>
            <div className="text-right text-sm font-bold text-primary mt-3">Total material: {fmt(somaComposicao())}</div>
          </div>
        )}

        <div className="mb-5">
          <label className={labelCls}>Custo de Mão de Obra (R$ / unidade)</label>
          <input className={inputCls + ' text-secondary'} type="number" placeholder="0,00" value={fBanco.preco_mao_obra} onChange={e => setFBanco({ ...fBanco, preco_mao_obra: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-3 mb-3.5">
          <div>
            <label className={labelCls}>Lucro (%)</label>
            <input className={inputCls} type="number" placeholder="20" value={fBanco.lucro_percentual} onChange={e => setFBanco({ ...fBanco, lucro_percentual: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>Imposto (%)</label>
            <input className={inputCls} type="number" placeholder="0" value={fBanco.imposto_percentual} onChange={e => setFBanco({ ...fBanco, imposto_percentual: e.target.value })} />
          </div>
        </div>
        <div className="bg-surface-container-low rounded-lg p-3.5 mb-5">
          <div className="text-[11px] text-on-surface-variant mb-1">VALOR FINAL POR {fBanco.unidade}</div>
          <div className="text-xl font-black text-tertiary">{fmt(calcularValorUnitario(usarComposicao ? somaComposicao() : parseFloat(fBanco.preco_material||'0'), parseFloat(fBanco.preco_mao_obra||'0'), parseFloat(fBanco.lucro_percentual||'0'), parseFloat(fBanco.imposto_percentual||'0')))}</div>
        </div>
        <div className="flex gap-2 justify-end">
          <button className={btnSecondaryCls} onClick={() => { setJanela(null); setEditBanco(null) }}>Cancelar</button>
          <button className={btnPrimaryCls} onClick={salvarBancoItem}>Salvar no Banco</button>
        </div>
      </div>
    </div>
  )

  // ── DETALHE ────────────────────────────────────────────────
  if (detalhe) {
    const ambsOrc = ambientes.filter(a => a.orcamento_id === detalhe.id).sort((a, b) => a.ordem - b.ordem)
    const itensOrc = itens.filter(i => i.orcamento_id === detalhe.id)
    const totalMat = itensOrc.reduce((a, i) => a + parseFloat(i.preco_material||0) * parseFloat(i.quantidade||1), 0)
    const totalMao = itensOrc.reduce((a, i) => a + parseFloat(i.preco_mao_obra||0) * parseFloat(i.quantidade||1), 0)
    const totalGeral = itensOrc.reduce((a, i) => a + calcularTotalItem(i), 0)
    const descontoPct = parseFloat(detalhe.desconto_percentual || 0)
    const desconto = totalGeral * descontoPct / 100
    const totalFinal = totalGeral - desconto
    const descItens = itensOrc.reduce((a, i) => a + descontoItem(i), 0)
    const bancoBusca = bancoItens.filter(b => !buscaBanco || b.nome.toLowerCase().includes(buscaBanco.toLowerCase()))
    const podeEditar = podeEditarOrcamento(detalhe)
    const souCriadorOuAdmin = souAdmin || detalhe.criado_por === meuId
    const pendentesDoOrcamento = souCriadorOuAdmin ? solicitacoesDoOrcamento(detalhe.id).filter(s => s.status === 'pendente') : []
    const jaTemSolicitacaoMinha = !!meuId && solicitacoesDoOrcamento(detalhe.id).some(s => s.solicitante_id === meuId && s.status !== 'negado')

    return (
      <Layout userEmail={userEmail} onLogout={sair}>
        {pendentesDoOrcamento.length > 0 && (
          <div className="bg-tertiary/10 border border-tertiary/30 rounded-xl p-4 mb-lg">
            <div className="text-sm font-bold text-tertiary mb-2">🔔 Solicitações de edição pendentes</div>
            {pendentesDoOrcamento.map(s => (
              <div key={s.id} className="flex justify-between items-center py-1.5">
                <span className="text-sm text-on-surface">{s.solicitante_nome || 'Alguém'} pediu para editar este orçamento</span>
                <div className="flex gap-2">
                  <button className={btnEditSmCls} onClick={() => responderSolicitacao(s.id, 'aprovado')}>Aprovar</button>
                  <button className={btnDangerSmCls} onClick={() => responderSolicitacao(s.id, 'negado')}>Negar</button>
                </div>
              </div>
            ))}
          </div>
        )}
        {detalhe.revisao_de && (
          <div className="bg-tertiary/10 border border-tertiary/30 rounded-xl p-4 mb-lg flex items-center justify-between gap-3 flex-wrap" data-testid="banner-revisao-antiga">
            <div className="text-sm text-tertiary"><strong>{rotuloRev(detalhe.revisao)} — revisão anterior (somente leitura).</strong> Substituída em {dataBRts(orcamentos.find(o => o.id === detalhe.revisao_de)?.revisao_data || detalhe.created_at)}{orcamentos.find(o => o.id === detalhe.revisao_de) ? ' pela ' + rotuloRev(orcamentos.find(o => o.id === detalhe.revisao_de)?.revisao) : ''}. Você pode gerar o PDF dela normalmente.</div>
            <button className={btnEditSmCls} onClick={() => { const v = orcamentos.find(o => o.id === detalhe.revisao_de); if (v) { setDetalhe(v); setAmbienteAtivo(null); setAbaDetalhe('revisoes') } }}>Ir para a revisão vigente →</button>
          </div>
        )}
        <div className="flex items-start justify-between gap-4 flex-wrap mb-lg">
          <div>
            <button onClick={() => { setDetalhe(null); setAmbienteAtivo(null) }} className={btnSecondaryCls + ' mb-3'}>← Voltar</button>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-body-sm text-on-surface-variant font-semibold">{codigoBase(detalhe.codigo)}</span>
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${detalhe.revisao_de ? 'bg-tertiary/10 text-tertiary border-tertiary/20' : 'bg-secondary/10 text-secondary border-secondary/20'}`} data-testid="rev-atual">{rotuloRev(detalhe.revisao)}{detalhe.revisao_de ? ' · anterior' : ''}</span>
              <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${EXECUCAO_BADGE[detalhe.tipo_execucao || 'obra']}`}>{EXECUCAO_NOME[detalhe.tipo_execucao || 'obra']}</span>
              <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${STATUS_BADGE[detalhe.status] || STATUS_BADGE.rascunho}`}>{STATUS_ORC[detalhe.status] || detalhe.status}</span>
              {detalhe.adicional_obra_id && <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full border bg-primary/10 text-primary border-primary/30" data-testid="selo-adicional">➕ Adicional{detalhe.titulo_adicional ? ': ' + detalhe.titulo_adicional : ''}</span>}
              {!podeEditar && <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full border bg-on-surface-variant/10 text-on-surface-variant border-on-surface-variant/20">🔒 Somente leitura</span>}
            </div>
            <h1 className="text-headline-md font-headline text-on-surface">{detalhe.cliente_nome}</h1>
            {detalhe.endereco && <p className="text-body-sm text-on-surface-variant">📍 {detalhe.endereco}</p>}
            <ResponsavelDoDocumento clienteId={detalhe.cliente_id} contatoId={detalhe.contato_id} contatoNome={detalhe.contato_nome} podeEditar={podeEditar}
              onSalvar={async (cid, nome) => { const ok = await editar('orcamentos', detalhe.id, { contato_id: cid, contato_nome: nome }); if (!ok) return alert('Não foi possível salvar o responsável. Tente novamente.'); setDetalhe({ ...detalhe, contato_id: cid, contato_nome: nome }) }} />
          </div>
          <div className="flex gap-2 flex-wrap items-start">
            {detalhe.revisao_de ? null : podeEditar ? (
              <select value={detalhe.status}
                onChange={async e => {
                  const novoStatus = e.target.value
                  const ok = await editar('orcamentos', detalhe.id, { status: novoStatus })
                  if (!ok) return alert('Não foi possível salvar o status. Tente novamente.')
                  setDetalhe({ ...detalhe, status: novoStatus }); carregar()
                  // enviado / aprovado / reprovado / expirado atualizam o lead do Pipeline sozinhos
                  const aviso = await atualizarPipelineDaProposta(detalhe.id, novoStatus)
                  if (aviso) setAvisoAuto(aviso)
                }}
                className={inputCls + ' w-auto text-xs py-1.5'}>
                {Object.entries(STATUS_ORC).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
              </select>
            ) : !jaTemSolicitacaoMinha ? (
              <button className={btnSecondaryCls} onClick={solicitarPermissao}>🔒 Solicitar permissão de edição</button>
            ) : (
              <span className="text-xs text-on-surface-variant px-3 py-2">Solicitação enviada, aguardando aprovação</span>
            )}
            {podeEditar && !detalhe.revisao_de && <button className="bg-surface-container-high border border-secondary/40 text-secondary rounded-lg px-4 py-2.5 text-sm font-bold hover:bg-secondary/10 transition-all cursor-pointer" onClick={() => { setMotivoRevisao(''); setJanela('revisao') }} data-testid="btn-nova-revisao">📑 Nova revisão (REV{String((Number(detalhe.revisao) || 0) + 1).padStart(2, '0')})</button>}
            <button className="bg-primary-container text-on-primary-container rounded-lg px-4 py-2.5 text-sm font-bold hover:opacity-90 transition-all cursor-pointer" onClick={gerarPDF}>🖨️ Gerar Proposta PDF</button>
            <button className="bg-secondary text-on-secondary rounded-lg px-4 py-2.5 text-sm font-bold hover:opacity-90 transition-all cursor-pointer" onClick={abrirRegimeProposta}>📄 Gerar Proposta Completa</button>
            {detalhe.adicional_obra_id && (
              <button className="bg-secondary text-on-secondary rounded-lg px-4 py-2.5 text-sm font-bold hover:opacity-90 transition-all cursor-pointer" onClick={() => { prepararAlvo(CHAVE.obra, detalhe.adicional_obra_id, 'adicionais'); window.location.href = '/obras' }} data-testid="ver-obra-adicional">🔗 Ver obra</button>
            )}
            {detalhe.status === 'aprovado' && podeEditar && !detalhe.adicional_obra_id && (
              detalhe.obra_id ? (
                <button className="bg-secondary text-on-secondary rounded-lg px-4 py-2.5 text-sm font-bold hover:opacity-90 transition-all cursor-pointer" onClick={verObraVinculada}>🔗 Ver Obra Vinculada</button>
              ) : (
                <button className="bg-tertiary text-on-tertiary rounded-lg px-4 py-2.5 text-sm font-bold hover:opacity-90 transition-all cursor-pointer" onClick={() => { setFTransformar({ data_inicio: '', dias_trabalho: 'seg_sex', periodo_trabalho: 'comercial' }); setJanela('transformarObra') }}>🏗️ Transformar em Obra</button>
              )
            )}
          </div>
        </div>

        <div className={`grid grid-cols-2 sm:grid-cols-3 ${descItens > 0 ? 'lg:grid-cols-6' : 'lg:grid-cols-5'} gap-3 mb-lg`} data-testid="cards-totais">
          {[
            ['Total Material', fmt(totalMat), 'text-primary'],
            ['Total Mão de Obra', fmt(totalMao), 'text-secondary'],
            ['Subtotal', fmt(totalGeral), 'text-tertiary'],
            ...(descItens > 0 ? [['Desc. nos itens', '−' + fmt(descItens), 'text-error']] : []),
            ['Desconto', fmt(desconto), 'text-error'],
            ['TOTAL FINAL', fmt(totalFinal), 'text-primary-container'],
          ].map(([l, v, c]) => (
            <div key={l} className={`bg-surface-container-high border rounded-lg p-3 ${l === 'TOTAL FINAL' ? 'border-primary-container/50' : 'border-outline-variant'}`}>
              <div className="text-[10px] text-on-surface-variant uppercase tracking-widest mb-2">{l}</div>
              <div className={`font-bold ${c} ${l === 'TOTAL FINAL' ? 'text-xl' : 'text-base'}`}>{v}</div>
            </div>
          ))}
        </div>

        <div className="flex gap-2 mb-lg flex-wrap">
          <button className={abaDetalhe === 'itens' ? tabActiveCls : tabInactiveCls} onClick={() => setAbaDetalhe('itens')}>📋 Itens por Ambiente</button>
          <button className={abaDetalhe === 'arquivos' ? tabActiveCls : tabInactiveCls} onClick={() => setAbaDetalhe('arquivos')} data-testid="aba-arquivos">📎 Arquivos{qtdArquivos > 0 ? ' (' + qtdArquivos + ')' : ''}</button>
          <button className={abaDetalhe === 'banco' ? tabActiveCls : tabInactiveCls} onClick={() => setAbaDetalhe('banco')}>📦 Banco de Itens</button>
          <button className={abaDetalhe === 'config' ? tabActiveCls : tabInactiveCls} onClick={() => setAbaDetalhe('config')}>⚙️ Configurações</button>
          <button className={abaDetalhe === 'revisoes' ? tabActiveCls : tabInactiveCls} onClick={() => setAbaDetalhe('revisoes')} data-testid="aba-revisoes">🕘 Revisões{(revisoesAnteriores(detalhe.revisao_de || detalhe.id).length > 0) ? ' (' + (revisoesAnteriores(detalhe.revisao_de || detalhe.id).length + 1) + ')' : ''}</button>
        </div>

        {abaDetalhe === 'revisoes' && (() => {
          const vigente = detalhe.revisao_de ? orcamentos.find(o => o.id === detalhe.revisao_de) : detalhe
          if (!vigente) return null
          const todas = [...revisoesAnteriores(vigente.id), vigente]
          return (
            <div className={sectionCls} data-testid="painel-revisoes">
              <div className="flex justify-between items-center mb-4 flex-wrap gap-2">
                <div>
                  <div className="text-sm font-bold text-on-surface">🕘 Histórico de revisões — {codigoBase(vigente.codigo)}</div>
                  <div className="text-body-sm text-on-surface-variant">Cada revisão guarda a proposta como estava. A vigente (a última) é a que você edita e envia.</div>
                </div>
                <div className="flex gap-2">
                  {todas.length > 1 && <button className={btnSecondaryCls} onClick={() => { setCmp({ de: todas[todas.length - 2].id, para: vigente.id }); setJanela('comparar') }} data-testid="btn-comparar">⇄ Comparar revisões</button>}
                  {podeEditar && !detalhe.revisao_de && <button className={btnPrimaryCls} onClick={() => { setMotivoRevisao(''); setJanela('revisao') }}>📑 Nova revisão</button>}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead><tr className="border-b border-outline-variant">
                    {['Revisão', 'Período', 'Status', 'Total final', 'Variação', 'O que mudou', ''].map(h => <th key={h} className="text-left px-3 py-2 text-[11px] text-on-surface-variant uppercase bg-surface-container-high whitespace-nowrap">{h}</th>)}
                  </tr></thead>
                  <tbody>
                    {todas.map((r, idx) => {
                      const tf = totalFinalDe(r)
                      const ant = idx > 0 ? totalFinalDe(todas[idx - 1]) : null
                      const dif = ant != null ? tf - ant : null
                      const vig = r.id === vigente.id
                      const ini = dataBRts(r.revisao_data || r.created_at)
                      const fim = vig ? 'hoje' : dataBRts(todas[idx + 1]?.revisao_data || r.created_at)
                      return (
                        <tr key={r.id} className={`border-b border-outline-variant ${r.id === detalhe.id ? 'bg-primary/5' : ''}`} data-testid="linha-revisao">
                          <td className="px-3 py-2.5 font-bold text-on-surface whitespace-nowrap">{rotuloRev(r.revisao)}{vig && <span className="ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/15 text-primary">VIGENTE</span>}</td>
                          <td className="px-3 py-2.5 text-on-surface-variant text-xs whitespace-nowrap">{ini} → {fim}</td>
                          <td className="px-3 py-2.5"><span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${STATUS_BADGE[r.status] || STATUS_BADGE.rascunho}`}>{STATUS_ORC[r.status] || r.status}</span></td>
                          <td className="px-3 py-2.5 font-bold text-primary-container whitespace-nowrap">{fmt(tf)}</td>
                          <td className={`px-3 py-2.5 text-xs font-semibold whitespace-nowrap ${dif == null ? 'text-on-surface-variant' : dif > 0.005 ? 'text-error' : dif < -0.005 ? 'text-primary-container' : 'text-on-surface-variant'}`}>{dif == null ? '—' : (dif > 0 ? '+' : '') + fmt(dif)}</td>
                          <td className="px-3 py-2.5 text-on-surface-variant text-xs max-w-[320px]">{r.revisao > 0 || r.revisao_motivo ? (r.revisao_motivo || '—') : 'Proposta inicial'}</td>
                          <td className="px-3 py-2.5">{r.id === detalhe.id ? <span className="text-[11px] text-on-surface-variant">aberta</span> : <button className={btnEditSmCls} onClick={() => { setDetalhe(r); setAmbienteAtivo(null); setAbaDetalhe('revisoes') }}>Abrir</button>}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )
        })()}

        {abaDetalhe === 'arquivos' && (
          <AnexosOrcamento orcamentoId={detalhe.revisao_de || detalhe.id} levantamentoId={detalhe.levantamento_id} meuId={meuId} podeEditar={podeEditar} onContar={setQtdArquivos} />
        )}

        {abaDetalhe === 'itens' && (
          <div className={sectionCls}>
            <div className="flex justify-between items-center mb-5 flex-wrap gap-2">
              <div className="text-sm font-bold text-on-surface">📋 Itens por Ambiente</div>
              <div className="flex gap-2">
                {podeEditar && <button className={btnSecondaryCls} onClick={() => { setFAmb(''); setJanela('ambiente') }}>+ Ambiente</button>}
                {podeEditar && ambienteAtivo && <button className={btnPrimaryCls} onClick={abrirNovoItem}>+ Item</button>}
              </div>
            </div>

            {ambsOrc.length === 0 ? (
              <div className="text-center py-12">
                <div className="text-4xl mb-3">🏠</div>
                <div className="text-on-surface-variant text-sm mb-4">Nenhum ambiente. Crie ambientes para organizar os itens.</div>
                {podeEditar && <button className={btnPrimaryCls} onClick={() => { setFAmb(''); setJanela('ambiente') }}>+ Criar Ambiente</button>}
              </div>
            ) : (
              <>
                {!ambienteAtivo && <div className="px-3.5 py-2.5 bg-primary/5 rounded-lg text-body-sm text-primary mb-4">👆 Clique em um ambiente para selecioná-lo e adicionar itens</div>}
                {ambsOrc.map(amb => {
                  const itensAmb = ordenarPorCategoria(itens.filter(i => i.ambiente_id === amb.id))
                  const isAtivo = ambienteAtivo?.id === amb.id
                  const matAmb = itensAmb.reduce((a, i) => a + parseFloat(i.preco_material||0) * parseFloat(i.quantidade||1), 0)
                  const maoAmb = itensAmb.reduce((a, i) => a + parseFloat(i.preco_mao_obra||0) * parseFloat(i.quantidade||1), 0)
                  const totalAmb = itensAmb.reduce((a, i) => a + calcularTotalItem(i), 0)
                  return (
                    <div key={amb.id} className={`rounded-xl mb-3 overflow-hidden border ${isAtivo ? 'border-primary' : 'border-outline-variant'}`}>
                      <div className={`flex justify-between items-center px-4 py-3 cursor-pointer ${isAtivo ? 'bg-primary/10' : 'bg-surface-container'}`}
                        onClick={() => setAmbienteAtivo(isAtivo ? null : amb)}>
                        <div className="flex items-center gap-2.5">
                          <span>🏠</span>
                          <div>
                            <div className={`font-bold text-sm ${isAtivo ? 'text-primary' : 'text-on-surface'}`}>{amb.nome}</div>
                            <div className="text-[11px] text-on-surface-variant">{itensAmb.length} item(ns) · {fmt(totalAmb)}</div>
                          </div>
                        </div>
                        <div className="flex gap-2 items-center">
                          <div className="text-right text-xs">
                            <div className="text-primary font-semibold">Mat: {fmt(matAmb)}</div>
                            <div className="text-secondary font-semibold">M.O: {fmt(maoAmb)}</div>
                          </div>
                          <span className="text-[11px] text-on-surface-variant">{isAtivo ? '▲' : '▼'}</span>
                          {podeEditar && <button className={btnEditSmCls} title="Copiar este ambiente com todos os itens" data-testid="btn-duplicar-ambiente" onClick={e => { e.stopPropagation(); setDupAmb({ origem: amb, nome: amb.nome + ' (cópia)', salvando: false }); setJanela('duplicarAmbiente') }}>📑 Duplicar</button>}
                          {podeEditar && <button className={btnDangerSmCls} onClick={e => { e.stopPropagation(); if (confirm('Excluir ambiente e itens?')) remover('orcamento_ambientes', amb.id).then(carregar) }}>×</button>}
                        </div>
                      </div>
                      {isAtivo && (
                        <div className="p-4">
                          {itensAmb.length === 0 ? (
                            <div className="text-center py-6 text-on-surface-variant text-sm">
                              Nenhum item. Clique em <strong>"+ Item"</strong> ou use o <strong>Banco de Itens</strong>.
                            </div>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="w-full border-collapse text-sm">
                                <thead>
                                  <tr className="border-b border-outline-variant">
                                    {['Serviço', 'Qtd', 'Un', 'Material', 'Mão de Obra', 'Total', ''].map(h => (
                                      <th key={h} className="text-left px-2.5 py-2 text-[10px] text-on-surface-variant uppercase bg-surface-container-high whitespace-nowrap">{h}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {itensAmb.map((item, idx) => {
                                    const categoriaAtual = item.categoria || 'Outros'
                                    const categoriaAnterior = idx > 0 ? (itensAmb[idx - 1].categoria || 'Outros') : null
                                    const mat = parseFloat(item.preco_material||0) * parseFloat(item.quantidade||1)
                                    const mao = parseFloat(item.preco_mao_obra||0) * parseFloat(item.quantidade||1)
                                    return (
                                      <Fragment key={item.id}>
                                        {categoriaAtual !== categoriaAnterior && (
                                          <tr className="bg-surface-container-high">
                                            <td colSpan={7} className="px-2.5 py-1.5 text-[10px] font-bold text-primary uppercase tracking-wide">{categoriaAtual}</td>
                                          </tr>
                                        )}
                                        <tr className="border-b border-outline-variant hover:bg-surface-variant/20">
                                          <td className="px-2.5 py-2.5">
                                            <div className="font-semibold text-on-surface">{item.servico}</div>
                                            {item.descricao && <div className="text-[11px] text-on-surface-variant">{item.descricao}</div>}
                                          </td>
                                          <td className="px-2.5 py-2.5 text-on-surface">{fmtN(parseFloat(item.quantidade||1))}</td>
                                          <td className="px-2.5 py-2.5 text-on-surface-variant text-xs">{item.unidade}</td>
                                          <td className="px-2.5 py-2.5 text-primary font-semibold">{fmt(mat)}</td>
                                          <td className="px-2.5 py-2.5 text-secondary font-semibold">{fmt(mao)}</td>
                                          <td className="px-2.5 py-2.5 font-bold text-tertiary">
                                            {descontoItem(item) > 0 && <div className="text-[10px] font-normal text-on-surface-variant line-through" data-testid="item-bruto">{fmt(brutoItem(item))}</div>}
                                            {fmt(calcularTotalItem(item))}
                                            {descontoItem(item) > 0 && <div className="text-[10px] font-semibold text-error" title={item.desconto_item_motivo || ''} data-testid="item-desconto">−{rotuloDesconto(item)} ({fmt(descontoItem(item))})</div>}
                                          </td>
                                          <td className="px-2.5 py-2.5">
                                            {podeEditar && (
                                              <div className="flex gap-1">
                                                <button className={btnEditSmCls} onClick={() => abrirEditarItem(item)}>✏️</button>
                                                <button className={btnDangerSmCls} onClick={async () => { await remover('orcamento_itens', item.id); await atualizarTotais(detalhe.id); if (detalhe.obra_id) await sincronizarServicosObra(detalhe.id, detalhe.obra_id); carregar() }}>×</button>
                                              </div>
                                            )}
                                          </td>
                                        </tr>
                                      </Fragment>
                                    )
                                  })}
                                </tbody>
                                <tfoot>
                                  <tr className="bg-surface-container-low">
                                    <td colSpan={3} className="px-2.5 py-2.5 font-bold text-on-surface">Subtotal {amb.nome}</td>
                                    <td className="px-2.5 py-2.5 text-primary font-bold">{fmt(matAmb)}</td>
                                    <td className="px-2.5 py-2.5 text-secondary font-bold">{fmt(maoAmb)}</td>
                                    <td className="px-2.5 py-2.5 text-tertiary font-black">{fmt(totalAmb)}</td>
                                    <td></td>
                                  </tr>
                                </tfoot>
                              </table>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
                <div className="p-4 bg-surface-container-low rounded-lg mt-4">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div><div className="text-[10px] text-on-surface-variant">TOTAL MATERIAL</div><div className="text-lg font-bold text-primary">{fmt(totalMat)}</div></div>
                    <div><div className="text-[10px] text-on-surface-variant">TOTAL MÃO DE OBRA</div><div className="text-lg font-bold text-secondary">{fmt(totalMao)}</div></div>
                    <div><div className="text-[10px] text-on-surface-variant">DESCONTO (%)</div>
                      <div className="flex items-center gap-1.5">
                        <input type="number" step="0.1" placeholder="0" value={detalhe.desconto_percentual || ''} disabled={!podeEditar}
                          onChange={async e => { const v = parseFloat(e.target.value||'0'); await editar('orcamentos', detalhe.id, { desconto_percentual: v }); setDetalhe({ ...detalhe, desconto_percentual: v }) }}
                          onBlur={async e => { if (detalhe.obra_id) await sincronizarServicosObra(detalhe.id, detalhe.obra_id, parseFloat(e.target.value || '0') || 0) }}
                          className={inputCls + ' mt-1 text-base font-bold text-error w-20 disabled:opacity-50'} />
                        <span className="text-[11px] text-error font-semibold mt-1">- {fmt(desconto)}</span>
                      </div>
                    </div>
                    <div><div className="text-[10px] text-on-surface-variant">TOTAL FINAL</div><div className="text-xl font-black text-primary-container">{fmt(totalFinal)}</div></div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {abaDetalhe === 'banco' && (
          <div className={sectionCls}>
            <div className="flex justify-between items-center mb-4 flex-wrap gap-2">
              <div>
                <div className="text-sm font-bold text-on-surface">📦 Banco de Itens</div>
                <div className="text-[11px] text-on-surface-variant mt-0.5">Clique em um item para adicionar ao ambiente selecionado</div>
              </div>
              <button className={btnPrimaryCls} onClick={abrirNovoBanco}>+ Novo Item</button>
            </div>
            {!ambienteAtivo && <div className="px-3.5 py-2.5 bg-tertiary/5 rounded-lg text-body-sm text-tertiary mb-4">⚠️ Selecione um ambiente na aba "Itens por Ambiente" para poder adicionar itens do banco</div>}
            <input placeholder="🔍 Buscar item..." value={buscaBanco} onChange={e => setBuscaBanco(e.target.value)} className={inputCls + ' mb-4'} />
            {bancoBusca.length === 0 ? (
              <div className="text-center py-8 text-on-surface-variant">
                {bancoItens.length === 0 ? 'Banco vazio — adicione itens para reutilizar em futuros orçamentos' : 'Nenhum resultado'}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {bancoBusca.map(item => {
                  const valorUnit = calcularValorUnitario(parseFloat(item.preco_material||0), parseFloat(item.preco_mao_obra||0), parseFloat(item.lucro_percentual||0), parseFloat(item.imposto_percentual||0))
                  return (
                  <div key={item.id} className="flex justify-between items-center px-3.5 py-3 bg-surface-container-low rounded-lg border border-outline-variant">
                    <div>
                      <div className="font-semibold text-on-surface">{item.nome}</div>
                      <div className="text-[11px] text-on-surface-variant mt-0.5">
                        Mat: {fmt(item.preco_material)} · M.O: {fmt(item.preco_mao_obra)} · Lucro {fmtN(item.lucro_percentual||0)}% · Imp {fmtN(item.imposto_percentual||0)}%
                        {item.categoria && <span className="ml-2 text-primary">{item.categoria}</span>}
                      </div>
                      <div className="text-[11px] font-bold text-tertiary mt-0.5">Valor final: {fmt(valorUnit)} / {item.unidade}</div>
                    </div>
                    <div className="flex gap-1.5 items-center">
                      {podeEditar && ambienteAtivo && <button className={btnPrimaryCls} onClick={() => usarItemBanco(item)}>+ Usar</button>}
                      <button className={btnEditSmCls} onClick={() => abrirEditarBanco(item)}>✏️</button>
                      <button className={btnDangerSmCls} onClick={() => { if (confirm('Excluir do banco?')) remover('banco_itens', item.id).then(carregar) }}>×</button>
                    </div>
                  </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {abaDetalhe === 'config' && (
          <div className={sectionCls}>
            <div className="text-sm font-bold text-on-surface mb-5">⚙️ Configurações do Orçamento</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3.5">
              <div>
                <label className={labelCls}>Cliente</label>
                <input className={inputCls + ' disabled:opacity-50'} disabled={!podeEditar} value={detalhe.cliente_nome} onChange={e => setDetalhe({ ...detalhe, cliente_nome: e.target.value })} onBlur={() => editar('orcamentos', detalhe.id, { cliente_nome: detalhe.cliente_nome })} />
              </div>
              <div>
                <label className={labelCls}>Validade (dias)</label>
                <input className={inputCls + ' disabled:opacity-50'} disabled={!podeEditar} type="number" value={detalhe.validade_dias || 30} onChange={e => setDetalhe({ ...detalhe, validade_dias: e.target.value })} onBlur={() => editar('orcamentos', detalhe.id, { validade_dias: detalhe.validade_dias })} />
              </div>
            </div>
            <div className="mb-3.5">
              <label className={labelCls}>Endereço</label>
              <input className={inputCls + ' disabled:opacity-50'} disabled={!podeEditar} value={detalhe.endereco || ''} onChange={e => setDetalhe({ ...detalhe, endereco: e.target.value })} onBlur={() => editar('orcamentos', detalhe.id, { endereco: detalhe.endereco })} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3.5">
              {detalhe.adicional_obra_id ? (
              <div>
                <label className={labelCls}>Título do adicional — obra {obras.find(o => o.id === detalhe.adicional_obra_id)?.nome || ''}</label>
                <input className={inputCls + ' disabled:opacity-50'} disabled={!podeEditar} value={detalhe.titulo_adicional || ''} onChange={e => setDetalhe({ ...detalhe, titulo_adicional: e.target.value })} onBlur={() => editar('orcamentos', detalhe.id, { titulo_adicional: detalhe.titulo_adicional || null })} />
                <div className="text-[11px] text-on-surface-variant mt-1">Para desvincular, use a aba Adicionais da obra.</div>
              </div>
              ) : (
              <div>
                <label className={labelCls}>Obra Vinculada</label>
                <select className={inputCls + ' disabled:opacity-50'} disabled={!podeEditar} value={detalhe.obra_id || ''} onChange={e => vincularObra(e.target.value)}>
                  <option value="">Nenhuma / prospecção</option>
                  {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
                </select>
                {detalhe.obra_id && <div className="text-[11px] text-primary mt-1">✓ Etapas de cronograma criadas em Obras</div>}
              </div>
              )}
              <div>
                <label className={labelCls}>Lead do CRM Vinculado</label>
                <select className={inputCls + ' disabled:opacity-50'} disabled={!podeEditar} value={detalhe.crm_lead_id || ''}
                  onChange={async e => { const v = e.target.value || null; await editar('orcamentos', detalhe.id, { crm_lead_id: v }); setDetalhe({ ...detalhe, crm_lead_id: v }); if (v) { const aviso = await atualizarPipelineDaProposta(detalhe.id, detalhe.status); if (aviso) setAvisoAuto(aviso) } }}>
                  <option value="">Nenhum / prospecção direta</option>
                  {crmLeads.map(l => <option key={l.id} value={l.id}>{l.codigo} — {l.nome}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Retenção de Garantia (%)</label>
                <input className={inputCls + ' disabled:opacity-50'} disabled={!podeEditar} type="number" step="0.1" placeholder="0" value={detalhe.retencao_percentual != null ? detalhe.retencao_percentual * 100 : ''}
                  onChange={e => setDetalhe({ ...detalhe, retencao_percentual: parseFloat(e.target.value || '0') / 100 })}
                  onBlur={() => editar('orcamentos', detalhe.id, { retencao_percentual: detalhe.retencao_percentual || 0 })} />
              </div>
            </div>
            <div className="mb-3.5">
              <label className={labelCls}>Forma de Pagamento</label>
              <textarea className={inputCls + ' min-h-[70px] resize-y disabled:opacity-50'} disabled={!podeEditar} placeholder="Ex: 40% na assinatura do contrato, 30% no meio da obra, 30% na entrega." value={detalhe.condicao_pagamento || ''} onChange={e => setDetalhe({ ...detalhe, condicao_pagamento: e.target.value })} onBlur={() => editar('orcamentos', detalhe.id, { condicao_pagamento: detalhe.condicao_pagamento })} />
            </div>
            <label className="flex items-start gap-2 mb-3.5 cursor-pointer select-none">
              <input type="checkbox" className="w-4 h-4 accent-primary cursor-pointer mt-0.5" disabled={!podeEditar} checked={detalhe.mostrar_desc_itens !== false} data-testid="chk-mostrar-desc"
                onChange={async e => { const v = e.target.checked; const ok = await editar('orcamentos', detalhe.id, { mostrar_desc_itens: v }); if (ok) setDetalhe({ ...detalhe, mostrar_desc_itens: v }) }} />
              <span className="text-sm text-on-surface">Mostrar o desconto de cada item na proposta<span className="block text-[11px] text-on-surface-variant">Marcado: a proposta exibe o preço de tabela e o desconto especial de cada item. Desmarcado: exibe só o valor final do item, já com o desconto.</span></span>
            </label>
            <div className="mb-5">
              <label className={labelCls}>Observações (aparece na proposta)</label>
              <textarea className={inputCls + ' min-h-[80px] resize-y disabled:opacity-50'} disabled={!podeEditar} value={detalhe.observacao || ''} onChange={e => setDetalhe({ ...detalhe, observacao: e.target.value })} onBlur={() => editar('orcamentos', detalhe.id, { observacao: detalhe.observacao })} placeholder="Ex: Serviço com garantia de 1 ano. Materiais de primeira linha." />
            </div>
            <button className="w-full bg-primary-container text-on-primary-container rounded-lg py-3 text-sm font-bold hover:opacity-90 transition-all cursor-pointer" onClick={gerarPDF}>🖨️ Gerar Proposta em PDF</button>
            <button className="w-full bg-secondary text-on-secondary rounded-lg py-3 text-sm font-bold hover:opacity-90 transition-all cursor-pointer mt-2" onClick={abrirRegimeProposta}>📄 Gerar Proposta Completa</button>
          </div>
        )}

        {janela === 'revisao' && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[1000] p-4" onClick={e => e.target === e.currentTarget && setJanela(null)}>
            <div className="bg-surface-container border border-outline-variant rounded-2xl p-7 w-full max-w-[520px]" data-testid="modal-revisao">
              <div className="text-base font-bold text-on-surface mb-1">📑 Nova revisão — {rotuloRev((Number(detalhe.revisao) || 0) + 1)}</div>
              <div className="text-body-sm text-on-surface-variant mb-4">A proposta como está agora fica guardada como <strong>{rotuloRev(detalhe.revisao)}</strong> (somente leitura, com PDF). Você continua editando a <strong>{rotuloRev((Number(detalhe.revisao) || 0) + 1)}</strong>, que volta para "Rascunho" até ser reenviada.</div>
              {detalhe.obra_id && <div className="bg-tertiary/10 border border-tertiary/30 rounded-lg px-3.5 py-2.5 text-tertiary text-[12px] mb-4">Esta proposta já virou obra. A nova revisão <strong>não altera</strong> a obra existente.</div>}
              <label className={labelCls}>O que vai mudar? *</label>
              <textarea className={inputCls + ' min-h-[90px] resize-y'} placeholder="Ex.: Cliente pediu troca do porcelanato da sala e retirada do item de pintura externa" value={motivoRevisao} onChange={e => setMotivoRevisao(e.target.value)} data-testid="motivo-revisao" autoFocus />
              <div className="flex gap-2 justify-end mt-5">
                <button className={btnSecondaryCls} onClick={() => setJanela(null)}>Cancelar</button>
                <button className={btnPrimaryCls} onClick={criarRevisao} disabled={criandoRev} data-testid="confirmar-revisao">{criandoRev ? 'Criando...' : 'Criar revisão'}</button>
              </div>
            </div>
          </div>
        )}

        {janela === 'comparar' && (() => {
          const vigente = detalhe.revisao_de ? orcamentos.find(o => o.id === detalhe.revisao_de) : detalhe
          const todas = vigente ? [...revisoesAnteriores(vigente.id), vigente] : []
          const rDe = todas.find(r => r.id === cmp.de), rPara = todas.find(r => r.id === cmp.para)
          const dif = rDe && rPara ? compararRevisoes(itens.filter(i => i.orcamento_id === rDe.id), ambientes.filter(a => a.orcamento_id === rDe.id), itens.filter(i => i.orcamento_id === rPara.id), ambientes.filter(a => a.orcamento_id === rPara.id)) : null
          const tDe = rDe ? totalFinalDe(rDe) : 0, tPara = rPara ? totalFinalDe(rPara) : 0
          const nome = (i: any) => (i.servico || '') + (i.descricao ? ' — ' + i.descricao : '')
          return (
            <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[1000] p-4" onClick={e => e.target === e.currentTarget && setJanela(null)}>
              <div className="bg-surface-container border border-outline-variant rounded-2xl p-7 w-full max-w-[760px] max-h-[92vh] overflow-y-auto" data-testid="modal-comparar">
                <div className="text-base font-bold text-on-surface mb-4">⇄ Comparar revisões</div>
                <div className="grid grid-cols-2 gap-3 mb-4">
                  <div><label className={labelCls}>De</label>
                    <select className={inputCls} value={cmp.de} onChange={e => setCmp({ ...cmp, de: e.target.value })}>{todas.map(r => <option key={r.id} value={r.id}>{rotuloRev(r.revisao)}{r.id === vigente?.id ? ' (vigente)' : ''}</option>)}</select></div>
                  <div><label className={labelCls}>Para</label>
                    <select className={inputCls} value={cmp.para} onChange={e => setCmp({ ...cmp, para: e.target.value })}>{todas.map(r => <option key={r.id} value={r.id}>{rotuloRev(r.revisao)}{r.id === vigente?.id ? ' (vigente)' : ''}</option>)}</select></div>
                </div>
                {dif && rDe && rPara && (
                  <>
                    <div className="grid grid-cols-3 gap-3 mb-4">
                      <div className="bg-surface-container-high rounded-lg p-3"><div className="text-[10px] text-on-surface-variant uppercase">{rotuloRev(rDe.revisao)}</div><div className="font-bold text-on-surface">{fmt(tDe)}</div></div>
                      <div className="bg-surface-container-high rounded-lg p-3"><div className="text-[10px] text-on-surface-variant uppercase">{rotuloRev(rPara.revisao)}</div><div className="font-bold text-on-surface">{fmt(tPara)}</div></div>
                      <div className="bg-surface-container-high rounded-lg p-3"><div className="text-[10px] text-on-surface-variant uppercase">Diferença</div><div className={`font-bold ${tPara - tDe > 0.005 ? 'text-error' : tPara - tDe < -0.005 ? 'text-primary-container' : 'text-on-surface'}`} data-testid="cmp-diferenca">{(tPara - tDe > 0 ? '+' : '') + fmt(tPara - tDe)}</div></div>
                    </div>
                    {dif.adicionados.length + dif.removidos.length + dif.alterados.length === 0 && <div className="text-center py-6 text-on-surface-variant text-sm">Nenhuma diferença nos itens entre essas revisões.</div>}
                    {dif.adicionados.length > 0 && (
                      <div className="mb-4" data-testid="cmp-adicionados"><div className="text-sm font-bold text-primary-container mb-2">➕ Itens adicionados ({dif.adicionados.length})</div>
                        {dif.adicionados.map(d => <div key={d.chave} className="flex justify-between text-sm py-1.5 border-b border-outline-variant/40"><span className="text-on-surface">{nome(d.para)} <span className="text-[11px] text-on-surface-variant">· {d.ambiente}</span></span><span className="font-semibold text-primary-container">+{fmt(parseFloat(d.para.total_item || 0))}</span></div>)}</div>
                    )}
                    {dif.removidos.length > 0 && (
                      <div className="mb-4" data-testid="cmp-removidos"><div className="text-sm font-bold text-error mb-2">➖ Itens removidos ({dif.removidos.length})</div>
                        {dif.removidos.map(d => <div key={d.chave} className="flex justify-between text-sm py-1.5 border-b border-outline-variant/40"><span className="text-on-surface">{nome(d.de)} <span className="text-[11px] text-on-surface-variant">· {d.ambiente}</span></span><span className="font-semibold text-error">-{fmt(parseFloat(d.de.total_item || 0))}</span></div>)}</div>
                    )}
                    {dif.alterados.length > 0 && (
                      <div className="mb-2" data-testid="cmp-alterados"><div className="text-sm font-bold text-tertiary mb-2">✏️ Itens alterados ({dif.alterados.length})</div>
                        {dif.alterados.map(d => (
                          <div key={d.chave} className="py-2 border-b border-outline-variant/40">
                            <div className="text-sm text-on-surface">{nome(d.para)} <span className="text-[11px] text-on-surface-variant">· {d.ambiente}</span></div>
                            <div className="text-[12px] text-on-surface-variant mt-0.5">{d.mudancas!.map(m => m.campo + ': ' + (m.campo.includes('Total') || m.campo.includes('unit') ? fmt(parseFloat(m.de || 0)) + ' → ' + fmt(parseFloat(m.para || 0)) : (m.de ?? '—') + ' → ' + (m.para ?? '—'))).join(' · ')}</div>
                          </div>
                        ))}</div>
                    )}
                  </>
                )}
                <div className="flex justify-end mt-5"><button className={btnSecondaryCls} onClick={() => setJanela(null)}>Fechar</button></div>
              </div>
            </div>
          )
        })()}

        {janela === 'item' && (() => {
          const sugestoesFiltradas = fItem.servico.trim().length > 0 && !fItem.banco_item_id
            ? bancoItens.filter(b => b.nome.toLowerCase().includes(fItem.servico.toLowerCase())).slice(0, 6)
            : []
          async function selecionarSugestao(item: any) {
            setFItem({ ...fItem, servico: item.nome, categoria: item.categoria || '', banco_item_id: item.id, unidade: item.unidade, preco_material: String(item.preco_material||0), preco_mao_obra: String(item.preco_mao_obra||0), lucro_percentual: String(item.lucro_percentual||0), imposto_percentual: String(item.imposto_percentual||0), tempo_execucao: item.tempo_execucao != null ? String(item.tempo_execucao) : '', tempo_execucao_unidade: item.tempo_execucao_unidade || 'dias' })
            setMostrarSugestoes(false)
            const comp = await buscar('banco_itens_composicao', '?banco_item_id=eq.' + item.id + '&order=created_at')
            setComposicao(comp)
            setUsarComposicao(comp.length > 0)
          }
          return (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[1000] p-4" onClick={e => e.target === e.currentTarget && setJanela(null)}>
            <div className="bg-surface-container border border-outline-variant rounded-2xl p-7 w-full max-w-[580px] max-h-[92vh] overflow-y-auto">
              <div className="text-base font-bold text-on-surface mb-1.5">{editItem ? '✏️ Editar Item' : '➕ Novo Item'}</div>
              <div className="text-body-sm text-primary mb-5">Ambiente: {ambienteAtivo?.nome}</div>
              <div className="mb-3.5 relative">
                <label className={labelCls}>Serviço *</label>
                <input
                  className={inputCls}
                  placeholder="Digite para buscar no banco de itens ou criar um novo..."
                  value={fItem.servico}
                  onChange={e => { setFItem({ ...fItem, servico: e.target.value, banco_item_id: '' }); setMostrarSugestoes(true) }}
                  onFocus={() => setMostrarSugestoes(true)}
                  onBlur={() => setTimeout(() => setMostrarSugestoes(false), 150)}
                />
                {mostrarSugestoes && sugestoesFiltradas.length > 0 && (
                  <div className="absolute z-10 w-full mt-1 bg-surface-container-high border border-outline-variant rounded-lg shadow-lg max-h-52 overflow-y-auto">
                    {sugestoesFiltradas.map(s => (
                      <div key={s.id} className="px-3.5 py-2.5 hover:bg-primary/10 cursor-pointer border-b border-outline-variant last:border-0" onMouseDown={() => selecionarSugestao(s)}>
                        <div className="font-semibold text-sm text-on-surface">{s.nome}</div>
                        <div className="text-[11px] text-on-surface-variant">{s.categoria || 'sem categoria'} · {fmt(calcularValorUnitario(parseFloat(s.preco_material||0), parseFloat(s.preco_mao_obra||0), parseFloat(s.lucro_percentual||0), parseFloat(s.imposto_percentual||0)))} / {s.unidade}</div>
                      </div>
                    ))}
                  </div>
                )}
                {fItem.banco_item_id && <div className="text-[11px] text-primary mt-1">✓ Vinculado ao banco de itens</div>}
              </div>
              <div className="mb-3.5">
                <label className={labelCls}>Categoria {fItem.banco_item_id ? '(via banco de itens)' : ''}</label>
                <select className={inputCls} value={fItem.categoria} disabled={!!fItem.banco_item_id} onChange={e => setFItem({ ...fItem, categoria: e.target.value })}>
                  <option value="">Selecione</option>
                  {CATEGORIAS.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="mb-3.5">
                <label className={labelCls}>Descrição</label>
                <input className={inputCls} placeholder="Ex: Tinta acrílica 2 demãos" value={fItem.descricao} onChange={e => setFItem({ ...fItem, descricao: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-3 mb-3.5">
                <div>
                  <label className={labelCls}>Quantidade</label>
                  <input className={inputCls} type="number" placeholder="1" value={fItem.quantidade} onChange={e => setFItem({ ...fItem, quantidade: e.target.value })} />
                </div>
                <div>
                  <label className={labelCls}>Unidade</label>
                  <select className={inputCls} value={fItem.unidade} onChange={e => setFItem({ ...fItem, unidade: e.target.value })}>
                    {UNIDADES.map(u => <option key={u} value={u}>{u}</option>)}
                  </select>
                </div>
              </div>
              <div className="mb-3.5">
                <label className={labelCls}>Tempo de execução <span className="normal-case font-normal">(horas ou dias POR {fItem.unidade || 'unidade'} — ou os dias do serviço completo)</span></label>
                <div className="grid grid-cols-2 gap-3">
                  <input className={inputCls} type="number" placeholder="0" value={fItem.tempo_execucao} onChange={e => setFItem({ ...fItem, tempo_execucao: e.target.value })} />
                  <select className={inputCls} value={fItem.tempo_execucao_unidade} onChange={e => setFItem({ ...fItem, tempo_execucao_unidade: e.target.value })}>
                    <option value="horas">horas por {fItem.unidade || 'unidade'}</option>
                    <option value="dias_un">dias por {fItem.unidade || 'unidade'}</option>
                    <option value="dias">dias (serviço completo)</option>
                  </select>
                </div>
                {tipoDoItem({ servico: fItem.servico }) !== 'normal' ? (
                  <div className="text-[11px] text-on-surface-variant mt-1.5" data-testid="tempo-apoio-item">Item de apoio (gerenciamento, ART/RRT, caçamba...): acompanha a obra e não entra no prazo de execução.</div>
                ) : parseFloat(fItem.tempo_execucao) > 0 && (() => {
                  const v = parseFloat(fItem.tempo_execucao), qtd = parseFloat(fItem.quantidade) > 0 ? parseFloat(fItem.quantidade) : 1
                  const un = fItem.tempo_execucao_unidade
                  const horas = un === 'horas' ? v * qtd : un === 'dias_un' ? v * 8 * qtd : v * 8
                  const formula = un === 'dias' ? `serviço completo: ${v} dia${v === 1 ? '' : 's'} (não multiplica pela quantidade)` : `${qtd} ${fItem.unidade} × ${v} ${un === 'horas' ? 'h' : 'dia(s)'}`
                  return <div className="text-[11px] text-primary mt-1.5" data-testid="tempo-total-item">Tempo deste item: {formula} = {horas.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h de trabalho ({(horas / 8).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dia{horas / 8 === 1 ? '' : 's'})</div>
                })()}
              </div>

              <div className="flex items-center justify-between mb-2 mt-4">
                <label className={labelCls + ' mb-0'}>Custo de Material</label>
                <div className="flex gap-1 bg-surface-container-low rounded-lg p-1">
                  <button type="button" className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${!usarComposicao ? 'bg-primary text-on-primary' : 'text-on-surface-variant'}`} onClick={() => setUsarComposicao(false)}>Valor direto</button>
                  <button type="button" className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${usarComposicao ? 'bg-primary text-on-primary' : 'text-on-surface-variant'}`} onClick={() => setUsarComposicao(true)}>Composição</button>
                </div>
              </div>

              {!usarComposicao ? (
                <div className="mb-3.5">
                  <input className={inputCls + ' text-primary'} type="number" placeholder="0,00" value={fItem.preco_material} onChange={e => setFItem({ ...fItem, preco_material: e.target.value })} />
                </div>
              ) : (
                <div className="bg-surface-container-low rounded-lg p-3.5 mb-3.5">
                  <div className="text-[11px] text-on-surface-variant mb-2">Ex: 1m² de forro drywall — tabica 1m, perfil U de 3m, tirante de 30cm...</div>
                  {composicao.length > 0 && (
                    <div className="flex flex-col gap-1.5 mb-3">
                      {composicao.map((c, idx) => (
                        <div key={c.id || idx} className="flex justify-between items-center bg-surface-container px-3 py-2 rounded-md text-xs">
                          <span className="text-on-surface">{c.material_nome} — {fmtN(parseFloat(c.quantidade||0))} {c.unidade} × {fmt(parseFloat(c.preco_unitario||0))}</span>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-primary">{fmt(parseFloat(c.quantidade||0) * parseFloat(c.preco_unitario||0))}</span>
                            <button className={btnDangerSmCls} onClick={() => removerComposicao(idx)}>×</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-[1fr_70px_70px_90px_auto] gap-1.5 items-end">
                    <div>
                      <label className={labelCls}>Material</label>
                      <input className={inputCls} placeholder="Ex: Tabica 1m" value={fComp.material_nome} onChange={e => setFComp({ ...fComp, material_nome: e.target.value })} />
                    </div>
                    <div>
                      <label className={labelCls}>Qtd</label>
                      <input className={inputCls} type="number" value={fComp.quantidade} onChange={e => setFComp({ ...fComp, quantidade: e.target.value })} />
                    </div>
                    <div>
                      <label className={labelCls}>Un</label>
                      <input className={inputCls} placeholder="un" value={fComp.unidade} onChange={e => setFComp({ ...fComp, unidade: e.target.value })} />
                    </div>
                    <div>
                      <label className={labelCls}>Preço unit.</label>
                      <input className={inputCls} type="number" placeholder="0,00" value={fComp.preco_unitario} onChange={e => setFComp({ ...fComp, preco_unitario: e.target.value })} onKeyDown={e => e.key === 'Enter' && adicionarComposicao()} />
                    </div>
                    <button className={btnSecondaryCls} onClick={adicionarComposicao}>+</button>
                  </div>
                  <div className="text-right text-sm font-bold text-primary mt-3">Total material: {fmt(somaComposicao())}</div>
                </div>
              )}

              <div className="mb-3.5">
                <label className={labelCls}>Custo de Mão de Obra (R$ / unidade)</label>
                <input className={inputCls + ' text-secondary'} type="number" placeholder="0,00" value={fItem.preco_mao_obra} onChange={e => setFItem({ ...fItem, preco_mao_obra: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-3 mb-3.5">
                <div>
                  <label className={labelCls}>Lucro (%)</label>
                  <input className={inputCls} type="number" placeholder="20" value={fItem.lucro_percentual} onChange={e => setFItem({ ...fItem, lucro_percentual: e.target.value })} />
                </div>
                <div>
                  <label className={labelCls}>Imposto (%)</label>
                  <input className={inputCls} type="number" placeholder="0" value={fItem.imposto_percentual} onChange={e => setFItem({ ...fItem, imposto_percentual: e.target.value })} />
                </div>
              </div>
              <div className="bg-surface-container-low border border-outline-variant rounded-lg p-3.5 mb-4" data-testid="bloco-desconto-item">
                <div className="text-[11px] font-bold text-tertiary uppercase tracking-wide mb-1">🏷️ Desconto neste item</div>
                <div className="text-[11px] text-on-surface-variant mb-2.5">Vale só para este item neste orçamento. O preço do item na matriz de preços (Banco de Itens) <strong>não é alterado</strong>.</div>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className={labelCls}>Tipo</label>
                    <select className={inputCls} value={descTipo} onChange={e => setDescTipo(e.target.value as 'percentual' | 'valor')} data-testid="desc-item-tipo">
                      <option value="percentual">Em %</option>
                      <option value="valor">Em R$</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>{descTipo === 'percentual' ? 'Desconto (%)' : 'Desconto (R$)'}</label>
                    <input className={inputCls} type="number" step="0.01" min="0" placeholder="0" value={descValor} onChange={e => setDescValor(e.target.value)} data-testid="desc-item-valor" />
                  </div>
                  <div>
                    <label className={labelCls}>Motivo (interno)</label>
                    <input className={inputCls} placeholder="Ex: condição especial" value={descMotivo} onChange={e => setDescMotivo(e.target.value)} data-testid="desc-item-motivo" />
                  </div>
                </div>
              </div>
              {(() => {
                const matPreview = usarComposicao ? somaComposicao() : parseFloat(fItem.preco_material || '0')
                const prevItem = { preco_material: matPreview, preco_mao_obra: parseFloat(fItem.preco_mao_obra || '0'), quantidade: parseFloat(fItem.quantidade || '1'), lucro_percentual: parseFloat(fItem.lucro_percentual || '0'), imposto_percentual: parseFloat(fItem.imposto_percentual || '0'), desconto_item_tipo: descTipo, desconto_item_valor: parseFloat(descValor || '0') || 0 }
                const dPrev = descontoItem(prevItem), bPrev = brutoItem(prevItem), lPrev = liquidoItem(prevItem), cPrev = custoItem(prevItem)
                return (fItem.quantidade && (matPreview || fItem.preco_mao_obra)) ? (
                  <div className="bg-surface-container-low rounded-lg p-3.5 mb-4">
                    <div className="text-[11px] text-on-surface-variant mb-2">PREVIEW DO TOTAL</div>
                    <div className="flex gap-5 flex-wrap">
                      <div><div className="text-[10px] text-on-surface-variant">MATERIAL</div><div className="font-bold text-primary">{fmt(matPreview * parseFloat(fItem.quantidade||'1'))}</div></div>
                      <div><div className="text-[10px] text-on-surface-variant">MÃO DE OBRA</div><div className="font-bold text-secondary">{fmt(parseFloat(fItem.preco_mao_obra||'0') * parseFloat(fItem.quantidade||'1'))}</div></div>
                      <div><div className="text-[10px] text-on-surface-variant">VALOR UNITÁRIO</div><div className="font-bold text-on-surface">{fmt(calcularValorUnitario(matPreview, parseFloat(fItem.preco_mao_obra||'0'), parseFloat(fItem.lucro_percentual||'0'), parseFloat(fItem.imposto_percentual||'0')))}</div></div>
                      {dPrev > 0 && <div><div className="text-[10px] text-on-surface-variant">PREÇO DE TABELA</div><div className="font-bold text-on-surface-variant line-through">{fmt(bPrev)}</div></div>}
                      {dPrev > 0 && <div><div className="text-[10px] text-on-surface-variant">DESCONTO</div><div className="font-bold text-error" data-testid="prev-desconto">−{fmt(dPrev)}</div></div>}
                      <div><div className="text-[10px] text-on-surface-variant">TOTAL</div><div className="font-black text-tertiary text-base" data-testid="prev-total">{dPrev > 0 ? fmt(lPrev) : fmt(calcularValorUnitario(matPreview, parseFloat(fItem.preco_mao_obra||'0'), parseFloat(fItem.lucro_percentual||'0'), parseFloat(fItem.imposto_percentual||'0')) * parseFloat(fItem.quantidade||'1'))}</div></div>
                    </div>
                    {dPrev > 0 && lPrev < cPrev - 0.005 && <div className="text-[12px] text-error font-semibold mt-2.5" data-testid="aviso-abaixo-custo">⚠️ Com este desconto o item fica abaixo do custo (material + mão de obra = {fmt(cPrev)}).</div>}
                    {dPrev > 0 && lPrev >= cPrev - 0.005 && <div className="text-[11px] text-on-surface-variant mt-2.5">Sobra sobre o custo direto (material + mão de obra {fmt(cPrev)}): <strong className="text-on-surface">{fmt(lPrev - cPrev)}</strong> para lucro e imposto.</div>}
                  </div>
                ) : null
              })()}
              <div className="flex gap-2 justify-end">
                <button className={btnSecondaryCls} onClick={() => { setJanela(null); setEditItem(null); setComposicao([]); setUsarComposicao(false) }}>Cancelar</button>
                <button className={btnPrimaryCls} onClick={salvarItem}>{editItem ? 'Salvar' : 'Adicionar Item'}</button>
              </div>
            </div>
          </div>
          )
        })()}

        {janela === 'duplicarAmbiente' && dupAmb && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[1000] p-4" onClick={e => e.target === e.currentTarget && !dupAmb.salvando && (setDupAmb(null), setJanela(null))}>
            <div className="bg-surface-container border border-outline-variant rounded-2xl p-7 w-full max-w-[440px]" data-testid="modal-duplicar-ambiente">
              <div className="text-base font-bold text-on-surface mb-1">📑 Duplicar ambiente</div>
              <div className="text-body-sm text-on-surface-variant mb-5">Copia todos os itens de <strong>{dupAmb.origem.nome}</strong> ({itens.filter(i => i.ambiente_id === dupAmb.origem.id).length} item(ns)) com os mesmos preços, descontos e quantidades. Depois é só ajustar as metragens.</div>
              <div className="mb-5">
                <label className={labelCls}>Nome do novo ambiente</label>
                <input className={inputCls} autoFocus value={dupAmb.nome} onChange={e => setDupAmb({ ...dupAmb, nome: e.target.value })} onFocus={e => e.target.select()} onKeyDown={e => e.key === 'Enter' && duplicarAmbiente()} data-testid="dup-nome" />
              </div>
              <div className="flex gap-2 justify-end">
                <button className={btnSecondaryCls} disabled={dupAmb.salvando} onClick={() => { setDupAmb(null); setJanela(null) }}>Cancelar</button>
                <button className={btnPrimaryCls + ' disabled:opacity-50'} disabled={dupAmb.salvando} onClick={duplicarAmbiente} data-testid="dup-confirmar">{dupAmb.salvando ? 'Copiando...' : 'Duplicar ambiente'}</button>
              </div>
            </div>
          </div>
        )}

        {janela === 'ambiente' && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[1000] p-4" onClick={e => e.target === e.currentTarget && setJanela(null)}>
            <div className="bg-surface-container border border-outline-variant rounded-2xl p-7 w-full max-w-[400px]">
              <div className="text-base font-bold text-on-surface mb-5">🏠 Novo Ambiente</div>
              <div className="mb-5">
                <label className={labelCls}>Nome do Ambiente</label>
                <input className={inputCls} placeholder="Ex: Sala de Estar, Cozinha..." value={fAmb} onChange={e => setFAmb(e.target.value)} onKeyDown={e => e.key === 'Enter' && salvarAmbiente()} />
              </div>
              <div className="flex gap-2 justify-end">
                <button className={btnSecondaryCls} onClick={() => setJanela(null)}>Cancelar</button>
                <button className={btnPrimaryCls} onClick={salvarAmbiente}>Criar Ambiente</button>
              </div>
            </div>
          </div>
        )}

        {janela === 'regimeProposta' && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[1000] p-4" onClick={e => e.target === e.currentTarget && setJanela(null)}>
            <div className="bg-surface-container border border-outline-variant rounded-2xl p-7 w-full max-w-[480px]">
              <div className="text-base font-bold text-on-surface mb-1.5">📄 Gerar Proposta Completa</div>
              <div className="text-body-sm text-on-surface-variant mb-5">Cada obra roda em um ritmo diferente — escolha o regime de execução para calcular o prazo em dias corridos que vai na proposta.</div>
              <div className="mb-5">
                <label className={labelCls}>Regime de Execução</label>
                <select className={inputCls} value={regimeProposta} onChange={e => setRegimeProposta(e.target.value)}>
                  <option value="seg_sex">Segunda a Sexta</option>
                  <option value="seg_sab">Segunda a Sábado</option>
                  <option value="todos_dias">Todos os dias (dias corridos)</option>
                </select>
              </div>
              {seletorRitmo()}
              {resumoPrazo(regimeProposta)}
              <div className="mb-5">
                <label className={labelCls}>Observações (opcional)</label>
                <textarea className={inputCls} rows={3} placeholder="Algo específico desta proposta que o cliente precisa saber..." value={observacaoProposta} onChange={e => setObservacaoProposta(e.target.value)} />
              </div>
              <div className="flex gap-2 justify-end">
                <button className={btnSecondaryCls} onClick={() => setJanela(null)}>Cancelar</button>
                <button className={btnPrimaryCls} onClick={() => { setJanela(null); gerarPropostaCompleta() }}>Gerar Proposta</button>
              </div>
            </div>
          </div>
        )}

        {janela === 'transformarObra' && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[1000] p-4" onClick={e => e.target === e.currentTarget && setJanela(null)}>
            <div className="bg-surface-container border border-outline-variant rounded-2xl p-7 w-full max-w-[480px]">
              <div className="text-base font-bold text-on-surface mb-1.5">🏗️ Transformar em Obra</div>
              <div className="text-body-sm text-on-surface-variant mb-5">O cronograma será gerado automaticamente a partir do tempo de execução de cada item, com equipes e ambientes trabalhando em paralelo.</div>
              <div className="mb-3.5">
                <label className={labelCls}>Data de Início *</label>
                <input className={inputCls} type="date" value={fTransformar.data_inicio} onChange={e => setFTransformar({ ...fTransformar, data_inicio: e.target.value })} />
              </div>
              <div className="mb-3.5">
                <label className={labelCls}>Dias de Trabalho</label>
                <select className={inputCls} value={fTransformar.dias_trabalho} onChange={e => setFTransformar({ ...fTransformar, dias_trabalho: e.target.value })}>
                  <option value="seg_sex">Segunda a Sexta</option>
                  <option value="seg_sab">Segunda a Sábado</option>
                  <option value="todos_dias">Todos os dias (inclusive domingo)</option>
                </select>
              </div>
              {seletorRitmo()}
              {resumoPrazo(fTransformar.dias_trabalho)}
              <div className="mb-5">
                <label className={labelCls}>Período</label>
                <select className={inputCls} value={fTransformar.periodo_trabalho} onChange={e => setFTransformar({ ...fTransformar, periodo_trabalho: e.target.value })}>
                  <option value="comercial">Comercial</option>
                  <option value="noturno">Noturno</option>
                </select>
              </div>
              <div className="flex gap-2 justify-end">
                <button className={btnSecondaryCls} onClick={() => setJanela(null)}>Cancelar</button>
                <button className={btnPrimaryCls} onClick={transformarEmObra}>Gerar Obra e Cronograma</button>
              </div>
            </div>
          </div>
        )}

        {modalBancoJsx}
      {avisoAuto && <AvisoAutomatico texto={avisoAuto} onFechar={() => setAvisoAuto('')} />}
      </Layout>
    )
  }

  // ── BANCO DE ITENS (tela global) ───────────────────────────
  if (telaBanco) {
    const bancoBuscaGlobal = bancoItens.filter(b =>
      (b.tipo_banco || 'obras') === abaBanco &&
      (!buscaBanco || b.nome.toLowerCase().includes(buscaBanco.toLowerCase()) || (b.categoria || '').toLowerCase().includes(buscaBanco.toLowerCase()))
    )
    return (
      <Layout userEmail={userEmail} onLogout={sair}>
        <div className="flex items-start justify-between gap-4 flex-wrap mb-lg">
          <div>
            <button onClick={() => setTelaBanco(false)} className={btnSecondaryCls + ' mb-3'}>← Voltar</button>
            <h1 className="text-headline-md font-headline text-on-surface">📦 Banco de Itens</h1>
            <p className="text-body-sm text-on-surface-variant">Lista de serviços reutilizados em todos os orçamentos — adicione, edite ou exclua quando necessário.</p>
          </div>
          <button className={btnPrimaryCls} onClick={abrirNovoBanco}>+ Novo Item</button>
        </div>

        <div className="flex gap-2 mb-lg">
          <button className={abaBanco === 'obras' ? tabActiveCls : tabInactiveCls} onClick={() => setAbaBanco('obras')}>🏗️ Obras</button>
          <button className={abaBanco === 'house_flipping' ? tabActiveCls : tabInactiveCls} onClick={() => setAbaBanco('house_flipping')}>🏠 House Flipping</button>
        </div>

        <input placeholder="🔍 Buscar por nome ou categoria..." value={buscaBanco} onChange={e => setBuscaBanco(e.target.value)} className={inputCls + ' mb-lg max-w-[28rem]'} />

        {bancoBuscaGlobal.length === 0 ? (
          <div className={sectionCls + ' text-center py-16'}>
            <div className="text-5xl mb-4">📦</div>
            <div className="text-base font-bold text-on-surface mb-2">{bancoItens.length === 0 ? 'Banco de itens vazio' : 'Nenhum resultado'}</div>
            <div className="text-body-sm text-on-surface-variant">{bancoItens.length === 0 ? 'Adicione itens para reutilizar em futuros orçamentos e levantamentos' : 'Tente outro termo de busca'}</div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {bancoBuscaGlobal.map(item => {
              const valorUnit = calcularValorUnitario(parseFloat(item.preco_material||0), parseFloat(item.preco_mao_obra||0), parseFloat(item.lucro_percentual||0), parseFloat(item.imposto_percentual||0))
              return (
                <div key={item.id} className="flex justify-between items-center px-3.5 py-3 bg-surface-container border border-outline-variant rounded-lg">
                  <div>
                    <div className="font-semibold text-on-surface">{item.nome}</div>
                    <div className="text-[11px] text-on-surface-variant mt-0.5">
                      Mat: {fmt(item.preco_material)} · M.O: {fmt(item.preco_mao_obra)} · Lucro {fmtN(item.lucro_percentual||0)}% · Imp {fmtN(item.imposto_percentual||0)}%
                      {item.categoria && <span className="ml-2 text-primary">{item.categoria}</span>}
                    </div>
                    <div className="text-[11px] font-bold text-tertiary mt-0.5">Valor final: {fmt(valorUnit)} / {item.unidade}</div>
                  </div>
                  <div className="flex gap-1.5 items-center">
                    <button className={btnEditSmCls} onClick={() => abrirEditarBanco(item)}>✏️</button>
                    <button className={btnDangerSmCls} onClick={() => { if (confirm('Excluir do banco?')) remover('banco_itens', item.id).then(carregar) }}>×</button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
        {modalBancoJsx}
      </Layout>
    )
  }

  // ── LISTAGEM ───────────────────────────────────────────────
  return (
    <Layout
      userEmail={userEmail}
      onLogout={sair}
      searchSlot={
        <div className="relative w-full group">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 material-symbols-outlined text-outline group-focus-within:text-primary transition-colors">search</span>
          <input
            type="text"
            value={busca}
            onChange={e => setBusca(e.target.value)}
            placeholder="Buscar orçamentos ou propostas..."
            className="w-full bg-surface-container-low border border-outline-variant rounded-full pl-12 pr-4 py-2 text-body-md focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-all"
          />
        </div>
      }
      topbarSlot={
        <>
          <button
            onClick={() => { setBuscaBanco(''); setTelaBanco(true) }}
            className="flex items-center gap-2 px-4 py-2 bg-surface-container-high border border-outline-variant text-on-surface rounded-xl hover:bg-surface-variant transition-all font-label-md text-label-md"
          >
            <span className="material-symbols-outlined text-[20px]">inventory_2</span>
            Banco de Itens
          </button>
          <button
            onClick={() => { setFOrc({ codigo: '', cliente_nome: '', endereco: '', condicao_pagamento: '', validade_dias: '30', observacao: '', tipo_execucao: 'obra', crm_lead_id: '' }); setClienteCrm(CLIENTE_CRM_VAZIO); setJanela('orcamento') }}
            className="flex items-center gap-2 px-4 py-2 bg-primary-container text-on-primary-container rounded-xl hover:opacity-90 transition-all font-label-md text-label-md shadow-lg shadow-primary-container/20"
          >
            <span className="material-symbols-outlined text-[20px]">post_add</span>
            Novo Orçamento
          </button>
        </>
      }
    >
      <div className="flex items-center justify-between flex-wrap gap-3 mb-lg">
        <div>
          <h2 className="font-headline text-headline-lg text-on-surface">Orçamento & Propostas</h2>
          <p className="text-body-md text-on-surface-variant">Gerenciamento centralizado de ofertas comerciais e faturamento previsto.</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex gap-1 p-1 bg-surface-container rounded-xl border border-outline-variant flex-wrap">
            {([['todos', 'Todos'], ...Object.entries(STATUS_ORC)] as [string, string][]).map(([v, n]) => (
              <button key={v}
                className={`px-4 py-2 rounded-lg text-label-md transition-colors ${filtro === v ? 'bg-primary/20 text-primary font-bold' : 'text-on-surface-variant hover:bg-surface-variant'}`}
                onClick={() => setFiltro(v)}>{n}</button>
            ))}
          </div>
          <div className="flex gap-1 p-1 bg-surface-container rounded-xl border border-outline-variant flex-wrap">
            {([['todos', 'Todos'], ['obra', '🏗️ Obra'], ['projeto', '📐 Projeto']] as [string, string][]).map(([v, n]) => (
              <button key={v}
                className={`px-4 py-2 rounded-lg text-label-md transition-colors ${filtroExecucao === v ? 'bg-primary/20 text-primary font-bold' : 'text-on-surface-variant hover:bg-surface-variant'}`}
                onClick={() => setFiltroExecucao(v)}>{n}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-lg">
        {[
          ['Total', vigentes.length, 'text-primary'],
          ['Rascunho', vigentes.filter(o => o.status === 'rascunho').length, 'text-on-surface-variant'],
          ['Enviados', vigentes.filter(o => o.status === 'enviado').length, 'text-secondary'],
          ['Aprovados', vigentes.filter(o => o.status === 'aprovado').length, 'text-primary-container'],
        ].map(([l, v, c]) => (
          <div key={l as string} className={cardCls}>
            <div className="text-[11px] text-on-surface-variant uppercase tracking-widest mb-2">{l}</div>
            <div className={`text-2xl font-bold ${c}`}>{v}</div>
          </div>
        ))}
      </div>

      {lista.length === 0 ? (
        <div className={sectionCls + ' text-center py-16'}>
          <div className="text-5xl mb-4">💼</div>
          <div className="text-base font-bold text-on-surface mb-4">{vigentes.length === 0 ? 'Nenhum orçamento ainda' : 'Nenhum resultado'}</div>
          {vigentes.length === 0 && <button className={btnPrimaryCls} onClick={() => setJanela('orcamento')}>+ Criar primeiro orçamento</button>}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-lg">
          {lista.map(orc => {
            const ambsOrc = ambientes.filter(a => a.orcamento_id === orc.id)
            const itensOrc = itens.filter(i => i.orcamento_id === orc.id)
            return (
              <div key={orc.id}
                onClick={() => { setDetalhe(orc); setAmbienteAtivo(null); setAbaDetalhe('itens') }}
                className="bg-surface-container border border-outline-variant hover:border-primary transition-all duration-300 rounded-xl p-5 cursor-pointer">
                <div className="flex justify-between items-start mb-3.5 gap-2">
                  <div>
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="text-body-sm text-on-surface-variant font-semibold">{orc.codigo}</span>
                      {(orc.revisao || 0) > 0 && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full border bg-secondary/10 text-secondary border-secondary/20" title={orc.revisao_motivo || ''}>{rotuloRev(orc.revisao)}</span>}
                      <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${EXECUCAO_BADGE[orc.tipo_execucao || 'obra']}`}>{EXECUCAO_NOME[orc.tipo_execucao || 'obra']}</span>
                      <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${STATUS_BADGE[orc.status] || STATUS_BADGE.rascunho}`}>{STATUS_ORC[orc.status] || orc.status}</span>
                      {!podeEditarOrcamento(orc) && <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full border bg-on-surface-variant/10 text-on-surface-variant border-on-surface-variant/20">🔒</span>}
                    </div>
                    <div className="text-base font-bold text-on-surface">{orc.cliente_nome}</div>
                    {orc.adicional_obra_id && <div className="text-[12px] font-semibold text-primary mt-0.5">➕ Adicional de obra{orc.titulo_adicional ? ': ' + orc.titulo_adicional : ''}</div>}
                    {orc.endereco && <div className="text-body-sm text-on-surface-variant mt-0.5">📍 {orc.endereco}</div>}
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <div className="text-right">
                      <div className="text-xl font-bold text-primary-container">{fmt(parseFloat(orc.total_geral||0))}</div>
                      <div className="text-[10px] text-on-surface-variant mt-0.5">total geral</div>
                    </div>
                    {podeEditarOrcamento(orc) && (
                      <button className={btnDangerSmCls} onClick={e => { e.stopPropagation(); excluirOrcamento(orc) }}>× Excluir</button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 mb-3">
                  <div className="bg-surface-container-high rounded-lg p-2.5">
                    <div className="text-[10px] text-on-surface-variant mb-1">AMBIENTES</div>
                    <div className="text-sm font-bold text-primary">{ambsOrc.length}</div>
                  </div>
                  <div className="bg-surface-container-high rounded-lg p-2.5">
                    <div className="text-[10px] text-on-surface-variant mb-1">ITENS</div>
                    <div className="text-sm font-bold text-tertiary">{itensOrc.length}</div>
                  </div>
                  <div className="bg-surface-container-high rounded-lg p-2.5">
                    <div className="text-[10px] text-on-surface-variant mb-1">VALIDADE</div>
                    <div className="text-sm font-bold text-on-surface-variant">{orc.validade_dias || 30}d</div>
                  </div>
                </div>
                <div className="flex gap-4 text-body-sm">
                  <span className="text-primary">Mat: {fmt(parseFloat(orc.total_material||0))}</span>
                  <span className="text-secondary">M.O: {fmt(parseFloat(orc.total_mao_obra||0))}</span>
                </div>
                <div className="mt-3 text-sm text-primary font-bold">Abrir orçamento →</div>
              </div>
            )
          })}
        </div>
      )}

      {janela === 'orcamento' && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[1000] p-4" onClick={e => e.target === e.currentTarget && setJanela(null)}>
          <div className="bg-surface-container border border-outline-variant rounded-2xl p-7 w-full max-w-[580px] max-h-[92vh] overflow-y-auto">
            <div className="text-base font-bold text-on-surface mb-5">💼 Novo Orçamento</div>
            <div className="grid grid-cols-2 gap-3 mb-3.5">
              <div>
                <label className={labelCls}>Código</label>
                <input className={inputCls} placeholder={gerarCodigo(orcamentos)} value={fOrc.codigo} onChange={e => setFOrc({ ...fOrc, codigo: e.target.value })} />
              </div>
              <div>
                <label className={labelCls}>Validade (dias)</label>
                <input className={inputCls} type="number" value={fOrc.validade_dias} onChange={e => setFOrc({ ...fOrc, validade_dias: e.target.value })} />
              </div>
            </div>
            <SeletorClienteCrm valor={clienteCrm} onChange={setClienteCrm} origem="orcamento" leads={crmLeads} mostrarContato
              onClienteSelecionado={c => setFOrc({ ...fOrc, cliente_nome: c.nome, endereco: fOrc.endereco || c.endereco || '' })}
              onLeadSelecionado={l => setFOrc({ ...fOrc, cliente_nome: l.nome })} />
            <div className="mb-3.5">
              <label className={labelCls}>Cliente *</label>
              <input className={inputCls} placeholder="Nome do cliente" value={fOrc.cliente_nome} onChange={e => setFOrc({ ...fOrc, cliente_nome: e.target.value })} data-testid="input-cliente-orcamento" />
            </div>
            <div className="mb-3.5">
              <label className={labelCls}>Execução *</label>
              <select className={inputCls} value={fOrc.tipo_execucao} onChange={e => setFOrc({ ...fOrc, tipo_execucao: e.target.value })}>
                {TIPOS_EXECUCAO.map(t => <option key={t.v} value={t.v}>{t.l}</option>)}
              </select>
            </div>
            <div className="mb-3.5">
              <label className={labelCls}>Endereço</label>
              <input className={inputCls} placeholder="Endereço do imóvel" value={fOrc.endereco} onChange={e => setFOrc({ ...fOrc, endereco: e.target.value })} />
            </div>
            <div className="mb-3.5">
              <label className={labelCls}>Forma de Pagamento</label>
              <textarea className={inputCls + ' min-h-[70px] resize-y'} placeholder="Ex: 40% na assinatura do contrato, 30% no meio da obra, 30% na entrega." value={fOrc.condicao_pagamento} onChange={e => setFOrc({ ...fOrc, condicao_pagamento: e.target.value })} />
            </div>
            <div className="mb-5">
              <label className={labelCls}>Observações</label>
              <input className={inputCls} placeholder="Observações para a proposta" value={fOrc.observacao} onChange={e => setFOrc({ ...fOrc, observacao: e.target.value })} />
            </div>
            <div className="mb-5">
              <label className={labelCls}>📎 Arquivos base (opcional)</label>
              <input type="file" multiple className="block w-full text-sm text-on-surface-variant file:mr-3 file:rounded-lg file:border-0 file:bg-primary/10 file:text-primary file:px-3 file:py-2 file:text-sm file:font-semibold file:cursor-pointer" onChange={e => setArquivosNovos(Array.from(e.target.files || []))} data-testid="novo-orc-arquivos" />
              <div className="text-[11px] text-on-surface-variant mt-1">Projetos, plantas ou referências que o cliente mandou. Dá para anexar depois também.</div>
            </div>
            <div className="flex gap-2 justify-end">
              <button className={btnSecondaryCls} onClick={() => setJanela(null)}>Cancelar</button>
              <button className={btnPrimaryCls + ' disabled:opacity-50'} disabled={criando} onClick={async () => { setCriando(true); try { await salvarOrcamento() } finally { setCriando(false) } }}>{criando ? 'Criando...' : 'Criar Orçamento'}</button>
            </div>
          </div>
        </div>
      )}
      {avisoAuto && <AvisoAutomatico texto={avisoAuto} onFechar={() => setAvisoAuto('')} />}
    </Layout>
  )
}
