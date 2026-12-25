FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

COPY backend/pyproject.toml ./backend/pyproject.toml
COPY backend/alembic ./backend/alembic
COPY backend/app ./backend/app
COPY backend/scripts ./backend/scripts
COPY contracts ./contracts
COPY data ./data

WORKDIR /app/backend
RUN pip install --no-cache-dir -e .

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
