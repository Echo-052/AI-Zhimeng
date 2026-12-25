from typing import Literal
from pydantic import BaseModel, Field, field_validator, model_validator


class ProjectCreate(BaseModel):
    title: str = Field(default="未命名创作", min_length=1, max_length=160)


class ChatRequest(BaseModel):
    query: str = Field(min_length=1, max_length=4000)


class DesignData(BaseModel):
    project_id: str
    version: int
    product_name: str = ""
    product_type: str = ""
    design_concept: str = ""
    cultural_elements: str = ""
    colors: str = ""
    material: str = ""
    style: str = ""
    image_url: str = ""
    image_status: str = "success"
    modification_summary: str = ""
    created_at: str = ""


class ChatResponse(BaseModel):
    conversation_id: str | None = None
    message_id: str | None = None
    response_type: str
    message: str
    design: DesignData | None = None
    sources: list[dict] = []
    suggested_replies: list[str] = []
    status: str = "success"


class EditorLayer(BaseModel):
    id: str = Field(min_length=1, max_length=60)
    asset_id: str = Field(min_length=1, max_length=60)
    x: float = Field(ge=0, le=1000)
    y: float = Field(ge=0, le=1000)
    width: float = Field(gt=0, le=1000)
    height: float = Field(gt=0, le=1000)
    rotation: float = Field(ge=-360, le=360)
    opacity: float = Field(ge=0, le=1)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")


class EditableDesignSave(BaseModel):
    template_id: Literal["tote", "scarf", "bookmark"]
    canvas_width: Literal[1000] = 1000
    canvas_height: Literal[1000] = 1000
    layers: list[EditorLayer] = Field(default_factory=list, max_length=60)
    reference_version_id: str | None = Field(default=None, max_length=36)
    preview_data_url: str | None = Field(default=None, max_length=5_000_000)

    @field_validator("layers")
    @classmethod
    def unique_layer_ids(cls, layers):
        if len({layer.id for layer in layers}) != len(layers):
            raise ValueError("图层 ID 不可重复")
        return layers


class MaterialRow(BaseModel):
    id: str = Field(min_length=1, max_length=60)
    name: str = Field(min_length=1, max_length=100)
    specification: str = Field(default="", max_length=160)
    quantity_per_unit: float = Field(gt=0, le=100000)
    unit: str = Field(min_length=1, max_length=30)
    unit_price: float | None = Field(default=None, ge=0, le=10000000)


class ProductionPlanSave(BaseModel):
    source_type: Literal["ai", "free"]
    source_id: str = Field(min_length=1, max_length=36)
    source_revision: str = Field(min_length=1, max_length=64)
    product_type: Literal["tote", "scarf", "bookmark"]
    dimensions: dict[str, float]
    material_type: str = Field(min_length=1, max_length=100)
    lining: bool = False
    edge_finish: str = Field(default="", max_length=100)
    surface_finish: str = Field(default="", max_length=100)
    process_type: Literal["hand_embroidery", "machine_embroidery", "patch", "digital_print", "metal_cut", "other"]
    quantity: int = Field(ge=1, le=100000)
    materials: list[MaterialRow] = Field(default_factory=list, max_length=50)
    process_unit_cost: float | None = Field(default=None, ge=0, le=10000000)
    other_cost: float = Field(default=0, ge=0, le=10000000)
    notes: str = Field(default="", max_length=3000)

    @model_validator(mode="after")
    def validate_product(self):
        expected = {"tote": {"width", "height"}, "scarf": {"side"}, "bookmark": {"width", "height", "thickness"}}[self.product_type]
        allowed = expected | ({"gusset"} if self.product_type == "tote" else set())
        if not expected.issubset(self.dimensions) or set(self.dimensions) - allowed:
            raise ValueError("产品尺寸字段不符合所选模板")
        if any(value <= 0 or value > 1000 for value in self.dimensions.values()):
            raise ValueError("尺寸必须大于 0 且不超过 1000 厘米")
        if self.process_type == "metal_cut" and not (self.product_type == "bookmark" and self.material_type == "金属"):
            raise ValueError("金属镂空仅适用于金属书签")
        if self.product_type != "bookmark" and self.material_type == "金属":
            raise ValueError("当前产品模板不支持金属主体")
        return self
