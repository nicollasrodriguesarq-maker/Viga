'use client'
import { useEffect, useState, Fragment } from 'react'
import { otimizarImagemParaUpload, escreverRelatorio } from '../../lib/imagem'
import MobileShell from '../components/MobileShell'
import ResponsavelDoDocumento from '../../components/ResponsavelDoDocumento'
import { arred2 } from '../../lib/datas'
import { obterMinhasPermissoesApp, temAcessoModuloApp } from '../../lib/permissoes'
import { CHAVE, prepararAlvo, useAbrirAlvo } from '../../lib/abrirAlvo'
import MateriaisObra from '../../components/MateriaisObra'
import AdicionaisObra from '../../components/AdicionaisObra'
import { itensDosAdicionais, servicosDoAdicional } from '../../lib/adicionaisServicos'
import { adicionaisDaObra, somaAdicionaisAprovados, valorDoOrcamento, valorTotalObra } from '../../lib/adicionais'
import { calcularAbatimento, modoAbatimentoDe, type ModoAbatimento } from '../../lib/medicoesCalc'
import { calcularDatasOrcamento, ritmoValido } from '../../lib/prazoObra'
import { MODOS_CRONOGRAMA, TIPOS_ALTERACAO_CRONOGRAMA, modoEfetivoCronograma, montarLinhasCronograma, ordenarLinhasCronograma, statusVisualEtapa, ultimoMotivoEtapa, htmlSecaoCronogramaPDF, hojeISO, dataParaISO, type LinhaCronograma } from '../../lib/cronograma'

const BASE = 'https://vupjtoeqltzlnplijnzr.supabase.co/rest/v1'
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ1cGp0b2VxbHR6bG5wbGlqbnpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2NTE4MzIsImV4cCI6MjA5NTIyNzgzMn0.gPSHIeM_dFQ_dmR1Ui1GSDLTVkFny2LDe2YtASapgPQ'
const H = { 'Content-Type': 'application/json', 'apikey': ANON, 'Authorization': 'Bearer ' + ANON }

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

// Botão flutuante injetado em todo PDF gerado pelo app — sem ele o usuário fica preso na
// tela do PDF sem como voltar, já que o app roda como PWA instalado (sem barra do navegador).
function botaoVoltarApp(path: string) {
  return `<div class="voltar-app" style="position:fixed;top:12px;left:12px;z-index:99999">
    <a href="${path}" style="display:inline-flex;align-items:center;gap:6px;background:#1B3A5C;color:#fff;text-decoration:none;font-family:Arial,sans-serif;font-size:13px;font-weight:700;padding:10px 18px;border-radius:24px;box-shadow:0 2px 10px rgba(0,0,0,.3)">← Voltar ao App</a>
  </div>
  <style>@media print { .voltar-app { display:none !important } }</style>`
}

async function uploadFotoVisita(file: File): Promise<string | null> {
  try {
    file = await otimizarImagemParaUpload(file) // foto leve (máx. 2048 px), sem perda visível
    const ext = file.name.split('.').pop()
    const nome = `visita_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`
    const r = await fetch(`${BASE.replace('/rest/v1', '')}/storage/v1/object/relatorio-visita-fotos/${nome}`, {
      method: 'POST',
      headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, 'Content-Type': file.type },
      body: file,
    })
    if (r.ok) return `${BASE.replace('/rest/v1', '')}/storage/v1/object/public/relatorio-visita-fotos/${nome}`
    return null
  } catch { return null }
}

const moeda = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBR = (v: string) => v ? new Date(v + 'T00:00:00').toLocaleDateString('pt-BR') : '—'
const pct = (a: number, b: number) => b > 0 ? Math.min((a / b) * 100, 100) : 0
function obraAtrasada(obra: any) {
  return !!(obra.data_previsao && new Date(obra.data_previsao) < new Date() && obra.status === 'em_execucao')
}
const GRUPO_CUSTO: Record<string, string> = {
  'Material': 'Materiais & Insumos',
  'Mão de obra': 'Mão de Obra Direta',
  'Terceiros': 'Mão de Obra Direta',
  'Pessoal': 'Mão de Obra Direta',
  'Equipamento': 'Equipamentos & Logística',
  'Aluguel': 'Equipamentos & Logística',
}
function grupoCusto(categoria: string) {
  return GRUPO_CUSTO[categoria] || 'Custos Indiretos'
}
const STATUS_NOME: Record<string, string> = { captacao: 'Em Captação', em_execucao: 'Em Execução', pausada: 'Pausada', concluida: 'Concluída', cancelada: 'Cancelada' }
const SERV_STATUS: Record<string, string> = { pendente: 'Pendente', em_execucao: 'Em Execução', concluido: 'Concluído', cancelado: 'Cancelado' }
const ETAPA_STATUS: Record<string, string> = { pendente: 'Pendente', em_andamento: 'Em Andamento', concluida: 'Concluída', atrasada: 'Atrasada' }
// Mesma logica de app/obras/page.tsx: posicao/largura (%) de uma barra de Gantt no periodo da obra.
function calcularBarraGantt(inicio: Date, fim: Date, dataIniStr?: string | null, dataFimStr?: string | null) {
  const totalMs = Math.max(fim.getTime() - inicio.getTime(), 86400000)
  const ini = dataIniStr ? new Date(dataIniStr + 'T00:00:00') : inicio
  const fimEtapa = dataFimStr ? new Date(dataFimStr + 'T00:00:00') : ini
  const xPct = Math.max(0, Math.min(100, ((ini.getTime() - inicio.getTime()) / totalMs) * 100))
  const fimPct = Math.max(0, Math.min(100, ((fimEtapa.getTime() - inicio.getTime()) / totalMs) * 100))
  const larguraPct = Math.max(fimPct - xPct, 0.8)
  return { xPct, larguraPct }
}
// Ordem = sequência real de execução de obra (mesma lista/ordem do desktop e do Orçamento).
const CATEGORIAS = ['Serviços Preliminares', 'Demolição e Remoção', 'Terraplanagem e Fundação', 'Estrutura', 'Alvenaria', 'Cobertura', 'Impermeabilização', 'Instalações Elétricas', 'Instalações Hidráulicas', 'Instalações de Gás', 'Instalações de Incêndio', 'Climatização (AC)', 'Revestimento de Parede', 'Revestimento de Piso', 'Forro', 'Esquadrias', 'Vidraçaria', 'Serralheria', 'Marmoraria', 'Louças e Metais', 'Marcenaria', 'Pintura', 'Mobiliário', 'Paisagismo', 'Limpeza Pós-Obra', 'Outros']
function ordemCategoria(categoria: string | null | undefined) {
  const idx = CATEGORIAS.indexOf(categoria || '')
  return idx === -1 ? CATEGORIAS.length : idx
}
function ordenarServicosObra(lista: any[]) {
  return [...lista].sort((a, b) => {
    const catDiff = ordemCategoria(a.categoria) - ordemCategoria(b.categoria)
    return catDiff !== 0 ? catDiff : (a.ordem ?? 0) - (b.ordem ?? 0)
  })
}
function corBarraEtapa(status: string) {
  if (status === 'concluida') return 'bg-primary-container'
  if (status === 'atrasada') return 'bg-error'
  if (status === 'em_andamento') return 'bg-tertiary'
  return 'bg-on-surface-variant/50'
}
function corHexEtapa(status: string) {
  if (status === 'concluida') return '#6ee9e0'
  if (status === 'atrasada') return '#ffb4ab'
  if (status === 'em_andamento') return '#ffcbac'
  return '#69736f'
}
// Mesma cor de app/obras/page.tsx: verde até 80%, laranja de 80-100%, vermelho acima de 100%.
function corProgresso(pctValor: number) {
  return pctValor > 100 ? 'bg-error' : pctValor > 80 ? 'bg-tertiary' : 'bg-primary'
}
function htmlGantt(inicio: Date, fim: Date, linhas: { nome: string; fornecedor?: string | null; inicioPrevisto?: string | null; fimPrevisto?: string | null; status: string }[]) {
  const linhasHtml = linhas.map(l => {
    const { xPct, larguraPct } = calcularBarraGantt(inicio, fim, l.inicioPrevisto, l.fimPrevisto)
    return `
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
        <div style="width:140px;flex-shrink:0;font-size:11px;color:#dee2ec;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${l.nome}</div>
        <div style="position:relative;flex:1;height:16px;background:#1b2027;border-radius:4px;overflow:hidden">
          <div style="position:absolute;top:0;height:100%;border-radius:4px;left:${xPct}%;width:${larguraPct}%;background:${corHexEtapa(l.status)}"></div>
        </div>
      </div>`
  }).join('')
  return `
    <div style="background:#1b2027;border:1px solid #3d4948;border-radius:12px;padding:16px;margin-bottom:20px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <span style="font-size:10px;color:#6ee9e0;text-transform:uppercase;font-weight:700">Cronograma (Gantt)</span>
        <div style="display:flex;gap:10px;font-size:9px;color:#869391">
          <span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#69736f;margin-right:4px"></span>Pendente</span>
          <span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#ffcbac;margin-right:4px"></span>Em Andamento</span>
          <span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#6ee9e0;margin-right:4px"></span>Concluída</span>
          <span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#ffb4ab;margin-right:4px"></span>Atrasada</span>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:9px;color:#869391;margin-bottom:8px;padding-left:150px">
        <span>${inicio.toLocaleDateString('pt-BR')}</span>
        <span>${fim.toLocaleDateString('pt-BR')}</span>
      </div>
      ${linhasHtml}
    </div>`
}
// Sobrescrita de impressão: mesma lógica de app/obras/page.tsx (dark theme na tela, mas
// impressoras/PDF costumam ignorar o fundo escuro — força fundo branco e texto escuro só
// no momento de imprimir/exportar).
const PRINT_SAFE_CSS = `
      @media print {
        html, body { background:#ffffff !important; }
        body { color:#12161c !important; }
        * { color:#12161c !important; }
        .card { background:#ffffff !important; }
        [style*="background:#0f141b"], [style*="background:#1b2027"], [style*="background:#171c23"], [style*="background:#252a32"], [style*="background:#3d4948"], [style*="linear-gradient"] { background:#ffffff !important; }
        [style*="border:1px solid #3d4948"], [style*="border-bottom:1px solid #3d4948"], [style*="border-top:1px solid #3d4948"], [style*="border-color:#3d4948"] { border-color:#d7dbda !important; }
      }`
const CLIMA_OPCOES = [{ v: 'ensolarado', l: '☀️ Ensolarado' }, { v: 'nublado', l: '☁️ Nublado' }, { v: 'chuva', l: '🌧️ Chuva' }, { v: 'sem_expediente', l: '🚫 Sem expediente' }]

const inputCls = 'w-full bg-surface-container-low border border-outline-variant rounded-lg text-on-surface px-3.5 py-2.5 text-sm outline-none focus:border-primary transition-all placeholder:text-on-surface-variant/50'
const labelCls = 'text-[11px] text-on-surface-variant font-semibold uppercase tracking-wide block mb-1.5'
const btnPrimaryCls = 'bg-primary text-on-primary rounded-lg px-4 py-3 text-sm font-bold hover:opacity-90 transition-all cursor-pointer w-full'
const btnSecondaryCls = 'bg-surface-container-low border border-outline-variant text-on-surface-variant rounded-lg px-4 py-3 text-sm cursor-pointer'
const fileCls = 'w-full bg-surface-container-low border border-outline-variant rounded-lg text-on-surface-variant text-xs px-2 py-2 file:mr-3 file:py-1 file:px-3 file:rounded file:border-0 file:bg-primary/10 file:text-primary file:text-xs file:font-semibold cursor-pointer'

const FRV_VAZIO = { data: hojeISO(), clima: '', descricao: '', pendencias: '', equipe_presente: [] as string[], nomeEquipeAtual: '' }
const FMED_VAZIO = { tipo: 'cliente', fornecedor: '', data: hojeISO(), observacao: '', adiantamento: false, valor_adiantamento: '' }

export default function ObrasMobile() {
  const [obras, setObras] = useState<any[]>([])
  const [lancs, setLancs] = useState<any[]>([])
  const [gastos, setGastos] = useState<any[]>([])
  const [servicos, setServicos] = useState<any[]>([])
  const [orcamentos, setOrcamentos] = useState<any[]>([])
  const [orcItens, setOrcItens] = useState<any[]>([])
  const [medicoes, setMedicoes] = useState<any[]>([])
  const [medItens, setMedItens] = useState<any[]>([])
  const [etapas, setEtapas] = useState<any[]>([])
  const [cronHistorico, setCronHistorico] = useState<any[]>([])
  const [bancoItens, setBancoItens] = useState<any[]>([])
  const [alteracaoCron, setAlteracaoCron] = useState<{ et: any; nome: string; patch: any; tipo: string; motivo: string } | null>(null)
  const [mostrarNovaEtapa, setMostrarNovaEtapa] = useState(false)
  const [fEtapa, setFEtapa] = useState({ nome: '', categoria: '', fornecedor: '', inicio: '', fim: '' })
  const [etapaHistAberta, setEtapaHistAberta] = useState<string | null>(null)
  const [relatorios, setRelatorios] = useState<any[]>([])
  const [funcionarios, setFuncionarios] = useState<any[]>([])
  const [funcionarioArquivos, setFuncionarioArquivos] = useState<any[]>([])
  const [funcExpandido, setFuncExpandido] = useState<string | null>(null)
  const [meuId, setMeuId] = useState('')
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState('todos')
  const [detalhe, setDetalhe] = useState<any>(null)
  const [aba, setAba] = useState('resumo')
  const [tela, setTela] = useState<string | null>(null)
  const [fRv, setFRv] = useState(FRV_VAZIO)
  const [fotosRv, setFotosRv] = useState<{ file?: File; url?: string; descricao: string }[]>([])
  const [enviandoRv, setEnviandoRv] = useState(false)
  const [rvEditando, setRvEditando] = useState<any>(null)
  const [buscaRv, setBuscaRv] = useState('')
  const [buscaMed, setBuscaMed] = useState('')
  const [grupoMedicaoAberto, setGrupoMedicaoAberto] = useState<string | null>(null)
  const [fMedicao, setFMedicao] = useState(FMED_VAZIO)
  const [descAdiantPctInput, setDescAdiantPctInput] = useState('')
  const [modoAbatInput, setModoAbatInput] = useState<ModoAbatimento>('compensacao')
  const [medicaoAtiva, setMedicaoAtiva] = useState<any>(null)
  const [preenchimento, setPreenchimento] = useState<Record<string, { valor_base: string; percentual: string }>>({})
  const [mostrarProgramar, setMostrarProgramar] = useState(false)
  const [dataProgramar, setDataProgramar] = useState('')
  const [mostrarRelatorioPdf, setMostrarRelatorioPdf] = useState(false)
  const [observacoesPdf, setObservacoesPdf] = useState('')

  useEffect(() => {
    if (typeof window !== 'undefined' && !localStorage.getItem('viga_token')) { window.location.href = '/'; return }
    obterMinhasPermissoesApp().then(perm => {
      if (!temAcessoModuloApp(perm, 'obras')) { window.location.href = '/m'; return }
      if (perm) setMeuId(perm.id)
    })
    carregar()
  }, [])

  // abre a obra apontada por um alerta (na aba pedida, ex.: cronograma)
  useAbrirAlvo(CHAVE.obra, true, async (id, abaAlvo) => {
    const r = await buscar('obras', '?id=eq.' + id)
    if (r[0]) { setDetalhe(r[0]); setAba(abaAlvo || 'resumo'); setTela('detalhe') }
  })

  async function carregar() {
    const [o, l, g, s, orc, orcIt, med, medIt, et, rv, fu, fua, cronHist, bancoIt] = await Promise.all([
      buscar('obras', '?order=created_at.desc'),
      buscar('lancamentos', '?order=data.desc'),
      buscar('gastos_cartao', '?order=data.desc'),
      buscar('obra_servicos', '?order=created_at'),
      buscar('orcamentos', '?order=created_at.desc'),
      buscar('orcamento_itens', '?order=created_at'),
      buscar('medicoes', '?order=data.desc'),
      buscar('medicao_itens', '?order=created_at'),
      buscar('cronograma_etapas', '?order=created_at'),
      buscar('obra_relatorios_visita', '?order=data.desc'),
      buscar('obra_funcionarios', '?order=created_at'),
      buscar('obra_funcionario_arquivos', '?order=created_at'),
      buscar('cronograma_historico', '?order=created_at.desc'),
      buscar('banco_itens', '?select=id,tempo_execucao,tempo_execucao_unidade'),
    ])
    setCronHistorico(cronHist); setBancoItens(bancoIt)
    setObras(o); setLancs(l); setGastos(g); setServicos(s); setOrcamentos(orc); setOrcItens(orcIt)
    setMedicoes(med); setMedItens(medIt); setEtapas(et); setRelatorios(rv); setFuncionarios(fu); setFuncionarioArquivos(fua)
  }

  // Mesma logica "viva" de app/obras/page.tsx: custo/recebido por servico via medicoes,
  // com fallback pro lancamento/gasto vinculado ou pro valor manual.
  // Base "viva" pra medição: fornecedor mede em cima do custo de mão de obra do serviço
  // (não do valor cobrado do cliente); cliente mede em cima do valor cobrado.
  function baseParaMedicao(item: any, tipo: string) {
    if (tipo === 'fornecedor') {
      const mo = parseFloat(item.valor_mao_obra_previsto || 0)
      return mo > 0 ? mo : parseFloat(item.valor_previsto || 0)
    }
    return parseFloat(item.valor_previsto || 0)
  }
  function custoMaoObraServicoAuto(servico: any) {
    const vrLanc = lancs.filter(l => l.servico_id === servico.id && l.tipo === 'saida' && l.categoria !== 'Material').reduce((a, l) => a + parseFloat(l.valor || 0), 0)
    const vrGasto = gastos.filter(g => g.servico_id === servico.id && g.categoria !== 'Material').reduce((a, g) => a + parseFloat(g.valor || 0), 0)
    const registro = medItens
      .filter(mi => mi.servico_id === servico.id)
      .map(mi => ({ ...mi, medicao: medicoes.find(m => m.id === mi.medicao_id) }))
      .filter((mi): mi is any => !!mi.medicao && mi.medicao.tipo === 'fornecedor')
      .sort((a, b) => new Date(b.medicao.data).getTime() - new Date(a.medicao.data).getTime())[0]
    const vrMedicao = registro ? registro.valor_base * registro.percentual_acumulado : 0
    return Math.max(vrLanc + vrGasto, vrMedicao)
  }
  function custoMaterialServicoAuto(servico: any) {
    const vrLanc = lancs.filter(l => l.servico_id === servico.id && l.tipo === 'saida' && l.categoria === 'Material').reduce((a, l) => a + parseFloat(l.valor || 0), 0)
    const vrGasto = gastos.filter(g => g.servico_id === servico.id && g.categoria === 'Material').reduce((a, g) => a + parseFloat(g.valor || 0), 0)
    return vrLanc + vrGasto
  }
  function custoServicoAuto(servico: any) {
    const vrAuto = custoMaoObraServicoAuto(servico) + custoMaterialServicoAuto(servico)
    return vrAuto > 0 ? vrAuto : parseFloat(servico.valor_realizado || 0)
  }
  function cobradoClienteServicoAuto(servicoId: string) {
    const registro = medItens
      .filter(mi => mi.servico_id === servicoId)
      .map(mi => ({ ...mi, medicao: medicoes.find(m => m.id === mi.medicao_id) }))
      .filter((mi): mi is any => !!mi.medicao && mi.medicao.tipo === 'cliente')
      .sort((a, b) => new Date(b.medicao.data).getTime() - new Date(a.medicao.data).getTime())[0]
    return registro ? registro.valor_base * registro.percentual_acumulado : 0
  }
  function custosObra(id: string) {
    const svsObra = servicosObra(id)
    const porServico = svsObra.reduce((a, s) => a + custoServicoAuto(s), 0)
    const idsLancDeMedicao = new Set(medicoes.filter(m => m.obra_id === id && m.lancamento_id).map(m => m.lancamento_id))
    const indireto = lancs.filter(x => x.obra_id === id && x.tipo === 'saida' && !x.servico_id && !idsLancDeMedicao.has(x.id)).reduce((a, x) => a + parseFloat(x.valor || 0), 0)
    const cartao = gastos.filter(x => x.obra_id === id && !x.servico_id).reduce((a, x) => a + parseFloat(x.valor || 0), 0)
    return porServico + indireto + cartao
  }
  function receitasObra(id: string) {
    const svsObra = servicosObra(id)
    const porServico = svsObra.reduce((a, s) => a + cobradoClienteServicoAuto(s.id), 0)
    const idsLancDeMedicao = new Set(medicoes.filter(m => m.obra_id === id && m.lancamento_id).map(m => m.lancamento_id))
    const semMedicao = lancs.filter(x => x.obra_id === id && x.tipo === 'entrada' && x.status === 'pago' && !idsLancDeMedicao.has(x.id)).reduce((a, x) => a + parseFloat(x.valor || 0), 0)
    return porServico + semMedicao
  }
  function servicosObra(id: string) { return servicos.filter(s => s.obra_id === id) }
  function totalPrevisto(id: string) { return servicosObra(id).reduce((a, s) => a + parseFloat(s.valor_previsto || 0), 0) }
  function totalRealizado(id: string) { return servicosObra(id).reduce((a, s) => a + custoServicoAuto(s), 0) }

  const filtrados = obras.filter(o => {
    if (filtro !== 'todos' && o.status !== filtro) return false
    if (!busca) return true
    return [o.nome, o.cliente, o.codigo].some(v => v?.toLowerCase().includes(busca.toLowerCase()))
  })

  // ── Relatório de Visita ──────────────────────────────────────
  function adicionarNomeEquipe() {
    if (!fRv.nomeEquipeAtual.trim()) return
    setFRv({ ...fRv, equipe_presente: [...fRv.equipe_presente, fRv.nomeEquipeAtual.trim()], nomeEquipeAtual: '' })
  }
  function removerNomeEquipe(i: number) {
    setFRv({ ...fRv, equipe_presente: fRv.equipe_presente.filter((_, idx) => idx !== i) })
  }
  async function salvarRelatorioVisita() {
    if (!detalhe) return
    setEnviandoRv(true)
    try {
      const fotos: { url: string; descricao: string }[] = []
      let falhas = 0
      for (const f of fotosRv) {
        const url = f.url || (f.file ? await uploadFotoVisita(f.file) : null)
        if (url) fotos.push({ url, descricao: f.descricao || '' })
        else if (f.file) falhas++
      }
      const dados = {
        obra_id: detalhe.id, data: fRv.data, clima: fRv.clima || null, descricao: fRv.descricao || null,
        pendencias: fRv.pendencias || null, equipe_presente: fRv.equipe_presente, fotos,
      }
      const ok = rvEditando
        ? await editar('obra_relatorios_visita', rvEditando.id, dados)
        : !!(await criar('obra_relatorios_visita', { ...dados, criado_por: meuId || null }))
      if (!ok) { alert('Não foi possível salvar o relatório. Verifique a conexão e tente novamente.'); return }
      if (falhas > 0) alert(`Relatório salvo, mas ${falhas} foto(s) não foram enviadas (conexão instável). Edite o relatório para reenviá-las.`)
      setFRv(FRV_VAZIO); setFotosRv([]); setRvEditando(null)
      setTela('detalhe'); setAba('visitas')
      await carregar()
    } catch {
      alert('Não foi possível salvar o relatório. Verifique a conexão e tente novamente.')
    } finally {
      setEnviandoRv(false)
    }
  }

  function abrirEditarVisita(v: any) {
    setRvEditando(v)
    setFRv({ data: v.data, clima: v.clima || '', descricao: v.descricao || '', pendencias: v.pendencias || '', equipe_presente: v.equipe_presente || [], nomeEquipeAtual: '' })
    setFotosRv((v.fotos || []).map((f: any) => ({ url: f.url, descricao: f.descricao || '' })))
    setTela('novaVisita')
  }

  async function excluirVisita(v: any) {
    if (!confirm('Excluir este relatório de visita?')) return
    await remover('obra_relatorios_visita', v.id)
    await carregar()
  }

  // ── Medições ──────────────────────────────────────────────────
  // Só considera como "anterior" um registro com data estritamente anterior à da medição
  // atual — sem isso, uma medição futura lançada fora de ordem podia virar base de uma
  // medição mais antiga e gerar valor de período negativo (mesma correção do desktop).
  function ultimoRegistro(servicoId: string, medicaoIdAtual: string | undefined, tipo: string, fornecedor: string | null | undefined, dataAtual: string) {
    return medItens
      .filter(mi => mi.servico_id === servicoId && mi.medicao_id !== medicaoIdAtual)
      .map(mi => ({ ...mi, medicao: medicoes.find(m => m.id === mi.medicao_id) }))
      .filter(mi => mi.medicao && mi.medicao.tipo === tipo && (tipo !== 'fornecedor' || mi.medicao.fornecedor === fornecedor) && mi.medicao.data < dataAtual)
      .sort((a, b) => new Date(b.medicao.data).getTime() - new Date(a.medicao.data).getTime())[0] || null
  }

  // Total período (bruto) e líquido (após retenção) de uma medição já salva — mesma logica
  // de app/obras/page.tsx, usada no painel de credito/debito do contrato.
  function totalsMedicao(med: any) {
    if (med.valor_adiantamento != null) return { totalPeriodo: parseFloat(med.valor_adiantamento), totalLiquido: parseFloat(med.valor_adiantamento) }
    const svsObra = servicosObra(med.obra_id)
    const itensFiltrados = svsObra.filter(s => med.tipo !== 'fornecedor' || !med.fornecedor || s.fornecedor === med.fornecedor)
    const orcVinculado = orcamentos.find(o => o.obra_id === med.obra_id)
    const retPct = parseFloat(orcVinculado?.retencao_percentual || 0)
    let totalPeriodo = 0, totalBaseGrupo = 0
    itensFiltrados.forEach(item => {
      const mi = medItens.find(x => x.medicao_id === med.id && x.servico_id === item.id)
      const ultimo = ultimoRegistro(item.id, med.id, med.tipo, med.fornecedor, med.data)
      const valorBase = mi ? mi.valor_base : (ultimo ? ultimo.valor_base : baseParaMedicao(item, med.tipo))
      totalBaseGrupo += valorBase
      if (!mi) return
      const acumAnterior = ultimo ? ultimo.valor_base * ultimo.percentual_acumulado : 0
      const acumAtual = mi.valor_base * mi.percentual_acumulado
      totalPeriodo += acumAtual - acumAnterior
    })
    // Abatimento do adiantamento — mesma regra do desktop (ver app/lib/medicoesCalc.ts): por padrão a
    // medição COMPENSA o saldo de adiantamento disponível até a data dela; o modo proporcional abate o
    // % de avanço sobre o total adiantado. O % digitado ajusta ambos.
    const abat = calcularAbatimento({
      modo: modoAbatimentoDe(med),
      pctDigitado: med.desconto_adiantamento_pct != null ? parseFloat(med.desconto_adiantamento_pct) : null,
      bruto: totalPeriodo, retencaoPct: retPct, totalBaseGrupo,
      adiantadoTotal: totalAdiantamentoGrupoMed(med), adiantadoAteData: adiantadoAteDataGrupo(med), jaAbatido: descontoJaAbatido(med),
    })
    const descontoAdiantamento = abat.desconto
    const totalLiquido = totalPeriodo - totalPeriodo * retPct - descontoAdiantamento
    return { totalPeriodo, totalLiquido, descontoAdiantamento }
  }

  function totalAdiantamentoGrupoMed(med: any) {
    return medicoes
      .filter(m => m.obra_id === med.obra_id && m.tipo === med.tipo && (med.tipo !== 'fornecedor' || m.fornecedor === med.fornecedor) && m.valor_adiantamento != null)
      .reduce((a, m) => a + parseFloat(m.valor_adiantamento || 0), 0)
  }

  function adiantadoAteDataGrupo(med: any) {
    return medicoes
      .filter(m => m.obra_id === med.obra_id && m.tipo === med.tipo && (med.tipo !== 'fornecedor' || m.fornecedor === med.fornecedor) && m.valor_adiantamento != null && m.data <= med.data)
      .reduce((a, m) => a + parseFloat(m.valor_adiantamento || 0), 0)
  }

  function descontoJaAbatido(med: any): number {
    return medicoes
      .filter(m => m.id !== med.id && m.obra_id === med.obra_id && m.tipo === med.tipo && (med.tipo !== 'fornecedor' || m.fornecedor === med.fornecedor)
        && m.valor_adiantamento == null
        && (m.data < med.data || (m.data === med.data && (m.created_at || '') < (med.created_at || ''))))
      .reduce((a, m) => a + (totalsMedicao(m).descontoAdiantamento || 0), 0)
  }
  // Mapa Geral: pivota medicao_itens numa linha por item × uma coluna por medição real do
  // grupo (estilo planilha "Medição Física" que o cliente usa). Mesmo motor do desktop
  // (app/obras/page.tsx).
  function mapaGeralGrupo(grupo: { tipo: 'cliente' | 'fornecedor'; fornecedor: string | null; medicoes: any[] }, itensGrupo: any[]) {
    const itensOrdenados = ordenarServicosObra(itensGrupo)
    const medicoesReais = grupo.medicoes.filter(m => m.valor_adiantamento == null)
    const linhas = itensOrdenados.map(item => {
      const porMedicao = medicoesReais.map(med => {
        const mi = medItens.find(x => x.medicao_id === med.id && x.servico_id === item.id)
        const ultimo = ultimoRegistro(item.id, med.id, med.tipo, med.fornecedor, med.data)
        const acumAnterior = ultimo ? ultimo.valor_base * ultimo.percentual_acumulado : 0
        const valorBase = mi ? mi.valor_base : (ultimo ? ultimo.valor_base : baseParaMedicao(item, med.tipo))
        const acumAtual = mi ? mi.valor_base * mi.percentual_acumulado : acumAnterior
        const valorPeriodo = acumAtual - acumAnterior
        return { med, valorBase, valorPeriodo, pctPeriodo: valorBase > 0 ? (valorPeriodo / valorBase) * 100 : 0, acumAtual }
      })
      const ultimaColuna = porMedicao[porMedicao.length - 1]
      const valorAcum = ultimaColuna ? ultimaColuna.acumAtual : 0
      const baseFinal = ultimaColuna ? ultimaColuna.valorBase : baseParaMedicao(item, grupo.tipo)
      const pctAcum = baseFinal > 0 ? (valorAcum / baseFinal) * 100 : 0
      return { item, porMedicao, valorBase: baseFinal, valorAcum, pctAcum, valorFalta: Math.max(baseFinal - valorAcum, 0), pctFalta: Math.max(100 - pctAcum, 0) }
    })
    const totaisPorMedicao = medicoesReais.map((_, idx) => linhas.reduce((a, l) => a + (l.porMedicao[idx]?.valorPeriodo || 0), 0))
    const totalBase = linhas.reduce((a, l) => a + l.valorBase, 0)
    const totalAcum = linhas.reduce((a, l) => a + l.valorAcum, 0)
    const totalFalta = linhas.reduce((a, l) => a + l.valorFalta, 0)
    const totalPctAcum = totalBase > 0 ? (totalAcum / totalBase) * 100 : 0
    const totalPctFalta = totalBase > 0 ? (totalFalta / totalBase) * 100 : 0
    return { itensOrdenados, medicoesReais, linhas, totaisPorMedicao, totalBase, totalAcum, totalFalta, totalPctAcum, totalPctFalta }
  }

  // Relatório Completo de Medições — histórico acumulado de todas as medições já lançadas
  // para um fornecedor (ou para o cliente), com o panorama pago × falta pagar. Mesmo padrão
  // do desktop (app/obras/page.tsx).
  async function gerarPDFMedicaoCompleta(grupo: { tipo: 'cliente' | 'fornecedor'; fornecedor: string | null; medicoes: any[] }, obra: any, previstoGrupo: number) {
    const cfg = (await buscar('empresa_config', '?limit=1'))[0] || {}
    const nomeEmpresa = cfg.nome_empresa || 'VIGA'
    const nomeGrupo = grupo.tipo === 'cliente' ? (obra?.cliente || 'Cliente') : (grupo.fornecedor || 'Fornecedor')

    let pagoGrupo = 0, totalLiquidoGeral = 0, contadorMedicao = 0, haAbatidas = false
    const linhasHtml = grupo.medicoes.map((med) => {
      const { totalLiquido, totalPeriodo } = totalsMedicao(med)
      totalLiquidoGeral += totalLiquido
      const lanc = med.lancamento_id ? lancs.find((l: any) => l.id === med.lancamento_id) : null
      // medição inteira abatida do adiantamento: o valor já foi pago no adiantamento, então consta como Pago
      const abatida = med.valor_adiantamento == null && totalLiquido <= 0.005 && totalPeriodo > 0
      if (abatida) haAbatidas = true
      const statusPag = abatida ? 'Pago' : !lanc ? 'Rascunho' : lanc.status === 'pago' ? 'Pago' : 'Programado'
      const corStatus = statusPag === 'Pago' ? '#6ee9e0' : statusPag === 'Programado' ? '#ffcbac' : '#869391'
      if (lanc?.status === 'pago') pagoGrupo += totalLiquido
      const isAdiantamento = med.valor_adiantamento != null
      const rotulo = isAdiantamento ? '💰 Adiantamento' : `Medição ${++contadorMedicao}`
      return `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #3d4948">${rotulo} <span style="color:#869391">· ${med.numero}</span>${isAdiantamento && med.observacao ? ` <span style="color:#869391">— ${med.observacao}</span>` : ''}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #3d4948;text-align:center">${dataBR(med.data)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #3d4948;text-align:right;font-weight:700;color:#6ee9e0">${moeda(totalLiquido)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #3d4948;text-align:center;font-weight:700;color:${corStatus}">${statusPag}</td>
      </tr>`
    }).join('')
    const faltaGrupo = previstoGrupo - pagoGrupo

    // Mapa Geral (linha por item × coluna por medição real, estilo "Medição Física" da
    // planilha que o cliente usa) e Curva S Físico × Financeiro escopados a este grupo.
    const svsObraMapa = servicosObra(obra.id)
    const itensGrupoMapa = svsObraMapa.filter((s: any) => grupo.tipo !== 'fornecedor' || s.fornecedor === grupo.fornecedor)
    const mapa = mapaGeralGrupo(grupo, itensGrupoMapa)

    let categoriaAnteriorMapa: string | null = null
    const mapaLinhasHtml = mapa.linhas.map(l => {
      const categoriaAtual = l.item.categoria || 'Outros'
      const headerCategoria = categoriaAtual !== categoriaAnteriorMapa
        ? `<tr><td colspan="${4 + mapa.medicoesReais.length * 2 + 4}" style="padding:6px 10px;background:#252a32;color:#6ee9e0;font-weight:700;font-size:10px;text-transform:uppercase">${categoriaAtual}</td></tr>`
        : ''
      categoriaAnteriorMapa = categoriaAtual
      const colsPorMedicao = l.porMedicao.map(pm => `
        <td style="padding:6px 8px;border-bottom:1px solid #3d4948;border-left:1px solid #3d4948;text-align:center;color:#bcc9c7">${pm.pctPeriodo.toFixed(0)}%</td>
        <td style="padding:6px 8px;border-bottom:1px solid #3d4948;text-align:right;color:#bcc9c7">${moeda(pm.valorPeriodo)}</td>`).join('')
      return `${headerCategoria}<tr>
        <td style="padding:6px 8px;border-bottom:1px solid #3d4948">${l.item.nome}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #3d4948;text-align:center;color:#869391">${l.item.unidade || '—'}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #3d4948;text-align:center;color:#869391">${l.item.quantidade ?? '—'}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #3d4948;text-align:right">${moeda(l.valorBase)}</td>
        ${colsPorMedicao}
        <td style="padding:6px 8px;border-bottom:1px solid #3d4948;border-left:1px solid #3d4948;text-align:center;color:#6ee9e0;font-weight:700">${l.pctAcum.toFixed(0)}%</td>
        <td style="padding:6px 8px;border-bottom:1px solid #3d4948;text-align:right;color:#6ee9e0;font-weight:700">${moeda(l.valorAcum)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #3d4948;border-left:1px solid #3d4948;text-align:center;color:#ffb4ab">${l.pctFalta.toFixed(0)}%</td>
        <td style="padding:6px 8px;border-bottom:1px solid #3d4948;text-align:right;color:#ffb4ab">${moeda(l.valorFalta)}</td>
      </tr>`
    }).join('')
    const mapaCabecalhoMedicoes = mapa.medicoesReais.map((med, i) => `<th colspan="2" style="padding:6px 8px;text-align:center;font-size:9px;color:#869391;text-transform:uppercase;border-left:1px solid #3d4948">Medição ${i + 1}<br/><span style="font-weight:400;text-transform:none">${dataBR(med.data)}</span></th>`).join('')
    const mapaSubcabecalhoMedicoes = mapa.medicoesReais.map(() => `<th style="padding:4px 8px;text-align:center;font-size:9px;color:#869391;border-left:1px solid #3d4948">%</th><th style="padding:4px 8px;text-align:center;font-size:9px;color:#869391">R$</th>`).join('')
    const mapaRodapeMedicoes = mapa.totaisPorMedicao.map(v => `
        <td style="padding:8px;border-left:1px solid #3d4948;text-align:center;font-size:9px;color:#869391">${mapa.totalBase > 0 ? ((v / mapa.totalBase) * 100).toFixed(0) : '0'}%</td>
        <td style="padding:8px;text-align:right;font-weight:700">${moeda(v)}</td>`).join('')

    // Curva S Físico × Financeiro — eixo de datas real do grupo (não um cronograma fixo),
    // físico = acumulado medido (mesma lógica de progressoFisico, escopada ao grupo),
    // financeiro = acumulado pago (inclui adiantamento, já que ele também conta como pago
    // no painel Pago × Falta Pagar acima). Ambas as séries terminam no mesmo ponto (a data
    // mais recente do grupo) segurando o último valor conhecido — senão a linha física para
    // no meio do gráfico enquanto a financeira segue até a borda, parecendo "cortada".
    const datasGrupoCurva = grupo.medicoes.map(m => new Date(m.data + 'T00:00:00'))
    const primeiraDataCurva = datasGrupoCurva.length ? new Date(Math.min(...datasGrupoCurva.map(d => d.getTime()))) : new Date()
    const fimCurva = datasGrupoCurva.length ? new Date(Math.max(...datasGrupoCurva.map(d => d.getTime()))) : new Date()
    // Âncora do "zero" um pouco ANTES da primeira medição real — se ficasse na mesma data,
    // os dois primeiros pontos caem no mesmo x e a subida inicial fica invisível.
    const folgaCurva = Math.max((fimCurva.getTime() - primeiraDataCurva.getTime()) * 0.08, 3 * 86400000)
    const inicioCurva = new Date(primeiraDataCurva.getTime() - folgaCurva)
    const totalMsCurva = Math.max(fimCurva.getTime() - inicioCurva.getTime(), 1)
    const fisicoSerie: { data: Date; pct: number }[] = [{ data: inicioCurva, pct: 0 }]
    mapa.medicoesReais.forEach((med, idx) => {
      const acumAte = mapa.linhas.reduce((a, l) => a + (l.porMedicao[idx]?.acumAtual || 0), 0)
      fisicoSerie.push({ data: new Date(med.data + 'T00:00:00'), pct: mapa.totalBase > 0 ? Math.min((acumAte / mapa.totalBase) * 100, 100) : 0 })
    })
    if (fisicoSerie[fisicoSerie.length - 1].data.getTime() < fimCurva.getTime()) {
      fisicoSerie.push({ data: fimCurva, pct: fisicoSerie[fisicoSerie.length - 1].pct })
    }
    let pagoAcumCurva = 0
    const financeiroSerie: { data: Date; pct: number }[] = [{ data: inicioCurva, pct: 0 }]
    grupo.medicoes.slice().sort((a, b) => a.data < b.data ? -1 : 1).forEach(med => {
      const lanc = med.lancamento_id ? lancs.find((l: any) => l.id === med.lancamento_id) : null
      if (lanc?.status === 'pago') pagoAcumCurva += totalsMedicao(med).totalLiquido
      financeiroSerie.push({ data: new Date(med.data + 'T00:00:00'), pct: mapa.totalBase > 0 ? Math.min((pagoAcumCurva / mapa.totalBase) * 100, 100) : 0 })
    })
    // Escala do eixo Y auto-ajustada ao maior valor das duas séries (arredondado pra cima em
    // múltiplos de 5, mínimo 10%) — em vez de sempre 0-100%, senão uma obra no início (poucos
    // % executados) fica com uma linha achatada e ilegível colada no eixo.
    const maxPctCurva = Math.max(1, ...fisicoSerie.map(p => p.pct), ...financeiroSerie.map(p => p.pct))
    const escalaMaxCurva = Math.min(100, Math.max(10, Math.ceil((maxPctCurva * 1.15) / 5) * 5))
    function serieParaPathGrupo(serie: { data: Date; pct: number }[]) {
      return serie.map((p, i) => {
        const x = Math.max(0, Math.min(800, ((p.data.getTime() - inicioCurva.getTime()) / totalMsCurva) * 800))
        const y = 300 - Math.min(p.pct / escalaMaxCurva, 1) * 300
        return (i === 0 ? 'M ' : 'L ') + x.toFixed(1) + ' ' + y.toFixed(1)
      }).join(' ')
    }
    const fisicoPath = serieParaPathGrupo(fisicoSerie)
    const financeiroPath = serieParaPathGrupo(financeiroSerie)
    const temCurvaGrupo = mapa.medicoesReais.length >= 2
    const eixoDatasCurva: string[] = []
    for (let i = 0; i <= 4; i++) {
      const d = new Date(inicioCurva.getTime() + (totalMsCurva * i) / 4)
      eixoDatasCurva.push(d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', ''))
    }
    // Tabela de escopo e curva de gráfico ficam bem mais largas que uma folha retrato — a
    // impressão sai em paisagem, e se mesmo assim não couber (muitas medições), a tabela
    // encolhe proporcionalmente (zoom) até caber na largura útil da página.
    const mapaLarguraMin = 640 + mapa.medicoesReais.length * 140
    // A tabela do Mapa Geral usa largura em % (table-layout fixo): sempre cabe na folha, qualquer que seja o
    // número de medições; só a fonte diminui conforme as colunas aumentam.
    const nMedMapa = mapa.medicoesReais.length
    const mapaFonte = nMedMapa <= 3 ? 10 : nMedMapa <= 5 ? 9 : nMedMapa <= 7 ? 8.5 : nMedMapa <= 9 ? 8 : 7.5
    const mapaColNome = nMedMapa > 6 ? 16 : 20
    const mapaUnidadeCol = (100 - (mapaColNome + 3.5 + 3.5 + 8.5)) / ((nMedMapa + 2) * 3.4)
    const mapaColgroup = `<colgroup><col style="width:${mapaColNome}%"><col style="width:3.5%"><col style="width:3.5%"><col style="width:8.5%">${('<col style="width:' + mapaUnidadeCol.toFixed(2) + '%"><col style="width:' + (mapaUnidadeCol * 2.4).toFixed(2) + '%">').repeat(nMedMapa + 2)}</colgroup>`

    // Cronograma da obra (concluído / em andamento / atrasado) junto das medições, pra o
    // cliente ver o avanço físico ao lado do financeiro no mesmo arquivo.
    const etapasDaObraPDF = etapas.filter(e => e.obra_id === obra.id)
    const linhasCronogramaPDF = ordenarLinhasCronograma(
      montarLinhasCronograma(etapasDaObraPDF, servicosObra(obra.id), orcItens),
      modoEfetivoCronograma(obra, etapasDaObraPDF), ordemCategoria,
    ).linhas
    const secaoCronogramaHtml = htmlSecaoCronogramaPDF(obra, linhasCronogramaPDF, cronHistorico)

    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
    <title>Relatório Completo — ${nomeGrupo} — ${nomeEmpresa}</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Manrope:wght@600;700;800&display=swap" rel="stylesheet">
    <style>
      * { margin:0; padding:0; box-sizing:border-box; }
      body { background:#0f141b; color:#dee2ec; font-family:'Inter',sans-serif; font-size:13px; }
      h1,h2 { font-family:'Manrope',sans-serif; }
      .mapa-wrap { overflow-x:auto; margin-bottom:24px }
      .mapa-geral { width:100%; border-collapse:collapse; table-layout:fixed }
      .mapa-geral th, .mapa-geral td { padding:5px 4px !important; overflow-wrap:anywhere; word-break:break-word }
      .mapa-geral td:not(:first-child) { white-space:nowrap }
      .mapa-geral tr { break-inside:avoid }
      .mapa-geral thead { display:table-header-group }
      @media print {
        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        @page { size: landscape; margin: 10mm; }
        .doc { max-width:none !important; padding:0 !important }
        .mapa-wrap { overflow:visible }
        .mapa-geral { min-width:0 !important; width:100% !important }
      }
      ${PRINT_SAFE_CSS}
    </style></head><body>
    ${botaoVoltarApp('/m/obras')}
    <div class="doc" style="max-width:1200px;margin:0 auto;padding:40px 36px">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:24px;padding-bottom:20px;border-bottom:1px solid #3d4948">
        <div>
          <h1 style="font-size:24px;font-weight:700;color:#6ee9e0;text-transform:uppercase">Relatório Completo de Medições</h1>
          <p style="color:#bcc9c7">${grupo.tipo === 'fornecedor' ? 'Panorama de Pagamentos ao Fornecedor' : 'Panorama de Cobranças ao Cliente'}</p>
        </div>
        <div style="text-align:right">
          ${cfg.logo_url ? `<img src="${cfg.logo_url}" style="height:80px;object-fit:contain;margin-bottom:6px" />` : `<div style="font-size:18px;font-weight:900;color:#6ee9e0">${nomeEmpresa}</div>`}
          <p style="font-size:10px;color:#869391">Gerado em: ${new Date().toLocaleDateString('pt-BR')}</p>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:20px">
        <div style="background:#1b2027;border:1px solid #3d4948;border-radius:12px;padding:16px">
          <span style="font-size:10px;color:#6ee9e0;text-transform:uppercase;font-weight:700">Obra</span>
          <p style="font-size:15px;font-weight:700;margin-top:4px">${obra?.nome || ''}</p>
          <p style="font-size:12px;color:#bcc9c7">${obra?.cliente || ''}</p>
        </div>
        <div style="background:#1b2027;border:1px solid #3d4948;border-radius:12px;padding:16px">
          <span style="font-size:10px;color:#869391;text-transform:uppercase">${grupo.tipo === 'fornecedor' ? 'Fornecedor' : 'Cliente'}</span>
          <p style="font-size:15px;font-weight:700;margin-top:4px">${nomeGrupo}</p>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-bottom:20px">
        <div style="background:#1b2027;border:1px solid #3d4948;border-radius:12px;padding:16px"><span style="font-size:9px;color:#869391;text-transform:uppercase">${grupo.tipo === 'cliente' ? 'Contrato' : 'Previsto'}</span><p style="font-size:17px;font-weight:700;margin-top:4px">${moeda(previstoGrupo)}</p></div>
        <div style="background:#1b2027;border:1px solid #3d4948;border-radius:12px;padding:16px"><span style="font-size:9px;color:#869391;text-transform:uppercase">${grupo.tipo === 'cliente' ? 'Recebido' : 'Pago'}</span><p style="font-size:17px;font-weight:700;margin-top:4px;color:#6ee9e0">${moeda(pagoGrupo)}</p></div>
        <div style="background:#1b2027;border:1px solid #3d4948;border-radius:12px;padding:16px"><span style="font-size:9px;color:#869391;text-transform:uppercase">Falta ${grupo.tipo === 'cliente' ? 'Receber' : 'Pagar'}</span><p style="font-size:17px;font-weight:700;margin-top:4px;color:#ffb4ab">${moeda(faltaGrupo)}</p></div>
      </div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:20px">
        <thead>
          <tr style="background:#252a32">
            <th style="padding:8px 10px;text-align:left;font-size:10px;color:#869391;text-transform:uppercase">Medição</th>
            <th style="padding:8px 10px;text-align:center;font-size:10px;color:#869391;text-transform:uppercase">Data</th>
            <th style="padding:8px 10px;text-align:right;font-size:10px;color:#869391;text-transform:uppercase">Valor Líquido</th>
            <th style="padding:8px 10px;text-align:center;font-size:10px;color:#869391;text-transform:uppercase">Status</th>
          </tr>
        </thead>
        <tbody>${linhasHtml || `<tr><td colspan="4" style="padding:16px;text-align:center;color:#869391">Nenhuma medição registrada</td></tr>`}</tbody>
        <tfoot>
          <tr style="background:#1b2027">
            <td colspan="2" style="padding:10px;font-weight:700">TOTAL MEDIDO ATÉ AQUI</td>
            <td style="padding:10px;text-align:right;font-weight:900;color:#6ee9e0;font-size:15px">${moeda(totalLiquidoGeral)}</td>
            <td></td>
          </tr>
        </tfoot>
      </table>
      ${haAbatidas ? `<p style="color:#869391;font-size:10px;margin:-10px 0 18px">Medições com valor líquido R$ 0,00 foram integralmente abatidas do adiantamento já pago e constam como pagas.</p>` : ''}

      <h2 style="font-size:16px;font-weight:700;color:#6ee9e0;text-transform:uppercase;margin-bottom:4px">Mapa Geral de Medição</h2>
      <p style="color:#bcc9c7;font-size:11px;margin-bottom:12px">Escopo completo × cada medição × acumulado × saldo, item a item</p>
      <div class="mapa-wrap">
        <table class="mapa-geral" style="min-width:${mapaLarguraMin}px;font-size:${mapaFonte}px">
          ${mapaColgroup}
          <thead>
            <tr style="background:#252a32">
              <th rowspan="2" style="padding:6px 8px;text-align:left;font-size:9px;color:#869391;text-transform:uppercase">Serviço</th>
              <th rowspan="2" style="padding:6px 8px;text-align:center;font-size:9px;color:#869391;text-transform:uppercase">Unid.</th>
              <th rowspan="2" style="padding:6px 8px;text-align:center;font-size:9px;color:#869391;text-transform:uppercase">Qtd</th>
              <th rowspan="2" style="padding:6px 8px;text-align:right;font-size:9px;color:#869391;text-transform:uppercase">Custo Total</th>
              ${mapaCabecalhoMedicoes}
              <th colspan="2" style="padding:6px 8px;text-align:center;font-size:9px;color:#6ee9e0;text-transform:uppercase;border-left:1px solid #3d4948">Acumulado</th>
              <th colspan="2" style="padding:6px 8px;text-align:center;font-size:9px;color:#ffb4ab;text-transform:uppercase;border-left:1px solid #3d4948">Falta</th>
            </tr>
            <tr style="background:#1b2027">
              ${mapaSubcabecalhoMedicoes}
              <th style="padding:4px 8px;text-align:center;font-size:9px;color:#6ee9e0;border-left:1px solid #3d4948">%</th><th style="padding:4px 8px;text-align:center;font-size:9px;color:#6ee9e0">R$</th>
              <th style="padding:4px 8px;text-align:center;font-size:9px;color:#ffb4ab;border-left:1px solid #3d4948">%</th><th style="padding:4px 8px;text-align:center;font-size:9px;color:#ffb4ab">R$</th>
            </tr>
          </thead>
          <tbody>${mapaLinhasHtml || `<tr><td colspan="${8 + mapa.medicoesReais.length * 2}" style="padding:16px;text-align:center;color:#869391">Nenhum item de escopo encontrado para este ${grupo.tipo === 'cliente' ? 'cliente' : 'fornecedor'}</td></tr>`}</tbody>
          <tfoot>
            <tr style="background:#1b2027">
              <td colspan="3" style="padding:8px;font-weight:700">TOTAL GERAL</td>
              <td style="padding:8px;text-align:right;font-weight:700">${moeda(mapa.totalBase)}</td>
              ${mapaRodapeMedicoes}
              <td style="padding:8px;border-left:1px solid #3d4948;text-align:center;font-weight:900;color:#6ee9e0;font-size:12px">${mapa.totalPctAcum.toFixed(0)}%</td>
              <td style="padding:8px;text-align:right;font-weight:900;color:#6ee9e0;font-size:12px">${moeda(mapa.totalAcum)}</td>
              <td style="padding:8px;border-left:1px solid #3d4948;text-align:center;font-weight:900;color:#ffb4ab;font-size:12px">${mapa.totalPctFalta.toFixed(0)}%</td>
              <td style="padding:8px;text-align:right;font-weight:900;color:#ffb4ab;font-size:12px">${moeda(mapa.totalFalta)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      ${temCurvaGrupo ? `
      <div style="background:#1b2027;border:1px solid #3d4948;border-radius:12px;padding:16px;margin-bottom:20px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
          <span style="font-size:10px;color:#6ee9e0;text-transform:uppercase;font-weight:700">Curva S — Físico × Financeiro <span style="color:#869391;font-weight:400">(escala 0–${escalaMaxCurva}%)</span></span>
          <div style="display:flex;gap:12px;font-size:9px;color:#869391">
            <span><span style="display:inline-block;width:8px;height:8px;border-radius:999px;background:#6ee9e0;margin-right:4px"></span>EXECUTADO (FÍSICO)</span>
            <span><span style="display:inline-block;width:8px;height:8px;border-radius:999px;background:#ffcbac;margin-right:4px"></span>PAGO (FINANCEIRO)</span>
          </div>
        </div>
        <svg width="100%" height="220" viewBox="0 0 800 300" style="background:#171c23;border-radius:8px">
          <path d="${fisicoPath}" fill="none" stroke="#6ee9e0" stroke-width="3" />
          <path d="${financeiroPath}" fill="none" stroke="#ffcbac" stroke-width="3" stroke-dasharray="8 4" />
        </svg>
        <div style="display:flex;justify-content:space-between;margin-top:6px">
          ${eixoDatasCurva.map(d => `<span style="font-size:9px;color:#869391">${d}</span>`).join('')}
        </div>
      </div>` : `<div style="text-align:center;color:#869391;padding:20px 0;margin-bottom:20px">Dados insuficientes para montar a Curva S — mínimo de 2 medições reais.</div>`}

      ${secaoCronogramaHtml}

      <div style="display:flex;justify-content:space-between;font-size:10px;color:#869391;padding-top:16px;border-top:1px solid #3d4948">
        <span>Documento Confidencial - ${nomeEmpresa}</span>
        <span>${obra?.codigo || ''}</span>
      </div>
    </div>
    <script>window.onload = () => { window.print() }</script>
    </body></html>`

    const win = window.open('', '_blank')
    if (win) escreverRelatorio(win, html) // imagens otimizadas antes de montar o PDF
  }

  function abrirPreenchimentoMedicao(medicao: any, itensFiltrados: any[]) {
    const preench: Record<string, { valor_base: string; percentual: string }> = {}
    itensFiltrados.forEach(item => {
      const existente = medItens.find(mi => mi.medicao_id === medicao.id && mi.servico_id === item.id)
      const ultimo = ultimoRegistro(item.id, medicao.id, medicao.tipo, medicao.fornecedor, medicao.data)
      preench[item.id] = {
        valor_base: existente ? String(existente.valor_base) : (ultimo ? String(ultimo.valor_base) : String(baseParaMedicao(item, medicao.tipo))),
        percentual: existente ? String(existente.percentual_acumulado * 100) : (ultimo ? String(ultimo.percentual_acumulado * 100) : '0'),
      }
    })
    setPreenchimento(preench)
    setDescAdiantPctInput(medicao.desconto_adiantamento_pct != null ? String(Math.round(parseFloat(medicao.desconto_adiantamento_pct) * 10000) / 100) : '')
    setModoAbatInput(modoAbatimentoDe(medicao))
    setMedicaoAtiva(medicao)
    setTela('medicaoPreenchimento')
  }
  async function criarMedicao() {
    const ehAdiantamento = fMedicao.tipo === 'fornecedor' && fMedicao.adiantamento
    if (ehAdiantamento && !parseFloat(fMedicao.valor_adiantamento || '0')) return alert('Preencha o valor do adiantamento')
    if (ehAdiantamento && !fMedicao.observacao.trim()) return alert('Preencha a que se refere o adiantamento')
    const ano = new Date().getFullYear()
    const medicoesObraAno = medicoes.filter(m => m.obra_id === detalhe.id && m.numero?.startsWith('MED-' + ano))
    const numero = 'MED-' + ano + '-' + String(medicoesObraAno.length + 1).padStart(3, '0')
    const orcVinculado = orcamentos.find(o => o.obra_id === detalhe.id)
    const nova = await criar('medicoes', {
      obra_id: detalhe.id, orcamento_id: orcVinculado?.id || null, tipo: fMedicao.tipo,
      fornecedor: fMedicao.tipo === 'fornecedor' ? (fMedicao.fornecedor || null) : null,
      numero, data: fMedicao.data, observacao: fMedicao.observacao, status: 'rascunho',
      valor_adiantamento: ehAdiantamento ? parseFloat(fMedicao.valor_adiantamento) : null,
    })
    setTela('detalhe')
    if (nova?.id) {
      const [med, medIt] = await Promise.all([buscar('medicoes', '?order=data.desc'), buscar('medicao_itens', '?order=created_at')])
      setMedicoes(med); setMedItens(medIt)
      if (ehAdiantamento) return
      const svsObra = servicosObra(detalhe.id)
      const itensFiltrados = svsObra.filter(s => nova.tipo !== 'fornecedor' || !nova.fornecedor || s.fornecedor === nova.fornecedor)
      abrirPreenchimentoMedicao(nova, itensFiltrados)
    }
  }
  async function salvarPreenchimentoMedicao(itensFiltrados: any[]) {
    for (const item of itensFiltrados) {
      const p = preenchimento[item.id]
      if (!p) continue
      const existente = medItens.find(mi => mi.medicao_id === medicaoAtiva.id && mi.servico_id === item.id)
      const dados = { medicao_id: medicaoAtiva.id, servico_id: item.id, valor_base: parseFloat(p.valor_base || '0'), percentual_acumulado: parseFloat(p.percentual || '0') / 100 }
      if (existente) await editar('medicao_itens', existente.id, dados)
      else await criar('medicao_itens', dados)
    }
    const pctDigitado = descAdiantPctInput.trim() === '' ? null : Math.min(Math.max(parseFloat(descAdiantPctInput.replace(',', '.')) || 0, 0), 100) / 100
    const okPct = await editar('medicoes', medicaoAtiva.id, { desconto_adiantamento_pct: pctDigitado, modo_abatimento: modoAbatInput })
    if (!okPct) alert('Os itens foram salvos, mas não foi possível salvar o % de desconto do adiantamento. Tente novamente.')
    const [medIt, med] = await Promise.all([buscar('medicao_itens', '?order=created_at'), buscar('medicoes', '?order=data.desc')])
    setMedItens(medIt)
    setMedicoes(med)
    setMedicaoAtiva(med.find((m: any) => m.id === medicaoAtiva.id) || medicaoAtiva)
    if (okPct) alert('Medição salva!')
  }

  // Mesma logica de app/obras/page.tsx: distribui os servicos (por `ordem`) em fatias
  // sequenciais dentro do periodo da obra, gerando/atualizando cronograma_etapas por servico.
  async function distribuirCronograma(obraId: string, forceAll: boolean = false) {
    const obraRows = await buscar('obras', '?id=eq.' + obraId)
    const obra = obraRows[0]
    if (!obra?.data_inicio || !obra?.data_previsao) return
    const svsObra = (await buscar('obra_servicos', '?obra_id=eq.' + obraId))
      .sort((a: any, b: any) => (a.ordem ?? 0) - (b.ordem ?? 0))
    if (svsObra.length === 0) return
    const etapasAtuais = await buscar('cronograma_etapas', '?obra_id=eq.' + obraId)
    // Só distribui automaticamente no modo "a partir dos serviços" (mesma regra do desktop).
    if (modoEfetivoCronograma(obra, etapasAtuais) !== 'servicos') return
    const inicio = new Date(obra.data_inicio + 'T00:00:00')
    const fim = new Date(obra.data_previsao + 'T00:00:00')
    const totalDias = Math.max(Math.round((fim.getTime() - inicio.getTime()) / 86400000), svsObra.length)
    const fatia = totalDias / svsObra.length
    for (let i = 0; i < svsObra.length; i++) {
      const s = svsObra[i]
      const existente = etapasAtuais.find((e: any) => e.servico_id === s.id)
      if (existente && !forceAll) continue
      const dIni = new Date(inicio.getTime() + Math.round(i * fatia) * 86400000)
      const dFim = new Date(inicio.getTime() + (Math.round((i + 1) * fatia) - 1) * 86400000)
      const dados = { obra_id: obraId, servico_id: s.id, data_inicio_prevista: dIni.toISOString().slice(0, 10), data_fim_prevista: dFim.toISOString().slice(0, 10) }
      if (existente) await editar('cronograma_etapas', existente.id, dados)
      else await criar('cronograma_etapas', { ...dados, status: 'pendente' })
    }
    const et = await buscar('cronograma_etapas', '?order=created_at')
    setEtapas(et)
  }

  // ── Cronograma: modos de montagem, etapas manuais e histórico (mesma lógica do desktop) ──
  function atualizarObraLocal(obraId: string, dados: any) {
    setObras(prev => prev.map(o => o.id === obraId ? { ...o, ...dados } : o))
    setDetalhe((d: any) => d && d.id === obraId ? { ...d, ...dados } : d)
  }
  async function recarregarEtapas() {
    setEtapas(await buscar('cronograma_etapas', '?order=created_at'))
  }

  async function escolherModoCronograma(obra: any, modo: 'zero' | 'servicos' | 'orcamento') {
    if (modo === 'orcamento') {
      const orc = orcamentos.find(o => o.obra_id === obra.id)
      if (!orc) return alert('Esta obra não tem orçamento vinculado. Vincule um orçamento a esta obra (módulo Orçamento) para montar o cronograma a partir dele.')
      if (orcItens.filter(i => i.orcamento_id === orc.id).length === 0) return alert('O orçamento vinculado ainda não tem itens.')
    }
    if (modo === 'servicos' && servicosObra(obra.id).length === 0) return alert('Cadastre ao menos um serviço antes de montar o cronograma a partir deles.')
    const ok = await editar('obras', obra.id, { cronograma_modo: modo })
    if (!ok) return alert('Não foi possível salvar o modo do cronograma. Tente novamente.')
    atualizarObraLocal(obra.id, { cronograma_modo: modo })
    if (modo === 'servicos') {
      if (!obra.data_inicio || !obra.data_previsao) alert('Informe as datas de início e fim da obra (no desktop) para o sistema distribuir os serviços automaticamente.')
      else await distribuirCronograma(obra.id)
    }
    if (modo === 'orcamento') await importarItensOrcamentoCronograma({ ...obra, cronograma_modo: modo })
  }

  async function importarItensOrcamentoCronograma(obra: any) {
    const orc = orcamentos.find(o => o.obra_id === obra.id)
    if (!orc) return alert('Esta obra não tem orçamento vinculado.')
    const doAdicional = itensDosAdicionais(orcamentos, orcItens, obra.id)
    const itens = [...orcItens.filter(i => i.orcamento_id === orc.id), ...doAdicional]
      .sort((a, b) => ordemCategoria(a.categoria) - ordemCategoria(b.categoria) || String(a.created_at).localeCompare(String(b.created_at)))
    const atuais = await buscar('cronograma_etapas', '?obra_id=eq.' + obra.id)
    const jaTem = new Set(atuais.map((e: any) => e.orcamento_item_id).filter(Boolean))
    const novos = itens.filter(i => !jaTem.has(i.id))
    if (novos.length === 0) return alert('Todos os itens do orçamento já estão no cronograma.')
    const ultimoFim = atuais.map((e: any) => e.data_fim_prevista).filter(Boolean).sort().pop()
    let inicioISO = obra.data_inicio || hojeISO()
    if (ultimoFim && atuais.length > 0) { const d = new Date(ultimoFim + 'T00:00:00'); d.setDate(d.getDate() + 1); inicioISO = dataParaISO(d) }
    const ambientesOrc = await buscar('orcamento_ambientes', '?orcamento_id=in.(' + [...new Set([orc.id, ...doAdicional.map(i => i.orcamento_id)])].join(',') + ')')
    const calculado = calcularDatasOrcamento(novos, inicioISO, obra.dias_trabalho || 'seg_sex', bancoItens, ritmoValido(obra.ritmo_execucao), ambientesOrc)
    let ordem = Math.max(0, ...atuais.map((e: any) => e.ordem || 0))
    for (const { item, inicio, fim } of calculado) {
      await criar('cronograma_etapas', {
        obra_id: obra.id, orcamento_item_id: item.id, nome: item.servico, categoria: item.categoria || null,
        data_inicio_prevista: inicio, data_fim_prevista: fim, status: 'pendente', ordem: ++ordem,
      })
    }
    const dadosObra: any = {}
    if (!obra.data_inicio) dadosObra.data_inicio = inicioISO
    if (!obra.data_previsao) dadosObra.data_previsao = calculado[calculado.length - 1].fim
    if (Object.keys(dadosObra).length) { await editar('obras', obra.id, dadosObra); atualizarObraLocal(obra.id, dadosObra) }
    await recarregarEtapas()
  }

  async function trocarModoCronograma(obra: any) {
    const qtd = etapas.filter(e => e.obra_id === obra.id).length
    if (!confirm(`Trocar o modo de montagem apaga as ${qtd} etapa(s) atual(is) do cronograma e o histórico de alterações de datas (os serviços e o orçamento não são afetados). Continuar?`)) return
    await fetch(BASE + '/cronograma_etapas?obra_id=eq.' + obra.id, { method: 'DELETE', headers: H })
    const ok = await editar('obras', obra.id, { cronograma_modo: null })
    if (!ok) return alert('Não foi possível trocar o modo. Tente novamente.')
    atualizarObraLocal(obra.id, { cronograma_modo: null })
    await recarregarEtapas()
    setCronHistorico(await buscar('cronograma_historico', '?order=created_at.desc'))
  }

  async function salvarNovaEtapa() {
    if (!detalhe) return
    if (!fEtapa.nome.trim()) return alert('Informe o nome da etapa')
    if (fEtapa.inicio && fEtapa.fim && fEtapa.fim < fEtapa.inicio) return alert('A data final não pode ser anterior à data inicial')
    const maxOrdem = Math.max(0, ...etapas.filter(e => e.obra_id === detalhe.id).map(e => e.ordem || 0))
    const nova = await criar('cronograma_etapas', {
      obra_id: detalhe.id, nome: fEtapa.nome.trim(), categoria: fEtapa.categoria || null, fornecedor: fEtapa.fornecedor.trim() || null,
      data_inicio_prevista: fEtapa.inicio || null, data_fim_prevista: fEtapa.fim || null, status: 'pendente', ordem: maxOrdem + 1,
    })
    if (!nova?.id) return alert('Não foi possível criar a etapa. Tente novamente.')
    if (!detalhe.cronograma_modo) {
      await editar('obras', detalhe.id, { cronograma_modo: 'zero' })
      atualizarObraLocal(detalhe.id, { cronograma_modo: 'zero' })
    }
    setMostrarNovaEtapa(false)
    await recarregarEtapas()
  }

  async function excluirEtapaCronograma(linha: LinhaCronograma) {
    if (linha.origem === 'servico') return
    if (!confirm(`Remover a etapa "${linha.nome}" do cronograma?${linha.origem === 'orcamento' ? ' (o item continua no orçamento)' : ''}`)) return
    await remover('cronograma_etapas', linha.et.id)
    await recarregarEtapas()
  }

  async function renomearEtapaCronograma(et: any, nome: string) {
    const novo = nome.trim()
    if (!novo || novo === et.nome) return
    const ok = await editar('cronograma_etapas', et.id, { nome: novo })
    if (!ok) return alert('Não foi possível renomear a etapa.')
    setEtapas(prev => prev.map(x => x.id === et.id ? { ...x, nome: novo } : x))
  }

  async function aplicarAlteracaoEtapa(et: any, patch: any, registro?: { tipo: string; motivo: string }): Promise<boolean> {
    const ok = await editar('cronograma_etapas', et.id, patch)
    if (!ok) { alert('Não foi possível salvar a alteração da etapa. Tente novamente.'); return false }
    if (registro) {
      const novo = await criar('cronograma_historico', {
        etapa_id: et.id, obra_id: et.obra_id, tipo: registro.tipo, motivo: registro.motivo || null,
        inicio_anterior: et.data_inicio_prevista || null, fim_anterior: et.data_fim_prevista || null,
        inicio_novo: ('data_inicio_prevista' in patch ? patch.data_inicio_prevista : et.data_inicio_prevista) || null,
        fim_novo: ('data_fim_prevista' in patch ? patch.data_fim_prevista : et.data_fim_prevista) || null,
        status_anterior: et.status || null, status_novo: ('status' in patch ? patch.status : et.status) || null,
        usuario_email: localStorage.getItem('viga_email') || null,
      })
      if (novo?.id) setCronHistorico(prev => [novo, ...prev])
      else alert('A etapa foi alterada, mas o registro no histórico falhou.')
    }
    setEtapas(prev => prev.map(x => x.id === et.id ? { ...x, ...patch } : x))
    return true
  }

  function solicitarAlteracaoEtapa(linha: LinhaCronograma, patch: any) {
    const et = linha.et
    const mudaDataExistente = (['data_inicio_prevista', 'data_fim_prevista'] as const).some(k => k in patch && et[k] && (patch[k] || null) !== et[k])
    const viraAtrasada = patch.status === 'atrasada' && et.status !== 'atrasada'
    if (!mudaDataExistente && !viraAtrasada) { aplicarAlteracaoEtapa(et, patch); return }
    const jaAtrasada = statusVisualEtapa(et) === 'atrasada'
    const obraIniciada = !!detalhe?.data_inicio && detalhe.data_inicio <= hojeISO()
    const tipo = viraAtrasada || jaAtrasada ? 'atraso' : obraIniciada ? 'reprogramacao' : 'ajuste'
    setAlteracaoCron({ et, nome: linha.nome, patch, tipo, motivo: '' })
  }

  async function confirmarAlteracaoEtapa() {
    if (!alteracaoCron) return
    if (alteracaoCron.tipo !== 'ajuste' && !alteracaoCron.motivo.trim()) return alert('Informe o motivo da alteração — ele fica registrado no histórico da etapa.')
    const ok = await aplicarAlteracaoEtapa(alteracaoCron.et, alteracaoCron.patch, { tipo: alteracaoCron.tipo, motivo: alteracaoCron.motivo.trim() })
    if (!ok) return
    setAlteracaoCron(null)
  }

  async function reordenarServico(servico: any, direcao: -1 | 1) {
    const svsObra = ordenarServicosObra(servicosObra(servico.obra_id))
    const idx = svsObra.findIndex(s => s.id === servico.id)
    const vizinho = svsObra[idx + direcao]
    // Só reordena dentro da mesma categoria — a ordem entre categorias já é fixada pela
    // sequência de execução (Demolição antes de Pintura, etc.), não pelo campo "ordem".
    if (!vizinho || (vizinho.categoria || null) !== (servico.categoria || null)) return
    const ordemAtual = servico.ordem ?? idx
    const ordemVizinho = vizinho.ordem ?? (idx + direcao)
    await Promise.all([
      editar('obra_servicos', servico.id, { ordem: ordemVizinho }),
      editar('obra_servicos', vizinho.id, { ordem: ordemAtual }),
    ])
    await carregar()
    await distribuirCronograma(servico.obra_id, true)
  }

  // Mesmo padrao visual de gerarPDFMedicao/gerarPDFObra (desktop).
  async function gerarPDFCronograma(obra: any, linhas: LinhaCronograma[]) {
    const cfg = (await buscar('empresa_config', '?limit=1'))[0] || {}
    const nomeEmpresa = cfg.nome_empresa || 'VIGA'
    const hojeStr = hojeISO()
    const linhasHtml = linhas.map(l => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #3d4948">${l.nome}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #3d4948;color:#bcc9c7">${l.fornecedor || '—'}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #3d4948;text-align:center">${l.et.data_inicio_prevista ? dataBR(l.et.data_inicio_prevista) : '—'}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #3d4948;text-align:center">${l.et.data_fim_prevista ? dataBR(l.et.data_fim_prevista) : '—'}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #3d4948;text-align:center">${ETAPA_STATUS[statusVisualEtapa(l.et, hojeStr)] || '—'}</td>
      </tr>`).join('')
    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
    <title>Cronograma ${obra.codigo} — ${nomeEmpresa}</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Manrope:wght@600;700;800&display=swap" rel="stylesheet">
    <style>
      * { margin:0; padding:0; box-sizing:border-box; }
      body { background:#0f141b; color:#dee2ec; font-family:'Inter',sans-serif; font-size:13px; }
      h1,h2 { font-family:'Manrope',sans-serif; }
      @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
      ${PRINT_SAFE_CSS}
    </style></head><body>
    ${botaoVoltarApp('/m/obras')}
    <div style="max-width:900px;margin:0 auto;padding:40px 36px">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:24px;padding-bottom:20px;border-bottom:1px solid #3d4948">
        <div>
          <h1 style="font-size:24px;font-weight:700;color:#6ee9e0;text-transform:uppercase">Cronograma da Obra</h1>
          <p style="color:#bcc9c7">Serviços, datas previstas e status</p>
        </div>
        <div style="text-align:right">
          ${cfg.logo_url ? `<img src="${cfg.logo_url}" style="height:80px;object-fit:contain;margin-bottom:6px" />` : `<div style="font-size:18px;font-weight:900;color:#6ee9e0">${nomeEmpresa}</div>`}
          <p style="font-size:10px;color:#869391">Ref: ${obra.codigo}</p>
          <p style="font-size:10px;color:#869391">Gerado em: ${new Date().toLocaleDateString('pt-BR')}</p>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:20px">
        <div style="background:#1b2027;border:1px solid #3d4948;border-radius:12px;padding:16px">
          <span style="font-size:10px;color:#6ee9e0;text-transform:uppercase;font-weight:700">Obra</span>
          <p style="font-size:15px;font-weight:700;margin-top:4px">${obra?.nome || ''}</p>
          <p style="font-size:12px;color:#bcc9c7">${obra?.cliente || ''}</p>
        </div>
        <div style="background:#1b2027;border:1px solid #3d4948;border-radius:12px;padding:16px">
          <span style="font-size:10px;color:#869391;text-transform:uppercase">Período Previsto</span>
          <p style="font-size:15px;font-weight:700;margin-top:4px">${obra.data_inicio ? dataBR(obra.data_inicio) : '—'} — ${obra.data_previsao ? dataBR(obra.data_previsao) : '—'}</p>
        </div>
      </div>
      ${obra.data_inicio && obra.data_previsao ? htmlGantt(new Date(obra.data_inicio + 'T00:00:00'), new Date(obra.data_previsao + 'T00:00:00'), linhas.map(l => ({ nome: l.nome, fornecedor: l.fornecedor, inicioPrevisto: l.et.data_inicio_prevista, fimPrevisto: l.et.data_fim_prevista, status: statusVisualEtapa(l.et, hojeStr) }))) : ''}
      <table style="width:100%;border-collapse:collapse;margin-bottom:20px">
        <thead>
          <tr style="background:#252a32">
            <th style="padding:8px 10px;text-align:left;font-size:10px;color:#869391;text-transform:uppercase">Serviço</th>
            <th style="padding:8px 10px;text-align:left;font-size:10px;color:#869391;text-transform:uppercase">Fornecedor</th>
            <th style="padding:8px 10px;text-align:center;font-size:10px;color:#869391;text-transform:uppercase">Início</th>
            <th style="padding:8px 10px;text-align:center;font-size:10px;color:#869391;text-transform:uppercase">Fim</th>
            <th style="padding:8px 10px;text-align:center;font-size:10px;color:#869391;text-transform:uppercase">Status</th>
          </tr>
        </thead>
        <tbody>${linhasHtml}</tbody>
      </table>
    </div>
    <script>window.onload = () => { window.print() }</script>
    </body></html>`
    const win = window.open('', '_blank')
    if (win) escreverRelatorio(win, html) // imagens otimizadas antes de montar o PDF
  }

  // Mesmo padrao visual/logico de gerarPDFObra (desktop): resumo, curva S, Gantt, curva ABC e financeiro.
  async function gerarPDFObra(obra: any, observacoesTexto: string) {
    const cfg = (await buscar('empresa_config', '?limit=1'))[0] || {}
    const nomeEmpresa = cfg.nome_empresa || 'VIGA'
    const custos = custosObra(obra.id)
    const receitas = receitasObra(obra.id)
    const contrato = valorTotalObra(obra, orcamentos)
    const contratoOriginal = parseFloat(obra.valor_contrato || 0)
    const adicionaisPdf = adicionaisDaObra(orcamentos, obra.id).filter((o: any) => o.status === 'aprovado')
    const margem = obra.gerenciamento ? receitas : receitas - custos
    const margemPrevistaPct = contrato > 0 ? (obra.gerenciamento ? (receitas / contrato) * 100 : ((contrato - custos) / contrato) * 100) : 0

    const svsObra = servicos.filter(s => s.obra_id === obra.id)
    const etapasObra = etapas.filter(e => e.obra_id === obra.id)
    const medicoesObra = medicoes.filter(m => m.obra_id === obra.id)

    const totalItens = svsObra.reduce((a, s) => a + parseFloat(s.valor_previsto || 0), 0)
    let progressoFisico = 0
    if (totalItens > 0) {
      const acumFisico = svsObra.reduce((acc, item) => {
        const registros = medItens
          .filter(mi => mi.servico_id === item.id)
          .map(mi => ({ ...mi, medicao: medicoesObra.find(m => m.id === mi.medicao_id) }))
          .filter((mi): mi is any => !!mi.medicao)
          .sort((a, b) => new Date(b.medicao.data).getTime() - new Date(a.medicao.data).getTime())
        const ultimo = registros[0]
        return acc + (ultimo ? ultimo.valor_base * ultimo.percentual_acumulado : 0)
      }, 0)
      progressoFisico = Math.min((acumFisico / totalItens) * 100, 100)
    } else {
      progressoFisico = pct(custos, contrato)
    }

    const inicio = obra.data_inicio ? new Date(obra.data_inicio) : new Date()
    const fim = obra.data_previsao ? new Date(obra.data_previsao) : new Date(inicio.getTime() + 180 * 86400000)
    const hoje = new Date()

    const planPontos = etapasObra
      .filter(e => e.data_fim_prevista)
      .map(e => ({ data: new Date(e.data_fim_prevista), item: svsObra.find(s => s.id === e.servico_id) }))
      .filter((p): p is { data: Date; item: any } => !!p.item)
      .sort((a, b) => a.data.getTime() - b.data.getTime())
    let acumPlan = 0
    const planSerie: { data: Date; pct: number }[] = [{ data: inicio, pct: 0 }]
    planPontos.forEach(p => {
      acumPlan += parseFloat(p.item.valor_previsto || 0)
      planSerie.push({ data: p.data, pct: totalItens > 0 ? Math.min((acumPlan / totalItens) * 100, 100) : 0 })
    })
    if (planSerie.length === 1) planSerie.push({ data: fim, pct: 0 })

    const datasMedicoes = Array.from(new Set(medicoesObra.map(m => m.data))).sort()
    const realSerie: { data: Date; pct: number }[] = [{ data: inicio, pct: 0 }]
    datasMedicoes.forEach(d => {
      const dataD = new Date(d as string)
      let acum = 0
      svsObra.forEach(item => {
        const registros = medItens
          .filter(mi => mi.servico_id === item.id)
          .map(mi => ({ ...mi, medicao: medicoesObra.find(m => m.id === mi.medicao_id) }))
          .filter((mi): mi is any => !!mi.medicao && new Date(mi.medicao.data) <= dataD)
          .sort((a, b) => new Date(b.medicao.data).getTime() - new Date(a.medicao.data).getTime())
        if (registros[0]) acum += registros[0].valor_base * registros[0].percentual_acumulado
      })
      realSerie.push({ data: dataD, pct: totalItens > 0 ? Math.min((acum / totalItens) * 100, 100) : 0 })
    })

    const totalMs = Math.max(fim.getTime() - inicio.getTime(), 1)
    function serieParaPath(serie: { data: Date; pct: number }[]) {
      return serie.map((p, i) => {
        const x = Math.max(0, Math.min(800, ((p.data.getTime() - inicio.getTime()) / totalMs) * 800))
        const y = 300 - (p.pct / 100) * 300
        return (i === 0 ? 'M ' : 'L ') + x.toFixed(1) + ' ' + y.toFixed(1)
      }).join(' ')
    }
    const planPath = serieParaPath(planSerie)
    const realPath = serieParaPath(realSerie)
    const hojeX = Math.max(0, Math.min(800, ((hoje.getTime() - inicio.getTime()) / totalMs) * 800))
    const temCurva = etapasObra.some(e => e.data_fim_prevista) || medicoesObra.length > 0

    const mesesEixo: string[] = []
    for (let i = 0; i <= 6; i++) {
      const d = new Date(inicio.getTime() + (totalMs * i) / 6)
      mesesEixo.push(d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '').toUpperCase())
    }

    const lancD = lancs.filter(l => l.obra_id === obra.id)
    const gastD = gastos.filter(g => g.obra_id === obra.id)
    const movimentos = [
      ...lancD.map((l: any) => ({ data: l.data, descricao: l.descricao, categoria: l.categoria, valor: parseFloat(l.valor || 0), tipo: l.tipo, status: l.status })),
      ...gastD.map((g: any) => ({ data: g.data, descricao: g.descricao, categoria: g.categoria, valor: parseFloat(g.valor || 0), tipo: 'saida', status: 'pago' })),
    ].sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime()).slice(0, 12)

    const custosPorGrupo: Record<string, number> = {}
    ;[...lancD.filter((l: any) => l.tipo === 'saida'), ...gastD].forEach((m: any) => {
      const g = grupoCusto(m.categoria || '')
      custosPorGrupo[g] = (custosPorGrupo[g] || 0) + parseFloat(m.valor || 0)
    })
    const totalCustosGrupo = Object.values(custosPorGrupo).reduce((a, b) => a + b, 0) || 1
    const gruposOrdem = ['Materiais & Insumos', 'Mão de Obra Direta', 'Equipamentos & Logística', 'Custos Indiretos']
    const coresBucket: Record<string, string> = {
      'Materiais & Insumos': '#6ee9e0',
      'Mão de Obra Direta': '#cebdff',
      'Equipamentos & Logística': '#ffcbac',
      'Custos Indiretos': '#869391',
    }

    const roi = custos > 0 ? (margem / custos) * 100 : 0

    // Curva ABC: serviços ordenados por valor previsto, classificados pelo peso acumulado
    // no orçamento (A até 80%, B até 95%, C o restante) — ajuda a priorizar o controle.
    const svsOrdenadosABC = svsObra.slice().sort((a, b) => parseFloat(b.valor_previsto || 0) - parseFloat(a.valor_previsto || 0))
    const totalPrevistoABC = svsOrdenadosABC.reduce((a, s) => a + parseFloat(s.valor_previsto || 0), 0) || 1
    let acumABC = 0
    const curvaAbcHtml = svsOrdenadosABC.map(s => {
      const valor = parseFloat(s.valor_previsto || 0)
      const pctInd = (valor / totalPrevistoABC) * 100
      const acumAntes = acumABC
      acumABC += pctInd
      const classe = acumAntes < 80 ? 'A' : acumAntes < 95 ? 'B' : 'C'
      const corClasse = classe === 'A' ? '#6ee9e0' : classe === 'B' ? '#ffcbac' : '#869391'
      return `
        <tr>
          <td style="padding:8px 10px;border-bottom:1px solid #3d4948">${s.nome}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #3d4948;text-align:right">${moeda(valor)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #3d4948;text-align:center">${pctInd.toFixed(1)}%</td>
          <td style="padding:8px 10px;border-bottom:1px solid #3d4948;text-align:center">${acumABC.toFixed(1)}%</td>
          <td style="padding:8px 10px;border-bottom:1px solid #3d4948;text-align:center"><span style="padding:2px 8px;border-radius:4px;background:${corClasse}22;color:${corClasse};font-weight:700">${classe}</span></td>
        </tr>`
    }).join('')

    const ganttObraHtml = obra.data_inicio && obra.data_previsao
      ? htmlGantt(inicio, fim, ordenarLinhasCronograma(montarLinhasCronograma(etapasObra, svsObra, orcItens), modoEfetivoCronograma(obra, etapasObra), ordemCategoria).linhas.map(l => (
          { nome: l.nome, fornecedor: l.fornecedor, inicioPrevisto: l.et.data_inicio_prevista, fimPrevisto: l.et.data_fim_prevista, status: statusVisualEtapa(l.et) }
        )))
      : '<div class="card" style="text-align:center;color:#869391;padding:30px 0">Informe as datas de início e fim da obra para gerar o Gantt.</div>'

    const movimentosHtml = movimentos.map(m => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #3d4948;font-family:'JetBrains Mono',monospace;font-size:12px">${dataBR(m.data)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #3d4948">${m.descricao || ''}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #3d4948;color:#bcc9c7;font-size:12px">${m.categoria || '—'}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #3d4948;text-align:right;color:${m.tipo === 'entrada' ? '#6ee9e0' : '#ffb4ab'}">${m.tipo === 'entrada' ? '+' : '-'}${moeda(m.valor)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #3d4948;text-align:center">
          <span style="font-size:9px;font-weight:700;padding:2px 8px;border-radius:4px;background:${m.status === 'pago' ? '#6ee9e01a' : '#ffcbac1a'};color:${m.status === 'pago' ? '#6ee9e0' : '#ffcbac'};text-transform:uppercase">${m.status === 'pago' ? 'Pago/Recebido' : 'Pendente'}</span>
        </td>
      </tr>`).join('')

    const distribuicaoHtml = gruposOrdem.filter(g => custosPorGrupo[g] > 0).map(g => {
      const percentual = (custosPorGrupo[g] / totalCustosGrupo) * 100
      return `
      <div style="margin-bottom:14px">
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px">
          <span>${g}</span>
          <span style="font-family:'JetBrains Mono',monospace;color:${coresBucket[g]}">${percentual.toFixed(0)}%</span>
        </div>
        <div style="height:8px;background:#30353d;border-radius:999px;overflow:hidden">
          <div style="height:100%;width:${percentual}%;background:${coresBucket[g]}"></div>
        </div>
      </div>`
    }).join('')

    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
    <title>Relatório ${obra.codigo} — ${nomeEmpresa}</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Manrope:wght@600;700;800&family=JetBrains+Mono:wght@500&display=swap" rel="stylesheet">
    <style>
      * { margin:0; padding:0; box-sizing:border-box; }
      body { background:#0f141b; color:#dee2ec; font-family:'Inter',sans-serif; font-size:13px; }
      h1,h2,h3 { font-family:'Manrope',sans-serif; }
      .page { max-width:900px; margin:0 auto; padding:40px 36px; }
      .card { background:#1b2027; border:1px solid #3d4948; border-radius:12px; padding:20px; }
      @media print {
        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .page { break-after: page; }
        .page:last-child { break-after: auto; }
      }
      ${PRINT_SAFE_CSS}
    </style></head><body>
    ${botaoVoltarApp('/m/obras')}

    <!-- PÁGINA 1 -->
    <div class="page">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:24px;padding-bottom:20px;border-bottom:1px solid #3d4948">
        <div style="display:flex;align-items:center;gap:12px">
          <div style="width:44px;height:44px;background:#6ee9e0;border-radius:12px;display:flex;align-items:center;justify-content:center;font-weight:900;color:#003734;font-size:20px">${nomeEmpresa.charAt(0)}</div>
          <div>
            <h1 style="font-size:20px;font-weight:800;color:#6ee9e0;text-transform:uppercase">${nomeEmpresa}</h1>
            <p style="font-size:9px;color:#869391;text-transform:uppercase;letter-spacing:0.08em">Construction System</p>
          </div>
        </div>
        <div style="text-align:right">
          <h2 style="font-size:16px;font-weight:600">Relatório de Status de Projeto</h2>
          <p style="font-size:10px;color:#869391">Gerado em: ${new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })}</p>
          <p style="font-size:10px;color:#6ee9e0;font-weight:700">Ref: ${obra.codigo}</p>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:2fr 1fr;gap:12px;margin-bottom:20px">
        <div class="card">
          <span style="font-size:10px;color:#6ee9e0;text-transform:uppercase;font-weight:700">Resumo do Projeto</span>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:8px">
            <div><span style="font-size:9px;color:#869391;text-transform:uppercase;display:block">Projeto</span><span style="font-size:14px;font-weight:600">${obra.nome}</span></div>
            <div><span style="font-size:9px;color:#869391;text-transform:uppercase;display:block">Cliente</span><span style="font-size:14px;font-weight:600">${obra.cliente}${obra.contato_nome ? ' <span style="font-weight:400;color:#bcc9c7;font-size:12px">(A/C ' + obra.contato_nome + ')</span>' : ''}</span></div>
            <div><span style="font-size:9px;color:#869391;text-transform:uppercase;display:block">Localização</span><span style="font-size:14px;font-weight:600">${obra.endereco || '—'}</span></div>
            <div><span style="font-size:9px;color:#869391;text-transform:uppercase;display:block">Cronograma</span><span style="font-size:14px;font-weight:600">${obra.data_inicio ? dataBR(obra.data_inicio) : '—'} — ${obra.data_previsao ? dataBR(obra.data_previsao) : '—'}</span></div>
          </div>
        </div>
        <div class="card" style="display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center">
          <span style="font-size:10px;color:#869391;text-transform:uppercase;margin-bottom:8px">Progresso Atual</span>
          <svg width="88" height="88" viewBox="0 0 96 96" style="transform:rotate(-90deg)">
            <circle cx="48" cy="48" r="40" fill="transparent" stroke="#30353d" stroke-width="8" />
            <circle cx="48" cy="48" r="40" fill="transparent" stroke="#6ee9e0" stroke-width="8" stroke-dasharray="251.2" stroke-dashoffset="${(251.2 * (1 - progressoFisico / 100)).toFixed(1)}" stroke-linecap="round" />
          </svg>
          <div style="margin-top:-56px;font-size:20px;font-weight:700">${progressoFisico.toFixed(0)}%</div>
          <div style="margin-top:36px;font-size:11px;color:#6ee9e0">${obraAtrasada(obra) ? 'Status: Atrasada' : 'Status: Conforme Cronograma'}</div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-bottom:20px">
        <div class="card">
          <span style="font-size:9px;color:#869391;text-transform:uppercase">Valor de Contrato</span>
          <p style="font-size:18px;font-weight:700;margin-top:4px">${moeda(contrato)}</p>${adicionaisPdf.length ? `<p style="font-size:9px;margin-top:4px;line-height:1.5">Contrato original ${moeda(contratoOriginal)}${adicionaisPdf.map((a: any) => `<br>+ ${String(a.titulo_adicional || a.codigo).replace(/</g, '&lt;')}: ${moeda(valorDoOrcamento(a))}`).join('')}</p>` : ''}
        </div>
        <div class="card">
          <span style="font-size:9px;color:#869391;text-transform:uppercase">Custo Total Atual</span>
          <p style="font-size:18px;font-weight:700;margin-top:4px;color:#ffcbac">${moeda(custos)}</p>
        </div>
        <div class="card">
          <span style="font-size:9px;color:#869391;text-transform:uppercase">Margem Prevista</span>
          <p style="font-size:18px;font-weight:700;margin-top:4px;color:${margemPrevistaPct >= 0 ? '#6ee9e0' : '#ffb4ab'}">${margemPrevistaPct.toFixed(1)}%</p>
        </div>
      </div>

      ${temCurva ? `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
          <span style="font-size:10px;color:#6ee9e0;text-transform:uppercase;font-weight:700">Curva S - Evolução Físico-Financeira</span>
          <div style="display:flex;gap:12px;font-size:9px;color:#869391">
            <span><span style="display:inline-block;width:8px;height:8px;border-radius:999px;background:#6ee9e0;margin-right:4px"></span>PLANEJADO</span>
            <span><span style="display:inline-block;width:8px;height:8px;border-radius:999px;background:#ffcbac;margin-right:4px"></span>REALIZADO</span>
          </div>
        </div>
        <svg width="100%" height="220" viewBox="0 0 800 300" style="background:#171c23;border-radius:8px">
          <path d="${planPath}" fill="none" stroke="#6ee9e0" stroke-width="3" stroke-dasharray="8 4" opacity="0.7" />
          <path d="${realPath}" fill="none" stroke="#ffcbac" stroke-width="4" />
          <line x1="${hojeX.toFixed(1)}" y1="0" x2="${hojeX.toFixed(1)}" y2="300" stroke="#869391" stroke-width="1" stroke-dasharray="4 4" />
          <text x="${(hojeX + 5).toFixed(1)}" y="16" fill="#869391" font-size="10" font-weight="700">HOJE</text>
        </svg>
        <div style="display:flex;justify-content:space-between;margin-top:6px">
          ${mesesEixo.map(m => `<span style="font-size:9px;color:#869391">${m}</span>`).join('')}
        </div>
      </div>` : `<div class="card" style="text-align:center;color:#869391;padding:30px 0">Sem cronograma ou medições registradas para montar a Curva S.</div>`}

      <div style="display:flex;justify-content:space-between;margin-top:24px;padding-top:16px;border-top:1px solid #3d4948;font-size:9px;color:#869391;text-transform:uppercase">
        <span>Documento Confidencial - ${nomeEmpresa} Construction System</span>
        <span>Página 1 de 3</span>
      </div>
    </div>

    <!-- PÁGINA 2 -->
    <div class="page">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;padding-bottom:12px;border-bottom:1px solid #3d4948">
        <span style="font-size:14px;font-weight:800;color:#6ee9e0">${nomeEmpresa}</span>
        <span style="font-size:10px;color:#869391;text-transform:uppercase">Cronograma e Curva ABC</span>
      </div>

      <div style="margin-bottom:20px">
        <span style="font-size:10px;color:#6ee9e0;text-transform:uppercase;font-weight:700">Cronograma da Obra</span>
        <div style="margin-top:8px">${ganttObraHtml}</div>
      </div>

      <div style="margin-bottom:20px">
        <span style="font-size:10px;color:#6ee9e0;text-transform:uppercase;font-weight:700">Curva ABC — Peso dos Serviços no Orçamento</span>
        <table style="width:100%;border-collapse:collapse;margin-top:8px">
          <thead>
            <tr style="background:#252a32">
              <th style="padding:8px 10px;text-align:left;font-size:9px;color:#869391;text-transform:uppercase">Serviço</th>
              <th style="padding:8px 10px;text-align:right;font-size:9px;color:#869391;text-transform:uppercase">Previsto</th>
              <th style="padding:8px 10px;text-align:center;font-size:9px;color:#869391;text-transform:uppercase">% Individual</th>
              <th style="padding:8px 10px;text-align:center;font-size:9px;color:#869391;text-transform:uppercase">% Acumulado</th>
              <th style="padding:8px 10px;text-align:center;font-size:9px;color:#869391;text-transform:uppercase">Classe</th>
            </tr>
          </thead>
          <tbody>${curvaAbcHtml || '<tr><td colspan="5" style="padding:16px;text-align:center;color:#869391">Nenhum serviço cadastrado</td></tr>'}</tbody>
        </table>
      </div>

      <div style="display:flex;justify-content:space-between;margin-top:24px;padding-top:16px;border-top:1px solid #3d4948;font-size:9px;color:#869391;text-transform:uppercase">
        <span>Documento Confidencial - ${nomeEmpresa} Construction System</span>
        <span>Página 2 de 3</span>
      </div>
    </div>

    <!-- PÁGINA 3 -->
    <div class="page">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;padding-bottom:12px;border-bottom:1px solid #3d4948">
        <span style="font-size:14px;font-weight:800;color:#6ee9e0">${nomeEmpresa}</span>
        <span style="font-size:10px;color:#869391;text-transform:uppercase">Análise Financeira Detalhada</span>
      </div>

      <div style="margin-bottom:20px">
        <span style="font-size:10px;color:#6ee9e0;text-transform:uppercase;font-weight:700">Movimentações Financeiras</span>
        <table style="width:100%;border-collapse:collapse;margin-top:8px">
          <thead>
            <tr style="background:#252a32">
              <th style="padding:8px 10px;text-align:left;font-size:9px;color:#869391;text-transform:uppercase">Data</th>
              <th style="padding:8px 10px;text-align:left;font-size:9px;color:#869391;text-transform:uppercase">Descrição</th>
              <th style="padding:8px 10px;text-align:left;font-size:9px;color:#869391;text-transform:uppercase">Categoria</th>
              <th style="padding:8px 10px;text-align:right;font-size:9px;color:#869391;text-transform:uppercase">Valor</th>
              <th style="padding:8px 10px;text-align:center;font-size:9px;color:#869391;text-transform:uppercase">Status</th>
            </tr>
          </thead>
          <tbody>${movimentosHtml || '<tr><td colspan="5" style="padding:16px;text-align:center;color:#869391">Nenhuma movimentação registrada</td></tr>'}</tbody>
        </table>
      </div>

      <div style="display:grid;grid-template-columns:1.4fr 1fr;gap:16px;margin-bottom:20px">
        <div>
          <span style="font-size:10px;color:#6ee9e0;text-transform:uppercase;font-weight:700">Distribuição de Custos</span>
          <div class="card" style="margin-top:8px">${distribuicaoHtml || '<p style="color:#869391;text-align:center">Sem custos lançados ainda</p>'}</div>
        </div>
        <div>
          <span style="font-size:10px;color:#869391;text-transform:uppercase">Resumo da Margem</span>
          <div class="card" style="margin-top:8px">
            <div style="display:flex;justify-content:space-between;padding-bottom:8px;border-bottom:1px solid #3d4948;margin-bottom:8px">
              <span style="font-size:12px;color:#bcc9c7">Receita Bruta</span><span style="font-family:'JetBrains Mono',monospace">${moeda(receitas)}</span>
            </div>
            <div style="display:flex;justify-content:space-between;padding-bottom:8px;border-bottom:1px solid #3d4948;margin-bottom:8px">
              <span style="font-size:12px;color:#bcc9c7">Despesas Totais</span><span style="font-family:'JetBrains Mono',monospace;color:#ffb4ab">${moeda(custos)}</span>
            </div>
            <div style="display:flex;justify-content:space-between">
              <span style="font-size:12px;color:#bcc9c7">Lucro Operacional</span><span style="font-family:'JetBrains Mono',monospace;font-weight:700;color:${margem >= 0 ? '#6ee9e0' : '#ffb4ab'}">${moeda(margem)}</span>
            </div>
            <div style="text-align:center;margin-top:16px;padding-top:12px;border-top:1px solid #3d4948">
              <p style="font-size:9px;color:#869391;text-transform:uppercase">ROI sobre Custos</p>
              <p style="font-size:20px;font-weight:800;color:#6ee9e0">${roi.toFixed(1)}%</p>
            </div>
          </div>
        </div>
      </div>

      ${observacoesTexto ? `
      <div style="margin-bottom:20px">
        <span style="font-size:10px;color:#6ee9e0;text-transform:uppercase;font-weight:700">Observações Técnicas e Riscos</span>
        <div class="card" style="margin-top:8px;white-space:pre-wrap;color:#bcc9c7;font-size:12px">${observacoesTexto}</div>
      </div>` : ''}

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:32px;margin-top:40px;padding-top:16px">
        <div style="text-align:center">
          <div style="width:100%;height:1px;background:#3d4948;margin-bottom:8px"></div>
          <p style="font-size:11px;font-weight:700;text-transform:uppercase">${obra.responsavel || 'Responsável Técnico'}</p>
          <p style="font-size:9px;color:#869391;text-transform:uppercase">Responsável Técnico</p>
        </div>
        <div style="text-align:center">
          <div style="width:100%;height:1px;background:#3d4948;margin-bottom:8px"></div>
          <p style="font-size:11px;font-weight:700;text-transform:uppercase">${obra.cliente}</p>
          <p style="font-size:9px;color:#869391;text-transform:uppercase">Cliente / Contratante</p>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;margin-top:24px;padding-top:16px;border-top:1px solid #3d4948;font-size:9px;color:#869391;text-transform:uppercase">
        <span>${nomeEmpresa} Construction Management System</span>
        <span>Página 3 de 3</span>
      </div>
    </div>

    <script>window.onload = () => { window.print() }</script>
    </body></html>`

    const win = window.open('', '_blank')
    if (win) escreverRelatorio(win, html) // imagens otimizadas antes de montar o PDF
  }

  // Relatório de Visita em PDF — mesmo padrão visual/lógico de app/obras/page.tsx (desktop).
  async function gerarPDFRelatorioVisita(obra: any, visita: any) {
    const cfg = (await buscar('empresa_config', '?limit=1'))[0] || {}
    const nomeEmpresa = cfg.nome_empresa || 'VIGA'
    const climaLabel = CLIMA_OPCOES.find(c => c.v === visita.clima)?.l || visita.clima || '—'
    const fotos: { url: string; descricao: string }[] = Array.isArray(visita.fotos) ? visita.fotos : []

    const equipeHtml = (visita.equipe_presente || []).length
      ? (visita.equipe_presente as string[]).map((n: string) => `<span style="display:inline-block;background:#1b2027;border:1px solid #3d4948;border-radius:999px;padding:4px 12px;font-size:11px;margin:0 6px 6px 0">${n}</span>`).join('')
      : '<span style="color:#869391;font-size:12px">Nenhum nome registrado</span>'

    const fotosHtml = fotos.length
      ? fotos.map((f, i) => `
        <div style="background:#1b2027;border:1px solid #3d4948;border-radius:12px;overflow:hidden;margin-bottom:16px;break-inside:avoid">
          <img src="${f.url}" style="width:100%;max-height:420px;object-fit:cover;display:block" />
          <div style="padding:10px 14px">
            <span style="font-size:10px;color:#6ee9e0;font-weight:700">FOTO ${i + 1}</span>
            <p style="font-size:12px;color:#bcc9c7;margin-top:2px">${f.descricao || 'Sem descrição'}</p>
          </div>
        </div>`).join('')
      : '<p style="color:#869391;text-align:center;padding:20px 0">Nenhuma foto anexada</p>'

    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
    <title>Relatório de Visita — ${dataBR(visita.data)} — ${nomeEmpresa}</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Manrope:wght@600;700;800&display=swap" rel="stylesheet">
    <style>
      * { margin:0; padding:0; box-sizing:border-box; }
      body { background:#0f141b; color:#dee2ec; font-family:'Inter',sans-serif; font-size:13px; }
      h1,h2 { font-family:'Manrope',sans-serif; }
      @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
      ${PRINT_SAFE_CSS}
    </style></head><body>
    ${botaoVoltarApp('/m/obras')}
    <div style="max-width:900px;margin:0 auto;padding:40px 36px">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:24px;padding-bottom:20px;border-bottom:1px solid #3d4948">
        <div>
          <h1 style="font-size:24px;font-weight:700;color:#6ee9e0;text-transform:uppercase">Relatório de Visita Técnica</h1>
          <p style="color:#bcc9c7">${climaLabel}</p>
        </div>
        <div style="text-align:right">
          ${cfg.logo_url ? `<img src="${cfg.logo_url}" style="height:80px;object-fit:contain;margin-bottom:6px" />` : `<div style="font-size:18px;font-weight:900;color:#6ee9e0">${nomeEmpresa}</div>`}
          <p style="font-size:10px;color:#869391">Data da visita: ${dataBR(visita.data)}</p>
          <p style="font-size:10px;color:#869391">Gerado em: ${new Date().toLocaleDateString('pt-BR')}</p>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:20px">
        <div style="background:#1b2027;border:1px solid #3d4948;border-radius:12px;padding:16px">
          <span style="font-size:10px;color:#6ee9e0;text-transform:uppercase;font-weight:700">Obra</span>
          <p style="font-size:15px;font-weight:700;margin-top:4px">${obra?.nome || ''}</p>
          <p style="font-size:12px;color:#bcc9c7">${obra?.cliente || ''}</p>
        </div>
        <div style="background:#1b2027;border:1px solid #3d4948;border-radius:12px;padding:16px">
          <span style="font-size:10px;color:#869391;text-transform:uppercase">Equipe presente</span>
          <div style="margin-top:8px">${equipeHtml}</div>
        </div>
      </div>
      <div style="background:#1b2027;border:1px solid #3d4948;border-radius:12px;padding:16px;margin-bottom:16px">
        <span style="font-size:10px;color:#6ee9e0;text-transform:uppercase;font-weight:700">Atividades / Descrição da Visita</span>
        <p style="margin-top:8px;line-height:1.6;white-space:pre-wrap">${visita.descricao || '—'}</p>
      </div>
      ${visita.pendencias ? `<div style="background:#1b2027;border:1px solid #ffcbac4d;border-radius:12px;padding:16px;margin-bottom:20px">
        <span style="font-size:10px;color:#ffcbac;text-transform:uppercase;font-weight:700">⚠ Pendências / Próximos Passos</span>
        <p style="margin-top:8px;line-height:1.6;white-space:pre-wrap">${visita.pendencias}</p>
      </div>` : ''}
      <div style="margin-bottom:12px">
        <span style="font-size:10px;color:#6ee9e0;text-transform:uppercase;font-weight:700">Registro Fotográfico</span>
      </div>
      ${fotosHtml}
      <div style="display:flex;justify-content:space-between;margin-top:32px;padding-top:16px;border-top:1px solid #3d4948;font-size:9px;color:#869391;text-transform:uppercase">
        <span>Documento gerado por ${nomeEmpresa}</span>
        <span>${dataBR(visita.data)}</span>
      </div>
    </div>
    <script>window.onload = () => { window.print() }</script>
    </body></html>`

    const win = window.open('', '_blank')
    if (win) escreverRelatorio(win, html) // imagens otimizadas antes de montar o PDF
  }

  async function confirmarProgramarPagamento(totalLiquido: number) {
    if (!medicaoAtiva || !dataProgramar) return
    if (medicaoAtiva.lancamento_id) {
      await editar('lancamentos', medicaoAtiva.lancamento_id, { data_vencimento: dataProgramar })
      await editar('medicoes', medicaoAtiva.id, { data_pagamento_programada: dataProgramar })
    } else {
      const dados = {
        data: hojeISO(),
        descricao: 'Medição ' + medicaoAtiva.numero + (medicaoAtiva.fornecedor ? ' — ' + medicaoAtiva.fornecedor : ''),
        tipo: medicaoAtiva.tipo === 'fornecedor' ? 'saida' : 'entrada',
        valor: arred2(Math.abs(totalLiquido)), categoria: 'Medição de obra', status: 'pendente',
        data_vencimento: dataProgramar, obra_id: detalhe.id,
      }
      const lanc = await criar('lancamentos', dados)
      if (lanc?.id) await editar('medicoes', medicaoAtiva.id, { data_pagamento_programada: dataProgramar, lancamento_id: lanc.id })
    }
    const [med, lc] = await Promise.all([buscar('medicoes', '?order=data.desc'), buscar('lancamentos', '?order=data.desc')])
    setMedicoes(med); setLancs(lc)
    setMedicaoAtiva(med.find((m: any) => m.id === medicaoAtiva.id) || null)
    setMostrarProgramar(false)
  }
  // Mesmo motivo do desktop: numa obra de Gerenciamento esse lançamento não aparece nas
  // telas do Financeiro (não é dinheiro da Inverso), então confirmar o pagamento só é
  // possível aqui, na aba Medições.
  // Alinha o lançamento financeiro ao valor a pagar calculado hoje (valor zero remove o lançamento).
  async function ajustarLancamentoMedicao(medicao: any, valor: number) {
    const lanc = lancs.find((l: any) => l.id === medicao.lancamento_id)
    if (!lanc) return
    const zerado = valor <= 0.005
    const msg = zerado
      ? `O valor a pagar desta medição é R$ 0,00 (tudo abatido do adiantamento), mas existe um lançamento de ${moeda(parseFloat(lanc.valor || 0))} (${lanc.status === 'pago' ? 'pago' : 'pendente'}). Remover esse lançamento?`
      : `Alterar o lançamento de ${moeda(parseFloat(lanc.valor || 0))} para ${moeda(valor)}?`
    if (!confirm(msg)) return
    if (zerado) {
      const okLink = await editar('medicoes', medicao.id, { lancamento_id: null, data_pagamento_programada: null })
      if (!okLink) return alert('Não foi possível desvincular o lançamento. Tente novamente.')
      await remover('lancamentos', lanc.id)
    } else {
      const ok = await editar('lancamentos', lanc.id, { valor: arred2(valor) })
      if (!ok) return alert('Não foi possível ajustar o lançamento. Tente novamente.')
    }
    const [med, lc] = await Promise.all([buscar('medicoes', '?order=data.desc'), buscar('lancamentos', '?order=data.desc')])
    setMedicoes(med); setLancs(lc)
    setMedicaoAtiva(med.find((m: any) => m.id === medicao.id) || null)
  }

  async function marcarMedicaoPaga(lancamentoId: string) {
    const ok = await editar('lancamentos', lancamentoId, { status: 'pago', data_pagamento: hojeISO() })
    if (!ok) return alert('Não foi possível marcar como pago. Tente novamente.')
    const lc = await buscar('lancamentos', '?order=data.desc')
    setLancs(lc)
  }

  // ── Tela: Nova Medição ──────────────────────────────────────────
  if (tela === 'novaMedicao' && detalhe) {
    const fornecedoresDisponiveis = Array.from(new Set(servicosObra(detalhe.id).map(s => s.fornecedor).filter(Boolean))) as string[]
    return (
      <MobileShell title="Nova Medição">
        <div className="p-4 flex flex-col gap-3.5 pb-8">
          <div>
            <label className={labelCls}>Tipo</label>
            <select className={inputCls} value={fMedicao.tipo} onChange={e => setFMedicao({ ...fMedicao, tipo: e.target.value, fornecedor: '' })}>
              <option value="cliente">Cobrar Cliente</option>
              <option value="fornecedor">Pagar Fornecedor</option>
            </select>
          </div>
          {fMedicao.tipo === 'fornecedor' && (
            <div>
              <label className={labelCls}>Fornecedor / Equipe</label>
              <select className={inputCls} value={fMedicao.fornecedor} onChange={e => setFMedicao({ ...fMedicao, fornecedor: e.target.value })}>
                <option value="">Todos os itens sem fornecedor específico</option>
                {fornecedoresDisponiveis.map(f => <option key={f} value={f}>{f}</option>)}
              </select>
            </div>
          )}
          {fMedicao.tipo === 'fornecedor' && (
            <label className="flex items-start gap-2.5 px-3.5 py-2.5 bg-tertiary/5 border border-tertiary/20 rounded-lg cursor-pointer select-none">
              <input type="checkbox" checked={fMedicao.adiantamento} onChange={e => setFMedicao({ ...fMedicao, adiantamento: e.target.checked })} className="w-4 h-4 accent-tertiary cursor-pointer mt-0.5" />
              <span>
                <span className="block text-body-sm font-semibold text-on-surface">💰 É um adiantamento</span>
                <span className="block text-[11px] text-on-surface-variant mt-0.5">Valor fixo pago antes do início dos serviços — abate automaticamente das próximas medições.</span>
              </span>
            </label>
          )}
          {fMedicao.tipo === 'fornecedor' && fMedicao.adiantamento && (
            <div>
              <label className={labelCls}>Valor do Adiantamento (R$) *</label>
              <input className={inputCls} type="number" placeholder="0,00" value={fMedicao.valor_adiantamento} onChange={e => setFMedicao({ ...fMedicao, valor_adiantamento: e.target.value })} />
            </div>
          )}
          <div>
            <label className={labelCls}>Data</label>
            <input className={inputCls} type="date" value={fMedicao.data} onChange={e => setFMedicao({ ...fMedicao, data: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>{fMedicao.tipo === 'fornecedor' && fMedicao.adiantamento ? 'Referente a *' : 'Observação'}</label>
            <input className={inputCls} placeholder={fMedicao.tipo === 'fornecedor' && fMedicao.adiantamento ? 'Ex: Entrada para início dos serviços...' : ''} value={fMedicao.observacao} onChange={e => setFMedicao({ ...fMedicao, observacao: e.target.value })} />
          </div>
          <div className="flex flex-col gap-2 mt-2">
            <button className={btnPrimaryCls} onClick={() => criarMedicao()}>{fMedicao.adiantamento ? 'Registrar Adiantamento' : 'Criar e Preencher'}</button>
            <button className={btnSecondaryCls} onClick={() => setTela('detalhe')}>Cancelar</button>
          </div>
        </div>
      </MobileShell>
    )
  }

  // ── Tela: Preenchimento de Medição ────────────────────────────
  if (tela === 'medicaoPreenchimento' && detalhe && medicaoAtiva) {
    const orcamentoObra = orcamentos.find(o => o.obra_id === detalhe.id)
    const itensFiltrados = servicosObra(detalhe.id).filter(s => medicaoAtiva.tipo !== 'fornecedor' || !medicaoAtiva.fornecedor || s.fornecedor === medicaoAtiva.fornecedor)
    const retPct = parseFloat(orcamentoObra?.retencao_percentual || 0)
    const itensComValores = itensFiltrados.map(item => {
      const p = preenchimento[item.id] || { valor_base: String(baseParaMedicao(item, medicaoAtiva.tipo)), percentual: '0' }
      const ultimo = ultimoRegistro(item.id, medicaoAtiva.id, medicaoAtiva.tipo, medicaoAtiva.fornecedor, medicaoAtiva.data)
      const acumAnterior = ultimo ? ultimo.valor_base * ultimo.percentual_acumulado : 0
      const valorBase = parseFloat(p.valor_base || '0')
      const percAtual = parseFloat(p.percentual || '0') / 100
      const acumAtual = valorBase * percAtual
      const valorPeriodo = acumAtual - acumAnterior
      return { item, p, acumAtual, valorBase, valorPeriodo }
    })
    const totalPeriodo = itensComValores.reduce((a, l) => a + l.valorPeriodo, 0)
    // Desconto proporcional do adiantamento, com os valores AO VIVO desta tela — mesma lógica
    // de totalsMedicao, mas antes de salvar.
    const totalBaseGrupoAtual = itensComValores.reduce((a, l) => a + l.valorBase, 0)
    const totalAdiantamentoGrupo = medicoes
      .filter(m => m.obra_id === detalhe.id && m.tipo === medicaoAtiva.tipo && (medicaoAtiva.tipo !== 'fornecedor' || m.fornecedor === medicaoAtiva.fornecedor) && m.valor_adiantamento != null)
      .reduce((a, m) => a + parseFloat(m.valor_adiantamento || 0), 0)
    // Abatimento ao vivo (mesma regra de totalsMedicao): % digitado (0–100) ou o automático do modo escolhido.
    const pctDigitadoDesc = descAdiantPctInput.trim() === '' ? null : Math.min(Math.max(parseFloat(descAdiantPctInput.replace(',', '.')) || 0, 0), 100) / 100
    const jaAbatidoAdiantamento = descontoJaAbatido(medicaoAtiva)
    const adiantadoAteDataAtual = adiantadoAteDataGrupo(medicaoAtiva)
    const abatLive = calcularAbatimento({
      modo: modoAbatInput, pctDigitado: pctDigitadoDesc, bruto: totalPeriodo, retencaoPct: retPct,
      totalBaseGrupo: totalBaseGrupoAtual, adiantadoTotal: totalAdiantamentoGrupo, adiantadoAteData: adiantadoAteDataAtual, jaAbatido: jaAbatidoAdiantamento,
    })
    const pctAutoDesconto = abatLive.pctAuto
    const pctDescontoAplicado = abatLive.pct
    const saldoAdiantamentoGrupo = abatLive.saldo
    const descontoAdiantamentoTotal = abatLive.desconto
    let totalRetencao = 0, totalLiquido = 0
    const linhas = itensComValores.map(l => {
      const retencao = l.valorPeriodo * retPct
      const descontoAdiantamento = totalPeriodo !== 0 ? (l.valorPeriodo / totalPeriodo) * descontoAdiantamentoTotal : 0
      const liquido = l.valorPeriodo - retencao - descontoAdiantamento
      totalRetencao += retencao; totalLiquido += liquido
      return { ...l, retencao, descontoAdiantamento, liquido }
    })
    const chaveGrupoAtual = medicaoAtiva.tipo === 'cliente' ? '__cliente__' : (medicaoAtiva.fornecedor || '—')
    const medicoesGrupoAtual = medicoes.filter(m => m.obra_id === detalhe.id && (chaveGrupoAtual === '__cliente__' ? m.tipo === 'cliente' : m.fornecedor === chaveGrupoAtual)).sort((a, b) => a.data < b.data ? -1 : 1)
    const grupoAtual = { tipo: (medicaoAtiva.tipo === 'cliente' ? 'cliente' : 'fornecedor') as 'cliente' | 'fornecedor', fornecedor: medicaoAtiva.tipo === 'cliente' ? null : medicaoAtiva.fornecedor, medicoes: medicoesGrupoAtual }
    const previstoGrupoAtual = medicaoAtiva.tipo === 'cliente' ? valorTotalObra(detalhe, orcamentos) : itensFiltrados.reduce((a, s) => a + parseFloat(s.valor_previsto || 0), 0)
    // Adiantamento: valor fixo definido na criação, sem itens por serviço — a tela mostra só
    // o valor e as ações de pagamento/PDF, em vez da tabela de preenchimento item a item.
    const ehAdiantamento = medicaoAtiva.valor_adiantamento != null
    const totalLiquidoFinal = ehAdiantamento ? parseFloat(medicaoAtiva.valor_adiantamento) : totalLiquido
    return (
      <MobileShell title={medicaoAtiva.numero}>
        <div className="p-4 flex flex-col gap-3 pb-8">
          <button className="text-primary text-sm font-semibold text-left" onClick={() => { setMedicaoAtiva(null); setTela('detalhe') }}>← Voltar às Medições</button>
          <div className="text-[11px] text-on-surface-variant flex items-center gap-1.5">
            <span>{dataBR(medicaoAtiva.data)} · Retenção</span>
            <input key={medicaoAtiva.id} type="number" step="0.1" min="0" defaultValue={(retPct * 100).toFixed(1)}
              onBlur={async e => {
                const novoPct = parseFloat(e.target.value || '0')
                if (!orcamentoObra) return
                const ok = await editar('orcamentos', orcamentoObra.id, { retencao_percentual: novoPct / 100 })
                if (!ok) return alert('Não foi possível salvar a retenção.')
                setOrcamentos(orcamentos.map(o => o.id === orcamentoObra.id ? { ...o, retencao_percentual: novoPct / 100 } : o))
              }}
              className="w-14 bg-surface-container-low border border-outline-variant rounded px-1.5 py-0.5 text-on-surface text-[11px]" />
            <span>%</span>
          </div>
          {ehAdiantamento ? (
            <div className="bg-surface-container border border-outline-variant rounded-xl p-4">
              <div className="text-[11px] text-on-surface-variant uppercase tracking-widest mb-1">💰 Valor do Adiantamento</div>
              <div className="text-xl font-black text-primary">{moeda(totalLiquidoFinal)}</div>
            </div>
          ) : linhas.length === 0 ? (
            <div className="text-center py-8 text-on-surface-variant text-body-sm">Nenhum item para medir</div>
          ) : linhas.map(({ item, p, acumAtual, valorPeriodo, retencao, liquido }) => (
            <div key={item.id} className="bg-surface-container border border-outline-variant rounded-xl p-4">
              <div className="font-semibold text-sm text-on-surface mb-2">{item.nome}{item.fornecedor && <span className="text-on-surface-variant font-normal"> · {item.fornecedor}</span>}</div>
              <div className="grid grid-cols-2 gap-2.5 mb-2">
                <div>
                  <label className={labelCls}>Valor Base</label>
                  <input className={inputCls} type="number" value={p.valor_base} onChange={e => setPreenchimento({ ...preenchimento, [item.id]: { ...p, valor_base: e.target.value } })} />
                </div>
                <div>
                  <label className={labelCls}>% Acumulado</label>
                  <input className={inputCls} type="number" min="0" max="100" value={p.percentual} onChange={e => setPreenchimento({ ...preenchimento, [item.id]: { ...p, percentual: e.target.value } })} />
                </div>
              </div>
              <div className="mb-2">
                <div className="h-1.5 bg-surface-variant rounded overflow-hidden mb-1">
                  <div className={`h-full rounded ${corProgresso(parseFloat(p.percentual || '0'))}`} style={{ width: Math.min(parseFloat(p.percentual || '0'), 100) + '%' }} />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                <div><div className="text-on-surface-variant">Acumulado</div><div className="font-semibold text-on-surface">{moeda(acumAtual)}</div></div>
                <div><div className="text-on-surface-variant">Período</div><div className="font-semibold text-primary">{moeda(valorPeriodo)}</div></div>
                <div><div className="text-on-surface-variant">Líquido</div><div className="font-semibold text-primary-container">{moeda(liquido)}</div></div>
              </div>
            </div>
          ))}
          {!ehAdiantamento && totalAdiantamentoGrupo > 0 && (
            <div className="bg-tertiary/5 border border-tertiary/30 rounded-lg p-3 text-[12px]" data-testid="painel-desconto-adiantamento">
              <div className="text-[10px] text-tertiary font-bold uppercase mb-1.5">💰 Abatimento do adiantamento</div>
              <div className="flex flex-col gap-2 mb-2.5">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="radio" name="modo-abatimento" className="mt-0.5" checked={modoAbatInput === 'compensacao'} onChange={() => setModoAbatInput('compensacao')} data-testid="modo-compensacao" />
                  <span><b className="text-on-surface">Compensar o valor da medição</b><br /><span className="text-on-surface-variant">abate do saldo de adiantamento disponível; o fornecedor recebe só o que sobrar</span></span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="radio" name="modo-abatimento" className="mt-0.5" checked={modoAbatInput === 'proporcional'} onChange={() => setModoAbatInput('proporcional')} data-testid="modo-proporcional" />
                  <span><b className="text-on-surface">Proporcional ao avanço</b><br /><span className="text-on-surface-variant">abate o % de avanço da medição sobre o total adiantado</span></span>
                </label>
              </div>
              <div className="text-[10px] text-on-surface-variant uppercase mb-1">{modoAbatInput === 'compensacao' ? '% do valor da medição a abater' : '% do adiantamento a abater'}</div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <input type="number" step="0.01" min="0" max="100" inputMode="decimal" className="w-24 bg-surface-container-low border border-outline-variant rounded px-2 py-1.5 text-on-surface text-sm"
                  placeholder={(pctAutoDesconto * 100).toFixed(2)} value={descAdiantPctInput} onChange={e => setDescAdiantPctInput(e.target.value)} data-testid="input-desconto-adiantamento-pct" />
                <span className="text-sm text-on-surface-variant">%</span>
                {descAdiantPctInput.trim() !== '' && <button type="button" className="text-[11px] text-primary underline" onClick={() => setDescAdiantPctInput('')}>automático</button>}
                {modoAbatInput === 'proporcional' && <button type="button" className="text-[11px] text-primary underline" onClick={() => setDescAdiantPctInput('100')}>descontar tudo (100%)</button>}
              </div>
              <div className="text-on-surface-variant mt-1.5 leading-relaxed" data-testid="resumo-abatimento">
                Adiantado {modoAbatInput === 'compensacao' ? 'até esta data' : 'no total'}: <b className="text-on-surface">{moeda(modoAbatInput === 'compensacao' ? adiantadoAteDataAtual : totalAdiantamentoGrupo)}</b> · já abatido: <b className="text-on-surface">{moeda(jaAbatidoAdiantamento)}</b> · saldo: <b className="text-on-surface">{moeda(saldoAdiantamentoGrupo)}</b><br />
                {descAdiantPctInput.trim() === '' ? <>Automático: {(pctAutoDesconto * 100).toFixed(2)}%</> : <>Digitado: {(pctDescontoAplicado * 100).toFixed(2)}%</>} → abatimento de <b className="text-tertiary">{moeda(descontoAdiantamentoTotal)}</b>{abatLive.limitado ? ' (limitado ao saldo)' : ''}<br />
                <b className="text-primary-container" data-testid="valor-a-pagar-fornecedor">{totalLiquido > 0.005 ? 'A pagar ao fornecedor: ' + moeda(totalLiquido) : 'Nada a pagar: tudo abatido do adiantamento'}</b>
              </div>
            </div>
          )}
          {!ehAdiantamento && linhas.length > 0 && (
            <div className="bg-surface-container-low rounded-lg p-3 text-[12px] flex flex-col gap-1">
              <div className="flex justify-between">
                <span className="font-bold text-on-surface">Total período</span>
                <span className="font-black text-primary">{moeda(totalPeriodo)}</span>
              </div>
              {totalAdiantamentoGrupo > 0 && (
                <div className="flex justify-between" title="Desconto do adiantamento já pago (percentual editável acima)">
                  <span className="text-on-surface-variant">Desconto Adiantamento</span>
                  <span className="font-semibold text-tertiary">{moeda(descontoAdiantamentoTotal)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-outline-variant pt-1 mt-1">
                <span className="font-bold text-on-surface">Líquido total</span>
                <span className="font-black text-primary-container">{moeda(totalLiquido)}</span>
              </div>
            </div>
          )}
          {medicaoAtiva.lancamento_id ? (
            <div className="text-[12px] text-primary-container font-semibold text-center flex flex-col gap-2">
              {lancs.find((l: any) => l.id === medicaoAtiva.lancamento_id)?.status === 'pago' ? (
                <span>✅ Pago</span>
              ) : (
                <>
                  <span>📅 Programado para {dataBR(medicaoAtiva.data_pagamento_programada)}{' '}
                    <button className="text-primary underline font-semibold" onClick={() => { setDataProgramar(medicaoAtiva.data_pagamento_programada || hojeISO()); setMostrarProgramar(true) }}>Alterar data</button>
                  </span>
                  <button className={btnSecondaryCls} onClick={() => marcarMedicaoPaga(medicaoAtiva.lancamento_id)}>✓ Confirmar Pagamento</button>
                </>
              )}
            </div>
          ) : (!ehAdiantamento && totalLiquido <= 0.005) ? (
            <div className="text-[12px] text-primary-container font-semibold text-center" data-testid="sem-valor-a-pagar">✅ Sem valor a pagar — abatido do adiantamento</div>
          ) : (
            <button className={btnSecondaryCls}
              onClick={() => { setDataProgramar(hojeISO()); setMostrarProgramar(true) }} data-testid="btn-programar-pagamento">📅 Programar Pagamento{!ehAdiantamento ? ' (' + moeda(totalLiquido) + ')' : ''}</button>
          )}
          {medicaoAtiva.lancamento_id && (() => {
            const lanc = lancs.find((l: any) => l.id === medicaoAtiva.lancamento_id)
            if (!lanc) return null
            const calculado = totalsMedicao(medicaoAtiva).totalLiquido
            if (Math.abs(parseFloat(lanc.valor || 0) - calculado) < 0.01) return null
            return (
              <div className="bg-error/10 border border-error/30 rounded-lg p-3 text-[12px] text-on-surface" data-testid="aviso-lancamento-divergente">
                ⚠️ O lançamento financeiro desta medição está em <b>{moeda(parseFloat(lanc.valor || 0))}</b> ({lanc.status === 'pago' ? 'pago' : 'pendente'}), mas o valor a pagar calculado é <b>{moeda(calculado)}</b>.{' '}
                <button className="text-primary underline font-semibold" onClick={() => ajustarLancamentoMedicao(medicaoAtiva, calculado)} data-testid="btn-ajustar-lancamento">{calculado <= 0.005 ? 'Remover lançamento' : 'Ajustar lançamento para ' + moeda(calculado)}</button>
              </div>
            )
          })()}
          {!ehAdiantamento && <button className={btnPrimaryCls} onClick={() => salvarPreenchimentoMedicao(itensFiltrados)}>Salvar Medição</button>}
          <button className={btnSecondaryCls} onClick={() => gerarPDFMedicaoCompleta(grupoAtual, detalhe, previstoGrupoAtual)}>🖨️ Relatório Completo do {medicaoAtiva.tipo === 'cliente' ? 'Cliente' : 'Fornecedor'}</button>
        </div>
        {mostrarProgramar && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[1000] p-4" onClick={e => e.target === e.currentTarget && setMostrarProgramar(false)}>
            <div className="bg-surface-container border border-outline-variant rounded-2xl p-6 w-full max-w-[400px]">
              <div className="text-base font-bold text-on-surface mb-1.5">📅 Programar Pagamento</div>
              <div className="text-body-sm text-on-surface-variant mb-4">
                {medicaoAtiva.tipo === 'fornecedor' ? 'Saída' : 'Entrada'} de {moeda(totalLiquidoFinal)} referente à medição {medicaoAtiva.numero}
              </div>
              <div className="mb-5">
                <label className={labelCls}>Data programada *</label>
                <input className={inputCls} type="date" value={dataProgramar} onChange={e => setDataProgramar(e.target.value)} />
              </div>
              <div className="flex gap-2">
                <button className={btnSecondaryCls + ' flex-1'} onClick={() => setMostrarProgramar(false)}>Cancelar</button>
                <button className={btnPrimaryCls + ' flex-1'} onClick={() => confirmarProgramarPagamento(totalLiquidoFinal)}>Confirmar</button>
              </div>
            </div>
          </div>
        )}
      </MobileShell>
    )
  }

  // ── Tela: Nova Visita ────────────────────────────────────────────
  if (tela === 'novaVisita' && detalhe) {
    return (
      <MobileShell title={rvEditando ? '✏️ Editar Relatório' : 'Relatório de Visita'}>
        <div className="p-4 flex flex-col gap-3.5 pb-8">
          <div>
            <label className={labelCls}>Data</label>
            <input className={inputCls} type="date" value={fRv.data} onChange={e => setFRv({ ...fRv, data: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>Clima</label>
            <div className="grid grid-cols-2 gap-2">
              {CLIMA_OPCOES.map(c => (
                <button key={c.v} type="button"
                  className={`px-3 py-2.5 rounded-lg border text-sm font-semibold ${fRv.clima === c.v ? 'bg-primary/10 text-primary border-primary/30' : 'bg-surface-container-low text-on-surface-variant border-outline-variant'}`}
                  onClick={() => setFRv({ ...fRv, clima: c.v })}>{c.l}</button>
              ))}
            </div>
          </div>
          <div>
            <label className={labelCls}>Descrição / Observações</label>
            <textarea className={inputCls + ' min-h-[80px] resize-y'} placeholder="O que foi verificado ou feito na visita" value={fRv.descricao} onChange={e => setFRv({ ...fRv, descricao: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>Pendências</label>
            <textarea className={inputCls + ' min-h-[60px] resize-y'} placeholder="Pendências / próximos passos" value={fRv.pendencias} onChange={e => setFRv({ ...fRv, pendencias: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>Equipe presente</label>
            <div className="flex gap-2">
              <input className={inputCls} placeholder="Nome" value={fRv.nomeEquipeAtual} onChange={e => setFRv({ ...fRv, nomeEquipeAtual: e.target.value })}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); adicionarNomeEquipe() } }} />
              <button type="button" className="bg-primary/10 text-primary rounded-lg px-3 text-sm font-bold shrink-0" onClick={adicionarNomeEquipe}>+</button>
            </div>
            {fRv.equipe_presente.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {fRv.equipe_presente.map((n, i) => (
                  <span key={i} className="bg-surface-container-low border border-outline-variant rounded-full px-2.5 py-1 text-xs text-on-surface flex items-center gap-1">
                    {n} <button onClick={() => removerNomeEquipe(i)} className="text-on-surface-variant">×</button>
                  </span>
                ))}
              </div>
            )}
          </div>
          <div>
            <label className={labelCls}>Fotos</label>
            <input type="file" accept="image/*" capture="environment" multiple
              onChange={e => setFotosRv([...fotosRv, ...Array.from(e.target.files || []).map(file => ({ file, descricao: '' }))])}
              className={fileCls} />
            {fotosRv.length > 0 && (
              <div className="flex flex-col gap-2 mt-2.5">
                {fotosRv.map((f, i) => (
                  <div key={i} className="flex items-center gap-2.5 bg-surface-container-low border border-outline-variant rounded-lg p-2.5">
                    <div className="w-11 h-11 rounded-lg bg-surface-container border border-outline-variant overflow-hidden shrink-0 flex items-center justify-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img loading="lazy" decoding="async" src={f.url || (f.file ? URL.createObjectURL(f.file) : '')} alt="" className="w-full h-full object-cover" />
                    </div>
                    <input className={inputCls} placeholder="Descrição da foto" value={f.descricao}
                      onChange={e => setFotosRv(fotosRv.map((x, idx) => idx === i ? { ...x, descricao: e.target.value } : x))} />
                    <button className="text-error text-xs font-semibold shrink-0" onClick={() => setFotosRv(fotosRv.filter((_, idx) => idx !== i))}>×</button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-2 mt-2">
            <button className={btnPrimaryCls} onClick={salvarRelatorioVisita} disabled={enviandoRv}>{enviandoRv ? 'Enviando...' : 'Salvar Relatório'}</button>
            <button className={btnSecondaryCls} onClick={() => { setTela('detalhe'); setFRv(FRV_VAZIO); setFotosRv([]); setRvEditando(null) }}>Cancelar</button>
          </div>
        </div>
      </MobileShell>
    )
  }

  // ── Tela: Detalhe da Obra ─────────────────────────────────────
  if (detalhe && tela === 'detalhe') {
    const custos = custosObra(detalhe.id)
    const receitas = receitasObra(detalhe.id)
    const totalAdicionais = somaAdicionaisAprovados(orcamentos, detalhe.id)
    const contrato = valorTotalObra(detalhe, orcamentos)
    const prevTotal = totalPrevisto(detalhe.id)
    const margem = detalhe.gerenciamento ? receitas : receitas - custos
    const svs = ordenarServicosObra(servicosObra(detalhe.id))
    const orcamentoObra = orcamentos.find(o => o.obra_id === detalhe.id)
    const medicoesObra = medicoes.filter(m => m.obra_id === detalhe.id)
    // Mesmo agrupamento por fornecedor/cliente do desktop — "Medição 1, Medição 2..." em ordem
    // cronológica, com painel de pago × falta pagar escopado a cada fornecedor.
    const gruposMedicao = (() => {
      const filtradas = medicoesObra.filter(m => !buscaMed || ((m.numero || '') + ' ' + (m.fornecedor || '')).toLowerCase().includes(buscaMed.toLowerCase()))
      const porChave = new Map<string, any[]>()
      filtradas.forEach(m => {
        const chave = m.tipo === 'cliente' ? '__cliente__' : (m.fornecedor || '—')
        porChave.set(chave, [...(porChave.get(chave) || []), m])
      })
      return Array.from(porChave.entries()).map(([chave, meds]) => ({
        chave,
        tipo: (chave === '__cliente__' ? 'cliente' : 'fornecedor') as 'cliente' | 'fornecedor',
        fornecedor: chave === '__cliente__' ? null : chave,
        medicoes: meds.slice().sort((a, b) => a.data < b.data ? -1 : 1),
      }))
    })()
    const visitasObra = relatorios.filter(r => r.obra_id === detalhe.id)
    const funcionariosObra = funcionarios.filter(f => f.obra_id === detalhe.id)

    return (
      <MobileShell title={detalhe.codigo}>
        <div className="p-4 flex flex-col gap-4 pb-8">
          <div className="flex items-center justify-between gap-3">
            <button className="text-primary text-sm font-semibold text-left" onClick={() => { setDetalhe(null); setTela(null) }}>← Voltar à lista</button>
            <button className="text-[12px] font-semibold text-on-surface-variant border border-outline-variant rounded-lg px-2.5 py-1.5 shrink-0" data-testid="versao-completa" onClick={() => { prepararAlvo(CHAVE.obra, detalhe.id); window.location.href = '/obras' }}>🖥️ Versão completa</button>
          </div>
          <div>
            <div className="text-headline-sm font-headline text-on-surface">{detalhe.nome}</div>
            <div className="text-body-sm text-on-surface-variant">{detalhe.cliente}{detalhe.endereco ? ' · ' + detalhe.endereco : ''}</div>
            <ResponsavelDoDocumento rotulo="Contato do cliente (A/C)" clienteId={detalhe.cliente_id} contatoId={detalhe.contato_id} contatoNome={detalhe.contato_nome}
              onSalvar={async (cid, nome) => { const ok = await editar('obras', detalhe.id, { contato_id: cid, contato_nome: nome }); if (!ok) return alert('Não foi possível salvar o responsável. Tente novamente.'); setDetalhe({ ...detalhe, contato_id: cid, contato_nome: nome }) }} />
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="text-[11px] font-semibold text-on-surface-variant uppercase">{STATUS_NOME[detalhe.status] || detalhe.status}</span>
              {detalhe.gerenciamento && <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-secondary/10 text-secondary border-secondary/20">🤝 Gerenciamento</span>}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {([
              [totalAdicionais > 0 ? 'Total c/ adicionais' : 'Contrato', moeda(contrato), 'text-primary'],
              ['Recebido', moeda(receitas), 'text-primary-container'],
              [detalhe.gerenciamento ? 'Custos (do Cliente)' : 'Custos Reais', moeda(custos), 'text-error'],
              ['Margem Atual', moeda(margem), margem >= 0 ? 'text-primary-container' : 'text-error'],
            ] as [string, string, string][]).map(([l, v, c]) => (
              <div key={l} className="bg-surface-container-high border border-outline-variant rounded-lg p-3">
                <div className="text-[10px] text-on-surface-variant uppercase tracking-widest mb-1.5">{l}</div>
                <div className={`text-xs font-bold ${c}`}>{v}</div>
              </div>
            ))}
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1">
            {[['resumo', '📋 Resumo'], ['visitas', '📷 Visitas'], ['medicoes', '📐 Medições'], ['servicos', '🔧 Serviços'], ['materiais', '🧱 Materiais'], ['adicionais', '➕ Adicionais'], ['cronograma', '📅 Cronograma'], ['funcionarios', '🪪 Funcionários'], ['nf', '🧾 NF']].map(([id, nome]) => (
              <button key={id} onClick={() => setAba(id)}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border ${aba === id ? 'bg-primary/10 text-primary border-primary/30' : 'bg-surface-container text-on-surface-variant border-outline-variant'}`}>
                {nome}
              </button>
            ))}
          </div>

          {aba === 'resumo' && (
            <div className="bg-surface-container border border-outline-variant rounded-xl p-4 flex flex-col gap-3">
              {([
                ['Tipo', detalhe.tipo || '—'],
                ['Responsável', detalhe.responsavel || '—'],
                ['Data Início', detalhe.data_inicio || '—'],
                ['Previsão Término', detalhe.data_previsao || '—'],
                ['Serviços Cadastrados', svs.length + ' serviço(s)'],
                ['Previsto Serviços', moeda(prevTotal)],
                ...(totalAdicionais > 0 ? [['Contrato original', moeda(parseFloat(detalhe.valor_contrato || 0))], ['Adicionais aprovados', '+ ' + moeda(totalAdicionais)]] : []),
              ] as [string, string][]).map(([l, v]) => (
                <div key={l} className="flex justify-between text-sm border-b border-outline-variant pb-2 last:border-0 last:pb-0">
                  <span className="text-on-surface-variant">{l}</span>
                  <span className="font-semibold text-on-surface text-right">{v}</span>
                </div>
              ))}
              <button className={btnSecondaryCls} onClick={() => { setObservacoesPdf(''); setMostrarRelatorioPdf(true) }}>🖨️ Gerar Relatório PDF</button>
            </div>
          )}

          {mostrarRelatorioPdf && (
            <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[1000] p-4" onClick={e => e.target === e.currentTarget && setMostrarRelatorioPdf(false)}>
              <div className="bg-surface-container border border-outline-variant rounded-2xl p-6 w-full max-w-[440px]">
                <div className="text-base font-bold text-on-surface mb-1.5">🖨️ Gerar Relatório de Status</div>
                <div className="text-body-sm text-on-surface-variant mb-4">Inclui resumo financeiro, curva S e distribuição de custos com os dados atuais da obra.</div>
                <div className="mb-5">
                  <label className={labelCls}>Observações Técnicas e Riscos (opcional)</label>
                  <textarea className={inputCls + ' min-h-[100px] resize-y'} placeholder="Ex: Atraso na entrega de material, risco identificado, ponto de atenção..." value={observacoesPdf} onChange={e => setObservacoesPdf(e.target.value)} />
                </div>
                <div className="flex gap-2">
                  <button className={btnSecondaryCls + ' flex-1'} onClick={() => setMostrarRelatorioPdf(false)}>Cancelar</button>
                  <button className={btnPrimaryCls + ' flex-1'} onClick={() => { setMostrarRelatorioPdf(false); gerarPDFObra(detalhe, observacoesPdf) }}>Gerar PDF</button>
                </div>
              </div>
            </div>
          )}

          {aba === 'materiais' && <MateriaisObra obra={detalhe} meuId={meuId} />}

          {aba === 'adicionais' && <AdicionaisObra obra={detalhe} orcamentos={orcamentos} onRecarregar={async () => {
            const [orc, sv, et, it] = await Promise.all([buscar('orcamentos', '?order=created_at.desc'), buscar('obra_servicos', '?order=created_at'), buscar('cronograma_etapas', '?order=created_at'), buscar('orcamento_itens', '?order=created_at')])
            setOrcamentos(orc); setServicos(sv); setEtapas(et); setOrcItens(it)
          }} />}

          {aba === 'servicos' && (
            <div className="flex flex-col gap-3">
              {svs.length === 0 ? (
                <div className="text-center py-6 text-on-surface-variant text-body-sm">Nenhum serviço cadastrado</div>
              ) : svs.map((sv, idx) => {
                const vp = parseFloat(sv.valor_previsto || 0)
                const matPrev = parseFloat(sv.valor_material_previsto || 0)
                const maoPrev = parseFloat(sv.valor_mao_obra_previsto || 0)
                const vrMao = custoMaoObraServicoAuto(sv)
                const vrMat = custoMaterialServicoAuto(sv)
                const custoPrevTotal = matPrev + maoPrev
                const custoRealTotal = vrMao + vrMat
                const ppRaw = custoPrevTotal > 0 ? (custoRealTotal / custoPrevTotal) * 100 : 0
                const categoriaAtual = sv.categoria || 'Outros'
                const categoriaAnterior = idx > 0 ? (svs[idx - 1].categoria || 'Outros') : null
                return (
                  <Fragment key={sv.id}>
                  {categoriaAtual !== categoriaAnterior && (
                    <div className="text-[10px] font-bold text-primary uppercase tracking-wide mt-2 first:mt-0">{categoriaAtual}</div>
                  )}
                  <div className="bg-surface-container border border-outline-variant rounded-xl p-4">
                    <div className="flex justify-between items-start gap-2 mb-1.5">
                      <span className="font-semibold text-sm text-on-surface">{sv.nome}</span>
                      <span className="text-[10px] font-semibold text-on-surface-variant uppercase shrink-0">{SERV_STATUS[sv.status] || sv.status}</span>
                    </div>
                    {sv.fornecedor && <div className="text-[11px] text-primary mb-1.5">{sv.fornecedor}</div>}
                    {sv.observacao && <div className="text-[11px] text-on-surface-variant mb-1.5">{sv.observacao}</div>}
                    <div className="text-[11px] text-on-surface-variant mb-1.5">{sv.unidade || '—'} {sv.quantidade != null ? `· ${Number(sv.quantidade).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}` : ''}</div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] text-on-surface-variant text-center mb-1.5">
                      <div><div>Valor Contratado</div><div className="font-semibold text-tertiary">{moeda(vp)}</div></div>
                      <div><div>Custo Previsto (M.O+Mat)</div><div className="font-semibold text-on-surface">{moeda(custoPrevTotal)}</div></div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] text-on-surface-variant text-center">
                      <div><div>Material Realizado</div><div className={`font-semibold ${vrMat > matPrev && matPrev > 0 ? 'text-error' : 'text-primary-container'}`}>{moeda(vrMat)}</div><div className="text-[10px]">de {moeda(matPrev)}</div></div>
                      <div><div>M.O. Realizada</div><div className={`font-semibold ${vrMao > maoPrev && maoPrev > 0 ? 'text-error' : 'text-primary-container'}`}>{moeda(vrMao)}</div><div className="text-[10px]">de {moeda(maoPrev)}</div></div>
                    </div>
                    <div className="mt-2">
                      <div className="h-1.5 bg-surface-variant rounded overflow-hidden mb-1">
                        <div className={`h-full rounded ${corProgresso(ppRaw)}`} style={{ width: Math.min(ppRaw, 100) + '%' }} />
                      </div>
                      <div className="text-[10px] text-on-surface-variant text-right">{ppRaw.toFixed(0)}%</div>
                    </div>
                  </div>
                  </Fragment>
                )
              })}
            </div>
          )}

          {aba === 'funcionarios' && (
            <div className="flex flex-col gap-2">
              {funcionariosObra.length === 0 ? (
                <div className="text-center py-6 text-on-surface-variant text-body-sm">Nenhum funcionário cadastrado</div>
              ) : funcionariosObra.map(f => {
                const arquivosDoFunc = funcionarioArquivos.filter(a => a.funcionario_id === f.id)
                const expandido = funcExpandido === f.id
                return (
                  <div key={f.id} className="bg-surface-container border border-outline-variant rounded-xl p-4">
                    <div className="cursor-pointer" onClick={() => setFuncExpandido(expandido ? null : f.id)}>
                      <div className="font-semibold text-sm text-on-surface">{f.nome}</div>
                      <div className="text-[11px] text-on-surface-variant mt-0.5">{[f.empresa, f.telefone].filter(Boolean).join(' · ') || '—'}</div>
                      <div className="text-[11px] text-on-surface-variant">{arquivosDoFunc.length} arquivo(s) — {expandido ? 'ocultar' : 'ver detalhes'}</div>
                    </div>
                    {expandido && (
                      <div className="mt-3 pt-3 border-t border-outline-variant">
                        <div className="grid grid-cols-2 gap-2 text-[11px] text-on-surface-variant mb-2">
                          <div><span className="uppercase">CPF</span><div className="text-on-surface font-semibold">{f.cpf || '—'}</div></div>
                          <div><span className="uppercase">RG</span><div className="text-on-surface font-semibold">{f.rg || '—'}</div></div>
                        </div>
                        {arquivosDoFunc.length > 0 && (
                          <div className="flex flex-col gap-1.5">
                            {arquivosDoFunc.map(arq => (
                              <a key={arq.id} href={arq.url} target="_blank" rel="noopener noreferrer" className="px-3 py-2 bg-surface-container-low rounded-lg border border-outline-variant text-xs text-on-surface truncate">📄 {arq.nome}</a>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {aba === 'visitas' && (() => {
            const visitasFiltradas = visitasObra.filter(v => {
              if (!buscaRv) return true
              const alvo = ((v.descricao || '') + ' ' + (v.pendencias || '') + ' ' + dataBR(v.data)).toLowerCase()
              return alvo.includes(buscaRv.toLowerCase())
            })
            return (
              <div className="flex flex-col gap-3">
                <button className={btnPrimaryCls} onClick={() => { setFRv(FRV_VAZIO); setFotosRv([]); setRvEditando(null); setTela('novaVisita') }}>+ Relatório de Visita</button>
                <input className={inputCls} placeholder="Pesquisar por data, descrição ou pendência..." value={buscaRv} onChange={e => setBuscaRv(e.target.value)} />
                {visitasFiltradas.length === 0 ? (
                  <div className="text-center py-6 text-on-surface-variant text-body-sm">Nenhum relatório de visita encontrado</div>
                ) : visitasFiltradas.map(v => {
                  const climaLabel = CLIMA_OPCOES.find(c => c.v === v.clima)?.l || v.clima
                  return (
                    <div key={v.id} className="bg-surface-container border border-outline-variant rounded-xl p-4">
                      <div className="flex justify-between items-center mb-1.5">
                        <span className="font-semibold text-sm text-on-surface">{new Date(v.data + 'T00:00:00').toLocaleDateString('pt-BR')}</span>
                        {climaLabel && <span className="text-[11px] text-on-surface-variant">{climaLabel}</span>}
                      </div>
                      {v.descricao && <div className="text-body-sm text-on-surface-variant mb-1.5">{v.descricao}</div>}
                      {v.pendencias && <div className="text-[11px] text-tertiary mb-1.5">⚠️ {v.pendencias}</div>}
                      <div className="flex justify-between items-center text-[11px] text-on-surface-variant">
                        <span>{v.equipe_presente?.length || 0} pessoa(s) · {v.fotos?.length || 0} foto(s)</span>
                        <div className="flex gap-3">
                          <button className="text-primary font-semibold" onClick={() => gerarPDFRelatorioVisita(detalhe, v)}>🖨️ PDF</button>
                          <button className="text-primary font-semibold" onClick={() => abrirEditarVisita(v)}>Editar</button>
                          <button className="text-error font-semibold" onClick={() => excluirVisita(v)}>Excluir</button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          })()}

          {aba === 'medicoes' && (
            svs.length === 0 ? (
              <div className="text-center py-8 text-on-surface-variant text-body-sm">Nenhum serviço cadastrado nesta obra ainda</div>
            ) : (
              <div className="flex flex-col gap-3">
                <button className={btnPrimaryCls} onClick={() => { setFMedicao(FMED_VAZIO); setTela('novaMedicao') }}>+ Nova Medição</button>
                {(() => {
                  const recebidoCliente = medicoesObra.filter(m => m.tipo === 'cliente').reduce((a, m) => a + totalsMedicao(m).totalPeriodo, 0)
                  const pagoFornecedores = medicoesObra.filter(m => m.tipo === 'fornecedor').reduce((a, m) => a + totalsMedicao(m).totalLiquido, 0)
                  const lucroPrevisto = contrato - prevTotal
                  const faltaReceber = contrato - recebidoCliente
                  const faltaPagar = prevTotal - pagoFornecedores
                  return (
                    <div className="flex flex-col gap-2.5">
                      <div className="bg-surface-container border border-outline-variant rounded-xl p-3.5">
                        <div className="text-[11px] font-bold text-primary uppercase mb-2">💰 Cliente</div>
                        <div className="flex flex-col gap-1.5 text-[13px]">
                          <div className="flex justify-between"><span className="text-on-surface-variant">Contrato</span><span className="font-semibold text-on-surface">{moeda(contrato)}</span></div>
                          <div className="flex justify-between"><span className="text-on-surface-variant">Recebido</span><span className="font-semibold text-primary-container">{moeda(recebidoCliente)}</span></div>
                          <div className="flex justify-between border-t border-outline-variant pt-1.5"><span className="text-on-surface-variant">Falta Receber</span><span className="font-bold text-on-surface">{moeda(faltaReceber)}</span></div>
                        </div>
                      </div>
                      <div className="bg-surface-container border border-outline-variant rounded-xl p-3.5">
                        <div className="text-[11px] font-bold text-tertiary uppercase mb-2">🧱 Custo × Lucro</div>
                        <div className="flex flex-col gap-1.5 text-[13px]">
                          <div className="flex justify-between"><span className="text-on-surface-variant">Custo Previsto</span><span className="font-semibold text-on-surface">{moeda(prevTotal)}</span></div>
                          <div className="flex justify-between"><span className="text-on-surface-variant">Lucro Previsto</span><span className={`font-semibold ${lucroPrevisto >= 0 ? 'text-primary-container' : 'text-error'}`}>{moeda(lucroPrevisto)}</span></div>
                          <div className="flex justify-between"><span className="text-on-surface-variant">Pago a Fornecedores</span><span className="font-semibold text-error">{moeda(pagoFornecedores)}</span></div>
                          <div className="flex justify-between border-t border-outline-variant pt-1.5"><span className="text-on-surface-variant">Falta Pagar</span><span className="font-bold text-on-surface">{moeda(faltaPagar)}</span></div>
                        </div>
                      </div>
                    </div>
                  )
                })()}
                <input className={inputCls} placeholder="Pesquisar por número ou fornecedor..." value={buscaMed} onChange={e => setBuscaMed(e.target.value)} />
                {gruposMedicao.length === 0 ? (
                  <div className="text-center py-6 text-on-surface-variant text-body-sm">Nenhuma medição encontrada</div>
                ) : gruposMedicao.map(grupo => {
                  const itensGrupo = svs.filter(s => grupo.tipo !== 'fornecedor' || s.fornecedor === grupo.fornecedor)
                  const previstoGrupo = grupo.tipo === 'cliente' ? contrato : itensGrupo.reduce((a, s) => a + parseFloat(s.valor_previsto || 0), 0)
                  let pagoGrupo = 0, contadorMedicao = 0
                  const medsComTotais = grupo.medicoes.map((med) => {
                    const { totalPeriodo, totalLiquido, descontoAdiantamento } = totalsMedicao(med)
                    const lanc = med.lancamento_id ? lancs.find(l => l.id === med.lancamento_id) : null
                    const statusPag: 'rascunho' | 'programado' | 'pago' = !lanc ? 'rascunho' : lanc.status === 'pago' ? 'pago' : 'programado'
                    if (statusPag === 'pago') pagoGrupo += totalLiquido
                    const isAdiantamento = med.valor_adiantamento != null
                    const indice = isAdiantamento ? null : ++contadorMedicao
                    return { med, indice, totalLiquido, totalPeriodo, descontoAdiantamento: descontoAdiantamento || 0, statusPag, isAdiantamento }
                  })
                  const faltaGrupo = previstoGrupo - pagoGrupo
                  const aberto = grupoMedicaoAberto === grupo.chave
                  return (
                    <div key={grupo.chave} className="bg-surface-container border border-outline-variant rounded-xl overflow-hidden">
                      <div className="p-4 cursor-pointer" onClick={() => setGrupoMedicaoAberto(aberto ? null : grupo.chave)}>
                        <div className="flex justify-between items-start gap-2">
                          <div>
                            <div className="font-semibold text-sm text-on-surface">{grupo.tipo === 'cliente' ? '💰 Cliente' : `🧱 ${grupo.fornecedor}`}</div>
                            <div className="text-[11px] text-on-surface-variant mt-0.5">{grupo.medicoes.length} medição(ões) · Previsto: {moeda(previstoGrupo)}</div>
                          </div>
                          <span className="material-symbols-outlined text-on-surface-variant">{aberto ? 'expand_less' : 'expand_more'}</span>
                        </div>
                        <div className="flex justify-between text-[13px] mt-2.5 pt-2.5 border-t border-outline-variant">
                          <span className="text-on-surface-variant">{grupo.tipo === 'cliente' ? 'Recebido' : 'Pago'}: <strong className="text-primary-container">{moeda(pagoGrupo)}</strong></span>
                          <span className="text-on-surface-variant">Falta {grupo.tipo === 'cliente' ? 'receber' : 'pagar'}: <strong className="text-error">{moeda(faltaGrupo)}</strong></span>
                        </div>
                      </div>
                      <button className="w-full text-center py-2 text-xs font-semibold text-primary border-t border-outline-variant" onClick={() => gerarPDFMedicaoCompleta(grupo, detalhe, previstoGrupo)}>🖨️ Relatório Completo</button>
                      {aberto && (
                        <div className="border-t border-outline-variant divide-y divide-outline-variant">
                          {medsComTotais.map(({ med, indice, totalLiquido, totalPeriodo, descontoAdiantamento, statusPag, isAdiantamento }) => (
                            <button key={med.id} className="w-full text-left px-4 py-3 flex justify-between items-center gap-2" onClick={() => { const itensFiltrados = svs.filter(s => med.tipo !== 'fornecedor' || !med.fornecedor || s.fornecedor === med.fornecedor); abrirPreenchimentoMedicao(med, itensFiltrados) }}>
                              <div>
                                <div className="font-semibold text-sm text-on-surface">{isAdiantamento ? '💰 Adiantamento' : `Medição ${indice}`} <span className="text-on-surface-variant font-normal">· {med.numero}</span>{isAdiantamento && med.observacao && <span className="text-on-surface-variant font-normal"> — {med.observacao}</span>}</div>
                                <div className="text-[11px] text-on-surface-variant mt-0.5" data-testid="resumo-medicao-lista">{dataBR(med.data)} · {isAdiantamento ? moeda(totalLiquido) : <>medido {moeda(totalPeriodo)}{descontoAdiantamento > 0.005 ? <> · abatido {moeda(descontoAdiantamento)}</> : null} · <b className={totalLiquido > 0.005 ? 'text-on-surface' : 'text-primary-container'}>a pagar {moeda(totalLiquido)}</b></>}</div>
                              </div>
                              <span className={`text-[10px] font-semibold px-2 py-1 rounded-full border shrink-0 ${statusPag === 'pago' ? 'bg-primary-container/10 text-primary-container border-primary-container/20' : statusPag === 'programado' ? 'bg-tertiary/10 text-tertiary border-tertiary/20' : 'bg-surface-variant text-on-surface-variant border-outline-variant'}`}>
                                {statusPag === 'pago' ? '✅ Pago' : statusPag === 'programado' ? '📅 Programado' : (!isAdiantamento && totalLiquido <= 0.005 && totalPeriodo > 0) ? '✅ Abatido' : '📝 Rascunho'}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          )}

          {aba === 'cronograma' && (() => {
            const etapasObra = etapas.filter(e => e.obra_id === detalhe.id)
            const modoCron = modoEfetivoCronograma(detalhe, etapasObra)
            const orcVinculadoCron = orcamentos.find(o => o.obra_id === detalhe.id)
            const qtdItensOrcCron = orcVinculadoCron ? orcItens.filter(i => i.orcamento_id === orcVinculadoCron.id).length : 0

            if (!modoCron) {
              return (
                <div className="flex flex-col gap-3">
                  <div className="text-center">
                    <div className="text-3xl mb-1">📅</div>
                    <div className="text-sm font-bold text-on-surface">Como montar o cronograma desta obra?</div>
                    <div className="text-[12px] text-on-surface-variant mt-1">Em todas as opções dá para ajustar datas e acrescentar etapas depois; atrasos e mudanças de data ficam registrados com o motivo.</div>
                  </div>
                  {MODOS_CRONOGRAMA.map(m => {
                    const indisponivel = m.id === 'servicos' ? svs.length === 0 : m.id === 'orcamento' ? qtdItensOrcCron === 0 : false
                    const aviso = m.id === 'servicos' && svs.length === 0 ? 'Cadastre serviços para usar esta opção.'
                      : m.id === 'orcamento' && !orcVinculadoCron ? 'Esta obra não tem orçamento vinculado.'
                      : m.id === 'orcamento' && qtdItensOrcCron === 0 ? 'O orçamento vinculado ainda não tem itens.' : ''
                    return (
                      <div key={m.id} className={`bg-surface-container border rounded-xl p-4 ${indisponivel ? 'border-outline-variant opacity-60' : 'border-primary/30'}`} data-testid={`modo-cronograma-${m.id}`}>
                        <div className="font-bold text-sm text-on-surface mb-1">{m.icone} {m.titulo}</div>
                        <div className="text-[12px] text-on-surface-variant leading-relaxed mb-2">{m.descricao}</div>
                        {aviso && <div className="text-[11px] text-error mb-2">{aviso}</div>}
                        <button className={btnPrimaryCls + (indisponivel ? ' opacity-50' : '')} disabled={indisponivel} onClick={() => escolherModoCronograma(detalhe, m.id)}>Usar esta opção</button>
                      </div>
                    )
                  })}
                </div>
              )
            }

            const modoInfo = MODOS_CRONOGRAMA.find(m => m.id === modoCron)!
            const { linhas: linhasCron, agruparPorCategoria } = ordenarLinhasCronograma(montarLinhasCronograma(etapasObra, svs, orcItens), modoCron, ordemCategoria)
            const todasDatasCron = linhasCron.flatMap(l => [l.et.data_inicio_prevista, l.et.data_fim_prevista]).filter(Boolean) as string[]
            const iniGanttStr = detalhe.data_inicio || (todasDatasCron.length ? [...todasDatasCron].sort()[0] : null)
            const fimGanttStr = detalhe.data_previsao || (todasDatasCron.length ? [...todasDatasCron].sort().slice(-1)[0] : null)
            const inicioObra = iniGanttStr ? new Date(iniGanttStr + 'T00:00:00') : null
            const fimObra = fimGanttStr ? new Date(fimGanttStr + 'T00:00:00') : null
            const totalMsObra = inicioObra && fimObra ? Math.max(fimObra.getTime() - inicioObra.getTime(), 86400000) : 1
            const hojeGantt = inicioObra ? Math.max(0, Math.min(100, ((new Date().getTime() - inicioObra.getTime()) / totalMsObra) * 100)) : 0
            const hojeDentro = !!(inicioObra && fimObra && new Date() >= inicioObra && new Date() <= fimObra)
            const hojeStr = hojeISO()
            const itensOrcFaltando = modoCron === 'orcamento' && orcVinculadoCron
              ? [...orcItens.filter(i => i.orcamento_id === orcVinculadoCron.id), ...itensDosAdicionais(orcamentos, orcItens, detalhe.id)].filter(i => !etapasObra.some(e => e.orcamento_item_id === i.id)).length : 0
            return (
              <div className="flex flex-col gap-3">
                <div className="text-[12px] text-on-surface-variant">Modo: <b className="text-on-surface">{modoInfo.icone} {modoInfo.titulo}</b></div>
                <div className="grid grid-cols-2 gap-2">
                  <button className={btnSecondaryCls} onClick={() => { setFEtapa({ nome: '', categoria: '', fornecedor: '', inicio: '', fim: '' }); setMostrarNovaEtapa(true) }} data-testid="btn-nova-etapa">+ Etapa</button>
                  <button className={btnSecondaryCls} onClick={() => trocarModoCronograma(detalhe)}>↩ Trocar modo</button>
                </div>
                {itensOrcFaltando > 0 && <button className={btnSecondaryCls} onClick={() => importarItensOrcamentoCronograma(detalhe)}>🔄 Trazer {itensOrcFaltando} item(ns) novo(s) do orçamento</button>}
                {linhasCron.length > 0 && <button className={btnSecondaryCls} onClick={() => gerarPDFCronograma(detalhe, linhasCron)}>🖨️ Gerar Cronograma PDF</button>}
                {linhasCron.length === 0 && (
                  modoCron === 'servicos' && (!detalhe.data_inicio || !detalhe.data_previsao)
                    ? <div className="text-center py-8 text-on-surface-variant text-body-sm">Informe as datas de início e fim da obra no desktop para o sistema distribuir os serviços automaticamente.</div>
                    : <div className="text-center py-8 text-on-surface-variant text-body-sm">Nenhuma etapa ainda. Use + Etapa para cadastrar a primeira.</div>
                )}
                {linhasCron.length > 0 && inicioObra && fimObra && (
                  <div className="bg-surface-container border border-outline-variant rounded-xl p-3.5">
                    <div className="text-[11px] font-bold text-on-surface-variant uppercase mb-2">📊 Gantt</div>
                    <div className="flex justify-between text-[10px] text-on-surface-variant mb-2">
                      <span>{dataBR(iniGanttStr!)}</span>
                      <span>{dataBR(fimGanttStr!)}</span>
                    </div>
                    <div className="flex flex-col gap-2">
                      {linhasCron.map(l => {
                        const { xPct, larguraPct } = calcularBarraGantt(inicioObra, fimObra, l.et.data_inicio_prevista, l.et.data_fim_prevista)
                        return (
                          <div key={l.et.id}>
                            <div className="text-[10px] text-on-surface-variant truncate mb-0.5">{l.nome}</div>
                            <div className="relative h-4 bg-surface-container-low rounded overflow-hidden">
                              <div className={`absolute top-0 h-full rounded ${corBarraEtapa(statusVisualEtapa(l.et, hojeStr))}`} style={{ left: xPct + '%', width: larguraPct + '%' }} />
                              {hojeDentro && <div className="absolute top-0 h-full w-px bg-primary" style={{ left: hojeGantt + '%' }} />}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
                {linhasCron.map((linha, idx) => {
                  const et = linha.et
                  const statusV = statusVisualEtapa(et, hojeStr)
                  const categoriaAtual = linha.categoria || 'Outros'
                  const categoriaAnterior = idx > 0 ? (linhasCron[idx - 1].categoria || 'Outros') : null
                  const histEtapa = cronHistorico.filter(h => h.etapa_id === et.id)
                  const ultimoMot = ultimoMotivoEtapa(et.id, cronHistorico)
                  const anterior = linhasCron[idx - 1], proxima = linhasCron[idx + 1]
                  const podeSubir = modoCron === 'servicos' && !!linha.servico && !!anterior?.servico && (anterior.servico.categoria || null) === (linha.servico.categoria || null)
                  const podeDescer = modoCron === 'servicos' && !!linha.servico && !!proxima?.servico && (proxima.servico.categoria || null) === (linha.servico.categoria || null)
                  return (
                    <Fragment key={et.id}>
                    {agruparPorCategoria && categoriaAtual !== categoriaAnterior && (
                      <div className="text-[10px] font-bold text-primary uppercase tracking-wide mt-2 first:mt-0">{categoriaAtual}</div>
                    )}
                    <div className="bg-surface-container border border-outline-variant rounded-xl p-4" data-testid="linha-etapa">
                      <div className="flex justify-between items-start gap-2 mb-2">
                        <div className="flex-1 min-w-0">
                          {linha.origem === 'servico' ? (
                            <div className="font-semibold text-sm text-on-surface">{linha.nome}</div>
                          ) : (
                            <input key={et.id + (et.nome || '')} className={inputCls + ' font-semibold'} defaultValue={linha.nome} onBlur={e => renomearEtapaCronograma(et, e.target.value)} />
                          )}
                          {linha.fornecedor && <div className="text-[11px] text-on-surface-variant">{linha.fornecedor}</div>}
                          {ultimoMot && <div className="text-[11px] text-tertiary mt-1">↳ {TIPOS_ALTERACAO_CRONOGRAMA[ultimoMot.tipo] || ultimoMot.tipo}: {ultimoMot.motivo}</div>}
                        </div>
                        <div className="flex gap-2 shrink-0">
                          {modoCron === 'servicos' && linha.servico && (
                            <>
                              <button disabled={!podeSubir} className="text-on-surface-variant disabled:opacity-20" onClick={() => reordenarServico(linha.servico, -1)}>▲</button>
                              <button disabled={!podeDescer} className="text-on-surface-variant disabled:opacity-20" onClick={() => reordenarServico(linha.servico, 1)}>▼</button>
                            </>
                          )}
                          {linha.origem !== 'servico' && <button className="text-error" onClick={() => excluirEtapaCronograma(linha)}>🗑️</button>}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5 mb-2">
                        <div>
                          <label className={labelCls}>Início Previsto</label>
                          <input type="date" className={inputCls} value={et.data_inicio_prevista || ''}
                            onChange={e => {
                              const v = e.target.value
                              if (v && et.data_fim_prevista && v > et.data_fim_prevista) return alert('O início não pode ser depois do fim previsto. Ajuste primeiro a data final.')
                              solicitarAlteracaoEtapa(linha, { data_inicio_prevista: v || null })
                            }} />
                        </div>
                        <div>
                          <label className={labelCls}>Fim Previsto</label>
                          <input type="date" className={inputCls} value={et.data_fim_prevista || ''}
                            onChange={e => {
                              const v = e.target.value
                              if (v && et.data_inicio_prevista && v < et.data_inicio_prevista) return alert('O fim não pode ser antes do início previsto. Ajuste primeiro a data inicial.')
                              solicitarAlteracaoEtapa(linha, { data_fim_prevista: v || null })
                            }} />
                        </div>
                      </div>
                      <select className={inputCls} value={et.status} onChange={e => solicitarAlteracaoEtapa(linha, { status: e.target.value })}>
                        {Object.entries(ETAPA_STATUS).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
                      </select>
                      {statusV === 'atrasada' && et.status !== 'atrasada' && <div className="text-[11px] text-error mt-1.5">⚠️ prazo vencido</div>}
                      <button className="text-[11px] text-primary underline mt-2" onClick={() => setEtapaHistAberta(etapaHistAberta === et.id ? null : et.id)}>📝 Histórico ({histEtapa.length})</button>
                      {etapaHistAberta === et.id && (
                        <div className="mt-2 flex flex-col gap-1.5 border-t border-outline-variant pt-2">
                          {histEtapa.length === 0 ? <div className="text-[12px] text-on-surface-variant">Nenhuma alteração registrada.</div> : histEtapa.map(h => (
                            <div key={h.id} className="text-[12px] text-on-surface">
                              <span className="text-on-surface-variant">{new Date(h.created_at).toLocaleString('pt-BR')} · {h.usuario_email || '—'}</span>{' '}
                              <b>{TIPOS_ALTERACAO_CRONOGRAMA[h.tipo] || h.tipo}</b>
                              {(h.inicio_anterior !== h.inicio_novo || h.fim_anterior !== h.fim_novo) && <span className="text-on-surface-variant"> · {dataBR(h.inicio_anterior)}–{dataBR(h.fim_anterior)} → {dataBR(h.inicio_novo)}–{dataBR(h.fim_novo)}</span>}
                              {h.status_anterior !== h.status_novo && <span className="text-on-surface-variant"> · {ETAPA_STATUS[h.status_anterior] || '—'} → {ETAPA_STATUS[h.status_novo] || '—'}</span>}
                              {h.motivo && <div className="text-tertiary">“{h.motivo}”</div>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    </Fragment>
                  )
                })}

                {mostrarNovaEtapa && (
                  <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[1000] p-4" onClick={e => e.target === e.currentTarget && setMostrarNovaEtapa(false)}>
                    <div className="bg-surface-container border border-outline-variant rounded-2xl p-6 w-full max-w-[420px] max-h-[92vh] overflow-y-auto">
                      <div className="text-base font-bold text-on-surface mb-4">+ Nova Etapa do Cronograma</div>
                      <div className="mb-3"><label className={labelCls}>Nome da etapa *</label><input className={inputCls} value={fEtapa.nome} onChange={e => setFEtapa({ ...fEtapa, nome: e.target.value })} data-testid="input-nome-etapa" /></div>
                      <div className="mb-3"><label className={labelCls}>Categoria</label>
                        <select className={inputCls} value={fEtapa.categoria} onChange={e => setFEtapa({ ...fEtapa, categoria: e.target.value })}>
                          <option value="">— sem categoria —</option>
                          {CATEGORIAS.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                      <div className="mb-3"><label className={labelCls}>Fornecedor</label><input className={inputCls} value={fEtapa.fornecedor} onChange={e => setFEtapa({ ...fEtapa, fornecedor: e.target.value })} /></div>
                      <div className="grid grid-cols-2 gap-2.5 mb-4">
                        <div><label className={labelCls}>Início previsto</label><input type="date" className={inputCls} value={fEtapa.inicio} onChange={e => setFEtapa({ ...fEtapa, inicio: e.target.value })} data-testid="input-inicio-etapa" /></div>
                        <div><label className={labelCls}>Fim previsto</label><input type="date" className={inputCls} value={fEtapa.fim} onChange={e => setFEtapa({ ...fEtapa, fim: e.target.value })} data-testid="input-fim-etapa" /></div>
                      </div>
                      <div className="flex gap-2">
                        <button className={btnSecondaryCls + ' flex-1'} onClick={() => setMostrarNovaEtapa(false)}>Cancelar</button>
                        <button className={btnPrimaryCls + ' flex-1'} onClick={salvarNovaEtapa} data-testid="btn-salvar-etapa">Adicionar</button>
                      </div>
                    </div>
                  </div>
                )}

                {alteracaoCron && (
                  <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[1000] p-4" onClick={e => e.target === e.currentTarget && setAlteracaoCron(null)}>
                    <div className="bg-surface-container border border-outline-variant rounded-2xl p-6 w-full max-w-[420px] max-h-[92vh] overflow-y-auto" data-testid="modal-alterar-etapa">
                      <div className="text-base font-bold text-on-surface mb-1.5">📝 Registrar alteração</div>
                      <div className="text-body-sm text-on-surface-variant mb-3">
                        Etapa <b className="text-on-surface">{alteracaoCron.nome}</b>
                        <div className="mt-1 text-[12px]">
                          {'data_inicio_prevista' in alteracaoCron.patch && <div>Início: {dataBR(alteracaoCron.et.data_inicio_prevista)} → <b className="text-on-surface">{dataBR(alteracaoCron.patch.data_inicio_prevista)}</b></div>}
                          {'data_fim_prevista' in alteracaoCron.patch && <div>Fim: {dataBR(alteracaoCron.et.data_fim_prevista)} → <b className="text-on-surface">{dataBR(alteracaoCron.patch.data_fim_prevista)}</b></div>}
                          {'status' in alteracaoCron.patch && <div>Status: {ETAPA_STATUS[alteracaoCron.et.status] || '—'} → <b className="text-on-surface">{ETAPA_STATUS[alteracaoCron.patch.status]}</b></div>}
                        </div>
                      </div>
                      <div className="mb-3">
                        <label className={labelCls}>Tipo da alteração</label>
                        <select className={inputCls} value={alteracaoCron.tipo} onChange={e => setAlteracaoCron({ ...alteracaoCron, tipo: e.target.value })}>
                          {Object.entries(TIPOS_ALTERACAO_CRONOGRAMA).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
                        </select>
                      </div>
                      <div className="mb-4">
                        <label className={labelCls}>Motivo {alteracaoCron.tipo !== 'ajuste' ? '*' : '(opcional)'}</label>
                        <textarea className={inputCls} rows={3} placeholder="Ex.: chuva forte atrasou a concretagem..." value={alteracaoCron.motivo} onChange={e => setAlteracaoCron({ ...alteracaoCron, motivo: e.target.value })} data-testid="input-motivo-etapa" />
                      </div>
                      <div className="flex gap-2">
                        <button className={btnSecondaryCls + ' flex-1'} onClick={() => setAlteracaoCron(null)}>Cancelar</button>
                        <button className={btnPrimaryCls + ' flex-1'} onClick={confirmarAlteracaoEtapa} data-testid="btn-confirmar-alteracao-etapa">Confirmar</button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )
          })()}

          {aba === 'nf' && (
            <div className="bg-surface-container border border-outline-variant rounded-xl p-5 text-center">
              <span className="material-symbols-outlined text-primary text-[36px]">receipt_long</span>
              <div className="font-bold text-on-surface mt-2">Lançar NF desta obra</div>
              <div className="text-body-sm text-on-surface-variant mt-1 mb-4">Abre o assistente do Financeiro já com esta obra selecionada</div>
              <button className={btnPrimaryCls} onClick={() => { localStorage.setItem('viga_financeiro_obra_id', detalhe.id); window.location.href = '/m/financeiro' }}>+ Lançar NF</button>
            </div>
          )}
        </div>
      </MobileShell>
    )
  }

  // ── Tela: Lista ───────────────────────────────────────────────────
  return (
    <MobileShell title="Obras">
      <div className="p-4 flex flex-col gap-3">
        <input className={inputCls} placeholder="Pesquisar por nome, cliente ou código..." value={busca} onChange={e => setBusca(e.target.value)} />
        <div className="flex gap-2 overflow-x-auto pb-1">
          {['todos', ...Object.keys(STATUS_NOME)].map(f => (
            <button key={f} onClick={() => setFiltro(f)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border ${filtro === f ? 'bg-primary/10 text-primary border-primary/30' : 'bg-surface-container text-on-surface-variant border-outline-variant'}`}>
              {f === 'todos' ? 'Todos' : STATUS_NOME[f]}
            </button>
          ))}
        </div>
        {filtrados.length === 0 ? (
          <div className="text-center py-10 text-on-surface-variant text-body-sm">Nenhuma obra encontrada</div>
        ) : filtrados.map(o => (
          <button key={o.id} onClick={() => { setDetalhe(o); setAba('resumo'); setTela('detalhe') }}
            className="text-left bg-surface-container border border-outline-variant rounded-xl p-4">
            <div className="flex justify-between items-start gap-2">
              <div className="min-w-0">
                <div className="font-bold text-on-surface text-sm truncate">{o.nome}</div>
                <div className="text-[11px] text-on-surface-variant truncate">{o.codigo} · {o.cliente}</div>
              </div>
              <span className="text-[10px] font-semibold text-on-surface-variant uppercase shrink-0">{STATUS_NOME[o.status] || o.status}</span>
            </div>
          </button>
        ))}
      </div>
    </MobileShell>
  )
}
