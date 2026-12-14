FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    PORT=7860

WORKDIR /app

COPY . .

RUN mkdir -p uploads data

EXPOSE 7860

CMD ["python", "server.py"]
