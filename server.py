#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Сервер ГУЗ «ГОККВД».

Один файл без внешних зависимостей:
  * отдаёт статические файлы сайта (HTML/CSS/JS/изображения/документы);
  * предоставляет JSON API для электронных обращений и панели
    Главного Администратора;
  * хранит данные в SQLite (data/clinic.db);
  * реализует аутентификацию по сессии и CSRF-защиту.

Онлайн-запись через сайт не используется: пациенты записываются по
телефонам регистратуры или через внешний портал Talon.by.

Запуск:
    python server.py
    python server.py --port 8000
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import shutil
import sqlite3
import sys
import threading
import time
from datetime import datetime, timedelta
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

# ---------------------------------------------------------------------------
# Константы и настройки
# ---------------------------------------------------------------------------

ROOT = Path(__file__).resolve().parent
DB_PATH = ROOT / "data" / "clinic.db"
UPLOAD_DIR = ROOT / "uploads"
MAX_JSON_BODY = 8 * 1024 * 1024          # 8 МБ на запрос (включая вложения)
MAX_ATTACHMENT = 3 * 1024 * 1024          # 3 МБ на один файл
SESSION_DAYS = 7

# Единственная роль в системе — Главный Администратор.
STAFF_ROLES = ("admin",)
CONTENT_ROLES = ("admin",)
APPEAL_ROLES = ("admin",)
ADMIN_ROLES = ("admin",)

ALLOWED_ATTACHMENT_EXT = {".pdf", ".jpg", ".jpeg", ".png", ".doc", ".docx", ".txt"}

# Тестовая учётная запись создаётся только при первой инициализации БД.
SEED_USERS = [
    ("admin@grodnokvd.by", "Admin2026!", "Главный Администратор", "+375 (152) 55-09-02", "admin"),
]

DEPARTMENTS = [
    "Поликлиническое отделение (ул. Домбровского, 41)",
    "Дерматологическое отделение (ул. Буденного, 2/1)",
    "Косметологический кабинет",
    "Кабинет медицинских осмотров и справок",
]

SEED_DOCTORS = [
    # ФИО, специальность, подразделение, кабинет, фото
    ("Царикович Лариса Владимировна", "Врач-дерматовенеролог",
     "Поликлиническое отделение (ул. Домбровского, 41)", "каб. 9",
     "assets/img/img_0002_297619f9.jpg"),
    ("Коряковская Наталья Константиновна", "Врач-дерматовенеролог",
     "Поликлиническое отделение (ул. Домбровского, 41)", "каб. 12",
     "assets/img/photo_2023-03-29_15-05-51_ec827611.jpg"),
    ("Радилович Александр Владимирович", "Врач-дерматовенеролог",
     "Поликлиническое отделение (ул. Домбровского, 41)", "каб. 15",
     "assets/img/Rad_a6eb5439.jpg"),
    ("Холод Юрий Тадеушевич", "Врач-дерматовенеролог",
     "Дерматологическое отделение (ул. Буденного, 2/1)", "стационар",
     "assets/img/IMG_8548_51fcb00a.jpg"),
    ("Косметологический кабинет", "Косметология",
     "Косметологический кабинет", "по записи", ""),
    ("Кабинет медицинских осмотров", "Медицинские осмотры и справки",
     "Кабинет медицинских осмотров и справок", "каб. 44", ""),
]

SEED_NEWS = [
    ("Адчуй ворад чыстага паветра без тытунёвага дыму!", "Фотоматериал",
     "Профилактика табакокурения", "2026-11-16",
     "assets/img/_40BxLX2XAt8tL4cu8nCyhkeV9IMdQqmfPldtPEZxwmWQeQFQ4xAF067D0Gv_28bbd8ec.jpg",
     "Информационный фотоматериал о профилактике табакокурения."),
    ("Следственный комитет предупреждает", "Следственный комитет предупреждает",
     "Профилактика", "2026-11-13",
     "assets/img/SRr0sos6HLJDBvO0aYq5I8HbkDvob3XJDFOysx5J4oaMd-ERj7FCK3Lwg6M9_e9e430c4.jpg",
     "Материалы Следственного комитета Республики Беларусь."),
    ("Профилактика стоматологических заболеваний у детей",
     "Комплекс мер по сохранению здоровья зубов и дёсен.",
     "Профилактика", "2026-11-13",
     "assets/img/gW-HB61Z_evZWrxpdi9kGRf3PuGVoYOH7SKZtfrv1hjN9jbwcVi4oC7-N3mz_4f0b6c9a.jpg",
     "Профилактика стоматологических заболеваний начинается ещё до появления первых зубов."),
    ("Всемирный день борьбы с диабетом. Республиканская акция «Всемирный день диабета»",
     "Ежегодно 14 ноября во всём мире проходит Всемирный день диабета.",
     "Акции", "2026-11-12",
     "assets/img/md_HwuN7AGEjsYdvvPvlcrkmB7Gov50zk0pC-XhP1fVOL1nUoczGUpPLGFfT_5c655433.jpg",
     "Республиканская информационно-просветительская акция."),
    ("Информация к областному Дню охраны труда",
     "Электробезопасность. Требования к переносным и передвижным электроприёмникам.",
     "Охрана труда", "2026-11-12",
     "assets/img/Poster_right_c7eb9cea.jpg",
     "Материалы к областному Дню охраны труда."),
    ("Всемирный день качества", "Всемирный день качества в 2026 году выпадает на 12 ноября.",
     "Качество", "2026-11-12",
     "assets/img/NhkbG8T6tvzltuvOQz2kvMs0ukd_oXIVrutj7Qm6JmcdwzNTzGmrk4Q_zftn_a2111ad3.jpg",
     "Неделя качества: семинары, форумы и информационные мероприятия."),
]

SEED_PRICES = [
    ("1", "Консультация врача-физиотерапевта", "Физиотерапия", "10.39", "0.00", "—"),
    ("1.19", "Дарсонвализация местная", "Физиотерапия", "7.86", "0.59", "8 руб. 45 коп."),
    ("1.30", "Магнитотерапия местная", "Физиотерапия", "3.93", "0.40", "4 руб. 33 коп."),
    ("1.33", "Магнитофорез (без стоимости лекарственного препарата)", "Физиотерапия", "5.89", "0.40", "6 руб. 29 коп."),
    ("2.1", "Определение биодозы", "Физиотерапия", "3.93", "0.40", "3 руб. 43 коп."),
    ("2.3", "Ультрафиолетовое облучение общее", "Физиотерапия", "5.06", "0.40", "5 руб. 80 коп."),
    ("2.4", "Ультрафиолетовое облучение местное", "Физиотерапия", "4.67", "0.40", "5 руб. 07 коп."),
    ("2.7", "Лазеротерапия", "Физиотерапия", "4.67", "0.40", "5 руб. 07 коп."),
    ("2.9", "Лазеропунктура", "Физиотерапия", "14.13", "0.40", "14 руб. 53 коп."),
    ("2.10", "Надвенное лазерное облучение, магнитолазерное облучение крови", "Физиотерапия", "7.86", "0.40", "8 руб. 26 коп."),
    ("2.11", "Фотохромотерапия (Биоптрон)", "Физиотерапия", "7.78", "0.40", "8 руб. 18 коп."),
    ("2.11", "Ультрафонофорез", "Физиотерапия", "7.85", "0.42", "8 руб. 27 коп."),
]

SEED_DOCUMENTS = [
    ("Политика в отношении обработки персональных данных", "Персональные данные",
     "assets/files/politika_fcdd18.pdf", "2026"),
    ("Перечень лекарственных средств", "Лекарственное обеспечение",
     "assets/files/post_perechen_lek_sredstv_b19767.pdf", "2026"),
    ("Указ Президента Республики Беларусь № 139", "Нормативные документы",
     "assets/files/ukaz139_b09832.pdf", "2026"),
]

DEFAULT_SETTINGS = {
    "site_name": "ГУЗ «Гродненский областной клинический кожно-венерологический диспансер»",
    "site_short": "ГУЗ «ГОККВД»",
    "address_main": "230002, г. Гродно, ул. Домбровского, 41",
    "address_stationary": "230025, г. Гродно, ул. Буденного, 2/1",
    "phone_registry": "8 (0152) 55-09-02",
    "phone_hotline": "8 (0152) 62-02-11",
    "email": "gokvd@mail.grodno.by",
    "work_hours": "Пн–Пт 08:00–20:00, Сб 08:00–15:30, Вс — выходной",
    "banners_enabled": "1",
    "site_notice": "При посещении диспансера необходимо иметь документ, удостоверяющий личность, и пластиковую карту медицинского обслуживания.",
    "talon_url": "https://talon.by/policlinic/grodnenskij-kozhno-venerologicheskij-dispanser/order",
}

# ---------------------------------------------------------------------------
# Утилиты
# ---------------------------------------------------------------------------


def now_str() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def hash_password(password: str, salt: str | None = None) -> str:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), 210_000)
    return f"{salt}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt, digest = stored.split("$", 1)
        calc = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), 210_000)
        return hmac.compare_digest(calc.hex(), digest)
    except Exception:
        return False


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=20)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def row_to_dict(row: sqlite3.Row | None) -> dict | None:
    return dict(row) if row is not None else None


def rows_to_list(rows) -> list[dict]:
    return [dict(r) for r in rows]


def valid_email(value: str) -> bool:
    return bool(re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", value or ""))


def valid_phone(value: str) -> bool:
    digits = re.sub(r"\D", "", value or "")
    return 9 <= len(digits) <= 15


def public_id(prefix: str, table: str) -> str:
    year = datetime.now().year
    with get_db() as conn:
        count = conn.execute(f"SELECT COUNT(*) AS c FROM {table}").fetchone()["c"]
    return f"{prefix}-{year}-{count + 1:04d}"


# ---------------------------------------------------------------------------
# База данных
# ---------------------------------------------------------------------------


def init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

    schema = """
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        full_name TEXT NOT NULL,
        phone TEXT DEFAULT '',
        role TEXT NOT NULL DEFAULT 'admin'
            CHECK (role = 'admin'),
        status TEXT NOT NULL DEFAULT 'active'
            CHECK (status IN ('active','blocked')),
        created_at TEXT NOT NULL,
        last_login TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        csrf TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        ip TEXT DEFAULT '',
        user_agent TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS doctors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        specialty TEXT NOT NULL,
        department TEXT NOT NULL,
        room TEXT DEFAULT '',
        photo TEXT DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS appeals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        public_id TEXT NOT NULL UNIQUE,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        kind TEXT NOT NULL CHECK (kind IN ('physical','legal')),
        name TEXT NOT NULL,
        address TEXT NOT NULL,
        phone TEXT DEFAULT '',
        email TEXT NOT NULL,
        org_name TEXT DEFAULT '',
        org_address TEXT DEFAULT '',
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        attachments TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'new'
            CHECK (status IN ('new','in_progress','answered','rejected')),
        answer TEXT DEFAULT '',
        answered_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        answered_at TEXT
    );
    CREATE TABLE IF NOT EXISTS news (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        excerpt TEXT DEFAULT '',
        body TEXT DEFAULT '',
        category TEXT DEFAULT '',
        image TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'published'
            CHECK (status IN ('draft','published','archived')),
        published_at TEXT DEFAULT '',
        author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS prices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT DEFAULT '',
        name TEXT NOT NULL,
        category TEXT DEFAULT '',
        price TEXT DEFAULT '',
        materials TEXT DEFAULT '',
        total TEXT DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        category TEXT DEFAULT '',
        file_url TEXT DEFAULT '',
        year TEXT DEFAULT '',
        author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        user_email TEXT DEFAULT '',
        action TEXT NOT NULL,
        entity TEXT DEFAULT '',
        entity_id TEXT DEFAULT '',
        details TEXT DEFAULT '',
        ip TEXT DEFAULT '',
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_appeals_user ON appeals(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    """
    with get_db() as conn:
        conn.executescript(schema)
        _seed(conn)


def _seed(conn: sqlite3.Connection) -> None:
    # Настройки
    for key, value in DEFAULT_SETTINGS.items():
        conn.execute("INSERT OR IGNORE INTO settings(key, value) VALUES(?,?)", (key, value))

    # Пользователи
    if conn.execute("SELECT COUNT(*) AS c FROM users").fetchone()["c"] == 0:
        for email, password, name, phone, role in SEED_USERS:
            conn.execute(
                "INSERT INTO users(email,password_hash,full_name,phone,role,created_at) VALUES(?,?,?,?,?,?)",
                (email, hash_password(password), name, phone, role, now_str()),
            )

    # Специалисты (публичный справочник, без онлайн-расписания)
    if conn.execute("SELECT COUNT(*) AS c FROM doctors").fetchone()["c"] == 0:
        for name, specialty, department, room, photo in SEED_DOCTORS:
            conn.execute(
                "INSERT INTO doctors(full_name,specialty,department,room,photo,active) VALUES(?,?,?,?,?,1)",
                (name, specialty, department, room, photo),
            )

    # Новости
    if conn.execute("SELECT COUNT(*) AS c FROM news").fetchone()["c"] == 0:
        admin_id = conn.execute("SELECT id FROM users WHERE role='admin' LIMIT 1").fetchone()
        admin_id = admin_id["id"] if admin_id else None
        for title, excerpt, category, published, image, body in SEED_NEWS:
            conn.execute(
                """INSERT INTO news(title,excerpt,body,category,image,status,published_at,author_id,created_at,updated_at)
                   VALUES(?,?,?,?,?,'published',?,?,?,?)""",
                (title, excerpt, body, category, image, published, admin_id, now_str(), now_str()),
            )

    # Прейскурант
    if conn.execute("SELECT COUNT(*) AS c FROM prices").fetchone()["c"] == 0:
        for code, name, category, price, materials, total in SEED_PRICES:
            conn.execute(
                "INSERT INTO prices(code,name,category,price,materials,total,active,updated_at) VALUES(?,?,?,?,?,?,1,?)",
                (code, name, category, price, materials, total, now_str()),
            )

    # Документы
    if conn.execute("SELECT COUNT(*) AS c FROM documents").fetchone()["c"] == 0:
        admin_id = conn.execute("SELECT id FROM users WHERE role='admin' LIMIT 1").fetchone()
        admin_id = admin_id["id"] if admin_id else None
        for title, category, url, year in SEED_DOCUMENTS:
            conn.execute(
                "INSERT INTO documents(title,category,file_url,year,author_id,created_at) VALUES(?,?,?,?,?,?)",
                (title, category, url, year, admin_id, now_str()),
            )

    # Демонстрационное обращение (без привязки к учётной записи)
    if conn.execute("SELECT COUNT(*) AS c FROM appeals").fetchone()["c"] == 0:
        conn.execute(
            """INSERT INTO appeals(public_id,user_id,kind,name,address,phone,email,subject,body,status,created_at,updated_at)
               VALUES(?,NULL,?,?,?,?,?,?,?,'in_progress',?,?)""",
            ("OBR-DEMO-0001", "physical", "Иванова Анна Сергеевна",
             "г. Гродно, ул. Примерная, 1", "+375 (29) 000-00-00", "ivanova@example.by",
             "Вопрос о порядке получения справки",
             "Прошу разъяснить порядок получения справки о том, что не состою на учёте в учреждении.",
             now_str(), now_str()),
        )


# ---------------------------------------------------------------------------
# HTTP-обработчик
# ---------------------------------------------------------------------------


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


class Handler(BaseHTTPRequestHandler):
    server_version = "GOKKVD/1.0"
    protocol_version = "HTTP/1.1"

    # ----- общие помощники -------------------------------------------------

    def log_message(self, fmt: str, *args) -> None:
        # Компактный журнал без шума от статических файлов.
        if self.path.startswith("/api/"):
            sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), fmt % args))

    def _send(self, status: int, body: bytes, content_type: str, extra_headers: dict | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; "
                         "script-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; "
                         "frame-ancestors 'self'; base-uri 'self'; form-action 'self'")
        for key, value in (extra_headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def json(self, data, status: int = 200, headers: dict | None = None) -> None:
        body = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self._send(status, body, "application/json; charset=utf-8", headers)

    def error(self, status: int, message: str) -> None:
        self.json({"ok": False, "error": message}, status)

    def read_json(self) -> dict:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        if length > MAX_JSON_BODY:
            raise ApiError(413, "Слишком большой запрос")
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except Exception:
            raise ApiError(400, "Некорректный JSON")
        if not isinstance(data, dict):
            raise ApiError(400, "Ожидается JSON-объект")
        return data

    def client_ip(self) -> str:
        forwarded = self.headers.get("X-Forwarded-For")
        if forwarded:
            return forwarded.split(",")[0].strip()
        return self.client_address[0]

    # ----- сессии и RBAC ---------------------------------------------------

    def session(self) -> sqlite3.Row | None:
        cookie = self.headers.get("Cookie", "")
        match = re.search(r"(?:^|;\s*)gokkv_session=([^;]+)", cookie)
        if not match:
            return None
        token_hash = hash_token(unquote(match.group(1)))
        with get_db() as conn:
            row = conn.execute(
                """SELECT s.*, u.id AS uid, u.email, u.full_name, u.phone, u.role, u.status
                   FROM sessions s JOIN users u ON u.id = s.user_id
                   WHERE s.token_hash = ? AND s.expires_at > ?""",
                (token_hash, now_str()),
            ).fetchone()
        if not row:
            return None
        if row["status"] != "active":
            return None
        return row

    def current_user(self) -> dict | None:
        s = self.session()
        if not s:
            return None
        return {
            "id": s["uid"],
            "email": s["email"],
            "full_name": s["full_name"],
            "phone": s["phone"],
            "role": s["role"],
        }

    def require_auth(self) -> sqlite3.Row:
        s = self.session()
        if not s:
            raise ApiError(401, "Требуется авторизация")
        return s

    def require_roles(self, roles: tuple[str, ...]) -> sqlite3.Row:
        s = self.require_auth()
        if s["role"] not in roles:
            raise ApiError(403, "Недостаточно прав")
        return s

    def require_csrf(self) -> sqlite3.Row:
        s = self.require_auth()
        token = self.headers.get("X-CSRF-Token", "")
        if not token or not hmac.compare_digest(token, s["csrf"]):
            raise ApiError(403, "Неверный CSRF-токен. Обновите страницу.")
        return s

    def create_session(self, user_id: int, email: str) -> tuple[str, str]:
        token = secrets.token_urlsafe(36)
        csrf = secrets.token_urlsafe(24)
        expires = (datetime.now() + timedelta(days=SESSION_DAYS)).strftime("%Y-%m-%d %H:%M:%S")
        with get_db() as conn:
            conn.execute(
                "INSERT INTO sessions(token_hash,user_id,csrf,created_at,expires_at,ip,user_agent) VALUES(?,?,?,?,?,?,?)",
                (hash_token(token), user_id, csrf, now_str(), expires, self.client_ip(),
                 (self.headers.get("User-Agent") or "")[:250]),
            )
            conn.execute("UPDATE users SET last_login=? WHERE id=?", (now_str(), user_id))
            conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now_str(),))
        return token, csrf

    def set_session_cookie(self, token: str, max_age: int = SESSION_DAYS * 86400) -> str:
        return f"gokkv_session={quote(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}"

    def audit(self, user: sqlite3.Row | dict | None, action: str, entity: str = "",
              entity_id: str = "", details: str = "") -> None:
        user_id = None
        email = ""
        if user:
            if isinstance(user, sqlite3.Row):
                user_id = user["uid"] if "uid" in user.keys() else user["id"]
                email = user["email"]
            else:
                user_id = user.get("id")
                email = user.get("email", "")
        with get_db() as conn:
            conn.execute(
                "INSERT INTO audit_log(user_id,user_email,action,entity,entity_id,details,ip,created_at) VALUES(?,?,?,?,?,?,?,?)",
                (user_id, email, action, entity, str(entity_id), details[:1000], self.client_ip(), now_str()),
            )

    # ----- маршрутизация ----------------------------------------------------

    def do_GET(self) -> None:
        try:
            self.route("GET")
        except ApiError as e:
            self.error(e.status, e.message)
        except Exception as e:
            self.log_error("GET %s: %s", self.path, e)
            self.error(500, "Внутренняя ошибка сервера")

    def do_POST(self) -> None:
        try:
            self.route("POST")
        except ApiError as e:
            self.error(e.status, e.message)
        except Exception as e:
            self.log_error("POST %s: %s", self.path, e)
            self.error(500, "Внутренняя ошибка сервера")

    def do_PATCH(self) -> None:
        try:
            self.route("PATCH")
        except ApiError as e:
            self.error(e.status, e.message)
        except Exception as e:
            self.log_error("PATCH %s: %s", self.path, e)
            self.error(500, "Внутренняя ошибка сервера")

    def do_PUT(self) -> None:
        try:
            self.route("PUT")
        except ApiError as e:
            self.error(e.status, e.message)
        except Exception as e:
            self.log_error("PUT %s: %s", self.path, e)
            self.error(500, "Внутренняя ошибка сервера")

    def do_DELETE(self) -> None:
        try:
            self.route("DELETE")
        except ApiError as e:
            self.error(e.status, e.message)
        except Exception as e:
            self.log_error("DELETE %s: %s", self.path, e)
            self.error(500, "Внутренняя ошибка сервера")

    def route(self, method: str) -> None:
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        query = parse_qs(parsed.query)

        if not path.startswith("/api/"):
            if method not in ("GET", "HEAD"):
                raise ApiError(405, "Метод не поддерживается")
            self.serve_static(path)
            return

        # ---- Публичные / авторизация ----
        if method == "GET" and path == "/api/health":
            self.json({"ok": True, "time": now_str()})
            return

        if method == "GET" and path == "/api/auth/me":
            user = self.current_user()
            session = self.session()
            self.json({"ok": True, "user": user,
                       "csrf": session["csrf"] if session else "",
                       "settings": self.public_settings()})
            return

        if method == "POST" and path == "/api/auth/login":
            self.login()
            return

        if method == "POST" and path == "/api/auth/logout":
            session = self.session()
            if session:
                with get_db() as conn:
                    conn.execute("DELETE FROM sessions WHERE token_hash=?", (session["token_hash"],))
                self.audit(session, "logout", "session")
            self.json({"ok": True}, headers={"Set-Cookie": self.set_session_cookie("", 0)})
            return

        # ---- Публичные данные ----
        if method == "GET" and path == "/api/public/summary":
            self.public_summary()
            return

        if method == "GET" and path == "/api/doctors":
            self.list_doctors()
            return

        if method == "GET" and path == "/api/news":
            self.list_news(query, public=True)
            return

        m = re.match(r"^/api/news/(\d+)$", path)
        if method == "GET" and m:
            self.get_news(int(m.group(1)))
            return

        if method == "GET" and path == "/api/prices":
            self.list_prices(public=True)
            return

        if method == "GET" and path == "/api/documents":
            self.list_documents(public=True)
            return

        if method == "POST" and path == "/api/chat":
            self.chat()
            return

        # ---- Электронные обращения ----
        if method == "POST" and path == "/api/appeals":
            self.create_appeal()
            return

        if method == "GET" and path == "/api/appeals":
            self.staff_appeals(query)
            return

        m = re.match(r"^/api/appeals/(\d+)/reply$", path)
        if method == "POST" and m:
            self.reply_appeal(int(m.group(1)))
            return

        # ---- CMS: новости ----
        if path == "/api/news" and method == "POST":
            self.save_news()
            return

        m = re.match(r"^/api/news/(\d+)$", path)
        if m and method in ("PUT", "PATCH"):
            self.save_news(int(m.group(1)))
            return
        if m and method == "DELETE":
            self.delete_news(int(m.group(1)))
            return

        m = re.match(r"^/api/news/(\d+)/archive$", path)
        if method == "POST" and m:
            self.archive_news(int(m.group(1)))
            return

        # ---- CMS: цены ----
        if path == "/api/prices" and method == "POST":
            self.save_price()
            return

        m = re.match(r"^/api/prices/(\d+)$", path)
        if m and method in ("PUT", "PATCH"):
            self.save_price(int(m.group(1)))
            return
        if m and method == "DELETE":
            self.delete_price(int(m.group(1)))
            return

        # ---- CMS: документы ----
        if path == "/api/documents" and method == "POST":
            self.save_document()
            return

        m = re.match(r"^/api/documents/(\d+)$", path)
        if m and method in ("PUT", "PATCH"):
            self.save_document(int(m.group(1)))
            return
        if m and method == "DELETE":
            self.delete_document(int(m.group(1)))
            return

        # ---- CMS: врачи и график ----
        if path == "/api/doctors" and method == "POST":
            self.save_doctor()
            return

        m = re.match(r"^/api/doctors/(\d+)$", path)
        if m and method in ("PUT", "PATCH"):
            self.save_doctor(int(m.group(1)))
            return
        if m and method == "DELETE":
            self.delete_doctor(int(m.group(1)))
            return

        # ---- Администрирование ----
        if path == "/api/users" and method == "GET":
            self.list_users()
            return
        if path == "/api/users" and method == "POST":
            self.create_user()
            return

        m = re.match(r"^/api/users/(\d+)$", path)
        if m and method in ("PUT", "PATCH"):
            self.update_user(int(m.group(1)))
            return
        if m and method == "DELETE":
            self.delete_user(int(m.group(1)))
            return

        m = re.match(r"^/api/users/(\d+)/reset-password$", path)
        if method == "POST" and m:
            self.reset_password(int(m.group(1)))
            return

        if method == "PATCH" and path == "/api/account/email":
            self.update_own_email()
            return

        if method == "POST" and path == "/api/account/password":
            self.change_own_password()
            return

        if method == "GET" and path == "/api/audit":
            self.list_audit(query)
            return

        if path == "/api/settings" and method == "GET":
            self.get_settings()
            return
        if path == "/api/settings" and method == "PUT":
            self.save_settings()
            return

        if method == "GET" and path == "/api/stats":
            self.stats()
            return

        raise ApiError(404, "Метод API не найден")

    # ----- статика ----------------------------------------------------------

    def serve_static(self, path: str) -> None:
        if path in ("", "/"):
            path = "/index.html"
        relative = path.lstrip("/")
        if relative.startswith("uploads/"):
            candidate = (ROOT / relative).resolve()
        else:
            candidate = (ROOT / relative).resolve()
        if not str(candidate).startswith(str(ROOT)):
            raise ApiError(403, "Доступ запрещён")
        if candidate.is_dir():
            candidate = candidate / "index.html"
            if not candidate.exists():
                raise ApiError(404, "Файл не найден")
        if not candidate.exists() or not candidate.is_file():
            raise ApiError(404, "Файл не найден")
        content_type = mimetypes.guess_type(str(candidate))[0] or "application/octet-stream"
        if candidate.suffix.lower() == ".html":
            content_type = "text/html; charset=utf-8"
        elif candidate.suffix.lower() == ".css":
            content_type = "text/css; charset=utf-8"
        elif candidate.suffix.lower() == ".js":
            content_type = "application/javascript; charset=utf-8"
        elif candidate.suffix.lower() == ".json":
            content_type = "application/json; charset=utf-8"
        body = candidate.read_bytes()
        cache = "no-cache" if candidate.suffix.lower() in (".html", ".css", ".js") else "public, max-age=3600"
        self._send(200, body, content_type, {"Cache-Control": cache})

    # ----- настройки --------------------------------------------------------

    def public_settings(self) -> dict:
        with get_db() as conn:
            rows = conn.execute("SELECT key,value FROM settings").fetchall()
        values = {r["key"]: r["value"] for r in rows}
        return values

    # ----- аутентификация ---------------------------------------------------

    def login(self) -> None:
        data = self.read_json()
        email = (data.get("email") or "").strip().lower()
        password = data.get("password") or ""
        if not email or not password:
            raise ApiError(400, "Укажите e-mail и пароль")
        with get_db() as conn:
            user = conn.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
        if not user or not verify_password(password, user["password_hash"]):
            self.audit({"id": None, "email": email}, "login_failed", "user", email)
            raise ApiError(401, "Неверный e-mail или пароль")
        if user["status"] != "active":
            raise ApiError(403, "Учётная запись заблокирована")
        token, csrf = self.create_session(user["id"], user["email"])
        self.audit({"id": user["id"], "email": user["email"]}, "login", "user", user["id"])
        self.json(
            {"ok": True, "csrf": csrf,
             "user": {"id": user["id"], "email": user["email"], "full_name": user["full_name"],
                      "phone": user["phone"], "role": user["role"]}},
            headers={"Set-Cookie": self.set_session_cookie(token)},
        )

    # ----- публичные данные -------------------------------------------------

    def public_summary(self) -> None:
        with get_db() as conn:
            doctors = rows_to_list(conn.execute(
                "SELECT id,full_name,specialty,department,room,photo FROM doctors WHERE active=1 ORDER BY id").fetchall())
            news = rows_to_list(conn.execute(
                "SELECT id,title,excerpt,category,image,published_at FROM news WHERE status='published' ORDER BY published_at DESC, id DESC LIMIT 6").fetchall())
            prices = rows_to_list(conn.execute(
                "SELECT id,code,name,category,price,materials,total FROM prices WHERE active=1 ORDER BY id LIMIT 12").fetchall())
        self.json({"ok": True, "settings": self.public_settings(), "departments": DEPARTMENTS,
                   "doctors": doctors, "news": news, "prices": prices})

    def list_doctors(self) -> None:
        with get_db() as conn:
            rows = conn.execute(
                "SELECT id,full_name,specialty,department,room,photo,active FROM doctors ORDER BY active DESC, id").fetchall()
        self.json({"ok": True, "doctors": rows_to_list(rows)})

    def list_news(self, query: dict, public: bool = False) -> None:
        limit = min(200, max(1, int((query.get("limit") or ["50"])[0] or 50)))
        session = self.session()
        content_staff = bool(session and session["role"] in CONTENT_ROLES)
        with get_db() as conn:
            if public and not content_staff:
                rows = conn.execute(
                    "SELECT id,title,excerpt,category,image,published_at,status FROM news WHERE status='published' ORDER BY published_at DESC, id DESC LIMIT ?",
                    (limit,)).fetchall()
            else:
                rows = conn.execute("SELECT * FROM news ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        self.json({"ok": True, "news": rows_to_list(rows)})

    def get_news(self, news_id: int) -> None:
        with get_db() as conn:
            row = conn.execute("SELECT * FROM news WHERE id=?", (news_id,)).fetchone()
        if not row:
            raise ApiError(404, "Новость не найдена")
        session = self.session()
        if row["status"] != "published" and not (session and session["role"] in CONTENT_ROLES):
            raise ApiError(404, "Новость не найдена")
        self.json({"ok": True, "news": dict(row)})

    def list_prices(self, public: bool = False) -> None:
        session = self.session()
        content_staff = bool(session and session["role"] in CONTENT_ROLES)
        with get_db() as conn:
            if public and not content_staff:
                rows = conn.execute("SELECT id,code,name,category,price,materials,total FROM prices WHERE active=1 ORDER BY id").fetchall()
            else:
                rows = conn.execute("SELECT * FROM prices ORDER BY id").fetchall()
        self.json({"ok": True, "prices": rows_to_list(rows)})

    def list_documents(self, public: bool = False) -> None:
        with get_db() as conn:
            rows = conn.execute("SELECT * FROM documents ORDER BY id DESC").fetchall()
        self.json({"ok": True, "documents": rows_to_list(rows)})

    # ----- чат-помощник -----------------------------------------------------

    def chat(self) -> None:
        data = self.read_json()
        text = (data.get("message") or "").strip().lower()
        if not text:
            raise ApiError(400, "Введите вопрос")
        settings = self.public_settings()
        registry = settings.get("phone_registry", "8 (0152) 55-09-02")
        hotline = settings.get("phone_hotline", "8 (0152) 62-02-11")
        hours = settings.get("work_hours", "Пн–Пт 08:00–20:00, Сб 08:00–15:30")
        address_main = settings.get("address_main", "г. Гродно, ул. Домбровского, 41")
        address_stationary = settings.get("address_stationary", "г. Гродно, ул. Буденного, 2/1")

        answer = ""
        links: list[dict] = []
        if any(w in text for w in ("график", "работа", "часы", "режим", "когда", "открыт")):
            answer = (f"Режим работы учреждения: {hours}. "
                      f"Регистратура принимает звонки по телефону {registry}. "
                      "Суббота — приём дежурного врача, воскресенье — выходной.")
            links.append({"label": "Контакты и режим работы", "href": "kontakty.html"})
        elif any(w in text for w in ("адрес", "где", "домбров", "буден", "добраться", "находит")):
            answer = (f"Поликлиническое отделение: {address_main}. "
                      f"Стационарное отделение: {address_stationary}. "
                      "Приём ведётся по предварительной записи.")
            links.append({"label": "Адреса и схема проезда", "href": "kontakty.html#addresses"})
        elif any(w in text for w in ("анализ", "подготов", "сдать", "мазок", "кровь", "моч")):
            answer = ("Перед обследованием на ИППП рекомендуется не мочиться 3–4 часа, "
                      "не применять антибактериальное мыло и наружные дезинфицирующие средства, "
                      "не вступать в половой контакт за 36 часов. Женщинам не следует сдавать анализ во время менструации. "
                      "Точные требования уточняйте у лечащего врача.")
            links.append({"label": "Рекомендации пациентам", "href": "pacientam.html#rekomendations"})
        elif any(w in text for w in ("плат", "цена", "стоим", "прейскурант", "сколько")):
            answer = ("Прейскурант платных услуг опубликован в разделе «Услуги и цены». "
                      "Запись на платные услуги — по телефону +375 29 175-42-26. "
                      "Стоимость зависит от вида процедуры и расходных материалов.")
            links.append({"label": "Услуги и цены", "href": "uslugi.html#prices"})
        elif any(w in text for w in ("запис", "талон", "приём", "прием", "врач", "консультац")):
            answer = (f"Записаться на приём можно по телефону регистратуры {registry} "
                      "или самостоятельно через внешний сервис Talon.by. "
                      "При посещении возьмите документ, удостоверяющий личность, и пластиковую карту медицинского обслуживания.")
            links.append({"label": "Телефоны и Talon.by", "href": "zapis.html"})
        elif any(w in text for w in ("обращ", "жалоб", "заявлен", "вопрос")):
            answer = ("Электронное обращение можно подать через форму на сайте. "
                      "Для граждан и юридических лиц предусмотрены отдельные формы. "
                      f"Справочная информация — по телефону горячей линии {hotline}.")
            links.append({"label": "Электронные обращения", "href": "obrashcheniya.html"})
        elif any(w in text for w in ("справк", "осмотр", "вид на жительство", "медосмотр")):
            answer = ("Справки и медицинские осмотры оформляются в кабинете № 44 поликлинического отделения "
                      f"по адресу {address_main}. Приём — по предварительной записи в регистратуре.")
            links.append({"label": "Справки и осмотры", "href": "uslugi.html#spravki"})
        elif any(w in text for w in ("аноним", "конфиденц")):
            answer = ("Обследование на ИППП можно пройти анонимно. "
                      "Порядок и стоимость анонимного обследования уточняйте в регистратуре.")
            links.append({"label": "Анонимное обследование", "href": "uslugi.html#anonim"})
        else:
            answer = (f"Я помогаю по типовым вопросам: график работы, адреса отделений, подготовка к анализам, "
                      f"платные услуги и запись на приём. Позвоните в регистратуру {registry} "
                      f"или на горячую линию {hotline}, если нужна помощь специалиста.")
            links.append({"label": "Частые вопросы", "href": "pacientam.html#voprosu"})
        self.json({"ok": True, "answer": answer, "links": links})

    # ----- обращения --------------------------------------------------------

    def create_appeal(self) -> None:
        data = self.read_json()
        kind = (data.get("kind") or "").strip()
        if kind not in ("physical", "legal"):
            raise ApiError(400, "Выберите тип заявителя")
        name = (data.get("name") or "").strip()
        address = (data.get("address") or "").strip()
        phone = (data.get("phone") or "").strip()
        email = (data.get("email") or "").strip()
        org_name = (data.get("org_name") or "").strip()
        org_address = (data.get("org_address") or "").strip()
        subject = (data.get("subject") or "").strip()
        body = (data.get("body") or "").strip()
        consent = bool(data.get("consent"))

        if len(name) < 3:
            raise ApiError(400, "Укажите ФИО заявителя")
        if len(address) < 5:
            raise ApiError(400, "Укажите адрес места жительства (места нахождения)")
        if not valid_email(email):
            raise ApiError(400, "Укажите корректный e-mail для ответа")
        if phone and not valid_phone(phone):
            raise ApiError(400, "Укажите корректный телефон")
        if kind == "legal":
            if len(org_name) < 2:
                raise ApiError(400, "Укажите наименование юридического лица")
            if len(org_address) < 5:
                raise ApiError(400, "Укажите юридический адрес")
        if len(subject) < 3:
            raise ApiError(400, "Укажите тему обращения")
        if len(body) < 20:
            raise ApiError(400, "Опишите суть обращения (не менее 20 символов)")
        if not consent:
            raise ApiError(400, "Необходимо согласие на обработку персональных данных")

        attachments = []
        for item in (data.get("attachments") or [])[:5]:
            try:
                filename = os.path.basename(str(item.get("name") or "file"))
                ext = Path(filename).suffix.lower()
                if ext not in ALLOWED_ATTACHMENT_EXT:
                    raise ApiError(400, f"Недопустимый тип файла: {filename}")
                raw = base64.b64decode(str(item.get("data") or ""), validate=True)
                if len(raw) > MAX_ATTACHMENT:
                    raise ApiError(413, f"Файл {filename} превышает 3 МБ")
                safe = re.sub(r"[^A-Za-z0-9._-]", "_", filename)[:120]
                stored = f"{datetime.now().strftime('%Y%m%d%H%M%S')}_{secrets.token_hex(4)}_{safe}"
                (UPLOAD_DIR / stored).write_bytes(raw)
                attachments.append({"name": filename, "size": len(raw), "url": f"uploads/{stored}"})
            except ApiError:
                raise
            except Exception:
                raise ApiError(400, "Не удалось обработать вложение")

        with get_db() as conn:
            pid = public_id("OBR", "appeals")
            cur = conn.execute(
                """INSERT INTO appeals(public_id,user_id,kind,name,address,phone,email,org_name,org_address,subject,body,attachments,status,created_at,updated_at)
                   VALUES(?,NULL,?,?,?,?,?,?,?,?,?,?,'new',?,?)""",
                (pid, kind, name, address, phone, email,
                 org_name, org_address, subject, body, json.dumps(attachments, ensure_ascii=False),
                 now_str(), now_str()),
            )
            appeal_id = cur.lastrowid
        self.audit(None, "appeal_created", "appeal", appeal_id, subject)
        self.json({"ok": True, "id": appeal_id, "public_id": pid,
                   "message": "Обращение зарегистрировано. Ответ будет направлен на указанный e-mail."},
                  status=201)

    def staff_appeals(self, query: dict) -> None:
        s = self.require_roles(APPEAL_ROLES)
        status = (query.get("status") or [""])[0]
        with get_db() as conn:
            if status:
                rows = conn.execute("SELECT * FROM appeals WHERE status=? ORDER BY id DESC", (status,)).fetchall()
            else:
                rows = conn.execute("SELECT * FROM appeals ORDER BY id DESC LIMIT 300").fetchall()
        self.json({"ok": True, "appeals": rows_to_list(rows), "role": s["role"]})

    def reply_appeal(self, appeal_id: int) -> None:
        s = self.require_roles(APPEAL_ROLES)
        self.require_csrf()
        data = self.read_json()
        answer = (data.get("answer") or "").strip()
        status = (data.get("status") or "answered").strip()
        if status not in ("in_progress", "answered", "rejected"):
            raise ApiError(400, "Недопустимый статус")
        if status == "answered" and len(answer) < 5:
            raise ApiError(400, "Введите текст ответа")
        with get_db() as conn:
            row = conn.execute("SELECT * FROM appeals WHERE id=?", (appeal_id,)).fetchone()
            if not row:
                raise ApiError(404, "Обращение не найдено")
            conn.execute(
                """UPDATE appeals SET answer=?, status=?, answered_by=?, answered_at=?, updated_at=? WHERE id=?""",
                (answer, status, s["uid"], now_str() if status == "answered" else None, now_str(), appeal_id))
        self.audit(s, "appeal_reply", "appeal", appeal_id, status)
        self.json({"ok": True, "message": "Ответ сохранён"})

    # ----- CMS --------------------------------------------------------------

    def save_news(self, news_id: int | None = None) -> None:
        s = self.require_roles(CONTENT_ROLES)
        self.require_csrf()
        data = self.read_json()
        title = (data.get("title") or "").strip()
        if len(title) < 3:
            raise ApiError(400, "Укажите заголовок")
        values = (
            title,
            (data.get("excerpt") or "").strip(),
            (data.get("body") or "").strip(),
            (data.get("category") or "").strip(),
            (data.get("image") or "").strip(),
            (data.get("status") or "published").strip(),
            (data.get("published_at") or datetime.now().strftime("%Y-%m-%d")).strip(),
        )
        with get_db() as conn:
            if news_id:
                conn.execute(
                    """UPDATE news SET title=?,excerpt=?,body=?,category=?,image=?,status=?,published_at=?,updated_at=?
                       WHERE id=?""", (*values, now_str(), news_id))
                action, entity_id = "news_updated", news_id
            else:
                cur = conn.execute(
                    """INSERT INTO news(title,excerpt,body,category,image,status,published_at,author_id,created_at,updated_at)
                       VALUES(?,?,?,?,?,?,?,?,?,?)""", (*values, s["uid"], now_str(), now_str()))
                action, entity_id = "news_created", cur.lastrowid
        self.audit(s, action, "news", entity_id, title)
        self.json({"ok": True, "id": entity_id})

    def delete_news(self, news_id: int) -> None:
        s = self.require_roles(CONTENT_ROLES)
        self.require_csrf()
        with get_db() as conn:
            conn.execute("DELETE FROM news WHERE id=?", (news_id,))
        self.audit(s, "news_deleted", "news", news_id)
        self.json({"ok": True})

    def archive_news(self, news_id: int) -> None:
        s = self.require_roles(CONTENT_ROLES)
        self.require_csrf()
        with get_db() as conn:
            conn.execute("UPDATE news SET status='archived', updated_at=? WHERE id=?", (now_str(), news_id))
        self.audit(s, "news_archived", "news", news_id)
        self.json({"ok": True})

    def save_price(self, price_id: int | None = None) -> None:
        s = self.require_roles(CONTENT_ROLES)
        self.require_csrf()
        data = self.read_json()
        name = (data.get("name") or "").strip()
        if len(name) < 2:
            raise ApiError(400, "Укажите наименование услуги")
        values = ((data.get("code") or "").strip(), name, (data.get("category") or "").strip(),
                  (data.get("price") or "").strip(), (data.get("materials") or "").strip(),
                  (data.get("total") or "").strip())
        with get_db() as conn:
            if price_id:
                conn.execute(
                    "UPDATE prices SET code=?,name=?,category=?,price=?,materials=?,total=?,updated_at=? WHERE id=?",
                    (*values, now_str(), price_id))
                entity_id = price_id
                action = "price_updated"
            else:
                cur = conn.execute(
                    "INSERT INTO prices(code,name,category,price,materials,total,active,updated_at) VALUES(?,?,?,?,?,?,1,?)",
                    (*values, now_str()))
                entity_id = cur.lastrowid
                action = "price_created"
        self.audit(s, action, "price", entity_id, name)
        self.json({"ok": True, "id": entity_id})

    def delete_price(self, price_id: int) -> None:
        s = self.require_roles(CONTENT_ROLES)
        self.require_csrf()
        with get_db() as conn:
            conn.execute("DELETE FROM prices WHERE id=?", (price_id,))
        self.audit(s, "price_deleted", "price", price_id)
        self.json({"ok": True})

    def save_document(self, doc_id: int | None = None) -> None:
        s = self.require_roles(CONTENT_ROLES)
        self.require_csrf()
        data = self.read_json()
        title = (data.get("title") or "").strip()
        if len(title) < 3:
            raise ApiError(400, "Укажите название документа")
        values = (title, (data.get("category") or "").strip(),
                  (data.get("file_url") or "").strip(), (data.get("year") or "").strip())
        with get_db() as conn:
            if doc_id:
                conn.execute("UPDATE documents SET title=?,category=?,file_url=?,year=? WHERE id=?",
                             (*values, doc_id))
                entity_id, action = doc_id, "document_updated"
            else:
                cur = conn.execute(
                    "INSERT INTO documents(title,category,file_url,year,author_id,created_at) VALUES(?,?,?,?,?,?)",
                    (*values, s["uid"], now_str()))
                entity_id, action = cur.lastrowid, "document_created"
        self.audit(s, action, "document", entity_id, title)
        self.json({"ok": True, "id": entity_id})

    def delete_document(self, doc_id: int) -> None:
        s = self.require_roles(CONTENT_ROLES)
        self.require_csrf()
        with get_db() as conn:
            conn.execute("DELETE FROM documents WHERE id=?", (doc_id,))
        self.audit(s, "document_deleted", "document", doc_id)
        self.json({"ok": True})

    def save_doctor(self, doctor_id: int | None = None) -> None:
        s = self.require_roles(CONTENT_ROLES)
        self.require_csrf()
        data = self.read_json()
        full_name = (data.get("full_name") or "").strip()
        specialty = (data.get("specialty") or "").strip()
        department = (data.get("department") or "").strip()
        if len(full_name) < 3 or not specialty or not department:
            raise ApiError(400, "Заполните ФИО, специальность и подразделение")
        values = (full_name, specialty, department, (data.get("room") or "").strip(),
                  (data.get("photo") or "").strip(), 1 if data.get("active", True) else 0)
        with get_db() as conn:
            if doctor_id:
                conn.execute(
                    "UPDATE doctors SET full_name=?,specialty=?,department=?,room=?,photo=?,active=? WHERE id=?",
                    (*values, doctor_id))
                entity_id, action = doctor_id, "doctor_updated"
            else:
                cur = conn.execute(
                    "INSERT INTO doctors(full_name,specialty,department,room,photo,active) VALUES(?,?,?,?,?,?)",
                    values)
                entity_id, action = cur.lastrowid, "doctor_created"
        self.audit(s, action, "doctor", entity_id, full_name)
        self.json({"ok": True, "id": entity_id})

    def delete_doctor(self, doctor_id: int) -> None:
        s = self.require_roles(CONTENT_ROLES)
        self.require_csrf()
        with get_db() as conn:
            conn.execute("UPDATE doctors SET active=0 WHERE id=?", (doctor_id,))
        self.audit(s, "doctor_disabled", "doctor", doctor_id)
        self.json({"ok": True})

    # ----- администратор ----------------------------------------------------

    def list_users(self) -> None:
        self.require_roles(ADMIN_ROLES)
        with get_db() as conn:
            rows = conn.execute(
                "SELECT id,email,full_name,phone,role,status,created_at,last_login FROM users ORDER BY id").fetchall()
        self.json({"ok": True, "users": rows_to_list(rows)})

    def create_user(self) -> None:
        s = self.require_roles(ADMIN_ROLES)
        self.require_csrf()
        data = self.read_json()
        email = (data.get("email") or "").strip().lower()
        full_name = (data.get("full_name") or "").strip()
        password = data.get("password") or secrets.token_urlsafe(9)
        if not valid_email(email) or len(full_name) < 3:
            raise ApiError(400, "Укажите корректные ФИО и e-mail")
        if len(password) < 8:
            raise ApiError(400, "Пароль должен быть не менее 8 символов")
        with get_db() as conn:
            if conn.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone():
                raise ApiError(409, "Пользователь с таким e-mail уже существует")
            cur = conn.execute(
                "INSERT INTO users(email,password_hash,full_name,phone,role,created_at) VALUES(?,?,?,?,'admin',?)",
                (email, hash_password(password), full_name, (data.get("phone") or "").strip(), now_str()))
            user_id = cur.lastrowid
        self.audit(s, "user_created", "user", user_id, f"{email} / admin")
        self.json({"ok": True, "id": user_id, "password": password}, status=201)

    def update_user(self, user_id: int) -> None:
        s = self.require_roles(ADMIN_ROLES)
        self.require_csrf()
        data = self.read_json()
        with get_db() as conn:
            row = conn.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
            if not row:
                raise ApiError(404, "Пользователь не найден")
            status = (data.get("status") or row["status"]).strip()
            if status not in ("active", "blocked"):
                raise ApiError(400, "Недопустимый статус")
            if row["id"] == s["uid"] and status != "active":
                raise ApiError(400, "Нельзя заблокировать собственную учётную запись")
            conn.execute(
                "UPDATE users SET full_name=?,phone=?,status=? WHERE id=?",
                ((data.get("full_name") or row["full_name"]).strip(),
                 (data.get("phone") or row["phone"]).strip(), status, user_id))
        self.audit(s, "user_updated", "user", user_id, f"admin / {status}")
        self.json({"ok": True})

    def delete_user(self, user_id: int) -> None:
        s = self.require_roles(ADMIN_ROLES)
        self.require_csrf()
        if user_id == s["uid"]:
            raise ApiError(400, "Нельзя удалить собственную учётную запись")
        with get_db() as conn:
            conn.execute("UPDATE users SET status='blocked' WHERE id=?", (user_id,))
            conn.execute("DELETE FROM sessions WHERE user_id=?", (user_id,))
        self.audit(s, "user_blocked", "user", user_id)
        self.json({"ok": True})

    def reset_password(self, user_id: int) -> None:
        s = self.require_roles(ADMIN_ROLES)
        self.require_csrf()
        data = self.read_json()
        password = data.get("password") or secrets.token_urlsafe(9)
        if len(password) < 8:
            raise ApiError(400, "Пароль должен быть не менее 8 символов")
        with get_db() as conn:
            if not conn.execute("SELECT id FROM users WHERE id=?", (user_id,)).fetchone():
                raise ApiError(404, "Пользователь не найден")
            conn.execute("UPDATE users SET password_hash=? WHERE id=?", (hash_password(password), user_id))
            conn.execute("DELETE FROM sessions WHERE user_id=?", (user_id,))
        self.audit(s, "password_reset", "user", user_id)
        self.json({"ok": True, "password": password})

    def update_own_email(self) -> None:
        s = self.require_csrf()
        if s["role"] not in ADMIN_ROLES:
            raise ApiError(403, "Недостаточно прав")
        data = self.read_json()
        email = (data.get("email") or "").strip().lower()
        password = data.get("password") or ""
        if not valid_email(email):
            raise ApiError(400, "Укажите корректный e-mail")
        if not password:
            raise ApiError(400, "Подтвердите изменение текущим паролем")
        with get_db() as conn:
            row = conn.execute("SELECT * FROM users WHERE id=?", (s["uid"],)).fetchone()
            if not row:
                raise ApiError(404, "Пользователь не найден")
            if not verify_password(password, row["password_hash"]):
                self.audit(s, "email_change_failed", "user", s["uid"])
                raise ApiError(400, "Неверный текущий пароль")
            if email == row["email"]:
                raise ApiError(400, "Этот e-mail уже указан")
            if conn.execute("SELECT id FROM users WHERE email=? AND id<>?", (email, s["uid"])).fetchone():
                raise ApiError(409, "Пользователь с таким e-mail уже существует")
            old_email = row["email"]
            conn.execute("UPDATE users SET email=? WHERE id=?", (email, s["uid"]))
        self.audit(s, "email_changed", "user", s["uid"], f"{old_email} → {email}")
        self.json({"ok": True, "email": email})

    def change_own_password(self) -> None:
        s = self.require_csrf()
        if s["role"] not in ADMIN_ROLES:
            raise ApiError(403, "Недостаточно прав")
        data = self.read_json()
        current = data.get("current_password") or ""
        new_password = data.get("new_password") or ""
        confirm = data.get("confirm_password")
        if not current:
            raise ApiError(400, "Введите текущий пароль")
        if len(new_password) < 8:
            raise ApiError(400, "Новый пароль должен быть не менее 8 символов")
        if len(new_password) > 200:
            raise ApiError(400, "Пароль слишком длинный")
        if confirm is not None and confirm != new_password:
            raise ApiError(400, "Новый пароль и подтверждение не совпадают")
        if new_password == current:
            raise ApiError(400, "Новый пароль должен отличаться от текущего")
        with get_db() as conn:
            row = conn.execute("SELECT password_hash FROM users WHERE id=?", (s["uid"],)).fetchone()
            if not row:
                raise ApiError(404, "Пользователь не найден")
            if not verify_password(current, row["password_hash"]):
                self.audit(s, "password_change_failed", "user", s["uid"])
                raise ApiError(400, "Неверный текущий пароль")
            conn.execute("UPDATE users SET password_hash=? WHERE id=?",
                         (hash_password(new_password), s["uid"]))
            conn.execute("DELETE FROM sessions WHERE user_id=? AND token_hash<>?",
                         (s["uid"], s["token_hash"]))
        self.audit(s, "password_changed", "user", s["uid"])
        self.json({"ok": True})

    def list_audit(self, query: dict) -> None:
        self.require_roles(ADMIN_ROLES)
        limit = min(500, max(10, int((query.get("limit") or ["100"])[0] or 100)))
        with get_db() as conn:
            rows = conn.execute("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        self.json({"ok": True, "audit": rows_to_list(rows)})

    def get_settings(self) -> None:
        self.require_roles(ADMIN_ROLES)
        self.json({"ok": True, "settings": self.public_settings()})

    def save_settings(self) -> None:
        s = self.require_roles(ADMIN_ROLES)
        self.require_csrf()
        data = self.read_json()
        allowed = set(DEFAULT_SETTINGS.keys())
        with get_db() as conn:
            for key, value in data.items():
                if key in allowed:
                    conn.execute(
                        "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                        (key, str(value)))
        self.audit(s, "settings_updated", "settings", "", ", ".join(data.keys()))
        self.json({"ok": True})

    def stats(self) -> None:
        s = self.require_roles(STAFF_ROLES)
        with get_db() as conn:
            data = {
                "appeals_new": conn.execute("SELECT COUNT(*) c FROM appeals WHERE status='new'").fetchone()["c"],
                "appeals_total": conn.execute("SELECT COUNT(*) c FROM appeals").fetchone()["c"],
                "users_total": conn.execute("SELECT COUNT(*) c FROM users").fetchone()["c"],
                "news_total": conn.execute("SELECT COUNT(*) c FROM news").fetchone()["c"],
            }
        self.json({"ok": True, "stats": data, "role": s["role"]})


# ---------------------------------------------------------------------------
# Запуск
# ---------------------------------------------------------------------------


def main() -> None:
    parser = argparse.ArgumentParser(description="Сервер сайта ГУЗ «ГОККВД»")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8000")))
    parser.add_argument("--host", default=os.environ.get("HOST", "127.0.0.1"))
    args = parser.parse_args()

    init_db()
    httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    httpd.daemon_threads = True
    print("=" * 68)
    print("  ГУЗ «ГОККВД» — сервер запущен")
    print(f"  Сайт:  http://{args.host}:{args.port}/")
    print(f"  База:  {DB_PATH}")
    print("  Тестовые учётные записи — в README.md")
    print("  Остановка: Ctrl+C")
    print("=" * 68)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nСервер остановлен.")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
