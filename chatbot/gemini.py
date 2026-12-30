"""FreshFood Gemini RAG chatbot FastAPI service."""

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime
import hashlib
import json
from pathlib import Path
import logging
import os
import re

import aiofiles
import faiss
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from google import genai
import numpy as np
from pydantic import BaseModel, Field
from sentence_transformers import SentenceTransformer

logger = logging.getLogger("freshfood.chatbot")

CACHE_DIR = "./cache"
INDEX_FILE = os.path.join(CACHE_DIR, "faiss.index")
DOCS_FILE = os.path.join(CACHE_DIR, "documents.json")
EMBEDDING_MODEL_NAME = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
_HTML_TAG_RE = re.compile(r"<.*?>")
DEFAULT_CORS_ORIGINS = ("http://localhost:3000", "http://127.0.0.1:3000")

DATA_FILES = {
    "products": ["./data/database.products.json"],
    "blogs": ["./data/database.blogs.json"],
    "categories": ["./data/database.categories.json"],
    "coupons": ["./data/database.coupons.json"],
}

rag_db: dict[str, object] = {
    "documents": [],
    "index": None,
    "model": None,
    "client": None,
}


def _parse_cors_origins() -> list[str]:
    raw = os.getenv("CORS_ALLOW_ORIGINS", ",".join(DEFAULT_CORS_ORIGINS))
    origins = [
        item.strip()
        for item in raw.split(",")
        if item.strip() and item.strip() != "*"
    ]
    return origins or list(DEFAULT_CORS_ORIGINS)


def _get_gemini_client() -> genai.Client:
    cached = rag_db.get("client")
    if isinstance(cached, genai.Client):
        return cached
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY environment variable is not set")
    client = genai.Client(api_key=api_key)
    rag_db["client"] = client
    return client


def clean_html(raw_html: str | None) -> str:
    """Strip HTML tags from rich-text descriptions."""
    if not raw_html:
        return ""
    return _HTML_TAG_RE.sub("", raw_html).strip()


def format_price(value: float | int) -> str:
    """Format numeric VND amounts using dot thousands separators."""
    return f"{value:,.0f} đ".replace(",", ".")


def parse_mongo_date(date_obj: object) -> str:
    """Convert a MongoDB Extended JSON `$date` payload into dd/mm/yyyy."""
    if not date_obj:
        return "Không thời hạn"
    if isinstance(date_obj, str):
        return date_obj
    if isinstance(date_obj, dict) and "$date" in date_obj:
        raw_date = str(date_obj["$date"])
        try:
            dt = datetime.fromisoformat(raw_date.replace("Z", "+00:00"))
            return dt.strftime("%d/%m/%Y")
        except ValueError:
            return raw_date
    return str(date_obj)


def _load_json_records(candidates: list[str], label: str) -> list[dict]:
    path = next((candidate for candidate in candidates if os.path.exists(candidate)), None)
    if not path:
        return []
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
        if isinstance(data, list):
            logger.info("Loaded %d %s records from %s", len(data), label, path)
            return data
    except (OSError, json.JSONDecodeError) as exc:
        logger.warning("Failed to load %s JSON from %s: %s", label, path, exc)
    return []


def _format_product_docs(products: list[dict]) -> list[str]:
    docs: list[str] = []
    for product in products:
        if product.get("isDeleted"):
            continue
        nutrition = ", ".join(
            f"{item.get('label', '')}: {item.get('value', '')}"
            for item in product.get("nutrition", [])
        )
        tags = ", ".join(product.get("tags", []))
        desc = clean_html(product.get("description", ""))
        docs.append(
            f"[SẢN PHẨM] {product['name']}\n"
            f"- Giá: {format_price(product.get('price', 0))} (Gốc: {format_price(product.get('originalPrice', 0))})\n"
            f"- Đơn vị: {product.get('unit', '')}\n"
            f"- Đặc điểm: {product.get('shortDescription', '')}. {desc[:500]}...\n"
            f"- Dinh dưỡng: {nutrition}\n"
            f"- Bảo quản: {product.get('preservation', '')}\n"
            f"- Từ khóa: {tags}"
        )
    return docs


def _format_category_docs(categories: list[dict]) -> list[str]:
    docs: list[str] = []
    for category in categories:
        if not category.get("isActive") or category.get("isDeleted"):
            continue
        docs.append(
            f"[DANH MỤC] {category['name']}\n"
            f"- Mô tả: {category.get('description', '')}"
        )
    return docs


def _format_blog_docs(blogs: list[dict]) -> list[str]:
    docs: list[str] = []
    for blog in blogs:
        if not blog.get("isPublished") or blog.get("isDeleted"):
            continue
        content_clean = clean_html(blog.get("content", ""))
        tags = ", ".join(blog.get("tags", []))
        docs.append(
            f"[BÀI VIẾT/MẸO VẶT] {blog['title']}\n"
            f"- Chủ đề: {blog.get('category', '')}\n"
            f"- Tóm tắt: {blog.get('shortDescription', '')}\n"
            f"- Nội dung chính: {content_clean[:800]}...\n"
            f"- Từ khóa: {tags}"
        )
    return docs


def _format_coupon_docs(coupons: list[dict]) -> list[str]:
    docs: list[str] = []
    for coupon in coupons:
        if not coupon.get("isActive") or coupon.get("isDeleted"):
            continue
        if coupon.get("type") == "PERCENT":
            val_str = f"{coupon.get('value')}%"
        else:
            val_str = format_price(coupon.get("value", 0))
        expiry = parse_mongo_date(coupon.get("expiryDate"))
        usage_limit = coupon.get("usageLimit", 0)
        if usage_limit == 0:
            limit_info = "Không giới hạn"
        else:
            limit_info = f"Còn {usage_limit - coupon.get('usedCount', 0)} lượt"
        docs.append(
            f"[MÃ GIẢM GIÁ/VOUCHER] Mã: {coupon['code']}\n"
            f"- Ưu đãi: Giảm {val_str}\n"
            f"- Mô tả: {coupon.get('description', '')}\n"
            f"- Hạn sử dụng: {expiry}\n"
            f"- Tình trạng lượt dùng: {limit_info}"
        )
    return docs


def _restore_index(documents: list[str], dimension: int):
    """Only use vectors paired with the current catalog in its original order."""
    try:
        manifest = json.loads(Path(DOCS_FILE).read_text(encoding="utf-8"))
        if not isinstance(manifest, dict) or manifest.get("model") != EMBEDDING_MODEL_NAME:
            return None
        if manifest.get("documents") != documents:
            return None
        payload = Path(INDEX_FILE).read_bytes()
        if manifest.get("sha256") != hashlib.sha256(payload).hexdigest():
            return None
        index = faiss.deserialize_index(np.frombuffer(payload, dtype=np.uint8).copy())
        if index.ntotal == len(documents) and index.d == dimension:
            return index
    except FileNotFoundError:
        return None
    except (OSError, ValueError, RuntimeError) as exc:
        logger.warning("Rebuilding unreadable cache: %s", exc)
    return None


def _save_index(index, documents: list[str]) -> None:
    payload = faiss.serialize_index(index).tobytes()
    manifest = {
        "model": EMBEDDING_MODEL_NAME,
        "documents": documents,
        "sha256": hashlib.sha256(payload).hexdigest(),
    }
    Path(CACHE_DIR).mkdir(exist_ok=True)
    Path(INDEX_FILE).write_bytes(payload)
    Path(DOCS_FILE).write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")


def _collect_all_documents() -> list[str]:
    documents: list[str] = []
    documents.extend(_format_product_docs(_load_json_records(DATA_FILES["products"], "products")))
    documents.extend(_format_category_docs(_load_json_records(DATA_FILES["categories"], "categories")))
    documents.extend(_format_blog_docs(_load_json_records(DATA_FILES["blogs"], "blogs")))
    documents.extend(_format_coupon_docs(_load_json_records(DATA_FILES["coupons"], "coupons")))
    return documents


def load_and_index_data(force_refresh: bool = False) -> None:
    """Validate the catalog on startup, including when reusing cached vectors."""
    rag_db.update(model=None, index=None, documents=[])
    documents = _collect_all_documents()
    if not documents:
        logger.warning("No catalog data available")
        return

    try:
        model = SentenceTransformer(EMBEDDING_MODEL_NAME)
        index = None
        if not force_refresh:
            index = _restore_index(documents, model.get_sentence_embedding_dimension())
        if index is None:
            vectors = np.asarray(model.encode(documents), dtype="float32")
            index = faiss.IndexFlatL2(vectors.shape[1])
            index.add(vectors)
            try:
                _save_index(index, documents)
            except (OSError, RuntimeError) as exc:
                logger.warning("Serving from memory without persistent cache: %s", exc)
        rag_db.update(model=model, index=index, documents=documents)
    except (OSError, RuntimeError, ValueError) as exc:
        logger.error("Failed to initialize retrieval: %s", exc)


def retrieve_context(query: str, k: int = 3) -> str:
    """Retrieve the top-k matching store documents for a customer query."""
    model = rag_db.get("model")
    index = rag_db.get("index")
    documents = rag_db.get("documents")
    if not isinstance(model, SentenceTransformer) or index is None or not isinstance(documents, list):
        return ""

    try:
        query_vec = np.asarray(model.encode([query]), dtype="float32")
        _, indices = index.search(query_vec, k)
        results = [documents[i] for i in indices[0] if 0 <= i < len(documents)]
        return "\n".join(results)
    except (RuntimeError, ValueError) as exc:
        logger.warning("Context retrieval failed: %s", exc)
        return ""


@asynccontextmanager
async def _lifespan(_: FastAPI):
    await asyncio.to_thread(load_and_index_data, False)
    yield


app = FastAPI(lifespan=_lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_parse_cors_origins(),
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.get("/", response_class=HTMLResponse)
async def home():
    async with aiofiles.open("./templates/index.html", mode="r", encoding="utf-8") as handle:
        html_content = await handle.read()
    return HTMLResponse(content=html_content)


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=2000)


@app.post("/chat")
def chat(request: ChatRequest):
    question = request.question.strip()
    if not question:
        raise HTTPException(status_code=422, detail="Câu hỏi không được để trống.")
    context = retrieve_context(question, k=4)
    if not context.strip():
        raise HTTPException(status_code=503, detail="Dữ liệu cửa hàng tạm thời chưa sẵn sàng.")
    prompt = (
        "Bạn là trợ lý ảo chuyên nghiệp của cửa hàng thực phẩm sạch FreshFood.\n\n"
        "DỮ LIỆU TÌM THẤY TỪ CỬA HÀNG:\n"
        "---------------------\n"
        f"{context}\n"
        "---------------------\n\n"
        "YÊU CẦU TRẢ LỜI:\n"
        "1. Dựa CHÍNH XÁC vào dữ liệu trên để trả lời.\n"
        "2. Nếu khách hỏi món ăn, hãy gợi ý món dựa trên nguyên liệu có trong dữ liệu.\n"
        "3. Đối với sản phẩm, tuyệt đối KHÔNG bịa đặt giá cả nếu không có trong dữ liệu.\n"
        "4. Tư vấn nhiệt tình cho khách hàng về bữa ăn, sức khỏe và đời sống.\n"
        "5. Trả lời ngắn gọn, thân thiện, sử dụng biểu tượng phù hợp.\n\n"
        f"Câu hỏi của khách: {question}"
    )

    try:
        client = _get_gemini_client()
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
        )
        return {
            "answer": response.text,
            "context_used": context,
        }
    except Exception as exc:
        logger.exception("Failed to process /chat request")
        raise HTTPException(
            status_code=500,
            detail="Không thể xử lý yêu cầu tư vấn lúc này.",
        ) from exc
