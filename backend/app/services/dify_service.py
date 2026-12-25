"""Dify chat parsing and bounded image retrieval for AI design replies."""

import base64
import binascii
import json
import re
from pathlib import Path
from urllib.parse import urljoin, urlparse
from uuid import uuid4

import httpx
from fastapi import HTTPException

from ..core.config import settings


IMAGE_MIME_EXTENSIONS = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
IMAGE_MAGIC = (
    (b"\x89PNG\r\n\x1a\n", "image/png"),
    (b"\xff\xd8\xff", "image/jpeg"),
    (b"GIF87a", "image/gif"),
    (b"GIF89a", "image/gif"),
)
IMAGE_KEYS = {"image", "images", "image_url", "image_urls", "generated_image", "图片", "效果图", "作品图", "preview_image"}
URL_KEYS = {"url", "remote_url", "download_url", "file_url", "preview_url"}
FILE_ID_KEYS = {"upload_file_id", "file_id"}
FIELD_ALIASES = {
    "product_name": ("product_name", "产品名称", "作品名称"),
    "product_type": ("product_type", "产品类型"),
    "design_concept": ("design_concept", "concept", "设计理念", "设计思路"),
    "cultural_elements": ("cultural_elements", "cultural_element", "文化元素", "纹样元素"),
    "colors": ("colors", "color", "配色", "色彩"),
    "material": ("material", "材质", "材料"),
    "style": ("style", "风格", "设计风格"),
    "modification_summary": ("modification_summary", "change_summary", "修改摘要", "本次修改"),
}
FIELD_NAMES = {alias.lower(): key for key, aliases in FIELD_ALIASES.items() for alias in aliases}
MARKDOWN_IMAGE_RE = re.compile(r"!\[([^\]]*)\]\(([^)]+)\)")
MAX_IMAGE_BYTES = 15 * 1024 * 1024


def _walk(value):
    if isinstance(value, dict):
        yield value
        for child in value.values():
            yield from _walk(child)
    elif isinstance(value, list):
        for child in value:
            yield from _walk(child)


def _text(value):
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return str(value)
    if isinstance(value, list):
        return "、".join(filter(None, (_text(item) for item in value)))
    if isinstance(value, dict):
        for key in ("text", "value", "answer", "content", "output"):
            text = _text(value.get(key))
            if text:
                return text
    return ""


def _origin(url: str):
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return None
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    return parsed.scheme.lower(), parsed.hostname.lower(), port


def _resolve_image_ref(reference: str):
    reference = reference.strip().strip("<>")
    if reference.lower().startswith("data:image/"):
        return reference
    base = settings.dify_base_url.strip().rstrip("/")
    base_parts = urlparse(base)
    if base_parts.scheme not in ("http", "https") or not base_parts.netloc:
        return ""
    if reference.startswith("//"):
        return f"{base_parts.scheme}:{reference}"
    if reference.startswith("/files/"):
        # Dify file routes are rooted at the service origin, not under /v1.
        return urljoin(f"{base_parts.scheme}://{base_parts.netloc}/", reference)
    if reference.startswith("files/"):
        return urljoin(f"{base_parts.scheme}://{base_parts.netloc}/", f"/{reference}")
    return urljoin(f"{base}/", reference)


def _markdown_images(answer: str):
    images = []
    for match in MARKDOWN_IMAGE_RE.finditer(answer):
        destination = match.group(2).strip()
        if destination.startswith("<") and ">" in destination:
            destination = destination[1:destination.index(">")]
        else:
            destination = re.split(r"\s+['\"]", destination, maxsplit=1)[0].rstrip("'")
        resolved = _resolve_image_ref(destination)
        if resolved:
            images.append({"url": resolved, "alt": match.group(1).strip(), "markdown": match.group(0)})
    return images


def _json_from_answer(answer: str):
    candidate = answer.strip()
    if candidate.startswith("```"):
        candidate = re.sub(r"^```(?:json)?\s*|\s*```$", "", candidate, flags=re.IGNORECASE)
    if not candidate.startswith(("{", "[")):
        return None
    try:
        value = json.loads(candidate)
        return value if isinstance(value, (dict, list)) else None
    except (ValueError, TypeError):
        return None


def _fields_from_values(*roots):
    fields = {}
    for root in roots:
        for item in _walk(root):
            for name, value in item.items():
                key = FIELD_NAMES.get(str(name).strip().lower())
                text = _text(value)
                if key and text and key not in fields:
                    fields[key] = text[:4000]
    return fields


def _fields_from_labeled_text(answer: str):
    fields = {}
    active_key = None
    product_title_words = re.compile(r"帆布|托特|背包|手提包|布包|书签|丝巾|围巾|挂件|刺绣|文创|杯垫|零钱包|饰品|首饰|服饰|抱枕|靠垫|收纳袋|手机壳")
    for line in answer.splitlines():
        original = line.strip()
        plain = original.replace("**", "").replace("__", "").strip()
        plain = re.sub(r"^\s*(?:[-*+]\s+|#{1,6}\s*)", "", plain)
        if not plain:
            continue
        match = re.match(r"^([^:：]{1,40})\s*[:：]\s*(.*)$", plain)
        if match:
            key = FIELD_NAMES.get(match.group(1).strip().lower())
            value = match.group(2).strip().strip("`*_ ")
            if key:
                active_key = key
                if value:
                    fields.setdefault(key, value[:4000])
                continue
            active_key = None
            continue
        heading_text = plain.strip(" :：#")
        heading_key = FIELD_NAMES.get(heading_text.lower())
        if heading_key and (original.startswith("#") or original.startswith("*") or len(plain) <= 40):
            active_key = heading_key
            continue
        if active_key:
            fields[active_key] = (fields.get(active_key, "") + ("\n" if fields.get(active_key) else "") + plain).strip()[:4000]
            continue
        # Dify commonly emits a standalone bold product title before labeled details.
        title = heading_text.strip()
        if "product_name" not in fields and original.startswith("**") and original.endswith("**") and product_title_words.search(title):
            if title.startswith("「") and "」" in title:
                title = title[1:].replace("」", "", 1)
            else:
                title = title.strip("「」『』\"'“”")
            fields["product_name"] = title[:4000]
    return fields


def _image_candidates(raw, answer_json, answer: str):
    markdown = _markdown_images(answer)
    candidates = list(markdown)

    def add(reference, alt=""):
        if not isinstance(reference, str):
            return
        resolved = _resolve_image_ref(reference)
        if resolved and not any(candidate["url"] == resolved for candidate in candidates):
            candidates.append({"url": resolved, "alt": alt})

    def visit(value, image_context=False):
        if isinstance(value, str):
            if image_context:
                add(value)
            return
        if isinstance(value, list):
            for entry in value:
                visit(entry, image_context)
            return
        if not isinstance(value, dict):
            return
        kind = str(value.get("type", "")).lower()
        mime = str(value.get("mime_type") or value.get("content_type") or value.get("file_type") or "").lower()
        filename = str(value.get("filename") or value.get("name") or "").lower()
        image_filename = filename.endswith((".png", ".jpg", ".jpeg", ".webp", ".gif"))
        is_image = image_context or kind == "image" or kind.startswith("image/") or mime.startswith("image/") or image_filename
        for key, child in value.items():
            normalized_key = str(key).strip().lower()
            if normalized_key in IMAGE_KEYS:
                visit(child, True)
            elif normalized_key in URL_KEYS and is_image:
                visit(child, True)
            elif normalized_key in FILE_ID_KEYS and is_image and isinstance(child, str) and child.strip():
                add(f"/files/{child.strip()}/file-preview", str(value.get("filename") or ""))
            elif normalized_key in {"files", "outputs", "data", "result", "artifacts"}:
                visit(child, is_image)
            elif is_image and isinstance(child, (dict, list)):
                visit(child, True)

    # Dify Chatflow blocking responses may expose files separately from answer/outputs.
    visit(raw.get("files"))
    visit(raw.get("outputs"))
    visit(answer_json)
    return candidates


def _explicit_response_type(raw):
    for root in (raw.get("outputs"), raw):
        for item in _walk(root):
            for key in ("response_type", "result_type", "task_type"):
                value = str(item.get(key, "")).strip().lower()
                if value in {"design", "knowledge", "guidance"}:
                    return value
    return ""


class DifyService:
    @staticmethod
    def configured():
        return bool(settings.dify_api_key.strip())

    async def chat(self, query: str, conversation_id: str | None, user_id: str):
        if not self.configured():
            raise HTTPException(status_code=503, detail={"code": "dify_not_configured", "message": "AI 尚未连接。请在 backend/.env 中填写 DIFY_API_KEY 并重启后端。作品和文化探索仍可使用。"})
        base = settings.dify_base_url.strip().rstrip("/")
        if not base.startswith(("http://", "https://")):
            raise HTTPException(status_code=503, detail="DIFY_BASE_URL 必须是 http:// 或 https:// 地址")
        payload = {"inputs": {}, "query": query, "response_mode": "blocking", "user": user_id}
        if conversation_id:
            payload["conversation_id"] = conversation_id
        try:
            async with httpx.AsyncClient(timeout=settings.dify_timeout_seconds, follow_redirects=False) as client:
                response = await client.post(f"{base}/chat-messages", json=payload, headers={"Authorization": f"Bearer {settings.dify_api_key.strip()}", "Content-Type": "application/json"})
        except httpx.TimeoutException as exc:
            raise HTTPException(status_code=504, detail="AI 创作等待超时。为避免重复生成，请先确认 Dify 是否仍在执行，再决定是否重试。") from exc
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail="无法连接 Dify，请检查后端网络和 DIFY_BASE_URL。") from exc
        if response.status_code >= 400:
            detail = "Dify 请求失败，请检查 API 地址、密钥和 Chatflow 发布状态。"
            try:
                detail = response.json().get("message") or response.json().get("code") or detail
            except (ValueError, AttributeError):
                pass
            raise HTTPException(status_code=502, detail=str(detail))
        try:
            result = response.json()
            if not isinstance(result, dict):
                raise ValueError("Dify result must be an object")
            return result
        except ValueError as exc:
            raise HTTPException(status_code=502, detail="Dify 返回了无法识别的数据格式。") from exc

    @staticmethod
    def parse(raw: dict, query: str = ""):
        raw = raw if isinstance(raw, dict) else {}
        outputs = raw.get("outputs") if isinstance(raw.get("outputs"), (dict, list)) else {}
        answer = _text(raw.get("answer"))
        if not answer and outputs:
            for item in _walk(outputs):
                for key in ("answer", "response", "text", "message", "markdown", "content"):
                    answer = _text(item.get(key))
                    if answer:
                        break
                if answer:
                    break
        answer_json = _json_from_answer(answer)
        fields = _fields_from_values(outputs, answer_json)
        for key, value in _fields_from_labeled_text(answer).items():
            fields.setdefault(key, value)
        images = _image_candidates(raw, answer_json, answer)
        sources = raw.get("retriever_resources") or raw.get("sources") or []
        if not isinstance(sources, list):
            sources = []

        query_is_design = bool(re.search(r"设计|创作|生成|效果图|修改|调整|换(?:成|为)|文创", query))
        has_design_fields = any(fields.get(key) for key in FIELD_ALIASES)
        explicit_type = _explicit_response_type(raw)
        if images and (explicit_type == "design" or has_design_fields or query_is_design):
            response_type = "design"
        elif explicit_type in {"knowledge", "guidance"}:
            response_type = explicit_type
        else:
            response_type = "knowledge" if sources else "guidance"
        return {
            "answer": answer or "AI 已返回结果，但没有提供文本内容。",
            "images": images,
            "fields": fields,
            "sources": sources,
            "response_type": response_type,
        }

    @staticmethod
    def _trusted_origin(url: str):
        target = _origin(url)
        if not target:
            return False
        base_origin = _origin(settings.dify_base_url.strip())
        if target == base_origin:
            return True
        for item in settings.dify_file_hosts.split(","):
            item = item.strip()
            if not item:
                continue
            configured = item if "://" in item else f"https://{item}"
            parsed = urlparse(configured)
            if not parsed.hostname:
                continue
            host = parsed.hostname.lower()
            if target[0] != parsed.scheme.lower() or target[1] != host:
                continue
            if parsed.port is None or target[2] == parsed.port:
                return True
        return False

    @staticmethod
    def _image_bytes_from_data_url(image_url: str):
        match = re.fullmatch(r"data:(image/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)", image_url)
        if not match:
            raise HTTPException(status_code=502, detail="设计图片的内嵌数据格式无效。")
        declared_type = match.group(1).lower()
        if declared_type not in IMAGE_MIME_EXTENSIONS:
            raise HTTPException(status_code=502, detail="设计图片格式不受支持。")
        encoded = re.sub(r"\s+", "", match.group(2))
        if len(encoded) > (MAX_IMAGE_BYTES * 4 // 3) + 8:
            raise HTTPException(status_code=502, detail="图片超过 15 MB 限制。")
        try:
            content = base64.b64decode(encoded, validate=True)
        except (ValueError, binascii.Error) as exc:
            raise HTTPException(status_code=502, detail="设计图片的 Base64 数据无效。") from exc
        return content, declared_type

    @staticmethod
    def _verify_image(content: bytes, content_type: str):
        actual_type = next((mime for magic, mime in IMAGE_MAGIC if content.startswith(magic)), None)
        if content_type == "image/webp" and len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP":
            actual_type = "image/webp"
        if not actual_type or actual_type != ("image/jpeg" if content_type == "image/jpg" else content_type):
            raise HTTPException(status_code=502, detail="下载内容不是有效的受支持图片。")
        return IMAGE_MIME_EXTENSIONS[actual_type]

    async def save_image(self, image_url: str, project_id: str, filename_stem: str):
        if image_url.lower().startswith("data:"):
            content, content_type = self._image_bytes_from_data_url(image_url)
        else:
            parsed = urlparse(image_url)
            if parsed.scheme not in ("http", "https") or not self._trusted_origin(image_url):
                raise HTTPException(status_code=502, detail="Dify 返回的图片链接不属于已配置的可信主机，已拒绝下载。")
            try:
                async with httpx.AsyncClient(timeout=httpx.Timeout(45, connect=10), follow_redirects=False) as client:
                    request_url = image_url
                    for redirect_count in range(4):
                        if not self._trusted_origin(request_url):
                            raise HTTPException(status_code=502, detail="图片重定向到了未配置的主机，已拒绝访问。")
                        headers = {"Accept": "image/png,image/jpeg,image/webp,image/gif"}
                        if _origin(request_url) == _origin(settings.dify_base_url.strip()):
                            headers["Authorization"] = f"Bearer {settings.dify_api_key.strip()}"
                        async with client.stream("GET", request_url, headers=headers) as response:
                            if response.status_code in {301, 302, 303, 307, 308}:
                                location = response.headers.get("location")
                                if not location or redirect_count == 3:
                                    raise HTTPException(status_code=502, detail="图片下载重定向无效或次数过多。")
                                request_url = urljoin(str(response.url), location)
                                client.cookies.clear()
                                continue
                            content_type = response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
                            if response.status_code >= 400 or content_type not in IMAGE_MIME_EXTENSIONS:
                                raise HTTPException(status_code=502, detail="图片下载失败或格式不受支持；本次不会计入作品版本。")
                            try:
                                if int(response.headers.get("content-length", "0")) > MAX_IMAGE_BYTES:
                                    raise HTTPException(status_code=502, detail="图片超过 15 MB 限制；本次不会计入作品版本。")
                            except ValueError:
                                pass
                            chunks = []
                            size = 0
                            async for chunk in response.aiter_bytes():
                                size += len(chunk)
                                if size > MAX_IMAGE_BYTES:
                                    raise HTTPException(status_code=502, detail="图片超过 15 MB 限制；本次不会计入作品版本。")
                                chunks.append(chunk)
                            content = b"".join(chunks)
                            break
            except HTTPException:
                raise
            except httpx.HTTPError as exc:
                raise HTTPException(status_code=502, detail="已收到设计回复，但图片下载失败；本次不会计入作品版本。") from exc

        extension = self._verify_image(content, content_type)
        safe_stem = re.sub(r"[^a-zA-Z0-9_-]", "_", Path(filename_stem).name)[:80]
        if not safe_stem:
            safe_stem = f"image_{uuid4().hex[:12]}"
        folder = Path(settings.storage_dir).resolve() / project_id
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{safe_stem}{extension}"
        temporary_path = folder / f".{safe_stem}.{uuid4().hex[:8]}.tmp"
        try:
            temporary_path.write_bytes(content)
            temporary_path.replace(path)
        finally:
            temporary_path.unlink(missing_ok=True)
        return str(path)
