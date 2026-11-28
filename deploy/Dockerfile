# Serveur Quai d'heure (FastAPI) pour un VPS : image construite sur le serveur par docker compose
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt
COPY backend /app/backend
# le programme de l'objet compilé par GitHub (mise à jour de l'objet par le Wi-Fi : /api/esp32/firmware.bin)
COPY esp32/build /app/esp32/build
# le code source de l'objet, rempli avec le code de l'écran par /api/esp32/sketch/{code} (à téléverser avec Arduino)
COPY esp32/metro_display /app/esp32/metro_display
WORKDIR /app/backend
EXPOSE 8000
# un seul processus : le serveur garde ses caches en mémoire (horaires, tracés), plusieurs copies les doubleraient
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
