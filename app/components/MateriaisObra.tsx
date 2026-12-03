'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  MOTIVOS_TROCA, STATUS_LISTA, STATUS_MATERIAL, TIPOS_ANEXO, UNIDADES_MATERIAL, abrirPdfMateriais, atualizarMaterial, baixarExcelMateriais, carregarMateriais, criarMaterial,
  criarVariosMateriais, dataBR, definirStatusMaterial, enviarAnexoMaterial, excluirMaterial, hojeLocal, importarMateriaisDoOrcamento, lerListaColada, linhasDeExport,
  linkAnexoMaterial, materialAtrasado, moeda, registrarRecebimento, registrarTroca, removerAnexoMaterial, tamanhoLegivel, totaisMateriais, trocaConcluida, valorTotal,
  type AnexoMaterial, type DadosMaterial, type Material, type StatusMaterial,
} from '../lib/materiais'

const inputCls = 'w-full bg-surface-container-low border border-outline-variant rounded-lg text-on-surface px-3 py-2.5 text-sm outline-none focus:border-primary transition-all placeholder:text-on-surface-variant/50'
const labelCls = 'text-[11px] text-on-surface-variant font-semibold uppercase tracking-wide block mb-1.5'
const btnPrimaryCls = 'bg-primary text-on-primary rounded-lg px-4 py-2.5 text-sm font-bold hover:opacity-90 transition-all cursor-pointer disabled:opacity-50'
const btnSecondaryCls = 'bg-surface-container-low border border-outline-variant text-on-surface-variant rounded-lg px-3.5 py-2.5 text-sm hover:bg-surface-variant transition-all cursor-pointer disabled:opacity-50'
const btnSmCls = 'bg-primary/10 border border-primary/30 text-primary rounded-md px-2.5 py-1.5 text-xs font-semibold hover:bg-primary/20 transition-all cursor-pointer disabled:opacity-50'
const cardCls = 'bg-surface-container border border-outline-variant rounded-xl'

// Chave pública (anon): o acesso real é decidido pelo token do usuário, injetado em lib/authFetch.ts.
const SUPABASE_URL = 'https://vupjtoeqltzlnplijnzr.supabase.co'
const HDR = { apikey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ1cGp0b2VxbHR6bG5wbGlqbnpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2NTE4MzIsImV4cCI6MjA5NTIyNzgzMn0.gPSHIeM_dFQ_dmR1Ui1GSDLTVkFny2LDe2YtASapgPQ', Authorization: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ1cGp0b2VxbHR6bG5wbGlqbnpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2NTE4MzIsImV4cCI6MjA5NTIyNzgzMn0.gPSHIeM_dFQ_dmR1Ui1GSDLTVkFny2LDe2YtASapgPQ' }

const FORM_VAZIO = { item: '', descricao: '', categoria: '', ambiente: '', quantidade: '1', unidade: 'un', valor_unitario: '', fornecedor: '', status: 'a_comprar' as StatusMaterial, data_compra: '', data_prevista: '', data_chegada: '', observacao: '' }
const paraNumero = (v: string) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : NaN }

// Aba "Materiais" da obra (computador e celular). O cliente de obra de gerenciamento vê a mesma lista pelo portal.
export default function MateriaisObra({ obra, meuId }: { obra: any; meuId: string }) {
  const [usuarios, setUsuarios] = useState<any[]>([])
  const [empresaNome, setEmpresaNome] = useState('')
  useEffect(() => {
    // nomes de quem conferiu e a empresa no cabeçalho do PDF (opcionais: se falhar, a lista funciona igual)
    fetch(`${SUPABASE_URL}/rest/v1/usuarios?select=id,nome,email`, { headers: HDR }).then(r => r.json()).then(d => Array.isArray(d) && setUsuarios(d)).catch(() => {})
    fetch(`${SUPABASE_URL}/rest/v1/empresa_config?select=nome_empresa&limit=1`, { headers: HDR }).then(r => r.json()).then(d => Array.isArray(d) && d[0]?.nome_empresa && setEmpresaNome(d[0].nome_empresa)).catch(() => {})
  }, [])
  const [materiais, setMateriais] = useState<Material[] | null>(null)
  const [anexos, setAnexos] = useState<AnexoMaterial[]>([])
  const [erro, setErro] = useState('')
  const [filtro, setFiltro] = useState<'todos' | StatusMaterial | 'atrasados'>('todos')
  const [busca, setBusca] = useState('')
  const [modal, setModal] = useState<null | { tipo: 'material'; id: string | null } | { tipo: 'chegou'; id: string } | { tipo: 'colar' }>(null)
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [comValores, setComValores] = useState(true)
  const hoje = hojeLocal()
  const nomeUsuario = (id?: string | null) => { const u = usuarios.find(x => x.id === id); return u ? (u.nome || (u.email || '').split('@')[0]) : '' }

  const recarregar = useCallback(async () => {
    try { const r = await carregarMateriais(obra.id); setMateriais(r.materiais); setAnexos(r.anexos); setErro('') }
    catch (e: any) { setErro(e?.message || 'Falha ao carregar'); setMateriais([]) }
  }, [obra.id])
  useEffect(() => { setMateriais(null); recarregar() }, [recarregar])

  async function executar(fn: () => Promise<void>, ok?: string) {
    if (ocupado) return
    setOcupado(true)
    try { await fn(); await recarregar(); if (ok) setAviso(ok) } catch (e: any) { alert('Não foi possível concluir: ' + (e?.message || 'tente novamente')) }
    setOcupado(false)
  }

  const lista = materiais || []
  const totais = useMemo(() => totaisMateriais(lista, hoje), [lista, hoje])
  // ordem: cada material seguido das suas trocas
  const ordenados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    const passa = (m: Material) => {
      if (filtro === 'atrasados' ? !materialAtrasado(m, hoje) : filtro !== 'todos' && m.status !== filtro) return false
      return !termo || [m.item, m.descricao, m.fornecedor, m.ambiente, m.categoria].some(v => String(v || '').toLowerCase().includes(termo))
    }
    const filhos = new Map<string, Material[]>()
    for (const m of lista) if (m.troca_de) filhos.set(m.troca_de, [...(filhos.get(m.troca_de) || []), m])
    const saida: Material[] = []
    for (const m of lista.filter(x => !x.troca_de || !lista.some(p => p.id === x.troca_de))) {
      const grupo = [m, ...(filhos.get(m.id) || [])]
      if (grupo.some(passa)) saida.push(...grupo)
    }
    return saida
  }, [lista, filtro, busca, hoje])

  const material = (id: string | null) => lista.find(m => m.id === id) || null
  const anexosDe = (id: string) => anexos.filter(a => a.material_id === id)
  const opcoesExport = { obraNome: obra.nome, cliente: obra.cliente, endereco: obra.endereco, empresa: empresaNome, mostrarValores: comValores }
  const gerenciamento = !!obra.gerenciamento

  if (materiais === null) return <div className={cardCls + ' p-8 text-center text-on-surface-variant'}>Carregando materiais...</div>
  if (erro) return (
    <div className={cardCls + ' p-8 text-center'} data-testid="materiais-erro">
      <div className="text-4xl mb-2">🛠️</div>
      <div className="font-bold text-on-surface mb-1">A lista de materiais ainda não foi ativada no banco de dados</div>
      <p className="text-body-sm text-on-surface-variant max-w-[520px] mx-auto">{erro}. Rode o arquivo <code>sql/2026-12-03_obra_materiais.sql</code> no SQL Editor do Supabase e recarregue.</p>
    </div>
  )

  const kpi = (rot: string, v: string | number, cor: string, onClick?: () => void) => (
    <button type="button" onClick={onClick} className={`${cardCls} p-3 text-left ${onClick ? 'cursor-pointer hover:border-primary' : 'cursor-default'}`}>
      <div className="text-[10px] text-on-surface-variant uppercase tracking-widest mb-1">{rot}</div>
      <div className={`text-lg font-bold ${cor}`}>{v}</div>
    </button>
  )

  return (
    <div data-testid="aba-materiais">
      <div className={`rounded-lg px-4 py-2.5 mb-4 text-[12px] border ${gerenciamento ? 'bg-secondary/10 border-secondary/30 text-secondary' : 'bg-surface-container-low border-outline-variant text-on-surface-variant'}`} data-testid="aviso-visibilidade">
        {gerenciamento
          ? '👁️ Obra de gerenciamento: esta lista aparece para o cliente no portal (material, quantidade, loja, status, datas, valores e anexos), para ele acompanhar o que falta comprar.'
          : '🔒 Controle interno: o cliente não vê esta lista nem os valores.'}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 mb-4">
        {kpi('Itens', totais.itens, 'text-on-surface')}
        {kpi('A comprar / cotação', totais.porStatus.a_comprar + totais.porStatus.em_cotacao, 'text-secondary')}
        {kpi('Comprados (a chegar)', totais.porStatus.comprado, 'text-tertiary')}
        {kpi('Recebidos', totais.porStatus.recebido, 'text-primary')}
        {kpi('Atrasados', totais.atrasados, totais.atrasados ? 'text-error' : 'text-on-surface-variant', () => setFiltro('atrasados'))}
        {kpi(comValores ? 'Total previsto' : 'Total comprado', comValores ? moeda(totais.previsto) : moeda(totais.comprado), 'text-primary-container')}
      </div>
      {totais.semPreco > 0 && <div className="text-[11px] text-tertiary mb-3">⚠️ {totais.semPreco} {totais.semPreco === 1 ? 'item ainda sem preço' : 'itens ainda sem preço'} — o total previsto está incompleto.</div>}

      <div className="flex gap-2 flex-wrap items-center mb-3">
        <button className={btnPrimaryCls} onClick={() => setModal({ tipo: 'material', id: null })} data-testid="btn-novo-material">+ Material</button>
        <button className={btnSecondaryCls} onClick={() => setModal({ tipo: 'colar' })} data-testid="btn-colar">📋 Colar lista</button>
        <button className={btnSecondaryCls} disabled={ocupado} onClick={() => executar(async () => {
          const r = await importarMateriaisDoOrcamento(obra.id, lista, meuId || null)
          setAviso(r.semOrcamento ? 'Esta obra não tem orçamento vinculado.' : r.adicionados === 0 ? 'Nenhum material novo no orçamento (a composição dos itens não tem materiais ou eles já estão na lista).' : `${r.adicionados} material(is) importado(s) do orçamento${r.jaExistiam ? ` (${r.jaExistiam} já estava(m) na lista)` : ''}.`)
        })} data-testid="btn-importar-orcamento">💼 Importar do orçamento</button>
        <span className="flex-1" />
        <label className="flex items-center gap-1.5 text-[12px] text-on-surface-variant cursor-pointer"><input type="checkbox" className="accent-primary" checked={comValores} onChange={e => setComValores(e.target.checked)} />com valores</label>
        <button className={btnSecondaryCls} onClick={() => abrirPdfMateriais(linhasDeExport(lista), opcoesExport)} data-testid="btn-pdf">📄 PDF</button>
        <button className={btnSecondaryCls} onClick={() => abrirPdfMateriais(linhasDeExport(lista), { ...opcoesExport, apenasPendentes: true, titulo: 'Lista de compras' })} data-testid="btn-pdf-loja">🛒 Lista p/ loja</button>
        <button className={btnSecondaryCls} onClick={() => baixarExcelMateriais(linhasDeExport(lista), opcoesExport)} data-testid="btn-excel">📊 Excel</button>
      </div>

      {aviso && <div className="bg-primary/10 border border-primary/30 rounded-lg px-4 py-2.5 mb-3 text-sm flex justify-between gap-3" data-testid="aviso-materiais"><span>{aviso}</span><button className="text-on-surface-variant" onClick={() => setAviso('')} aria-label="Fechar aviso">×</button></div>}

      <div className="flex gap-2 flex-wrap items-center mb-3">
        {([['todos', 'Todos', lista.length], ...STATUS_LISTA.filter(s => s !== 'cancelado').map(s => [s, STATUS_MATERIAL[s].nome, totais.porStatus[s]])] as [string, string, number][]).map(([k, rot, n]) => (
          <button key={k} onClick={() => setFiltro(k as any)} data-testid={`filtro-${k}`} className={`px-3 py-1.5 rounded-lg text-xs border cursor-pointer ${filtro === k ? 'bg-primary/20 text-primary border-primary/40 font-bold' : 'bg-surface-container border-outline-variant text-on-surface-variant'}`}>{rot} ({n})</button>
        ))}
        <input className={inputCls + ' !w-auto flex-1 min-w-[160px]'} placeholder="Buscar material, loja, ambiente..." value={busca} onChange={e => setBusca(e.target.value)} />
      </div>

      {ordenados.length === 0 ? (
        <div className={cardCls + ' text-center py-12 px-4'}>
          <div className="text-4xl mb-2">🧱</div>
          <div className="font-bold text-on-surface mb-1">{lista.length === 0 ? 'Nenhum material cadastrado ainda' : 'Nada encontrado com estes filtros'}</div>
          {lista.length === 0 && <div className="text-body-sm text-on-surface-variant">Use “+ Material”, cole uma lista ou importe do orçamento da obra.</div>}
        </div>
      ) : (
        <div className="flex flex-col gap-2" data-testid="lista-materiais">
          {ordenados.map(m => {
            const pai = m.troca_de ? material(m.troca_de) : null
            const atrasado = materialAtrasado(m, hoje)
            const st = STATUS_MATERIAL[m.status]
            const nAnexos = anexosDe(m.id).length
            return (
              <div key={m.id} className={`${cardCls} p-3.5 ${pai ? 'ml-5 border-l-4 border-l-error/60' : ''} ${m.status === 'cancelado' ? 'opacity-60' : ''}`} data-testid="card-material">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0 flex-1 cursor-pointer" onClick={() => setModal({ tipo: 'material', id: m.id })}>
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${st.cor}`}>{st.icone} {trocaConcluida(m, lista) ? 'Trocado ✅' : st.nome}</span>
                      {m.troca_de && <span className="text-[11px] font-bold text-error">🔁 Troca</span>}
                      {atrasado && <span className="text-[11px] font-bold text-error" data-testid="material-atrasado">⏰ atrasado</span>}
                      {m.conferido && <span className="text-[11px] font-bold text-primary" title={m.conferido_por ? 'Conferido por ' + nomeUsuario(m.conferido_por) : ''}>☑ OK</span>}
                      {nAnexos > 0 && <span className="text-[11px] text-on-surface-variant">📎 {nAnexos}</span>}
                    </div>
                    <div className="font-semibold text-sm text-on-surface">{m.item}</div>
                    {m.descricao && <div className="text-[12px] text-on-surface-variant">{m.descricao}</div>}
                    <div className="text-[12px] text-on-surface-variant mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span><b className="text-on-surface">{String(m.quantidade).replace('.', ',')} {m.unidade}</b></span>
                      {m.ambiente && <span>📍 {m.ambiente}</span>}
                      {m.fornecedor && <span>🏪 {m.fornecedor}</span>}
                      {m.data_prevista && !m.data_chegada && <span>📅 prev. {dataBR(m.data_prevista)}</span>}
                      {m.data_chegada && <span>📥 chegou {dataBR(m.data_chegada)}</span>}
                      {m.valor_unitario != null && comValores && <span>💰 {moeda(valorTotal(m))}</span>}
                    </div>
                    {m.ocorrido && <div className="text-[12px] text-error mt-1">⚠️ {m.motivo_troca ? m.motivo_troca + ': ' : ''}{m.ocorrido}</div>}
                  </div>
                  <div className="flex gap-2 items-center shrink-0 flex-wrap">
                    {m.status !== 'recebido' && m.status !== 'em_troca' && m.status !== 'cancelado' && (
                      <button className={btnSmCls} disabled={ocupado} onClick={() => setModal({ tipo: 'chegou', id: m.id })} data-testid="btn-chegou">📥 Chegou</button>
                    )}
                    <select value={m.status} disabled={ocupado} onChange={e => executar(() => definirStatusMaterial(m, e.target.value as StatusMaterial).then(() => undefined))} data-testid="select-status-material"
                      className="bg-surface-container-low border border-outline-variant rounded-lg text-on-surface text-xs px-2 py-1.5 outline-none focus:border-primary cursor-pointer">
                      {STATUS_LISTA.map(s => <option key={s} value={s}>{STATUS_MATERIAL[s].icone} {STATUS_MATERIAL[s].nome}</option>)}
                    </select>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {modal?.tipo === 'material' && (
        <FormMaterial obraId={obra.id} inicial={material(modal.id)} anexos={modal.id ? anexosDe(modal.id) : []} lista={lista} meuId={meuId} nomeUsuario={nomeUsuario} comValores={comValores}
          onFechar={() => setModal(null)} onAtualizar={recarregar}
          onSalvar={async (dados, id) => { await (id ? atualizarMaterial(id, dados) : criarMaterial(obra.id, dados, meuId || null)); await recarregar(); setModal(null); setAviso(id ? 'Material atualizado.' : 'Material adicionado.') }}
          onExcluir={async m => { await excluirMaterial(m, anexos); await recarregar(); setModal(null) }}
          onTroca={async (m, p) => { await registrarTroca(m, { ...p, usuarioId: meuId || null }); await recarregar(); setModal(null); setAviso(`Troca registrada: o ocorrido ficou no material original e uma nova linha de troca foi criada para controlar a compra e o recebimento.`) }} />
      )}
      {modal?.tipo === 'chegou' && material(modal.id) && (
        <ModalChegou m={material(modal.id)!}
          onFechar={() => setModal(null)}
          onConfirmar={async (data, ok, troca) => {
            const m = material(modal.id)!
            if (troca) await registrarTroca({ ...m, data_chegada: data }, { ...troca, usuarioId: meuId || null })
            else await registrarRecebimento(m, { dataChegada: data, ok, usuarioId: meuId || null })
            await recarregar(); setModal(null)
            setAviso(troca ? 'Troca registrada. Uma nova linha foi criada para acompanhar a reposição.' : ok ? 'Recebimento confirmado ✅' : 'Recebimento registrado (sem o OK da conferência).')
          }} />
      )}
      {modal?.tipo === 'colar' && (
        <ModalColar onFechar={() => setModal(null)} onAdicionar={async itens => { await criarVariosMateriais(obra.id, itens, meuId || null); await recarregar(); setModal(null); setAviso(`${itens.length} material(is) adicionado(s).`) }} />
      )}
    </div>
  )
}

// ── Formulário de material (criar/editar), com recebimento, troca e anexos ───────────────
function FormMaterial({ obraId, inicial, anexos, lista, meuId, nomeUsuario, comValores, onFechar, onAtualizar, onSalvar, onExcluir, onTroca }: {
  obraId: string; inicial: Material | null; anexos: AnexoMaterial[]; lista: Material[]; meuId: string; nomeUsuario: (id?: string | null) => string; comValores: boolean
  onFechar: () => void; onAtualizar: () => Promise<void>; onSalvar: (d: DadosMaterial & { status: StatusMaterial }, id: string | null) => Promise<void>
  onExcluir: (m: Material) => Promise<void>; onTroca: (m: Material, p: { motivo: string; ocorrido: string }) => Promise<void>
}) {
  const [f, setF] = useState(inicial ? {
    item: inicial.item, descricao: inicial.descricao || '', categoria: inicial.categoria || '', ambiente: inicial.ambiente || '', quantidade: String(inicial.quantidade), unidade: inicial.unidade,
    valor_unitario: inicial.valor_unitario != null ? String(inicial.valor_unitario) : '', fornecedor: inicial.fornecedor || '', status: inicial.status, data_compra: inicial.data_compra || '',
    data_prevista: inicial.data_prevista || '', data_chegada: inicial.data_chegada || '', observacao: inicial.observacao || '',
  } : FORM_VAZIO)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [tipoAnexo, setTipoAnexo] = useState('nf')
  const [trocando, setTrocando] = useState(false)
  const [motivo, setMotivo] = useState(MOTIVOS_TROCA[0]); const [ocorrido, setOcorrido] = useState('')
  const arquivoRef = useRef<HTMLInputElement>(null)
  const set = (k: string, v: any) => setF(p => ({ ...p, [k]: v }))
  const qtd = paraNumero(f.quantidade), vu = paraNumero(f.valor_unitario)
  const trocas = inicial ? lista.filter(t => t.troca_de === inicial.id) : []

  async function salvar() {
    if (!f.item.trim()) return setErro('Informe o nome do material')
    if (!(qtd > 0)) return setErro('Informe a quantidade')
    setSalvando(true); setErro('')
    try {
      await onSalvar({ item: f.item, descricao: f.descricao, categoria: f.categoria, ambiente: f.ambiente, quantidade: qtd, unidade: f.unidade, valor_unitario: Number.isNaN(vu) ? null : vu, fornecedor: f.fornecedor, status: f.status,
        data_compra: f.data_compra || null, data_prevista: f.data_prevista || null, data_chegada: f.data_chegada || null, observacao: f.observacao }, inicial?.id || null)
    } catch (e: any) { setErro(e?.message || 'Não foi possível salvar'); setSalvando(false) }
  }
  async function enviarArquivos(lista: FileList | null) {
    if (!inicial || !lista) return
    setErro('')
    try { for (const a of Array.from(lista)) await enviarAnexoMaterial(inicial.id, a, tipoAnexo, meuId || null); await onAtualizar() } catch (e: any) { setErro(e?.message || 'Falha ao enviar o arquivo') }
  }

  return (
    <div className="fixed inset-0 bg-black/80 flex items-end sm:items-center justify-center z-[1000] sm:p-4" onClick={e => e.target === e.currentTarget && !salvando && onFechar()}>
      <div className="bg-surface-container border border-outline-variant rounded-t-2xl sm:rounded-2xl p-5 sm:p-7 w-full max-w-[680px] max-h-[94vh] overflow-y-auto" data-testid="form-material">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="text-base font-bold text-on-surface">{inicial ? (inicial.troca_de ? '🔁 Troca de material' : 'Material') : '+ Novo material'}</div>
          <button className="text-on-surface-variant text-xl leading-none" onClick={onFechar} aria-label="Fechar">×</button>
        </div>

        <div className="grid grid-cols-2 gap-3 mb-3">
          <div className="col-span-2"><label className={labelCls}>Material *</label><input className={inputCls} value={f.item} onChange={e => set('item', e.target.value)} placeholder="Ex.: Porcelanato 60x60 retificado" data-testid="mat-item" /></div>
          <div className="col-span-2"><label className={labelCls}>Especificação (marca, modelo, cor, medida)</label><input className={inputCls} value={f.descricao} onChange={e => set('descricao', e.target.value)} data-testid="mat-descricao" /></div>
          <div><label className={labelCls}>Quantidade *</label><input className={inputCls} inputMode="decimal" value={f.quantidade} onChange={e => set('quantidade', e.target.value)} data-testid="mat-qtd" /></div>
          <div><label className={labelCls}>Unidade</label>
            <select className={inputCls} value={f.unidade} onChange={e => set('unidade', e.target.value)} data-testid="mat-unidade">{[...new Set([f.unidade, ...UNIDADES_MATERIAL])].map(u => <option key={u} value={u}>{u}</option>)}</select></div>
          <div><label className={labelCls}>Valor unitário (R$)</label><input className={inputCls} inputMode="decimal" value={f.valor_unitario} onChange={e => set('valor_unitario', e.target.value)} placeholder="vazio = sem preço" data-testid="mat-valor" /></div>
          <div className="flex flex-col justify-end"><div className="text-[11px] text-on-surface-variant uppercase tracking-wide mb-1.5">Total</div><div className="text-sm font-bold text-primary-container py-2.5" data-testid="mat-total">{qtd > 0 && !Number.isNaN(vu) ? moeda(qtd * vu) : '—'}</div></div>
          <div><label className={labelCls}>Loja / fornecedor</label><input className={inputCls} value={f.fornecedor} onChange={e => set('fornecedor', e.target.value)} data-testid="mat-fornecedor" /></div>
          <div><label className={labelCls}>Ambiente</label><input className={inputCls} value={f.ambiente} onChange={e => set('ambiente', e.target.value)} placeholder="Cozinha, Banheiro..." data-testid="mat-ambiente" /></div>
          <div><label className={labelCls}>Categoria</label><input className={inputCls} value={f.categoria} onChange={e => set('categoria', e.target.value)} placeholder="Piso, Elétrica..." /></div>
          <div><label className={labelCls}>Status</label>
            <select className={inputCls} value={f.status} onChange={e => set('status', e.target.value)} data-testid="mat-status">{STATUS_LISTA.map(s => <option key={s} value={s}>{STATUS_MATERIAL[s].icone} {STATUS_MATERIAL[s].nome}</option>)}</select></div>
          <div><label className={labelCls}>Data da compra</label><input type="date" className={inputCls} value={f.data_compra} onChange={e => set('data_compra', e.target.value)} /></div>
          <div><label className={labelCls}>Chegada prevista</label><input type="date" className={inputCls} value={f.data_prevista} onChange={e => set('data_prevista', e.target.value)} data-testid="mat-prevista" /></div>
          <div className="col-span-2"><label className={labelCls}>Data de chegada na obra</label><input type="date" className={inputCls} value={f.data_chegada} onChange={e => set('data_chegada', e.target.value)} data-testid="mat-chegada" /></div>
          <div className="col-span-2"><label className={labelCls}>Observação</label><textarea className={inputCls + ' min-h-[60px]'} value={f.observacao} onChange={e => set('observacao', e.target.value)} /></div>
        </div>

        {inicial && (
          <>
            <div className="border-t border-outline-variant pt-4 mb-4">
              <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                <div className="text-[11px] font-bold uppercase tracking-wide text-on-surface-variant">Anexos — NF, proposta de compra e fotos ({anexos.length})</div>
                <div className="flex gap-2 items-center">
                  <select className="bg-surface-container-low border border-outline-variant rounded-lg text-xs px-2 py-1.5 text-on-surface" value={tipoAnexo} onChange={e => setTipoAnexo(e.target.value)} data-testid="tipo-anexo">{Object.entries(TIPOS_ANEXO).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
                  <button className={btnSmCls} onClick={() => arquivoRef.current?.click()} data-testid="btn-anexar-material">📎 Anexar</button>
                  <input ref={arquivoRef} type="file" multiple accept="image/*,application/pdf,.xlsx,.xls,.doc,.docx" className="hidden" data-testid="input-anexo-material" onChange={e => { enviarArquivos(e.target.files); e.target.value = '' }} />
                </div>
              </div>
              {anexos.length === 0 ? <div className="text-[12px] text-on-surface-variant">Nenhum arquivo. Anexe a NF ou a proposta de compra para conferir o recebimento na obra.</div> : (
                <div className="flex flex-col gap-1">
                  {anexos.map(a => (
                    <div key={a.id} className="flex items-center gap-2 text-sm bg-surface-container-low rounded-lg px-3 py-2" data-testid="anexo-material">
                      <span className="text-[11px] shrink-0">{(TIPOS_ANEXO[a.tipo] || '📎').split(' ')[0]}</span>
                      <a href={linkAnexoMaterial(a.caminho)} target="_blank" rel="noreferrer" className="text-primary hover:underline truncate flex-1">{a.nome}</a>
                      <span className="text-[11px] text-on-surface-variant shrink-0">{tamanhoLegivel(a.tamanho)}</span>
                      <button className="text-error text-xs shrink-0" aria-label="Remover anexo" onClick={async () => { if (!confirm(`Remover o anexo "${a.nome}"?`)) return; try { await removerAnexoMaterial(a); await onAtualizar() } catch (e: any) { setErro(e?.message || 'Não foi possível remover') } }}>×</button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {(inicial.ocorrido || trocas.length > 0 || inicial.troca_de) && (
              <div className="border-t border-outline-variant pt-4 mb-4" data-testid="historico-troca">
                <div className="text-[11px] font-bold uppercase tracking-wide text-error mb-2">🔁 Troca</div>
                {inicial.ocorrido && <div className="text-sm text-on-surface bg-error/5 border border-error/20 rounded-lg px-3 py-2 mb-2"><b>{inicial.motivo_troca || 'Ocorrido'}:</b> {inicial.ocorrido}</div>}
                {inicial.troca_de && <div className="text-[12px] text-on-surface-variant">Reposição de “{lista.find(x => x.id === inicial.troca_de)?.item || 'material'}” — controle completo de compra e recebimento abaixo.</div>}
                {trocas.map(t => <div key={t.id} className="text-[12px] text-on-surface-variant">→ Reposição: {STATUS_MATERIAL[t.status].icone} {STATUS_MATERIAL[t.status].nome}{t.data_chegada ? ' · chegou ' + dataBR(t.data_chegada) : ''}</div>)}
              </div>
            )}

            {inicial.conferido && <div className="text-[12px] text-primary mb-3">☑ Conferido e OK{inicial.conferido_por ? ' por ' + nomeUsuario(inicial.conferido_por) : ''}{inicial.conferido_em ? ' em ' + new Date(inicial.conferido_em).toLocaleDateString('pt-BR') : ''}</div>}

            {inicial.status !== 'em_troca' && inicial.status !== 'cancelado' && !trocando && (
              <button className="text-error text-xs underline mb-3" onClick={() => setTrocando(true)} data-testid="btn-abrir-troca">⚠️ Material com problema? Registrar troca</button>
            )}
            {trocando && (
              <div className="border border-error/30 bg-error/5 rounded-lg p-3 mb-3" data-testid="form-troca">
                <label className={labelCls}>O que aconteceu?</label>
                <select className={inputCls + ' mb-2'} value={motivo} onChange={e => setMotivo(e.target.value)}>{MOTIVOS_TROCA.map(m => <option key={m}>{m}</option>)}</select>
                <textarea className={inputCls + ' min-h-[70px] mb-2'} placeholder="Descreva o ocorrido (ex.: veio 2 caixas quebradas, tom diferente do pedido...)" value={ocorrido} onChange={e => setOcorrido(e.target.value)} data-testid="troca-ocorrido" />
                <div className="flex gap-2 justify-end">
                  <button className={btnSecondaryCls} onClick={() => setTrocando(false)}>Cancelar</button>
                  <button className="bg-error text-on-error rounded-lg px-4 py-2.5 text-sm font-bold cursor-pointer" data-testid="troca-confirmar"
                    onClick={async () => { if (!ocorrido.trim()) return setErro('Descreva o ocorrido'); try { await onTroca(inicial, { motivo, ocorrido }) } catch (e: any) { setErro(e?.message || 'Não foi possível registrar a troca') } }}>Registrar troca</button>
                </div>
              </div>
            )}
          </>
        )}

        {erro && <div className="bg-error/10 border border-error/30 rounded-lg px-3 py-2 text-error text-xs mb-3" data-testid="mat-erro">{erro}</div>}
        <div className="flex gap-2 justify-between flex-wrap">
          <div>{inicial && <button className="bg-error/10 border border-error/30 text-error rounded-lg px-3.5 py-2.5 text-sm cursor-pointer" onClick={async () => { if (confirm(`Excluir "${inicial.item}"? Os anexos também serão apagados.`)) { try { await onExcluir(inicial) } catch (e: any) { setErro(e?.message || 'Não foi possível excluir') } } }} data-testid="btn-excluir-material">Excluir</button>}</div>
          <div className="flex gap-2"><button className={btnSecondaryCls} onClick={onFechar} disabled={salvando}>Cancelar</button><button className={btnPrimaryCls} onClick={salvar} disabled={salvando} data-testid="mat-salvar">{salvando ? 'Salvando...' : inicial ? 'Salvar' : 'Adicionar'}</button></div>
        </div>
      </div>
    </div>
  )
}

// ── "Chegou": data da chegada + conferência (OK ou problema → troca) ─────────────────────
function ModalChegou({ m, onFechar, onConfirmar }: { m: Material; onFechar: () => void; onConfirmar: (data: string, ok: boolean, troca?: { motivo: string; ocorrido: string }) => Promise<void> }) {
  const [data, setData] = useState(hojeLocal())
  const [ok, setOk] = useState(true)
  const [motivo, setMotivo] = useState(MOTIVOS_TROCA[0]); const [ocorrido, setOcorrido] = useState('')
  const [salvando, setSalvando] = useState(false); const [erro, setErro] = useState('')
  async function confirmar() {
    if (!ok && !ocorrido.trim()) return setErro('Descreva o ocorrido para registrar a troca')
    setSalvando(true); setErro('')
    try { await onConfirmar(data, ok, ok ? undefined : { motivo, ocorrido }) } catch (e: any) { setErro(e?.message || 'Não foi possível registrar'); setSalvando(false) }
  }
  return (
    <div className="fixed inset-0 bg-black/80 flex items-end sm:items-center justify-center z-[1000] sm:p-4" onClick={e => e.target === e.currentTarget && !salvando && onFechar()}>
      <div className="bg-surface-container border border-outline-variant rounded-t-2xl sm:rounded-2xl p-5 sm:p-7 w-full max-w-[460px]" data-testid="modal-chegou">
        <div className="text-base font-bold text-on-surface mb-1">📥 Chegou na obra</div>
        <div className="text-body-sm text-on-surface-variant mb-4">{m.item} — {String(m.quantidade).replace('.', ',')} {m.unidade}{m.fornecedor ? ' · ' + m.fornecedor : ''}</div>
        <label className={labelCls}>Data de chegada</label>
        <input type="date" className={inputCls + ' mb-3'} value={data} onChange={e => setData(e.target.value)} data-testid="chegou-data" />
        <div className="flex flex-col gap-2 mb-3">
          <button type="button" onClick={() => setOk(true)} className={`text-left px-3.5 py-3 rounded-xl border-2 cursor-pointer ${ok ? 'border-primary bg-primary/10' : 'border-outline-variant'}`} data-testid="chegou-ok"><div className="font-bold text-sm text-on-surface">✅ Chegou certo — conferido, OK</div><div className="text-[12px] text-on-surface-variant">Marca como recebido com o OK da conferência.</div></button>
          <button type="button" onClick={() => setOk(false)} className={`text-left px-3.5 py-3 rounded-xl border-2 cursor-pointer ${!ok ? 'border-error bg-error/10' : 'border-outline-variant'}`} data-testid="chegou-problema"><div className="font-bold text-sm text-on-surface">⚠️ Chegou com problema — pedir troca</div><div className="text-[12px] text-on-surface-variant">Registra o ocorrido e abre um novo controle só da troca.</div></button>
        </div>
        {!ok && (
          <div className="mb-3">
            <select className={inputCls + ' mb-2'} value={motivo} onChange={e => setMotivo(e.target.value)}>{MOTIVOS_TROCA.map(x => <option key={x}>{x}</option>)}</select>
            <textarea className={inputCls + ' min-h-[70px]'} placeholder="Descreva o ocorrido..." value={ocorrido} onChange={e => setOcorrido(e.target.value)} data-testid="chegou-ocorrido" />
          </div>
        )}
        {erro && <div className="bg-error/10 border border-error/30 rounded-lg px-3 py-2 text-error text-xs mb-3">{erro}</div>}
        <div className="flex gap-2 justify-end"><button className={btnSecondaryCls} onClick={onFechar} disabled={salvando}>Cancelar</button><button className={btnPrimaryCls} onClick={confirmar} disabled={salvando} data-testid="chegou-confirmar">{salvando ? 'Salvando...' : ok ? 'Confirmar recebimento' : 'Registrar troca'}</button></div>
      </div>
    </div>
  )
}

// ── Colar lista ──────────────────────────────────────────────────────────────────────────
function ModalColar({ onFechar, onAdicionar }: { onFechar: () => void; onAdicionar: (itens: DadosMaterial[]) => Promise<void> }) {
  const [texto, setTexto] = useState(''); const [salvando, setSalvando] = useState(false); const [erro, setErro] = useState('')
  const itens = useMemo(() => lerListaColada(texto), [texto])
  return (
    <div className="fixed inset-0 bg-black/80 flex items-end sm:items-center justify-center z-[1000] sm:p-4" onClick={e => e.target === e.currentTarget && !salvando && onFechar()}>
      <div className="bg-surface-container border border-outline-variant rounded-t-2xl sm:rounded-2xl p-5 sm:p-7 w-full max-w-[560px] max-h-[92vh] overflow-y-auto" data-testid="modal-colar">
        <div className="text-base font-bold text-on-surface mb-1">📋 Colar lista de materiais</div>
        <div className="text-body-sm text-on-surface-variant mb-3">Um material por linha. Pode ser só o nome, ou <code>nome; quantidade; unidade; loja</code> (ex.: <code>Cimento CP-II; 20; saco; Leroy</code>). Dá para colar direto de uma planilha.</div>
        <textarea className={inputCls + ' min-h-[170px] font-mono text-xs'} value={texto} onChange={e => setTexto(e.target.value)} placeholder={'Cimento CP-II; 20; saco; Leroy\nAreia média; 3; m³\nTinta acrílica branca - 2 galão'} data-testid="colar-texto" />
        <div className="text-[12px] text-on-surface-variant mt-2 mb-3">{itens.length} material(is) reconhecido(s){itens.slice(0, 3).map(i => ` · ${i.item} (${i.quantidade} ${i.unidade})`).join('')}{itens.length > 3 ? '...' : ''}</div>
        {erro && <div className="bg-error/10 border border-error/30 rounded-lg px-3 py-2 text-error text-xs mb-3">{erro}</div>}
        <div className="flex gap-2 justify-end"><button className={btnSecondaryCls} onClick={onFechar} disabled={salvando}>Cancelar</button>
          <button className={btnPrimaryCls} disabled={salvando || itens.length === 0} data-testid="colar-adicionar" onClick={async () => { setSalvando(true); try { await onAdicionar(itens) } catch (e: any) { setErro(e?.message || 'Não foi possível adicionar'); setSalvando(false) } }}>Adicionar {itens.length || ''}</button></div>
      </div>
    </div>
  )
}
