'use client'
import { useCallback, useEffect, useState } from 'react'
import { LIMITE_ARQUIVO_MB, TIPOS_ARQUIVO_ORC, enviarAnexoOrcamento, linkAnexoOrcamento, listarAnexosOrcamento, removerAnexoOrcamento, tamanhoLegivel, tipoPeloArquivo, type AnexoOrcamento } from '../lib/anexosOrcamento'

const SUPABASE_URL = 'https://vupjtoeqltzlnplijnzr.supabase.co'
// Chave pública (anon): o acesso real é decidido pelo token do usuário, injetado em lib/authFetch.ts.
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ1cGp0b2VxbHR6bG5wbGlqbnpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2NTE4MzIsImV4cCI6MjA5NTIyNzgzMn0.gPSHIeM_dFQ_dmR1Ui1GSDLTVkFny2LDe2YtASapgPQ'
const selectCls = 'bg-surface-container-low border border-outline-variant rounded-lg text-on-surface px-3 py-2.5 text-sm outline-none focus:border-primary'
const cardCls = 'bg-surface-container border border-outline-variant rounded-xl'

// Arquivos base da proposta (computador e celular). `levantamentoId`: mostra junto, só para consulta, o que já está no levantamento.
export default function AnexosOrcamento({ orcamentoId, levantamentoId, meuId, podeEditar, onContar }: { orcamentoId: string; levantamentoId?: string | null; meuId: string; podeEditar: boolean; onContar?: (n: number) => void }) {
  const [anexos, setAnexos] = useState<AnexoOrcamento[] | null>(null)
  const [semSql, setSemSql] = useState(false)
  const [doLevantamento, setDoLevantamento] = useState<any[]>([])
  const [tipo, setTipo] = useState('auto')
  const [enviando, setEnviando] = useState('')
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    try {
      const l = await listarAnexosOrcamento(orcamentoId)
      setSemSql(l === null); setAnexos(l || []); onContar?.(l?.length || 0)
    } catch (e: any) { setErro(e?.message || 'Falha ao carregar os arquivos'); setAnexos([]) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orcamentoId])
  useEffect(() => { setAnexos(null); setErro(''); carregar() }, [carregar])

  useEffect(() => {
    setDoLevantamento([])
    if (!levantamentoId) return
    fetch(`${SUPABASE_URL}/rest/v1/levantamento_arquivos?levantamento_id=eq.${levantamentoId}&select=id,nome,url&order=created_at.desc`, { headers: { apikey: ANON, Authorization: 'Bearer ' + ANON } })
      .then(r => r.json()).then(d => Array.isArray(d) && setDoLevantamento(d)).catch(() => {})
  }, [levantamentoId])

  async function enviar(lista: FileList | null) {
    const arquivos = Array.from(lista || [])
    if (!arquivos.length || enviando) return
    setErro('')
    const falhas: string[] = []
    for (const [i, f] of arquivos.entries()) {
      setEnviando(`Enviando ${i + 1} de ${arquivos.length}: ${f.name}`)
      try { await enviarAnexoOrcamento(orcamentoId, f, tipo === 'auto' ? tipoPeloArquivo(f) : tipo, meuId || null) }
      catch (e: any) { falhas.push(e?.message || f.name) }
    }
    setEnviando('')
    if (falhas.length) setErro(falhas.join(' · '))
    await carregar()
  }
  async function remover(a: AnexoOrcamento) {
    if (!confirm(`Remover o arquivo "${a.nome}"? Ele é apagado de vez.`)) return
    try { await removerAnexoOrcamento(a) } catch (e: any) { setErro(e?.message || 'Não foi possível remover') }
    await carregar()
  }

  if (anexos === null) return <div className={cardCls + ' p-6 text-center text-on-surface-variant text-sm'}>Carregando arquivos...</div>

  return (
    <div className="flex flex-col gap-3" data-testid="anexos-orcamento">
      {semSql ? (
        <div className={cardCls + ' p-6 text-center text-on-surface-variant text-sm'} data-testid="anexos-sem-sql">📎 Para anexar arquivos, rode o arquivo sql/2026-12-22_adicionais_e_anexos_orcamento.sql no Supabase (SQL Editor).</div>
      ) : (
        <div className={cardCls + ' p-4'}>
          <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
            <div className="text-sm font-bold text-on-surface">📎 Arquivos do orçamento</div>
            <div className="text-[11px] text-on-surface-variant">{anexos.length} arquivo(s) · até {LIMITE_ARQUIVO_MB} MB cada</div>
          </div>
          <div className="text-[12px] text-on-surface-variant mb-3">Projetos, plantas, memoriais e fotos usados como base desta proposta. Uso interno: não aparecem no PDF nem no portal do cliente.</div>
          {podeEditar && (
            <div className="flex gap-2 flex-wrap items-center mb-3">
              <select className={selectCls} value={tipo} onChange={e => setTipo(e.target.value)} aria-label="Tipo dos arquivos">
                <option value="auto">Tipo: identificar sozinho</option>
                {Object.entries(TIPOS_ARQUIVO_ORC).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
              </select>
              <label className={`bg-primary text-on-primary rounded-lg px-4 py-2.5 text-sm font-bold cursor-pointer ${enviando ? 'opacity-50 pointer-events-none' : 'hover:opacity-90'}`}>
                ⬆️ Anexar arquivos
                <input type="file" multiple className="hidden" data-testid="anexo-orc-input" onChange={e => { enviar(e.target.files); e.target.value = '' }} />
              </label>
            </div>
          )}
          {enviando && <div className="text-[12px] text-primary mb-2">{enviando}</div>}
          {erro && <div className="bg-error/10 border border-error/30 text-error rounded-lg px-3 py-2 text-[12px] mb-2" role="alert">{erro}</div>}
          {anexos.length === 0 ? (
            <div className="text-center text-on-surface-variant text-sm py-5">Nenhum arquivo anexado.</div>
          ) : (
            <div className="flex flex-col divide-y divide-outline-variant">
              {anexos.map(a => (
                <div key={a.id} className="flex items-center gap-3 py-2.5" data-testid="anexo-orc">
                  <div className="min-w-0 flex-1">
                    <a href={linkAnexoOrcamento(a.caminho)} target="_blank" rel="noreferrer" className="text-sm font-semibold text-primary hover:underline break-all">{a.nome}</a>
                    <div className="text-[11px] text-on-surface-variant">{TIPOS_ARQUIVO_ORC[a.tipo] || a.tipo} · {tamanhoLegivel(a.tamanho)} · {new Date(a.created_at).toLocaleDateString('pt-BR')}</div>
                  </div>
                  {podeEditar && <button className="text-error text-lg leading-none px-2 cursor-pointer" onClick={() => remover(a)} aria-label={'Remover ' + a.nome}>×</button>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {doLevantamento.length > 0 && (
        <div className={cardCls + ' p-4'}>
          <div className="text-sm font-bold text-on-surface mb-2">📐 Arquivos do levantamento vinculado</div>
          <div className="flex flex-col gap-1.5">
            {doLevantamento.map(a => <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="text-sm text-primary hover:underline break-all">{a.nome}</a>)}
          </div>
        </div>
      )}
    </div>
  )
}
