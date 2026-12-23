// Arquivos anexados ao orçamento (projetos que o cliente manda, referências, fotos): o que serviu de base para a proposta.
// Ficam ligados à proposta vigente, então acompanham todas as revisões.
import { otimizarImagemParaUpload } from './imagem'

const SUPABASE_URL = 'https://vupjtoeqltzlnplijnzr.supabase.co'
const BASE = SUPABASE_URL + '/rest/v1'
// Chave pública (anon): o acesso real é decidido pelo token do usuário, injetado em lib/authFetch.ts.
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ1cGp0b2VxbHR6bG5wbGlqbnpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2NTE4MzIsImV4cCI6MjA5NTIyNzgzMn0.gPSHIeM_dFQ_dmR1Ui1GSDLTVkFny2LDe2YtASapgPQ'
const AUTH = { apikey: ANON, Authorization: 'Bearer ' + ANON }
export const BUCKET_ORCAMENTO = 'orcamento-anexos'
export const LIMITE_ARQUIVO_MB = 50

export const TIPOS_ARQUIVO_ORC: Record<string, string> = { projeto: '📐 Projeto', documento: '📄 Documento', foto: '📷 Foto', outro: '📎 Outro' }
export interface AnexoOrcamento { id: string; orcamento_id: string; tipo: string; nome: string; caminho: string; tamanho?: number | null; mime?: string | null; enviado_por?: string | null; created_at: string }

const nomeSeguro = (nome: string) => nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80) || 'arquivo'
export const tipoPeloArquivo = (f: File) => /\.(dwg|dxf|skp|rvt|ifc|pln|3ds)$/i.test(f.name) || /projeto|planta|layout|executivo/i.test(f.name) ? 'projeto'
  : f.type.startsWith('image/') ? 'foto' : /\.(pdf|docx?|xlsx?|csv|txt|pptx?)$/i.test(f.name) ? 'documento' : 'outro'
export const tamanhoLegivel = (b?: number | null) => (!b ? '' : b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1024 / 1024).toFixed(1) + ' MB')
// O interceptor de lib/authFetch.ts troca este endereço por um link assinado de curta duração.
export const linkAnexoOrcamento = (caminho: string) => `${SUPABASE_URL}/storage/v1/object/public/${BUCKET_ORCAMENTO}/${caminho}`

async function erroDe(r: Response) { const d = await r.json().catch(() => null); return d?.message || d?.error || 'Erro ' + r.status }

// null = o SQL desta função ainda não foi rodado.
export async function listarAnexosOrcamento(orcamentoId: string): Promise<AnexoOrcamento[] | null> {
  const r = await fetch(`${BASE}/orcamento_anexos?orcamento_id=eq.${orcamentoId}&order=created_at.desc`, { headers: AUTH })
  if (r.status === 404) return null
  if (!r.ok) throw new Error(await erroDe(r))
  return r.json()
}

async function removerArquivo(caminho: string) {
  try { await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET_ORCAMENTO}/${caminho}`, { method: 'DELETE', headers: AUTH }) } catch { /* arquivo órfão não atrapalha */ }
}

export async function enviarAnexoOrcamento(orcamentoId: string, arquivo: File, tipo: string, usuarioId: string | null): Promise<AnexoOrcamento> {
  arquivo = await otimizarImagemParaUpload(arquivo) // foto leve; projeto e PDF ficam como estão
  if (arquivo.size > LIMITE_ARQUIVO_MB * 1024 * 1024) throw new Error(`"${arquivo.name}" passa de ${LIMITE_ARQUIVO_MB} MB. Compacte ou divida o arquivo.`)
  const caminho = `${orcamentoId}/${Date.now()}-${nomeSeguro(arquivo.name)}`
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET_ORCAMENTO}/${caminho}`, { method: 'POST', headers: { ...AUTH, 'Content-Type': arquivo.type || 'application/octet-stream' }, body: arquivo })
  if (!r.ok) throw new Error(`Não foi possível enviar "${arquivo.name}": ${await erroDe(r)}`)
  const m = await fetch(`${BASE}/orcamento_anexos`, { method: 'POST', headers: { ...AUTH, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify({ orcamento_id: orcamentoId, tipo, nome: arquivo.name, caminho, tamanho: arquivo.size, mime: arquivo.type || null, enviado_por: usuarioId }) })
  if (!m.ok) { await removerArquivo(caminho); throw new Error(`Não foi possível registrar "${arquivo.name}": ${await erroDe(m)}`) }
  return (await m.json())[0]
}

export async function removerAnexoOrcamento(a: Pick<AnexoOrcamento, 'id' | 'caminho'>) {
  const r = await fetch(`${BASE}/orcamento_anexos?id=eq.${a.id}`, { method: 'DELETE', headers: AUTH })
  if (!r.ok) throw new Error(await erroDe(r))
  await removerArquivo(a.caminho)
}

// Ao excluir o orçamento: apaga os arquivos do armazenamento (as linhas do banco caem junto com o orçamento).
export async function removerArquivosDoOrcamento(anexos: AnexoOrcamento[]) {
  for (const a of anexos) await removerArquivo(a.caminho)
}
