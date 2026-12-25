import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type DragEvent } from 'react'
import { ArrowDownToLine, ArrowLeft, ArrowRight, Copy, FileImage, Layers2, LoaderCircle, Minus, Plus, Redo2, Save, Search, Trash2, Undo2, ZoomIn } from 'lucide-react'
import { api, type CanvasData, type CultureAsset, type Design, type EditorLayer, type Project, type ProductType } from './api'

type Props = { project: Project | null; reference: Design | null; incomingAssetId: string; clearIncoming: () => void; onBack: () => void; onProduction: (project: Project, source: 'free') => void; onSaved: (projectId: string) => Promise<void>; onDirtyChange: (dirty: boolean) => void }
const templates: { id: ProductType; name: string; size: string; note: string }[] = [
  { id: 'tote', name: '帆布包', size: '示例 36 × 40 cm', note: '正面印绣区域' },
  { id: 'scarf', name: '丝巾', size: '示例 70 × 70 cm', note: '中心与边缘装饰' },
  { id: 'bookmark', name: '书签', size: '示例 5 × 15 cm', note: '纵向设计区域' },
]
const palettes = [
  { name: '靛蓝与朱红', colors: ['#243F63', '#B95747', '#D2A85E'] },
  { name: '青绿与米金', colors: ['#3E776F', '#A67C47', '#704A3F'] },
  { name: '深蓝与灰紫', colors: ['#253B55', '#806C86', '#A04D43'] },
]
const zone = (template: ProductType) => template === 'tote' ? { x: 270, y: 410, w: 460, h: 410 } : template === 'scarf' ? { x: 145, y: 145, w: 710, h: 710 } : { x: 405, y: 80, w: 190, h: 840 }
const mockupPaths: Record<ProductType, string> = { tote: '/assets/products/blank-tote.png', scarf: '/assets/products/blank-scarf.png', bookmark: '/assets/products/blank-bookmark.png' }
const blank = (template: ProductType = 'tote', referenceId: string | null = null): CanvasData => ({ template_id: template, canvas_width: 1000, canvas_height: 1000, layers: [], reference_version_id: referenceId })
const copy = (value: CanvasData): CanvasData => JSON.parse(JSON.stringify(value))
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const uid = () => `layer_${crypto.randomUUID()}`

function ProductOutline({ template }: { template: ProductType }) {
  if (template === 'tote') return <g fill="none" stroke="#9b907e"><path d="M200 280h600l-40 570H240L200 280Z" fill="#eee8d9" strokeWidth="6"/><path d="M345 290V190c0-120 310-120 310 0v100m-250 0V190c0-46 190-46 190 0v100" strokeWidth="22" strokeLinecap="round"/></g>
  if (template === 'scarf') return <g><rect x="110" y="110" width="780" height="780" fill="#eee7d8" stroke="#aa9b81" strokeWidth="7"/><rect x="145" y="145" width="710" height="710" fill="#f7f2e8" stroke="#c6b79d" strokeWidth="3"/><rect x="170" y="170" width="660" height="660" fill="none" stroke="#b9ae9b" strokeDasharray="12 10" strokeWidth="3"/></g>
  return <g><path d="M380 80h240v840H380V80Z" fill="#e8ddc8" stroke="#aa9b81" strokeWidth="6"/><path d="M410 150h180v700H410z" fill="#f9f4e9" stroke="#b9ae9b" strokeDasharray="12 10" strokeWidth="3"/><circle cx="500" cy="112" r="13" fill="none" stroke="#aa9b81" strokeWidth="4"/></g>
}

function PhotoPatch({ asset, href, width, height }: { asset: CultureAsset; href: string; width: number; height: number }) {
  const crop = asset.crop
  if (!crop) return <image href={href} x={-width / 2} y={-height / 2} width={width} height={height} preserveAspectRatio="xMidYMid meet"/>
  return <svg x={-width / 2} y={-height / 2} width={width} height={height} viewBox={`${crop.x} ${crop.y} ${crop.w} ${crop.h}`} preserveAspectRatio="xMidYMid slice"><image href={href} x="0" y="0" width={crop.image_width} height={crop.image_height}/></svg>
}

function blobUrl(blob: Blob) { return new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('图片读取失败')); reader.readAsDataURL(blob) }) }

async function svgToPng(svg: SVGSVGElement) {
  const cloned = svg.cloneNode(true) as SVGSVGElement
  cloned.querySelectorAll('[data-export-ui]').forEach(node => node.remove())
  cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  cloned.setAttribute('width', '1000')
  cloned.setAttribute('height', '1000')
  const source = new XMLSerializer().serializeToString(cloned)
  const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('画布渲染失败')); image.src = url })
    const canvas = document.createElement('canvas')
    canvas.width = 1000; canvas.height = 1000
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法创建导出画布')
    context.drawImage(image, 0, 0, 1000, 1000)
    return canvas.toDataURL('image/png')
  } finally { URL.revokeObjectURL(url) }
}

export default function FreeStudio({ project, reference, incomingAssetId, clearIncoming, onBack, onProduction, onSaved, onDirtyChange }: Props) {
  const [assets, setAssets] = useState<CultureAsset[]>([])
  const [svgContents, setSvgContents] = useState<Record<string, string>>({})
  const [bitmapContents, setBitmapContents] = useState<Record<string, string>>({})
  const [mockupContents, setMockupContents] = useState<Partial<Record<ProductType, string>>>({})
  const [uploading, setUploading] = useState(false)
  const [design, setDesign] = useState<CanvasData>(() => project?.editable_design?.canvas_data || blank('tote', reference?.id || null))
  const [selected, setSelected] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('全部')
  const [zoom, setZoom] = useState(100)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [, setHistoryTick] = useState(0)
  const svgRef = useRef<SVGSVGElement>(null)
  const designRef = useRef(design)
  const past = useRef<CanvasData[]>([])
  const future = useRef<CanvasData[]>([])
  const drag = useRef<{ id: string; mode: 'move' | 'resize' | 'rotate'; start: { x: number; y: number }; origin: EditorLayer; before: CanvasData; moved: boolean } | null>(null)
  const currentLayer = design.layers.find(layer => layer.id === selected)
  const currentAsset = assets.find(asset => asset.id === currentLayer?.asset_id)
  const preview = reference || project?.versions.find(version => version.id === design.reference_version_id) || null

  useEffect(() => {
    api.cultureAssets().then(async items => {
      const entries = await Promise.all(items.map(async item => {
        const response = await fetch(item.path)
        if (!response.ok) throw new Error(`素材 ${item.name} 加载失败`)
        if (item.asset_type === 'svg') { const raw = await response.text(); return { id: item.id, svg: raw.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '') } }
        return { id: item.id, bitmap: await blobUrl(await response.blob()) }
      }))
      setAssets(old => [...items, ...old.filter(asset => asset.category === '我的素材')]); setSvgContents(Object.fromEntries(entries.filter(item => item.svg).map(item => [item.id, item.svg!]))); setBitmapContents(old => ({ ...old, ...Object.fromEntries(entries.filter(item => item.bitmap).map(item => [item.id, item.bitmap!])) }))
    }).catch(error => setNotice(error instanceof Error ? error.message : '素材加载失败'))
  }, [])
  useEffect(() => {
    Promise.all(Object.entries(mockupPaths).map(async ([type, path]) => { const response = await fetch(path); if (!response.ok) throw new Error('实物底图加载失败'); return [type, await blobUrl(await response.blob())] as const }))
      .then(entries => setMockupContents(Object.fromEntries(entries)))
      .catch(error => setNotice(error instanceof Error ? error.message : '实物底图加载失败'))
  }, [])
  useEffect(() => {
    if (!project?.id) return
    let alive = true
    api.userAssets(project.id).then(async items => {
      const entries = await Promise.all(items.map(async item => {
        const response = await fetch(item.path)
        if (!response.ok) throw new Error('我的素材读取失败')
        const blob = await response.blob()
        const url = await blobUrl(blob)
        return [item.id, url] as const
      }))
      if (alive) { setAssets(old => [...old.filter(asset => asset.category !== '我的素材'), ...items]); setBitmapContents(old => ({ ...old, ...Object.fromEntries(entries) })) }
    }).catch(error => { if (alive) setNotice(error instanceof Error ? error.message : '我的素材读取失败') })
    return () => { alive = false }
  }, [project?.id])
  useEffect(() => {
    const next = copy(project?.editable_design?.canvas_data || blank('tote', reference?.id || project?.current_version?.id || null))
    const referenceChanged = Boolean(reference?.id && next.reference_version_id !== reference.id)
    if (reference?.id) next.reference_version_id = reference.id
    designRef.current = next; setDesign(copy(next)); setSelected(null); setDirty(referenceChanged); past.current = []; future.current = []; setHistoryTick(value => value + 1)
  }, [project?.id])
  useEffect(() => {
    if (!incomingAssetId || !project || !assets.length) return
    const asset = assets.find(item => item.id === incomingAssetId)
    if (asset && !(svgContents[asset.id] || bitmapContents[asset.id])) return
    if (asset) addAsset(asset.id)
    else setNotice('此文化资料还没有可编辑的数字素材。')
    clearIncoming()
  }, [incomingAssetId, project?.id, assets.length, Object.keys(svgContents).length, Object.keys(bitmapContents).length])
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])

  function update(next: CanvasData) { designRef.current = next; setDesign(next); setDirty(true); setNotice('') }
  function checkpoint(before = designRef.current) { past.current = [...past.current.slice(-49), copy(before)]; future.current = []; setHistoryTick(value => value + 1) }
  function commit(next: CanvasData) { checkpoint(); update(next) }
  function editSelected(patch: Partial<EditorLayer>) { if (!selected) return; commit({ ...designRef.current, layers: designRef.current.layers.map(layer => layer.id === selected ? { ...layer, ...patch } : layer) }) }
  function addAsset(assetId: string, point?: { x: number; y: number }) {
    const asset = assets.find(item => item.id === assetId)
    if (!asset || !(svgContents[assetId] || bitmapContents[assetId])) return
    const current = designRef.current, bounds = zone(current.template_id)
    const size = current.template_id === 'bookmark' ? 115 : current.template_id === 'scarf' ? 220 : 190
    const layer: EditorLayer = { id: uid(), asset_id: assetId, x: clamp(point?.x ?? bounds.x + bounds.w / 2, bounds.x, bounds.x + bounds.w), y: clamp(point?.y ?? bounds.y + bounds.h / 2, bounds.y, bounds.y + bounds.h), width: size, height: size, rotation: 0, opacity: 1, color: '#243F63' }
    commit({ ...current, layers: [...current.layers, layer] }); setSelected(layer.id)
  }
  function changeTemplate(template: ProductType) { if (template === designRef.current.template_id) return; commit({ ...designRef.current, template_id: template }); setSelected(null); setNotice('模板已切换，请检查现有图层位置。') }
  function undo() { const previous = past.current.pop(); if (!previous) return; future.current.push(copy(designRef.current)); update(previous); setHistoryTick(value => value + 1) }
  function redo() { const next = future.current.pop(); if (!next) return; past.current.push(copy(designRef.current)); update(next); setHistoryTick(value => value + 1) }
  function remove() { if (!selected) return; commit({ ...designRef.current, layers: designRef.current.layers.filter(layer => layer.id !== selected) }); setSelected(null) }
  function duplicate() { if (!currentLayer) return; const duplicate = { ...currentLayer, id: uid(), x: clamp(currentLayer.x + 35, 0, 1000), y: clamp(currentLayer.y + 35, 0, 1000) }; commit({ ...designRef.current, layers: [...designRef.current.layers, duplicate] }); setSelected(duplicate.id) }
  function reorder(direction: -1 | 1) { const list = [...designRef.current.layers], index = list.findIndex(layer => layer.id === selected), next = index + direction; if (index < 0 || next < 0 || next >= list.length) return; [list[index], list[next]] = [list[next], list[index]]; commit({ ...designRef.current, layers: list }) }
  function point(event: { clientX: number; clientY: number }) { const svg = svgRef.current; if (!svg) return { x: 500, y: 500 }; const pt = svg.createSVGPoint(); pt.x = event.clientX; pt.y = event.clientY; const result = pt.matrixTransform(svg.getScreenCTM()?.inverse()); return { x: result.x, y: result.y } }
  function startDrag(event: ReactPointerEvent<SVGElement>, layer: EditorLayer, mode: 'move' | 'resize' | 'rotate') { event.stopPropagation(); event.preventDefault(); svgRef.current?.setPointerCapture(event.pointerId); drag.current = { id: layer.id, mode, start: point(event), origin: { ...layer }, before: copy(designRef.current), moved: false }; setSelected(layer.id) }
  function movePointer(event: ReactPointerEvent<SVGSVGElement>) {
    const active = drag.current; if (!active) return
    const p = point(event), bounds = zone(designRef.current.template_id)
    let patch: Partial<EditorLayer>
    if (active.mode === 'move') patch = { x: clamp(active.origin.x + p.x - active.start.x, bounds.x, bounds.x + bounds.w), y: clamp(active.origin.y + p.y - active.start.y, bounds.y, bounds.y + bounds.h) }
    else if (active.mode === 'resize') { const size = clamp(Math.max(Math.abs(p.x - active.origin.x), Math.abs(p.y - active.origin.y)) * 2, 32, designRef.current.template_id === 'bookmark' ? 220 : 650); patch = { width: size, height: size } }
    else patch = { rotation: Math.round(Math.atan2(p.y - active.origin.y, p.x - active.origin.x) * 180 / Math.PI + 90) }
    active.moved = true
    update({ ...designRef.current, layers: designRef.current.layers.map(layer => layer.id === active.id ? { ...layer, ...patch } : layer) })
  }
  function endPointer(event: ReactPointerEvent<SVGSVGElement>) { if (!drag.current) return; if (drag.current.moved) checkpoint(drag.current.before); drag.current = null; if (svgRef.current?.hasPointerCapture(event.pointerId)) svgRef.current.releasePointerCapture(event.pointerId) }
  function onDrop(event: DragEvent) { event.preventDefault(); const id = event.dataTransfer.getData('text/plain'); if (assets.some(asset => asset.id === id)) addAsset(id, point(event)) }
  async function save(): Promise<boolean> { if (!project || !svgRef.current || saving) return false; setSaving(true); try { const preview_data_url = await svgToPng(svgRef.current); await api.saveEditableDesign(project.id, { ...designRef.current, preview_data_url }); setDirty(false); setNotice('图层工程与预览图已保存。'); await onSaved(project.id); return true } catch (error) { setNotice(error instanceof Error ? error.message : '保存失败'); return false } finally { setSaving(false) } }
  async function exportPng() { if (!svgRef.current) return; try { const data = await svgToPng(svgRef.current); const link = document.createElement('a'); link.href = data; link.download = `${project?.title || '苗绣自由创作'}-${design.template_id}.png`; link.click() } catch (error) { setNotice(error instanceof Error ? error.message : '导出失败') } }
  async function upload(file?: File) { if (!file || !project) return; setUploading(true); try { const item = await api.uploadUserAsset(project.id, file); const url = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('图片读取失败')); reader.readAsDataURL(file) }); setAssets(old => [...old, item]); setBitmapContents(old => ({ ...old, [item.id]: url })); setCategory('我的素材'); setNotice('图片已加入“我的素材”，可点击放入画布。') } catch (error) { setNotice(error instanceof Error ? error.message : '素材上传失败') } finally { setUploading(false) } }
  const categories = ['全部', ...new Set(assets.map(asset => asset.category))]
  const shown = assets.filter(asset => (category === '全部' || asset.category === category) && (`${asset.name}${asset.category}`.includes(search.trim())))
  return <main className="free-studio">
    <aside className="free-sidebar"><div className="free-sidebar-heading"><span>纹样自由创作</span><button onClick={onBack} title="返回 AI 工作台"><ArrowLeft size={16}/></button></div><div className="free-sidebar-scroll"><div className="free-section-label">产品模板 <small>实物效果 · 尺寸为示例</small></div><div className="free-template-list">{templates.map(item => <button key={item.id} className={design.template_id === item.id ? 'active' : ''} onClick={() => changeTemplate(item.id)}><b>{item.name}</b><small>{item.size}</small></button>)}</div><div className="free-section-label">可编辑纹样 <small>{assets.filter(asset => asset.asset_type === 'svg').length} 个原创数字图形</small></div><label className="free-search"><Search size={14}/><input placeholder="搜索素材" value={search} onChange={event => setSearch(event.target.value)}/></label><div className="free-category-row">{categories.map(item => <button key={item} className={category === item ? 'active' : ''} onClick={() => setCategory(item)}>{item}</button>)}</div><div className="free-assets">{shown.map(asset => <button key={asset.id} className={asset.asset_type === 'jpg' ? 'is-photo' : ''} draggable onDragStart={event => event.dataTransfer.setData('text/plain', asset.id)} onClick={() => addAsset(asset.id)} title="点击添加，或拖入画布"><span><img src={asset.path} alt=""/></span><b>{asset.name}</b><small>{asset.asset_type === 'jpg' ? '馆藏照片 · 已核实许可' : asset.recolorable ? '原创 · 可变色' : '我的图片 · 不可变色'}</small></button>)}</div><p className="free-source-note">原创数字图形是现代演绎；“馆藏影像”取自有明确许可的实物照片。照片局部作为贴片示意，不等于实物成品。可点击或拖入画布。</p><div className="free-section-label">我的素材 <small>{assets.filter(asset => asset.category === '我的素材').length} 张图片</small></div><label className="free-upload"><Plus size={14}/>{uploading ? '正在导入…' : '导入本地 PNG'}<input type="file" accept="image/png" disabled={uploading || !project} onChange={event => { void upload(event.target.files?.[0]); event.target.value = '' }}/></label><p className="free-source-note">PNG 最多 3 MB。个人素材可移动与缩放，颜色不可直接替换；使用许可由上传者确认。</p><div className="free-section-label">图层 <small>{design.layers.length} 层</small></div><div className="free-layer-list">{[...design.layers].reverse().map(layer => <button key={layer.id} className={selected === layer.id ? 'active' : ''} onClick={() => setSelected(layer.id)}><Layers2 size={14}/><span>{assets.find(asset => asset.id === layer.asset_id)?.name || layer.asset_id}</span></button>)}{!design.layers.length && <p>从上方添加一个纹样开始。</p>}</div></div></aside>
    <section className="free-center"><div className="free-toolbar"><div><b>{project?.title || '新建自由创作'}</b><small>{dirty ? '有未保存更改' : '已保存的图层工程'}</small></div><div className="free-toolbar-actions"><button onClick={undo} disabled={!past.current.length} title="撤销"><Undo2 size={16}/></button><button onClick={redo} disabled={!future.current.length} title="重做"><Redo2 size={16}/></button><span/><button onClick={() => setZoom(value => clamp(value - 15, 60, 180))} title="缩小"><Minus size={15}/></button><b>{zoom}%</b><button onClick={() => setZoom(value => clamp(value + 15, 60, 180))} title="放大"><ZoomIn size={15}/></button><button onClick={() => setZoom(100)} title="适应视口">适应</button></div></div><div className="free-stage" onDragOver={event => event.preventDefault()} onDrop={onDrop}><div className="free-paper" style={{ width: `${zoom}%` }}><svg ref={svgRef} viewBox="0 0 1000 1000" xmlns="http://www.w3.org/2000/svg" onPointerMove={movePointer} onPointerUp={endPointer} onPointerCancel={endPointer} onPointerDown={() => setSelected(null)}><rect width="1000" height="1000" fill="#faf7ef"/>{mockupContents[design.template_id] ? <image href={mockupContents[design.template_id]} x="0" y="0" width="1000" height="1000"/> : <ProductOutline template={design.template_id}/>}<defs><clipPath id="free-print-area"><rect x={zone(design.template_id).x} y={zone(design.template_id).y} width={zone(design.template_id).w} height={zone(design.template_id).h}/></clipPath></defs><g clipPath="url(#free-print-area)">{design.layers.map(layer => <g key={layer.id} transform={`translate(${layer.x} ${layer.y}) rotate(${layer.rotation})`} opacity={layer.opacity} onPointerDown={event => startDrag(event, layer, 'move')} style={{ cursor: 'grab' }}>{svgContents[layer.asset_id] ? <svg x={-layer.width / 2} y={-layer.height / 2} width={layer.width} height={layer.height} viewBox="0 0 200 200" dangerouslySetInnerHTML={{ __html: svgContents[layer.asset_id].replace(/#243F63/g, layer.color) }}/> : bitmapContents[layer.asset_id] ? <PhotoPatch asset={assets.find(item => item.id === layer.asset_id)!} href={bitmapContents[layer.asset_id]} width={layer.width} height={layer.height}/> : null}<rect x={-layer.width / 2} y={-layer.height / 2} width={layer.width} height={layer.height} fill="transparent"/></g>)}</g>{currentLayer && <g data-export-ui="true" transform={`translate(${currentLayer.x} ${currentLayer.y}) rotate(${currentLayer.rotation})`}><rect x={-currentLayer.width / 2} y={-currentLayer.height / 2} width={currentLayer.width} height={currentLayer.height} fill="none" stroke="#b95747" strokeWidth="3" strokeDasharray="10 7" pointerEvents="none"/><circle cx={currentLayer.width / 2} cy={currentLayer.height / 2} r="14" fill="#fff" stroke="#b95747" strokeWidth="4" onPointerDown={event => startDrag(event, currentLayer, 'resize')} style={{ cursor: 'nwse-resize' }}/><path d={`M0 ${-currentLayer.height / 2}v-32`} stroke="#b95747" strokeWidth="3"/><circle cx="0" cy={-currentLayer.height / 2 - 39} r="13" fill="#fff" stroke="#b95747" strokeWidth="4" onPointerDown={event => startDrag(event, currentLayer, 'rotate')} style={{ cursor: 'grab' }}/></g>}</svg></div></div><div className="free-bottom"><span>实物图为合成示意 · 拖动纹样定位 · 角点缩放 · 顶部旋转</span><div><button onClick={exportPng}><ArrowDownToLine size={15}/> 导出 PNG</button><button className="free-primary" onClick={save} disabled={saving || !project}>{saving ? <LoaderCircle size={15} className="spin"/> : <Save size={15}/>} 保存作品</button></div></div>{notice && <div className="free-notice" role="status">{notice}</div>}</section>
    <aside className="free-properties"><div className="free-properties-header">创作工具 <small>属性与下一步</small></div><div className="free-properties-scroll">{preview && <div className="free-reference"><span>AI 效果图 · 只读参考</span><img src={preview.image_url} alt="AI 生成效果参考"/><p>这张图不会自动拆成图层，请在左侧选择素材重新排版。</p></div>}{currentLayer && currentAsset ? <><div className="free-prop-title"><span>当前图层</span><h2>{currentAsset.name}</h2><small>{currentAsset.source}</small>{currentAsset.source_url && <a className="free-photo-credit" href={currentAsset.source_url} target="_blank" rel="noreferrer">查看照片原页与许可</a>}</div><div className="free-field-grid"><label>X 位置<input type="number" min="0" max="1000" value={Math.round(currentLayer.x)} onChange={event => editSelected({ x: clamp(Number(event.target.value), 0, 1000) })}/></label><label>Y 位置<input type="number" min="0" max="1000" value={Math.round(currentLayer.y)} onChange={event => editSelected({ y: clamp(Number(event.target.value), 0, 1000) })}/></label><label>宽度<input type="number" min="20" max="650" value={Math.round(currentLayer.width)} onChange={event => editSelected({ width: clamp(Number(event.target.value), 20, 650) })}/></label><label>高度<input type="number" min="20" max="650" value={Math.round(currentLayer.height)} onChange={event => editSelected({ height: clamp(Number(event.target.value), 20, 650) })}/></label><label>旋转 °<input type="number" min="-360" max="360" value={Math.round(currentLayer.rotation)} onChange={event => editSelected({ rotation: clamp(Number(event.target.value), -360, 360) })}/></label><label>透明度 %<input type="number" min="0" max="100" value={Math.round(currentLayer.opacity * 100)} onChange={event => editSelected({ opacity: clamp(Number(event.target.value) / 100, 0, 1) })}/></label></div>{currentAsset.recolorable ? <><div className="free-color-control"><span>图层颜色</span><label><input type="color" value={currentLayer.color} onChange={event => editSelected({ color: event.target.value })}/>{currentLayer.color}</label></div><div className="free-palette"><span>数字配色方案 <small>现代设计参考</small></span>{palettes.map(palette => <div key={palette.name}><b>{palette.name}</b>{palette.colors.map(color => <button key={color} style={{ background: color }} onClick={() => editSelected({ color })} title={`应用 ${color}`}/>)}</div>)}</div></> : <p className="free-source-note">图片素材不能直接替换颜色。可调整位置、大小、旋转和透明度。</p>}<div className="free-layer-actions"><button onClick={() => reorder(-1)}>下移一层</button><button onClick={() => reorder(1)}>上移一层</button><button onClick={duplicate}><Copy size={14}/> 复制</button><button onClick={remove}><Trash2 size={14}/> 删除</button></div></> : <div className="free-no-selection"><Layers2 size={25}/><h2>选择画布中的纹样</h2><p>调整位置、大小、旋转、颜色和图层顺序。</p></div>}<div className="free-next"><div><FileImage size={17}/><b>从设计走向打样</b></div><p>保存作品后，可填写尺寸、材料与工艺，形成制作参考单。</p><button onClick={async () => { if (!project) return; if ((dirty || !project.editable_design) && !(await save())) return; onProduction(project, 'free') }}>制作参考 <ArrowRight size={14}/></button></div></div></aside>
  </main>
}
