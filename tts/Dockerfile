FROM python:3.11-slim

# Edge TTS drives Microsoft's neural voices over the same websocket the Edge
# browser's read-aloud uses. No key, no AWS account, and it has a real
# Egyptian Arabic voice (ar-EG-SalmaNeural / ar-EG-ShakirNeural).
RUN pip install --no-cache-dir edge-tts==7.4.3

WORKDIR /app
COPY app.py /app/app.py
RUN mkdir -p /cache

EXPOSE 8000
CMD ["python", "-u", "/app/app.py"]

