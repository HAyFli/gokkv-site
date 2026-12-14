---
title: GOKKVD Site
emoji: 🏥
colorFrom: green
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
---

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/HAyFli/gokkv-site)

# Сайт ГУЗ «ГОККВД»

Официальный сайт учреждения здравоохранения на Python 3.12 (стандартная библиотека,
SQLite, без внешних зависимостей).

## Локальный запуск

```
python server.py
```

Сайт: http://127.0.0.1:8000/ — панель: http://127.0.0.1:8000/login.html

## Публикация бесплатно

### Вариант 1. Hugging Face Spaces (без банковской карты)

1. Зарегистрироваться на https://huggingface.co/join
2. Открыть https://huggingface.co/new-space
3. Имя: `gokkv-site`, SDK: **Docker**, шаблон: **Blank**, видимость: Public.
4. Загрузить файлы этого каталога (кнопка «Files → Add file → Upload files»,
   можно перетащить папку целиком) и нажать Commit.
5. Через 2–3 минуты сайт откроется по адресу
   `https://<логин>-gokkv-site.hf.space/`

### Вариант 2. Render (обычный адрес вида *.onrender.com)

1. Зарегистрироваться на https://render.com (вход через GitHub).
2. Загрузить этот каталог в репозиторий GitHub.
3. В Render: **New → Web Service**, выбрать репозиторий.
4. Render сам прочитает `render.yaml`: тип Docker, план Free, health check `/api/health`.
5. После сборки сайт будет доступен по адресу `https://gokkv-site.onrender.com/`.

## Важно

- На бесплатных тарифах диск временный: новости, обращения и загруженные файлы,
  добавленные через панель, сохраняются до перезапуска/пересборки контейнера.
  Исходное содержимое базы (`data/clinic.db`) при старте всегда на месте.
- Бесплатный контейнер засыпает после простоя (Render — 15 минут, HF — 48 часов).
  Первый запрос после сна занимает 30–60 секунд.
- Учётная запись администратора по умолчанию: `admin@grodnokvd.by` / `Admin2026!`.
  Пароль рекомендуется сменить в разделе «Профиль».
