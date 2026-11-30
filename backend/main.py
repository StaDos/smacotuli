
from backend.bot import send_order_to_admin
from contextlib import asynccontextmanager
import asyncio
from backend.bot import bot, dp, send_order_to_admin  # імпорт глобальних об'єктів
from fastapi import FastAPI, HTTPException, UploadFile, File, Header, Depends, Request
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime, timedelta
import sqlite3
import os
import shutil
import uuid
import json
import hashlib
import secrets
import jwt

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Запускаємо бота в тому ж event loop, що й FastAPI
    bot_task = asyncio.create_task(dp.start_polling(bot))
    yield
    # Зупиняємо бота при вимкненні сервера
    bot_task.cancel()
    try:
        await bot_task
    except asyncio.CancelledError:
        pass
    await bot.session.close()

app = FastAPI(title="Еники Беники API", lifespan=lifespan)

# --- Налаштування шляхів ---
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "backend", "data")
UPLOAD_DIR = os.path.join(DATA_DIR, "uploads")
DB_PATH = os.path.join(DATA_DIR, "smakotuli.db")

os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(UPLOAD_DIR, exist_ok=True)

# --- Секретний ключ для JWT ---
# ВАЖЛИВО: Згенеруйте свій і збережіть у змінній середовища для продакшену!
JWT_SECRET = os.environ.get("JWT_SECRET", secrets.token_hex(32))
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_MINUTES = 30
# --- Статуси товарів ---
PRODUCT_STATUSES = ("in_stock", "pre_order")
STATUS_LABELS = {
    "in_stock": "В наявності",
    "pre_order": "Під замовлення"
}

# --- Захист від брутфорсу ---
MAX_ATTEMPTS_IP = 5
BLOCK_MINUTES_IP = 15
MAX_ATTEMPTS_ACCOUNT = 10
BLOCK_MINUTES_ACCOUNT = 60

failed_attempts_ip = {}      # { ip: {"count": int, "blocked_until": datetime|None} }
failed_attempts_account = {"count": 0, "blocked_until": None}  # Глобальний лічильник

def get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"

def check_bruteforce(ip: str):
    # Перевірка IP
    if ip in failed_attempts_ip:
        info = failed_attempts_ip[ip]
        if info.get("blocked_until") and datetime.now() < info["blocked_until"]:
            remaining = int((info["blocked_until"] - datetime.now()).total_seconds() / 60) + 1
            raise HTTPException(status_code=429, detail=f"Забагато спроб з вашого IP. Спробуйте через {remaining} хв.")
        if info.get("blocked_until") and datetime.now() >= info["blocked_until"]:
            failed_attempts_ip.pop(ip, None)

    # Перевірка акаунту (глобально)
    if failed_attempts_account.get("blocked_until") and datetime.now() < failed_attempts_account["blocked_until"]:
        remaining = int((failed_attempts_account["blocked_until"] - datetime.now()).total_seconds() / 60) + 1
        raise HTTPException(status_code=429, detail=f"Акаунт тимчасово заблоковано. Спробуйте через {remaining} хв.")

def register_failed_attempt(ip: str):
    # IP
    if ip not in failed_attempts_ip:
        failed_attempts_ip[ip] = {"count": 0, "blocked_until": None}
    failed_attempts_ip[ip]["count"] += 1
    if failed_attempts_ip[ip]["count"] >= MAX_ATTEMPTS_IP:
        failed_attempts_ip[ip]["blocked_until"] = datetime.now() + timedelta(minutes=BLOCK_MINUTES_IP)
        failed_attempts_ip[ip]["count"] = 0

    # Акаунт
    failed_attempts_account["count"] += 1
    if failed_attempts_account["count"] >= MAX_ATTEMPTS_ACCOUNT:
        failed_attempts_account["blocked_until"] = datetime.now() + timedelta(minutes=BLOCK_MINUTES_ACCOUNT)
        failed_attempts_account["count"] = 0

def reset_attempts(ip: str):
    failed_attempts_ip.pop(ip, None)
    failed_attempts_account["count"] = 0
    failed_attempts_account["blocked_until"] = None

# --- Хешування паролю ---
def hash_password(password: str, salt: str = None) -> tuple:
    if salt is None:
        salt = secrets.token_hex(16)
    pwd_hash = hashlib.pbkdf2_hmac('sha256', password.encode(), salt.encode(), 100000).hex()
    return pwd_hash, salt

def verify_password_hash(password: str, stored_hash: str, salt: str) -> bool:
    pwd_hash, _ = hash_password(password, salt)
    return pwd_hash == stored_hash

# --- JWT ---
def create_token() -> str:
    payload = {
        "sub": "admin",
        "exp": datetime.utcnow() + timedelta(minutes=JWT_EXPIRE_MINUTES),
        "iat": datetime.utcnow()
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

def verify_token(token: str) -> bool:
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        return payload.get("sub") == "admin"
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Токен прострочений. Увійдіть знову.")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Невірний токен.")

# --- Ініціалізація БД ---
def init_db():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            description TEXT,
            price REAL NOT NULL,
            img TEXT,
            category TEXT,
            status TEXT DEFAULT 'in_stock',
            is_promo INTEGER DEFAULT 0
        )
    ''')
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            phone TEXT NOT NULL,
            name TEXT,
            address TEXT,
            comment TEXT,
            items TEXT NOT NULL,
            total REAL NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
    ''')
        # Міграція: додаємо status, якщо колонки немає
    cursor.execute("PRAGMA table_info(products)")
    cols = [row[1] for row in cursor.fetchall()]
    if "status" not in cols:
        cursor.execute("ALTER TABLE products ADD COLUMN status TEXT DEFAULT 'in_stock'")
    if "is_promo" not in cols:
        cursor.execute("ALTER TABLE products ADD COLUMN is_promo INTEGER DEFAULT 0")

    # Початковий пароль (якщо ще немає)
    cursor.execute("SELECT value FROM settings WHERE key='admin_password'")
    row = cursor.fetchone()
    if not row or not row[0]:
        default_password = "smakotuli2026"
        pwd_hash, salt = hash_password(default_password)
        cursor.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_password', ?)", (pwd_hash,))
        cursor.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_salt', ?)", (salt,))

    cursor.execute("SELECT COUNT(*) FROM products")
    if cursor.fetchone()[0] == 0:
        initial_products = [
            ('Пельмені домашні', 'Соковиті, ручної ліпки', 320, 'img/5.jpg', 'Пельмені'),
            ('Щось смачне з вишнею', 'Ніжне тісто, соковита вишня', 280, 'img/2.jpg', 'Вареники'),
            ('Випічка', 'Солодка, з начинкою', 210, 'img/4.jpg', 'Млинці'),
            ('Голубці', 'Молода капуста, рис, м’ясо', 340, 'img/3.jpg', 'Голубці'),
            ('Котлети по-київськи', 'Вершкове масло, паніровка', 360, 'img/1.jpg', 'Котлети'),
            ('Домашні котлети', 'Соковиті, зі свинини та яловичини', 290, 'img/6.jpg', 'Котлети'),
        ]
        cursor.executemany('INSERT INTO products (title, description, price, img, category) VALUES (?, ?, ?, ?, ?)', initial_products)
    conn.commit()
    conn.close()

init_db()

# --- Схеми ---
class ProductBase(BaseModel):
    title: str
    description: Optional[str] = ""
    price: float
    img: Optional[str] = ""
    category: Optional[str] = ""
    status: Optional[str] = "in_stock"
    is_promo: Optional[int] = 0

class ProductCreate(ProductBase): pass
class Product(ProductBase): id: int



class LoginRequest(BaseModel): password: str
class ChangePasswordRequest(BaseModel):
    old_password: str
    new_password: str

class OrderCreate(BaseModel):
    phone: str
    name: Optional[str] = ""
    address: Optional[str] = ""
    comment: Optional[str] = ""
    items: List[dict]
    total: float

class StatusUpdate(BaseModel):
    status: str

# --- Перевірка паролю з БД ---
def get_stored_password() -> tuple:
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("SELECT value FROM settings WHERE key='admin_password'")
    pwd_hash = cursor.fetchone()[0]
    cursor.execute("SELECT value FROM settings WHERE key='admin_salt'")
    salt = cursor.fetchone()[0]
    conn.close()
    return pwd_hash, salt

def set_stored_password(new_password: str):
    pwd_hash, salt = hash_password(new_password)
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("UPDATE settings SET value=? WHERE key='admin_password'", (pwd_hash,))
    cursor.execute("UPDATE settings SET value=? WHERE key='admin_salt'", (salt,))
    conn.commit()
    conn.close()

def verify_password(password: str) -> bool:
    stored_hash, salt = get_stored_password()
    return verify_password_hash(password, stored_hash, salt)

def require_admin(authorization: str = Header(default="")):
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Потрібен токен авторизації.")
    token = authorization.split(" ", 1)[1]
    verify_token(token)

# ========== API ==========

@app.post("/api/admin/login")
def login(req: LoginRequest, request: Request):
    ip = get_client_ip(request)
    check_bruteforce(ip)
    
    if verify_password(req.password):
        reset_attempts(ip)
        token = create_token()
        return {"status": "ok", "token": token, "expires_in": JWT_EXPIRE_MINUTES * 60}
    
    register_failed_attempt(ip)
    # Перевіряємо, чи не заблокували акаунт після цієї спроби
    if failed_attempts_account.get("blocked_until"):
        raise HTTPException(status_code=429, detail=f"Акаунт заблоковано на {BLOCK_MINUTES_ACCOUNT} хв через забагато спроб.")
    attempts_left = MAX_ATTEMPTS_IP - failed_attempts_ip.get(ip, {}).get("count", 0)
    raise HTTPException(status_code=403, detail=f"Невірний пароль. Залишилось спроб: {max(0, attempts_left)}")

@app.post("/api/admin/change-password", dependencies=[Depends(require_admin)])
def change_password(req: ChangePasswordRequest):
    if not verify_password(req.old_password):
        raise HTTPException(status_code=400, detail="Поточний пароль невірний")
    if len(req.new_password) < 6:
        raise HTTPException(status_code=400, detail="Новий пароль має бути мінімум 6 символів")
    if req.old_password == req.new_password:
        raise HTTPException(status_code=400, detail="Новий пароль має відрізнятися від поточного")
    set_stored_password(req.new_password)
    return {"status": "ok", "message": "Пароль успішно змінено"}

@app.get("/api/products", response_model=List[Product])
def get_products():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM products ORDER BY id DESC")
    rows = cursor.fetchall()
    conn.close()
    return [dict(row) for row in rows]


@app.post("/api/products", response_model=Product, dependencies=[Depends(require_admin)])
def create_product(product: ProductCreate):
    if product.status not in PRODUCT_STATUSES:
        raise HTTPException(status_code=400, detail="Невідомий статус")
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute(
        "INSERT INTO products (title, description, price, img, category, status, is_promo) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (product.title, product.description, product.price, product.img, product.category, product.status, product.is_promo)
    )
    conn.commit()
    new_id = cursor.lastrowid
    conn.close()
    return {**product.dict(), "id": new_id}

@app.put("/api/products/{product_id}", response_model=Product, dependencies=[Depends(require_admin)])
def update_product(product_id: int, product: ProductCreate):
    if product.status not in PRODUCT_STATUSES:
        raise HTTPException(status_code=400, detail="Невідомий статус")
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute(
        "UPDATE products SET title=?, description=?, price=?, img=?, category=?, status=?, is_promo=? WHERE id=?",
        (product.title, product.description, product.price, product.img, product.category, product.status, product.is_promo, product_id)
    )
    if cursor.rowcount == 0:
        conn.close()
        raise HTTPException(status_code=404, detail="Товар не знайдено")
    conn.commit()
    conn.close()
    return {**product.dict(), "id": product_id}



@app.post("/api/admin/products/{product_id}/status", dependencies=[Depends(require_admin)])
def set_product_status(product_id: int, payload: StatusUpdate):
    if payload.status not in PRODUCT_STATUSES:
        raise HTTPException(status_code=400, detail="Невідомий статус")
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("UPDATE products SET status=? WHERE id=?", (payload.status, product_id))
    if cursor.rowcount == 0:
        conn.close()
        raise HTTPException(status_code=404, detail="Товар не знайдено")
    conn.commit()
    conn.close()
    return {"status": "ok", "product_id": product_id, "new_status": payload.status}

@app.delete("/api/products/{product_id}", dependencies=[Depends(require_admin)])
def delete_product(product_id: int):
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("DELETE FROM products WHERE id=?", (product_id,))
    if cursor.rowcount == 0:
        conn.close()
        raise HTTPException(status_code=404, detail="Товар не знайдено")
    conn.commit()
    conn.close()
    return {"message": "Видалено"}

@app.post("/api/upload", dependencies=[Depends(require_admin)])
async def upload_file(file: UploadFile = File(...)):
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Файл має бути зображенням")
    ext = os.path.splitext(file.filename)[1].lower() or ".jpg"
    if ext not in [".jpg", ".jpeg", ".png", ".webp", ".gif"]:
        raise HTTPException(status_code=400, detail="Непідтримуваний формат")
    filename = f"{uuid.uuid4().hex}{ext}"
    filepath = os.path.join(UPLOAD_DIR, filename)
    with open(filepath, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
    return {"url": f"/uploads/{filename}", "filename": filename}
@app.post("/api/orders")
async def create_order(order: OrderCreate):
    if not order.phone or len(order.phone.strip()) < 10:
        raise HTTPException(status_code=400, detail="Вкажіть коректний номер телефону")
    for item in order.items:
        qty = item.get('qty', 0)
        if qty < 0.5:
            raise HTTPException(status_code=400, detail="Мінімальна кількість — 0.5 кг")
        if qty % 0.5 != 0:
            raise HTTPException(status_code=400, detail="Кількість має бути кратною 0.5 кг")
            
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    items_json = json.dumps(order.items, ensure_ascii=False)
    cursor.execute(
        "INSERT INTO orders (phone, name, address, comment, items, total) VALUES (?, ?, ?, ?, ?, ?)", 
        (order.phone, order.name, order.address, order.comment, items_json, order.total)
    )
    conn.commit()
    order_id = cursor.lastrowid
    conn.close()
    
    # Формуємо дані для відправки в Telegram
    order_data = {
        "order_id": order_id,
        "phone": order.phone,
        "name": order.name,
        "address": order.address,
        "comment": order.comment,
        "items": order.items,
        "total": order.total
    }
    
    try:
        # Тепер просто await, бо бот працює в тому ж event loop
        await send_order_to_admin(order_data)
    except Exception as e:
        print(f"⚠️ Не вдалося відправити замовлення в Telegram: {e}")
    
    print(f"\n=== НОВЕ ЗАМОВЛЕННЯ #{order_id} ===\nТелефон: {order.phone}\nСума: {order.total} ₴\n")
    return {"status": "ok", "order_id": order_id, "message": "Замовлення прийнято!"}

# --- Статика ---
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")
app.mount("/", StaticFiles(directory=os.path.join(BASE_DIR, "frontend"), html=True), name="frontend")
