import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowDownToLine, ArrowRight, ArrowUpRight, BookOpen, Check, ChevronDown, ChevronRight, CircleHelp, Clock3, FileImage, FolderHeart, Image, Layers2, Lightbulb, LoaderCircle, Maximize2, Menu, MessageCircle, Plus, Scan, Send, Sparkles, X } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { api, type Design, type Message, type Project } from './api'

type Props = {
  projects: Project[]
  current: Project | null
  setCurrent: (project: Project) => void
  onCreate: () => void
  refreshProjects: () => Promise<void>
  prefill: string
  clearPrefill: () => void
  onFree: (version?: Design) => void
  onProduction: (version: Design) => void
}
type CanvasTab = 'intro' | 'culture' | 'history'
type MessageAnnotation = { content?: string; response_type?: string; sources?: { title?: string; document_name?: string; dataset_name?: string; url?: string; content?: string }[] }
const annotationKey = (id: string) => `zhimeng:message-notes:${id}`
const designReceipt = '已经完成这版设计，效果图已展示在画布中。你可以继续调整颜色、纹样或布局。'
const emptyMessage: Message = { id: 'welcome', role: 'assistant', content: '你好，我是 AI织梦助手。告诉我想做什么产品，或从一种纹样、一种颜色开始。' }
const examples = [
  { title: '苗绣蝴蝶纹帆布包', query: '设计一款苗绣蝴蝶纹帆布包，米白底色，靛蓝纹样，现代简约风格。', mark: '01' },
  { title: '民族纹样书签', query: '设计一组融入苗绣几何纹样的书签，轻巧精致，适合作为文创礼物。', mark: '02' },
  { title: '苗绣主题丝巾', query: '设计一条苗绣主题丝巾，以蝴蝶和花草纹样为灵感，留白优雅。', mark: '03' },
]

function readAnnotations(projectId: string): Record<string, MessageAnnotation> {
  try { return JSON.parse(localStorage.getItem(annotationKey(projectId)) || '{}') } catch { return {} }
}
function saveAnnotation(projectId: string, messageId: string, note: MessageAnnotation) {
  try {
    const all = readAnnotations(projectId)
    all[messageId] = { ...all[messageId], ...note }
    localStorage.setItem(annotationKey(projectId), JSON.stringify(all))
  } catch { /* UI presentation metadata must never block a saved design. */ }
}
function FilePlaceholder() {
  return <div className="canvas-empty-mark"><span className="empty-orbit"><FolderHeart size={29}/></span><i className="empty-stitch stitch-one"/><i className="empty-stitch stitch-two"/><span className="empty-mark-label">STUDIO / 01</span></div>
}
function versionDate(value?: string) { return value ? new Date(value).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' }) : '刚刚' }

export default function StudioV2({ projects, current, setCurrent, onCreate, refreshProjects, prefill, clearPrefill, onFree, onProduction }: Props) {
  const [input, setInput] = useState(prefill)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [selectedVersion, setSelectedVersion] = useState<Design | null>(current?.current_version || null)
  const [canvasTab, setCanvasTab] = useState<CanvasTab>('intro')
  const [showBig, setShowBig] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [mobileChat, setMobileChat] = useState(false)
  const [fit, setFit] = useState(true)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => { setInput(prefill); if (prefill) clearPrefill() }, [prefill])
  useEffect(() => { setSelectedVersion(current?.current_version || null); setCanvasTab('intro') }, [current?.id, current?.current_version?.version])
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [current?.messages.length, busy])

  const notes = useMemo(() => current ? readAnnotations(current.id) : {}, [current?.id, current?.messages.length])
  const messages = (current?.messages?.length ? current.messages : [emptyMessage]).map(message => {
    const note = notes[message.id]
    return note ? { ...message, ...note } : message
  })
  const revisions = current?.versions || []
  const activeVersion = selectedVersion || current?.current_version || null

  function fillAndFocus(query: string) {
    setInput(query)
    setMobileChat(true)
    window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('.studio-v2 .composer textarea')?.focus(), 50)
  }

  async function send(event?: FormEvent, override?: string) {
    event?.preventDefault()
    const query = (override ?? input).trim()
    if (!query || busy || !current) return
    setInput('')
    setError('')
    setCurrent({ ...current, messages: [...current.messages, { id: `pending-${Date.now()}`, role: 'user', content: query }] })
    setBusy(true)
    try {
      const result = await api.chat(current.id, query)
      await refreshProjects()
      const updated = await api.project(current.id)
      const lastAssistant = [...updated.messages].reverse().find(message => message.role === 'assistant')
      if (lastAssistant) {
        if (result.response_type === 'design' && result.design) {
          saveAnnotation(current.id, lastAssistant.id, { content: designReceipt, response_type: 'design', sources: [] })
          lastAssistant.content = designReceipt
        } else if (result.sources?.length) {
          saveAnnotation(current.id, lastAssistant.id, { response_type: result.response_type, sources: result.sources })
          Object.assign(lastAssistant, { response_type: result.response_type, sources: result.sources })
        }
      }
      setCurrent(updated)
    } catch (err) {
      setError(err instanceof Error ? err.message : '请求未能完成，请稍后重试。')
      setInput(query)
    } finally { setBusy(false) }
  }

  const goToCulture = () => window.dispatchEvent(new CustomEvent('navigate-culture'))
  const goToGallery = () => window.dispatchEvent(new CustomEvent('navigate-gallery'))
  const actions = activeVersion
    ? [
        `把${activeVersion.colors ? '配色' : '主色'}调整得更轻盈一些`,
        `保留${activeVersion.cultural_elements || '主体纹样'}，优化构图`,
        `将产品材质改为更适合日常使用的材质`,
      ]
    : ['帮我设计一件苗绣文创', '我想了解蝴蝶纹', '给我一些创作灵感']

  return <main className={`studio studio-v2 ${sidebarOpen ? '' : 'sidebar-collapsed'} ${mobileChat ? 'mobile-chat-open' : ''}`}>
    <aside className="studio-left">
      <div className="studio-side-head"><span>创作空间</span><button className="icon-btn" title="新建设计" onClick={onCreate}><Plus size={17}/></button></div>
      <button className="new-project" onClick={onCreate}><Plus size={15}/> 新建设计</button>
      <div className="side-section-label">最近作品 <ChevronDown size={13}/></div>
      <div className="project-list">{projects.map(project => <button className={`project-row ${current?.id === project.id ? 'selected' : ''}`} key={project.id} onClick={() => setCurrent(project)}><span className="project-thumb">{project.current_version ? <img src={project.current_version.image_url} alt=""/> : <FileImage size={15}/>}</span><span className="project-row-text"><b>{project.title}</b><small>{project.current_version ? `V${project.current_version.version} · ${versionDate(project.updated_at)}` : '开始你的第一版'}</small></span>{current?.id === project.id && <span className="current-mark"/>}</button>)}</div>
      <div className="studio-side-links"><button onClick={goToCulture}><BookOpen size={16}/> 苗绣文化灵感 <ArrowUpRight size={13}/></button><button onClick={goToGallery}><FolderHeart size={16}/> 我的作品 <ArrowUpRight size={13}/></button></div>
      <div className="side-bottom"><div className="side-profile"><span className="avatar avatar-small">织</span><span><b>本地创作空间</b><small>作品保存在此设备</small></span></div></div>
    </aside>

    <section className="studio-canvas">
      <div className="canvas-toolbar"><button className="icon-btn collapse-btn" onClick={() => setSidebarOpen(!sidebarOpen)} aria-label="收起或展开项目栏"><Menu size={18}/></button><div className="breadcrumb"><span>创作工作台</span><ChevronRight size={13}/><b>{current?.title || '新建作品'}</b></div><div className="canvas-toolbar-right"><span className="save-indicator"><span/> 本地已保存</span><button className="icon-btn mobile-chat-toggle" onClick={() => setMobileChat(true)} aria-label="打开创作助手"><MessageCircle size={18}/></button></div></div>
      <div className="studio-mode-switch"><span>创作模式</span><button className="active">AI 智能创作</button><button onClick={() => onFree(activeVersion || undefined)}>纹样自由创作 <ArrowRight size={13}/></button></div>

      {!activeVersion ? <div className="blank-canvas-v2">
        <div className={`blank-v2-ornament ${busy ? 'is-generating' : ''}`}><span>{busy ? <LoaderCircle className="spin" size={23}/> : '织'}</span><i/><i/><i/></div>
        <span className="tiny-kicker">A CREATIVE THREAD BEGINS</span>
        <h1>从一个灵感开始，<br/><em>织就你的第一件作品。</em></h1>
        <p>{busy ? 'AI 正在处理，完成后作品会出现在画布中。' : '选一个方向，在右侧继续补充你的想法。'}</p>
        {busy ? <div className="generation-preview"><div className="skeleton-product"><span/><i/><i/></div><span className="thinking-dots"><i/><i/><i/></span><b>正在等待 AI 完成创作…</b></div> : <div className="starter-grid">{examples.map(example => <button key={example.mark} className="starter-card" onClick={() => fillAndFocus(example.query)}><span className="starter-art"><b>{example.mark}</b><i/></span><span><b>{example.title}</b><small>带入输入框，可继续编辑</small></span><ArrowUpRight size={15}/></button>)}</div>}
      </div> : <div className="design-view-v2">
        <div className="design-header-v2"><div className="work-title"><span className="eyebrow">当前作品 <i/> {current?.title || '未命名创作'}</span><h1>{activeVersion.product_name || current?.title || '未命名作品'}</h1><div className="work-meta"><span>{activeVersion.product_type || '文创设计'}</span><i/> <b>V{activeVersion.version}</b><i/> {versionDate(activeVersion.created_at)}</div></div><div className="work-actions"><button className="studio-next-action" onClick={() => onFree(activeVersion)}>自由编辑</button><button className="studio-next-action" onClick={() => onProduction(activeVersion)}>制作参考</button><span className="save-indicator"><span/> 已保存</span><a className="icon-btn download-btn" href={activeVersion.image_url} download title="下载当前版本"><ArrowDownToLine size={17}/></a></div></div>
        <div className={`artboard ${fit ? 'fit-contain' : 'fit-cover'}`}><img src={activeVersion.image_url} alt={activeVersion.product_name || 'AI 生成的设计效果图'}/><div className="artboard-tools"><button onClick={() => setFit(!fit)} title={fit ? '填满画布' : '适应画布'}><Scan size={15}/><span>{fit ? '填满画布' : '适应画布'}</span></button><button onClick={() => setShowBig(true)} title="放大预览"><Maximize2 size={15}/><span>放大查看</span></button></div>{busy && <div className="new-version-indicator"><LoaderCircle className="spin" size={15}/> 正在生成新版本，当前作品仍可查看</div>}</div>
        <div className="canvas-tabs" role="tablist" aria-label="作品信息"><button className={canvasTab === 'intro' ? 'active' : ''} onClick={() => setCanvasTab('intro')} role="tab" aria-selected={canvasTab === 'intro'}>作品介绍</button><button className={canvasTab === 'culture' ? 'active' : ''} onClick={() => setCanvasTab('culture')} role="tab" aria-selected={canvasTab === 'culture'}>文化元素</button><button className={canvasTab === 'history' ? 'active' : ''} onClick={() => setCanvasTab('history')} role="tab" aria-selected={canvasTab === 'history'}>版本历史 <span className="tab-count">{revisions.length}</span></button></div>
        <div className="canvas-tab-content">
          {canvasTab === 'intro' && <div className="intro-panel"><div className="intro-copy"><span>设计理念</span><p>{activeVersion.design_concept || '设计理念待确认'}</p></div><div className="design-tags">{activeVersion.cultural_elements && <span><i/> {activeVersion.cultural_elements}</span>}{activeVersion.colors && <span><i/> {activeVersion.colors}</span>}{activeVersion.material && <span><i/> {activeVersion.material}</span>}{activeVersion.style && <span><i/> {activeVersion.style}</span>}{!activeVersion.cultural_elements && !activeVersion.colors && !activeVersion.material && !activeVersion.style && <small>更多设计信息待 Dify 返回</small>}</div></div>}
          {canvasTab === 'culture' && <div className="culture-panel"><div className="culture-panel-icon"><BookOpen size={17}/></div><div><span>文化元素</span><p>{activeVersion.cultural_elements || '本版本暂无可确认的文化元素说明。你可以在对话中继续询问相关纹样。'}</p></div><button onClick={goToCulture}>探索来源 <ArrowUpRight size={13}/></button></div>}
          {canvasTab === 'history' && <div className="history-panel"><div className="history-list">{[...revisions].reverse().map(version => <button key={version.id || version.version} className={`history-item ${activeVersion.version === version.version ? 'active' : ''}`} onClick={() => setSelectedVersion(version)}><img src={version.image_url} alt={`版本 ${version.version} 缩略图`}/><span className="history-item-meta"><b>V{version.version} <small>{version.version === revisions.length ? '当前版本' : ''}</small></b><span>{version.modification_summary || (version.version === 1 ? '初始设计' : '设计更新')}</span><time><Clock3 size={12}/>{versionDate(version.created_at)}</time></span>{activeVersion.version === version.version && <Check size={15}/>}</button>)}</div><p className="history-note">切换版本只用于查看和下载，不会回滚 AI 对话状态。</p></div>}
        </div>
      </div>}
    </section>

    <aside className="studio-chat">
      <div className="chat-head"><div className="assistant-avatar"><Sparkles size={16}/></div><div><b>AI织梦助手</b><small>{busy ? <><span className="online-dot busy-dot"/> 正在处理</> : '与你共同完成每一次灵感创作'}</small></div><button className="icon-btn chat-close" onClick={() => setMobileChat(false)} aria-label="关闭对话"><X size={17}/></button><button className="icon-btn" title="新建设计" onClick={onCreate}><Plus size={17}/></button></div>
      <div className="chat-context">{activeVersion ? <><span className="context-thumb"><img src={activeVersion.image_url} alt=""/></span><span><small>正在修改</small><b>{activeVersion.product_name || current?.title}</b></span><span className="context-version">V{activeVersion.version}</span></> : <><span className="context-icon"><Lightbulb size={15}/></span><span><small>创作灵感</small><b>说说你想做什么</b></span></>}</div>
      <div className="chat-scroll"><div className="chat-date">今天</div>{messages.map(message => <div className={`message ${message.role}`} key={message.id}><div className="message-avatar">{message.role === 'assistant' ? <Sparkles size={13}/> : '我'}</div><div className="message-content"><div className="message-author">{message.role === 'assistant' ? '织梦助手' : '你'}</div><div className="message-bubble"><ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown></div>{message.role === 'assistant' && message.id !== 'welcome' && message.response_type !== 'design' && <span className="message-foot"><Check size={11}/> 来自 Dify Chatflow</span>}{message.role === 'assistant' && message.sources?.length ? <div className="message-sources"><span>参考来源</span>{message.sources.slice(0, 3).map((source, index) => <a key={`${source.url || source.title}-${index}`} href={source.url} target="_blank" rel="noreferrer">{source.title || source.document_name || source.dataset_name || `来源 ${index + 1}`} <ArrowUpRight size={11}/></a>)}</div> : null}</div></div>)}
        {busy && <div className="thinking"><span className="thinking-dots"><i/><i/><i/></span><span>正在构思设计方案…</span></div>}{error && <div className="chat-error"><CircleHelp size={16}/><span>{error}</span><button onClick={() => setError('')}>知道了</button></div>}<div ref={endRef}/></div>
      <div className="chat-bottom"><div className="quick-label">{activeVersion ? '继续打磨这件作品' : '选择一个起点'}</div><div className="quick-chips">{actions.map((action, index) => <button key={`${action}-${index}`} onClick={() => fillAndFocus(action)}>{action}<ArrowUpRight size={11}/></button>)}</div><form className="composer" onSubmit={send}><textarea value={input} onChange={event => setInput(event.target.value)} placeholder="输入你的灵感或修改要求…" rows={2} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send() } }}/><div className="composer-foot"><span><span className="composer-dot"/> {busy ? 'AI 正在处理中' : 'Enter 发送 · Shift + Enter 换行'}</span><button className="send-btn" disabled={busy || !input.trim()} aria-label="发送消息"><Send size={16}/></button></div></form><div className="chat-disclaimer">文化信息可查看来源，设计内容以实际生成为准。</div></div>
    </aside>
    {showBig && activeVersion && <div className="lightbox" onClick={() => setShowBig(false)}><button className="lightbox-close" onClick={() => setShowBig(false)} aria-label="关闭大图"><X/></button><img src={activeVersion.image_url} alt={activeVersion.product_name}/></div>}
  </main>
}
