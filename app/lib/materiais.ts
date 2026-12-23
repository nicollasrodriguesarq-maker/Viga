// Lista e controle de materiais da obra.
//
// Cada material tem um ciclo: A comprar → Em cotação → Comprado → Recebido (com data de chegada e o "OK" da
// conferência). NF e proposta de compra ficam anexadas ao material para conferir na obra. Se chegar errado/com
// defeito, "Registrar troca" guarda o ocorrido no material original e abre uma NOVA linha de troca, com o ciclo
// completo de compra e recebimento só daquele material.
//
// Obra de gerenciamento: a mesma lista aparece no portal do cliente. Obra global e house flipping: controle interno.
import { otimizarImagemParaUpload, escreverRelatorio } from './imagem'
import { gerarXlsx, TIPO_XLSX, type AbaXlsx, type CelulaXlsx } from './xlsxMinimo'

const SUPABASE_URL = 'https://vupjtoeqltzlnplijnzr.supabase.co'
const BASE = SUPABASE_URL + '/rest/v1'
// Chave pública (anon): o acesso real é decidido pelo token do usuário, injetado em lib/authFetch.ts.
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ1cGp0b2VxbHR6bG5wbGlqbnpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk2NTE4MzIsImV4cCI6MjA5NTIyNzgzMn0.gPSHIeM_dFQ_dmR1Ui1GSDLTVkFny2LDe2YtASapgPQ'
const H = { 'Content-Type': 'application/json', apikey: ANON, Authorization: 'Bearer ' + ANON }
export const BUCKET_MATERIAIS = 'obra-materiais'

export type StatusMaterial = 'a_comprar' | 'em_cotacao' | 'comprado' | 'recebido' | 'em_troca' | 'cancelado'
export const STATUS_MATERIAL: Record<StatusMaterial, { nome: string; icone: string; cor: string }> = {
  a_comprar: { nome: 'A comprar', icone: '🛒', cor: 'bg-surface-variant text-on-surface-variant border-outline-variant' },
  em_cotacao: { nome: 'Em cotação', icone: '💬', cor: 'bg-secondary/10 text-secondary border-secondary/30' },
  comprado: { nome: 'Comprado', icone: '📦', cor: 'bg-tertiary/10 text-tertiary border-tertiary/30' },
  recebido: { nome: 'Recebido', icone: '✅', cor: 'bg-primary/10 text-primary border-primary/30' },
  em_troca: { nome: 'Em troca', icone: '🔁', cor: 'bg-error/10 text-error border-error/30' },
  cancelado: { nome: 'Cancelado', icone: '🚫', cor: 'bg-surface-variant text-on-surface-variant border-outline-variant line-through' },
}
export const STATUS_LISTA: StatusMaterial[] = ['a_comprar', 'em_cotacao', 'comprado', 'recebido', 'em_troca', 'cancelado']
export const MOTIVOS_TROCA = ['Material errado', 'Quantidade diferente do pedido', 'Veio com defeito ou avaria', 'Cor, medida ou modelo diferente', 'Fora da especificação', 'Outro']
export const TIPOS_ANEXO: Record<string, string> = { nf: '🧾 Nota fiscal', proposta: '📄 Proposta de compra', foto: '📷 Foto', outro: '📎 Outro' }
export const UNIDADES_MATERIAL = ['un', 'm²', 'm', 'ml', 'm³', 'kg', 'saco', 'caixa', 'barra', 'rolo', 'lata', 'galão', 'pç', 'jogo', 'vb']

export interface Material {
  id: string; obra_id: string; item: string; descricao: string | null; categoria: string | null; ambiente: string | null
  quantidade: number; unidade: string; valor_unitario: number | null; fornecedor: string | null; status: StatusMaterial
  data_compra: string | null; data_prevista: string | null; data_chegada: string | null
  conferido: boolean; conferido_por: string | null; conferido_em: string | null
  observacao: string | null; troca_de: string | null; ocorrido: string | null; motivo_troca: string | null; origem: string
  criado_por: string | null; created_at: string
}
export interface AnexoMaterial { id: string; material_id: string; tipo: string; nome: string; caminho: string; tamanho: number | null; mime: string | null; enviado_por: string | null; created_at: string }

async function erroDe(r: Response) { try { const d = await r.json(); return d?.message || ('erro ' + r.status) } catch { return 'erro ' + r.status } }
async function ler(tabela: string, q = ''): Promise<any[]> {
  const r = await fetch(`${BASE}/${tabela}${q}`, { headers: H })
  const d = await r.json()
  if (!Array.isArray(d)) throw new Error(d?.message || 'Falha ao carregar ' + tabela)
  return d
}
async function enviar(metodo: 'POST' | 'PATCH' | 'DELETE', caminho: string, corpo?: object): Promise<any> {
  const r = await fetch(`${BASE}/${caminho}`, { method: metodo, headers: metodo === 'DELETE' ? H : { ...H, Prefer: 'return=representation' }, body: corpo ? JSON.stringify(corpo) : undefined })
  if (!r.ok) throw new Error(await erroDe(r))
  if (metodo === 'DELETE') return null
  const d = await r.json().catch(() => null)
  return Array.isArray(d) ? d[0] : d
}

export function hojeLocal(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const num = (v: any) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0 }
export const dataBR = (iso?: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—')
export const moeda = (v: number) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

// ── Cálculos ─────────────────────────────────────────────────────────────────────
export const valorTotal = (m: Pick<Material, 'quantidade' | 'valor_unitario'>) => num(m.quantidade) * num(m.valor_unitario)

// Atrasado: já foi pedido (cotação/comprado), tinha chegada prevista e o dia passou sem chegar.
export function materialAtrasado(m: Pick<Material, 'status' | 'data_prevista' | 'data_chegada'>, hoje = hojeLocal()): boolean {
  return (m.status === 'comprado' || m.status === 'em_cotacao') && !!m.data_prevista && m.data_prevista < hoje && !m.data_chegada
}

// Linha original de uma troca: mostra "Trocado" quando a reposição já chegou e foi conferida.
export function trocaConcluida(m: Material, todos: Material[]): boolean {
  return m.status === 'em_troca' && todos.some(t => t.troca_de === m.id && t.status === 'recebido' && t.conferido)
}

export interface TotaisMateriais { itens: number; porStatus: Record<StatusMaterial, number>; previsto: number; comprado: number; recebido: number; semPreco: number; atrasados: number }
// O que foi devolvido para troca e o cancelado não entram nos valores (a reposição entra no lugar).
export function totaisMateriais(lista: Material[], hoje = hojeLocal()): TotaisMateriais {
  const t: TotaisMateriais = { itens: 0, porStatus: { a_comprar: 0, em_cotacao: 0, comprado: 0, recebido: 0, em_troca: 0, cancelado: 0 }, previsto: 0, comprado: 0, recebido: 0, semPreco: 0, atrasados: 0 }
  for (const m of lista) {
    t.itens++; t.porStatus[m.status]++
    if (materialAtrasado(m, hoje)) t.atrasados++
    if (m.status === 'em_troca' || m.status === 'cancelado') continue
    const v = valorTotal(m)
    if (m.valor_unitario === null || m.valor_unitario === undefined) t.semPreco++
    t.previsto += v
    if (m.status === 'comprado' || m.status === 'recebido') t.comprado += v
    if (m.status === 'recebido') t.recebido += v
  }
  return t
}

// ── Leitura e gravação ───────────────────────────────────────────────────────────
export async function carregarMateriais(obraId: string): Promise<{ materiais: Material[]; anexos: AnexoMaterial[] }> {
  const materiais = await ler('obra_materiais', `?obra_id=eq.${obraId}&order=created_at.asc&limit=2000`)
  const ids = materiais.map(m => m.id)
  const anexos = ids.length ? await ler('obra_material_anexos', `?material_id=in.(${ids.join(',')})&order=created_at.asc&limit=5000`) : []
  return { materiais, anexos }
}

export interface DadosMaterial { item: string; descricao?: string; categoria?: string; ambiente?: string; quantidade: number; unidade: string; valor_unitario: number | null; fornecedor?: string; status?: StatusMaterial; data_compra?: string | null; data_prevista?: string | null; data_chegada?: string | null; observacao?: string }
const limpar = (d: DadosMaterial) => ({
  item: d.item.trim(), descricao: d.descricao?.trim() || null, categoria: d.categoria?.trim() || null, ambiente: d.ambiente?.trim() || null,
  quantidade: d.quantidade > 0 ? d.quantidade : 1, unidade: d.unidade || 'un', valor_unitario: d.valor_unitario, fornecedor: d.fornecedor?.trim() || null,
  data_compra: d.data_compra || null, data_prevista: d.data_prevista || null, data_chegada: d.data_chegada || null, observacao: d.observacao?.trim() || null,
})

export async function criarMaterial(obraId: string, d: DadosMaterial, usuarioId: string | null): Promise<Material> {
  return enviar('POST', 'obra_materiais', { obra_id: obraId, ...limpar(d), status: d.status || 'a_comprar', criado_por: usuarioId })
}
export async function criarVariosMateriais(obraId: string, lista: DadosMaterial[], usuarioId: string | null, origem = 'manual'): Promise<number> {
  if (lista.length === 0) return 0
  const r = await fetch(`${BASE}/obra_materiais`, { method: 'POST', headers: H, body: JSON.stringify(lista.map(d => ({ obra_id: obraId, ...limpar(d), status: d.status || 'a_comprar', origem, criado_por: usuarioId }))) })
  if (!r.ok) throw new Error(await erroDe(r))
  return lista.length
}
export async function atualizarMaterial(id: string, d: Partial<DadosMaterial> & Record<string, any>): Promise<Material> {
  const corpo: Record<string, any> = { updated_at: new Date().toISOString() }
  for (const [k, v] of Object.entries(d)) corpo[k] = typeof v === 'string' && k !== 'status' && k !== 'unidade' ? (v.trim() || null) : v
  if (corpo.item === null) delete corpo.item
  return enviar('PATCH', `obra_materiais?id=eq.${id}`, corpo)
}

// Mudança rápida de status: ao marcar "comprado" registra a data da compra; ao marcar "recebido" registra a chegada.
export async function definirStatusMaterial(m: Material, status: StatusMaterial): Promise<Material> {
  const dados: Record<string, any> = { status }
  if (status === 'comprado' && !m.data_compra) dados.data_compra = hojeLocal()
  if (status === 'recebido' && !m.data_chegada) dados.data_chegada = hojeLocal()
  if (status !== 'recebido' && status !== 'em_troca') { dados.conferido = false; dados.conferido_por = null; dados.conferido_em = null }
  return atualizarMaterial(m.id, dados)
}

// Chegou na obra: grava a data de chegada e, se estiver tudo certo, o OK da conferência.
export async function registrarRecebimento(m: Material, p: { dataChegada: string; ok: boolean; usuarioId: string | null }): Promise<Material> {
  return atualizarMaterial(m.id, {
    status: 'recebido', data_chegada: p.dataChegada || hojeLocal(),
    conferido: p.ok, conferido_por: p.ok ? p.usuarioId : null, conferido_em: p.ok ? new Date().toISOString() : null,
  })
}

// Troca: o material original guarda o ocorrido e fica "Em troca"; nasce uma nova linha (a troca) para controlar de novo
// a compra e o recebimento só daquele material.
export async function registrarTroca(m: Material, p: { motivo: string; ocorrido: string; usuarioId: string | null }): Promise<Material> {
  await atualizarMaterial(m.id, { status: 'em_troca', motivo_troca: p.motivo, ocorrido: p.ocorrido, conferido: false, conferido_por: null, conferido_em: null })
  return enviar('POST', 'obra_materiais', {
    obra_id: m.obra_id, item: m.item, descricao: m.descricao, categoria: m.categoria, ambiente: m.ambiente, quantidade: m.quantidade, unidade: m.unidade,
    valor_unitario: m.valor_unitario, fornecedor: m.fornecedor, status: 'a_comprar', troca_de: m.id, ocorrido: p.ocorrido.trim() || null,
    motivo_troca: p.motivo, observacao: `Troca de ${m.item}${m.data_chegada ? ' recebido em ' + dataBR(m.data_chegada) : ''}.`, origem: m.origem, criado_por: p.usuarioId,
  })
}

export async function excluirMaterial(m: Material, anexos: AnexoMaterial[]) {
  const caminhos = anexos.filter(a => a.material_id === m.id).map(a => a.caminho)
  await enviar('DELETE', `obra_materiais?id=eq.${m.id}`)
  for (const c of caminhos) await removerArquivo(c)
}

// ── Anexos (NF, proposta de compra, fotos) ───────────────────────────────────────
export const LIMITE_ANEXO_MB = 25
const nomeSeguro = (nome: string) => nome.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80) || 'arquivo'

export async function enviarAnexoMaterial(materialId: string, arquivo: File, tipo: string, usuarioId: string | null): Promise<AnexoMaterial> {
  arquivo = await otimizarImagemParaUpload(arquivo) // foto de NF leve; PDF fica como está
  if (arquivo.size > LIMITE_ANEXO_MB * 1024 * 1024) throw new Error(`O arquivo "${arquivo.name}" passa de ${LIMITE_ANEXO_MB} MB`)
  const caminho = `${materialId}/${Date.now()}-${nomeSeguro(arquivo.name)}`
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET_MATERIAIS}/${caminho}`, { method: 'POST', headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': arquivo.type || 'application/octet-stream' }, body: arquivo })
  if (!r.ok) throw new Error(`Não foi possível enviar "${arquivo.name}": ${await erroDe(r)}`)
  try {
    return await enviar('POST', 'obra_material_anexos', { material_id: materialId, tipo, nome: arquivo.name, caminho, tamanho: arquivo.size, mime: arquivo.type || null, enviado_por: usuarioId })
  } catch (e) { await removerArquivo(caminho); throw e }
}
async function removerArquivo(caminho: string) {
  try { await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET_MATERIAIS}/${caminho}`, { method: 'DELETE', headers: { apikey: ANON, Authorization: 'Bearer ' + ANON } }) } catch { /* arquivo órfão não atrapalha */ }
}
export async function removerAnexoMaterial(a: Pick<AnexoMaterial, 'id' | 'caminho'>) {
  await enviar('DELETE', `obra_material_anexos?id=eq.${a.id}`)
  await removerArquivo(a.caminho)
}
// O interceptor de lib/authFetch.ts troca este endereço por um link assinado de curta duração.
export const linkAnexoMaterial = (caminho: string) => `${SUPABASE_URL}/storage/v1/object/public/${BUCKET_MATERIAIS}/${caminho}`
export const tamanhoLegivel = (b?: number | null) => (!b ? '' : b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1024 / 1024).toFixed(1) + ' MB')

// ── Importar do orçamento ────────────────────────────────────────────────────────
// Usa as composições de materiais dos itens do orçamento da obra (material × quantidade do item), somando os repetidos.
// Não duplica o que já está na lista (mesmo nome e unidade).
export async function importarMateriaisDoOrcamento(obraId: string, existentes: Material[], usuarioId: string | null): Promise<{ adicionados: number; jaExistiam: number; semOrcamento: boolean }> {
  const orcs = await ler('orcamentos', `?obra_id=eq.${obraId}&revisao_de=is.null&select=id`)
  // adicionais aprovados também viram compra (antes do SQL dos adicionais, a consulta falha e é ignorada)
  try { orcs.push(...await ler('orcamentos', `?adicional_obra_id=eq.${obraId}&revisao_de=is.null&status=eq.aprovado&select=id`)) } catch { /* sem adicionais */ }
  if (orcs.length === 0) return { adicionados: 0, jaExistiam: 0, semOrcamento: true }
  const itens = await ler('orcamento_itens', `?orcamento_id=in.(${orcs.map(o => o.id).join(',')})&select=id,quantidade,categoria`)
  const comps = itens.length ? await ler('orcamento_itens_composicao', `?orcamento_item_id=in.(${itens.map(i => i.id).join(',')})&select=orcamento_item_id,material_nome,quantidade,unidade,preco_unitario&limit=5000`) : []
  const chave = (nome: string, un: string) => nome.trim().toLowerCase() + '|' + (un || 'un').trim().toLowerCase()
  const agregados = new Map<string, DadosMaterial>()
  for (const c of comps) {
    const it = itens.find(i => i.id === c.orcamento_item_id)
    const qtd = num(c.quantidade) * (num(it?.quantidade) || 1)
    if (!c.material_nome || qtd <= 0) continue
    const k = chave(c.material_nome, c.unidade)
    const atual = agregados.get(k)
    if (atual) atual.quantidade += qtd
    else agregados.set(k, { item: c.material_nome, quantidade: qtd, unidade: c.unidade || 'un', valor_unitario: c.preco_unitario != null ? num(c.preco_unitario) : null, categoria: it?.categoria || undefined })
  }
  const jaTem = new Set(existentes.map(m => chave(m.item, m.unidade)))
  const novos = [...agregados.entries()].filter(([k]) => !jaTem.has(k)).map(([, d]) => ({ ...d, quantidade: Math.round(d.quantidade * 1000) / 1000 }))
  const adicionados = await criarVariosMateriais(obraId, novos, usuarioId, 'orcamento')
  return { adicionados, jaExistiam: agregados.size - novos.length, semOrcamento: false }
}

// "Colar lista": uma linha por material — "Item; quantidade; unidade; loja" (campos depois do item são opcionais).
export function lerListaColada(texto: string): DadosMaterial[] {
  const saida: DadosMaterial[] = []
  for (const bruta of texto.split(/\r?\n/)) {
    const linha = bruta.trim(); if (!linha) continue
    const partes = linha.split(/[;\t]/).map(p => p.trim())
    let item = partes[0], qtd = 1, un = 'un', forn = partes[3] || ''
    if (partes.length === 1) { const m = /^(.*?)[\s-]+(\d+(?:[.,]\d+)?)\s*([a-zA-Zçãõ²³]*)$/.exec(linha); if (m && m[1]) { item = m[1].trim(); qtd = num(m[2].replace(',', '.')) || 1; un = m[3] || 'un' } }
    else { if (partes[1]) qtd = num(partes[1].replace(',', '.')) || 1; if (partes[2]) un = partes[2] }
    if (item) saida.push({ item, quantidade: qtd, unidade: un, valor_unitario: null, fornecedor: forn })
  }
  return saida
}

// ── Exportação (PDF e Excel) ─────────────────────────────────────────────────────
// Serve tanto para a equipe (com ou sem valores) quanto para o cliente no portal (dados vindos da rota do servidor).
export interface LinhaMaterial {
  item: string; descricao?: string | null; categoria?: string | null; ambiente?: string | null; quantidade: number; unidade: string
  valor_unitario?: number | null; fornecedor?: string | null; status: StatusMaterial; data_compra?: string | null; data_prevista?: string | null
  data_chegada?: string | null; conferido?: boolean; troca?: boolean; ocorrido?: string | null; observacao?: string | null
}
export interface OpcoesExport { obraNome: string; cliente?: string | null; endereco?: string | null; empresa?: string | null; mostrarValores: boolean; titulo?: string; apenasPendentes?: boolean }

const esc = (v: any) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const PENDENTES: StatusMaterial[] = ['a_comprar', 'em_cotacao']

export function linhasDeExport(materiais: Material[]): LinhaMaterial[] {
  return materiais.map(m => ({ ...m, troca: !!m.troca_de }))
}
function filtrarLinhas(linhas: LinhaMaterial[], o: OpcoesExport) {
  return linhas.filter(l => l.status !== 'cancelado' && (!o.apenasPendentes || PENDENTES.includes(l.status)))
}

export function htmlListaMateriais(linhasEntrada: LinhaMaterial[], o: OpcoesExport): string {
  const linhas = filtrarLinhas(linhasEntrada, o)
  const total = linhas.filter(l => l.status !== 'em_troca').reduce((a, l) => a + num(l.quantidade) * num(l.valor_unitario), 0)
  const porAmbiente = new Map<string, LinhaMaterial[]>()
  for (const l of linhas) { const k = l.ambiente?.trim() || 'Geral'; porAmbiente.set(k, [...(porAmbiente.get(k) || []), l]) }
  let n = 0
  const cab = `<tr><th>#</th><th>Material</th><th class="c">Qtd</th><th class="c">Un</th><th>Loja / fornecedor</th><th>Status</th><th class="c">Prev. chegada</th><th class="c">Chegada</th><th class="c">Conferido</th>${o.mostrarValores ? '<th class="r">Valor unit.</th><th class="r">Total</th>' : ''}</tr>`
  const corpo = [...porAmbiente.entries()].map(([amb, ls]) => `
    <tr class="amb"><td colspan="${o.mostrarValores ? 11 : 9}">${esc(amb)}</td></tr>
    ${ls.map(l => `<tr>
      <td class="c">${++n}</td>
      <td><strong>${esc(l.item)}</strong>${l.troca ? ' <span class="tag">TROCA</span>' : ''}${l.descricao ? `<div class="sub">${esc(l.descricao)}</div>` : ''}${l.ocorrido ? `<div class="sub ocorr">Ocorrido: ${esc(l.ocorrido)}</div>` : ''}</td>
      <td class="c">${esc(String(l.quantidade).replace('.', ','))}</td><td class="c">${esc(l.unidade)}</td>
      <td>${esc(l.fornecedor || '')}</td>
      <td>${esc(STATUS_MATERIAL[l.status]?.nome || l.status)}</td>
      <td class="c">${l.data_prevista ? dataBR(l.data_prevista) : ''}</td><td class="c">${l.data_chegada ? dataBR(l.data_chegada) : ''}</td>
      <td class="c">${l.conferido ? '☑' : '☐'}</td>
      ${o.mostrarValores ? `<td class="r">${l.valor_unitario != null ? moeda(num(l.valor_unitario)) : ''}</td><td class="r">${l.valor_unitario != null ? moeda(num(l.quantidade) * num(l.valor_unitario)) : ''}</td>` : ''}
    </tr>`).join('')}`).join('')
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>${esc(o.titulo || 'Lista de materiais')} — ${esc(o.obraNome)}</title>
  <style>
    *{margin:0;padding:0;box-sizing:border-box}
    body{font-family:Calibri,'Segoe UI',Arial,sans-serif;color:#1d242b;padding:14mm 12mm;font-size:11px}
    @page{size:A4 landscape;margin:0}
    h1{font-size:20px;margin-bottom:2px}
    .meta{color:#5b6670;margin-bottom:10px;font-size:11px}
    table{width:100%;border-collapse:collapse}
    th{background:#e8eef2;text-align:left;padding:6px 7px;font-size:10px;text-transform:uppercase;letter-spacing:.04em;border-bottom:2px solid #c9d4db}
    td{padding:6px 7px;border-bottom:1px solid #e3e9ed;vertical-align:top}
    tr{break-inside:avoid}
    .c{text-align:center}.r{text-align:right;white-space:nowrap}
    .amb td{background:#f3f6f8;font-weight:700;color:#0b6b66;text-transform:uppercase;font-size:10px;letter-spacing:.06em}
    .sub{color:#5b6670;font-size:10px;margin-top:2px}.ocorr{color:#b3261e}
    .tag{background:#fde7e5;color:#b3261e;font-size:9px;font-weight:700;padding:1px 5px;border-radius:3px}
    .total{margin-top:10px;text-align:right;font-size:13px;font-weight:700}
    .rodape{margin-top:14px;color:#8a949c;font-size:9px}
    @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
  </style></head><body>
    <h1>${esc(o.titulo || 'Lista de materiais')}</h1>
    <div class="meta">${esc(o.obraNome)}${o.cliente ? ' · Cliente: ' + esc(o.cliente) : ''}${o.endereco ? ' · ' + esc(o.endereco) : ''}<br/>Gerado em ${new Date().toLocaleDateString('pt-BR')}${o.empresa ? ' · ' + esc(o.empresa) : ''} · ${linhas.length} item(ns)${o.apenasPendentes ? ' · somente o que falta comprar' : ''}</div>
    ${linhas.length ? `<table><thead>${cab}</thead><tbody>${corpo}</tbody></table>` : '<p style="padding:30px;text-align:center;color:#5b6670">Nenhum material para listar.</p>'}
    ${o.mostrarValores && linhas.length ? `<div class="total">Total estimado: ${moeda(total)}</div>` : ''}
    <div class="rodape">☐ = marque na obra ao conferir o recebimento.</div>
    <script>window.onload = () => { window.print() }</script>
  </body></html>`
}

export async function abrirPdfMateriais(linhas: LinhaMaterial[], o: OpcoesExport) {
  const win = window.open('', '_blank')
  if (!win) return alert('O navegador bloqueou a janela do PDF. Libere os pop-ups deste site e tente de novo.')
  await escreverRelatorio(win, htmlListaMateriais(linhas, o))
}

export function planilhaMateriais(linhasEntrada: LinhaMaterial[], o: OpcoesExport): Uint8Array {
  const linhas = filtrarLinhas(linhasEntrada, o)
  const cab: CelulaXlsx[] = ['Material', 'Descrição', 'Ambiente', 'Categoria', 'Qtd', 'Un', 'Loja / fornecedor', 'Status', 'Data da compra', 'Prev. chegada', 'Chegada', 'Conferido (OK)', ...(o.mostrarValores ? ['Valor unit.', 'Total'] : []), 'Troca', 'Ocorrido', 'Observação']
  const dados: CelulaXlsx[][] = linhas.map(l => [
    l.item, l.descricao || '', l.ambiente || '', l.categoria || '', { v: num(l.quantidade), tipo: 'numero' }, l.unidade, l.fornecedor || '', STATUS_MATERIAL[l.status]?.nome || l.status,
    { v: l.data_compra || null, tipo: 'data' }, { v: l.data_prevista || null, tipo: 'data' }, { v: l.data_chegada || null, tipo: 'data' }, l.conferido ? 'Sim' : 'Não',
    ...(o.mostrarValores ? [{ v: l.valor_unitario != null ? num(l.valor_unitario) : null, tipo: 'moeda' as const }, { v: l.valor_unitario != null ? num(l.quantidade) * num(l.valor_unitario) : null, tipo: 'moeda' as const }] : []),
    l.troca ? 'Sim' : '', l.ocorrido || '', l.observacao || '',
  ])
  const iTotal = 12 + 1
  const total = linhas.filter(l => l.status !== 'em_troca').reduce((a, l) => a + num(l.quantidade) * num(l.valor_unitario), 0)
  const rodape: CelulaXlsx[][] = o.mostrarValores && linhas.length ? [[...Array(iTotal - 1).fill(null), { v: 'TOTAL', negrito: true }, { v: total, tipo: 'moeda' }]] : []
  const contagem = (s: StatusMaterial) => linhas.filter(l => l.status === s).length
  const resumo: CelulaXlsx[][] = [
    ['Obra', o.obraNome], ['Cliente', o.cliente || ''], ['Endereço', o.endereco || ''], ['Gerado em', new Date().toLocaleDateString('pt-BR')], [],
    [{ v: 'Situação', negrito: true }, { v: 'Itens', negrito: true }], ...(STATUS_LISTA.filter(s => s !== 'cancelado').map(s => [STATUS_MATERIAL[s].nome, { v: contagem(s), tipo: 'inteiro' as const }])),
    ...(o.mostrarValores ? [[], [{ v: 'Total estimado', negrito: true }, { v: total, tipo: 'moeda' as const }]] : []),
  ]
  const larg = [38, 30, 16, 16, 9, 7, 22, 14, 13, 13, 13, 12, ...(o.mostrarValores ? [14, 14] : []), 8, 34, 30]
  return gerarXlsx([
    { nome: 'Materiais', linhas: [cab, ...dados, ...rodape], larguras: larg, congelarPrimeiraLinha: true },
    { nome: 'Resumo', linhas: resumo, larguras: [24, 40] },
  ])
}

export function baixarExcelMateriais(linhas: LinhaMaterial[], o: OpcoesExport) {
  const bytes = planilhaMateriais(linhas, o)
  const blob = new Blob([bytes as BlobPart], { type: TIPO_XLSX })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const base = (o.obraNome || 'obra').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 40)
  a.href = url; a.download = `materiais_${base}_${hojeLocal()}.xlsx`
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
