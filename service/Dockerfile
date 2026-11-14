FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY pyproject.toml requirements.lock ./
COPY kitchen_iq ./kitchen_iq
RUN pip install --no-cache-dir -c requirements.lock . \
    && useradd --create-home appuser
USER appuser
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn kitchen_iq.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
