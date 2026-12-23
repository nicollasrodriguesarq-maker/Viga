'use client'
import { useEffect, useState } from 'react'
import { AVISO_SQL_ADICIONAIS, adicionaisAtivados, adicionaisDaObra, atualizarOrcamento, carregarSolicitacoesAprovadas, criarAdicional, valorDoOrcamento } from '../lib/adicionais'
import { obterMinhasPermissoes, temAcessoModulo, type Permissoes } from '../lib/permissoes'
import { atualizarPipelineDaProposta, NOME_STATUS_PROPOSTA } from '../lib/propostaPipeline'
import { codigoComRev } from '../lib/revisoes'
import { levarServicosParaObra, planejarServicos } from '../lib/adicionaisServicos'
import { CHAVE, prepararAlvo } from '../lib/abrirAlvo'

const inputCls = 'w-full bg-surface-container-low border border-outline-variant rounded-lg text-on-surface px-3 py-2.5 text-sm outline-none focus:border-primary transition-all placeholder:text-on-surface-variant/50'
const btnPrimaryCls = 'bg-primary text-on-primary rounded-lg px-4 py-2.5 text-sm font-bold hover:opacity-90 transition-all cursor-pointer disabled:opacity-50'
const btnSecondaryCls = 'bg-surface-container-low border border-outline-variant text-on-surface-variant rounded-lg px-3.5 py-2.5 text-sm hover:bg-surface-variant transition-all cursor-pointer disabled:opacity-50'
const btnSmCls = 'bg-primary/10 border border-primary/30 text-primary rounded-md px-2.5 py-1.5 text-xs font-semibold hover:bg-primary/20 transition-all cursor-pointer disabled:opacity-50'
const cardCls = 'bg-surface-container border border-outline-variant rounded-xl'

const STATUS = ['rascunho', 'enviado', 'aprovado', 'reprovado', 'expirado']
const COR_STATUS: Record<string, string> = {
  rascunho: 'bg-surface-variant text-on-surface-variant border-outline-variant',
  enviado: 'bg-secondary/10 text-secondary border-secondary/30',
  aprovado: 'bg-primary/10 text-primary border-primary/30',
  reprovado: 'bg-error/10 text-error border-error/30',
  expirado: 'bg-tertiary/10 text-tertiary border-tertiary/30',
}
const moeda = (v: number) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBR = (iso: string) => iso.split('-').reverse().join('/')
const SUPABASE_URL = 'https://vupjtoeqltzlnplijnzr.supabase.co'
// Chave pública (anon): o acesso real é decidido pelo token do usuário, injetado em lib/authFetch.ts.
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ1cGp0b2VxbHR6bG5wbGlqbnpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2NTE4MzIsImV4cCI6MjA5NTIyNzgzMn0.gPSHIeM_dFQ_dmR1Ui1GSDLTVkFny2LDe2YtASapgPQ'
async function consultar(caminho: string): Promise<any[] | null> {
  try { const r = await fetch(`${SUPABASE_URL}/rest/v1/${caminho}`, { headers: { apikey: ANON, Authorization: 'Bearer ' + ANON } }); const d = await r.json(); return Array.isArray(d) ? d : null } catch { return null }
}

// Aba "Adicionais" da obra (computador e celular). `orcamentos` é a lista completa que a página já carregou;
// `onRecarregar` busca de novo para os totais da obra acompanharem na hora.
export default function AdicionaisObra({ obra, orcamentos, onRecarregar }: { obra: any; orcamentos: any[]; onRecarregar: () => Promise<void> }) {
  const [ativado, setAtivado] = useState<boolean | null>(null)
  const [perm, setPerm] = useState<Permissoes | null>(null)
  const [liberados, setLiberados] = useState<string[]>([])
  const [titulo, setTitulo] = useState('')
  const [vincularId, setVincularId] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState('')
  // itens dos adicionais e serviços da obra, para saber o que já foi levado (null = ainda não carregou)
  const [dados, setDados] = useState<{ itens: any[]; servicos: any[] } | null>(null)
  const idsAdicionais = adicionaisDaObra(orcamentos, obra.id).map(o => o.id).join(',')
  async function carregarServicos() {
    const [servicos, itens] = await Promise.all([
      consultar(`obra_servicos?obra_id=eq.${obra.id}`),
      idsAdicionais ? consultar(`orcamento_itens?orcamento_id=in.(${idsAdicionais})&order=created_at`) : Promise.resolve([] as any[]),
    ])
    setDados(servicos && itens ? { servicos, itens } : null)
  }
  useEffect(() => { carregarServicos() /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [obra.id, idsAdicionais, orcamentos])

  useEffect(() => {
    adicionaisAtivados().then(setAtivado)
    obterMinhasPermissoes().then(async p => { setPerm(p); if (p) setLiberados(await carregarSolicitacoesAprovadas(p.id)) })
    onRecarregar() // status e valores podem ter mudado na tela de Orçamento
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obra.id])

  const podeCriar = temAcessoModulo(perm, 'orcamento')
  const podeObra = temAcessoModulo(perm, 'obras')
  const planoDe = (o: any) => (dados ? planejarServicos(o, dados.itens, dados.servicos) : null)
  const avisoServicos = (o: any) => { const n = planoDe(o)?.naObra.length; return n ? `\nOs ${n} serviço(s) já levados para a obra continuam lá (remova em Serviços se não forem executados).` : '' }
  // mesma regra da tela de Orçamento: quem criou, o admin ou quem teve a edição liberada
  const podeEditar = (o: any) => podeCriar && (!perm || perm.role === 'admin' || o.criado_por == null || o.criado_por === perm.id || liberados.includes(o.id))

  const lista = adicionaisDaObra(orcamentos, obra.id)
  const original = parseFloat(obra.valor_contrato || 0) || 0
  const somar = (status: string[]) => lista.filter(o => status.includes(o.status)).reduce((a, o) => a + valorDoOrcamento(o), 0)
  const aprovados = somar(['aprovado'])
  const aguardando = somar(['rascunho', 'enviado'])
  const mesmoCliente = (o: any) => (obra.cliente_id && o.cliente_id === obra.cliente_id) || String(o.cliente_nome || '').trim().toLowerCase() === String(obra.cliente || '').trim().toLowerCase()
  const disponiveis = orcamentos.filter(o => !o.revisao_de && !o.obra_id && !o.adicional_obra_id && podeEditar(o))
    .sort((a, b) => Number(mesmoCliente(b)) - Number(mesmoCliente(a)))

  function abrir(id: string) {
    prepararAlvo(CHAVE.orcamento, id)
    window.location.href = '/orcamento'
  }
  async function executar(fn: () => Promise<void>) {
    if (ocupado) return
    setOcupado(true); setAviso('')
    try { await fn() } catch (e: any) { alert('Não foi possível concluir: ' + (e?.message || 'tente novamente')) }
    await onRecarregar()
    await carregarServicos()
    setOcupado(false)
  }
  const novo = () => {
    if (!titulo.trim()) return alert('Dê um título ao adicional (ex.: "Troca do piso da varanda")')
    executar(async () => { const orc = await criarAdicional(obra, titulo, perm?.id || null); setTitulo(''); abrir(orc.id) })
  }
  const vincular = () => {
    const o = disponiveis.find(x => x.id === vincularId)
    if (!o) return
    executar(async () => {
      await atualizarOrcamento(o.id, { adicional_obra_id: obra.id, titulo_adicional: o.titulo_adicional || titulo.trim() || null })
      setVincularId(''); setTitulo('')
      setAviso(`${codigoComRev(o)} vinculado como adicional desta obra.`)
    })
  }
  const desvincular = (o: any) => {
    if (!confirm(`Desvincular "${o.titulo_adicional || codigoComRev(o)}" desta obra?${o.status === 'aprovado' ? ' O valor deixa de somar no total.' : ''} O orçamento continua salvo na tela de Orçamentos.${avisoServicos(o)}`)) return
    executar(async () => { await atualizarOrcamento(o.id, { adicional_obra_id: null }) })
  }
  const mudarStatus = (o: any, status: string) => {
    const valor = valorDoOrcamento(o)
    if (status === 'aprovado' && !confirm(`Marcar como APROVADO pelo cliente?\n${moeda(valor)} passa a somar no valor total da obra.`)) return
    if (o.status === 'aprovado' && !confirm(`Este adicional está aprovado. Mudar para "${NOME_STATUS_PROPOSTA[status]}" tira ${moeda(valor)} do valor total da obra.${avisoServicos(o)} Continuar?`)) return
    executar(async () => {
      await atualizarOrcamento(o.id, { status })
      const msg = await atualizarPipelineDaProposta(o.id, status)
      if (msg) setAviso(msg)
    })
  }

  const levar = (o: any) => {
    const plano = planoDe(o)
    if (!plano) return
    const jaNaObra = plano.naObra.length > 0
    const pergunta = jaNaObra
      ? `Atualizar os serviços deste adicional na obra?\n${plano.novos.length} novo(s) e ${plano.atualizar.length} com valor ou quantidade diferente. Nada é apagado.`
      : `Levar ${plano.novos.length} serviço(s), no total de ${moeda(plano.total)}, para a obra?\nEles passam a aparecer em Serviços, Medições e no Cronograma.`
    if (!confirm(pergunta)) return
    executar(async () => {
      const r = await levarServicosParaObra(obra.id, o.id)
      const partes = [[r.criados && `${r.criados} serviço(s) levado(s) para a obra`, r.atualizados && `${r.atualizados} atualizado(s)`].filter(Boolean).join(' e ') + '.']
      if (r.falhaCronograma) partes.push(`Atenção: os serviços entraram, mas o cronograma não foi atualizado (${r.falhaCronograma}).`)
      else if (r.etapas) partes.push(`${r.etapas} etapa(s) no cronograma, até ${dataBR(r.fimEtapas as string)}.` + (r.previsaoObra && (r.fimEtapas as string) > r.previsaoObra ? ` Passa da previsão de término da obra (${dataBR(r.previsaoObra)}): ajuste em Editar se for o caso.` : ''))
      else if (r.modo === 'zero') partes.push('O cronograma desta obra é manual: inclua as etapas quando quiser.')
      else if (!r.modo) partes.push('Quando você montar o cronograma da obra, eles entram junto.')
      if (r.sobrando.length) partes.push(`Não estão mais no adicional, mas continuam na obra: ${r.sobrando.join('; ')}.`)
      setAviso(partes.join(' '))
    })
  }

  if (ativado === null) return <div className={cardCls + ' p-6 text-center text-on-surface-variant text-sm'}>Carregando adicionais...</div>
  if (!ativado) return <div className={cardCls + ' p-6 text-center text-on-surface-variant text-sm'} data-testid="adicionais-sem-sql">➕ {AVISO_SQL_ADICIONAIS}</div>

  return (
    <div className="flex flex-col gap-3" data-testid="adicionais-obra">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {([
          ['Contrato original', moeda(original), 'text-on-surface', 'total-original'],
          ['Adicionais aprovados', '+ ' + moeda(aprovados), 'text-primary', 'total-aprovados'],
          ['Valor total da obra', moeda(original + aprovados), 'text-primary-container', 'total-obra'],
          ['Aguardando aprovação', moeda(aguardando), 'text-tertiary', 'total-aguardando'],
        ] as [string, string, string, string][]).map(([l, v, c, id]) => (
          <div key={l} className={cardCls + ' p-3'}>
            <div className="text-[10px] text-on-surface-variant uppercase tracking-widest mb-1.5">{l}</div>
            <div className={`text-base font-bold ${c}`} data-testid={id}>{v}</div>
          </div>
        ))}
      </div>

      {aviso && <div className="bg-primary/10 border border-primary/30 text-primary rounded-lg px-3.5 py-2.5 text-[13px]" role="status">{aviso}</div>}

      {podeCriar ? (
        <div className={cardCls + ' p-4'}>
          <div className="text-sm font-bold text-on-surface mb-2">➕ Novo orçamento adicional</div>
          <div className="flex gap-2 flex-wrap">
            <input className={inputCls + ' flex-1 min-w-[220px]'} placeholder='Título (ex.: "Troca do piso da varanda")' value={titulo} onChange={e => setTitulo(e.target.value)} onKeyDown={e => e.key === 'Enter' && novo()} data-testid="adicional-titulo" />
            <button className={btnPrimaryCls} onClick={novo} disabled={ocupado} data-testid="adicional-criar">Criar e montar itens</button>
          </div>
          {disponiveis.length > 0 && (
            <div className="flex gap-2 flex-wrap mt-2.5">
              <select className={inputCls + ' flex-1 min-w-[220px]'} value={vincularId} onChange={e => setVincularId(e.target.value)} data-testid="adicional-existente">
                <option value="">…ou vincular um orçamento que já existe</option>
                {disponiveis.map(o => <option key={o.id} value={o.id}>{codigoComRev(o)} — {o.cliente_nome} — {moeda(valorDoOrcamento(o))}{mesmoCliente(o) ? ' (mesmo cliente)' : ''}</option>)}
              </select>
              <button className={btnSecondaryCls} onClick={vincular} disabled={ocupado || !vincularId} data-testid="adicional-vincular">Vincular</button>
            </div>
          )}
        </div>
      ) : (
        <div className="text-[12px] text-on-surface-variant">Seu usuário não tem o módulo Orçamento: você vê os adicionais, mas não cria nem muda o status.</div>
      )}

      {lista.length === 0 ? (
        <div className={cardCls + ' p-6 text-center text-on-surface-variant text-sm'}>Nenhum orçamento adicional nesta obra.</div>
      ) : lista.map((o, i) => {
        const plano = planoDe(o)
        const aprovado = o.status === 'aprovado'
        return (
        <div key={o.id} className={cardCls + ' p-4'} data-testid="adicional-item">
          <div className="flex justify-between items-start gap-3 flex-wrap">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] text-on-surface-variant uppercase tracking-wide">Adicional {i + 1} · {codigoComRev(o)} · {new Date(o.created_at).toLocaleDateString('pt-BR')}</div>
              <div className="text-sm font-bold text-on-surface mt-0.5 break-words">{o.titulo_adicional || 'Adicional sem título'}</div>
            </div>
            <div className={`text-base font-bold ${o.status === 'aprovado' ? 'text-primary-container' : o.status === 'reprovado' || o.status === 'expirado' ? 'text-on-surface-variant line-through' : 'text-on-surface'}`}>{moeda(valorDoOrcamento(o))}</div>
          </div>
          <div className="flex gap-2 flex-wrap items-center mt-3">
            {podeEditar(o) ? (
              <select className={`text-xs font-semibold rounded-lg border px-2.5 py-1.5 outline-none cursor-pointer ${COR_STATUS[o.status] || COR_STATUS.rascunho}`} value={o.status} disabled={ocupado} onChange={e => mudarStatus(o, e.target.value)} data-testid="adicional-status">
                {STATUS.map(s => <option key={s} value={s}>{NOME_STATUS_PROPOSTA[s]}</option>)}
              </select>
            ) : (
              <span className={`text-xs font-semibold rounded-lg border px-2.5 py-1.5 ${COR_STATUS[o.status] || COR_STATUS.rascunho}`}>{NOME_STATUS_PROPOSTA[o.status] || o.status}</span>
            )}
            {temAcessoModulo(perm, 'orcamento') && <button className={btnSmCls} onClick={() => abrir(o.id)} data-testid="adicional-abrir">📝 Abrir orçamento</button>}
            {podeEditar(o) && <button className="text-[12px] text-on-surface-variant hover:text-error underline underline-offset-2 ml-auto cursor-pointer" onClick={() => desvincular(o)} disabled={ocupado}>Desvincular</button>}
          </div>
          {plano && aprovado && (
            <div className="mt-3 pt-3 border-t border-outline-variant flex gap-2 flex-wrap items-center text-[12px]">
              {plano.estado === 'sem_itens' && <span className="text-on-surface-variant">Monte os itens do orçamento para poder levar os serviços à obra.</span>}
              {plano.estado === 'fora' && podeObra && <button className={btnPrimaryCls} onClick={() => levar(o)} disabled={ocupado} data-testid="adicional-levar">🔧 Levar serviços para a obra</button>}
              {plano.estado === 'fora' && <span className="text-on-surface-variant">Ainda não estão em Serviços, Medições nem no Cronograma.</span>}
              {plano.estado === 'atualizar' && podeObra && <button className={btnPrimaryCls} onClick={() => levar(o)} disabled={ocupado} data-testid="adicional-atualizar">🔄 Atualizar serviços na obra</button>}
              {plano.estado === 'atualizar' && <span className="text-tertiary">O orçamento mudou depois que os serviços foram levados.</span>}
              {plano.estado === 'ok' && <span className="text-primary font-semibold" data-testid="adicional-na-obra">✓ {plano.naObra.length} serviço(s) na obra</span>}
              {plano.sobrando.length > 0 && plano.estado !== 'fora' && <span className="text-tertiary basis-full">Na obra, mas fora do adicional: {plano.sobrando.map(s => s.nome).join('; ')}. Remova em Serviços se não for executar.</span>}
            </div>
          )}
          {plano && !aprovado && plano.naObra.length > 0 && (
            <div className="mt-3 pt-3 border-t border-outline-variant text-[12px] text-tertiary">⚠️ {plano.naObra.length} serviço(s) deste adicional continuam em Serviços, mas ele não está aprovado.</div>
          )}
        </div>
        )
      })}
    </div>
  )
}
