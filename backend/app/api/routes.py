import base64
import binascii
import json
import struct
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session
from ..core.config import settings
from ..core.database import get_db
from ..models.entities import DesignVersion, EditableDesign, Message, ProductionPlan, Project, UserAsset, now_utc
from ..schemas.api import ChatRequest, EditableDesignSave, ProductionPlanSave, ProjectCreate
from ..services.dify_service import DifyService
from ..services.culture_data import CULTURE_ITEMS, find_culture_item, search_culture_items
from ..services.design_assets import ASSETS, ASSET_IDS

router = APIRouter(prefix="/api")
dify = DifyService()


def version_json(item: DesignVersion):
    extracted = {}
    if item.raw_output:
        try:
            extracted = dify.parse(json.loads(item.raw_output)).get("fields", {})
        except (ValueError, TypeError):
            pass
    value = lambda key: getattr(item, key) or extracted.get(key, "")
    return {"id":item.id,"project_id":item.project_id,"version":item.version_number,"product_name":value("product_name"),"product_type":value("product_type"),"design_concept":value("design_concept"),"cultural_elements":value("cultural_elements"),"colors":value("colors"),"material":value("material"),"style":value("style"),"modification_summary":value("modification_summary"),"image_url":f"/api/images/{item.project_id}/{Path(item.image_path).name}","created_at":item.created_at.isoformat() if item.created_at else ""}


def project_json(item: Project):
    versions = sorted(item.versions, key=lambda v: v.version_number)
    return {"id":item.id,"title":item.title,"conversation_id":item.conversation_id,"created_at":item.created_at.isoformat() if item.created_at else "","updated_at":item.updated_at.isoformat() if item.updated_at else "","versions":[version_json(v) for v in versions],"current_version":version_json(versions[-1]) if versions else None,"messages":[{"id":m.id,"role":m.role,"content":m.content,"created_at":m.created_at.isoformat() if m.created_at else ""} for m in item.messages],"editable_design":editable_json(item.editable_design) if item.editable_design else None,"production_plan_count":len(item.production_plans)}


def editable_json(item: EditableDesign):
    return {"id":item.id,"project_id":item.project_id,"template_id":item.template_id,"canvas_data":json.loads(item.canvas_data),"preview_url":f"/api/projects/{item.project_id}/editable-preview" if item.preview_path else None,"reference_version_id":item.reference_version_id,"updated_at":item.updated_at.isoformat() if item.updated_at else ""}


def cost_summary(data: dict):
    quantity = data["quantity"]
    rows = data["materials"]
    missing = [row["name"] for row in rows if row["unit_price"] is None]
    if not rows:
        missing.append("物料清单")
    material_known = sum(row["quantity_per_unit"] * quantity * row["unit_price"] for row in rows if row["unit_price"] is not None)
    process_cost = data["process_unit_cost"] * quantity if data["process_unit_cost"] is not None else None
    if process_cost is None:
        missing.append("工艺单价")
    known_total = material_known + (process_cost or 0) + data["other_cost"]
    return {"material_known":round(material_known, 2),"process_cost":round(process_cost, 2) if process_cost is not None else None,"known_total":round(known_total, 2),"total":round(known_total, 2) if not missing else None,"unit_total":round(known_total / quantity, 2) if not missing else None,"missing_prices":missing}


def plan_json(item: ProductionPlan):
    data = json.loads(item.plan_data)
    return {"id":item.id,"project_id":item.project_id,"source_type":item.source_type,"source_id":item.source_id,"source_revision":item.source_revision,"product_type":item.product_type,"data":data,"cost":cost_summary(data),"created_at":item.created_at.isoformat() if item.created_at else "","updated_at":item.updated_at.isoformat() if item.updated_at else ""}


def require_project(db: Session, project_id: str):
    item = db.get(Project, project_id)
    if not item:
        raise HTTPException(404, "作品不存在或已删除。")
    return item


def validate_plan_source(db: Session, project_id: str, payload: ProductionPlanSave):
    if payload.source_type == "ai":
        source = db.get(DesignVersion, payload.source_id)
        if not source or source.project_id != project_id:
            raise HTTPException(422, "所选 AI 作品版本不存在。")
    else:
        source = db.get(EditableDesign, payload.source_id)
        if not source or source.project_id != project_id:
            raise HTTPException(422, "所选自由创作工程不存在。")


def user_asset_json(item: UserAsset):
    return {"id":item.id,"culture_item_id":None,"name":item.name,"category":"我的素材","path":f"/api/projects/{item.project_id}/assets/{item.id}/file","asset_type":"png","recolorable":False,"source":"用户上传的本地 PNG 图像","license_status":"user_provided_unverified"}


@router.get("/health")
def health():
    return {"status":"ok","dify_configured":dify.configured(),"dify_base_url":settings.dify_base_url if dify.configured() else None}


@router.get("/culture")
def culture():
    return CULTURE_ITEMS


@router.get("/culture/items")
def culture_items(
    q: str = Query(default="", max_length=120),
    item_type: str = Query(default="", alias="type", max_length=32),
    category: str = Query(default="", max_length=64),
    region: str = Query(default="", max_length=120),
):
    return search_culture_items(q=q, item_type=item_type, category=category, region=region)


@router.get("/culture/items/{item_id}")
def culture_item(item_id: str):
    item = find_culture_item(item_id)
    if not item:
        raise HTTPException(404, "文化资料不存在。")
    return item


@router.get("/culture/assets")
def culture_assets():
    return ASSETS


@router.get("/projects/{project_id}/assets")
def list_user_assets(project_id: str, db: Session = Depends(get_db)):
    require_project(db, project_id)
    return [user_asset_json(item) for item in db.scalars(select(UserAsset).where(UserAsset.project_id == project_id).order_by(UserAsset.created_at.desc())).all()]


@router.post("/projects/{project_id}/assets")
async def upload_user_asset(project_id: str, file: UploadFile = File(...), name: str = Form(default="我的图片"), db: Session = Depends(get_db)):
    project = require_project(db, project_id)
    if file.content_type != "image/png":
        raise HTTPException(422, "目前仅支持 PNG 图片素材。")
    content = await file.read(3_000_001)
    if len(content) > 3_000_000 or len(content) < 33 or content[:8] != b"\x89PNG\r\n\x1a\n" or content[12:16] != b"IHDR":
        raise HTTPException(422, "PNG 文件无效或超过 3 MB。")
    width, height = struct.unpack(">II", content[16:24])
    if not (16 <= width <= 3000 and 16 <= height <= 3000):
        raise HTTPException(422, "PNG 尺寸需为 16 至 3000 像素。")
    asset_id = str(uuid4())
    folder = Path(settings.storage_dir).resolve() / project_id / "assets"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{asset_id}.png"
    path.write_bytes(content)
    item = UserAsset(id=asset_id, project_id=project_id, name=name.strip()[:100] or "我的图片", path=str(path))
    db.add(item)
    project.updated_at = now_utc()
    db.commit()
    return user_asset_json(item)


@router.get("/projects/{project_id}/assets/{asset_id}/file")
def get_user_asset_file(project_id: str, asset_id: str, db: Session = Depends(get_db)):
    require_project(db, project_id)
    item = db.get(UserAsset, asset_id)
    if not item or item.project_id != project_id:
        raise HTTPException(404, "素材不存在。")
    expected = (Path(settings.storage_dir).resolve() / project_id / "assets" / f"{asset_id}.png").resolve()
    if Path(item.path).resolve() != expected or not expected.is_file():
        raise HTTPException(404, "素材不存在。")
    return FileResponse(expected, media_type="image/png")


@router.get("/projects/{project_id}/editable-design")
def get_editable_design(project_id: str, db: Session = Depends(get_db)):
    project = require_project(db, project_id)
    if not project.editable_design:
        raise HTTPException(404, "此作品还没有自由创作工程。")
    return editable_json(project.editable_design)


@router.put("/projects/{project_id}/editable-design")
def save_editable_design(project_id: str, payload: EditableDesignSave, db: Session = Depends(get_db)):
    project = require_project(db, project_id)
    user_asset_ids = set(db.scalars(select(UserAsset.id).where(UserAsset.project_id == project_id)).all())
    unknown = {layer.asset_id for layer in payload.layers} - ASSET_IDS - user_asset_ids
    if unknown:
        raise HTTPException(422, f"未知素材：{', '.join(sorted(unknown))}")
    if payload.reference_version_id:
        reference = db.get(DesignVersion, payload.reference_version_id)
        if not reference or reference.project_id != project_id:
            raise HTTPException(422, "AI 参考版本不属于当前作品。")
    preview = None
    if payload.preview_data_url:
        prefix = "data:image/png;base64,"
        if not payload.preview_data_url.startswith(prefix):
            raise HTTPException(422, "预览图必须是 PNG。")
        try:
            preview = base64.b64decode(payload.preview_data_url[len(prefix):], validate=True)
        except (ValueError, binascii.Error):
            raise HTTPException(422, "预览图编码无效。") from None
        if len(preview) > 3_750_000 or not preview.startswith(b"\x89PNG\r\n\x1a\n"):
            raise HTTPException(422, "预览图不是受支持的 PNG，或文件过大。")
    item = project.editable_design
    if not item:
        item = EditableDesign(id=str(uuid4()), project_id=project_id, template_id=payload.template_id, canvas_data="{}")
        db.add(item)
    item.template_id = payload.template_id
    item.canvas_data = json.dumps(payload.model_dump(exclude={"preview_data_url"}), ensure_ascii=False)
    item.reference_version_id = payload.reference_version_id
    item.updated_at = now_utc()
    if preview is not None:
        folder = Path(settings.storage_dir).resolve() / project_id
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / "editable-preview.png"
        temp_path = folder / "editable-preview.tmp"
        temp_path.write_bytes(preview)
        temp_path.replace(path)
        item.preview_path = str(path)
    project.updated_at = now_utc()
    db.commit()
    db.refresh(item)
    return editable_json(item)


@router.get("/projects/{project_id}/editable-preview")
def get_editable_preview(project_id: str, db: Session = Depends(get_db)):
    project = require_project(db, project_id)
    item = project.editable_design
    if not item or not item.preview_path:
        raise HTTPException(404, "预览图不存在。")
    expected = (Path(settings.storage_dir).resolve() / project_id / "editable-preview.png").resolve()
    if Path(item.preview_path).resolve() != expected or not expected.is_file():
        raise HTTPException(404, "预览图不存在。")
    return FileResponse(expected, media_type="image/png")


@router.get("/projects/{project_id}/production-plans")
def list_production_plans(project_id: str, source_type: str = "", source_id: str = "", db: Session = Depends(get_db)):
    require_project(db, project_id)
    stmt = select(ProductionPlan).where(ProductionPlan.project_id == project_id)
    if source_type:
        stmt = stmt.where(ProductionPlan.source_type == source_type)
    if source_id:
        stmt = stmt.where(ProductionPlan.source_id == source_id)
    return [plan_json(item) for item in db.scalars(stmt.order_by(ProductionPlan.updated_at.desc())).all()]


@router.post("/projects/{project_id}/production-plans")
def create_production_plan(project_id: str, payload: ProductionPlanSave, db: Session = Depends(get_db)):
    project = require_project(db, project_id)
    validate_plan_source(db, project_id, payload)
    item = ProductionPlan(id=str(uuid4()), project_id=project_id, source_type=payload.source_type, source_id=payload.source_id, source_revision=payload.source_revision, product_type=payload.product_type, plan_data=payload.model_dump_json())
    db.add(item)
    project.updated_at = now_utc()
    db.commit()
    db.refresh(item)
    return plan_json(item)


@router.put("/projects/{project_id}/production-plans/{plan_id}")
def update_production_plan(project_id: str, plan_id: str, payload: ProductionPlanSave, db: Session = Depends(get_db)):
    project = require_project(db, project_id)
    item = db.get(ProductionPlan, plan_id)
    if not item or item.project_id != project_id:
        raise HTTPException(404, "制作方案不存在。")
    if item.source_type != payload.source_type or item.source_id != payload.source_id or item.source_revision != payload.source_revision:
        raise HTTPException(422, "制作方案绑定的作品版本不可更改，请另存新方案。")
    validate_plan_source(db, project_id, payload)
    item.product_type = payload.product_type
    item.plan_data = payload.model_dump_json()
    item.updated_at = now_utc()
    project.updated_at = now_utc()
    db.commit()
    db.refresh(item)
    return plan_json(item)


@router.get("/projects")
def list_projects(db: Session = Depends(get_db)):
    projects = db.scalars(select(Project).order_by(Project.updated_at.desc())).all()
    return [project_json(p) for p in projects]


@router.post("/projects")
def create_project(payload: ProjectCreate, db: Session = Depends(get_db)):
    item = Project(id=str(uuid4()), title=payload.title.strip() or "未命名创作")
    db.add(item)
    db.commit()
    db.refresh(item)
    return project_json(item)


@router.get("/projects/{project_id}")
def get_project(project_id: str, db: Session = Depends(get_db)):
    item = db.get(Project, project_id)
    if not item:
        raise HTTPException(404, "作品不存在或已删除。")
    return project_json(item)


@router.delete("/projects/{project_id}")
def delete_project(project_id: str, db: Session = Depends(get_db)):
    item = db.get(Project, project_id)
    if not item:
        raise HTTPException(404, "作品不存在或已删除。")
    db.delete(item)
    db.commit()
    folder = (Path(settings.storage_dir).resolve() / project_id).resolve()
    root = Path(settings.storage_dir).resolve()
    if folder.parent == root and folder.exists():
        import shutil
        shutil.rmtree(folder)
    return {"status":"deleted"}


@router.get("/projects/{project_id}/versions")
def list_versions(project_id: str, db: Session = Depends(get_db)):
    if not db.get(Project, project_id):
        raise HTTPException(404, "作品不存在或已删除。")
    versions = db.scalars(select(DesignVersion).where(DesignVersion.project_id == project_id).order_by(DesignVersion.version_number)).all()
    return [version_json(v) for v in versions]


@router.get("/images/{project_id}/{filename}")
def get_image(project_id: str, filename: str, db: Session = Depends(get_db)):
    if not db.get(Project, project_id) or Path(filename).name != filename:
        raise HTTPException(404, "图片不存在。")
    root = Path(settings.storage_dir).resolve()
    path = (root / project_id / filename).resolve()
    if path.parent.parent != root or not path.is_file():
        raise HTTPException(404, "图片不存在。")
    return FileResponse(path)


@router.post("/projects/{project_id}/chat")
async def send_message(project_id: str, payload: ChatRequest, db: Session = Depends(get_db)):
    item = db.get(Project, project_id)
    if not item:
        raise HTTPException(404, "作品不存在或已删除。")
    query = payload.query.strip()
    if not query:
        raise HTTPException(422, "请输入创作需求。")
    user_message = Message(id=str(uuid4()), project_id=item.id, role="user", content=query)
    db.add(user_message)
    db.commit()
    raw = await dify.chat(query, item.conversation_id, user_id=f"local-{item.id}")
    # Preserve Dify's conversation even if a returned image subsequently expires
    # or cannot be downloaded, so the next edit remains in the same chatflow.
    conversation_id = raw.get("conversation_id") or item.conversation_id
    if conversation_id:
        item.conversation_id = str(conversation_id)
        db.add(item)
        db.commit()
    parsed = dify.parse(raw, query=query)
    image_path = None
    design = None
    answer = parsed["answer"]
    if parsed["response_type"] == "design" and parsed["images"]:
        version_number = max((v.version_number for v in item.versions), default=0) + 1
        image_path = await dify.save_image(parsed["images"][0]["url"], item.id, f"v{version_number}")
        fields = parsed["fields"]
        version = DesignVersion(id=str(uuid4()), project_id=item.id, version_number=version_number,
            product_name=fields.get("product_name", ""), product_type=fields.get("product_type", ""),
            design_concept=fields.get("design_concept", ""), cultural_elements=fields.get("cultural_elements", ""),
            colors=fields.get("colors", ""), material=fields.get("material", ""), style=fields.get("style", ""),
            modification_summary=fields.get("modification_summary", ""), image_path=image_path,
            raw_output=json.dumps(raw, ensure_ascii=False, default=str))
        db.add(version)
        if version_number == 1 and fields.get("product_name"):
            item.title = fields["product_name"]
        item.updated_at = datetime.now(timezone.utc)
        db.add(item)
        db.commit()
        db.refresh(version)
        design = {"project_id":item.id,"version":version_number,"product_name":version.product_name,"product_type":version.product_type,"design_concept":version.design_concept,"cultural_elements":version.cultural_elements,"colors":version.colors,"material":version.material,"style":version.style,"image_url":f"/api/images/{item.id}/{Path(image_path).name}","image_status":"success","modification_summary":version.modification_summary,"created_at":version.created_at.isoformat() if version.created_at else ""}
        answer = "已完成这一版设计，效果图和设计信息已展示在中央画布。你可以继续修改配色、纹样或布局。"
    elif parsed["images"]:
        # Knowledge and guidance replies may also contain images. Save them locally
        # so the browser never interprets a Dify /files path as a frontend route.
        replacements = {}
        markdown_images = set()
        for image in parsed["images"]:
            try:
                local_path = await dify.save_image(image["url"], item.id, f"chat_{uuid4().hex[:16]}")
                local_url = f"/api/images/{item.id}/{Path(local_path).name}"
                replacements[image["url"]] = local_url
                if image.get("markdown"):
                    markdown_images.add(image["url"])
                    replacement = f"![{image.get('alt') or 'AI 返回的图片'}]({local_url})"
                    answer = answer.replace(image["markdown"], replacement)
            except HTTPException:
                if image.get("markdown"):
                    markdown_images.add(image["url"])
                    alt = image.get("alt") or "图片"
                    answer = answer.replace(image["markdown"], f"（{alt}暂时无法加载）")
        extra_images = [url for url in replacements if url not in markdown_images]
        if extra_images:
            answer = answer.rstrip() + "\n\n" + "\n".join(
                f"![AI 返回的图片]({replacements[url]})" for url in extra_images[:4]
            )
    db.add(Message(id=str(uuid4()), project_id=item.id, role="assistant", content=answer, dify_message_id=raw.get("message_id")))
    item.updated_at = datetime.now(timezone.utc)
    db.commit()
    return {"conversation_id":item.conversation_id,"message_id":raw.get("message_id"),"response_type":parsed["response_type"],"message":answer,"design":design,"sources":parsed["sources"],"suggested_replies":["调整配色","更换产品材质","优化纹样布局"] if design else [],"status":"success"}
