// Gerador de planilha Excel (.xlsx) sem dependências: monta o pacote OOXML mínimo e o compacta num .zip sem
// compressão ("store"), que o Excel, o Google Planilhas e o LibreOffice abrem normalmente.
// Suporta várias abas, texto, número, data, moeda, cabeçalho em negrito, largura de coluna e primeira linha fixa.
export type CelulaXlsx = string | number | null | undefined | { v: string | number | null; tipo?: 'texto' | 'numero' | 'moeda' | 'data' | 'inteiro'; negrito?: boolean }
export interface AbaXlsx { nome: string; linhas: CelulaXlsx[][]; larguras?: number[]; congelarPrimeiraLinha?: boolean }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
const letraColuna = (i: number) => { let n = i + 1, s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26) } return s }

// estilos (índice em cellXfs): 0 normal · 1 negrito · 2 moeda · 3 data · 4 inteiro · 5 negrito com fundo (cabeçalho)
const ESTILO = { texto: 0, negrito: 1, moeda: 2, data: 3, inteiro: 4, cabecalho: 5 }

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;R$&quot; #,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF2"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

// data AAAA-MM-DD → número de série do Excel
function serieData(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); if (!m) return null
  return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000)
}

function xmlAba(aba: AbaXlsx): string {
  const colunas = aba.larguras?.length ? `<cols>${aba.larguras.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''
  const linhas = aba.linhas.map((linha, r) => {
    const cels = linha.map((c, i) => {
      const ref = letraColuna(i) + (r + 1)
      const obj: { v: string | number | null | undefined; tipo?: string; negrito?: boolean } = c !== null && typeof c === 'object' ? c : { v: c }
      const v = obj.v
      const cabecalho = aba.congelarPrimeiraLinha && r === 0
      if (v === null || v === undefined || v === '') return cabecalho ? `<c r="${ref}" s="${ESTILO.cabecalho}"/>` : ''
      const tipo = obj.tipo || (typeof v === 'number' ? 'numero' : 'texto')
      if (tipo === 'data' && typeof v === 'string') { const n = serieData(v); if (n !== null) return `<c r="${ref}" s="${ESTILO.data}"><v>${n}</v></c>` }
      if ((tipo === 'moeda' || tipo === 'numero' || tipo === 'inteiro') && typeof v === 'number' && Number.isFinite(v)) {
        const s = tipo === 'moeda' ? ESTILO.moeda : tipo === 'inteiro' ? ESTILO.inteiro : ESTILO.texto
        return `<c r="${ref}" s="${s}"><v>${v}</v></c>`
      }
      const s = cabecalho ? ESTILO.cabecalho : obj.negrito ? ESTILO.negrito : ESTILO.texto
      return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`
    }).join('')
    return `<row r="${r + 1}">${cels}</row>`
  }).join('')
  const painel = aba.congelarPrimeiraLinha ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : ''
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${painel}${colunas}<sheetData>${linhas}</sheetData></worksheet>`
}

// ── ZIP sem compressão ───────────────────────────────────────────────────────────
const TABELA_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
function crc32(b: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABELA_CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

function zipar(arquivos: { nome: string; dados: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder()
  const partes: Uint8Array[] = [], central: Uint8Array[] = []
  let deslocamento = 0
  const u16 = (v: number) => [v & 255, (v >> 8) & 255]
  const u32 = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]
  for (const a of arquivos) {
    const nome = enc.encode(a.nome), crc = crc32(a.dados), tam = a.dados.length
    const local = Uint8Array.from([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(tam), ...u32(tam), ...u16(nome.length), ...u16(0)])
    partes.push(local, nome, a.dados)
    central.push(Uint8Array.from([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(tam), ...u32(tam), ...u16(nome.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(deslocamento)]), nome)
    deslocamento += local.length + nome.length + tam
  }
  const tamCentral = central.reduce((s, p) => s + p.length, 0)
  const fim = Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(arquivos.length), ...u16(arquivos.length), ...u32(tamCentral), ...u32(deslocamento), ...u16(0)])
  const todos = [...partes, ...central, fim]
  const saida = new Uint8Array(todos.reduce((s, p) => s + p.length, 0))
  let pos = 0; for (const p of todos) { saida.set(p, pos); pos += p.length }
  return saida
}

export function gerarXlsx(abas: AbaXlsx[]): Uint8Array {
  const enc = new TextEncoder()
  const nomes = abas.map((a, i) => esc(a.nome.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Aba' + (i + 1)))
  const arquivos: { nome: string; dados: Uint8Array }[] = [
    { nome: '[Content_Types].xml', dados: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`) },
    { nome: '_rels/.rels', dados: enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
    { nome: 'xl/workbook.xml', dados: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${nomes.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`) },
    { nome: 'xl/_rels/workbook.xml.rels', dados: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${abas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
    { nome: 'xl/styles.xml', dados: enc.encode(STYLES) },
    ...abas.map((a, i) => ({ nome: `xl/worksheets/sheet${i + 1}.xml`, dados: enc.encode(xmlAba(a)) })),
  ]
  return zipar(arquivos)
}

export const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
