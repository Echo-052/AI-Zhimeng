export type Design = { id?: string; project_id: string; version: number; product_name: string; product_type: string; design_concept: string; cultural_elements: string; colors: string; material: string; style: string; modification_summary: string; image_url: string; created_at: string }
export type Message = { id: string; role: 'user' | 'assistant'; content: string; created_at?: string; response_type?: string; sources?: { title?: string; document_name?: string; dataset_name?: string; url?: string; content?: string }[] }
export type Project = { id: string; title: string; created_at: string; updated_at: string; versions: Design[]; current_version: Design | null; messages: Message[]; editable_design: EditableDesign | null; production_plan_count: number }
export type CultureItem = {
  id: string; source_id: string; name: string; type: 'pattern' | 'craft' | 'context'; category: string; category_label: string
  display_category: string; subcategory: string; region: string; description: string; visual_characteristics: string
  cultural_background: string; traditional_usage: string; modern_design_ideas: string[]; related_items: string[]
  image_url: string | null; image_source: string; image_license: string
  sources: { title: string; url: string }[]; verification_status: string; record_title: string
}
export type CultureCard = CultureItem
export type CultureAsset = { id: string; culture_item_id: string | null; name: string; category: string; path: string; asset_type: 'svg' | 'png' | 'jpg'; recolorable: boolean; source: string; source_url?: string; license_status: string; crop?: { x: number; y: number; w: number; h: number; image_width: number; image_height: number } }
export type EditorLayer = { id: string; asset_id: string; x: number; y: number; width: number; height: number; rotation: number; opacity: number; color: string }
export type CanvasData = { template_id: 'tote' | 'scarf' | 'bookmark'; canvas_width: 1000; canvas_height: 1000; layers: EditorLayer[]; reference_version_id: string | null }
export type EditableDesign = { id: string; project_id: string; template_id: CanvasData['template_id']; canvas_data: CanvasData; preview_url: string | null; reference_version_id: string | null; updated_at: string }
export type MaterialRow = { id: string; name: string; specification: string; quantity_per_unit: number; unit: string; unit_price: number | null }
export type ProductType = CanvasData['template_id']
export type ProductionPlanData = { source_type: 'ai' | 'free'; source_id: string; source_revision: string; product_type: ProductType; dimensions: Record<string, number>; material_type: string; lining: boolean; edge_finish: string; surface_finish: string; process_type: 'hand_embroidery' | 'machine_embroidery' | 'patch' | 'digital_print' | 'metal_cut' | 'other'; quantity: number; materials: MaterialRow[]; process_unit_cost: number | null; other_cost: number; notes: string }
export type ProductionPlan = { id: string; project_id: string; source_type: 'ai' | 'free'; source_id: string; source_revision: string; product_type: ProductType; data: ProductionPlanData; cost: { material_known: number; process_cost: number | null; known_total: number; total: number | null; unit_total: number | null; missing_prices: string[] }; created_at: string; updated_at: string }
const base = ''
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${base}/api${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) { const detail = body?.detail; throw new Error(typeof detail === 'string' ? detail : detail?.message || '请求未能完成，请稍后重试。') }
  return body as T
}
export const api = {
  health: () => request<{ status: string; dify_configured: boolean }>('/health'),
  projects: () => request<Project[]>('/projects'),
  project: (id: string) => request<Project>(`/projects/${id}`),
  createProject: (title = '未命名创作') => request<Project>('/projects', { method: 'POST', body: JSON.stringify({ title }) }),
  deleteProject: (id: string) => request(`/projects/${id}`, { method: 'DELETE' }),
  chat: (id: string, query: string) => request<{ response_type: string; message: string; design: Design | null; sources: { title?: string; document_name?: string; dataset_name?: string; url?: string; content?: string }[]; suggested_replies: string[] }>(`/projects/${id}/chat`, { method: 'POST', body: JSON.stringify({ query }) }),
  culture: () => request<CultureItem[]>('/culture/items'),
  cultureItem: (id: string) => request<CultureItem>(`/culture/items/${encodeURIComponent(id)}`),
  cultureAssets: () => request<CultureAsset[]>('/culture/assets'),
  userAssets: (projectId: string) => request<CultureAsset[]>(`/projects/${projectId}/assets`),
  uploadUserAsset: async (projectId: string, file: File) => {
    const data = new FormData(); data.append('file', file); data.append('name', file.name.replace(/\.png$/i, ''))
    const response = await fetch(`/api/projects/${projectId}/assets`, { method: 'POST', body: data })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : '素材上传失败。')
    return body as CultureAsset
  },
  editableDesign: (projectId: string) => request<EditableDesign>(`/projects/${projectId}/editable-design`),
  saveEditableDesign: (projectId: string, data: CanvasData & { preview_data_url?: string }) => request<EditableDesign>(`/projects/${projectId}/editable-design`, { method: 'PUT', body: JSON.stringify(data) }),
  productionPlans: (projectId: string, sourceType: 'ai' | 'free', sourceId: string) => request<ProductionPlan[]>(`/projects/${projectId}/production-plans?source_type=${sourceType}&source_id=${encodeURIComponent(sourceId)}`),
  createProductionPlan: (projectId: string, data: ProductionPlanData) => request<ProductionPlan>(`/projects/${projectId}/production-plans`, { method: 'POST', body: JSON.stringify(data) }),
  updateProductionPlan: (projectId: string, planId: string, data: ProductionPlanData) => request<ProductionPlan>(`/projects/${projectId}/production-plans/${planId}`, { method: 'PUT', body: JSON.stringify(data) }),
}
